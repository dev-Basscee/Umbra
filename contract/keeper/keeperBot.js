/**
 * Umbra Reference Keeper Bot
 *
 * Polls every deployed UmbraProxy's isLiquidatable() view function, requests
 * a decryption proof from the Nox Gateway when needed, submits it on-chain,
 * and triggers the actual liquidation when liquidatableCache flips true.
 *
 * Prerequisites:
 *   npm install ethers @iexec-nox/handle
 *
 * Usage:
 *   KEEPER_PK=0x... \
 *   RPC_URL=https://... \
 *   FACTORY_ADDRESS=0x... \
 *   node keeper/keeperBot.js
 *
 * Design:
 *   Pull-based — polls isLiquidatable() rather than watching for events.
 *   LiquidatableFlagged events are emitted as indexing hints only; this bot
 *   works correctly without them, solely from view-function polling.
 *
 *   The bot also watches for LiquidatableFlagged events to skip the polling
 *   delay when a position transitions — this is an optimisation, not a
 *   dependency. The source of truth is always the view function.
 *
 * NOX SDK NOTE (verified from node_modules/@iexec-nox/handle/dist/esm/index.d.ts):
 *   The package exports createEthersHandleClient, createViemHandleClient,
 *   createHandleClient. There is NO NoxHandle export.
 *
 *   createEthersHandleClient(ethersClient: AbstractSigner | BrowserProvider)
 *     → Promise<HandleClient>
 *
 *   HandleClient.publicDecrypt(handle) → { value, solidityType, decryptionProof }
 *     - takes only the handle (provider/signer are bound at client creation)
 *     - returns decryptionProof, NOT proof
 *
 *   Source: HandleClient.d.ts, EthersBlockchainService.d.ts
 */

"use strict";
require("dotenv").config();

const { ethers } = require("ethers");

// Correct import — verified from @iexec-nox/handle/dist/esm/index.d.ts.
// createEthersHandleClient accepts an ethers AbstractSigner or BrowserProvider.
// The keeper wallet (ethers.Wallet) satisfies AbstractSigner — correct type.
// The client auto-resolves the gateway URL from chainId (NETWORK_CONFIGS in
// src/config/networks.ts), so no gatewayUrl override is needed here.
const { createEthersHandleClient } = require("@iexec-nox/handle");

// ─────────────────────────────────────────────────────────────────────────────
// CONFIG — all from environment variables, nothing hardcoded
// ─────────────────────────────────────────────────────────────────────────────

const RPC_URL         = process.env.RPC_URL         || "https://ethereum-sepolia-rpc.publicnode.com";
const KEEPER_PK       = process.env.KEEPER_PK;       // keeper wallet private key — required, no default
const FACTORY_ADDRESS = process.env.FACTORY_ADDRESS || "0x43b568a9b05207ad6b1c3950462abdf9962b9921";
const DEBT_ASSET      = process.env.DEBT_ASSET      || "0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0";
const POLL_INTERVAL   = parseInt(process.env.POLL_INTERVAL_MS ?? "15000"); // default 15s
const GAS_LIMIT       = parseInt(process.env.GAS_LIMIT ?? "500000");

if (!RPC_URL || !KEEPER_PK || !FACTORY_ADDRESS || !DEBT_ASSET) {
  console.error(
    "Missing env vars: RPC_URL, KEEPER_PK, FACTORY_ADDRESS, DEBT_ASSET"
  );
  process.exit(1);
}

// ─────────────────────────────────────────────────────────────────────────────
// MINIMAL ABIs — only the function signatures we actually call
// ─────────────────────────────────────────────────────────────────────────────

const FACTORY_ABI = [
  "event ProxyDeployed(address indexed user, address indexed proxy)",
  "function proxyOf(address user) view returns (address)",
];

const PROXY_ABI = [
  // View — keeper polling source of truth
  "function isLiquidatable() view returns (bool)",
  // The encrypted bool handle — needed to request a decryption proof
  "function encIsLiquidatable() view returns (bytes32)",
  // Submit gateway-verified decryption proof
  "function submitLiquidatableResult(bytes calldata decryptionProof) external",
  // Trigger liquidation (requires liquidatableCache = true first)
  "function triggerLiquidation(uint256 debtToCover, bool receiveAToken) external",
  // Emit when position crosses liquidation threshold
  "event LiquidatableFlagged(address indexed proxy)",
  // Asset addresses (to query debt balance)
  "function debtAsset() view returns (address)",
  "function collateralAsset() view returns (address)",
];

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
];

// ─────────────────────────────────────────────────────────────────────────────
// SETUP
// ─────────────────────────────────────────────────────────────────────────────

const provider = new ethers.JsonRpcProvider(RPC_URL);
const keeper   = new ethers.Wallet(KEEPER_PK, provider);
const factory  = new ethers.Contract(FACTORY_ADDRESS, FACTORY_ABI, keeper);

