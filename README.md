# Umbra — Confidential Liquidation Shield for Aave

> **WTF Hackathon — Summer Edition · DeFi Track (Aave / Confidential Lending)**
> Built on iExec Nox Protocol · Deployed on Ethereum Sepolia

---

## What Is Umbra?

Umbra hides a borrower's collateral ratio and health factor from public view on Aave v3, revealing them only to authorized liquidation keepers at the exact moment a position becomes liquidatable.

On standard Aave, anyone in the world can query your collateral amount, your debt amount, and your health factor in real time. Liquidation bots watch this data constantly and pre-position transactions the instant your health factor approaches 1.0 — extracting the maximum liquidation bonus, often worsening your outcome through front-running and cascading liquidations. Institutions, DAOs, and privacy-conscious borrowers have no recourse.

Umbra closes that gap. It wraps Aave v3 in a confidential layer powered by iExec's Nox Protocol (Intel TDX TEE) so that your position's internal state — collateral, debt, health factor — exists only as encrypted handles on-chain. No plaintext value is ever written to a public storage slot or emitted in a public event. The only thing that ever becomes public is a single bit: **"this position is now liquidatable"** — and only at the moment it actually is.

Zero changes to Aave's contracts. Zero changes to the user's wallet.

---

## The Problem

Aave, like nearly every lending protocol on Ethereum, is fully transparent by design. This is acceptable for retail. It is a serious problem for:

- **Institutions and funds** borrowing at scale, whose positions telegraph strategy to competitors watching the mempool and on-chain data.
- **Any borrower near a liquidation threshold**, who is actively stalked by MEV/liquidation bots that pre-position transactions the instant health factor crosses 1.0.
- **Treasuries and DAOs** using Aave for leverage, whose risk posture becomes visible to anyone tracking their wallet address.

This is the exact gap iExec's own Nox documentation names as a flagship justification for the protocol: *"A lending protocol that doesn't expose collateral ratios to liquidation bots."* Umbra is that protocol.

---

## Architecture

### Core design decisions

**Per-user proxy, not a pooled vault.**
A single shared vault holding all users' collateral would replace one problem with a worse one: it creates a custodial protocol that must be trusted independently of Aave, with a large blast radius if compromised. Instead, `UmbraFactory` deploys one `UmbraProxy` contract per user. Each proxy holds only that user's Aave position. A bug in one proxy cannot cross-contaminate other users' funds. Aave sees each proxy as a normal borrower.

**Confidentiality via Nox handles, not circuit logic.**
Real collateral amounts, debt amounts, and the computed health factor exist only as `euint256` / `ebool` encrypted handles — 32-byte opaque pointers into the iExec TEE's encrypted state. Nothing plaintext about a position is ever written to a public storage slot or emitted in a public event. Encrypted arithmetic (multiply, divide, compare) executes inside an Intel TDX Trusted Execution Environment. The handle is returned synchronously; the plaintext result is never exposed on-chain.

**Pull-based `isLiquidatable()` as the keeper source of truth.**
A plain `public view` function returns the proof-verified `liquidatableCache` boolean. Any keeper infrastructure — Gelato, Chainlink Automation, a bare shell script — can call it with zero Nox infrastructure. A `LiquidatableFlagged` event fires only on the `false → true` transition as a cheap indexing hint, but it is never the source of truth.

**Threshold buffer, not exact HF 1.0.**
The "liquidatable" flag fires at a buffered health factor (default: **1.03×**) ahead of Aave's real liquidation threshold. This gives the Nox TEE round-trip and ACL grant time to resolve before the position is genuinely undercollateralized. The buffer constant is configurable — set from a Day 1–2 latency benchmark, not a hardcoded guess.

---

## How It Works

```
User Wallet
    │
    │  depositCollateral(encHandle, proof, amount)
    │  borrow(encHandle, proof, amount)
    ▼
UmbraProxy  ──────────────────────────────────────────────────────┐
    │                                                              │
    │  supply(WETH, amount, proxy, 0)                             │  Nox TEE
    │  borrow(USDC, amount, 2, 0, proxy)       encCollateral ────►│
    ▼                                          encDebt       ────►│  mul / div / lt
Aave v3 IPool                                 encThreshold  ────►│
    │                                                             │◄── encHealthFactor
    │  aTokens + variableDebtTokens                              │◄── encIsLiquidatable
    │  live under proxy address                                   │
    │                                         allowPublicDecryption
    │
    ▼
Keeper Bot
    │  isLiquidatable() → false (healthy)
    │  isLiquidatable() → true  (threshold crossed)
    │
    │  submitLiquidatableResult(gatewayProof)
    │  triggerLiquidation(debtToCover, receiveAToken)
    ▼
Aave v3 IPool.liquidationCall(...)
    │
    ▼
  Liquidation is public from this point — but only after threshold is crossed,
  never before. No pre-warning window for bots.
```

