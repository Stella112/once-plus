# DECISIONS (ADR log)

## ADR-001: Repository root is `C:\aevum`, not `once-plus/`
- **Context:** The build prompt assumes a checkout named `once-plus`. The session's working
  directory `C:\aevum` was empty and not a git repo, and the brief
  `docs/idea-forge/2026-12-10-once-plus-brief.md` was not present.
- **Decision:** `git init` in `C:\aevum` and use it as the repo root. The package name stays
  `once-plus`. Proceed with T0, which does not depend on the brief. T1 is the first tier
  whose details (demo-flow steps, SDK namespaces) refer to the brief.
- **Consequence:** The human must commit the brief before T1 is gated. Where the prompt and the
  brief would overlap, the prompt is followed until the brief arrives.

## ADR-002: Use the live eth-act ML-DSA-65 verifier, no qID fallback
- **Context:** P3 showed `0x3066…9919` returns `1` for `abi.encodePacked(pk, sig, msg32)` with a
  FIPS 204 pure ML-DSA-65 signature (empty context) and `0` for a one-bit change. It needs ~3.81M gas.
- **Decision:** `EthActMLDSA65Adapter` is the production verifier. `QidMLDSAAdapter` is not
  vendored unless the live verifier regresses. Off-chain signing uses
  `ml_dsa65.sign(digest32, sk)` (empty context; deterministic with `extraEntropy:false` in tests).
- **Consequence:** Each `registerDocument` / `requestReroute` / `refund` carries ~4M gas of PQ
  verification plus ~5.3 KB of calldata. That fits easily in the 30M block gas limit.

## ADR-003: Wallet funding targets for the T2 demo
- **Context:** Gas price 1 gwei (P1). Estimated worst case for the whole deploy is ~25M gas
  (0.025 tQDAY), and each ML-DSA-bearing tx is ~5M gas (0.005 tQDAY).
- **Decision:** Minimum balances, with about 10× headroom:

  | Wallet | tQDAY | tUSD8 |
  |---|---|---|
  | DEPLOYER | 0.5 | 0 |
  | CARRIER | 0.2 | 0 |
  | EXPORTER | 0.1 | 0 |
  | EXPORTER_NEW | 0.05 | 0 |
  | LENDER_A / B / C | 0.05 each | 0.4 / 0.2 / 0.1 |
  | IMPORTER | 0.05 | 1.2 (1.0 for BL-4471 + 0.2 for BL-4472) |
  | ROUTE_APPROVER | 0.05 | 0 |
  | RELAYER | 0.3 | 0 |
  | **Total** | **1.45** | **1.9** |
- **Consequence:** That is one day of the web faucet for tQDAY. tUSD8 needs about 2 days of the
  web faucet, or one Discord `/faucet` (5 tUSD8) sent to the importer, who then sends the
  lenders their amounts.

## ADR-004: Optional `pnpm keys:init` helper
- **Context:** §11 says the human creates keys, and keys must never pass through chat.
- **Decision:** Provide `tools/keys/init-env.ts`. It writes `.env` locally with random testnet
  keys, prints only addresses and ML-DSA public-key hashes, and refuses to overwrite an
  existing `.env`. Claude Code does not run it against the repo; the human does, or writes
  `.env` by hand.
- **Consequence:** Setup is faster and no secret appears in chat or logs.

## ADR-005: tUSD8 is Circle FiatTokenV2; settlement is the payee
- **Context:** P2 showed `receiveWithAuthorization` reverts `FiatTokenV2: caller must be the payee`
  when `to != msg.sender`.
- **Decision:** `OnceSettlement` always passes `to = address(this)` and is the only caller.
  The local mock token for unit tests reproduces this check, plus `authorizationState` nonce
  reuse rejection.
- **Consequence:** A user cannot front-run by redeeming the authorization elsewhere: only this
  contract can redeem it, and the nonce binds it to (shipment, version, payer, amount, attempt).

## ADR-006: QidMLDSAAdapter not built
- **Context:** §7 lists `QidMLDSAAdapter` as the fallback verifier. P3 proved the live eth-act verifier
  works (ADR-002). The qID `MLDSAKeyStore` ABI is REPORTED only, and no deployed address is known.
