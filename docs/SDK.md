# @once/sdk

TypeScript, built on viem 2. Every write has a `prepareX` (returns unsigned tx or typed data) and an `x` (sends with your wallet).

```ts
import { createOnce, addressesFromDeployment, aevumTestnet } from "@once/sdk";
const once = createOnce({ chainId: 44005, publicClient, addresses: addressesFromDeployment(deployment), startBlock });
```

A runnable, tested example is in [packages/sdk/examples/quickstart.ts](../packages/sdk/examples/quickstart.ts) (`pnpm sdk:quickstart`). The full write flow is in [packages/sdk/scripts/e2e.ts](../packages/sdk/scripts/e2e.ts) (`pnpm sdk:e2e`).

## Namespaces

The names in **bold** are the ones in the product description; the others are the lower-level calls they use.

| Namespace | Functions |
|---|---|
| `once.documents` | **register**, **sign**, **verify** (offline with pinned keys, or online against the registry; returns `id`), **retrieve**; `amend`, `get`, `hashContent`, `shipmentId`, `carrier`, `controllerOf` |
| `once.identities` | **register**, **resolve** (where it pays now; null while a reroute is pending), **reroute** (recovery ML-DSA request); `approveReroute`, `executeReroute`, `cancelReroute` |
| `once.obligations` | **create** (register the carrier-signed BL), **inspect**, **verify** (public check by id, or by `{carrierId, bl}`; fresh chain reads), **cancel** (only before any claim, exporter only); `openDispute`, `resolveDispute` |
| `once.finance` | **openClaim** (`"0.70"` or base units; expiry 30 min and 10 lenders by default), **contribute** (`{shipmentId, amount, terms}`: `terms` = the lender's ML-DSA signer, its terms hash goes on-chain), **inspect**, **withdrawExpired**; `signTerms`, `verifyTerms`, `approve` |
| `once.settlement` | **quote** (waterfall), **authorize** (importer signs EIP-3009, reads version and amount from chain), **settle**, **relay** (via `relayUrl` or any wallet; returns the receipt); `confirmDelivery`, `deposit`, `release`, `nonce` |
| `once.refunds` | **checkEligibility**, **execute** (with the verifier's attestation, or after the verify deadline); `attestFailure` |
| `once.receipts` | **retrieve**, **verify** (on-chain re-check + attestor ML-DSA signature), **export** (canonical JSON); `fromTx`, `digest` |
| `once.offline` | **sign** (no RPC: `{shipmentId, amount: "1.00"}`), **encode** / **decode** (multi-frame QR `ONCE:i/n:`), **relay**; `status` (the four labels) |
| `once.crypto` | **encrypt** / **decrypt** (Veil: X25519 + ML-KEM-768), **pqSign**, **pqVerify** (ML-DSA-65) |
| `once.metered` | recipe 3, time-metered escrow (only if OnceMetered is deployed): **signOpen** (the payer's one EIP-3009 signature), **open** / `prepareOpen`, **stop**, **release**, **inspect** |
| `once.finality` | **status**: `Pending`, `Sequenced`, `Virtual`, `ZkVerified` (label "Abelian ZK-verified") |

## The description's sample, as written

```ts
const doc = await once.documents.verify(bundle);
const claim = await once.finance.openClaim({ shipmentId: doc.id, target: "0.70", repayment: "0.735" });
await once.finance.contribute({ shipmentId: doc.id, amount: "0.40" });
const auth = await once.offline.sign({ shipmentId: doc.id, amount: "1.00" }); // importer, offline
const receipt = await once.settlement.relay(auth); // when back online
console.log(receipt.distributions); // five payouts
```

This runs (one client per party, three lenders) in [packages/sdk/test/description.test.ts](../packages/sdk/test/description.test.ts) on a fork of Aevum and checks the five payouts and the BL control transfer.

## Standalone modules

- **Veil:** `veilKeypairFromSeed`, `veilEncrypt`, `veilDecrypt`, `veilHash`. Hybrid encryption with X25519 + ML-KEM-768 for each party, using AES-256-GCM.
- **Attestations:** `attestReceipt` and `verifyReceiptAttestation` (ML-DSA-65 over `keccak(canonical receipt)`).
- **Agents:** `signMandate` and `checkMandate`. The `MandateError` codes are BadMandate, UntrustedKey, WrongPrincipal, BadSignature, WrongChain, Expired, OutOfScope, OverLimit and NotPrincipal.
- **Webhooks:** `signWebhook` and `verifyWebhook`. The headers are `X-Once-Signature`, `X-Once-Timestamp` and `X-Once-Key-Hash`; requests older than 10 minutes are rejected by default.
- **ERC-8004:** `erc8004IdentityAbi` and `prepareErc8004Register(agentURI)`.

## Tests

Run `pnpm --filter @once/sdk test`. There are 30 tests: unit tests, integration tests on a fork of Aevum (including the description's sample), and Veil/attestation tests.
