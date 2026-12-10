# VERIFICATION — facts checked by command

Each entry gives the fact, how it was checked, the date and the trimmed output. Re-run all T0
facts with `pnpm probe:all` (raw output goes to `tools/probe/results.json`).

Probe run: **2026-12-10T02:46:14Z** against `https://rpc-test.qday.info`.

## Toolchain (2026-12-10)

| Tool | Version | Command |
|---|---|---|
| Node | v26.4.0 | `node --version` |
| pnpm | 10.34.6 | `pnpm --version` |
| forge / cast / anvil | 1.10.1 (commit 7c15a1dd) | `forge --version` |
| git | 2.53.0.windows.1 | `git --version` |
| viem | 2.58.10 | `tools/package.json` (pinned) |
| @noble/post-quantum | 0.8.0 | `tools/package.json` (pinned) |
| @noble/hashes | 2.5.0 | `tools/package.json` (pinned) |
| dotenv | 18.0.10 | `tools/package.json` (pinned) |
| tsx / typescript | 4.23.15 / 7.0.2 | `tools/package.json` (pinned) |

`@noble/post-quantum` 0.8.0 API, read from `ml-dsa.d.ts` / `utils.d.ts`:
`ml_dsa65.keygen(seed32) → {publicKey, secretKey}`, `ml_dsa65.sign(msg, secretKey, opts?)`
(`opts.context` defaults to empty; `opts.extraEntropy: false` gives deterministic signing),
`ml_dsa65.verify(sig, msg, publicKey, opts?)`, `ml_dsa65.internal.sign/verify` (no M′ framing).

Solidity toolchain (T1, 2026-12-10): solc **0.8.24**, `evm_version = shanghai` (artifact metadata
`evmVersion: shanghai` for every deployable contract; see `tools/check-opcodes.sh`). OpenZeppelin
Contracts **v5.0.2** (`git tag --points-at HEAD` → `v5.0.2`, commit dbb6104c; `grep -rlE "Transient|tstore|tload|mcopy"`
over `contracts/` → no matches). forge-std **v1.17.0** (f3dae6e6).

T3 packages (2026-12-10, `npm view <pkg> version`, pinned exactly): next **16.5.1**, react/react-dom **19.3.1**, zod **4.6.7**,
server-only **0.0.1**, vitest **5.1.2**, typescript **7.0.2**, @types/react **19.3.3**. `next build` compiles all 7 `/api/v1` routes.
SDK digests and nonce equal the contracts' own view functions (packages/sdk/test/integration.test.ts on a fork).

T4 packages (2026-12-10, `npm view`, pinned exactly; licenses read from package.json): qrcode **1.5.4** (MIT), qr-scanner **1.4.2** (MIT;
API `new QrScanner(video, onDecode, {returnDetailedScanResult:true})`, `.start()`, `.destroy()` checked in its .d.ts),
@types/qrcode **1.5.6**, playwright **1.65.2** (Apache-2.0; chromium-headless-shell v1255). The public `.next` bundle contains
`NEXT_PUBLIC_DEMO_*` names but no key values (grep for the anvil dev key → none).

## P1 — Chain — PASS

| Fact | Value | Source |
|---|---|---|
| Chain ID | **44005** (`0xabe5`) | `eth_chainId` (viem `getChainId`, also raw `curl`) |
| Latest block at probe | 5,331,054 (2026-12-10T02:45:50Z) | `eth_getBlockByNumber latest` |
| Block gas limit | **30,000,000** (was REPORTED, now verified) | latest block `gasLimit` |
| Base fee | **7 wei** (was REPORTED, now verified) | latest block `baseFeePerGas` |
| Gas price | **1,000,000,000 wei (1 gwei)** | `cast gas-price --rpc-url $AEVUM_RPC_URL` → `1000000000`; `eth_gasPrice` same |

T2 deploys use `--legacy --with-gas-price 1000000000` (re-read with `cast gas-price` right before the deploy).

