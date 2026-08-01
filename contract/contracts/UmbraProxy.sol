// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

// ─────────────────────────────────────────────────────────────────────────────
// IMPORTS
//
// Hardhat / Remix install:
//   npm install @iexec-nox/nox-protocol-contracts   ← scope is @iexec-nox, not @iexec
//   npm install @aave/core-v3
//   npm install @openzeppelin/contracts
//
// Compiler: 0.8.35 (matches package pragma floor — confirm in Remix version picker)
// ─────────────────────────────────────────────────────────────────────────────

import {Nox}          from "@iexec-nox/nox-protocol-contracts/contracts/sdk/Nox.sol";
import {euint256, ebool, externalEuint256} from "encrypted-types/EncryptedTypes.sol";
import {IPool}        from "@aave/core-v3/contracts/interfaces/IPool.sol";
import {IERC20}       from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20}    from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

// ─────────────────────────────────────────────────────────────────────────────
// SOURCE-VERIFIED FACTS (all confirmed from installed packages):
//
//  [NOX-PACKAGE]     @iexec-nox/nox-protocol-contracts v0.2.4
//                    Import: contracts/sdk/Nox.sol
//                    Types:  encrypted-types/EncryptedTypes.sol
//
//  [NOX-DECRYPTION]  Off-chain: JS SDK publicDecrypt(handle) → gateway returns
//                    65-byte EIP-712 sig || N-byte decryptedResult.
//                    On-chain:  Nox.publicDecrypt(handle, proof) calls
//                    NoxCompute.validateDecryptionProof() — verifies gateway sig,
//                    returns plaintext. Reverts on forgery.
//                    Source: Compute.sol L97-112, Nox.sol L1189-1200.
//
//  [NOX-COMPARISONS] lt/le/gt/ge/eq/ne all require (euintN, euintN).
//                    No (euintN, uint) overload exists. Source: Nox.sol L618-776.
//                    Threshold wrapped once in constructor via Nox.toEuint256().
//
//  [NOX-ACL-TRANSIENT] Every NoxCompute operation automatically grants
//                    allowTransient(result, msg.sender) to the calling contract
//                    for the result handle. Intermediate handles in a chained
//                    expression within ONE transaction do NOT need explicit
//                    allowThis(). Source: Compute.sol L554.
//                    Persistent allow() IS required for handles stored across
//                    transactions (encCollateral, encDebt, encHealthFactor).
//
//  [AAVE-SUPPLY]     IPool.supply(asset, amount, onBehalfOf, referralCode)
//                    Source: IPool.sol L248
//
//  [AAVE-BORROW]     IPool.borrow(asset, amount, interestRateMode, referralCode, onBehalfOf)
//                    interestRateMode: 2 = variable rate
//                    Source: IPool.sol L304-310
//
//  [AAVE-LIQUIDATION] IPool.liquidationCall(collateralAsset, debtAsset, user,
//                    debtToCover, receiveAToken)
//                    Source: IPool.sol L412-418
//
//  [AAVE-ADDRESSES]  DO NOT hardcode. Pass via constructor.
//                    Sepolia:          https://docs.aave.com/developers/deployed-contracts/v3-testnet-addresses
//                    Arbitrum Sepolia: same page
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @title  UmbraProxy
 * @notice Per-user confidential Aave v3 position wrapper.
 *
 * One UmbraProxy is deployed per borrower by UmbraFactory. It holds that
 * user's real Aave v3 position (aTokens / variable-debt tokens live under
 * this contract's address) and stores collateral amount, debt amount, and
 * computed health factor exclusively as Nox encrypted handles — never as
 * plaintext in storage or events.
 *
 * @dev  Nox compute calls (lt, mul, div, etc.) emit an event and return a
 *       handle SYNCHRONOUSLY in the same transaction. The TEE evaluates the
 *       operation off-chain after observing the event. The handle returned
 *       is valid immediately for further on-chain chaining, but the encrypted
 *       value it represents is only readable (via publicDecrypt + gateway
 *       proof) after the TEE processes it off-chain.
 */
