import { createConfig, http } from "wagmi";
import { sepolia, mainnet, arbitrumSepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";

// Use injected() with EIP-6963 provider discovery.
// This directly requests the MetaMask browser extension via its registered
// rdns ("io.metamask") — no MetaMask SDK involved, no mobile deep-link,
// no interception by Trust Wallet or Coinbase Wallet.
// EIP-6963 is supported by MetaMask extension v11+ (all current versions).
export const config = createConfig({
  chains: [sepolia, arbitrumSepolia, mainnet],
  connectors: [
    injected({
      target() {
        // Return the MetaMask provider from the EIP-6963 announced providers list.
        // If multiple wallets are installed, this picks exactly MetaMask and
        // nothing else, regardless of which wallet claimed window.ethereum first.
        const provider = typeof window !== "undefined"
          ? window.ethereum?.providers?.find?.(
              (p) => p.isMetaMask && !p.isTrustWallet && !p.isCoinbaseWallet
            ) ?? (window.ethereum?.isMetaMask ? window.ethereum : undefined)
          : undefined;

        return {
          id: "metaMask",
          name: "MetaMask",
          provider,
        };
      },
    }),
  ],
  transports: {
    [mainnet.id]: http(),
    [sepolia.id]: http(),
    [arbitrumSepolia.id]: http(),
  },
});
