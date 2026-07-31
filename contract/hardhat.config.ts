import { defineConfig } from "hardhat/config";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import noxPlugin from "@iexec-nox/nox-hardhat-plugin";

// Load .env file so process.env picks up DEPLOYER_PK and RPC URLs
import "dotenv/config";

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, noxPlugin],

  solidity: {
    version: "0.8.35",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // viaIR required for Nox's encrypted-types custom value types
      viaIR: true,
    },
  },

  networks: {
    // ── Local development (default) ─────────────────────────────────────────
    default: {
      type: "edr-simulated",
      chainId: 31337,
    },

    // ── Ethereum Sepolia testnet ─────────────────────────────────────────────
    ethSepolia: {
      type: "http",
      url: process.env.ETH_SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com",
      accounts: process.env.DEPLOYER_PK ? [process.env.DEPLOYER_PK] : [],
      nox: {
        // NoxCompute on Ethereum Sepolia — from Nox.sol L37-39
        noxComputeAddress: "0x24Ef36Ec5b626D7DCD09a98F3083c2758F0F77bF",
        // Correct gateway URL verified from @iexec-nox/handle src/config/networks.ts
        // NETWORK_CONFIGS[11155111].gatewayUrl = "https://gateway-testnets.noxprotocol.dev"
        // Note: this value is used by nox-hardhat-plugin only (for Hardhat test infra).
        // The keeper bot's HandleClient auto-resolves the same URL from chainId,
        // so this hardcoded fallback and the NOX_GATEWAY_URL env var are only
        // needed if you want to override the default for a custom deployment.
        handleGatewayUrl: process.env.NOX_GATEWAY_URL ?? "https://gateway-testnets.noxprotocol.dev",
      },
    },
  },
});
