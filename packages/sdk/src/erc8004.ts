// ERC-8004 Identity Registry (Draft, created 2025-08-13): ABI copied from the official spec (eips.ethereum.org/EIPS/eip-8004).
// Verified against Aevum's registry implementation 0x57f5…5934 behind proxy 0xF45E…36Be: all 9 spec selectors and all 3
// spec events are present in the bytecode (packages/mcp/scripts/erc8004-selectors.ts). See docs/VERIFICATION.md.
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";

export const ERC8004_IDENTITY_REGISTRY_AEVUM = "0xF45E7f39Caba1d2055f613970575a7e7069636Be" as Address;
export const erc8004IdentityAbi = parseAbi([
  "struct MetadataEntry { string metadataKey; bytes metadataValue; }",
  "function getMetadata(uint256 agentId, string metadataKey) view returns (bytes)",
  "function setMetadata(uint256 agentId, string metadataKey, bytes metadataValue)",
  "function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes signature)",
  "function getAgentWallet(uint256 agentId) view returns (address)",
  "function unsetAgentWallet(uint256 agentId)",
  "function register(string agentURI, MetadataEntry[] metadata) returns (uint256 agentId)",
  "function register(string agentURI) returns (uint256 agentId)",
  "function register() returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "function balanceOf(address owner) view returns (uint256)",
  "function name() view returns (string)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
  "event URIUpdated(uint256 indexed agentId, string newURI, address indexed updatedBy)",
  "event MetadataSet(uint256 indexed agentId, string indexed indexedMetadataKey, string metadataKey, bytes metadataValue)",
]);

/** Unsigned `register(string agentURI)` for the registry. */
export const prepareErc8004Register = (agentURI: string, registry: Address = ERC8004_IDENTITY_REGISTRY_AEVUM): { to: Address; data: Hex; value: bigint } => ({
  to: registry, value: 0n, data: encodeFunctionData({ abi: erc8004IdentityAbi, functionName: "register", args: [agentURI] }),
});