- **Decision:** Do not write the qID adapter. Writing it now would mean guessing an unverified ABI (§2.1).
  If the live verifier regresses before the deadline, vendor qID (MIT) and write the adapter against its source.
- **Consequence:** One IPQVerifier implementation in `src/` (EthActMLDSA65Adapter) plus a unit-test-only mock.

## ADR-007: Amendments cannot change commercial terms
- **Context:** §7 allows `amendDocument` while Registered or FinancingOpen but does not say which fields
  may change. Changing `amount`/`importer` mid-financing could strand lenders (Underpaid) or break escrow.
- **Decision:** An amendment must keep `importer`, `amount` and `exporterIdentity` (`BadAmendment`); it may
  change `documentHash` (e.g. vessel), `verifyDeadline` and `ciphertextHash`. It needs a strictly greater
  `version` and both carrier signatures. Settlement authorizations bind `version`, so an amendment
  invalidates outstanding unredeemed importer authorizations (they must re-sign).
- **Consequence:** A commercial change requires a new BL number (new shipment).

## ADR-008: Edge Disputed → Delivered (conflict in §7, safer choice)
- **Context:** §7's edge list says `Disputed→(Settled|Defaulted)`, but `resolveDispute(delivered=true)`
  says "→ Delivered path". With no escrow, settling directly is impossible: the importer's authorization
  has to be redeemed via `settle`, which requires `Delivered`.
- **Decision:** `resolveDispute(true)`: if escrow exists, distribute it immediately (Disputed→Settled);
  otherwise move to Delivered (added edge Disputed→Delivered) so the importer settles normally.
  `resolveDispute(false)` → Defaulted, escrow (if any) back to the importer, `Defaulted(id, repayment)` emitted.
- **Consequence:** No new money path: Delivered still requires the full payment through the Waterfall.

## ADR-009: Smaller safety choices inside §7's scope
- **Cancelled Reroute burns the nonce**, so the cancelled request's ML-DSA signature cannot be replayed.
- **Payout freeze also blocks** `openClaim`, completing a contribution, `registerDocument` (the BL token would mint
  to a payout being replaced), `settle`, `release` and `resolveDispute(true)`. All of these revert `IdentityFrozen`.
- **`openClaim` requires `repayment + fee ≤ amount`** (`BadTerms`), so a funded claim can always be repaid in
  full at settlement. `Underpaid` remains as a defensive check.
- **`ClaimExists` is defensive.** A shipment never returns to `Registered`, so the state check fires first.
  Either way a second claim always reverts; `test_attack_secondClaim` covers it.
- **`ciphertextHash` is unsigned metadata.** A front-runner could set a wrong value only on first registration.
  Veil clients check the decrypted plaintext against the signed `documentHash`, so a wrong value causes a decrypt
  failure, never deception. The carrier fixes it with `amendDocument`.
- **BL numbers are 1–64 bytes**, A–Z/0–9 only. `BL-4471` normalises to `BL4471` (SDK strips other characters, uppercases).
- **Each contract has its own EIP-712 domain**: `ONCE Registry`/1, `ONCE PaymentIdentity`/1, `ONCE Settlement`/1.
- **`FinancingExpired` can only be refunded**, following §7's edge list. Delivery after an expired claim is
  not possible. Logged in IDEAS-LATER.
- **Settlement checks its balance delta after `receiveWithAuthorization`** (`PaymentNotReceived`).

## ADR-010: Deployment wiring
- **Context:** §7 T2 lists the order adapter → registry → identity → …, but `OnceRegistry`'s constructor needs the identity
  address (it mints BL control to `identity.payoutOf`). §6 has no env var for a fee reserve.
- **Decision:** Deploy adapter → identity → registry → finance → settlement. The fee reserve and the arbiter are DEPLOYER
  (the env says DEPLOYER is "also admin and arbiter"). Demo ids: `carrierId = keccak256("ONCE-DEMO-CARRIER")`,
  `exporterIdentity = keccak256("ONCE-DEMO-EXPORTER")`. Funding targets were lowered from ADR-003 after
  measuring gas (tools/fund/distribute.ts).
- **Consequence:** The fee payout of the demo shows up as a DEPLOYER balance delta of 0.010000 tUSD8.

