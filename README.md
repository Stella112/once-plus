# ONCE

*"A shipment shouldn't be financeable twice, and a payment shouldn't go to the wrong account."*

HUMAN: <one-line founder note>

**ONCE is programmable payment infrastructure for financial obligations on QDay Aevum testnet (chain 44005), settled in tUSD8.** An obligation, such as a shipment, an invoice, an order, a service contract or an AI agent's purchase, becomes an on-chain agreement that can be verified, financed, protected, refunded and settled automatically. Trade finance is the first recipe, not the whole product. Every recipe uses the same financial primitives, SDK and API.

| Recipe | Status |
|---|---|
| Trade finance (flagship) | Built, live on Aevum |
| Refunds (Remedi) | Built, live on Aevum |
| Metered payments: pay for actual usage and recover unused funds | Built, live on Aevum |
| Shared purchasing: several agents or businesses fund one purchase | Built, live on Aevum |
| Milestone payments: funds released against verified progress | Built, live on Aevum |

Three guarantees:

1. **One claim.** A shipment can carry one financing claim, ever, within ONCE.
2. **Right recipient.** Payouts go to a persistent payment identity that cannot be silently redirected. A change takes a post-quantum-signed reroute, an approval and a delay, and payouts are frozen while it is pending.
3. **One settlement.** Every lender, fee and payee is paid in one atomic transaction, or nothing moves.

Two product properties, each with on-chain evidence:

- **One signature, no gas, no account for the payer.** The payer signs one tUSD8 authorization (EIP-3009). A relayer submits it, and the payer holds no tQDAY: the importer's balance was 0 before and after every proof-run settlement: **5 of 5 full flows completed on v3** ([Proof table](docs/EVIDENCE.md), page `/proof`). The pay page is `/pay/<id>`. ONCE's payment authorization uses the same EIP-3009 primitive as the x402 EVM scheme ([note](docs/X402-NOTE.md)).
- **Public verification.** Anyone, human or AI agent, can check any obligation with no login, at `GET /api/v1/verify/<id>` (or `?carrier=&bl=`, CORS open) and on the page `/verify/<id>`. Both show the same chain-read data, signed by the attestor with ML-DSA-65.

Testnet only. tUSD8 is a test stablecoin.

## The problem

