"use client";

import { useState, useEffect } from "react";
import { Shield, ArrowUp, ArrowDown, RefreshCw, Lock, Eye, Plus, Loader2 } from "lucide-react";
import { motion } from "framer-motion";
import { useAccount, useBalance } from "wagmi";
import { WalletConnect } from "../components/wallet-connect";
import { PositionSummary } from "../components/position-summary";
import { DepositModal } from "../components/deposit-modal";
import { BorrowModal } from "../components/borrow-modal";
import { RepayModal } from "../components/repay-modal";
import { LiquidationStatus } from "../components/liquidation-status";
import { useUmbra } from "../hooks/useUmbra";

export default function Home() {
  const { isConnected } = useAccount();
  const {
    position,
    isLoading,
    isDeploying,
    transactionState,
    proxyAddress,
    hasProxy,
    deployUserProxy,
    deposit,
    borrow,
    repay,
    address,
    maxBorrow,
  } = useUmbra();

  // Real wallet ETH balance — used for Deposit modal Max button
  const { data: ethBalanceData } = useBalance({ address });
  const walletEthBalance = ethBalanceData
    ? parseFloat(ethBalanceData.formatted).toFixed(6)
    : null;

  const [activeModal, setActiveModal] = useState(null);
  const [isPrivacyMode, setIsPrivacyMode] = useState(false);
  const [isClient, setIsClient] = useState(false);

  // Γ£à FIX: Move hooks BEFORE the conditional return
  useEffect(() => {
    setIsClient(true);
  }, []);

  // Γ£à FIX: Add spinner animation in a separate useEffect (before conditional return)
  useEffect(() => {
    if (isClient) {
      const style = document.createElement('style');
      style.textContent = `
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `;
      document.head.appendChild(style);
      return () => {
        document.head.removeChild(style);
      };
    }
  }, [isClient]);

  const handleDeposit = async (amount) => {
    await deposit(amount);
  };

  const handleBorrow = async (amount) => {
    await borrow(amount);
  };

  const handleRepay = async (amount) => {
    await repay(amount);
  };

  // Γ£à FIX: Conditional return is AFTER all hooks
  if (!isClient) {
    return (
      <div style={{ 
        minHeight: "100vh", 
        backgroundColor: "hsl(222, 47%, 11%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
      }}>
        <div style={{ color: "white" }}>Loading...</div>
      </div>
    );
  }

  // Your existing styles object
  const styles = {
    page: {
      minHeight: "100vh",
      backgroundColor: "hsl(222, 47%, 11%)",
    },
    header: {
      borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
      position: "sticky",
      top: 0,
      backgroundColor: "rgba(15, 23, 42, 0.8)",
      backdropFilter: "blur(8px)",
      zIndex: 40,
    },
    headerContent: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "16px 24px",
      maxWidth: "1200px",
      margin: "0 auto",
    },
    logoSection: {
      display: "flex",
      alignItems: "center",
      gap: "12px",
    },
    logo: {
      position: "relative",
    },
    title: {
      fontSize: "20px",
      fontWeight: "700",
      background: "linear-gradient(to right, #60a5fa, #a78bfa)",
      WebkitBackgroundClip: "text",
      WebkitTextFillColor: "transparent",
      backgroundClip: "text",
    },
    subtitle: {
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
    },
    headerActions: {
      display: "flex",
      alignItems: "center",
      gap: "12px",
    },
    privacyButton: {
      padding: "8px",
      background: "transparent",
      border: "none",
      color: "white",
      cursor: "pointer",
      borderRadius: "8px",
      transition: "background-color 0.2s",
    },
    main: {
      maxWidth: "1200px",
      margin: "0 auto",
      padding: "32px 24px",
    },
    welcomeSection: {
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      minHeight: "60vh",
      textAlign: "center",
    },
    welcomeContent: {
      maxWidth: "448px",
    },
    welcomeIcon: {
      margin: "0 auto 24px",
      width: "96px",
      height: "96px",
      position: "relative",
    },
    welcomeTitle: {
      fontSize: "30px",
      fontWeight: "700",
      marginBottom: "16px",
    },
    welcomeText: {
      color: "hsl(215, 20%, 65%)",
      marginBottom: "24px",
    },
    content: {
      display: "flex",
      flexDirection: "column",
      gap: "24px",
    },
    actionGrid: {
      display: "grid",
      gridTemplateColumns: "1fr",
      gap: "16px",
    },
    actionButton: {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "8px",
      padding: "16px",
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(255, 255, 255, 0.05)",
      borderRadius: "8px",
      color: "white",
      cursor: "pointer",
      transition: "background-color 0.2s",
      border: "none",
      width: "100%",
      fontSize: "16px",
    },
    actionButtonDisabled: {
      opacity: 0.5,
      cursor: "not-allowed",
    },
    proxyInfo: {
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(59, 130, 246, 0.2)",
      borderRadius: "8px",
      padding: "16px",
    },
    proxyInfoContent: {
      display: "flex",
      gap: "12px",
      alignItems: "flex-start",
    },
    proxyInfoText: {
      fontSize: "14px",
      color: "hsl(215, 20%, 65%)",
    },
    proxyAddressText: {
      fontSize: "12px",
      fontFamily: "monospace",
      color: "hsl(217, 91%, 60%)",
      marginTop: "4px",
      wordBreak: "break-all",
    },
    privacyNotice: {
      background: "rgba(30, 41, 59, 0.5)",
      backdropFilter: "blur(8px)",
      border: "1px solid rgba(59, 130, 246, 0.2)",
      borderRadius: "8px",
      padding: "16px",
    },
    privacyNoticeContent: {
      display: "flex",
      gap: "12px",
      alignItems: "flex-start",
    },
    privacyIconBox: {
      padding: "8px",
      background: "rgba(59, 130, 246, 0.1)",
      borderRadius: "8px",
      flexShrink: 0,
    },
    privacyTitle: {
      fontSize: "14px",
      fontWeight: "500",
      marginBottom: "4px",
    },
    privacyText: {
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
    },
    footer: {
      borderTop: "1px solid rgba(255, 255, 255, 0.05)",
      marginTop: "48px",
      padding: "24px 0",
    },
    footerContent: {
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: "16px",
      maxWidth: "1200px",
      margin: "0 auto",
      padding: "0 24px",
    },
    footerLinks: {
      display: "flex",
      alignItems: "center",
      gap: "16px",
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
      flexWrap: "wrap",
      justifyContent: "center",
    },
    footerBadge: {
      display: "flex",
      alignItems: "center",
      gap: "16px",
      fontSize: "12px",
      color: "hsl(215, 20%, 65%)",
    },
    loaderContainer: {
      display: "flex",
      alignItems: "center",
      gap: "8px",
    },
    spinner: {
      animation: "spin 1s linear infinite",
    },
  };

  return (
    <div style={styles.page}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.headerContent}>
          <div style={styles.logoSection}>
            <div style={styles.logo}>
              <Shield size={32} color="hsl(217, 91%, 60%)" />
            </div>
            <div>
              <h1 style={styles.title}>Umbra</h1>
              <p style={styles.subtitle}>Confidential Liquidation Shield</p>
            </div>
          </div>
          <div style={styles.headerActions}>
            {isConnected && (
              <button
                onClick={() => setIsPrivacyMode(!isPrivacyMode)}
                style={styles.privacyButton}
                title={isPrivacyMode ? "Show position" : "Hide position"}
              >
                {isPrivacyMode ? (
                  <Lock size={16} color="hsl(215, 20%, 65%)" />
                ) : (
                  <Eye size={16} color="hsl(217, 91%, 60%)" />
                )}
              </button>
            )}
            <WalletConnect />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main style={styles.main}>
        {!isConnected ? (
          <div style={styles.welcomeSection}>
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              style={styles.welcomeContent}
            >
              <div style={styles.welcomeIcon}>
                <Shield size={96} color="rgba(59, 130, 246, 0.3)" />
              </div>
              <h2 style={styles.welcomeTitle}>Welcome to Umbra</h2>
              <p style={styles.welcomeText}>
                Connect your wallet to access confidential lending on Aave. Your position health factor remains hidden from public view.
              </p>
              <WalletConnect />
            </motion.div>
          </div>
        ) : (
          <div style={styles.content}>
            {/* Proxy Status */}
            <div style={styles.proxyInfo}>
              <div style={styles.proxyInfoContent}>
                <div style={styles.privacyIconBox}>
                  {hasProxy ? (
                    <Shield size={16} color="#4ade80" />
                  ) : (
                    <Plus size={16} color="hsl(217, 91%, 60%)" />
                  )}
                </div>
                <div>
                  <p style={styles.proxyInfoText}>
                    {hasProxy ? (
                      <>
                        Γ£à Proxy deployed
                        <div style={styles.proxyAddressText}>
                          {proxyAddress}
                        </div>
                      </>
                    ) : (
                      "≡ƒôª No proxy deployed. Click 'Deploy Proxy' to get started."
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Position Summary */}
            {hasProxy && (
              <PositionSummary
                position={position}
                isOwner={isConnected && !isPrivacyMode}
                proxyAddress={proxyAddress}
              />
            )}

            {/* Action Buttons */}
            <div style={styles.actionGrid}>
              {!hasProxy ? (
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={deployUserProxy}
                  disabled={isDeploying}
                  style={{
                    ...styles.actionButton,
                    ...(isDeploying ? styles.actionButtonDisabled : {}),
                  }}
                >
                  {isDeploying ? (
                    <span style={styles.loaderContainer}>
                      <Loader2 size={20} style={styles.spinner} />
                      Deploying Proxy...
                    </span>
                  ) : (
                    <>
                      <Plus size={20} color="#60a5fa" />
                      <span>Deploy Your Proxy</span>
                    </>
                  )}
                </motion.button>
              ) : (
                <>
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setActiveModal('deposit')}
                    disabled={isLoading}
                    style={{
                      ...styles.actionButton,
                      ...(isLoading ? styles.actionButtonDisabled : {}),
                    }}
                  >
                    <ArrowUp size={20} color="#4ade80" />
                    <span>Deposit Collateral</span>
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setActiveModal('borrow')}
                    disabled={isLoading}
                    style={{
                      ...styles.actionButton,
                      ...(isLoading ? styles.actionButtonDisabled : {}),
                    }}
                  >
                    <ArrowDown size={20} color="#60a5fa" />
                    <span>Borrow USDC</span>
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setActiveModal('repay')}
                    disabled={isLoading}
                    style={{
                      ...styles.actionButton,
                      ...(isLoading ? styles.actionButtonDisabled : {}),
                    }}
                  >
                    <RefreshCw size={20} color="#facc15" />
                    <span>Repay Debt</span>
                  </motion.button>
                </>
              )}
            </div>

            {/* Keeper Status */}
            {hasProxy && <LiquidationStatus proxyAddress={proxyAddress} />}

            {/* Privacy Notice */}
            <div style={styles.privacyNotice}>
              <div style={styles.privacyNoticeContent}>
                <div style={styles.privacyIconBox}>
                  <Lock size={16} color="hsl(217, 91%, 60%)" />
                </div>
                <div>
                  <h4 style={styles.privacyTitle}>Confidential by Design</h4>
                  <p style={styles.privacyText}>
                    Your collateral, debt, and health factor are encrypted using Nox Protocol's TEE technology. 
                    Only you can view your full position. Keepers only see a boolean value when your position becomes liquidatable.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Modals */}
      <DepositModal
        isOpen={activeModal === 'deposit'}
        onClose={() => setActiveModal(null)}
        onDeposit={handleDeposit}
        isLoading={isLoading}
        transactionState={transactionState}
        walletEthBalance={walletEthBalance}
      />

      <BorrowModal
        isOpen={activeModal === 'borrow'}
        onClose={() => setActiveModal(null)}
        onBorrow={handleBorrow}
        isLoading={isLoading}
        maxBorrow={maxBorrow}
        transactionState={transactionState}
      />

      <RepayModal
        isOpen={activeModal === 'repay'}
        onClose={() => setActiveModal(null)}
        onRepay={handleRepay}
        isLoading={isLoading}
        currentDebt={position.debt}
        transactionState={transactionState}
      />

      {/* Footer */}
      <footer style={styles.footer}>
        <div style={styles.footerContent}>
          <div style={styles.footerLinks}>
            <span>Built on iExec Nox Protocol</span>
            <span>ΓÇó</span>
            <span>WTF Hackathon 2026</span>
            <span>ΓÇó</span>
            <span>Aave v3 Compatible</span>
            <span>ΓÇó</span>
            <span>Sepolia Testnet</span>
          </div>
          <div style={styles.footerBadge}>
            <span>ΓÜí Testnet Demo</span>
            <span>ΓÇó</span>
            <span>≡ƒöÆ Confidential</span>
            {hasProxy && (
              <>
                <span>ΓÇó</span>
                <span style={{ fontSize: "10px", fontFamily: "monospace" }}>
                  Proxy: {proxyAddress?.slice(0, 6)}...{proxyAddress?.slice(-4)}
                </span>
              </>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
