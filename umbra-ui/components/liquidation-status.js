"use client";

import { useState, useEffect } from "react";
import { Shield, AlertTriangle, CheckCircle, Clock, RefreshCw, Zap } from "lucide-react";
import { motion } from "framer-motion";

export function LiquidationStatus() {
  const [status, setStatus] = useState({
    isRunning: true,
    lastCheck: new Date().toISOString(),
    positionsChecked: 0,
    liquidationsExecuted: 0,
  });
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setStatus((prev) => ({
        ...prev,
        lastCheck: new Date().toISOString(),
        positionsChecked: prev.positionsChecked + Math.floor(Math.random() * 3),
        liquidationsExecuted: Math.random() > 0.8 ? prev.liquidationsExecuted + 1 : prev.liquidationsExecuted,
      }));
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => {
      setStatus((prev) => ({
        ...prev,
        positionsChecked: prev.positionsChecked + 5,
        lastCheck: new Date().toISOString(),
      }));
      setIsRefreshing(false);
    }, 1000);
  };

  const formatTime = (isoString) => {
    const date = new Date(isoString);
    return date.toLocaleTimeString();
  };

  const styles = {
    card: {
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(255, 255, 255, 0.05)",
      borderRadius: "12px",
      padding: "24px",
    },
    header: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: "16px",
    },
    headerLeft: {
      display: "flex",
      alignItems: "center",
      gap: "12px",
    },
    iconBox: {
      padding: "8px",
      background: "linear-gradient(to right, #3b82f6, #8b5cf6)",
      borderRadius: "8px",
    },
    title: {
      fontWeight: "600",
      margin: 0,
    },
    subtitle: {
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
      margin: 0,
    },
    grid: {
      display: "grid",
      gridTemplateColumns: "1fr 1fr",
      gap: "16px",
    },
    statItem: {
      display: "flex",
      alignItems: "center",
      gap: "12px",
    },
    statIcon: {
      padding: "8px",
      borderRadius: "9999px",
    },
    statLabel: {
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
      margin: 0,
    },
    statValue: {
      fontSize: "14px",
      fontWeight: "500",
      margin: 0,
    },
    footer: {
      marginTop: "16px",
      padding: "12px",
      background: "hsl(222, 47%, 11%)",
      borderRadius: "8px",
      border: "1px solid rgba(255, 255, 255, 0.05)",
    },
    footerText: {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
    },
    refreshButton: {
      padding: "8px",
      background: "transparent",
      border: "none",
      color: "white",
      cursor: "pointer",
      borderRadius: "8px",
      transition: "background-color 0.2s",
    },
  };

  return (
    <div style={styles.card}>
      <div style={styles.header}>
        <div style={styles.headerLeft}>
          <div style={styles.iconBox}>
            <Zap size={20} color="white" />
          </div>
          <div>
            <h3 style={styles.title}>Keeper Status</h3>
            <p style={styles.subtitle}>Confidential liquidation monitoring</p>
          </div>
        </div>
        <button
          onClick={handleRefresh}
          disabled={isRefreshing}
          style={{
            ...styles.refreshButton,
            opacity: isRefreshing ? 0.5 : 1,
          }}
        >
          <RefreshCw size={16} style={isRefreshing ? { animation: "spin 1s linear infinite" } : {}} />
        </button>
      </div>

      <div style={styles.grid}>
        <div style={styles.statItem}>
          <div style={{
            ...styles.statIcon,
            background: status.isRunning ? "rgba(74, 222, 128, 0.2)" : "rgba(239, 68, 68, 0.2)",
          }}>
            {status.isRunning ? (
              <CheckCircle size={16} color="#4ade80" />
            ) : (
              <AlertTriangle size={16} color="#f87171" />
            )}
          </div>
          <div>
            <p style={styles.statLabel}>Status</p>
            <p style={{
              ...styles.statValue,
              color: status.isRunning ? "#4ade80" : "#f87171",
            }}>
              {status.isRunning ? 'Active' : 'Inactive'}
            </p>
          </div>
        </div>

        <div style={styles.statItem}>
          <div style={{ ...styles.statIcon, background: "rgba(59, 130, 246, 0.2)" }}>
            <Clock size={16} color="hsl(217, 91%, 60%)" />
          </div>
          <div>
            <p style={styles.statLabel}>Last Check</p>
            <p style={styles.statValue}>{formatTime(status.lastCheck)}</p>
          </div>
        </div>

        <div style={styles.statItem}>
          <div style={{ ...styles.statIcon, background: "rgba(96, 165, 250, 0.2)" }}>
            <Shield size={16} color="#60a5fa" />
          </div>
          <div>
            <p style={styles.statLabel}>Positions Checked</p>
            <p style={styles.statValue}>{status.positionsChecked}</p>
          </div>
        </div>

        <div style={styles.statItem}>
          <div style={{ ...styles.statIcon, background: "rgba(250, 204, 21, 0.2)" }}>
            <AlertTriangle size={16} color="#facc15" />
          </div>
          <div>
            <p style={styles.statLabel}>Liquidations Executed</p>
            <p style={styles.statValue}>{status.liquidationsExecuted}</p>
          </div>
        </div>
      </div>

      <div style={styles.footer}>
        <div style={styles.footerText}>
          <Shield size={12} />
          <span>All health factor checks are performed confidentially in TEE. Only liquidatable positions are revealed to keepers.</span>
        </div>
      </div>
    </div>
  );
}