## ADR-011: Own multi-frame QR format
- **Context:** A SignedAuthorization (~1 KB of JSON) is too large for one dependable QR code. No QR-chunking library was verified.
- **Decision:** Frames are `ONCE:<i>/<n>:<chunk>`, carrying base64url of the canonical JSON. Frame 1 is `ONCE:1/<n>:<sha256>:<chunk>`, with the SHA-256 of the whole base64 payload. The decoder accepts frames in any order and ignores duplicates. It rejects a hash mismatch, a frame-count mismatch and an incomplete set.
- **Consequence:** Rendering the frames as QR images (T4 UI) needs only a plain QR encoder. A tampered frame is caught before anything is submitted.

## ADR-012: Local test network = anvil fork of Aevum
- **Context:** sdk:e2e and the API docs need a full flow without spending real tUSD8 or polluting the testnet deployment.
- **Decision:** `tools/anvil/local.ts` forks Aevum (`--hardfork shanghai`) and deploys fresh contracts with anvil's public dev keys and fixed public test seeds for ML-DSA. It funds tUSD8 by impersonating our own deployer, on the fork only. Broadcasts go to `contracts/broadcast-local` and the record to `deployments/local.json` (both gitignored).
- **Consequence:** The tests run against the real tUSD8 (FiatTokenV2) and the real ML-DSA verifier. A run takes about 40 s to start.

## ADR-013: Dashboard wiring
- **Context:** The panels must use only the SDK. The browser needs chain access that the Offline toggle can cut, and the demo keys are visible in the browser.
- **Decision:** All browser RPC goes through `/api/rpc`, a same-origin proxy with a method allowlist (no anvil_/debug_ methods, no batches, 3000/min/IP). The SDK's transport throws OfflineError while offline, whether that is the toggle or `navigator.onLine`. Demo keys come from `NEXT_PUBLIC_DEMO_*` only and are labelled "TESTNET DEMO KEY". With an injected wallet, every role uses that one account. permissionless calls take their gas from an existing role: Recovery submits with the route approver's wallet, and the Verifier's refund with the importer's. One shared obligation read per action (ObligationProvider).
- **Consequence:** A public build without demo keys works read-only or with an injected wallet. The service worker caches the shell and `/api/v1/carriers/:id` (network-first), so documents can be verified offline.

## ADR-014: Veil key distribution and the attestor
- **Context:** Veil needs each party's public X25519 and ML-KEM-768 keys. The attestor must sign receipts without holding user funds.
- **Decision:** A Veil public key is exchanged off-chain, like any trade-document contact detail. The demo derives each party's Veil keys in the browser from that party's own demo secret (HKDF-separated), and nothing secret leaves the browser. The KEK is HKDF-SHA-256 over (X25519 ss ‖ ML-KEM ss), with a salt bound to the ephemeral key, the KEM ciphertext and the recipient key, and info bound to the party label. The content and the wrapped keys use AES-256-GCM, with AAD. `/api/v1/veil/:hash` is a content-addressed store: the server recomputes the hash and cannot decrypt. The attestor signs `keccak256(canonical receipt JSON)` once per receipt. PQ-final is computed by the client as a valid signature plus a ZkVerified batch, never taken on the server's word. The server reads only `RELAYER_PK` and `ATTESTOR_MLDSA_SEED` from the root .env, by name.
- **Consequence:** If either the X25519 or the ML-KEM secret leaks alone, decryption still fails (tested). The attestor key is trust-on-first-use unless `NEXT_PUBLIC_ATTESTOR_PK_HASH` pins it. The hash is published here and in EVIDENCE.md.

## ADR-015 — Agents act only under signed mandates
MCP write tools require an ML-DSA-65-signed mandate (scope, maxAmount, expiry, chainId, principal) from a trusted key; the relayer never holds spending keys — the importer still signs the EIP-3009 authorization.

## ADR-016 — AI document reading is advisory
Extraction proposes fields; the carrier applies and checks them before signing. Off unless LLM_API_KEY is set. Nothing is stored server-side.

## ADR-017 — ERC-8004 registration is human-gated
A public write to a shared registry; `--send` only after explicit approval.

