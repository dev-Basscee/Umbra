/**
 * Nox SDK Utilities
 *
 * Uses @iexec-nox/handle v0.1.0-beta.13.
 *
 * IMPORTANT: There is NO NoxHandle class export from this package.
 * The correct API uses client factories:
 *   createViemHandleClient(walletClient) → Promise<HandleClient>
 *   createEthersHandleClient(signer)     → Promise<HandleClient>
 *
 * HandleClient methods:
 *   encryptInput(value, solidityType, applicationContract) → { handle, handleProof }
 *   decrypt(handle)       → { value, solidityType }
 *   publicDecrypt(handle) → { value, solidityType, decryptionProof }
 *   viewACL(handle)       → ACL
 *
 * Source: @iexec-nox/handle/dist/esm/index.d.ts, HandleClient.d.ts
 */

import { createViemHandleClient } from "@iexec-nox/handle";

// lazily-initialised client — set by initNoxClient() once a wallet is connected
let _handleClient = null;

/**
 * Initialise the Nox handle client from a viem WalletClient.
 * Must be called once after wallet connection before using encrypt/decrypt.
 * @param {import('viem').WalletClient} walletClient
 */
export const initNoxClient = async (walletClient) => {
  _handleClient = await createViemHandleClient(walletClient);
};

/**
 * Encrypt input data using Nox SDK.
 * @param {bigint} value                     - Value to encrypt — MUST be bigint (not string)
 * @param {'uint256'|'bool'} solidityType    - Solidity type of the value
 * @param {string} applicationContract       - The proxy contract address (for ACL)
 * @returns {Promise<{handle: string, handleProof: string}>}
 */
export const encryptInput = async (value, solidityType = "uint256", applicationContract) => {
  if (!_handleClient) throw new Error("Nox client not initialised. Call initNoxClient(walletClient) first.");
  const result = await _handleClient.encryptInput(value, solidityType, applicationContract);
  // Contract expects: handle (bytes32) and handleProof (bytes)
  return { handle: result.handle, proof: result.handleProof };
};

/**
 * Decrypt an encrypted handle (ACL-gated — only the handle owner can decrypt).
 * @param {string} handle - bytes32 handle from chain
 * @returns {Promise<{value: any, solidityType: string}>}
 */
export const decryptData = async (handle) => {
  if (!_handleClient) throw new Error("Nox client not initialised. Call initNoxClient(walletClient) first.");
  return await _handleClient.decrypt(handle);
};

/**
 * Public decrypt for keeper bot — returns a gateway-signed proof.
 * @param {string} handle - bytes32 handle from chain
 * @returns {Promise<{value: any, solidityType: string, decryptionProof: string}>}
 */
export const publicDecrypt = async (handle) => {
  if (!_handleClient) throw new Error("Nox client not initialised. Call initNoxClient(walletClient) first.");
  return await _handleClient.publicDecrypt(handle);
};

/**
 * View the ACL for a handle.
 * @param {string} handle - bytes32 handle from chain
 * @returns {Promise<import('@iexec-nox/handle').ACL>}
 */
export const viewACL = async (handle) => {
  if (!_handleClient) throw new Error("Nox client not initialised. Call initNoxClient(walletClient) first.");
  return await _handleClient.viewACL(handle);
};

export default { initNoxClient, encryptInput, decryptData, publicDecrypt, viewACL };