---

## Contracts

### `UmbraFactory.sol`
Deploys and tracks one `UmbraProxy` per user. Serves as the canonical keeper whitelist that all proxies delegate their `onlyKeeper` check to — one list, updated once, applied to every proxy ever deployed.

| Function | Access | Description |
|---|---|---|
| `deployProxy(collateral, debt)` | Anyone | Deploys a new proxy for `msg.sender`. One per user. |
| `deployProxyWithThreshold(...)` | Owner | Deploy with a custom HF threshold for a specific user. |
| `addKeeper(address)` | Owner | Whitelist a keeper address. |
| `removeKeeper(address)` | Owner | Remove a keeper. |
| `isKeeper(address) → bool` | View | Called by proxy `onlyKeeper` modifier. |
| `setDefaultThreshold(ray)` | Owner | Update threshold for future proxies (existing proxies are immutable). |
| `proxyOf(user) → address` | View | Returns a user's proxy address (`address(0)` if none). |

### `UmbraProxy.sol`
Per-user contract. Holds the real Aave v3 position (aTokens and variable debt tokens live under this address). Stores all position state as Nox encrypted handles.

| Function | Access | Description |
|---|---|---|
| `depositCollateral(encAmount, proof, amount)` | Owner | Validates Nox handle, pulls WETH, supplies to Aave, accumulates `encCollateral`, recomputes HF. |
| `borrow(encAmount, proof, amount)` | Owner | Validates handle, borrows from Aave, accumulates `encDebt`, recomputes HF. |
| `repay(encRepayAmount, proof, amount)` | Owner | Validates handle, pulls USDC, repays Aave, subtracts from `encDebt` via `Nox.safeSub`. |
| `submitLiquidatableResult(proof)` | Anyone | Submits gateway-signed decryption proof. Verifies via `Nox.publicDecrypt`. Writes `liquidatableCache`. |
| `triggerLiquidation(debtToCover, receiveAToken)` | Keeper | Requires `liquidatableCache == true`. Pulls debt from keeper, calls `aavePool.liquidationCall`. |
| `isLiquidatable() → bool` | View | Returns `liquidatableCache`. Pull-based keeper source of truth. |

#### Encrypted state variables

| Variable | Type | ACL | Description |
|---|---|---|---|
| `encCollateral` | `euint256` | Owner: decrypt. Contract: use across tx. | Cumulative collateral in native units. |
| `encDebt` | `euint256` | Owner: decrypt. Contract: use across tx. | Cumulative debt in native units. |
| `encHealthFactor` | `euint256` | Owner: decrypt. Contract: use across tx. | `collateral × 1e27 / debt` in ray. |
| `encIsLiquidatable` | `ebool` | Public decryption allowed. | `HF < LIQUIDATION_THRESHOLD_RAY`. |
| `encThreshold` | `euint256` | Public handle. | Plaintext threshold wrapped once in constructor. |

#### Health factor formula (MVP)

```
encHealthFactor = encCollateral × 1e27 / encDebt
```

Both operations execute inside the Nox TEE. The plaintext result never touches the EVM. A full implementation would incorporate encrypted oracle prices and per-asset liquidation thresholds (Phase 2).

---

## Deployed Contracts — Ethereum Sepolia

