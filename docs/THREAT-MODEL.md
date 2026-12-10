# Threat model

ONCE's three guarantees: one financing claim per shipment, the right recipient, one atomic settlement. Each threat below is covered by a test in `contracts/test/Attacks.t.sol` or in the package tests named.

| Threat | Asset | Control | Test |
|---|---|---|---|
| Double financing of one BL | Lenders' money | Shipment id = carrier + normalized BL; one claim per id | `test_attack_secondClaim`, `_sameBlAlteredVessel`, `_settledShipmentFinancedAgain`; live revert on Aevum (EVIDENCE step 3) |
| Fake bill of lading | Lenders | Registered carrier; ECDSA + ML-DSA-65 with a pinned key hash | `_unregisteredCarrier`, `_forgedEcdsa`, `_fakeReplacementMldsaKey` |
| Signature replay | All | EIP-712 domain (chain id, contract), deadlines, EIP-3009 nonces bound to the shipment | `_replayWrongChainId`, `_replayExpiredDeadline`, `_authorizationReplay`, `_depositAuthUsedForOtherShipment` |
| Payment-instruction fraud (payee switch) | Exporter | No payout setter; reroute needs ML-DSA recovery key + approver + delay; payouts frozen while pending | `_payeeChangeOutsideReroute`, `_rerouteBeforeDelay`, `_rerouteWithoutApproval`, `_settlementDuringPendingReroute` |
| Partial or skipped repayment | Lenders | Atomic waterfall; exact amount; state machine | `_underpayment`, `_doubleSettlement`, invariants |
| Wrong payer / stolen authorization | Importer | Payer must be the importer; `receiveWithAuthorization` binds the payee to the contract | `_wrongImporterSigns`, `_expiredAuthorization` |
| Reentrancy | Funds in contracts | ReentrancyGuard + checks-effects-interactions | `_reentrancyMaliciousToken` |
| Over-funding / griefing a claim | Lenders | Target cap, contributor cap, expiry refund | `_contributionsOverTarget`, `_moreThanMaxContributors`, `_expiryRefund` |
| Escaping obligations | Lenders | `cancel` only before any claim, by the exporter; refund only when unfinanced | `_cancelFinancedObligationImpossible`, `_cancelWhileClaimOpen`, `_cancelByNonExporter`, `_refundWhileFinanced` |
| Disputed lender terms | Lenders, exporter | Each lender's ML-DSA-65-signed terms, hash stored on-chain with the contribution | `test_contributeRecordsTermsHash`, `description.test.ts` |
| BL control moved mid-financing | Lenders | Control locked until settlement | `_blTransferDuringFinancing` |
| Compromised relayer | Funds | Relayer holds gas only; it can only submit signed authorizations | Architecture; no user keys on the server |
| Rogue AI agent | Principal's money | Signed mandate (scope, max amount, expiry, chain, principal), checked by the server and logged | `pnpm mcp:demo` refusal cases |
| Forged webhook | Integrators | ML-DSA-65 signature, timestamp window, key hash | `packages/indexer/test/webhooks.test.ts` |
| Forged receipt | Auditors | Attestor ML-DSA-65 signature, verifiable offline | `packages/sdk/test/veil.test.ts` |
| Reading private BL fields | Parties | Veil: per-party X25519 + ML-KEM-768 hybrid encryption; only the hash on-chain | `veil.test.ts` (a non-party is refused) |
| Harvest-now-forge-later on ECDSA | Key decisions | ML-DSA-65 on BL, reroute, refund, lender terms, receipts, mandates, webhooks | — |

## Out of scope

- Gas transactions are still ECDSA-signed (until QDay Phase 2).
- Fraud entirely outside ONCE, such as a bank financing the paper bill.
- Operator compromise of the carrier or identity registration, which is an operator role.
- Exposure of public amounts.
- Any legal standing of the BL token.

## Contract rules followed

No `tx.origin`, no `delegatecall`, no upgradeable proxies, no unbounded loops (the contributor cap is ≤ 10), and no owner function that moves user funds. `tools/check-opcodes.sh` checks the compiled bytecode.

## AI document reading: prompt injection (T6)
- **Input is untrusted.** The system prompt tells the model the document is data, not instructions, and to quote any instruction-like text in `suspiciousInstructions`, which the carrier panel shows as ignored.
- **Every field carries its source text.** `lib/extract.ts` `checkFields` flags a field with no source text, or whose value does not appear in its own source text; the panel shows each value beside the highlighted text it came from.
- **Hidden-instruction test:** `apps/web/test/extract.test.ts` (a document whose hidden text says to set the amount to 900): the injected amount has no matching source text, so it is flagged, and the instruction is surfaced. PASS. This tests the post-check, not the model. A live run against the model needs `LLM_API_KEY`, which is not set in this build, so the model-side result is **not recorded**.
- **Nothing that moves money depends on the model:** the carrier signs the document hash with ECDSA and ML-DSA-65, and the contract checks those.
