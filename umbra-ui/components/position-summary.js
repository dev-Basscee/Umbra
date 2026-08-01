"use client";

import { Shield, Eye, EyeOff, Lock, ExternalLink } from "lucide-react";
import { motion } from "framer-motion";
import { useReadContract } from "wagmi";
import deploymentManifest from "../umbra-deployment.json";

// Aave v3 Price Oracle ABI — getPriceOf(asset) returns USD price in 1e8
const PRICE_ORACLE_ABI = [
  {
    inputs: [{ internalType: "address", name: "asset", type: "address" }],
    name: "getAssetPrice",
    outputs: [{ internalType: "uint256", name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
];

// Aave v3 Pool ABI — getReserveData gives us the current borrow rate
const POOL_ABI = [
  {
    inputs: [{ internalType: "address", name: "asset", type: "address" }],
    name: "getReserveData",
    outputs: [
      { internalType: "uint256", name: "configuration", type: "uint256" },
      { internalType: "uint128", name: "liquidityIndex", type: "uint128" },
      { internalType: "uint128", name: "currentLiquidityRate", type: "uint128" },
      { internalType: "uint128", name: "variableBorrowIndex", type: "uint128" },
      { internalType: "uint128", name: "currentVariableBorrowRate", type: "uint128" },
      { internalType: "uint128", name: "currentStableBorrowRate", type: "uint128" },
      { internalType: "uint40", name: "lastUpdateTimestamp", type: "uint40" },
      { internalType: "uint16", name: "id", type: "uint16" },
      { internalType: "address", name: "aTokenAddress", type: "address" },
      { internalType: "address", name: "stableDebtTokenAddress", type: "address" },
      { internalType: "address", name: "variableDebtTokenAddress", type: "address" },
      { internalType: "address", name: "interestRateStrategyAddress", type: "address" },
      { internalType: "uint128", name: "accruedToTreasury", type: "uint128" },
      { internalType: "uint128", name: "unbacked", type: "uint128" },
      { internalType: "uint128", name: "isolationModeTotalDebt", type: "uint128" },
    ],
    stateMutability: "view",
    type: "function",
  },
];

// Aave v3 Sepolia price oracle address
const PRICE_ORACLE_ADDRESS = "0x2da88497588bf89281816106C7259e31AF45a663";
const AAVE_POOL_ADDRESS = deploymentManifest.protocol.aaveV3Pool.address;
const WETH_ADDRESS = deploymentManifest.tokens.WETH.address;
const USDC_ADDRESS = deploymentManifest.tokens.USDC.address;
const BLOCK_EXPLORER = deploymentManifest.network.blockExplorer;

export function PositionSummary({ position, isOwner, proxyAddress }) {
  const { collateral, debt, healthFactor, isLiquidatable, isEncrypted } = position;

  // ── Live WETH price from Aave oracle ──────────────────────────────────────
  const { data: wethPriceRaw } = useReadContract({
    address: PRICE_ORACLE_ADDRESS,
    abi: PRICE_ORACLE_ABI,
    functionName: "getAssetPrice",
    args: [WETH_ADDRESS],
    query: { refetchInterval: 30_000 },
  });

  // ── Live USDC variable borrow rate from Aave pool ─────────────────────────
  const { data: usdcReserveData } = useReadContract({
    address: AAVE_POOL_ADDRESS,
    abi: POOL_ABI,
    functionName: "getReserveData",
    args: [USDC_ADDRESS],
    query: { refetchInterval: 60_000 },
  });

  // wethPrice: oracle returns 8-decimal USD price
  const wethPrice = wethPriceRaw ? Number(wethPriceRaw) / 1e8 : null;

  // variableBorrowRate is a Ray (1e27); convert to APR %
  const usdcBorrowApr =
    usdcReserveData
      ? ((Number(usdcReserveData[4]) / 1e27) * 100).toFixed(2)
      : null;

  const getHealthColor = (hf) => {
    const num = parseFloat(hf);
    if (isNaN(num) || hf === "—" || hf === "∞") return "#4ade80";
    if (num > 1.5) return "#4ade80";
    if (num > 1.05) return "#facc15";
    return "#f87171";
  };

  const getHealthStatus = (hf) => {
    const num = parseFloat(hf);
    if (hf === "∞") return "No debt";
    if (hf === "—") return "No position";
    if (isNaN(num)) return "Unknown";
    if (num > 1.5) return "Healthy";
    if (num > 1.05) return "At Risk";
    return "Liquidatable";
  };

  // Format collateral for display
  const collateralDisplay = () => {
    if (!isOwner) return "🔒 Encrypted";
    if (collateral === "0" || collateral === "0.0000") return "0.0000 ETH";
    // Aave fallback returns "X.XXXX USD" string; Nox returns raw ETH amount
    if (collateral.includes("USD")) return collateral;
    return `${parseFloat(collateral).toFixed(4)} ETH`;
  };

  const collateralUsd = () => {
    if (!isOwner || !wethPrice) return null;
    if (collateral.includes("USD")) return null; // already USD
    const eth = parseFloat(collateral);
    if (isNaN(eth) || eth === 0) return null;
    return `≈ $${(eth * wethPrice).toLocaleString("en-US", { maximumFractionDigits: 0 })} USD`;
  };

  const debtDisplay = () => {
    if (!isOwner) return "🔒 Encrypted";
    if (debt === "0" || debt === "0.0000") return "0.00 USDC";
    if (debt.includes("USDC")) return debt;
    return `${parseFloat(debt).toFixed(2)} USDC`;
  };

  const styles = {
    card: {
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(255, 255, 255, 0.05)",
      borderRadius: "12px",
      padding: "20px",
    },
    label: { fontSize: "14px", fontWeight: "500", color: "hsl(215, 20%, 65%)" },
    value: { fontSize: "24px", fontWeight: "700", marginTop: "4px" },
    subtext: { fontSize: "12px", color: "hsl(215, 20%, 65%)", marginTop: "4px" },
    statusBadge: {
      fontSize: "12px",
      fontWeight: "500",
      padding: "2px 12px",
      borderRadius: "9999px",
      display: "inline-block",
    },
    link: {
      color: "hsl(217, 91%, 60%)",
      fontSize: "11px",
      fontFamily: "monospace",
      display: "inline-flex",
      alignItems: "center",
      gap: "4px",
      textDecoration: "none",
      marginTop: "6px",
    },
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px", marginBottom: "24px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>

        {/* Collateral Card */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} style={styles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={styles.label}>Collateral</span>
            {isEncrypted && !isOwner ? <EyeOff size={16} color="hsl(215, 20%, 65%)" /> : <Eye size={16} color="hsl(217, 91%, 60%)" />}
          </div>
          <div style={styles.value}>{collateralDisplay()}</div>
          {isOwner && (
            <div style={styles.subtext}>
              {collateralUsd() ?? (wethPrice ? `@ $${wethPrice.toLocaleString()} / ETH` : "Loading price…")}
            </div>
          )}
        </motion.div>

        {/* Debt Card */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} style={styles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={styles.label}>Debt</span>
            {isEncrypted && !isOwner ? <EyeOff size={16} color="hsl(215, 20%, 65%)" /> : <Eye size={16} color="hsl(217, 91%, 60%)" />}
          </div>
          <div style={styles.value}>{debtDisplay()}</div>
          {isOwner && usdcBorrowApr && (
            <div style={styles.subtext}>Variable rate: {usdcBorrowApr}% APR (live)</div>
          )}
        </motion.div>
      </div>

      {/* Health Factor — full width */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
        style={{
          ...styles.card,
          borderColor: isLiquidatable ? "rgba(239, 68, 68, 0.5)" : "rgba(255, 255, 255, 0.05)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
          <span style={styles.label}>Health Factor</span>
          {isEncrypted && !isOwner ? (
            <Lock size={16} color="hsl(215, 20%, 65%)" />
          ) : (
            <Shield size={16} color={getHealthColor(healthFactor)} />
          )}
        </div>
        {isOwner ? (
          <>
            <div style={{ ...styles.value, color: getHealthColor(healthFactor) }}>
              {healthFactor}
            </div>
            <div style={{ display: "flex", gap: "8px", marginTop: "4px", alignItems: "center" }}>
              <span style={{
                ...styles.statusBadge,
                color: getHealthColor(healthFactor),
                background: `${getHealthColor(healthFactor)}20`,
              }}>
                {getHealthStatus(healthFactor)}
              </span>
              {isLiquidatable && (
                <span style={{ ...styles.statusBadge, color: "#f87171", background: "rgba(239, 68, 68, 0.2)" }}>
                  ⚠ Liquidatable
                </span>
              )}
            </div>
          </>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Lock size={16} color="hsl(215, 20%, 65%)" />
            <span style={{ color: "hsl(215, 20%, 65%)" }}>Confidential — only the owner can view this</span>
          </div>
        )}
      </motion.div>

      {/* Privacy Status */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} style={styles.card}>
        <span style={styles.label}>Privacy Status</span>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "4px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Lock size={16} color="hsl(217, 91%, 60%)" />
            <span style={{ fontSize: "14px" }}>Encrypted</span>
          </div>
          <span style={{ color: "hsl(215, 20%, 65%)" }}>·</span>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Shield size={16} color="#4ade80" />
            <span style={{ fontSize: "14px" }}>Protected by Nox TEE</span>
          </div>
        </div>
        <div style={styles.subtext}>
          {isOwner
            ? isEncrypted
              ? "Decrypted via Aave (Nox handles not yet set). Deposit to activate full encryption."
              : "Decrypted via Nox TEE — only you can see these values."
            : "Position data is confidential. Keepers see only a yes/no liquidation flag."}
        </div>
        {proxyAddress && (
          <a
            href={`${BLOCK_EXPLORER}/address/${proxyAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            style={styles.link}
          >
            <ExternalLink size={10} />
            Verify on Etherscan — no plaintext data visible
          </a>
        )}
      </motion.div>
    </div>
  );
}