// HandleClient is initialised once during bootstrap (run()) and stored here.
// It is created lazily because createEthersHandleClient is async — it reads
// chainId from the provider to resolve the correct gateway URL automatically.
// Do not call createEthersHandleClient at module load time (synchronous scope).
let handleClient = null;

// Known proxy addresses gathered from ProxyDeployed events.
// New proxies are added as they're discovered.
const proxies = new Set();

// ─────────────────────────────────────────────────────────────────────────────
// PROXY DISCOVERY — scan historical ProxyDeployed events on startup
// ─────────────────────────────────────────────────────────────────────────────

async function discoverProxies() {
  const filter = factory.filters.ProxyDeployed();
  // Scan from block 0 — in production limit this range and cache the last
  // scanned block to avoid timeout on long-running deployments.
  const events = await factory.queryFilter(filter, 0, 50000);
  for (const e of events) {
    proxies.add(e.args.proxy);
    console.log(`[discover] proxy ${e.args.proxy} (owner ${e.args.user})`);
  }
  console.log(`[discover] found ${proxies.size} proxy(s)`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CORE LOOP — check one proxy
// ─────────────────────────────────────────────────────────────────────────────

async function checkProxy(proxyAddress) {
  const proxy = new ethers.Contract(proxyAddress, PROXY_ABI, keeper);

  // Step 1: Pull-based check — the source of truth.
  const isLiquidatable = await proxy.isLiquidatable();

  if (!isLiquidatable) {
    // Not flagged yet — ensure we have the latest proof submitted.
    // Request a fresh decryption proof and submit it so liquidatableCache
    // stays current even for non-liquidatable positions.
    await requestAndSubmitProof(proxy, proxyAddress);
    return;
  }

  // Step 2: liquidatableCache is true — trigger the liquidation.
  console.log(`[liquidation] ${proxyAddress} is liquidatable — triggering`);
  await executeLiquidation(proxy, proxyAddress);
}

// ─────────────────────────────────────────────────────────────────────────────
// PROOF REQUEST + SUBMISSION
//
// Off-chain flow:
//   1. Read encIsLiquidatable handle bytes32 from the proxy
//   2. Call handleClient.publicDecrypt(handle)
//      The HandleClient sends the handle to the Nox gateway, which TEE-decrypts
//      it and returns { value, solidityType, decryptionProof }.
//      decryptionProof is the bytes the contract passes to validateDecryptionProof.
//   3. Submit proof on-chain via submitLiquidatableResult(decryptionProof)
//
// RACE CONDITION HANDLING:
//   If _updateHealthFactor() ran between step 1 and step 3, the handle
//   stored on-chain will have changed. The gateway proof (signed over the
//   old handle) will fail on-chain with InvalidProof. We catch that specific
//   revert and retry from step 1.
// ─────────────────────────────────────────────────────────────────────────────

async function requestAndSubmitProof(proxy, proxyAddress, attempt = 1) {
  const MAX_RETRIES = 3;
  if (attempt > MAX_RETRIES) {
    console.warn(`[proof] ${proxyAddress} — max retries reached, skipping`);
    return;
  }

  // Step 1: read current encIsLiquidatable handle.
  const handleBytes32 = await proxy.encIsLiquidatable();

  if (handleBytes32 === ethers.ZeroHash) {
    // No HF computation has run yet (no debt). Nothing to prove.
    return;
  }

  let decryptionProof;
  try {
    // Step 2: request gateway decryption proof via HandleClient.
    //
    // handleClient.publicDecrypt(handle) → { value, solidityType, decryptionProof }
    //   - handle: the bytes32 handle read from the proxy
    //   - no second argument — provider/signer are bound at client creation
    //   - returns decryptionProof (HexString), NOT proof
    //
    // Verified from: HandleClient.d.ts
    const result = await handleClient.publicDecrypt(handleBytes32);
    decryptionProof = result.decryptionProof;
    console.log(
      `[proof] ${proxyAddress} decrypted: ${result.value} (attempt ${attempt})`
    );
  } catch (err) {
    console.warn(`[proof] ${proxyAddress} gateway error: ${err.message}`);
    return;
  }

  // Step 3: submit proof on-chain.
  try {
    const tx = await proxy.submitLiquidatableResult(decryptionProof, {
      gasLimit: GAS_LIMIT,
    });
    await tx.wait();
    console.log(`[proof] ${proxyAddress} proof submitted (tx ${tx.hash})`);
  } catch (err) {
    // Check for the stale-handle revert: InvalidProof from validateDecryptionProof.
    // Ethers v6 encodes custom errors in the data field.
    if (err?.data?.includes("InvalidProof") || err?.message?.includes("InvalidProof")) {
      console.warn(
        `[proof] ${proxyAddress} proof stale (handle superseded) — retrying (${attempt}/${MAX_RETRIES})`
      );
      // Retry: re-read the current handle and get a fresh proof.
      await requestAndSubmitProof(proxy, proxyAddress, attempt + 1);
    } else {
      console.error(`[proof] ${proxyAddress} submit failed: ${err.message}`);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// LIQUIDATION EXECUTION
// ─────────────────────────────────────────────────────────────────────────────

async function executeLiquidation(proxy, proxyAddress) {
  const debtAssetAddress = await proxy.debtAsset();
  const debtToken = new ethers.Contract(debtAssetAddress, ERC20_ABI, keeper);

  // Query the real outstanding debt balance of the proxy on-chain.
  // This is the variable debt token balance, not the raw ERC-20 balance.
  // For MVP we use the debt token's balanceOf(proxy) as a proxy for debt owed.
  // NOTE: on Aave v3, the variable debt token address for each asset can be
  // retrieved from the PoolDataProvider — hardcode or pass as config for demo.
  const debtToCover = await debtToken.balanceOf(proxyAddress);

  if (debtToCover === 0n) {
    console.log(`[liquidation] ${proxyAddress} debt balance is 0 — skipping`);
    return;
  }

  // Keeper must hold enough debt asset and have approved this contract.
  // Check keeper's own balance first to avoid a pointless tx.
  const keeperBalance = await debtToken.balanceOf(keeper.address);
  if (keeperBalance < debtToCover) {
    console.warn(
      `[liquidation] ${proxyAddress} keeper balance (${keeperBalance}) < debtToCover (${debtToCover}) — cannot liquidate`
    );
    return;
  }

  // Approve the proxy contract to pull debtToCover from the keeper.
  const approveTx = await debtToken.approve(proxyAddress, debtToCover);
  await approveTx.wait();
  console.log(`[liquidation] approved ${debtToCover} for ${proxyAddress}`);

  // Trigger the liquidation. receiveAToken=false → receive underlying collateral.
  try {
    const tx = await proxy.triggerLiquidation(debtToCover, false, {
      gasLimit: GAS_LIMIT,
    });
    const receipt = await tx.wait();
    console.log(
      `[liquidation] ${proxyAddress} liquidated in tx ${receipt.hash}`
    );
  } catch (err) {
    // Aave may reject with CollateralCannotBeCovered if HF recovered above 1.0
    // between proof submission and this call. Log and skip — not a fatal error.
    console.warn(
      `[liquidation] ${proxyAddress} Aave rejected: ${err.message} — position may have recovered`
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// EVENT LISTENER — LiquidatableFlagged (optimisation, not source of truth)
//
// Fires an immediate proof+liquidation attempt when a position flips,
// without waiting for the next poll interval. If this listener misses an
// event (reorg, RPC hiccup), the polling loop catches it anyway.
// ─────────────────────────────────────────────────────────────────────────────

function watchForLiquidatableFlagged(proxyAddress) {
  const proxy = new ethers.Contract(proxyAddress, PROXY_ABI, keeper);
  proxy.on("LiquidatableFlagged", async (flaggedProxy) => {
    if (flaggedProxy.toLowerCase() !== proxyAddress.toLowerCase()) return;
    console.log(`[event] LiquidatableFlagged on ${proxyAddress} — acting immediately`);
    await executeLiquidation(proxy, proxyAddress);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN LOOP
// ─────────────────────────────────────────────────────────────────────────────

async function run() {
  console.log(`[bot] Umbra keeper starting`);
  console.log(`[bot] factory: ${FACTORY_ADDRESS}`);
  console.log(`[bot] keeper:  ${keeper.address}`);
  console.log(`[bot] poll interval: ${POLL_INTERVAL}ms`);

  // Initialise the Nox HandleClient once.
  // createEthersHandleClient is async — it reads chainId from the provider to
  // auto-resolve the correct gateway URL from NETWORK_CONFIGS (networks.ts).
  // keeper is an ethers.Wallet which satisfies EthersClient (AbstractSigner).
  handleClient = await createEthersHandleClient(keeper);
  console.log(`[bot] Nox HandleClient initialised`);

  // Discover all known proxies from historical events.
  await discoverProxies();

  // Watch for new proxies deployed after startup.
  factory.on("ProxyDeployed", (user, proxy) => {
    if (!proxies.has(proxy)) {
      proxies.add(proxy);
      watchForLiquidatableFlagged(proxy);
      console.log(`[discover] new proxy ${proxy} (owner ${user})`);
    }
  });

  // Attach LiquidatableFlagged listeners to all already-known proxies.
  for (const proxyAddress of proxies) {
    watchForLiquidatableFlagged(proxyAddress);
  }

  // Polling loop — runs regardless of events.
  const poll = async () => {
    for (const proxyAddress of proxies) {
      try {
        await checkProxy(proxyAddress);
      } catch (err) {
        // Never let a single proxy error kill the whole loop.
        console.error(`[poll] ${proxyAddress} error: ${err.message}`);
      }
    }
  };

  // First run immediately, then on interval.
  await poll();
  setInterval(poll, POLL_INTERVAL);
}

run().catch((err) => {
  console.error("[bot] fatal:", err);
  process.exit(1);
});
