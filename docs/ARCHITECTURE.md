# Architecture

## Components

| Layer | Package | Role |
|---|---|---|
| Contracts | `contracts/src` | OnceRegistry, OnceFinance, OnceSettlement, PaymentIdentity, EthActMLDSA65Adapter (Solidity 0.8.24, OZ 5.0.2) |
| SDK | `packages/sdk` (`@once/sdk`) | Typed client, EIP-712/EIP-3009 signing, offline QR frames, Veil, attestations, mandates, webhooks, ERC-8004 |
| Web | `apps/web` | Next.js dashboard and the REST API `/api/v1` ([API.md](API.md)); relayer and attestor run server-side |
| Indexer | `packages/indexer` | Polls events in ≤1000-block windows; sends ML-DSA-65-signed webhooks |
| MCP | `packages/mcp` | stdio MCP server for AI agents. Write tools need a signed mandate |
| Tools | `tools/` | Probes, deploy, demo, local anvil fork, finality watcher, ERC-8004 registration |

## Contracts

- **OnceRegistry** stores carriers and their pinned ML-DSA-65 key hashes. It holds each shipment's record:
  - The shipment id is `keccak(carrierId, normalized BL number)`.
  - It also stores the document hash, exporter identity, importer, amount and state.
  - `registerDocument` checks the carrier's ECDSA EIP-712 signature and an ML-DSA-65 signature through the adapter.
- **OnceFinance** handles financing.
  - `openClaim`: one claim per shipment.
  - `contribute`: lenders add tUSD8, up to the target and the contributor cap. The 3-argument form stores the hash of the lender's ML-DSA-65-signed financing terms (`termsHashOf`); the terms themselves stay off-chain.
  - When the target is reached, the 0.70 advance goes to the exporter's identity in the same transaction.
  - `withdrawExpired`: lenders get their money back if the target isn't reached.
- **OnceSettlement** handles delivery and payment.
  - `confirmDelivery`: the carrier confirms.
  - `settle`: pulls the importer's EIP-3009 `receiveWithAuthorization` and pays the waterfall in one transaction, in this order: lenders (pro-rata repayment), fee reserve (100 bps), exporter (the remainder).
  - `deposit` / `refund`: for unfinanced escrow; a refund needs the verifier's ML-DSA failure attestation.
  - `cancel`: the exporter can cancel an obligation that never had a claim; any escrow goes back to the importer. Financed or claim-open obligations cannot be cancelled and go to dispute.
  - `openDispute` / `resolveDispute`.
- **PaymentIdentity** maps each identity to its payout address. The only way to change it is `requestReroute` (signed with the ML-DSA recovery key) → `approveReroute` → `executeReroute` after the delay. Payouts are frozen while a reroute is pending.

States: `None → Registered → FinancingOpen → Financed → Delivered → Settled`. The side exits are `FinancingExpired`, `Refunded`, `Disputed` and `Defaulted`.

## Settlement flow

```mermaid
sequenceDiagram
  participant C as Carrier
  participant E as Exporter
  participant L as Lenders
  participant I as Importer (offline)
  participant R as Relayer
  participant S as Contracts
  C->>S: registerDocument (ECDSA + ML-DSA-65)
  E->>S: openClaim
  L->>S: contribute ×3
  C->>S: confirmDelivery
  I-->>R: EIP-3009 authorization (QR frames)
  R->>S: settle(authorization)
  S->>L: repayment
  S->>S: fee reserve
  S->>E: remainder
```

## Keys and trust

- Users sign their own transactions and authorizations in their own wallets.
- The server holds only `RELAYER_PK`, which pays gas, plus the attestor and indexer ML-DSA seeds. It never holds a user spending key.
  - The relayer can only submit an authorization the importer already signed. EIP-3009 binds the payee (`receiveWithAuthorization`), so the relayer can't redirect funds.
  - The attestor signs receipts; it can't move funds.
- All keys come from `.env` (gitignored). Browser demo keys are testnet-only and read from `NEXT_PUBLIC_DEMO_*`.

## Finality

`zkevm_batchNumberByBlockNumber` is compared with `zkevm_virtualBatchNumber` and `zkevm_verifiedBatchNumber`. The result is one of three stages: **Sequenced**, **Virtual** or **ZkVerified**. Receipts become PQ-final only at ZkVerified.

## Design decisions

See [DECISIONS.md](DECISIONS.md) (ADR-001 to ADR-017).