## P2 — tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` — PASS

| Fact | Value |
|---|---|
| `name()` / `symbol()` | `tUSD8` / `tUSD8` |
| `decimals()` | **6** |
| `version()` | `2` |
| `totalSupply()` | 3,227,400,000,000 (3,227,400 tUSD8) |
| `DOMAIN_SEPARATOR()` | `0x7838e6c46f8f9874236c9747d9896552a03d22c7c3e701b198879de2cb658022` |
| Expected separator `keccak256(abi.encode(EIP712Domain typehash, keccak("tUSD8"), keccak("2"), 44005, token))` | `0x7838e6c4…cb658022`: **match** |
| Proxy | 1,496 B proxy; implementation (zos/1967 slot) `0xD6bE708F41b07b2F4A7B48889b8e16626e317597`, 19,824 B |
| `receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)` selector | `0xef55bec6`, **present** as PUSH4 in implementation bytecode |
| `eth_call` with `to ≠ msg.sender` | `execution reverted: FiatTokenV2: caller must be the payee` |
| `eth_call` with `to == msg.sender`, junk sig | `execution reverted: ECRecover: invalid signature` |
| `eth_call` of a non-existent function | `execution reverted` (no reason), so the two reasons above come from the real function |

**Implication:** tUSD8 is Circle FiatTokenV2. `receiveWithAuthorization` must be called by the
payee, so `OnceSettlement` (with `to = address(this)`) is the only valid caller, as designed.
The authorization is signed over the domain above.

Commands used (reproducible):
```
cast call 0x4565…3483 "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)" <from> <to> 1 0 9999999999 0x33…33 27 0x11…11 0x22…22 --from <from> --rpc-url https://rpc-test.qday.info
```

## P3 — ML-DSA-65 verifier `0x3066c6fff86d50FcEC743A6CD9f363e710919919` — PASS (live, no fallback needed)

| Fact | Value |
|---|---|
| Code size | 23,422 B (`eth_getCode`) |
| Key / signature sizes | pk **1952 B**, sig **3309 B** (noble ML-DSA-65) |
| Calldata format | `abi.encodePacked(publicKey, signature, message)` with **32-byte raw message** |
| Signing mode accepted | **FIPS 204 pure ML-DSA, empty context string** (`ml_dsa65.sign(msg, sk)`) |
| Valid signature → | `0x…0001` (returned on the first attempt; hex-string and internal variants were not needed) |
| Same sig, message with last bit flipped → | `0x…0000` |
| `eth_estimateGas` valid verify (call to verifier alone) | **3,810,323** (REPORTED ~3.87M, close) |

Test key: `ml_dsa65.keygen(keccak256("ONCE-T0-P3-PUBLIC-TEST-SEED"))`, a public test seed that is
not a secret. Message: `0x51866d7f59f5fdba7e7ee340719e046efaa00333ef0026621fa14fe0cd74c9d3`.

**Implication:** `EthActMLDSA65Adapter` is the primary verifier. The qID fallback is not needed
(recorded in DECISIONS ADR-002). The verifier returns a 32-byte word; the adapter must check
`success && ret.length == 32 && abi.decode(ret,(uint256)) == 1`.

## P4 — Shared infrastructure — PASS

| Fact | Value |
|---|---|
| ERC-8004 registry `0xF45E7f39Caba1d2055f613970575a7e7069636Be` | 134 B of code: an **ERC-1967 proxy** (delegatecalls to the impl in slot `0x3608…2bbc`) → implementation `0x57f5b243fb3648973a8a7dd53081f82f32135934`. ABI **UNVERIFIED**: T6 must read it from source/spec before use |
| EntryPoint v0.7 `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | 16,035 B of code |
| `https://bundler.qday.info` `eth_chainId` | `0xabe5` |
| bundler `eth_supportedEntryPoints` | `["0x0000000071727De22E5E9d8BAf0edAc6f37da032"]` |

