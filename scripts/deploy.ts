/**
 * Umbra deployment script — Ethereum Sepolia
 *
 * Deploys UmbraFactory to Ethereum Sepolia.
 *
 * Usage:
 *   npx hardhat run scripts/deploy.ts --network ethSepolia
 *
 * Required env vars (copy .env.example → .env and fill in):
 *   ETH_SEPOLIA_RPC_URL   — Sepolia RPC endpoint
 *   DEPLOYER_PK           — private key of deployer wallet
 *   AAVE_POOL             — Aave v3 IPool on Ethereum Sepolia
 *                           Default: 0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951
 *   THRESHOLD_RAY         — optional, defaults to 1.03e27 (3% buffer)
 *
 * The script prints the factory address — copy it into FACTORY_ADDRESS in
 * your .env for the keeper bot.
 */

import { network } from "hardhat";

// Aave v3 IPool on Ethereum Sepolia
// Source: https://docs.aave.com/developers/deployed-contracts/v3-testnet-addresses
const AAVE_POOL_ETH_SEPOLIA = "0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951";

// 1.03 × 1e27 — 3% buffer above HF 1.0 (adjust after Day 1-2 latency benchmark)
const DEFAULT_THRESHOLD_RAY = BigInt("1030000000000000000000000000");

async function main() {
  const conn = await network.getOrCreate();
  // @ts-ignore — viem client access varies by Hardhat 3 plugin version
  const [deployer] = await conn.viem.getWalletClients();

  const aavePool = process.env.AAVE_POOL ?? AAVE_POOL_ETH_SEPOLIA;

  const thresholdRay = process.env.THRESHOLD_RAY
    ? BigInt(process.env.THRESHOLD_RAY)
    : DEFAULT_THRESHOLD_RAY;

  console.log(`\nDeploying UmbraFactory to Ethereum Sepolia...`);
  console.log(`  deployer:  ${deployer.account.address}`);
  console.log(`  aavePool:  ${aavePool}`);
  console.log(`  threshold: ${thresholdRay.toString()} ray (${Number(thresholdRay) / 1e27}x HF)`);
  console.log(`  network:   Ethereum Sepolia (chainId 11155111)`);
  console.log(`  Nox:       0x24Ef36Ec5b626D7DCD09a98F3083c2758F0F77bF\n`);

  // @ts-ignore
  const publicClient = await conn.viem.getPublicClient();

  // @ts-ignore
  const hash = await deployer.deployContract({
    abi: (await import("../artifacts/contracts/UmbraFactory.sol/UmbraFactory.json")).abi,
    bytecode: (await import("../artifacts/contracts/UmbraFactory.sol/UmbraFactory.json")).bytecode as `0x${string}`,
    args: [aavePool as `0x${string}`, thresholdRay],
  });

  console.log(`  tx hash: ${hash}`);
  console.log(`  waiting for confirmation...`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const factoryAddress = receipt.contractAddress;

  console.log(`\n✓ UmbraFactory deployed at: ${factoryAddress}`);
  console.log(`\nAdd to your .env:`);
  console.log(`  FACTORY_ADDRESS=${factoryAddress}`);
  console.log(`\nVerify on Etherscan:`);
  console.log(`  https://sepolia.etherscan.io/address/${factoryAddress}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