| Contract | Address |
|---|---|
| **UmbraFactory** | [`0xc882c86cb65a1b41fbeded2f887764b62910503f`](https://sepolia.etherscan.io/address/0xc882c86cb65a1b41fbeded2f887764b62910503f) |
| **UmbraProxy** (demo wallet) | [`0xe77Aa09E34E86c1Ce46bdf969a10cfC65CC9dF8a`](https://sepolia.etherscan.io/address/0xe77Aa09E34E86c1Ce46bdf969a10cfC65CC9dF8a) |
| **Aave v3 IPool** | `0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951` |
| **NoxCompute** | `0x24Ef36Ec5b626D7DCD09a98F3083c2758F0F77bF` |

| Token | Address | Decimals | Role |
|---|---|---|---|
| WETH | `0xC558DBdd856501FCd9aaF1E62eae57A9F0629a3c` | 18 | Collateral |
| USDC | `0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0` | 6 | Debt |

**Liquidation threshold:** `1 030 000 000 000 000 000 000 000 000` (1.03 × 10²⁷ ray = HF 1.03 buffer)

---

## Privacy Guarantees

### What a block explorer shows on the proxy

| Field | What Etherscan shows | Plaintext exposed? |
|---|---|---|
| `encCollateral` | `0x3a7f...` (32-byte handle) | ❌ No |
| `encDebt` | `0x91c2...` (32-byte handle) | ❌ No |
| `encHealthFactor` | `0x4d88...` (32-byte handle) | ❌ No |
| `encIsLiquidatable` | `0x7b1a...` (32-byte handle) | ❌ No |
| `isLiquidatable()` | `false` (until threshold crossed) | ⚠️ One bit only |
| `initialized` | `true` | ✅ Known (fact of borrowing) |

### What the ACL enforces

- **Owner** — can decrypt `encCollateral`, `encDebt`, `encHealthFactor` via the Nox gateway. No other address can.
- **Keeper** — can request a decryption proof for `encIsLiquidatable` only (marked `allowPublicDecryption`). Never sees the underlying collateral, debt, or HF values.
- **Everyone else** — sees only opaque handle bytes. No meaningful data.

### Known limitations (documented, not hidden)

- Deposit and borrow amounts are visible in **transaction calldata** and in Aave's `Supply`/`Borrow` events. Umbra hides the *stored position state* — not the individual transaction inputs. Full calldata privacy requires a private mempool (Phase 2).
- The timing of a `LiquidatableFlagged` event narrows the health factor to "somewhere below 1.03×" but reveals no exact value.
- Public oracle prices remain on-chain. An observer could theoretically infer rough position health from price movement correlated with liquidation timing. Confidential oracle feeds are flagged as Phase 2.

---

## Nox Protocol Integration

Umbra is built on [iExec's Nox Protocol](https://docs.iex.ec/nox-protocol) — a TEE-based on-chain confidentiality layer using Intel TDX.

### Packages used

| Package | Version | Purpose |
|---|---|---|
| `@iexec-nox/nox-protocol-contracts` | `0.2.4` | Solidity library (`Nox.sol`) + encrypted types |
| `encrypted-types` | `0.0.4` | `euint256`, `ebool`, `externalEuint256` value types |
| `@iexec-nox/nox-hardhat-plugin` | `0.2.0` | Hardhat 3 integration for Nox networks |
| `@iexec-nox/handle` | `0.1.0-beta.13` | JS SDK for encryption and gateway proof requests |

### Key Nox primitives used in contracts

| Primitive | Where used | What it does |
|---|---|---|
| `Nox.fromExternal(handle, proof)` | `depositCollateral`, `borrow`, `repay` | Validates gateway-signed input proof — proves the handle was encrypted by the right client for the right contract |
| `Nox.add(euint256, euint256)` | `depositCollateral`, `borrow` | Encrypted addition — accumulates deposits/borrows |
| `Nox.safeSub(euint256, euint256)` | `repay` | Encrypted subtraction with underflow flag — safe debt reduction |
| `Nox.mul(euint256, euint256)` | `_updateHealthFactor` | Scales collateral by RAY inside TEE |
| `Nox.div(euint256, euint256)` | `_updateHealthFactor` | Computes HF ratio inside TEE |
| `Nox.lt(euint256, euint256)` | `_updateHealthFactor` | Encrypted comparison — produces `ebool` liquidatable flag |
| `Nox.toEuint256(uint256)` | Constructor, `repay` | Wraps a plaintext constant as a public encrypted handle |
| `Nox.allow(handle, address)` | Throughout | Grants persistent ACL decrypt rights across transactions |
| `Nox.allowThis(handle)` | Throughout | Grants the contract itself persistent access to its own handles |
| `Nox.allowPublicDecryption(ebool)` | `_updateHealthFactor` | Marks `encIsLiquidatable` so the gateway will produce a proof for it |
| `Nox.publicDecrypt(ebool, proof)` | `submitLiquidatableResult` | Verifies gateway EIP-712 signature, returns plaintext bool |

### Async execution model

Nox compute calls (`mul`, `div`, `lt`, etc.) return a **handle synchronously** in the same transaction. The TEE evaluates the operation off-chain after observing the emitted compute event. The handle is valid for further on-chain chaining immediately, but the encrypted value it represents is only readable (via `publicDecrypt` + gateway proof) after the TEE processes it — typically within a few seconds on testnet.

This means there is always a window between when `_updateHealthFactor()` runs and when the keeper can submit a valid decryption proof. The threshold buffer (HF 1.03×) is sized to absorb that window.

---

## Repository Structure

```
Umbra/
├── contracts/
│   ├── UmbraFactory.sol       # Deploys + tracks proxies; keeper whitelist
│   └── UmbraProxy.sol         # Per-user confidential Aave position wrapper
│
├── scripts/
│   ├── deploy.ts              # Deploy UmbraFactory to Ethereum Sepolia
│   └── setup.ts               # Post-deploy: addKeeper + deployProxy
│
├── keeper/
│   └── keeperBot.js           # Reference Node.js keeper bot
│
├── deployments/
│   └── sepolia.json           # All addresses, full ABIs, frontend + backend guide
│
├── INTEGRATION.md             # Complete integration reference for frontend + backend devs
├── hardhat.config.ts          # Hardhat 3 config — Ethereum Sepolia, viaIR, Nox plugin
├── tsconfig.json              # TypeScript — NodeNext modules for Hardhat 3
├── .env.example               # Template for all required environment variables
└── package.json               # Dependencies
```

---

## Getting Started

### Prerequisites

- Node.js 18+
- A wallet with Sepolia ETH ([faucet](https://cloud.google.com/application/web3/faucet/ethereum/sepolia))

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```bash
DEPLOYER_PK=0x<your_private_key>
ETH_SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
FACTORY_ADDRESS=0xc882c86cb65a1b41fbeded2f887764b62910503f
```

### 3. Compile contracts

```bash
npx hardhat compile
```

### 4. Deploy a fresh factory (optional — one is already live)

```bash
npx hardhat run scripts/deploy.ts --network ethSepolia
```

### 5. Add keeper + deploy your proxy

```bash
npx hardhat run scripts/setup.ts --network ethSepolia
```

This adds your wallet as a keeper and deploys a `UmbraProxy` for it. Copy the printed proxy address into `.env` as `PROXY_ADDRESS`.

### 6. Get test tokens

Go to [https://staging.aave.com/faucet/](https://staging.aave.com/faucet/) → switch to **Ethereum Sepolia** → mint **WETH** and **USDC** to your wallet address.

### 7. Run the keeper bot

```bash
KEEPER_PK=0x<key> \
RPC_URL=https://ethereum-sepolia-rpc.publicnode.com \
FACTORY_ADDRESS=0xc882c86cb65a1b41fbeded2f887764b62910503f \
DEBT_ASSET=0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0 \
node keeper/keeperBot.js
```

---

## Keeper Bot

The reference keeper bot (`keeper/keeperBot.js`) implements the full liquidation watch loop:

1. **Discovery** — on startup, scans all `ProxyDeployed` events from the factory to collect every known proxy address. Watches for new ones in real time.

2. **Poll loop** (every 15 seconds by default) — for each proxy:
   - Calls `isLiquidatable()` — plain view, no Nox infrastructure required
   - If `false`: requests a fresh decryption proof from the Nox gateway for `encIsLiquidatable`, submits it via `submitLiquidatableResult(proof)` to keep `liquidatableCache` current
   - If `true`: executes the liquidation

3. **Proof submission**:
   ```
   handle = proxy.encIsLiquidatable()          // read bytes32 handle
   result = NoxHandle.publicDecrypt(handle)     // gateway decrypts, returns {proof, value}
   proxy.submitLiquidatableResult(result.proof) // verified on-chain via EIP-712 sig
   ```

4. **Liquidation execution**: queries the proxy's debt token balance, approves the proxy to pull `debtToCover`, calls `triggerLiquidation(debtToCover, false)`.

5. **Race condition handling**: if `_updateHealthFactor()` ran between reading the handle and submitting the proof, the gateway signature is stale and the contract reverts with `InvalidProof`. The bot catches this and retries up to 3 times with a fresh handle.

The bot is **pull-based** — it polls `isLiquidatable()` as the source of truth. It also listens for `LiquidatableFlagged` events as an optimisation to react immediately without waiting for the next poll interval. Missing an event (reorg, RPC hiccup) does not break the system — the polling loop catches it regardless.

---

## Security Properties

### What the factory owner can do
- Add and remove keepers
- Update the default threshold for future proxy deployments
- Deploy proxies with custom thresholds on behalf of users

### What the factory owner cannot do
- Withdraw funds from any proxy (no privileged path into `depositCollateral`, `borrow`, or `triggerLiquidation`)
- Override ACL on encrypted handles
- Interact with Aave on a user's behalf (all user-action functions are `onlyOwner` on the proxy, where `owner` = the user's own address)

### What a keeper can do
- Submit decryption proofs for `encIsLiquidatable` (anyone can — proof is self-authenticating)
- Call `triggerLiquidation` when `liquidatableCache == true`

### What a keeper cannot do
- Read collateral, debt, or health factor values (ACL not granted)
- Trigger liquidation on a healthy position (`liquidatableCache` must be `true`, which requires a valid gateway-verified proof)
- Forge a decryption proof (EIP-712 signature from the Nox gateway is verified on-chain)

### Per-user isolation
Each user's funds are held by their own proxy contract. A vulnerability in one proxy cannot affect any other user's position. Umbra never pools user funds.

---

## Known Risks & Mitigations

| Risk | Mitigation |
|---|---|
| TEE latency delays liquidation past Aave's threshold → bad debt | Buffered threshold (HF 1.03×) fires ahead of Aave's real liquidation point. Buffer is set from a measured benchmark, not a guess. |
| Oracle prices are public — timing of `LiquidatableFlagged` leaks approximate HF | Documented limitation. Full mitigation requires confidential oracle feeds (Phase 2). |
| Single keeper centralization in MVP | `isLiquidatable()` is a plain view function — any keeper infra (Gelato, Chainlink Automation, third-party bots) can call it. Phase 2: decentralized keeper set with staking/slashing. |
| Nox gateway downtime | Production version needs a documented fallback (emergency public-mode circuit breaker). Flagged for Phase 1 hardening. |
| Factory owner can whitelist malicious keepers | A rogue keeper can only trigger liquidation on positions where `liquidatableCache == true` — meaning a valid gateway proof was already verified. The threshold buffer means the position is near-but-not-at Aave's real liquidation point. MVP risk, mitigated with governance/time-lock in Phase 1. |
| Deposit/borrow calldata is public | Umbra hides stored position state, not individual transaction inputs. Full calldata privacy requires a private mempool (Phase 2). |

---

## Roadmap

| Phase | Scope |
|---|---|
| **Phase 0 — Hackathon MVP** *(this submission)* | Single collateral/debt pair (WETH/USDC), single keeper, Ethereum Sepolia testnet, simplified HF formula |
| **Phase 1 — Post-hackathon hardening** | Multi-asset support, decentralized keeper set, auditor ACL role, emergency circuit breaker, mainnet security review |
| **Phase 2 — Confidential price-aware liquidation** | Encrypted oracle price inputs to close the timing-inference gap; confidential LTV calculation matching Aave's real formula |
| **Phase 3 — Productization** | Institutional pilot (fund or DAO treasury), formal audit, mainnet deployment |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Smart contracts | Solidity `^0.8.35` |
| Confidentiality | iExec Nox Protocol — Intel TDX TEE, `@iexec-nox/nox-protocol-contracts v0.2.4` |
| Lending backbone | Aave v3 (`@aave/core-v3 v1.19.3`) |
| Access control | OpenZeppelin (`@openzeppelin/contracts v5.6.1`) |
| Build tooling | Hardhat 3 (`v3.11.1`), `@iexec-nox/nox-hardhat-plugin v0.2.0`, viaIR enabled |
| Keeper bot | Node.js, `ethers v6`, `@iexec-nox/handle v0.1.0-beta.13` |
| Frontend (external) | Next.js / React, wagmi / viem, standard MetaMask — no custom wallet required |
| Network | Ethereum Sepolia (chainId 11155111) |

---

## Integration Reference

Frontend and backend developers: see **[INTEGRATION.md](./INTEGRATION.md)** for:
- Complete ABIs (condensed to what's actually called)
- Exact call sequences for every user action
- Nox SDK encryption pattern (`encryptInput`, `decrypt`)
- Keeper bot environment variables
- What Etherscan shows vs. doesn't show (privacy demo proof points)
- Demo-day verification checklist

Machine-readable deployment manifest: **[deployments/sepolia.json](./deployments/sepolia.json)**

---

## Hackathon Disclosure

This project is **new work built entirely during the WTF Hackathon Summer Edition window**. It was not submitted to any prior hackathon, including the previous Vibe Coding Hackathon, and does not reuse code from any prior submission.

The idea of using iExec Nox to hide Aave health factors was conceived and scoped as part of this hackathon. The PRD, all smart contracts (`UmbraFactory.sol`, `UmbraProxy.sol`), the keeper bot, deployment scripts, and all supporting documentation were written during the hackathon period. No pre-existing codebase was brought in.

The only external code used is standard open-source tooling: `@aave/core-v3` interfaces (read-only), `@openzeppelin/contracts` (SafeERC20), and `@iexec-nox/nox-protocol-contracts` (the Nox Solidity library). None of these constitute "existing work" under the hackathon's terms.

---


## License