Kernel v3.1 deployment on Aevum: **not yet checked** (only needed for T8).

## P5 — zkEVM finality RPC — PASS

At block 5,331,067 (all results are hex quantities):

| Method | Params | Result |
|---|---|---|
| `zkevm_batchNumberByBlockNumber` | `["0x51587b"]` | `0xaf4fe` (718,078) |
| `zkevm_batchNumber` | `[]` | `0xaf4ff` (718,079) |
| `zkevm_virtualBatchNumber` | `[]` | `0xaf336` (717,622) |
| `zkevm_verifiedBatchNumber` | `[]` | `0xaf2b4` (717,492) |

Finality mapping for the SDK: `batch(tx) ≤ verifiedBatch → ZkVerified`; `≤ virtualBatch → Virtual`;
batch assigned → `Sequenced`; no receipt/batch → `Pending`. At probe time verification lagged the
trusted batch by ~587 batches.

## P6 — Wallet funding — WARN (no `.env` yet)

No `.env` exists. All 10 key variables and 4 ML-DSA seeds are `NOT SET`. Re-run `pnpm probe:all`
after the human creates `.env`; P6 then prints addresses, balances and what to top up.
Funding targets: see DECISIONS ADR-003.

## T1 fork measurements (2026-12-10, local fork of Aevum, real tUSD8 + real verifier)

| Fact | Value |
|---|---|
| `registerDocument` gas incl. on-chain ML-DSA-65 verify | 4,294,559 |
| `settle` gas (EIP-3009 pull + 5 payouts + BL control transfer) | 384,297 |
| Real tUSD8 accepts `receiveWithAuthorization` redeemed by OnceSettlement with the ONCE nonce | yes (`test_fork_fullDemoFlow`) |
| `deal` works on tUSD8 storage in a fork | yes (fork only) |

These are fork gas figures, not on-chain receipts; T2 records real receipts in `docs/EVIDENCE.md`.

## T2 on-chain facts (2026-12-10)

| Fact | Value |
|---|---|
| Blockscout source verification via `forge verify-contract --verifier blockscout --verifier-url https://explorer-test.qday.info/api/` | works (5/5 Pass - Verified) |
| Anvil fork of Aevum needs `--hardfork shanghai` | yes; default hardfork fails eth_call with "Excess blob gas not set" |
| Real gas: registerDocument (ML-DSA) / settle (5 payouts) / refund (ML-DSA) / requestReroute (ML-DSA) | 4,063,602 / 331,644 / 3,876,989 / 3,851,149 |

## Still REPORTED / UNVERIFIED

| Fact | Status | When it gets checked |
|---|---|---|
| ERC-8004 registry ABI | UNVERIFIED | T6 (needs implementation source/spec) |
| Kernel v3.1 on Aevum | NOT USED (own minimal OncePQAccount instead) | T8 |
| bundler eth_sendUserOperation with a 5M-gas ML-DSA op | FAILS (timeout ×3); estimate OK; direct handleOps OK | T8 |
| `eth_getLogs` 1,000-block cap | Verified by docs only | T3 (SDK test that a 1,001-block range errors) |
| `docs/idea-forge/2026-12-10-once-plus-brief.md` | **MISSING from repo** | Human to commit (see STATUS) |

## T6
- @modelcontextprotocol/sdk 1.32.2 (MIT) — registerTool / StdioClientTransport used as documented; mcp:demo PASS.
- ERC-8004 Identity Registry (eips.ethereum.org/EIPS/eip-8004, Draft 2025-08-13): proxy 0xF45E7f39…36Be → impl 0x57f5b243…5934 (no verified source). All spec function selectors + Registered/URIUpdated/MetadataSet topics found in impl bytecode; name()=AgentIdentity, symbol()=AGENT. Status: REPORTED→VERIFIED (selectors), registration untested.
- @anthropic-ai/sdk 1.19.0: messages.parse + zodOutputFormat per bundled claude-api docs; compiles; 501 path tested; live extraction UNVERIFIED (no LLM_API_KEY).

