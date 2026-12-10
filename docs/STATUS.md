# STATUS

Deadline: submission **2026-12-11 08:00 UTC**; feature freeze **2026-12-11 03:00 UTC**.

## Current

| Tier | State | Blocked on |
|---|---|---|
| T0 Verify platform | **GATE PASS** (P6 WARN: no `.env`) | — |
| T1 Contracts + attack suite | next | brief file missing (needed for demo-flow details, not for contract code) |
| T2 Deploy on Aevum | pending | human: `.env` + faucet funding (ADR-003) |
| T3–T8 | pending | — |

## Log

### 2026-12-10 ~02:46 UTC: T0 gate (`pnpm probe:all`): PASS

```
[PASS] P1 — Chain ID, latest block, gas price      chainId 44005, block 5331054, gasLimit 30000000, baseFee 7, gasPrice 1000000000
[PASS] P2 — tUSD8 metadata, EIP-712 domain, rWA    decimals 6, version "2", domainMatches true, selector 0xef55bec6 in impl bytecode
[PASS] P3 — Live ML-DSA-65 verifier                pure/empty-context raw 32-byte msg → 0x…01; one-bit flip → 0x…00; estimateGas 3810323
[PASS] P4 — ERC-8004 registry, EntryPoint, bundler  registry 134 B (ERC-1967 proxy), EntryPoint v0.7 16035 B, bundler chainId 0xabe5
[PASS] P5 — zkEVM finality RPC                     batchByBlock 0xaf4fe, virtual 0xaf336, verified 0xaf2b4
[WARN] P6 — Wallet funding table                   no .env: 10 keys + 4 ML-DSA seeds NOT SET
SUMMARY: P1=PASS  P2=PASS  P3=PASS  P4=PASS  P5=PASS  P6=WARN
T0 GATE (P1, P2, P3-live): PASS
```
Full facts: `docs/VERIFICATION.md`; raw output: `tools/probe/results.json`.

Next: T1 contracts (Foundry init, OZ v5.0.2, shanghai).

## Needs the human

1. **Commit the brief** to `docs/idea-forge/2026-12-10-once-plus-brief.md` (it is not in the repo).
2. **Create `.env`**: either `pnpm keys:init` (random testnet keys; prints addresses only) or by
   hand from `.env.example`.
3. **Fund the wallets** from the faucet per ADR-003 (1.45 tQDAY, 1.9 tUSD8 in total), then run
   `pnpm probe:all` to see the P6 funding table.