## ADR-018 — Lender terms: ML-DSA-65 off-chain, hash on-chain
Context: the product description puts lender financing terms under ML-DSA-65 with the hash on-chain. Decision: `OnceFinance.contribute(shipmentId, amount, termsHash)` stores `termsHashOf[shipmentId][lender]`; the terms (`once.terms.v1`: chain, finance contract, shipment, lender, amount, target, repayment, expiry) are canonical JSON, signed by the lender's ML-DSA-65 key off-chain. Consequence: an on-chain commitment each lender can later prove; the 2-argument `contribute` remains for callers without a PQ key.

## ADR-019 — `cancel` only before any claim
Context: the description lists `once.obligations.cancel` and an attack "refund or cancellation while a lender claim is open". Decision: `OnceSettlement.cancel` by the exporter's payout address, only in state Registered (no claim ever opened); escrow returns to the importer; state → Refunded, so the shipment can never be financed. Consequence: claim-open and financed obligations cannot be cancelled.

## ADR-020 — Redeploy (v2) and re-run the demo in the description's order
Context: the two contract changes need a new deployment; the description's demo replaces the exporter's wallet before settlement and rejects an altered-vessel claim. Decision: deployed v2, kept v1 addresses in deployments/aevum-v1.json and its evidence labelled superseded, re-ran the live demo in the description's order. Consequence: the exporter's 0.255 goes to its new wallet; the altered-vessel and second-claim reverts are on the explorer.

## ADR-021 — Revised prompt adopted mid-build (2026-12-10 ~17:40 Lagos)
Context: a revised prompt adds the recipes framing, the zero-gas payer proof, the public verify endpoint and page, a pay page, a Proof table, an optional metered recipe and a naira display. Decision: build them on top of the existing v2 deployment; the core contracts are unchanged. Consequence: the importer's 0.05 tQDAY was returned to the deployer (tx 0xe66e6d12…) so its balance is 0 for every relayed settlement.

## ADR-022 — T6.5 go
Context: go/no-go at 01:00 Lagos; T0–T4 had passed and about 9 h remained before the freeze. Decision: GO. `OnceMetered.sol` is a separate contract (core untouched). `open` takes an explicit `payer` (the EIP-3009 `from`, which the spec's signature left implicit) and packs the authorization into an `Auth` struct to avoid stack-too-deep. The nonce domain is `ONCE_METERED_V1`, binding chain, contract, id, payer, seller, duration and amount. The seller check uses the PaymentIdentity payout, frozen ⇒ `IdentityFrozen`. Consequence: 9 tests (incl. a 512-run conservation fuzz), SDK `once.metered`, routes `/metered/*`, and `recipe: "metered"` in /verify.

## ADR-023 — Problem figures
Context: the prompt lets the README use the ADB and WEF figures only if re-verified. adb.org and weforum.org refused automated fetches (403). Decision: neither figure is used anywhere. Consequence: the problem section is qualitative.

## ADR-024: QidMLDSAAdapter built (supersedes ADR-006)
- **Context:** The description names qID's MIT-licensed `MLDSAKeyStore` as the fallback verifier behind `IPQVerifier`. Its source is now read: github.com/MendeMatthias/qid-aevum-agent-limits, `src/MLDSAKeyStore.sol` (MIT, Copyright (c) 2026 Matthias Mende), reported on Aevum at 0x44f5597c0a0aa0d9a7636be97039948d03f76065 (eth_getCode returns code). Its verifier was written from FIPS 204 by that team; qID itself is used only off-chain there.
- **Decision:** `contracts/src/adapters/QidMLDSAAdapter.sol` implements `IPQVerifier` over the key store (`verify(keccak256(pk), message, sig)`, pure ML-DSA, empty context). Unknown or unexpanded keys, wrong lengths and reverts return false. Tests use a mock with the same interface and behaviour.
- **Live (owner-approved 2026-12-10):** ONCE's carrier, recovery and milestone-verifier ML-DSA-65 keys are registered and fully expanded on that store (19 transactions, about 0.0925 tQDAY from the deployer). `QidMLDSAAdapter` is deployed at 0xda178686542e1b2fcb68e1097b7001021e5ee404; through it a real verifier signature returns true and a one-bit-tampered one false (`tools/qid/register.ts`, docs/evidence/qid-fallback.json).
- **Not done:** the v3 contracts keep the eth-act adapter (immutable, no upgrade path by design); the qID adapter is a deployed, tested swap-in for a future deployment.
