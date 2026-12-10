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
