/**
 * Umbra setup script — Ethereum Sepolia
 *
 * Runs AFTER the factory is deployed. Does two things:
 *   1. addKeeper(DEPLOYER_PK address) — whitelist the deployer as a keeper for demo
 *   2. deployProxy(WETH, USDC)        — create a UmbraProxy for the deployer's wallet
 *
 * Usage:
 *   npx hardhat run scripts/setup.ts --network ethSepolia
 *
 * Required in .env:
 *   DEPLOYER_PK        — private key (same wallet used to deploy the factory)
 *   FACTORY_ADDRESS    — set after running deploy.ts
 *   ETH_SEPOLIA_RPC_URL
 */

import { network } from "hardhat";
import "dotenv/config";

// ── Ethereum Sepolia token addresses (Aave testnet deployment) ───────────────
// Get test tokens from: https://staging.aave.com/faucet/ → Ethereum Sepolia
// WETH on Eth Sepolia (Aave testnet)
const WETH  = "0xC558DBdd856501FCd9aaF1E62eae57A9F0629a3c";
// USDC on Eth Sepolia (Aave testnet)
const USDC  = "0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0";

const FACTORY_ABI = [
  {
    name: "addKeeper", type: "function", stateMutability: "nonpayable",
    inputs: [{ name: "keeper", type: "address" }], outputs: [],
  },
  {
    name: "deployProxy", type: "function", stateMutability: "nonpayable",
    inputs: [
      { name: "collateralAsset", type: "address" },
      { name: "debtAsset",       type: "address" },
    ],
    outputs: [{ name: "proxy", type: "address" }],
  },
  {
    name: "proxyOf", type: "function", stateMutability: "view",
    inputs: [{ name: "user", type: "address" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    name: "isKeeper", type: "function", stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    name: "owner", type: "function", stateMutability: "view",
    inputs: [], outputs: [{ name: "", type: "address" }],
  },
] as const;

async function main() {
  const factoryAddress = process.env.FACTORY_ADDRESS;
  if (!factoryAddress || factoryAddress === "0x_set_after_deploy") {
    throw new Error("Set FACTORY_ADDRESS in .env first (from the deploy script output)");
  }

  const conn = await network.getOrCreate();
  // @ts-ignore
  const [deployer] = await conn.viem.getWalletClients();
  // @ts-ignore
  const publicClient = await conn.viem.getPublicClient();

  const deployerAddress = deployer.account.address;
  console.log(`\nUmbra setup — Ethereum Sepolia`);
  console.log(`  wallet:  ${deployerAddress}`);
  console.log(`  factory: ${factoryAddress}\n`);

  // ── Step 1: add the deployer wallet as a keeper ──────────────────────────
  console.log(`[1/2] Adding ${deployerAddress} as keeper...`);
  // @ts-ignore
  const addKeeperHash = await deployer.writeContract({
    address: factoryAddress as `0x${string}`,
    abi: FACTORY_ABI,
    functionName: "addKeeper",
    args: [deployerAddress],
  });
  await publicClient.waitForTransactionReceipt({ hash: addKeeperHash });
  console.log(`  ✓ Keeper added (tx: ${addKeeperHash})`);

  // ── Step 2: deploy a UmbraProxy for the deployer's wallet ────────────────
  console.log(`\n[2/2] Deploying UmbraProxy for ${deployerAddress}...`);
  console.log(`  collateral: WETH (${WETH})`);
  console.log(`  debt:       USDC (${USDC})`);

  // @ts-ignore
  const deployProxyHash = await deployer.writeContract({
    address: factoryAddress as `0x${string}`,
    abi: FACTORY_ABI,
    functionName: "deployProxy",
    args: [WETH as `0x${string}`, USDC as `0x${string}`],
  });
  const proxyReceipt = await publicClient.waitForTransactionReceipt({ hash: deployProxyHash });
  console.log(`  ✓ Proxy deployed (tx: ${deployProxyHash})`);

  // Read back the proxy address from the factory mapping
  // @ts-ignore
  const proxyAddress = await publicClient.readContract({
    address: factoryAddress as `0x${string}`,
    abi: FACTORY_ABI,
    functionName: "proxyOf",
    args: [deployerAddress],
  });

  console.log(`\n✓ Setup complete!`);
  console.log(`\n  UmbraProxy address: ${proxyAddress}`);
  console.log(`\nAdd to your .env:`);
  console.log(`  PROXY_ADDRESS=${proxyAddress}`);
  console.log(`\nView on Etherscan:`);
  console.log(`  Factory: https://sepolia.etherscan.io/address/${factoryAddress}`);
  console.log(`  Proxy:   https://sepolia.etherscan.io/address/${proxyAddress}`);
  console.log(`\nNext: get test tokens from https://staging.aave.com/faucet/`);
  console.log(`  → switch to Ethereum Sepolia`);
  console.log(`  → mint WETH and USDC to ${deployerAddress}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
