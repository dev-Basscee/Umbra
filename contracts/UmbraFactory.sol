// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import {UmbraProxy} from "./UmbraProxy.sol";

/**
 * @title  UmbraFactory
 * @notice Deploys and tracks one UmbraProxy per user.
 *         Also serves as the canonical keeper whitelist that all deployed
 *         proxies delegate their onlyKeeper check to.
 *
 * @dev    DESIGN — single factory, many proxies:
 *           One keeper list here instead of per-proxy lists means:
 *           • Adding/removing a keeper is O(1) regardless of how many proxies exist.
 *           • A deployed proxy cannot have its keeper list manipulated independently.
 *           • The factory owner is the only trust assumption beyond Aave and Nox.
 *
 *         SECURITY — factory owner:
 *           The factory owner can add/remove keepers and change the default
 *           threshold. They cannot: withdraw funds from proxies, override
 *           ACL on encrypted handles, or interact with Aave on a user's behalf
 *           (those paths are gated onlyOwner on the proxy, where owner = the user).
 *
 *         SECURITY — proxy deployment:
 *           deployProxy() passes msg.sender as the proxy owner — never tx.origin.
 *           Each user can only have one proxy (enforced by the proxyOf mapping).
 */
contract UmbraFactory {

    // ─────────────────────────────────────────────────────────────────────────
    // STATE
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Owner of this factory (deployer). Can manage keepers + defaults.
    address public owner;

    /// @notice Aave v3 IPool address passed to every deployed proxy.
    ///         Set once at construction. [AAVE-ADDRESSES]
    address public immutable aavePool;

    /**
     * @notice Default liquidation threshold (ray) passed to new proxies.
     *         Updatable by factory owner as benchmark data improves.
     *         INVARIANT: must be > 1e27 (checked in UmbraProxy constructor).
     */
    uint256 public defaultThresholdRay;

    /// @notice user address → their deployed UmbraProxy address (0 if none).
    mapping(address => address) public proxyOf;

    /// @notice keeper address → authorised flag.
    mapping(address => bool) private _keepers;

    // ─────────────────────────────────────────────────────────────────────────
    // EVENTS
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Emitted when a new proxy is deployed.
     *         Address-only — no asset amounts, no threshold value emitted.
     */
    event ProxyDeployed(address indexed user, address indexed proxy);

    /// @notice Emitted when a keeper is added to the whitelist.
    event KeeperAdded(address indexed keeper);

    /// @notice Emitted when a keeper is removed from the whitelist.
    event KeeperRemoved(address indexed keeper);

    /// @notice Emitted when the default threshold is updated.
    event DefaultThresholdUpdated(uint256 newThresholdRay);

    /// @notice Emitted when factory ownership is transferred.
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    // ─────────────────────────────────────────────────────────────────────────
    // ERRORS
    // ─────────────────────────────────────────────────────────────────────────

    error OnlyOwner();
    error ProxyAlreadyExists(address user, address existingProxy);
    error ZeroAddress();
    error ThresholdTooLow(uint256 provided, uint256 minimum);

    // ─────────────────────────────────────────────────────────────────────────
    // MODIFIERS
    // ─────────────────────────────────────────────────────────────────────────

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CONSTRUCTOR
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @param _aavePool            Aave v3 IPool address. [AAVE-ADDRESSES]
     * @param _defaultThresholdRay Initial default threshold in ray. Must be > 1e27.
     *                             Set from the Day 1-2 latency benchmark.
     *
     * Example for 3% buffer: _defaultThresholdRay = 1.03e27 = 1_030_000_000_000_000_000_000_000_000
     */
    constructor(address _aavePool, uint256 _defaultThresholdRay) {
        if (_aavePool == address(0)) revert ZeroAddress();
        if (_defaultThresholdRay <= 1e27) {
            revert ThresholdTooLow(_defaultThresholdRay, 1e27 + 1);
        }
        owner               = msg.sender;
        aavePool            = _aavePool;
        defaultThresholdRay = _defaultThresholdRay;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PROXY DEPLOYMENT
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Deploy a new UmbraProxy for the caller.
     *
     * @dev    One proxy per user — reverts if caller already has one.
     *         Uses msg.sender (not tx.origin) as the proxy owner.
     *
     *         The constructor of UmbraProxy makes an external call to NoxCompute
     *         (Nox.toEuint256 → wrapAsPublicHandle) to initialise encThreshold.
     *         This means deployProxy() itself costs the gas for that NoxCompute
     *         call in addition to the proxy deployment. Expected and acceptable.
     *
     *         SECURITY — what the factory owner CANNOT do:
     *           The factory owner sets the threshold and keeper list, but once a
     *           proxy is deployed, its `owner` immutable is set to the user's
     *           address. The factory has no privileged path into depositCollateral,
     *           borrow, or triggerLiquidation on the proxy.
     *
     * @param collateralAsset  ERC-20 address of the collateral token (e.g. WETH).
     * @param debtAsset        ERC-20 address of the debt token (e.g. USDC).
     * @return proxy           Address of the newly deployed UmbraProxy.
     */
    function deployProxy(
        address collateralAsset,
        address debtAsset
    ) external returns (address proxy) {
        if (proxyOf[msg.sender] != address(0)) {
            revert ProxyAlreadyExists(msg.sender, proxyOf[msg.sender]);
        }
        if (collateralAsset == address(0) || debtAsset == address(0)) revert ZeroAddress();

        UmbraProxy p = new UmbraProxy(
            msg.sender,           // owner   = the user, not the factory
            aavePool,
            address(this),        // factory = this contract (for isKeeper lookup)
            collateralAsset,
            debtAsset,
            defaultThresholdRay
        );

        proxy = address(p);
        proxyOf[msg.sender] = proxy;

        emit ProxyDeployed(msg.sender, proxy);
    }

    /**
     * @notice Deploy a proxy with a custom threshold, overriding the factory default.
     *         Useful if a specific user needs a wider or narrower buffer.
     *
     * @dev    onlyOwner — only the factory operator can set non-default thresholds
     *         in MVP. Phase 2 could allow users to choose within a bounded range.
     *
     *         SECURITY: a malicious factory owner could set threshold = RAY+1 (just
     *         above 1.0), giving almost zero TEE latency margin. Document as a known
     *         trust assumption. Mitigated in Phase 2 with governance/time-lock.
     */
    function deployProxyWithThreshold(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 thresholdRay
    ) external onlyOwner returns (address proxy) {
        if (proxyOf[user] != address(0)) {
            revert ProxyAlreadyExists(user, proxyOf[user]);
        }
        if (collateralAsset == address(0) || debtAsset == address(0) || user == address(0)) {
            revert ZeroAddress();
        }
        // Threshold floor check is also enforced in UmbraProxy constructor,
        // but check here too so we get the factory's error, not the proxy's.
        if (thresholdRay <= 1e27) revert ThresholdTooLow(thresholdRay, 1e27 + 1);

        UmbraProxy p = new UmbraProxy(
            user,
            aavePool,
            address(this),
            collateralAsset,
            debtAsset,
            thresholdRay
        );

        proxy = address(p);
        proxyOf[user] = proxy;

        emit ProxyDeployed(user, proxy);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // KEEPER MANAGEMENT
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Add an address to the keeper whitelist.
     *
     * @dev    Called by factory owner only. For MVP this is a simple trusted set.
     *         Phase 2: replace with staking/slashing contract or Gelato/Chainlink
     *         native integration (both can call isLiquidatable() as a pure view,
     *         making them compatible with zero changes here).
     *
     *         SECURITY — keeper capabilities on a proxy:
     *           • Can call submitLiquidatableResult() — anyone can, proof-gated
     *           • Can call triggerLiquidation() — onlyKeeper, liquidatableCache must be true
     *           • Cannot call depositCollateral() or borrow() — those are onlyOwner
     *           • Cannot read collateral/debt/HF values — ACL not granted to keepers
     */
    function addKeeper(address keeper) external onlyOwner {
        if (keeper == address(0)) revert ZeroAddress();
        _keepers[keeper] = true;
        emit KeeperAdded(keeper);
    }

    /**
     * @notice Remove an address from the keeper whitelist.
     * @dev    Does NOT retroactively invalidate in-flight transactions from
     *         that keeper. A removed keeper's pending triggerLiquidation() txs
     *         will fail the onlyKeeper check only if they land after this removal.
     */
    function removeKeeper(address keeper) external onlyOwner {
        _keepers[keeper] = false;
        emit KeeperRemoved(keeper);
    }

    /**
     * @notice Returns whether `account` is an authorised keeper.
     *
     * @dev    Called by UmbraProxy.onlyKeeper modifier for every proxy deployed
     *         by this factory. This is a view function — no state change.
     *
     *         SECURITY: this is the single point of trust for keeper authorization
     *         across all proxies. Compromising the factory owner allows fake keepers
     *         to be whitelisted. However, a fake keeper can only call
     *         triggerLiquidation() — which itself requires liquidatableCache=true
     *         (i.e., a gateway-verified proof must have been submitted first).
     *         So the worst case for a rogue keeper is triggering liquidation on
     *         a position that is genuinely below the threshold — the buffer means
     *         it's near (but not yet at) Aave's real liquidation point.
     */
    function isKeeper(address account) external view returns (bool) {
        return _keepers[account];
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CONFIGURATION
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Update the default threshold applied to newly deployed proxies.
     *         Does NOT retroactively affect existing proxies (their threshold
     *         is immutable once deployed).
     *
     * @param newThresholdRay  New default threshold in ray. Must be > 1e27.
     */
    function setDefaultThreshold(uint256 newThresholdRay) external onlyOwner {
        if (newThresholdRay <= 1e27) revert ThresholdTooLow(newThresholdRay, 1e27 + 1);
        defaultThresholdRay = newThresholdRay;
        emit DefaultThresholdUpdated(newThresholdRay);
    }

    /**
     * @notice Transfer factory ownership.
     *
     * @dev    Two-step transfer is safer but out of scope for hackathon MVP.
     *         Phase 2: replace with OZ Ownable2Step.
     */
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}
