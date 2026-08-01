"use client";

import { useState, useEffect, useCallback } from "react";
import { useReadContract } from "wagmi";
import { Shield, AlertTriangle, CheckCircle, Clock, RefreshCw, Zap, ExternalLink } from "lucide-react";
import { motion } from "framer-motion";
import deploymentManifest from "../umbra-deployment.json";

const PROXY_ABI = deploymentManifest.contracts.UmbraProxy.abi;
const BLOCK_EXPLORER = deploymentManifest.network.blockExplorer;

export function LiquidationStatus({ proxyAddress }) {
  const [lastRefresh, setLastRefresh] = useState(new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);

  // ── Live reads from the proxy contract ─────────────────────────────────────
  const queryOpts = { enabled: !!proxyAddress, refetchInterval: 15_000 };

  const { data: isLiquidatable, refetch: refetchLiquidatable } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "isLiquidatable",
    query: queryOpts,
  });

  const { data: lastUpdateBlock, refetch: refetchBlock } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "lastUpdateBlock",
    query: queryOpts,
  });

  const { data: liquidatableCache, refetch: refetchCache } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "liquidatableCache",
    query: queryOpts,
  });

  const { data: initialized, refetch: refetchInit } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "initialized",
    query: queryOpts,
  });

  // Update "last refresh" timestamp whenever any data resolves
  useEffect(() => {
    setLastRefresh(new Date());
  }, [isLiquidatable, lastUpdateBlock, liquidatableCache]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await Promise.all([
      refetchLiquidatable(),
      refetchBlock(),
      refetchCache(),
      refetchInit(),
    ]);
    setLastRefresh(new Date());
    setIsRefreshing(false);
  }, [refetchLiquidatable, refetchBlock, refetchCache, refetchInit]);

  const formatTime = (date) => date.toLocaleTimeString();

  const positionStatus = !proxyAddress
    ? "No proxy"
    : !initialized
    ? "Not initialised"
    : isLiquidatable
    ? "Liquidatable"
    : "Protected";

  const statusColor = isLiquidatable ? "#f87171" : initialized ? "#4ade80" : "hsl(215, 20%, 65%)";

  const styles = {
    card: {
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: `1px solid ${isLiquidatable ? "rgba(239, 68, 68, 0.4)" : "rgba(255, 255, 255, 0.05)"}`,
      borderRadius: "12px",
      padding: "24px",
      transition: "border-color 0.3s",
    },
    header: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" },
    headerLeft: { display: "flex", alignItems: "center", gap: "12px" },
    iconBox: {
      padding: "8px",
      background: isLiquidatable
        ? "linear-gradient(to right, #ef4444, #dc2626)"
        : "linear-gradient(to right, #3b82f6, #8b5cf6)",
      borderRadius: "8px",
    },
    title: { fontWeight: "600", margin: 0 },
    subtitle: { fontSize: "12px", color: "hsl(215, 20%, 65%)", margin: 0 },
    grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" },
    statItem: { display: "flex", alignItems: "center", gap: "12px" },
    statIcon: { padding: "8px", borderRadius: "9999px" },
    statLabel: { fontSize: "12px", color: "hsl(215, 20%, 65%)", margin: 0 },
    statValue: { fontSize: "14px", fontWeight: "500", margin: 0 },
    footer: {
      marginTop: "16px",
      padding: "12px",
      background: "hsl(222, 47%, 11%)",
      borderRadius: "8px",
      border: "1px solid rgba(255, 255, 255, 0.05)",
    },
    footerText: { display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "hsl(215, 20%, 65%)" },
    refreshButton: { padding: "8px", background: "transparent", border: "none", color: "white", cursor: "pointer", borderRadius: "8px" },
    link: { color: "hsl(217, 91%, 60%)", fontSize: "12px", fontFamily: "monospace", display: "flex", alignItems: "center", gap: "4px", textDecoration: "none" },
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      style={styles.card}
    >
      <div style={styles.header}>
        <div style={styles.headerLeft}>
          <div style={styles.iconBox}>
            <Zap size={20} color="white" />
          </div>
          <div>
            <h3 style={styles.title}>Keeper Status</h3>
            <p style={styles.subtitle}>
              {proxyAddress
                ? "Confidential liquidation monitoring — live chain data"
                : "Deploy a proxy to activate monitoring"}
            </p>
          </div>
        </div>
        <button
          onClick={handleRefresh}
          disabled={isRefreshing || !proxyAddress}
          style={{ ...styles.refreshButton, opacity: (isRefreshing || !proxyAddress) ? 0.4 : 1 }}
          title="Refresh from chain"
        >
          <RefreshCw
            size={16}
            style={isRefreshing ? { animation: "spin 1s linear infinite" } : {}}
          />
        </button>
      </div>

      <div style={styles.grid}>
        {/* Position status */}
        <div style={styles.statItem}>
          <div style={{ ...styles.statIcon, background: isLiquidatable ? "rgba(239,68,68,0.2)" : "rgba(74,222,128,0.2)" }}>
            {isLiquidatable ? (
              <AlertTriangle size={16} color="#f87171" />
            ) : (
              <CheckCircle size={16} color="#4ade80" />
            )}
          </div>
          <div>
            <p style={styles.statLabel}>Position Status</p>
            <p style={{ ...styles.statValue, color: statusColor }}>{positionStatus}</p>
          </div>
        </div>

        {/* Last data refresh */}
        <div style={styles.statItem}>
          <div style={{ ...styles.statIcon, background: "rgba(59, 130, 246, 0.2)" }}>
            <Clock size={16} color="hsl(217, 91%, 60%)" />
          </div>
          <div>
            <p style={styles.statLabel}>Last Checked</p>
            <p style={styles.statValue}>{formatTime(lastRefresh)}</p>
          </div>
        </div>

        {/* Last on-chain update block */}
        <div style={styles.statItem}>
          <div style={{ ...styles.statIcon, background: "rgba(96, 165, 250, 0.2)" }}>
            <Shield size={16} color="#60a5fa" />
          </div>
          <div>
            <p style={styles.statLabel}>Last Update Block</p>
            <p style={styles.statValue}>
              {lastUpdateBlock != null
                ? `#${lastUpdateBlock.toString()}`
                : proxyAddress ? "Pending…" : "—"}
            </p>
          </div>
        </div>

        {/* Liquidatable cache (the on-chain bool the keeper reads) */}
        <div style={styles.statItem}>
          <div style={{ ...styles.statIcon, background: "rgba(250, 204, 21, 0.2)" }}>
            <AlertTriangle size={16} color="#facc15" />
          </div>
          <div>
            <p style={styles.statLabel}>Keeper Flag (on-chain)</p>
            <p style={{ ...styles.statValue, color: liquidatableCache ? "#f87171" : "#4ade80" }}>
              {liquidatableCache == null
                ? proxyAddress ? "Reading…" : "—"
                : liquidatableCache
                ? "⚑ Liquidatable"
                : "✓ Safe"}
            </p>
          </div>
        </div>
      </div>

      {/* Proxy address link */}
      {proxyAddress && (
        <div style={{ marginTop: "12px" }}>
          <a
            href={`${BLOCK_EXPLORER}/address/${proxyAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            style={styles.link}
          >
            <ExternalLink size={12} />
            {proxyAddress.slice(0, 10)}…{proxyAddress.slice(-6)} (Etherscan)
          </a>
        </div>
      )}

      <div style={styles.footer}>
        <div style={styles.footerText}>
          <Shield size={12} />
          <span>
            Health factor checks run confidentially in TEE. Only the liquidatable
            boolean is revealed to keepers — never the underlying values.
          </span>
        </div>
      </div>
    </motion.div>
  );
}
