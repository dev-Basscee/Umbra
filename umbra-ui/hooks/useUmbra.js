import { useState, useEffect } from "react";
import { useAccount, useWriteContract, useReadContract } from "wagmi";
import { parseEther, formatEther, parseUnits, formatUnits } from "viem";
import { initNoxClient, encryptInput, decryptData } from "../utils/nox-sdk";

// Import deployment manifest
import deploymentManifest from "../umbra-deployment.json";

// Extract addresses from manifest
const {
  factoryAddress,
  noxComputeAddress,
  noxGatewayUrl,
  tokens,
  chainId
} = deploymentManifest.frontend;

const { WETH, USDC } = tokens;
const { UmbraFactory, UmbraProxy } = deploymentManifest.contracts;

// Factory ABI (from manifest)
const FACTORY_ABI = UmbraFactory.abi;

// Proxy ABI (from manifest)
const PROXY_ABI = UmbraProxy.abi;

export function useUmbra() {
  const { address, isConnected } = useAccount();
  const [proxyAddress, setProxyAddress] = useState(null);
  const [position, setPosition] = useState({
    collateral: "0",
    debt: "0",
    healthFactor: "0",
    isLiquidatable: false,
    isEncrypted: true,
    encCollateral: null,
    encDebt: null,
    encHealthFactor: null,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isDeploying, setIsDeploying] = useState(false);
  const [transactionState, setTransactionState] = useState({
    isLoading: false,
    isError: false,
    isSuccess: false,
    hash: null,
    error: null,
  });

  // 1. Check if user has a proxy deployed
  const { data: proxyData, refetch: refetchProxy } = useReadContract({
    address: factoryAddress,
    abi: FACTORY_ABI,
    functionName: "proxyOf",
    args: [address],
    query: {
      enabled: !!address && isConnected,
    },
  });

  useEffect(() => {
    if (proxyData && proxyData !== "0x0000000000000000000000000000000000000000") {
      setProxyAddress(proxyData);
    } else {
      setProxyAddress(null);
    }
  }, [proxyData]);

  // 2. Deploy proxy using useWriteContract
  const { writeContract: deployProxyContract, isPending: isDeployPending, data: deployData } = useWriteContract();

  // 3. Read encrypted position data from proxy
  const { data: encCollateral } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "encCollateral",
    query: {
      enabled: !!proxyAddress,
    },
  });

  const { data: encDebt } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "encDebt",
    query: {
      enabled: !!proxyAddress,
    },
  });

  const { data: encHealthFactor } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "encHealthFactor",
    query: {
      enabled: !!proxyAddress,
    },
  });

  const { data: isLiquidatable } = useReadContract({
    address: proxyAddress,
    abi: PROXY_ABI,
    functionName: "isLiquidatable",
    query: {
      enabled: !!proxyAddress,
    },
  });

  // 4. Write functions for deposit, borrow, repay
  const { writeContract: writeDeposit, isPending: isDepositPending, data: depositData } = useWriteContract();
  const { writeContract: writeBorrow, isPending: isBorrowPending, data: borrowData } = useWriteContract();
  const { writeContract: writeRepay, isPending: isRepayPending, data: repayData } = useWriteContract();

  // 5. Decrypt position data when it changes (owner only)
  useEffect(() => {
    const decryptPosition = async () => {
      if (!proxyAddress || !address) return;

      try {
        // Attempt to decrypt using Nox SDK
        // This will only work if the caller is the owner (ACL-gated)
        if (encCollateral && encCollateral !== "0x0000000000000000000000000000000000000000000000000000000000000000") {
          const decryptedCollateral = await decryptData(encCollateral, address);
          const decryptedDebt = await decryptData(encDebt, address);
          const decryptedHealthFactor = await decryptData(encHealthFactor, address);

          setPosition(prev => ({
            ...prev,
            collateral: formatEther(BigInt(decryptedCollateral)),
            debt: formatUnits(BigInt(decryptedDebt), 6), // USDC has 6 decimals
            healthFactor: (Number(decryptedHealthFactor) / 1e27).toFixed(2), // Ray to human
            isEncrypted: false,
            encCollateral,
            encDebt,
            encHealthFactor,
          }));
        } else {
          // No encrypted data yet, position is empty
          setPosition(prev => ({
            ...prev,
            collateral: "0",
            debt: "0",
            healthFactor: "0",
            isEncrypted: true,
            encCollateral,
            encDebt,
            encHealthFactor,
          }));
        }
      } catch (error) {
        console.log("Cannot decrypt data (you may not be the owner or data is not initialized)");
        // Keep encrypted state
        setPosition(prev => ({
          ...prev,
          isEncrypted: true,
          encCollateral,
          encDebt,
          encHealthFactor,
        }));
      }
    };

    if (proxyAddress && isConnected) {
      decryptPosition();
    }
  }, [proxyAddress, address, encCollateral, encDebt, encHealthFactor]);

  // Update liquidatable status
  useEffect(() => {
    if (isLiquidatable !== undefined) {
      setPosition(prev => ({
        ...prev,
        isLiquidatable: isLiquidatable,
      }));
    }
  }, [isLiquidatable]);

  // 6. Core functions
  const deployUserProxy = async () => {
    if (!address) return;
    
    setIsDeploying(true);
    setTransactionState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });

    try {
      deployProxyContract({
        address: factoryAddress,
        abi: FACTORY_ABI,
        functionName: "deployProxy",
        args: [WETH, USDC],
      });

      // Wait for transaction
      // The actual transaction hash will be available in deployData after confirmation
      setTransactionState({
        isLoading: false,
        isError: false,
        isSuccess: true,
        hash: deployData || null,
        error: null,
      });
      
      // Refetch proxy address after deployment
      setTimeout(() => {
        refetchProxy();
      }, 5000);
    } catch (error) {
      console.error("Proxy deployment failed:", error);
      setTransactionState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        hash: null,
        error: error.message,
      });
    } finally {
      setIsDeploying(false);
    }
  };

  const deposit = async (amount) => {
    if (!proxyAddress) {
      console.error("No proxy deployed. Please deploy proxy first.");
      return;
    }

    setIsLoading(true);
    setTransactionState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });

    try {
      // Encrypt the amount using Nox SDK
      const amountWei = parseEther(amount);
      const { handle, proof } = await encryptInput(
        amountWei.toString(),
        'uint256',
        proxyAddress
      );

      // Execute the deposit
      writeDeposit({
        address: proxyAddress,
        abi: PROXY_ABI,
        functionName: "depositCollateral",
        args: [handle, proof, amountWei],
      });

      setTransactionState({
        isLoading: false,
        isError: false,
        isSuccess: true,
        hash: depositData || null,
        error: null,
      });
    } catch (error) {
      console.error("Deposit failed:", error);
      setTransactionState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        hash: null,
        error: error.message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const borrow = async (amount) => {
    if (!proxyAddress) {
      console.error("No proxy deployed. Please deploy proxy first.");
      return;
    }

    setIsLoading(true);
    setTransactionState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });

    try {
      // Encrypt the amount using Nox SDK (USDC has 6 decimals)
      const amountUnits = parseUnits(amount, 6);
      const { handle, proof } = await encryptInput(
        amountUnits.toString(),
        'uint256',
        proxyAddress
      );

      // Execute the borrow
      writeBorrow({
        address: proxyAddress,
        abi: PROXY_ABI,
        functionName: "borrow",
        args: [handle, proof, amountUnits],
      });

      setTransactionState({
        isLoading: false,
        isError: false,
        isSuccess: true,
        hash: borrowData || null,
        error: null,
      });
    } catch (error) {
      console.error("Borrow failed:", error);
      setTransactionState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        hash: null,
        error: error.message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const repay = async (amount) => {
    if (!proxyAddress) {
      console.error("No proxy deployed. Please deploy proxy first.");
      return;
    }

    setIsLoading(true);
    setTransactionState({ isLoading: true, isError: false, isSuccess: false, hash: null, error: null });

    try {
      // Encrypt the amount using Nox SDK (USDC has 6 decimals)
      const amountUnits = parseUnits(amount, 6);
      const { handle, proof } = await encryptInput(
        amountUnits.toString(),
        'uint256',
        proxyAddress
      );

      // Execute the repay
      writeRepay({
        address: proxyAddress,
        abi: PROXY_ABI,
        functionName: "repay",
        args: [handle, proof, amountUnits],
      });

      setTransactionState({
        isLoading: false,
        isError: false,
        isSuccess: true,
        hash: repayData || null,
        error: null,
      });
    } catch (error) {
      console.error("Repay failed:", error);
      setTransactionState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        hash: null,
        error: error.message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  // 7. Helper to check if user has a proxy
  const hasProxy = !!proxyAddress && proxyAddress !== "0x0000000000000000000000000000000000000000";

  return {
    position,
    isLoading: isLoading || isDeployPending || isDepositPending || isBorrowPending || isRepayPending,
    isDeploying: isDeploying || isDeployPending,
    transactionState,
    proxyAddress,
    hasProxy,
    deployUserProxy,
    deposit,
    borrow,
    repay,
    isConnected,
    address,
    // Raw encrypted data for debugging
    encCollateral,
    encDebt,
    encHealthFactor,
  };
}
