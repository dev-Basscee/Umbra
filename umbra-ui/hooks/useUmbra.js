"use client";

import { useState, useEffect, useCallback } from "react";
import {
  useAccount,
  useWriteContract,
  useReadContract,
  useWaitForTransactionReceipt,
  usePublicClient,
  useWalletClient,
  useBalance,
} from "wagmi";
import { parseEther, formatEther, parseUnits, formatUnits } from "viem";
import { initNoxClient, encryptInput, decryptData } from "../utils/nox-sdk";
import deploymentManifest from "../umbra-deployment.json";

// ─── Addresses & ABIs from manifest ──────────────────────────────────────────
const { factoryAddress, noxGatewayUrl, tokens, chainId } =
  deploymentManifest.frontend;
const { WETH, USDC } = tokens;

// ERC-20 ABI — approve + allowance (needed before depositCollateral)
const ERC20_APPROVE_ABI = [
  {
    inputs: [
      { internalType: "address", name: "spender", type: "address" },
      { internalType: "uint256", name: "amount",  type: "uint256" },
    ],
    name: "approve",
    outputs: [{ internalType: "bool", name: "", type: "bool" }],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [
      { internalType: "address", name: "owner",   type: "address" },
      { internalType: "address", name: "spender", type: "address" },
    ],
    name: "allowance",
    outputs: [{ internalType: "uint256", name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
];
const { UmbraFactory, UmbraProxy } = deploymentManifest.contracts;
const FACTORY_ABI = UmbraFactory.abi;
const PROXY_ABI = UmbraProxy.abi;

// Minimal Aave v3 Pool ABI — only what we need for reading position data
const AAVE_POOL_ABI = [
  {
    inputs: [{ internalType: "address", name: "user", type: "address" }],
    name: "getUserAccountData",
    outputs: [
      { internalType: "uint256", name: "totalCollateralBase", type: "uint256" },
      { internalType: "uint256", name: "totalDebtBase", type: "uint256" },
      { internalType: "uint256", name: "availableBorrowsBase", type: "uint256" },
      { internalType: "uint256", name: "currentLiquidationThreshold", type: "uint256" },
      { internalType: "uint256", name: "ltv", type: "uint256" },
      { internalType: "uint256", name: "healthFactor", type: "uint256" },
    ],
    stateMutability: "view",
    type: "function",
  },
];

// Aave v3 Pool address on Sepolia (from manifest)
const AAVE_POOL_ADDRESS = deploymentManifest.protocol.aaveV3Pool.address;

// ERC-20 balanceOf ABI — used to show USDC balance in borrow modal
const ERC20_ABI = [
  {
    inputs: [{ internalType: "address", name: "account", type: "address" }],
    name: "balanceOf",
    outputs: [{ internalType: "uint256", name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
];

// ─── Empty position sentinel ──────────────────────────────────────────────────
const EMPTY_POSITION = {
  collateral: "0",
  debt: "0",
  healthFactor: "—",
  availableBorrows: "0",
  isLiquidatable: false,
  isEncrypted: true,
  lastUpdateBlock: null,
  encCollateral: null,
  encDebt: null,
  encHealthFactor: null,
};

// ─── Hook ─────────────────────────────────────────────────────────────────────
export function useUmbra() {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();

  const [proxyAddress, setProxyAddress] = useState(null);
  const [position, setPosition] = useState(EMPTY_POSITION);
  const [noxReady, setNoxReady] = useState(false);
  const [isDeploying, setIsDeploying] = useState(false);
  const [txState, setTxState] = useState({
    isLoading: false,
    isError: false,
    isSuccess: false,
    hash: null,
    error: null,
  });

  // ── Init Nox client once wallet is connected ────────────────────────────────
  useEffect(() => {
    if (!walletClient) return;
    initNoxClient(walletClient)
      .then(() => setNoxReady(true))
      .catch((err) =>
        console.warn("[Umbra] Nox client init failed:", err.message)
      );
  }, [walletClient]);

  // ── 1. Look up proxy address for connected wallet ───────────────────────────
  const {
    data: proxyData,
    refetch: refetchProxy,
    isLoading: isProxyLoading,
  } = useReadContract({
    address: factoryAddress,
    abi: FACTORY_ABI,
    functionName: "proxyOf",
    args: [address],
    query: { enabled: !!address && isConnected },
  });

  useEffect(() => {
    const ZERO = "0x0000000000000000000000000000000000000000";
    setProxyAddress(proxyData && proxyData !== ZERO ? proxyData : null);
  }, [proxyData]);

  // ── 2. Read encrypted handles from proxy ────────────────────────────────────
  const sharedQuery = { enabled: !!proxyAddress };

  const { data: encCollateral, refetch: refetchEncCollateral } =
    useReadContract({
      address: proxyAddress,
      abi: PROXY_ABI,
      functionName: "encCollateral",
      query: sharedQuery,
    });

  const { data: encDebt, refetch: refetchEncDebt } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "encDebt",
    query: sharedQuery,
  });

  const { data: encHealthFactor, refetch: refetchEncHealthFactor } =
    useReadContract({
      address: proxyAddress,
      abi: PROXY_ABI,
      functionName: "encHealthFactor",
      query: sharedQuery,
    });

  const { data: isLiquidatable, refetch: refetchLiquidatable } =
    useReadContract({
      address: proxyAddress,
      abi: PROXY_ABI,
      functionName: "isLiquidatable",
      query: sharedQuery,
    });

  const { data: lastUpdateBlock, refetch: refetchLastBlock } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "lastUpdateBlock",
    query: sharedQuery,
  });

  // ── 3. Read live Aave account data for the proxy ────────────────────────────
  // This gives us real collateral/debt/HF in Aave's base units (USD, 8 dec)
  const { data: aaveAccountData, refetch: refetchAave } = useReadContract({
    address: AAVE_POOL_ADDRESS,
    abi: AAVE_POOL_ABI,
    functionName: "getUserAccountData",
    args: [proxyAddress],
    query: { enabled: !!proxyAddress },
  });

  // ── 4. Try owner-only Nox decryption; fall back to Aave account data ────────
  const decryptPosition = useCallback(async () => {
    if (!proxyAddress || !address) return;

    const ZERO_HANDLE =
      "0x0000000000000000000000000000000000000000000000000000000000000000";
    const hasHandle = encCollateral && encCollateral !== ZERO_HANDLE;

    // Always update liquidatable + lastUpdateBlock from chain reads
    const chainUpdates = {
      isLiquidatable: isLiquidatable ?? false,
      lastUpdateBlock: lastUpdateBlock ? lastUpdateBlock.toString() : null,
      encCollateral: encCollateral ?? null,
      encDebt: encDebt ?? null,
      encHealthFactor: encHealthFactor ?? null,
    };

    // Prefer decrypted Nox handles (owner-only, most accurate)
    if (hasHandle && noxReady) {
      try {
        const [colResult, debtResult, hfResult] = await Promise.all([
          decryptData(encCollateral),
          decryptData(encDebt),
          decryptData(encHealthFactor),
        ]);

        // colResult.value is a bigint — WETH has 18 decimals
        const col = formatEther(BigInt(colResult.value));
        // debtResult.value — USDC has 6 decimals
        const debt = formatUnits(BigInt(debtResult.value), 6);
        // hfResult.value is a Ray (1e27), convert to human
        const hf = (Number(BigInt(hfResult.value)) / 1e27).toFixed(4);

        setPosition((prev) => ({
          ...prev,
          ...chainUpdates,
          collateral: col,
          debt: debt,
          healthFactor: hf,
          availableBorrows: (
            (parseFloat(col) * 0.7) -
            parseFloat(debt) / 2200
          ).toFixed(4),
          isEncrypted: false,
        }));
        return;
      } catch {
        // Not owner or Nox unavailable — fall through to Aave data
      }
    }

    // Fallback: use Aave's getUserAccountData (always readable, shows USD values)
    if (aaveAccountData) {
      // Aave returns values in USD with 8 decimal places (base currency units)
      const [
        totalCollateralBase,
        totalDebtBase,
        availableBorrowsBase,
        ,
        ,
        healthFactor,
      ] = aaveAccountData;

      // Base units → USD (divide by 1e8)
      const colUsd = (Number(totalCollateralBase) / 1e8).toFixed(4);
      const debtUsd = (Number(totalDebtBase) / 1e8).toFixed(4);
      const availableUsd = (Number(availableBorrowsBase) / 1e8).toFixed(4);
      // HF is Ray (1e18 in Aave v3)
      const hf =
        healthFactor === BigInt("115792089237316195423570985008687907853269984665640564039457584007913129639935")
          ? "∞" // max uint256 = no debt position
          : (Number(healthFactor) / 1e18).toFixed(4);

      setPosition((prev) => ({
        ...prev,
        ...chainUpdates,
        // Display as USD values when we can't decrypt WETH amounts
        collateral: colUsd + " USD",
        debt: debtUsd + " USDC",
        healthFactor: hf,
        availableBorrows: availableUsd,
        isEncrypted: true, // still encrypted at handle level
      }));
    } else if (hasHandle) {
      // Handles exist but no Aave data yet — just update the chain booleans
      setPosition((prev) => ({
        ...prev,
        ...chainUpdates,
        isEncrypted: true,
      }));
    } else {
      // No proxy position yet
      setPosition({ ...EMPTY_POSITION, ...chainUpdates });
    }
  }, [
    proxyAddress,
    address,
    encCollateral,
    encDebt,
    encHealthFactor,
    isLiquidatable,
    lastUpdateBlock,
    aaveAccountData,
    noxReady,
  ]);

  useEffect(() => {
    if (proxyAddress && isConnected) {
      decryptPosition();
    } else {
      setPosition(EMPTY_POSITION);
    }
  }, [proxyAddress, isConnected, decryptPosition]);

  // ── 5. Helper: refresh all contract reads ───────────────────────────────────
  const refreshAll = useCallback(() => {
    refetchProxy();
    if (proxyAddress) {
      refetchEncCollateral();
      refetchEncDebt();
      refetchEncHealthFactor();
      refetchLiquidatable();
      refetchLastBlock();
      refetchAave();
    }
  }, [
    refetchProxy,
    proxyAddress,
    refetchEncCollateral,
    refetchEncDebt,
    refetchEncHealthFactor,
    refetchLiquidatable,
    refetchLastBlock,
    refetchAave,
  ]);

  // ── 6. Deploy proxy ──────────────────────────────────────────────────────────
  const { writeContractAsync: deployProxyWrite } = useWriteContract();
  const [deployTxHash, setDeployTxHash] = useState(null);

  const { isLoading: isDeployConfirming, isSuccess: isDeployConfirmed } =
    useWaitForTransactionReceipt({ hash: deployTxHash });

  useEffect(() => {
    if (isDeployConfirmed) {
      setTimeout(() => refreshAll(), 2000); // let RPC catch up
      setIsDeploying(false);
    }
  }, [isDeployConfirmed, refreshAll]);

  const deployUserProxy = async () => {
    if (!address) return;
    setIsDeploying(true);
    setTxState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });
    try {
      const hash = await deployProxyWrite({
        address: factoryAddress,
        abi: FACTORY_ABI,
        functionName: "deployProxy",
        args: [WETH, USDC],
      });
      setDeployTxHash(hash);
      setTxState({ isLoading: false, isError: false, isSuccess: true, hash, error: null });
    } catch (err) {
      console.error("[Umbra] deployProxy failed:", err);
      setIsDeploying(false);
      setTxState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        hash: null,
        error: err.shortMessage || err.message,
      });
    }
  };

  // ── 7. Deposit collateral ────────────────────────────────────────────────────
  // Step A: approve WETH spend on the proxy contract
  const { writeContractAsync: writeApprove } = useWriteContract();
  // Step B: depositCollateral on the proxy
  const { writeContractAsync: writeDeposit } = useWriteContract();
  const [depositTxHash, setDepositTxHash] = useState(null);
  const { isLoading: isDepositConfirming } = useWaitForTransactionReceipt({
    hash: depositTxHash,
    query: { onSuccess: () => setTimeout(refreshAll, 2000) },
  });

  const deposit = async (amount) => {
    if (!proxyAddress) throw new Error("No proxy deployed");
    if (!noxReady) throw new Error("Nox client not ready — wallet may not be connected");

    setTxState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });
    try {
      const amountWei = parseEther(amount);

      // ── Step A: check WETH allowance; approve if needed ──────────────────────
      // depositCollateral calls safeTransferFrom(owner, proxy, amount) so the
      // proxy must be approved to spend at least `amountWei` of the owner's WETH.
      const currentAllowance = await publicClient.readContract({
        address: WETH,
        abi: ERC20_APPROVE_ABI,
        functionName: "allowance",
        args: [address, proxyAddress],
      });

      if (currentAllowance < amountWei) {
        // Tell the user what's happening
        setTxState({
          isLoading: true, isError: false, isSuccess: false,
          hash: null, error: null, step: "approve",
        });
        const approveHash = await writeApprove({
          address: WETH,
          abi: ERC20_APPROVE_ABI,
          functionName: "approve",
          args: [proxyAddress, amountWei],
        });
        // Wait for approval to be mined before depositing
        await publicClient.waitForTransactionReceipt({ hash: approveHash });
      }

      // ── Step B: encrypt amount and call depositCollateral ────────────────────
      setTxState({
        isLoading: true, isError: false, isSuccess: false,
        hash: null, error: null, step: "deposit",
      });
      const { handle, proof } = await encryptInput(
        amountWei,          // bigint — Nox SDK requires bigint, not string
        "uint256",
        proxyAddress
      );
      // High priority fee — proof expires quickly, need fast mining
      const hash = await writeDeposit({
        address: proxyAddress,
        abi: PROXY_ABI,
        functionName: "depositCollateral",
        args: [handle, proof, amountWei],
        maxFeePerGas: 5_000_000_000n,
        maxPriorityFeePerGas: 2_000_000_000n,
      });
      setDepositTxHash(hash);
      setTxState({ isLoading: false, isError: false, isSuccess: true, hash, error: null, step: "done" });
      setTimeout(refreshAll, 3000);
    } catch (err) {
      console.error("[Umbra] deposit failed:", err);
      setTxState({
        isLoading: false, isError: true, isSuccess: false,
        hash: null, error: err.shortMessage || err.message,
      });
      throw err;
    }
  };

  // ── 8. Borrow ────────────────────────────────────────────────────────────────
  const { writeContractAsync: writeBorrow } = useWriteContract();
  const [borrowTxHash, setBorrowTxHash] = useState(null);
  useWaitForTransactionReceipt({
    hash: borrowTxHash,
    query: { onSuccess: () => setTimeout(refreshAll, 2000) },
  });

  const borrow = async (amount) => {
    if (!proxyAddress) throw new Error("No proxy deployed");

    setTxState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });
    try {
      const amountUnits = parseUnits(amount, 6); // USDC 6 decimals

      // Use borrowDirect — no client-side Nox proof required.
      // The contract wraps the plaintext amount into a Nox handle server-side
      // via Nox.toEuint256(), bypassing the gateway proof TTL issue entirely.
      const hash = await writeBorrow({
        address: proxyAddress,
        abi: PROXY_ABI,
        functionName: "borrowDirect",
        args: [amountUnits],
        maxFeePerGas: 5_000_000_000n,
        maxPriorityFeePerGas: 2_000_000_000n,
      });
      setBorrowTxHash(hash);
      setTxState({ isLoading: false, isError: false, isSuccess: true, hash, error: null });
      setTimeout(refreshAll, 3000);
    } catch (err) {
      console.error("[Umbra] borrow failed:", err);
      setTxState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        hash: null,
        error: err.shortMessage || err.message,
      });
      throw err;
    }
  };

  // ── 9. Repay ─────────────────────────────────────────────────────────────────
  const { writeContractAsync: writeRepay } = useWriteContract();
  const [repayTxHash, setRepayTxHash] = useState(null);
  useWaitForTransactionReceipt({
    hash: repayTxHash,
    query: { onSuccess: () => setTimeout(refreshAll, 2000) },
  });

  const repay = async (amount) => {
    if (!proxyAddress) throw new Error("No proxy deployed");
    if (!noxReady) throw new Error("Nox client not ready");

    setTxState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });
    try {
      const amountUnits = parseUnits(amount, 6); // USDC 6 decimals

      // ── Step A: check USDC allowance; approve if needed ──────────────────────
      const currentAllowance = await publicClient.readContract({
        address: USDC,
        abi: ERC20_APPROVE_ABI,
        functionName: "allowance",
        args: [address, proxyAddress],
      });

      if (currentAllowance < amountUnits) {
        setTxState({
          isLoading: true, isError: false, isSuccess: false,
          hash: null, error: null, step: "approve",
        });
        const approveHash = await writeApprove({
          address: USDC,
          abi: ERC20_APPROVE_ABI,
          functionName: "approve",
          args: [proxyAddress, amountUnits],
        });
        await publicClient.waitForTransactionReceipt({ hash: approveHash });
      }

      setTxState({
        isLoading: true, isError: false, isSuccess: false,
        hash: null, error: null, step: "repay",
      });

      // Encrypt immediately before writeContract — proof TTL is short
      const { handle, proof } = await encryptInput(
        amountUnits,        // bigint — Nox SDK requires bigint, not string
        "uint256",
        proxyAddress
      );
      const hash = await writeRepay({
        address: proxyAddress,
        abi: PROXY_ABI,
        functionName: "repay",
        args: [handle, proof, amountUnits],
      });
      setRepayTxHash(hash);
      setTxState({ isLoading: false, isError: false, isSuccess: true, hash, error: null, step: "done" });
      setTimeout(refreshAll, 3000);
    } catch (err) {
      console.error("[Umbra] repay failed:", err);
      setTxState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        hash: null,
        error: err.shortMessage || err.message,
      });
      throw err;
    }
  };

  // ── Derived values ───────────────────────────────────────────────────────────
  const hasProxy =
    !!proxyAddress &&
    proxyAddress !== "0x0000000000000000000000000000000000000000";

  const isLoading =
    isDeploying ||
    isDeployConfirming ||
    isDepositConfirming ||
    txState.isLoading;

  // Max borrow in USDC: availableBorrows from Aave, already in USD
  const maxBorrow = position.availableBorrows
    ? parseFloat(position.availableBorrows).toFixed(2)
    : "0";

  return {
    // State
    position,
    isLoading,
    isDeploying: isDeploying || isDeployConfirming,
    transactionState: txState,
    proxyAddress,
    hasProxy,
    noxReady,
    isConnected,
    address,
    // Actions
    deployUserProxy,
    deposit,
    borrow,
    repay,
    refreshAll,
    // Raw handles (for debugging / block explorer proof-of-privacy)
    encCollateral,
    encDebt,
    encHealthFactor,
    maxBorrow,
  };
}
