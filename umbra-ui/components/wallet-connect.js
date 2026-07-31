"use client";

import { useAccount, useConnect, useDisconnect, useChainId, useSwitchChain } from "wagmi";
import { Wallet, LogOut, ChevronDown } from "lucide-react";
import { useState } from "react";

export function WalletConnect() {
  const { address, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const formatAddress = (addr) => {
    if (!addr) return "";
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  const styles = {
    button: {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      padding: "8px 16px",
      background: "linear-gradient(to right, #3b82f6, #8b5cf6)",
      borderRadius: "8px",
      color: "white",
      fontWeight: "500",
      border: "none",
      cursor: "pointer",
      transition: "opacity 0.2s",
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
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(255, 255, 255, 0.05)",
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

  const getChainName = (id) => {
    const chains = {
      1: "Ethereum Mainnet",
      11155111: "Sepolia Testnet",
      421614: "Arbitrum Sepolia",
    };
    return chains[id] || "Unknown";
  };

  if (!isConnected) {
    return (
      <button 
        onClick={() => connect({ connector: connectors[0] })} 
        style={styles.button}
      >
        <Wallet size={16} />
        Connect Wallet
      </button>
    );
  }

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
        <ChevronDown size={16} style={{ transform: isDropdownOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }} />
      </button>

      {isDropdownOpen && (
        <div style={styles.dropdown}>
          <div style={{ padding: "12px", borderBottom: "1px solid rgba(255, 255, 255, 0.05)" }}>
            <p style={{ fontSize: "12px", color: "hsl(215, 20%, 65%)", margin: 0 }}>Connected Network</p>
            <p style={{ fontSize: "14px", fontWeight: "500", margin: 0 }}>{getChainName(chainId)}</p>
          </div>

          <div style={{ padding: "12px", borderBottom: "1px solid rgba(255, 255, 255, 0.05)" }}>
            <p style={{ fontSize: "12px", color: "hsl(215, 20%, 65%)", margin: "0 0 8px 0" }}>Switch Network</p>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <button
                onClick={() => { switchChain?.({ chainId: 1 }); setIsDropdownOpen(false); }}
                style={styles.dropdownItem}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(59, 130, 246, 0.1)"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
              >
                Ethereum Mainnet
              </button>
              <button
                onClick={() => { switchChain?.({ chainId: 11155111 }); setIsDropdownOpen(false); }}
                style={styles.dropdownItem}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(59, 130, 246, 0.1)"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
              >
                Sepolia Testnet
              </button>
              <button
                onClick={() => { switchChain?.({ chainId: 421614 }); setIsDropdownOpen(false); }}
                style={styles.dropdownItem}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(59, 130, 246, 0.1)"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
              >
                Arbitrum Sepolia
              </button>
            </div>
          </div>

          <div style={{ padding: "8px" }}>
            <button
              onClick={() => { disconnect(); setIsDropdownOpen(false); }}
              style={{
                ...styles.dropdownItem,
                color: "#f87171",
                padding: "8px 12px",
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(239, 68, 68, 0.1)"}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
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
