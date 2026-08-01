"use client";

import { useAccount, useConnect, useDisconnect, useChainId, useSwitchChain } from "wagmi";
import { Wallet, LogOut, ChevronDown, AlertCircle } from "lucide-react";
import { useState } from "react";

export function WalletConnect() {
  const { address, isConnected } = useAccount();
  // isPending is true while wagmi is waiting for the wallet to respond
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const formatAddress = (addr) => {
    if (!addr) return "";
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  const getChainName = (id) => {
    const chains = {
      1: "Ethereum Mainnet",
      11155111: "Sepolia Testnet",
      421614: "Arbitrum Sepolia",
    };
    return chains[id] || "Unknown";
  };

  // Target MetaMask specifically by its EIP-6963 provider ID.
  // metaMask() connector registered in wagmi.js always has id === "metaMask".
  // We never fall back to connectors[0] — if MetaMask isn't found we show
  // an install prompt instead of silently connecting Trust Wallet.
  const metaMaskConnector = connectors.find((c) => c.id === "metaMask");

  const styles = {
    button: {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      padding: "8px 16px",
      background: isPending
        ? "rgba(59, 130, 246, 0.5)"
        : "linear-gradient(to right, #3b82f6, #8b5cf6)",
      borderRadius: "8px",
      color: "white",
      fontWeight: "500",
      border: "none",
      cursor: isPending ? "not-allowed" : "pointer",
      transition: "opacity 0.2s",
      opacity: isPending ? 0.7 : 1,
    },
    installButton: {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      padding: "8px 16px",
      background: "rgba(239, 68, 68, 0.15)",
      border: "1px solid rgba(239, 68, 68, 0.4)",
      borderRadius: "8px",
      color: "#f87171",
      fontWeight: "500",
      cursor: "pointer",
      fontSize: "14px",
    },
    connectedButton: {
      display: "flex",
      alignItems: "center",
      gap: "12px",
      padding: "8px 16px",
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(255, 255, 255, 0.05)",
      borderRadius: "8px",
      color: "white",
      cursor: "pointer",
      transition: "background-color 0.2s",
    },
    dropdown: {
      position: "absolute",
      right: 0,
      marginTop: "8px",
      width: "256px",
      background: "rgba(15, 23, 42, 0.95)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      borderRadius: "12px",
      boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
      zIndex: 50,
    },
    dropdownItem: {
      display: "block",
      width: "100%",
      textAlign: "left",
      padding: "6px 12px",
      fontSize: "14px",
      background: "transparent",
      border: "none",
      color: "white",
      cursor: "pointer",
      borderRadius: "4px",
      transition: "background-color 0.2s",
    },
  };

  // ── Not connected ──────────────────────────────────────────────────────────

  if (!isConnected) {
    // MetaMask not detected in this browser — show install link instead of
    // connecting a different wallet silently.
    if (!metaMaskConnector) {
      return (
        <a
          href="https://metamask.io/download/"
          target="_blank"
          rel="noopener noreferrer"
          style={styles.installButton}
        >
          <AlertCircle size={16} />
          Install MetaMask
        </a>
      );
    }

    return (
      <button
        disabled={isPending}
        onClick={() => connect({ connector: metaMaskConnector })}
        style={styles.button}
      >
        <Wallet size={16} />
        {isPending ? "Connecting…" : "Connect Wallet"}
      </button>
    );
  }

  // ── Connected ──────────────────────────────────────────────────────────────

  return (
    <div style={{ position: "relative" }}>
      <button
        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
        style={styles.connectedButton}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <div style={{ width: "8px", height: "8px", background: "#4ade80", borderRadius: "9999px" }} />
          <span style={{ fontSize: "14px", fontFamily: "monospace" }}>{formatAddress(address)}</span>
        </div>
        <ChevronDown
          size={16}
          style={{
            transform: isDropdownOpen ? "rotate(180deg)" : "none",
            transition: "transform 0.2s",
          }}
        />
      </button>

      {isDropdownOpen && (
        <div style={styles.dropdown}>
          {/* Network info */}
          <div style={{ padding: "12px", borderBottom: "1px solid rgba(255, 255, 255, 0.05)" }}>
            <p style={{ fontSize: "12px", color: "hsl(215, 20%, 65%)", margin: 0 }}>Connected Network</p>
            <p style={{ fontSize: "14px", fontWeight: "500", margin: 0 }}>{getChainName(chainId)}</p>
          </div>

          {/* Switch network */}
          <div style={{ padding: "12px", borderBottom: "1px solid rgba(255, 255, 255, 0.05)" }}>
            <p style={{ fontSize: "12px", color: "hsl(215, 20%, 65%)", margin: "0 0 8px 0" }}>Switch Network</p>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              {[
                { label: "Sepolia Testnet", id: 11155111 },
                { label: "Arbitrum Sepolia", id: 421614 },
                { label: "Ethereum Mainnet", id: 1 },
              ].map(({ label, id }) => (
                <button
                  key={id}
                  onClick={() => { switchChain?.({ chainId: id }); setIsDropdownOpen(false); }}
                  style={{
                    ...styles.dropdownItem,
                    fontWeight: chainId === id ? "600" : "400",
                    color: chainId === id ? "#60a5fa" : "white",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(59, 130, 246, 0.1)")}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                >
                  {label}
                  {chainId === id && " ✓"}
                </button>
              ))}
            </div>
          </div>

          {/* Disconnect */}
          <div style={{ padding: "8px" }}>
            <button
              onClick={() => { disconnect(); setIsDropdownOpen(false); }}
              style={{ ...styles.dropdownItem, color: "#f87171", padding: "8px 12px" }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(239, 68, 68, 0.1)")}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
            >
              <LogOut size={16} style={{ display: "inline", marginRight: "8px" }} />
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
