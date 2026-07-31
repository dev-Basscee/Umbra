"use client";

import { Shield, Eye, EyeOff, Lock } from "lucide-react";
import { motion } from "framer-motion";

export function PositionSummary({ position, isOwner }) {
  const { collateral, debt, healthFactor, isLiquidatable, isEncrypted } = position;

  const getHealthColor = (hf) => {
    const num = parseFloat(hf);
    if (num > 1.5) return "#4ade80"; // green
    if (num > 1.0) return "#facc15"; // yellow
    return "#f87171"; // red
  };

  const getHealthStatus = (hf) => {
    const num = parseFloat(hf);
    if (num > 1.5) return "Healthy";
    if (num > 1.0) return "At Risk";
    return "Liquidatable";
  };

  const styles = {
    card: {
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(255, 255, 255, 0.05)",
      borderRadius: "12px",
      padding: "20px",
    },
    label: {
      fontSize: "14px",
      fontWeight: "500",
      color: "hsl(215, 20%, 65%)",
    },
    value: {
      fontSize: "24px",
      fontWeight: "700",
      marginTop: "4px",
    },
    subtext: {
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
      marginTop: "4px",
    },
    statusBadge: {
      fontSize: "12px",
      fontWeight: "500",
      padding: "2px 12px",
      borderRadius: "9999px",
      display: "inline-block",
    },
  };

  return (
    <div style={{ 
      display: "grid", 
      gridTemplateColumns: "1fr",
      gap: "16px",
      marginBottom: "24px",
    }}>
      {/* On mobile, single column */}
      <div style={{ 
        display: "grid", 
        gridTemplateColumns: "1fr 1fr",
        gap: "16px",
      }}>
        {/* Collateral Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          style={styles.card}
        >
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={styles.label}>Collateral</span>
            {isEncrypted && !isOwner ? (
              <EyeOff size={16} color="hsl(215, 20%, 65%)" />
            ) : (
              <Eye size={16} color="hsl(217, 91%, 60%)" />
            )}
          </div>
          <div style={styles.value}>
            {isOwner ? `${collateral} ETH` : "≡ƒöÆ Encrypted"}
          </div>
          <div style={styles.subtext}>
            ~ ${(parseFloat(collateral) * 2200).toFixed(0)} USD
          </div>
        </motion.div>

        {/* Debt Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          style={styles.card}
        >
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={styles.label}>Debt</span>
            {isEncrypted && !isOwner ? (
              <EyeOff size={16} color="hsl(215, 20%, 65%)" />
            ) : (
              <Eye size={16} color="hsl(217, 91%, 60%)" />
            )}
          </div>
          <div style={styles.value}>
            {isOwner ? `${debt} USDC` : "≡ƒöÆ Encrypted"}
          </div>
          <div style={styles.subtext}>
            ~ ${parseFloat(debt).toFixed(0)} USD
          </div>
        </motion.div>
      </div>

      {/* Health Factor and Status - Full width */}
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
                <span style={{
                  ...styles.statusBadge,
                  color: "#f87171",
                  background: "rgba(239, 68, 68, 0.2)",
                }}>
                  ΓÜá∩╕Å Liquidatable
                </span>
              )}
            </div>
          </>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Lock size={16} color="hsl(215, 20%, 65%)" />
            <span style={{ color: "hsl(215, 20%, 65%)" }}>Confidential</span>
          </div>
        )}
      </motion.div>

      {/* Privacy Status */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4 }}
        style={styles.card}
      >
        <span style={styles.label}>Privacy Status</span>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "4px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Lock size={16} color="hsl(217, 91%, 60%)" />
            <span style={{ fontSize: "14px" }}>Encrypted</span>
          </div>
          <span style={{ color: "hsl(215, 20%, 65%)" }}>ΓÇó</span>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Shield size={16} color="#4ade80" />
            <span style={{ fontSize: "14px" }}>Protected</span>
          </div>
        </div>
        <div style={styles.subtext}>
          {isOwner ? "You can view full position details" : "Position data is confidential"}
        </div>
      </motion.div>
    </div>
  );
}
