# @once/sdk

TypeScript, built on viem 2. Every write has a `prepareX` (returns unsigned tx or typed data) and an `x` (sends with your wallet).

```ts
import { createOnce, addressesFromDeployment, aevumTestnet } from "@once/sdk";
const once = createOnce({ chainId: 44005, publicClient, addresses: addressesFromDeployment(deployment), startBlock });
```

A runnable, tested example is in [packages/sdk/examples/quickstart.ts](../packages/sdk/examples/quickstart.ts) (`pnpm sdk:quickstart`). The full write flow is in [packages/sdk/scripts/e2e.ts](../packages/sdk/scripts/e2e.ts) (`pnpm sdk:e2e`).

## Namespaces

| Namespace | Main calls |
|---|---|
| `documents` | `hashContent`, `sign(doc, pqSigner, {wallet})`, `verify` (offline: ECDSA + ML-DSA), `register`, `get`, `shipmentId` |
| `identities` | register identity, request / approve / execute / cancel a reroute |
| `obligations` | read the obligation's state and amounts |
| `finance` | `openClaim`, `contribute`, `withdrawExpired`, claim reads |
| `settlement` | `confirmDelivery`, `settle`, `deposit`, `nonce` (derives the EIP-3009 nonce bound to the shipment) |
| `refunds` | `refund` with the verifier's attestation |
| `receipts` | `fromTx`, `find(shipmentId)`, `verify`, `json`, `digest` |
| `offline` | `sign` (the importer's authorization), QR frames `encodeFrames` / `FrameDecoder` (`ONCE:i/n:`) |
| `crypto` | `pqSignerFromSeed`, `mldsaVerify` |
| `finality` | `status(txHash)` → Sequenced / Virtual / ZkVerified |
| `explainError` | maps reverts to plain-language messages |

## Standalone modules

- **Veil:** `veilKeypairFromSeed`, `veilEncrypt`, `veilDecrypt`, `veilHash`. Hybrid encryption with X25519 + ML-KEM-768 for each party, using AES-256-GCM.
- **Attestations:** `attestReceipt` and `verifyReceiptAttestation` (ML-DSA-65 over `keccak(canonical receipt)`).
- **Agents:** `signMandate` and `checkMandate`. The `MandateError` codes are BadMandate, UntrustedKey, WrongPrincipal, BadSignature, WrongChain, Expired, OutOfScope, OverLimit and NotPrincipal.
- **Webhooks:** `signWebhook` and `verifyWebhook`. The headers are `X-Once-Signature`, `X-Once-Timestamp` and `X-Once-Key-Hash`; requests older than 10 minutes are rejected by default.
- **ERC-8004:** `erc8004IdentityAbi` and `prepareErc8004Register(agentURI)`.

## Tests

Run `pnpm --filter @once/sdk test`. There are 28 tests: unit tests, an integration test on a fork of Aevum, and Veil/attestation tests.
