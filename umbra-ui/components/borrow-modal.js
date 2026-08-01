"use client";

import { useState } from "react";
import { X, ArrowDown, Shield, AlertCircle, CheckCircle, Loader2 } from "lucide-react";
import { motion } from "framer-motion";

export function BorrowModal({ isOpen, onClose, onBorrow, isLoading, maxBorrow, transactionState }) {
  const [amount, setAmount] = useState("");
  const [step, setStep] = useState("input");
  const [error, setError] = useState(null);

  const styles = {
    overlay: {
      position: "fixed",
      inset: 0,
      zIndex: 50,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "16px",
      background: "rgba(0, 0, 0, 0.5)",
      backdropFilter: "blur(4px)",
    },
    modal: {
      background: "hsl(222, 47%, 15%)",
      borderRadius: "12px",
      border: "1px solid rgba(255, 255, 255, 0.05)",
      maxWidth: "448px",
      width: "100%",
      maxHeight: "90vh",
      overflowY: "auto",
    },
    content: {
      padding: "24px",
    },
    header: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: "16px",
    },
    titleContainer: {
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
      fontSize: "20px",
      fontWeight: "700",
      margin: 0,
    },
    closeButton: {
      padding: "8px",
      background: "transparent",
      border: "none",
      color: "white",
      cursor: "pointer",
      borderRadius: "8px",
    },
    description: {
      color: "hsl(215, 20%, 65%)",
      marginBottom: "24px",
    },
    errorBox: {
      marginBottom: "16px",
      padding: "12px",
      background: "rgba(239, 68, 68, 0.1)",
      border: "1px solid rgba(239, 68, 68, 0.2)",
      borderRadius: "8px",
      display: "flex",
      gap: "8px",
    },
    errorText: {
      fontSize: "14px",
      color: "#f87171",
      margin: 0,
    },
    successBox: {
      marginBottom: "16px",
      padding: "12px",
      background: "rgba(74, 222, 128, 0.1)",
      border: "1px solid rgba(74, 222, 128, 0.2)",
      borderRadius: "8px",
      display: "flex",
      gap: "8px",
    },
    successText: {
      fontSize: "14px",
      color: "#4ade80",
      margin: 0,
    },
    label: {
      display: "block",
      fontSize: "14px",
      fontWeight: "500",
      marginBottom: "8px",
    },
    inputWrapper: {
      position: "relative",
    },
    input: {
      width: "100%",
      padding: "12px 16px",
      background: "hsl(222, 47%, 11%)",
      border: "1px solid hsl(217, 33%, 20%)",
      borderRadius: "8px",
      fontSize: "18px",
      color: "white",
      outline: "none",
    },
    maxButton: {
      position: "absolute",
      right: "12px",
      top: "50%",
      transform: "translateY(-50%)",
      background: "transparent",
      border: "none",
      color: "hsl(217, 91%, 60%)",
      fontSize: "12px",
      cursor: "pointer",
    },
    infoBox: {
      padding: "16px",
      background: "hsl(222, 47%, 11%)",
      borderRadius: "8px",
      border: "1px solid rgba(255, 255, 255, 0.05)",
    },
    infoRow: {
      display: "flex",
      justifyContent: "space-between",
      fontSize: "14px",
      marginTop: "4px",
    },
    infoLabel: {
      color: "hsl(215, 20%, 65%)",
    },
    buttonRow: {
      display: "flex",
      gap: "12px",
    },
    cancelButton: {
      flex: 1,
      padding: "10px 16px",
      background: "transparent",
      border: "1px solid hsl(217, 33%, 20%)",
      borderRadius: "8px",
      color: "white",
      cursor: "pointer",
    },
    submitButton: {
      flex: 1,
      padding: "10px 16px",
      background: "linear-gradient(to right, #3b82f6, #8b5cf6)",
      border: "none",
      borderRadius: "8px",
      color: "white",
      fontWeight: "500",
      cursor: "pointer",
    },
    subtext: {
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
      marginTop: "4px",
    },
    hashText: {
      fontSize: "12px",
      color: "hsl(217, 91%, 60%)",
      fontFamily: "monospace",
      wordBreak: "break-all",
    },
  };

  const handleBorrow = async () => {
    if (!amount || parseFloat(amount) <= 0) {
      setError("Please enter a valid amount");
      return;
    }

    // Only enforce the cap when maxBorrow is a known positive value from Aave.
    // If it's "0" or null the position data hasn't loaded yet — let Aave reject
    // the tx itself rather than blocking the user with a stale front-end check.
    const knownMax = parseFloat(maxBorrow);
    if (knownMax > 0 && parseFloat(amount) > knownMax) {
      setError(`Amount exceeds available borrow limit (${maxBorrow} USDC)`);
      return;
    }

    setStep("processing");
    setError(null);

    try {
      await onBorrow(amount);
      setStep("success");
    } catch (err) {
      setError(err.message || "Transaction failed");
      setStep("input");
    }
  };

  const handleClose = () => {
    onClose();
    setStep("input");
    setAmount("");
    setError(null);
  };

  const isProcessing = isLoading || (transactionState?.isLoading);

  if (!isOpen) return null;

  return (
    <div style={styles.overlay}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        style={styles.modal}
      >
        <div style={styles.content}>
          <div style={styles.header}>
            <div style={styles.titleContainer}>
              <div style={styles.iconBox}>
                <ArrowDown size={20} color="white" />
              </div>
              <h2 style={styles.title}>Borrow USDC</h2>
            </div>
            <button onClick={handleClose} style={styles.closeButton}>
              <X size={20} />
            </button>
          </div>

          <p style={styles.description}>
            Borrow USDC against your encrypted collateral. Your debt amount will be hidden from public view.
          </p>

          {error && (
            <div style={styles.errorBox}>
              <AlertCircle size={20} color="#f87171" style={{ flexShrink: 0, marginTop: "2px" }} />
              <p style={styles.errorText}>{error}</p>
            </div>
          )}

          {transactionState?.isSuccess && (
            <div style={styles.successBox}>
              <CheckCircle size={20} color="#4ade80" style={{ flexShrink: 0, marginTop: "2px" }} />
              <div>
                <p style={styles.successText}>Borrow successful!</p>
                {transactionState?.hash && (
                  <p style={styles.hashText}>Hash: {transactionState.hash}</p>
                )}
              </div>
            </div>
          )}

          {step !== "success" && !transactionState?.isSuccess ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <div>
                <label style={styles.label}>Amount (USDC)</label>
                <div style={styles.inputWrapper}>
                  <input
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.0"
                    disabled={isProcessing}
                    style={{
                      ...styles.input,
                      opacity: isProcessing ? 0.5 : 1,
                    }}
                  />
                  <button
                    onClick={() => { if (parseFloat(maxBorrow) > 0) setAmount(maxBorrow); }}
                    disabled={!(parseFloat(maxBorrow) > 0)}
                    style={{ ...styles.maxButton, opacity: parseFloat(maxBorrow) > 0 ? 1 : 0.4 }}
                  >
                    Max
                  </button>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", ...styles.subtext }}>
                  <span>
                    Available: {parseFloat(maxBorrow) > 0 ? `${maxBorrow} USDC` : "Loading…"}
                  </span>
                  <span>≈ ${parseFloat(amount || 0).toFixed(0)} USD</span>
                </div>
              </div>

              <div style={styles.infoBox}>
                <div style={styles.infoRow}>
                  <span style={styles.infoLabel}>Health Factor Impact</span>
                  <span style={{ color: "#facc15" }}>-{parseFloat(amount || 0) * 0.1 || 0}</span>
                </div>
                <div style={{ ...styles.infoRow, marginTop: "4px" }}>
                  <span style={styles.infoLabel}>Interest Rate</span>
                  <span style={{ color: "#4ade80" }}>3.2% APR</span>
                </div>
                <div style={{ ...styles.infoRow, marginTop: "4px" }}>
                  <span style={styles.infoLabel}>Encryption</span>
                  <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                    <Shield size={12} color="hsl(217, 91%, 60%)" />
                    <span>Active</span>
                  </span>
                </div>
              </div>

              <div style={styles.buttonRow}>
                <button onClick={handleClose} style={styles.cancelButton}>
                  Cancel
                </button>
                <button
                  onClick={handleBorrow}
                  disabled={isProcessing || !amount}
                  style={{
                    ...styles.submitButton,
                    opacity: (isProcessing || !amount) ? 0.5 : 1,
                    cursor: (isProcessing || !amount) ? "not-allowed" : "pointer",
                  }}
                >
                  {isProcessing ? (
                    <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
                      <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
                      Processing...
                    </span>
                  ) : (
                    "Borrow USDC"
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ textAlign: "center", padding: "16px 0" }}>
              <CheckCircle size={48} color="#4ade80" style={{ margin: "0 auto 16px" }} />
              <p style={{ fontSize: "18px", fontWeight: "600", marginBottom: "8px" }}>
                Borrow Complete!
              </p>
              <p style={styles.subtext}>
                You have successfully borrowed USDC.
              </p>
              <button
                onClick={handleClose}
                style={{
                  ...styles.submitButton,
                  marginTop: "16px",
                  width: "100%",
                }}
              >
                Close
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