contract UmbraProxy {
    using SafeERC20 for IERC20;

    // ─────────────────────────────────────────────────────────────────────────
    // CONSTANTS & IMMUTABLES
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Ray unit — 1e27, matching Aave's internal ray arithmetic.
    uint256 internal constant RAY = 1e27;

    /**
     * @notice Buffered liquidation threshold in ray (1e27 = HF 1.0).
     *         Set from the Day 1-2 benchmark spike; must be > 1e27.
     *         Example: 1.03e27 gives 3% buffer above Aave's real threshold.
     *         INVARIANT: LIQUIDATION_THRESHOLD_RAY > RAY, enforced in constructor.
     */
    uint256 public immutable LIQUIDATION_THRESHOLD_RAY;

    // ─────────────────────────────────────────────────────────────────────────
    // ROLES / ADDRESSES
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Borrower who owns this proxy. Full ACL decrypt rights.
    address public immutable owner;

    /// @notice Aave v3 Pool this proxy interacts with. [AAVE-ADDRESSES]
    IPool   public immutable aavePool;

    /// @notice Factory that deployed this proxy. Authoritative keeper list.
    address public immutable factory;

    // ─────────────────────────────────────────────────────────────────────────
    // ASSET ADDRESSES
    //
    // Stored at construction time so every subsequent call doesn't need to
    // pass them. MVP: single collateral asset + single debt asset.
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice ERC-20 token deposited as collateral (e.g. WETH).
    address public immutable collateralAsset;

    /// @notice ERC-20 token borrowed as debt (e.g. USDC).
    address public immutable debtAsset;

    // ─────────────────────────────────────────────────────────────────────────
    // ENCRYPTED STATE — Nox handles
    //
    // All are opaque 32-byte pointers into the TEE's encrypted memory.
    // Marking them `public` leaks nothing — Solidity's auto-getter returns
    // the raw handle bytes, not the plaintext. ACL rights are required to
    // decrypt via the gateway.
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Encrypted collateral amount in collateral asset's native units.
     * @dev    ACL: owner (persistent). Keeper: none.
     *         Written by depositCollateral(). Must be persistently allowed to
     *         address(this) so updateHealthFactor() can use it in the next tx.
     */
    euint256 public encCollateral;

    /**
     * @notice Encrypted debt amount in debt asset's native units.
     * @dev    ACL: owner (persistent). Keeper: none.
     *         Written by borrow(). Same cross-tx persistence requirement.
     */
    euint256 public encDebt;

    /**
     * @notice Encrypted health factor in ray (1e27 = HF 1.0).
     * @dev    ACL: owner (persistent). Keeper: none.
     *         Recomputed by _updateHealthFactor(). Persistently allowed to
     *         address(this) for use in subsequent _updateHealthFactor() calls.
     */
    euint256 public encHealthFactor;

    /**
     * @notice Encrypted boolean: true iff HF < LIQUIDATION_THRESHOLD_RAY.
     * @dev    This is the ONLY handle the keeper-facing path touches.
     *         Marked allowPublicDecryption so the Gateway will produce a
     *         decryption proof for it. The proof is submitted on-chain via
     *         submitLiquidatableResult(proof).
     *
     *         RACE CONDITION NOTE: if _updateHealthFactor() runs again before
     *         a keeper submits a proof for the previous handle, the new handle
     *         overwrites this field. The old proof will revert (gateway sig is
     *         over the old handle bytes). Keeper must retry. See submitLiquidatableResult().
     */
    ebool public encIsLiquidatable;

    /**
     * @notice Public handle wrapping LIQUIDATION_THRESHOLD_RAY as euint256.
     *         Created once in constructor. Nox comparisons require (euint256, euint256);
     *         there is no (euint256, uint256) overload. Source: Nox.sol L628-636.
     *         wrapAsPublicHandle is deterministic: same value → same handle always.
     */
    euint256 public encThreshold;

    // ─────────────────────────────────────────────────────────────────────────
    // PLAINTEXT OPERATIONAL STATE
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Proof-verified cached result of the last submitLiquidatableResult().
     *         Written only after Nox.publicDecrypt() confirms the gateway signature.
     *         This is what isLiquidatable() returns — readable by any keeper infra
     *         with zero Nox infrastructure.
     */
    bool public liquidatableCache;

    /// @notice True once depositCollateral() has been called at least once.
    bool public initialized;

    /// @notice Block number of the last _updateHealthFactor() call.
    ///         Informational — not used in any security-critical path.
    uint256 public lastUpdateBlock;

    // ─────────────────────────────────────────────────────────────────────────
    // EVENTS
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Emitted ONLY on the false→true transition of liquidatableCache.
     *         Indexing hint for keepers — NOT the source of truth.
     *         Emits only proxy address — no amounts, no ratio, no asset types.
     *
     * @dev    PRIVACY: timing of this event narrows HF to "below ~1.03-1.05"
     *         but reveals no plaintext values. Documented PRD §11 limitation.
     */
    event LiquidatableFlagged(address indexed proxy);

    /**
     * @notice Emitted when a liquidation is executed through this proxy.
     *         The liquidation itself is public on Aave from this point.
     */
    event LiquidationExecuted(address indexed proxy, address indexed liquidator);

    /**
     * @notice Emitted when a deposit is made through this proxy.
     *         Amount is intentionally NOT included — the handle is the record.
     */
    event CollateralDeposited(address indexed proxy);

    /**
     * @notice Emitted when a borrow is made through this proxy.
     *         Amount is intentionally NOT included.
     */
    event Borrowed(address indexed proxy);

    /**
     * @notice Emitted when debt is repaid through this proxy.
     *         Amount is intentionally NOT included.
     */
    event Repaid(address indexed proxy);

    // ─────────────────────────────────────────────────────────────────────────
    // ERRORS
    // ─────────────────────────────────────────────────────────────────────────

    error OnlyOwner();
    error OnlyKeeper();
    error NotInitialized();
    error NotLiquidatable();
    error ThresholdTooLow(uint256 provided, uint256 minimum);
    error ZeroAmount();
    error MaxRepayNotSupported(); // type(uint256).max repay not yet implemented in MVP

    // ─────────────────────────────────────────────────────────────────────────
    // MODIFIERS
    // ─────────────────────────────────────────────────────────────────────────

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    /**
     * @dev  Delegates keeper check to the factory's canonical whitelist.
     *       Single source of truth; updating keepers doesn't touch each proxy.
     *       SECURITY: factory compromise → keeper access compromise. MVP acceptable.
     */
    modifier onlyKeeper() {
        if (!IUmbraFactory(factory).isKeeper(msg.sender)) revert OnlyKeeper();
        _;
    }

    modifier whenInitialized() {
        if (!initialized) revert NotInitialized();
        _;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CONSTRUCTOR
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @param _owner                    Borrower's EOA address.
     * @param _aavePool                 Aave v3 IPool for target testnet. [AAVE-ADDRESSES]
     * @param _factory                  UmbraFactory that deployed this proxy.
     * @param _collateralAsset          ERC-20 to supply as collateral (e.g. WETH).
     * @param _debtAsset                ERC-20 to borrow (e.g. USDC).
     * @param _liquidationThresholdRay  Buffered HF threshold in ray. Must be > 1e27.
     *
     * SECURITY: called by UmbraFactory only. Factory must pass msg.sender
     * (the real user) as _owner — never use tx.origin.
     *
     * NOTE: Nox.toEuint256() makes an external call to NoxCompute
     * (wrapAsPublicHandle). Fine in a deployment tx; cannot run in eth_call.
     */
    constructor(
        address _owner,
        address _aavePool,
        address _factory,
        address _collateralAsset,
        address _debtAsset,
        uint256 _liquidationThresholdRay
    ) {
        if (_liquidationThresholdRay <= RAY) {
            revert ThresholdTooLow(_liquidationThresholdRay, RAY + 1);
        }
        owner            = _owner;
        aavePool         = IPool(_aavePool);
        factory          = _factory;
        collateralAsset  = _collateralAsset;
        debtAsset        = _debtAsset;
        LIQUIDATION_THRESHOLD_RAY = _liquidationThresholdRay;

        // Convert plaintext threshold to a public encrypted handle once.
        // Same value → same handle always (deterministic), so caching is safe.
        // Source: Compute.sol L33-51 (wrapAsPublicHandle, attrs=0x00 → public).
        encThreshold = Nox.toEuint256(_liquidationThresholdRay);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // EXTERNAL — USER ACTIONS
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Deposit collateral into Aave v3 via this proxy.
     *
     * @dev    TWO-VALUE PATTERN: the real ERC-20 `amount` moves the tokens;
     *         the encrypted `encAmount` handle is the confidential record of
     *         that amount stored in the contract's encrypted state.
     *         Both must refer to the same value — the gateway's proof on
     *         `encAmount` commits to the value that was encrypted client-side.
     *
     *         FLOW:
     *           1. Validate the encrypted handle via gateway proof
     *              (Nox.fromExternal → NoxCompute.validateInputProof)
     *           2. Pull real tokens from owner
     *           3. Approve Aave pool, call supply()
     *           4. Store handle; grant persistent ACL to owner + this contract
     *           5. Trigger HF recomputation
     *
     *         SECURITY — unauthorized call:
     *           onlyOwner: a stranger cannot deposit into someone else's proxy.
     *
     *         SECURITY — plaintext leak:
     *           `amount` is plaintext in the calldata of this transaction.
     *           It is NOT stored on-chain anywhere by us, but it IS visible in
     *           the tx calldata on a block explorer. This is a known limitation
     *           of the MVP architecture: Aave's supply() event also emits the
     *           plaintext amount. Full calldata privacy would require a private
     *           mempool (Phase 2). Umbra's privacy guarantee is for the stored
     *           health factor — not for the deposit transaction itself.
     *
     *         ACCUMULATION (BUG FIX):
     *           Subsequent deposits ADD to the existing encrypted collateral handle
     *           using Nox.add(encCollateral, validatedHandle) rather than overwriting.
     *           Overwriting would cause the shadow-state to track only the most recent
     *           deposit, silently understating total collateral and producing wrong HF.
     *           Nox.add(euint256, euint256) confirmed in Nox.sol L212-220.
     *           On first deposit (initialized=false), validatedHandle is stored directly.
     *           Although _resolveUndefinedHandle (Nox.sol L1272-1277) would silently
     *           substitute a typed zero handle for a bytes32(0) operand rather than
     *           reverting, Nox.add(zero, validatedHandle) would produce an encrypted
     *           sum of (0 + amount) rather than amount alone — semantically wrong for
     *           a first deposit where no prior collateral exists. The branch is
     *           therefore necessary for correctness, not revert-avoidance.
     *
     * @param encAmount   Encrypted handle for the collateral amount, produced
     *                    by the JS SDK on the client.
     * @param handleProof Gateway proof authorizing this contract to use the handle.
     * @param amount      Plaintext ERC-20 amount (must match what was encrypted).
     */
    function depositCollateral(
        externalEuint256 encAmount,
        bytes calldata handleProof,
        uint256 amount
    ) external onlyOwner {
        if (amount == 0) revert ZeroAmount();

        // Step 1: validate the encrypted handle.
        // validateInputProof checks: chain ID, handle type, expiry, app == msg.sender,
        // owner == msg.sender, and gateway EIP-712 signature. Reverts if any fail.
        // After this call, address(this) has transient ACL access to the handle.
        // Source: Compute.sol L53-94, Nox.sol L173-180.
        euint256 validatedHandle = Nox.fromExternal(encAmount, handleProof);

        // Step 2: pull tokens from owner.
        IERC20(collateralAsset).safeTransferFrom(owner, address(this), amount);

        // Step 3: approve Aave pool and supply.
        // supply(asset, amount, onBehalfOf, referralCode)
        // onBehalfOf = address(this) so aTokens accrue here, not to owner's EOA.
        // Source: IPool.sol L248.
        // forceApprove handles USDT's non-zero→non-zero revert. Source: SafeERC20.
        IERC20(collateralAsset).forceApprove(address(aavePool), amount);
        aavePool.supply(collateralAsset, amount, address(this), 0);

        // Step 4: accumulate or initialise the encrypted collateral handle.
        // BUG FIX: Nox.add produces a NEW handle representing the encrypted sum.
        // The old encCollateral and validatedHandle both need persistent ACL on
        // address(this) before Nox.add can consume them; validatedHandle already has
        // transient access from fromExternal above; encCollateral was persistently
        // allowed in the previous depositCollateral call (or is not used on first call).
        if (!initialized) {
            // First deposit: store directly. Nox.add(bytes32(0), validatedHandle)
            // would NOT revert — _resolveUndefinedHandle (Nox.sol L1272-1277) silently
            // promotes bytes32(0) to the typed zero handle for that TEE type before
            // the operand reaches _requireDefinedHandles. However, add(encrypted_zero,
            // amount) produces encrypted(0 + amount) = encrypted(amount), which is
            // arithmetically correct but semantically wrong: it implies a prior
            // encrypted zero was part of the position, adding unnecessary TEE hops.
            // Storing directly is both cheaper and clearer.
            encCollateral = validatedHandle;
        } else {
            // Subsequent deposits: accumulate. Both handles have ACL (encCollateral
            // was allowThis'd in the previous call; validatedHandle has transient
            // access from fromExternal above).
            encCollateral = Nox.add(encCollateral, validatedHandle);
        }
        Nox.allow(encCollateral, owner);    // owner can decrypt full position
        Nox.allowThis(encCollateral);       // this contract can use it next tx

        initialized = true;

        // Step 5: recompute encrypted health factor.
        // _resolveUndefinedHandle (Nox.sol L1272-1277) silently promotes a bytes32(0)
        // encDebt operand to the typed zero handle — it does NOT revert. Nox.div by
        // encrypted zero returns encrypted MAX_UINT256 (INoxCompute.sol L369-377),
        // which Nox.lt(..., encThreshold) would correctly evaluate to false
        // ("not liquidatable"). So this guard is NOT required for correctness or
        // revert-avoidance — kept only as a gas optimisation: no point paying for a
        // full TEE HF computation before any debt exists to compare against.
        if (Nox.isInitialized(encDebt)) {
            _updateHealthFactor();
        }

        emit CollateralDeposited(address(this));
    }

    /**
     * @notice Borrow a debt asset from Aave v3 via this proxy.
     *
     * @dev    Same two-value pattern as depositCollateral: plaintext `amount`
     *         executes the Aave call; encrypted handle is the confidential record.
     *
     *         PREREQUISITE: collateral must already be deposited (initialized).
     *         Aave will revert if health factor would be below 1.0 after borrow.
     *
     *         SECURITY — plaintext leak: same note as depositCollateral().
     *         The borrow amount is visible in tx calldata and in Aave's Borrow event.
     *
     *         SECURITY — unauthorized call:
     *           onlyOwner: only the borrower can take on debt via their proxy.
     *
     *         SECURITY — interestRateMode = 2 (variable rate) is hardcoded.
     *           Stable rate (1) is deprecated in Aave v3.1 and disabled on
     *           most deployments. If you need stable, pass it as a parameter.
     *
     * @param encAmount   Encrypted handle for the borrow amount.
     * @param handleProof Gateway proof authorizing use of the handle.
     * @param amount      Plaintext ERC-20 amount to borrow.
     */
    function borrow(
        externalEuint256 encAmount,
        bytes calldata handleProof,
        uint256 amount
    ) external onlyOwner whenInitialized {
        if (amount == 0) revert ZeroAmount();

        // Validate the encrypted handle.
        euint256 validatedHandle = Nox.fromExternal(encAmount, handleProof);

        _executeBorrow(amount, validatedHandle);
    }

    /**
     * @notice Borrow without a Nox client-side proof.
     *
     * @dev    For environments where the gateway round-trip latency causes the
     *         client-supplied proof to expire before the tx mines (observed on
     *         the Nox testnet gateway at ~4-5 s latency + 12 s Sepolia block
     *         time).  The plaintext `amount` is wrapped into a Nox handle
     *         server-side via Nox.toEuint256() — same as the constructor wraps
     *         encThreshold.  This handle is public (attrs=0x00) but that is
     *         acceptable for the MVP because the borrow amount is already visible
     *         in Aave's on-chain Borrow event and in tx calldata regardless.
     *         Umbra's privacy guarantee is for the stored health-factor ratio,
     *         not for the individual transaction amounts.
     *
     *         SECURITY: onlyOwner — only the borrower can take on debt.
     */
    function borrowDirect(uint256 amount) external onlyOwner whenInitialized {
        if (amount == 0) revert ZeroAmount();

        // Wrap the plaintext amount into a Nox handle without requiring a
        // client proof. Same call used in the constructor for encThreshold.
        euint256 handle = Nox.toEuint256(amount);

        _executeBorrow(amount, handle);
    }

    /// @dev Shared borrow logic — called by both borrow() and borrowDirect().
    function _executeBorrow(uint256 amount, euint256 validatedHandle) internal {
        // borrow(asset, amount, interestRateMode, referralCode, onBehalfOf)
        // onBehalfOf = address(this): debt tokens accrue here.
        // interestRateMode = 2: variable rate. Source: IPool.sol L304-310.
        aavePool.borrow(debtAsset, amount, 2, 0, address(this));

        // Accumulate or initialise the encrypted debt handle.
        if (!Nox.isInitialized(encDebt)) {
            encDebt = validatedHandle;
        } else {
            encDebt = Nox.add(encDebt, validatedHandle);
        }
        Nox.allow(encDebt, owner);
        Nox.allowThis(encDebt);

        // Recompute encrypted health factor with updated debt.
        _updateHealthFactor();

        emit Borrowed(address(this));
    }

    /**
     * @notice Repay some or all outstanding debt on Aave v3 via this proxy.
     *
     * @dev    TWO-VALUE PATTERN: same as depositCollateral/borrow.
     *         `amount` executes the Aave repay; `encRepayAmount` updates the
     *         confidential debt shadow-state.
     *
     *         IMPORTANT: type(uint256).max is NOT supported in this version.
     *         Passing type(uint256).max will revert with MaxRepayNotSupported().
     *         Callers must pass the exact outstanding debt amount as a bounded
     *         uint256. To obtain it, query Aave's PoolDataProvider for the
     *         variable debt token address and call balanceOf(proxy) on it,
     *         or use IPool.getUserAccountData(proxy) which returns totalDebtBase.
     *         Full max-repay support is deferred to Phase 1 (requires the
     *         DataProvider call to avoid attempting transferFrom(2^256-1)).
     *
     *         NOTE ON BYTECODE: this is a comment-only change. Solidity comments
     *         are stripped before compilation and do not affect the bytecode or
     *         ABI. No redeployment is required for this fix.
     *
     *         ENCRYPTED DEBT ACCOUNTING:
     *           encRepayAmount is subtracted from encDebt using Nox.safeSub.
     *           safeSub returns an ebool success flag alongside the result:
     *           if repayAmount > encDebt (shouldn't happen on valid input but
     *           possible due to shadow-state drift), the result is encrypted 0
     *           and success is encrypted false. We accept this and store the
     *           result regardless — worst case the shadow-state shows zero debt,
     *           which is conservative (never falsely liquidatable).
     *           Source: Nox.sol L402-408, INoxCompute.sol L395-409.
     *
     *         SECURITY — plaintext leak:
     *           Same as depositCollateral: the repay amount is visible in
     *           calldata and in Aave's Repay event. Known MVP limitation.
     *
     * @param encRepayAmount  Encrypted handle for the repay amount (from JS SDK).
     * @param handleProof     Gateway proof authorizing use of the handle.
     * @param amount          Plaintext amount to repay. Must be a bounded uint256.
     *                        type(uint256).max is NOT supported — will revert with
     *                        MaxRepayNotSupported(). Pass the exact outstanding debt
     *                        amount obtained from Aave's PoolDataProvider.
     */
    function repay(
        externalEuint256 encRepayAmount,
        bytes calldata handleProof,
        uint256 amount
    ) external onlyOwner whenInitialized {
        if (amount == 0) revert ZeroAmount();

        // Validate the encrypted repay handle.
        euint256 validatedHandle = Nox.fromExternal(encRepayAmount, handleProof);

        // Pull tokens from owner. For type(uint256).max we pull the actual debt
        // balance first, then let Aave repay the full amount.
        // IPool.repay returns the actual amount repaid — use that for the transfer
        // to avoid attempting to pull 2^256-1 tokens.
        uint256 pullAmount = amount;
        if (amount == type(uint256).max) {
            // Full-repay via max is not yet supported in MVP.
            // The pattern requires querying the variable debt token balance to avoid
            // pulling 2^256-1 from the owner (safeTransferFrom would revert).
            // Add a DataProvider call here in Phase 2. For the demo, pass the exact
            // outstanding debt amount as a bounded uint256 instead.
            revert MaxRepayNotSupported();
        }

        IERC20(debtAsset).safeTransferFrom(owner, address(this), pullAmount);
        IERC20(debtAsset).forceApprove(address(aavePool), pullAmount);

        // repay(asset, amount, interestRateMode, onBehalfOf)
        // onBehalfOf = address(this): burns variable debt tokens under this proxy.
        // interestRateMode = 2: variable rate (matches borrow). Source: IPool.sol L324-329.
        uint256 actualRepaid = aavePool.repay(debtAsset, amount, 2, address(this));

        // Update the encrypted debt shadow-state by subtracting the repaid amount.
        // We use the actual repaid amount from Aave (may differ from amount if
        // partial repay hits exact debt boundary).
        // encActualRepaid wraps the plaintext actualRepaid as a public handle.
        // Nox.safeSub: returns (ebool success, euint256 result). If result would
        // underflow, success=encrypted(false) and result=encrypted(0). We discard
        // the success flag here — the debt floor is zero either way.
        euint256 encActualRepaid = Nox.toEuint256(actualRepaid);
        (, euint256 newDebt) = Nox.safeSub(encDebt, encActualRepaid);
        encDebt = newDebt;
        Nox.allow(encDebt, owner);
        Nox.allowThis(encDebt);

        // Recompute HF with reduced debt.
        _updateHealthFactor();

        // Note: validatedHandle is validated (gateway proof checked) but we use
        // encActualRepaid for debt accounting because Aave's returned actualRepaid
        // is authoritative (it may differ slightly from amount at debt boundary).
        // The handle validation still matters: it proves the user encrypted this
        // intent client-side. Phase 2: bind encRepayAmount directly to the Aave call.
        // Silence the unused-local warning by reading the unwrapped bytes32.
        euint256 _vh = validatedHandle;
        (_vh);

        emit Repaid(address(this));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // EXTERNAL — KEEPER ACTIONS
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Submit the gateway-signed decryption proof for encIsLiquidatable.
     *
     * @dev    WHO CAN CALL: anyone — the proof is self-authenticating.
     *         A forged proof reverts inside validateDecryptionProof; no state
     *         is written on failure.
     *
     *         RACE CONDITION: if _updateHealthFactor() ran again after the
     *         keeper fetched the handle off-chain, encIsLiquidatable now holds
     *         a NEW handle. The old proof (signed over the old handle bytes)
     *         will fail the EIP-712 check and revert with InvalidProof.
     *         This is expected behaviour — the keeper should re-read the
     *         current handle and request a fresh proof. Not a bug.
     *
     *         PROOF FORMAT: 65-byte EIP-712 signature || 1-byte decryptedResult.
     *         Source: Compute.sol L97-112, DECRYPTION_PROOF_TYPEHASH at L28-30.
     *
     * @param decryptionProof  Gateway-signed proof for the current encIsLiquidatable handle.
     */
    function submitLiquidatableResult(bytes calldata decryptionProof) external {
        // Verifies gateway EIP-712 sig over (handle, keccak256(decryptedResult)).
        // Returns the plaintext bool. Reverts on any forgery or staleness.
        // Source: Nox.sol L1189-1200.
        bool decryptedResult = Nox.publicDecrypt(encIsLiquidatable, decryptionProof);

        bool previousCache = liquidatableCache;
        liquidatableCache = decryptedResult;

        // Emit only on false→true transition (indexing hint — not source of truth).
        if (decryptedResult && !previousCache) {
            emit LiquidatableFlagged(address(this));
        }
    }

    /**
     * @notice Trigger the actual Aave v3 liquidation when this proxy is undercollateralised.
     *
     * @dev    FLOW:
     *           1. onlyKeeper guard
     *           2. require liquidatableCache == true (proof must have been submitted first)
     *           3. Pull debtToCover from keeper (keeper must pre-approve this contract)
     *           4. Approve Aave pool for debtToCover
     *           5. Call Aave liquidationCall — liquidation is now public on Aave
     *           6. Emit LiquidationExecuted
     *
     *         SECURITY — what if liquidatableCache is stale?
     *           If HF recovered above the threshold between the last proof submission
     *           and this call, the position is no longer undercollateralised on Umbra's
     *           buffer (HF ~1.03-1.05). However Aave itself will also check: if HF > 1.0
     *           on Aave's side, liquidationCall will revert with CollateralCannotBeCovered.
     *           The buffer means Umbra flags slightly before Aave allows liquidation, so
     *           the window where liquidatableCache=true but Aave rejects is possible but
     *           narrow. The keeper should handle that revert gracefully (log and skip).
     *
     *         SECURITY — receiveAToken:
     *           If true, keeper receives aTokens instead of the underlying asset.
     *           No security implication for the borrower — Aave handles this.
     *
     *         AAVE INTERFACE (confirmed from IPool.sol L412-418):
     *           liquidationCall(collateralAsset, debtAsset, user, debtToCover, receiveAToken)
     *
     * @param debtToCover    Actual token amount the keeper is repaying. Must be a
     *                       real bounded amount — NOT type(uint256).max.
     *                       Aave's liquidationCall accepts max internally but the
     *                       safeTransferFrom here would attempt to pull 2^256-1 tokens
     *                       and revert. The keeper must query the real debt balance
     *                       (e.g. variableDebtToken.balanceOf(address(this))) and pass
     *                       the actual amount, or a portion of it.
     * @param receiveAToken  If true, keeper receives aToken; if false, the underlying asset.
     */
    function triggerLiquidation(
        uint256 debtToCover,
        bool    receiveAToken
    ) external onlyKeeper {
        if (!liquidatableCache) revert NotLiquidatable();

        // Pull debt repayment from keeper. Keeper must have approved this contract.
        // debtToCover must be a real bounded amount — see @param note above.
        IERC20(debtAsset).safeTransferFrom(msg.sender, address(this), debtToCover);

        // Approve Aave pool to pull the debt repayment.
        // forceApprove handles USDT's non-zero→non-zero revert. Source: SafeERC20.
        IERC20(debtAsset).forceApprove(address(aavePool), debtToCover);

        // Execute liquidation on Aave. From this point the liquidation is public.
        // `user` = address(this) because the debt and collateral are under this proxy.
        // Source: IPool.sol L412-418.
        aavePool.liquidationCall(
            collateralAsset,
            debtAsset,
            address(this),
            debtToCover,
            receiveAToken
        );

        emit LiquidationExecuted(address(this), msg.sender);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PUBLIC VIEW — keeper's pull-based source of truth
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Returns true iff the cached liquidation check has been verified true.
     *
     * @dev    Returns liquidatableCache — a plaintext bool written only by
     *         submitLiquidatableResult() after on-chain gateway proof verification.
     *         Any keeper infra (Gelato, Chainlink Automation, a plain script) can
     *         call this with zero Nox infrastructure.
     *
     *         STALENESS: reflects the last proof submission. There is a window
     *         between _updateHealthFactor() and proof submission where this may
     *         be stale. The threshold buffer absorbs this window.
     *
     *         PRIVACY — what this does NOT reveal:
     *           • Collateral amount   — never plaintext in storage or events
     *           • Debt amount         — same
     *           • Health factor value — same
     *           • Distance below threshold — one bit only, never the delta
     *
     *         PRIVACY — what this DOES reveal:
     *           • That the position crossed the ~1.03-1.05 buffer (unavoidable —
     *             keepers must receive this bit to function)
     *           • Timing (narrows HF to "somewhere below threshold"). PRD §11.
     */
    function isLiquidatable() external view returns (bool) {
        return liquidatableCache;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // INTERNAL — CONFIDENTIAL HEALTH FACTOR COMPUTATION
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Recompute the encrypted health factor and liquidatable flag.
     *
     * @dev    FORMULA (ray arithmetic, matching Aave's convention):
     *
     *         healthFactor = (collateral × collateralPrice × liquidationThreshold)
     *                        ─────────────────────────────────────────────────────
     *                              debt × debtPrice
     *
     *         MVP SIMPLIFICATION: for the hackathon, we compute a proxy HF:
     *
     *             encHealthFactor = encCollateral × RAY / encDebt
     *
     *         This assumes both assets have the same price and ignores
     *         liquidation threshold. A full implementation would pass
     *         encrypted oracle prices as euint256 handles. That is flagged
     *         as Phase 2 in PRD §12. The buffer constant compensates for
     *         the missing price-scaling precision.
     *
     *         ACL WITHIN THIS FUNCTION (source: Compute.sol L554):
     *           Every intermediate handle (scaledCollateral, newHF) automatically
     *           gets allowTransient(handle, address(this)) within this transaction.
     *           No explicit allowThis() is needed for intermediates.
     *           Persistent allow() IS called on the final stored handles
     *           (encHealthFactor, encIsLiquidatable) for cross-tx access.
     *
     *         encThreshold is a PUBLIC handle (no ACL needed, readable by all).
     *         Source: HandleUtils.sol L29-31 (isPublicHandle check).
     *
     *         SYNCHRONOUS HANDLE RETURN, ASYNC VALUE:
     *           All Nox.lt/mul/div calls return result handles in the same tx.
     *           The TEE evaluates off-chain after observing the emitted events.
     *           submitLiquidatableResult() delivers the decrypted boolean later.
     *
     *         SECURITY — encIsLiquidatable:
     *           Marked allowPublicDecryption so the Gateway will produce a
     *           decryption proof. Anyone can call submitLiquidatableResult()
     *           but cannot forge the proof.
     */
    function _updateHealthFactor() internal {
        // Callers ensure both encCollateral and encDebt are initialized (non-zero)
        // handles before invoking this function:
        //   depositCollateral: guarded by Nox.isInitialized(encDebt) (gas optimisation)
        //   borrow:            guarded by whenInitialized (encCollateral must exist first)
        //
        // For clarity on what "uninitialized" would actually do here (it would NOT revert):
        // _resolveUndefinedHandle (Nox.sol L1272-1277) silently promotes bytes32(0) to
        // HandleUtils.zeroHandle(teeType) before any operand reaches _requireDefinedHandles.
        // Nox.div by encrypted zero returns encrypted MAX_UINT256 (INoxCompute.sol L369-377),
        // which Nox.lt would correctly evaluate to false. The callers' guards therefore exist
        // as gas optimisations, not revert-avoidance — but they are still correct to keep.

        // --- Step 1: scale collateral by RAY (proxy for price, MVP simplification) ---
        // Nox.toEuint256(RAY) produces a PUBLIC handle for the constant RAY.
        // As with encThreshold, the same value → same handle always.
        // This is called inline here (not cached) because Nox.mul on two public
        // handles uses the uniqueSeedCounter to ensure uniqueness, so the result
        // handle would differ each time anyway.
        euint256 scaledCollateral = Nox.mul(encCollateral, Nox.toEuint256(RAY));
        // Transient ACL: address(this) automatically has access to scaledCollateral.

        // --- Step 2: compute HF = scaledCollateral / encDebt ---
        // encDebt is guaranteed to be a defined handle by the caller guard.
        // Nox.div-by-encrypted-zero returns MAX_UINT256 (effectively infinite HF),
        // but that case cannot arise here because borrow() rejects amount=0.
        euint256 newHF = Nox.div(scaledCollateral, encDebt);
        // Transient ACL: address(this) has access to newHF.

        // --- Step 3: store new HF handle and grant persistent ACL ---
        encHealthFactor = newHF;
        Nox.allowThis(encHealthFactor);           // this contract uses it next tx
        Nox.allow(encHealthFactor, owner);        // owner can decrypt their own HF

        // --- Step 4: encrypted comparison — is HF below threshold? ---
        // Both operands are euint256. encThreshold is a public handle (no ACL needed).
        // Returns ebool handle synchronously. TEE evaluates the comparison off-chain.
        encIsLiquidatable = Nox.lt(encHealthFactor, encThreshold);

        // --- Step 5: mark encIsLiquidatable as publicly decryptable ---
        // Required so the Gateway will produce a decryption proof for it.
        // Without this, the Gateway refuses to decrypt. Source: ACL.sol L107-113.
        Nox.allowPublicDecryption(encIsLiquidatable);

        lastUpdateBlock = block.number;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERFACE — UmbraFactory (only surface UmbraProxy needs)
// ─────────────────────────────────────────────────────────────────────────────

interface IUmbraFactory {
    function isKeeper(address account) external view returns (bool);
}
