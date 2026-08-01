/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack: (config) => {
    // Stub missing optional / native-only packages that various connectors
    // drag in but are not needed in a browser environment:
    // @base-org/account → @coinbase/cdp-sdk  (Coinbase connector, unused)
    config.resolve.alias["@base-org/account"] = false;
    config.resolve.alias["@coinbase/cdp-sdk"] = false;
    // @metamask/sdk optionally imports @react-native-async-storage (RN only)
    config.resolve.alias["@react-native-async-storage/async-storage"] = false;
    // pino (WalletConnect dep) tries to require pino-pretty at runtime only
    config.resolve.alias["pino-pretty"] = false;
    return config;
  },
};

module.exports = nextConfig;