## v2 (description match)
- tUSD8 FiatToken balance slot on the anvil fork is located by probing storage against balanceOf (tools/anvil/local.ts); fork-only.
- v2 contracts: Blockscout "Pass - Verified" for all five (forge verify-contract --guess-constructor-args).
- Live demo v2: all 19 txs status as expected (2 intended reverts); balance deltas read on-chain match 0.42/0.21/0.105/0.01/0.255 with the exporter share at EXPORTER_NEW.

## Revised prompt (2026-12-10)
| Fact | Source | Result |
|---|---|---|
| P7 x402 EVM "exact" scheme pays with an EIP-3009 authorization | https://github.com/coinbase/x402/blob/main/specs/schemes/exact/scheme_exact_evm.md (read 2026-12-10) | **TRUE**: the default/recommended method is EIP-3009 `transferWithAuthorization`, settled by a facilitator. The spec does not mention `receiveWithAuthorization` (ONCE's call). No Aevum facilitator, none built. |
| P7 tUSD8 `transferWithAuthorization` | T0 P2 selector probe (earlier entry) | present (EIP-3009) |
| ADB 2025 trade-finance gap ≈ $2.5 trillion | adb.org: publications list did not show it; search returned 403 | **UNVERIFIED**: figure not used anywhere |
| WEF: >half of African trade-finance requests rejected, gap >$100 bn/yr | weforum.org search returned 403 | **UNVERIFIED**: figure not used anywhere |
| Importer holds 0 tQDAY | `cast balance 0x1AD4…6Ea4` = 0 after tx 0xe66e6d120659fc9035a009408bc157f233db0539715941554e3e68672798fca7 (its 0.05 tQDAY minus 21,000 gas returned to the deployer) | 0 |

## Problem-section figures (checked 2026-12-10 by web search; secondary reporting)

| Claim | Result |
|---|---|
| ADB: global trade finance gap US$2.5 trillion for 2025 | TRUE (ADB Jan 2026 survey, reported by GTR) |
| More than half of trade finance requests in Africa rejected | TRUE as stated in a 2020 WEF-hosted opinion piece by WTO-affiliated authors; an IFC 2022 West Africa study found 21% (lower) |
| Agritrade: about 18 banks, US$670 million; duplicate BLs to several financiers | TRUE (GTR, Bloomberg, Reuters; totals vary by source: US$1.55 bn liabilities, US$983 m secured) |
| Hin Leong: one cargo on several BLs with different dates | UNVERIFIED after a second search: sources document US$3.5 bn owed to 23 banks and cargo released without original BLs, not several BLs for one cargo |
| About US$9.26 billion potential losses in six years | TRUE as a July 2020 Bloomberg estimate |
| Zenrock: same cargo pledged several times, different payment instructions | TRUE as HSBC's court allegations (Reuters) |
| Fake OPay / PalmPay / Kuda transfer receipts in Nigeria | TRUE (Sahara Reporters investigation into Slipcraft, 2026-09-20) |

## QDay bundler, attempt 4 (2026-12-10)
`pnpm aa:pq` through bundler.qday.info: `eth_estimateUserOperationGas` answered; `eth_sendUserOperation` failed with `-32603 RPC Error: local usage error: provider request timeout from client side`. A new account was deployed and funded for the attempt (0.03 tQDAY EntryPoint deposit, 0.01 tUSD8). The live ML-DSA-only UserOperation remains the direct `EntryPoint.handleOps` one (0x738b3ce7…).

## SMS gateway
A free inbound path exists: a Twilio trial account includes a number that can receive SMS and call a webhook. `/api/v1/sms/inbound` accepts Twilio's form-encoded webhook only with `TWILIO_AUTH_TOKEN` set and a valid `X-Twilio-Signature` (HMAC-SHA1 scheme, unit-tested), and replies in TwiML. Not connected to a live Twilio account in this build; the labelled mock stays the default.
