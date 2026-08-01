// Force Node.js runtime — viem uses Node crypto APIs not available in Edge
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import deploymentManifest from "../../../umbra-deployment.json";

const FACTORY_ABI = deploymentManifest.contracts.UmbraFactory.abi;
const PROXY_ABI = deploymentManifest.contracts.UmbraProxy.abi;
const FACTORY_ADDRESS = deploymentManifest.contracts.UmbraFactory.address;
const RPC_URL = deploymentManifest.backend.rpcUrl;
const BLOCK_EXPLORER = deploymentManifest.network.blockExplorer;

// Viem public client — read-only, no private key needed
const publicClient = createPublicClient({
  chain: sepolia,
  transport: http(RPC_URL),
});

// ── GET /api/keeper ────────────────────────────────────────────────────────────
// Returns real on-chain liquidation status for all known proxy addresses.
// The frontend polls this every 30 s to update the Keeper Status panel.
export async function GET() {
  try {
    // 1. Find all ProxyDeployed events to get the full list of proxies
    const logs = await publicClient.getLogs({
      address: FACTORY_ADDRESS,
      event: {
        type: "event",
        name: "ProxyDeployed",
        inputs: [
          { indexed: true, name: "user", type: "address" },
          { indexed: true, name: "proxy", type: "address" },
        ],
      },
      fromBlock: 0n,
      toBlock: "latest",
    });

    if (!logs || logs.length === 0) {
      return NextResponse.json({
        status: { isRunning: true, proxyCount: 0, liquidatableCount: 0 },
        liquidatableProxies: [],
        allProxies: [],
        timestamp: new Date().toISOString(),
      });
    }

    // 2. For each proxy, read isLiquidatable + lastUpdateBlock from chain
    const proxyAddresses = logs.map((l) => l.args.proxy);

    const results = await Promise.all(
      proxyAddresses.map(async (proxy) => {
        try {
          const [isLiquidatable, lastUpdateBlock, initialized] =
            await Promise.all([
              publicClient.readContract({
                address: proxy,
                abi: PROXY_ABI,
                functionName: "isLiquidatable",
              }),
              publicClient.readContract({
                address: proxy,
                abi: PROXY_ABI,
                functionName: "lastUpdateBlock",
              }),
              publicClient.readContract({
                address: proxy,
                abi: PROXY_ABI,
                functionName: "initialized",
              }),
            ]);

          return {
            proxy,
            isLiquidatable,
            lastUpdateBlock: lastUpdateBlock.toString(),
            initialized,
            explorerUrl: `${BLOCK_EXPLORER}/address/${proxy}`,
          };
        } catch (err) {
          // Proxy call failed (contract may not be deployed yet on this RPC)
          return {
            proxy,
            isLiquidatable: false,
            lastUpdateBlock: null,
            initialized: false,
            error: err.message,
          };
        }
      })
    );

    const liquidatableProxies = results
      .filter((r) => r.isLiquidatable)
      .map((r) => r.proxy);

    return NextResponse.json({
      status: {
        isRunning: true,
        proxyCount: results.length,
        liquidatableCount: liquidatableProxies.length,
      },
      liquidatableProxies,
      allProxies: results,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[Keeper API] Error fetching chain data:", err);
    return NextResponse.json(
      { error: "Failed to fetch chain data", detail: err.message },
      { status: 500 }
    );
  }
}

// ── POST /api/keeper ──────────────────────────────────────────────────────────
// Check a specific proxy address — used by keeper scripts.
export async function POST(request) {
  try {
    const { action, positionId: proxy } = await request.json();

    if (!proxy) {
      return NextResponse.json({ error: "positionId required" }, { status: 400 });
    }

    if (action === "check") {
      const [isLiquidatable, lastUpdateBlock, initialized] = await Promise.all([
        publicClient.readContract({ address: proxy, abi: PROXY_ABI, functionName: "isLiquidatable" }),
        publicClient.readContract({ address: proxy, abi: PROXY_ABI, functionName: "lastUpdateBlock" }),
        publicClient.readContract({ address: proxy, abi: PROXY_ABI, functionName: "initialized" }),
      ]);

      return NextResponse.json({
        proxy,
        isLiquidatable,
        lastUpdateBlock: lastUpdateBlock.toString(),
        initialized,
        explorerUrl: `${BLOCK_EXPLORER}/address/${proxy}`,
        timestamp: new Date().toISOString(),
      });
    }

    return NextResponse.json({ error: "Invalid action. Supported: check" }, { status: 400 });
  } catch (err) {
    console.error("[Keeper API] POST error:", err);
    return NextResponse.json(
      { error: "Chain read failed", detail: err.message },
      { status: 500 }
    );
  }
}
