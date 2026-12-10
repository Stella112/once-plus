import { encodeAbiParameters, hashTypedData, keccak256, stringToBytes, type Address, type Hex } from "viem";

/** EIP-712 `Document` message (mirrors the Solidity struct). */
export interface DocumentMessage {
  carrierId: Hex;
  blNumber: string;
  documentHash: Hex;
  exporterIdentity: Hex;
  importer: Address;
  amount: bigint;
  verifyDeadline: bigint;
  version: number;
  sigDeadline: bigint;
}

export const documentTypes = {
  Document: [
    { name: "carrierId", type: "bytes32" },
    { name: "blNumber", type: "string" },
    { name: "documentHash", type: "bytes32" },
    { name: "exporterIdentity", type: "bytes32" },
    { name: "importer", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "verifyDeadline", type: "uint64" },
    { name: "version", type: "uint32" },
    { name: "sigDeadline", type: "uint64" },
  ],
} as const;

const shipmentVersionDeadline = [
  { name: "shipmentId", type: "bytes32" },
  { name: "version", type: "uint32" },
  { name: "sigDeadline", type: "uint64" },
] as const;
export const deliveryTypes = { Delivery: shipmentVersionDeadline } as const;
export const failureTypes = { Failure: shipmentVersionDeadline } as const;
export const rerouteTypes = {
  Reroute: [
    { name: "id", type: "bytes32" },
    { name: "newPayout", type: "address" },
    { name: "nonce", type: "uint64" },
    { name: "sigDeadline", type: "uint64" },
  ],
} as const;
export const receiveWithAuthorizationTypes = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export const registryDomain = (chainId: number, verifyingContract: Address) =>
  ({ name: "ONCE Registry", version: "1", chainId, verifyingContract }) as const;
export const identityDomain = (chainId: number, verifyingContract: Address) =>
  ({ name: "ONCE PaymentIdentity", version: "1", chainId, verifyingContract }) as const;
export const settlementDomain = (chainId: number, verifyingContract: Address) =>
  ({ name: "ONCE Settlement", version: "1", chainId, verifyingContract }) as const;
/** tUSD8 EIP-712 domain (verified on Aevum: name "tUSD8", version "2"). */
export const tusd8Domain = (chainId: number, verifyingContract: Address) =>
  ({ name: "tUSD8", version: "2", chainId, verifyingContract }) as const;

export const documentDigest = (chainId: number, registry: Address, message: DocumentMessage): Hex =>
  hashTypedData({ domain: registryDomain(chainId, registry), types: documentTypes, primaryType: "Document", message });

export const deliveryDigest = (chainId: number, settlement: Address, m: { shipmentId: Hex; version: number; sigDeadline: bigint }): Hex =>
  hashTypedData({ domain: settlementDomain(chainId, settlement), types: deliveryTypes, primaryType: "Delivery", message: m });

export const failureDigest = (chainId: number, settlement: Address, m: { shipmentId: Hex; version: number; sigDeadline: bigint }): Hex =>
  hashTypedData({ domain: settlementDomain(chainId, settlement), types: failureTypes, primaryType: "Failure", message: m });

export const rerouteDigest = (
  chainId: number,
  identity: Address,
  m: { id: Hex; newPayout: Address; nonce: bigint; sigDeadline: bigint },
): Hex => hashTypedData({ domain: identityDomain(chainId, identity), types: rerouteTypes, primaryType: "Reroute", message: m });

/** `shipmentId = keccak256(abi.encode(carrierId, keccak256(bytes(normalizedBl))))`. */
export const shipmentIdOf = (carrierId: Hex, normalizedBl: string): Hex =>
  keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [carrierId, keccak256(stringToBytes(normalizedBl))]));

/** Identifier helper: keccak256 of a UTF-8 label (e.g. carrier or identity ids). */
export const labelId = (label: string): Hex => keccak256(stringToBytes(label));