Small exporters, especially in Africa, are refused trade finance, and document fraud is one reason lenders pull back. ADB puts the global trade finance gap at US$2.5 trillion for 2025 ([ADB 2026 survey, via GTR](https://www.gtreview.com/news/global/trade-finance-gap-stabilises-at-us2-5tn/)). More than half of trade finance requests in Africa are rejected ([World Economic Forum, 2020](https://www.weforum.org/stories/2020/02/exporters-mind-trade-finance-gap/); an opinion piece by WTO-affiliated authors, 2020 data). Fraud is one cause of the gap, not the whole cause.

| Pain | What happens today | Real-world cases |
|---|---|---|
| Duplicate financing | A lender cannot see whether the same bill of lading or invoice is already pledged to another lender, so one cargo backs several loans | Agritrade: duplicate or "overlapping" bills of lading given to several financiers; about 18 banks, US$670 million ([GTR](https://www.gtreview.com/news/asia/analysis-little-hope-for-banks-caught-up-in-agritrade-collapse/), [Bloomberg via BQ](https://www.bloombergquint.com/markets/singapore-commodities-firm-agritrade-accused-of-fraud-by-banks)). Hin Leong (one cargo on several BLs with different dates: **UNVERIFIED**; what is documented is about US$3.5 billion owed to 23 banks, [S&P Global](https://www.spglobal.com/commodity-insights/en/news-research/blog/crude-oil/092420-after-hin-leong-collapse-of-a-singaporean-oil-prodigy), and cargo released without the original bills of lading). About US$9.26 billion in potential losses across such failures in six years (2020 estimate, [Bloomberg via Daily Maverick](https://www.dailymaverick.co.za/article/2020-07-09-after-9-billion-credit-hit-banks-seek-trade-finance-overhaul/)) |
| Payment redirection | Fraudsters send duplicate invoices with different payment instructions, or a "we changed our account" message | Zenrock (same crude cargo pledged several times, invoices with different payment instructions; HSBC's allegations in court, [Reuters via Yahoo Finance](https://finance.yahoo.com/news/hsbc-alleges-zenrock-sought-multiple-043138306.html)) |
| Lost or stolen wallets | A compromised wallet means lost payouts, with no safe way to change the address | Common in stablecoin businesses |
| Refund conflicts | When a shipment fails, buyer refunds and lender claims collide | Handled by lawyers and banks, slowly |
| Fake proof of payment | Screenshots and forged alerts are treated as proof | Fake-transfer receipts from OPay, PalmPay and Kuda in Nigeria ([Sahara Reporters](https://saharareporters.com/2026/09/20/investigation-how-online-platform-slipcraft-helps-scammers-fake-transfers-generate)) |
| Poor connectivity | Ports and trade corridors often have weak internet, so checks and payments stall | Low-bandwidth regions across Africa |

The core flaw is the same in every row: each party sees only its own records, so nobody can enforce "once". ONCE puts that rule in a shared contract. The bill's hash, the financing claim and the payout Waterfall live on-chain, so a duplicate claim reverts, a payee switch is visible and delayed, and settlement is a single transaction.

## Architecture

```mermaid
flowchart LR
  Carrier -- "ECDSA + ML-DSA-65 signed BL" --> Registry[OnceRegistry]
  Exporter -- openClaim --> Finance[OnceFinance]
  Lenders -- contribute tUSD8 --> Finance
  Importer -- "EIP-3009 authorization (offline/QR)" --> Relayer
  Relayer -- settle --> Settlement[OnceSettlement]
  Settlement -- "5 payouts, one tx" --> Payees[Lenders · Fee reserve · Exporter]
  Registry <--> Identity[PaymentIdentity]
  Registry --> Verifier[ML-DSA-65 verifier adapter]
  Settlement -- events --> Indexer -- "ML-DSA signed webhooks" --> Apps
  Agent[AI agent] -- "MCP + signed mandate" --> MCP[once-mcp] --> Settlement
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Contracts on Aevum testnet

v3 (EIP-712 domain "ONCE", described event names, recipes 3–5), deployed 2026-12-10 from block 5358604. All eight are source-verified on Blockscout. Earlier deployments: [deployments/aevum-v2.json](deployments/aevum-v2.json), [deployments/aevum-v1.json](deployments/aevum-v1.json).

| Contract | Address |
|---|---|
| OnceRegistry | [0x56df03925e960df364c627922cd2d8360302a067](https://explorer-test.qday.info/address/0x56df03925e960df364c627922cd2d8360302a067) |
| PaymentIdentity | [0xa1847245b4dbbd3c7c7798d70ae52c06ff149263](https://explorer-test.qday.info/address/0xa1847245b4dbbd3c7c7798d70ae52c06ff149263) |
| OnceFinance | [0xa732e82a7692162ae7fa47e7c89d73da66feda18](https://explorer-test.qday.info/address/0xa732e82a7692162ae7fa47e7c89d73da66feda18) |
| OnceSettlement | [0x52ba73773185ee808a5d2a33d5861022bee7e826](https://explorer-test.qday.info/address/0x52ba73773185ee808a5d2a33d5861022bee7e826) |
| EthActMLDSA65Adapter | [0xecff19161f3c92c980689d752df7de7369bc482c](https://explorer-test.qday.info/address/0xecff19161f3c92c980689d752df7de7369bc482c) |
| OnceMetered | [0x529bf872699f250556b9b3e7bb5f1547dd3fa5c3](https://explorer-test.qday.info/address/0x529bf872699f250556b9b3e7bb5f1547dd3fa5c3) |
| OncePurchases | [0x968808bdc5ee7f7b347b6fc2a018db3de49d6ad2](https://explorer-test.qday.info/address/0x968808bdc5ee7f7b347b6fc2a018db3de49d6ad2) |
| OnceMilestones | [0x5995e457fc16c08a70cfbd1d9b2e19c088fd78da](https://explorer-test.qday.info/address/0x5995e457fc16c08a70cfbd1d9b2e19c088fd78da) |

Token: tUSD8 [0x456569838f1d43009A91ebA4263147Afd7233483](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483). The ONCE agent is registered in the ERC-8004 Identity Registry as agent **1871** ([tx](https://explorer-test.qday.info/tx/0x2245a2fd366fb64b5e6ef25219efd097543e85360c8e2fbb85e890a34ba4abb0)).

## Demo flow on Aevum (real transactions)

Shipment BL-4471, cocoa, 1.000 tUSD8, run in the same order as the product description's demo flow. Full table with gas: [docs/EVIDENCE.md](docs/EVIDENCE.md).

| Step | What happens | Tx |
|---|---|---|
| 1 | Carrier signs BL-4471 (ECDSA + ML-DSA-65); Veil encrypts the contents; registered with the ciphertext hash | [0xc42d4f39…](https://explorer-test.qday.info/tx/0xc42d4f395b55187562f7978cf8609303d777d621e663a29dfb3e80e95670cf37) |
| 2 | Exporter opens the claim (target 0.70, repay 0.735); lenders A/B/C sign their terms with ML-DSA-65 and fund 0.40 / 0.20 / 0.10; the target is met and the 0.70 advance goes to the exporter | [0x6b393d56…](https://explorer-test.qday.info/tx/0x6b393d569c3a40b63ee5250718fc5c70117275ea87570d26f0dc3c87ca2f9759) [0x15e923ba…](https://explorer-test.qday.info/tx/0x15e923ba1f5130657962dc1efdbd6b91cadf06bc5a0f7d3e33668a005635d44f) [0xde346629…](https://explorer-test.qday.info/tx/0xde3466296b77340b2ac1df2f28abf8510ca124fd73d92d47368ec6482fec56eb) [0xbb18e374…](https://explorer-test.qday.info/tx/0xbb18e37412828adb80a91df7cc61a54244d93241da9df534d7f12116bb940765) |
| 3 | A second claim using the same BL number with an altered vessel — **reverts on-chain**; a second openClaim — **reverts** | [0x5f84da9a…](https://explorer-test.qday.info/tx/0x5f84da9a034a8b2ef8f60a269aab1c48a5db9e2cf87abc8c44360e64e3d9cd38) [0x53825cb8…](https://explorer-test.qday.info/tx/0x53825cb80e9baca179320f28aec2383c75ebb043355131a6c2f3bf1861ae64ee) |
| 4 | Exporter's lost wallet replaced through Reroute: the recovery authority signs (ML-DSA-65), the approver approves, the 60 s delay passes | [0xaa0f9a03…](https://explorer-test.qday.info/tx/0xaa0f9a037ebdef1102ec88bfdaf453e618ba03fa5d9df2184c0dad7ea9ac601b) [0x2502cc64…](https://explorer-test.qday.info/tx/0x2502cc6443710c2c9222d6ffc240578b06beeeaae4e616587e7dfff506e5a6f3) [0xf13f85e3…](https://explorer-test.qday.info/tx/0xf13f85e3fde99ca97f59423a39a5d60f65637b94410fab92527cb35c8c579650) |
| 5 | Carrier confirms delivery; the importer signs the payment offline → "Signed — awaiting settlement" | [0x14291665…](https://explorer-test.qday.info/tx/0x14291665233593293cf8b386e0dc5cd0acd5574baff6ab70fbaf647b5476ae02) |
| 6 | Relayed: **one transaction, five payouts** — 0.420 / 0.210 / 0.105 / 0.010 / 0.255 (to the exporter's new wallet) — and BL control moves to the importer | [0x4388983b…](https://explorer-test.qday.info/tx/0x4388983bc707a9100eb6dc56f1f2e0bda76eaf4ca3ea693d96e353b03ba36529) |
| 7 | BL-4472 (0.20 tUSD8, escrowed, unfinanced) fails verification (verifier ML-DSA-65) → importer refunded | [0x2d7b67df…](https://explorer-test.qday.info/tx/0x2d7b67dfde29c6ffc5cd72ae8e170337ac7a7c39609b9ab568d97c3c04b21cac) [0x68dc0cd1…](https://explorer-test.qday.info/tx/0x68dc0cd1c15de86eac94cb46c452f4b63ed5eff30695ebecd76e2f34c7545718) [0x32a34442…](https://explorer-test.qday.info/tx/0x32a34442f994e7d79508b61d9ad4cde208c84a6ae4368244cf6541e2ebdc55f0) |

Screenshots of the dashboard: [docs/screens](docs/screens).

## SDK quick start

This is [packages/sdk/examples/quickstart.ts](packages/sdk/examples/quickstart.ts). Run it with `pnpm sdk:quickstart`. It is read-only against live Aevum.

```ts
import { createPublicClient, http } from "viem";
import { readFileSync } from "node:fs";
import { addressesFromDeployment, aevumTestnet, createOnce } from "../src/index.ts";

const deployment = JSON.parse(readFileSync(new URL("../../../deployments/aevum.json", import.meta.url), "utf8"));
const once = createOnce({
  chainId: 44005,
  publicClient: createPublicClient({ chain: aevumTestnet, transport: http() }) as never,
  addresses: addressesFromDeployment(deployment),
  startBlock: BigInt(deployment.startBlock),
});

const id = "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b" as const; // BL4471
const s = await once.documents.get(id);
console.log("state", s.stateName, "amount", s.amount);
const receipt = await once.receipts.find(id);
for (const d of receipt!.distributions) console.log(d.kind, d.recipient, d.amount);
console.log("finality", await once.finality.status(receipt!.txHash));
```

Output:

```
state Settled amount 1000000n
Lender 0x3fA6A52Ebe94420Ac259FeEb74eb812aA8E321a4 420000n
Lender 0xC24a758432828BE78637CDa8bA36e8B4379541Ad 210000n
Lender 0xD0a8dd7176f8A7e109b91dc9B5908AE3BF90e6BF 105000n
FeeReserve 0x98bFeF1197609986F565bEC63c649017826812AD 10000n
Exporter 0x3c455D2Acdb4DE047137db1cE41D21D00FC00A7a 255000n
finality { status: 'Sequenced', label: 'Sequenced', blockNumber: 5342401n, batch: 719707n, ... }
```

The description's own sample (`documents.verify` → `finance.openClaim` → `finance.contribute` → `offline.sign` → `settlement.relay` → five payouts) runs as written in [packages/sdk/test/description.test.ts](packages/sdk/test/description.test.ts).

Full SDK guide: [docs/SDK.md](docs/SDK.md). REST API: [docs/API.md](docs/API.md).

## Post-quantum

ONCE uses **post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2.**

- **ML-DSA-65, checked on-chain** by Aevum's verifier (through the `EthActMLDSA65Adapter`), for:
  - the carrier's signature on the bill of lading;
  - the recovery key that starts a payout reroute;
  - the verifier's failure attestation that triggers a refund.
- **Lender financing terms are signed with ML-DSA-65** off-chain; the hash is stored on-chain with each contribution.
- **Receipts are signed with ML-DSA-65 by an attestor** and can be verified offline. A receipt is called *PQ-final* only when the signature is valid **and** Aevum reports the batch as Abelian ZK-verified.
- **Veil:** private document fields are encrypted for each party with X25519 + ML-KEM-768 and AES-256-GCM. Only the hash goes on-chain.
- **Agent mandates and webhooks are signed with ML-DSA-65.**

The BL token is protocol-level document control. It is not legal title to the goods.

## Offline statuses

The importer can sign the settlement authorization with no network and pass it over as an animated multi-frame QR code, a file, or the phone's share sheet (Bluetooth, nearby share). A relay requested offline is queued in the installable web app and sent when the connection returns. The app shows exactly one of these statuses:

| Status | Meaning |
|---|---|
| Document signature valid | The BL signatures were checked locally; nothing is on-chain yet |
| Signed — awaiting settlement | The importer signed; the relayer has not settled yet |
| Last verified on-chain | The cached on-chain state, with its block number |
| Payment confirmed | The settle tx is mined, with status success |

## Attack suite

29 tests in `contracts/test/Attacks.t.sol` cover every attack in the product description, and all pass (each attack is stopped). Run them with `pnpm contracts:test`. Results: [docs/STATUS.md](docs/STATUS.md).

| Attack | Stopped by |
|---|---|
| Second financing claim on the same BL | One claim per shipment id |
| Same BL number, altered vessel | Shipment id = carrier + normalized BL number |
| Financing a settled shipment | State machine |
| Unregistered carrier | Carrier registry |
| Forged ECDSA signature | EIP-712 signer check |
| Replay on another chain id | EIP-712 domain |
| Expired signature deadline | Deadline check |
| Fake replacement ML-DSA key | Key hash pinned per carrier |
| Contributions over target | Target cap |
| Claim expiry | Lenders refunded |
| More than max contributors | Contributor cap |
| BL transfer during financing | Control locked |
| Payee change outside reroute | No setter |
| Reroute before delay | Time lock |
| Reroute without approval | Approver required |
| Settlement during pending reroute | Payouts frozen |
| Wrong importer signs | Payer must be the registered importer |
| Expired authorization | validBefore |
| Deposit authorization used for another shipment | Nonce binds the shipment |
| Authorization replay | EIP-3009 nonce |
| Refund while financed | State machine |
| Cancellation while a lender claim is open | `cancel` only before any claim |
| Double settlement | State machine |
| Underpayment | Exact-amount check |
| Reentrancy via malicious token | ReentrancyGuard + CEI |
| Cancelling a financed obligation | No path |

Contract tests: 90 passed, plus 4 fork tests against real tUSD8 and the real ML-DSA verifier. There are also fuzz tests and 5 invariants.

## Limitations

- **No fiat.** Only tUSD8 on testnet. Nothing is connected to banks.
- **No KYC.** Identities are registered by an operator. Nobody is checked.
- **No legal title.** The BL token is protocol-level document control. It is not a legal document of title.
- **Duplicate prevention works only inside ONCE.** A bank outside ONCE can still finance the paper bill.
- **Carrier trust.** ONCE does not check that the cargo exists; it relies on the carrier's signature, as banks do today.
- **Default is recorded, not recovered.** A defaulted shipment records the lenders' claim; recovery happens off-chain.
- **Amounts are public.** Only document fields are encrypted (Veil). Payments and payouts can be seen on-chain.
- **ECDSA still signs transactions.** The post-quantum signatures cover the decisions listed above, not gas payment.
- **Aevum's proofs are slow.** ZK verification of batches can take hours, so "PQ-final" can lag well behind payment.
- **AI BL reading is advisory**, and it is off unless `LLM_API_KEY` is set.
- **Not built:** fiat on and off ramps, KYC, real carrier or bank integrations, partial re-pledging, ERC-8441 stealth payroll and the SMS relay (stretch goal).
- **Post-quantum smart account (T8, experimental):** `OncePQAccount` is an ERC-4337 account that only ML-DSA-65 can authorize. It ran live on Aevum (see EVIDENCE.md). The public bundler times out on its 3.9M-gas validation, so the operation was submitted to EntryPoint directly.
- **Post-quantum smart account (T8, experimental):** `OncePQAccount` is an ERC-4337 account that only ML-DSA-65 can authorize, and it ran live on Aevum (EVIDENCE.md). The public bundler times out on its 3.9M-gas validation, so the operation was submitted to EntryPoint directly.

## Already live beyond the core

These started on the roadmap and are now built and running on Aevum testnet:

- **SMS relay endpoint** (`/api/v1/sms/inbound`): traders with weak internet can send a signed payment authorization by text as QR frames. Twilio-ready and signature-checked, with a mock gateway as the default.
- **Post-quantum smart account** (`OncePQAccount`): an ERC-4337 account that only ML-DSA-65 can authorize. It ran live on Aevum; the operation was submitted to the EntryPoint directly because the public bundler times out on its 3.9M-gas validation.
- **qID verifier fallback:** ONCE's ML-DSA keys are registered on QDay's qID key store, with a second on-chain verifier path live.
- **Verified-tick metering, shared purchasing and milestone payments:** all three recipes are deployed and verified on the explorer.
- **AI agents:** MCP server with ML-DSA-signed spending mandates, and an ERC-8004 agent identity (agentId 1871).

## What's next

1. **A pilot on one trade corridor:** a Nigeria-to-Europe cocoa shipment end to end with a real exporter, one carrier and a small lender pool.
2. **A live SMS provider** in place of the mock gateway, and bundler support for the post-quantum smart account.
3. **Carrier and bank integrations:** bills of lading from an electronic bill-of-lading platform; lenders connected through the REST API and signed webhooks.
4. **Fiat on and off ramps, plus KYC** for registered identities.
5. **External audit, then mainnet** when Aevum mainnet is available.

## Setup from zero

You need Node 22 or later, pnpm 10, Foundry and git.

```bash
git clone --recursive <this repository's URL> once && cd once
pnpm install
pnpm contracts:test          # 86 contract tests (attack suite, fuzz, invariants)
pnpm test                    # SDK, web, indexer, MCP tests (uses a local anvil fork of Aevum)
pnpm sdk:quickstart          # read the live demo obligation on Aevum
pnpm sdk:e2e                 # full flow through the SDK on a local fork
pnpm mcp:demo                # AI agent flow over MCP on a local fork
pnpm --filter @once/web build && pnpm web:e2e   # dashboard end-to-end in headless Chromium
```

To run the dashboard on Aevum: `cp .env.example .env`, fill in your own testnet keys, then run `pnpm web:dev` and open http://localhost:3000. Never commit `.env`.

Deploying your own copy (`pnpm deploy:aevum`) needs a funded deployer. Use the faucet first; `pnpm fund:plan` prints the funding table.

## License and credits

[MIT](LICENSE). Third-party code is listed in [NOTICE](NOTICE). It includes OpenZeppelin, forge-std, viem, noble, Next.js and the MCP SDK.
