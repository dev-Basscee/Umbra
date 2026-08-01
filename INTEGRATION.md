# Umbra — Integration Reference

**For frontend and backend developers. Everything you need. Nothing you don't.**

This document covers:
- All deployed addresses (testnet: Ethereum Sepolia, chainId 11155111)
- All contract ABIs, condensed to just the functions you call
- The exact call sequence for every user action
- The Nox SDK pattern for encrypting inputs and decrypting results
- The keeper bot pattern (backend only)

The machine-readable version of everything here is in [`deployments/sepolia.json`](./deployments/sepolia.json).

---

## Deployed Addresses

| Contract | Address | Etherscan |
|---|---|---|
| **UmbraFactory** | `0x43b568a9b05207ad6b1c3950462abdf9962b9921` | [view](https://sepolia.etherscan.io/address/0x43b568a9b05207ad6b1c3950462abdf9962b9921) |
| **UmbraProxy** (demo wallet) | deployed per-user via factory — call `proxyOf(yourAddress)` | — |
| **Aave v3 IPool** | `0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951` | — |
| **NoxCompute** | `0x24Ef36Ec5b626D7DCD09a98F3083c2758F0F77bF` | — |

> **Each user gets their own proxy.** The demo wallet's proxy is shown above.
> To find any user's proxy call `proxyOf(userAddress)` on UmbraFactory (returns `address(0)` if they have no proxy yet).

### Token Addresses (Ethereum Sepolia — Aave testnet)

| Token | Address | Decimals | Role |
|---|---|---|---|
| WETH | `0xC558DBdd856501FCd9aaF1E62eae57A9F0629a3c` | 18 | Collateral |
| USDC | `0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0` | 6 | Debt |

Get test tokens: [https://staging.aave.com/faucet/](https://staging.aave.com/faucet/) → switch to Ethereum Sepolia → mint WETH and USDC.

---

## Network Config

```
Chain ID:    11155111
RPC URL:     https://ethereum-sepolia-rpc.publicnode.com
Explorer:    https://sepolia.etherscan.io
Nox Gateway: https://gateway-testnets.noxprotocol.dev
```

---

## Nox SDK

Install:
```bash
npm install @iexec-nox/handle
```

The `@iexec-nox/handle` package (`v0.1.0-beta.13`) uses a client factory pattern:

```ts
import { createViemHandleClient } from "@iexec-nox/handle";

// Pass a viem walletClient (the connected user's wallet)
const noxClient = createViemHandleClient(walletClient);
```

You will need this client for two things:
1. **Encrypting inputs** before calling `depositCollateral` / `borrow` / `repay`
2. **Decrypting the health factor** for the owner's dashboard view

> ⚠️ Confirm exact method names (`encryptInput`, `decrypt`) against the installed
> `node_modules/@iexec-nox/handle/dist/esm/index.d.ts` — the beta SDK evolves quickly.
> The types file is the authoritative reference.

---

## UmbraFactory ABI (functions you call)

```json
[
  {
    "name": "deployProxy",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      { "name": "collateralAsset", "type": "address" },
      { "name": "debtAsset",       "type": "address" }
    ],
    "outputs": [{ "name": "proxy", "type": "address" }]
  },
  {
    "name": "proxyOf",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [{ "name": "user",    "type": "address" }],
    "outputs": [{ "name": "",        "type": "address" }]
  },
  {
    "name": "isKeeper",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [{ "name": "account", "type": "address" }],
    "outputs": [{ "name": "",        "type": "bool"    }]
  }
]
```

---

## UmbraProxy ABI (functions you call)

### Read (no wallet needed)

```json
[
  {
    "name": "isLiquidatable",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "bool" }]
  },
  {
    "name": "owner",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "address" }]
  },
  {
    "name": "initialized",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "bool" }]
  },
  {
    "name": "encHealthFactor",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "bytes32" }]
  },
  {
    "name": "encIsLiquidatable",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "bytes32" }]
  },
  {
    "name": "collateralAsset",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "address" }]
  },
  {
    "name": "debtAsset",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "address" }]
  },
  {
    "name": "LIQUIDATION_THRESHOLD_RAY",
    "type": "function",
    "stateMutability": "view",
    "inputs":  [],
    "outputs": [{ "name": "", "type": "uint256" }]
  }
]
```

### Write (wallet required)

```json
[
  {
    "name": "depositCollateral",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      { "name": "encAmount",   "type": "bytes32" },
      { "name": "handleProof", "type": "bytes"   },
      { "name": "amount",      "type": "uint256" }
    ],
    "outputs": []
  },
  {
    "name": "borrow",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      { "name": "encAmount",   "type": "bytes32" },
      { "name": "handleProof", "type": "bytes"   },
      { "name": "amount",      "type": "uint256" }
    ],
    "outputs": []
  },
  {
    "name": "repay",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      { "name": "encRepayAmount", "type": "bytes32" },
      { "name": "handleProof",    "type": "bytes"   },
      { "name": "amount",         "type": "uint256" }
    ],
    "outputs": []
  },
  {
    "name": "submitLiquidatableResult",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      { "name": "decryptionProof", "type": "bytes" }
    ],
    "outputs": []
  },
  {
    "name": "triggerLiquidation",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      { "name": "debtToCover",   "type": "uint256" },
      { "name": "receiveAToken", "type": "bool"    }
    ],
    "outputs": []
  }
]
```

### Events

```json
[
  { "name": "CollateralDeposited", "type": "event",
    "inputs": [{ "name": "proxy", "type": "address", "indexed": true }] },
  { "name": "Borrowed",            "type": "event",
    "inputs": [{ "name": "proxy", "type": "address", "indexed": true }] },
  { "name": "Repaid",              "type": "event",
    "inputs": [{ "name": "proxy", "type": "address", "indexed": true }] },
  { "name": "LiquidatableFlagged", "type": "event",
    "inputs": [{ "name": "proxy", "type": "address", "indexed": true }] },
  { "name": "LiquidationExecuted", "type": "event",
    "inputs": [
      { "name": "proxy",      "type": "address", "indexed": true },
      { "name": "liquidator", "type": "address", "indexed": true }
    ] }
]
```

---

## Frontend — Call Sequences

### 1. On wallet connect: check if user has a proxy

```ts
const proxyAddress = await publicClient.readContract({
  address: FACTORY_ADDRESS,
  abi: factoryAbi,
  functionName: "proxyOf",
  args: [userAddress],
});

const hasProxy = proxyAddress !== "0x0000000000000000000000000000000000000000";
```

### 2. Deploy a proxy (first-time users only)

```ts
// User calls deployProxy once. No keeper interaction needed.
await walletClient.writeContract({
  address: FACTORY_ADDRESS,
  abi: factoryAbi,
  functionName: "deployProxy",
  args: [WETH_ADDRESS, USDC_ADDRESS],
});
// Then re-read proxyOf(userAddress) to get the new proxy address.
```

### 3. Deposit collateral

**Step A — ERC-20 approve** (user approves proxy to pull their WETH):
```ts
await walletClient.writeContract({
  address: WETH_ADDRESS,
  abi: erc20Abi,
  functionName: "approve",
  args: [proxyAddress, amount],  // amount in wei (18 decimals)
});
```

**Step B — Encrypt the amount via Nox SDK:**
```ts
// noxClient = createViemHandleClient(walletClient)
// Encrypts `amount` for use by `proxyAddress` contract.
// Returns: { handle: `0x${string}`, proof: `0x${string}` }
const { handle, proof } = await noxClient.encryptInput(amount, "uint256", proxyAddress);
```

**Step C — Call depositCollateral:**
```ts
await walletClient.writeContract({
  address: proxyAddress,
  abi: proxyAbi,
  functionName: "depositCollateral",
  args: [handle, proof, amount],
});
```

### 4. Borrow

Call `borrowDirect` — no client-side Nox encryption required. The contract wraps
the plaintext amount into a Nox handle server-side via `Nox.toEuint256()`, which
avoids gateway proof TTL expiry on high-latency testnets.

```ts
await walletClient.writeContract({
  address: proxyAddress,
  abi: proxyAbi,
  functionName: "borrowDirect",
  args: [borrowAmount],             // uint256 — USDC with 6 decimals
  maxFeePerGas: 5_000_000_000n,     // 5 gwei — ensures next-block inclusion
  maxPriorityFeePerGas: 2_000_000_000n,
});
// Aave sends borrowed USDC directly to the proxy's address.
// For MVP demo: the proxy holds the borrowed USDC.
```

> The original `borrow(bytes32, bytes, uint256)` signature is still present on the
> contract for environments where gateway latency is acceptable. `borrowDirect` is
> the recommended path for all current testnet usage.

### 5. View health factor (owner only)

```ts
// Read the encrypted handle from the proxy
const encHFHandle = await publicClient.readContract({
  address: proxyAddress,
  abi: proxyAbi,
  functionName: "encHealthFactor",
});

// If handle is bytes32(0), no deposit + borrow has occurred yet
if (encHFHandle === "0x0000000000000000000000000000000000000000000000000000000000000000") {
  // Show "no position"
  return;
}

// Decrypt using Nox SDK — only works if connected wallet = proxy owner (ACL-gated)
// Returns the plaintext uint256 health factor in ray (1e27 = HF 1.0)
const rawHF = await noxClient.decrypt(encHFHandle);

// Convert ray → human-readable: divide by 1e27
const hfHuman = Number(rawHF) / 1e27;
// e.g. 1.45 means HF = 1.45
```

### 6. Repay

**Step A — ERC-20 approve** (user approves proxy to pull USDC):
```ts
await walletClient.writeContract({
  address: USDC_ADDRESS,
  abi: erc20Abi,
  functionName: "approve",
  args: [proxyAddress, repayAmount],
});
```

**Step B — Encrypt and call repay:**
```ts
const { handle, proof } = await noxClient.encryptInput(repayAmount, "uint256", proxyAddress);

await walletClient.writeContract({
  address: proxyAddress,
  abi: proxyAbi,
  functionName: "repay",
  args: [handle, proof, repayAmount],
});
```

> **Note:** Pass the exact outstanding debt amount as a bounded `uint256`.
> `type(uint256).max` is explicitly rejected by the contract (`MaxRepayNotSupported` error).
> Do NOT pass `maxUint256`. Query the actual debt balance first if needed.

---

## Frontend — What Etherscan Shows (Privacy Demo)

This is the core demo proof point. On the proxy contract page:
- `encCollateral` → a raw `bytes32` handle — no amount visible
- `encDebt` → a raw `bytes32` handle — no amount visible
- `encHealthFactor` → a raw `bytes32` handle — no ratio visible
- `isLiquidatable()` → `false` (until threshold is crossed)
- `initialized` → `true` (after first deposit)

**What Etherscan does NOT show:** collateral amount, debt amount, health factor value, or any position ratio. Only the owner wallet (ACL-gated via Nox gateway) can decrypt those values.

---

## Backend / Keeper — Environment Variables

```bash
# Required
KEEPER_PK=0x<your_keeper_wallet_private_key>
RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
FACTORY_ADDRESS=0x43b568a9b05207ad6b1c3950462abdf9962b9921
DEBT_ASSET=0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0

# Optional (defaults shown)
POLL_INTERVAL_MS=15000
GAS_LIMIT=500000
```

The keeper wallet (`KEEPER_PK`) must be whitelisted by the factory owner via `addKeeper(keeperAddress)`.
For the demo, the deployer wallet (`0x052B7368BD8Ab8A21223f16ae9152a5a00CBe233`) is already a keeper.

### Run the keeper bot

```bash
node keeper/keeperBot.js
```

Full source: [`keeper/keeperBot.js`](./keeper/keeperBot.js)

---

## Backend / Keeper — What the Bot Does

1. **Discovery** — on startup, scans `ProxyDeployed` events from UmbraFactory to collect all proxy addresses. Also watches for new ones in real time.

2. **Poll loop** (every 15s by default) — for each proxy:
   - Call `proxy.isLiquidatable()` — plain view function, no Nox infra needed
   - If `false`: request a fresh decryption proof from the Nox gateway for `encIsLiquidatable`, submit it via `submitLiquidatableResult(proof)` — this keeps `liquidatableCache` current
   - If `true`: execute the liquidation (see below)

3. **Proof request** (Nox gateway call):
   ```js
   // Import — verified from @iexec-nox/handle/dist/esm/index.d.ts
   // There is NO NoxHandle export. Use createEthersHandleClient.
   const { createEthersHandleClient } = require("@iexec-nox/handle");

   // Initialise once at startup (async — reads chainId to resolve gateway URL)
   // keeper = ethers.Wallet (satisfies AbstractSigner — correct EthersClient type)
   const handleClient = await createEthersHandleClient(keeper);

   // Per-proof call — no second argument (provider bound at client creation)
   const handleBytes32 = await proxy.encIsLiquidatable();
   const result = await handleClient.publicDecrypt(handleBytes32);
   // result.decryptionProof = the proof bytes  (NOT result.proof)
   // result.value           = the bool (for logging only — not used as truth)
   await proxy.submitLiquidatableResult(result.decryptionProof);
   ```

4. **Liquidation** — when `isLiquidatable()` returns `true`:
   - Query the proxy's debt token balance (the variable debt token, not raw ERC-20)
   - Keeper approves the proxy to pull `debtToCover`
   - Call `proxy.triggerLiquidation(debtToCover, false)` — `false` = receive underlying collateral, not aToken
   - Aave handles the rest; liquidation is public from this point on

5. **Race condition handling** — if `_updateHealthFactor()` ran on-chain between when the bot read the handle and when it submitted the proof, the gateway proof will be stale and `submitLiquidatableResult` will revert with `InvalidProof`. The bot catches this and retries (up to 3 times) by re-reading the current handle.

---

## Backend / Keeper — `submitLiquidatableResult` vs `isLiquidatable`

| | `encIsLiquidatable` (handle) | `isLiquidatable()` (view) |
|---|---|---|
| **What it is** | Encrypted boolean computed inside the TEE | Plaintext cached result, written after proof verification |
| **Who reads it** | Keeper bot (to request proof from gateway) | Anyone — keeper infra, Gelato, Chainlink, scripts |
| **Source of truth** | No — the proof-verified cache is | Yes |
| **Nox infra needed** | Yes (gateway proof request) | No |

---

## Key Limitations (MVP / Demo)

| Limitation | Detail |
|---|---|
| **Single collateral / debt pair** | WETH collateral, USDC debt only. Multi-asset is Phase 1. |
| **Simplified HF formula** | `HF = encCollateral × 1e27 / encDebt` — ignores asset prices and liquidation threshold LTV. A full implementation would feed encrypted oracle prices. Documented as Phase 2. |
| **No `type(uint256).max` repay** | Pass the exact outstanding debt amount. `maxUint256` reverts with `MaxRepayNotSupported`. |
| **Deposit/borrow amounts visible in calldata** | `amount` is plaintext in tx calldata. Aave's `Supply`/`Borrow` events also emit it. Umbra hides the *stored position state* — not the individual transaction inputs. Full calldata privacy requires a private mempool (Phase 2). |
| **Single keeper** | MVP uses one whitelisted keeper (the deployer wallet). Phase 1: decentralized keeper set. |
| **Borrowed USDC stays in proxy** | After `borrow()`, USDC is held by the proxy contract. The frontend may need to call an additional `withdraw` function to get it to the user's wallet — this is not yet implemented. For the demo, show the proxy's USDC balance. |

---

## Verification Checklist (for demo day)

- [ ] Factory on Etherscan shows no sensitive data — only keeper list and proxy mapping
- [ ] Proxy on Etherscan shows `encCollateral`, `encDebt`, `encHealthFactor` as opaque `bytes32` — no plaintext
- [ ] `isLiquidatable()` call returns `false` on a healthy position
- [ ] Owner wallet can decrypt `encHealthFactor` via Nox SDK; any other wallet cannot
- [ ] Keeper bot successfully submits a proof and `liquidatableCache` updates

---

## Addresses Summary (copy-paste ready)

```
Network:          Ethereum Sepolia (chainId 11155111)
RPC:              https://ethereum-sepolia-rpc.publicnode.com
Explorer:         https://sepolia.etherscan.io

UmbraFactory:     0x43b568a9b05207ad6b1c3950462abdf9962b9921
UmbraProxy:       deployed per-user — call proxyOf(yourAddress) on the factory
  (deployer)      owner = 0x052B7368BD8Ab8A21223f16ae9152a5a00CBe233

Aave v3 IPool:    0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951
NoxCompute:       0x24Ef36Ec5b626D7DCD09a98F3083c2758F0F77bF
Nox Gateway:      https://gateway-testnets.noxprotocol.dev

WETH (collateral):0xC558DBdd856501FCd9aaF1E62eae57A9F0629a3c
USDC (debt):      0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0

Threshold:        1030000000000000000000000000 (1.03 × 1e27 ray = HF 1.03 buffer)
```
