import { createConfig, http, injected } from "wagmi";
import { sepolia, mainnet, arbitrumSepolia } from "wagmi/chains";

export const config = createConfig({
  chains: [mainnet, sepolia, arbitrumSepolia],
  connectors: [injected()],
  transports: {
    [mainnet.id]: http(),
    [sepolia.id]: http(),
    [arbitrumSepolia.id]: http(),
  },
});
