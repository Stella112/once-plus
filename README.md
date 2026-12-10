# ONCE

**A stablecoin payment protocol for trade finance on QDay Aevum testnet (chain 44005).**

ONCE makes three guarantees for every shipment:

1. **One financing claim per shipment, ever.** A bill of lading can be financed once, never twice.
2. **The right recipient.** Payouts go to the payout address registered for the identity. Changing it takes a post-quantum-signed reroute, an approval and a delay, and payouts are frozen while that is pending.
3. **One atomic settlement that pays every party.** The importer's single payment repays every lender, pays the fee and sends the rest to the exporter in one transaction, or nothing moves.

Testnet only. tUSD8 is a test stablecoin.

## The problem

Trade finance still runs on paper bills of lading. The same shipment can be financed twice at two banks. Payment instructions get switched by email fraud. Repaying several lenders means several manual transfers. ONCE puts the bill's hash, the financing claim and the payout waterfall on-chain, so a duplicate claim reverts, a payee switch is visible and delayed, and settlement is a single transaction.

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

All five are source-verified on Blockscout.

| Contract | Address |
|---|---|
| OnceRegistry | [0xe921ad688e8f4d2c2f3ee10cf2da351008b95f98](https://explorer-test.qday.info/address/0xe921ad688e8f4d2c2f3ee10cf2da351008b95f98) |
| PaymentIdentity | [0x615feca5e46bb89a8114cebded62781855fa8d75](https://explorer-test.qday.info/address/0x615feca5e46bb89a8114cebded62781855fa8d75) |
| OnceFinance | [0xc537c35cddc294de39bc3b6b6735ce3fe9283caf](https://explorer-test.qday.info/address/0xc537c35cddc294de39bc3b6b6735ce3fe9283caf) |
| OnceSettlement | [0x0e20a04802ac989e5a49cdbed0098126fd6a90ed](https://explorer-test.qday.info/address/0x0e20a04802ac989e5a49cdbed0098126fd6a90ed) |
| EthActMLDSA65Adapter | [0xfc1cdc0a9108b514f676a86aaafcbcb4c806de9f](https://explorer-test.qday.info/address/0xfc1cdc0a9108b514f676a86aaafcbcb4c806de9f) |

Token: tUSD8 [0x456569838f1d43009A91ebA4263147Afd7233483](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483). The ONCE agent is registered in the ERC-8004 Identity Registry as agent **1871** ([tx](https://explorer-test.qday.info/tx/0x2245a2fd366fb64b5e6ef25219efd097543e85360c8e2fbb85e890a34ba4abb0)).

## Demo flow on Aevum (real transactions)

Shipment BL4471, cocoa, 1.000000 tUSD8. Full table with gas: [docs/EVIDENCE.md](docs/EVIDENCE.md).

| Step | What happens | Tx |
|---|---|---|
| 1 | Carrier registers the BL (ECDSA + ML-DSA-65) | [0x69def092…](https://explorer-test.qday.info/tx/0x69def0929fb6fe67f225d68d0933e3794e6c22596f47742d6c2c1124ff8c53ab) |
| 2 | Exporter opens the financing claim: target 0.70, repay 0.735 | [0x9431781f…](https://explorer-test.qday.info/tx/0x9431781f94e8901f77438a8315aacced3da92d3a3f4cb67bbcc6eb130f8c5e6d) |
| 3 | Second claim on the same BL — **reverts** | [0xef87aeb4…](https://explorer-test.qday.info/tx/0xef87aeb484991cff3fffb237bb09c81039cd796ff570658a06f374d527a76203) |
| 4 | Lenders A/B/C contribute 0.4 / 0.2 / 0.1 | [0x60d5930d…](https://explorer-test.qday.info/tx/0x60d5930d7c7a46d0a2dacced006ea0aaf65812cb4b353764aca3c1d41d836936) [0xed566c33…](https://explorer-test.qday.info/tx/0xed566c338fe45e52b65a40b906211f4d65bcad94449c1c841c208fa1194169ba) [0x287dcb3d…](https://explorer-test.qday.info/tx/0x287dcb3d66eeb44d3e6f4b1f5f207ecbd7215a2fa887c3c4251ecae6f95e4a3c) |
| 5 | Carrier confirms delivery | [0x3c252029…](https://explorer-test.qday.info/tx/0x3c252029d7a1301471cf8c490745b5021516ea76692564ae512b8271ee068027) |
| 6 | Importer's signed authorization, relayed: **five payouts in one tx** — 0.42 / 0.21 / 0.105 / 0.01 / 0.255 | [0x2ac0513e…](https://explorer-test.qday.info/tx/0x2ac0513ecef368dcf9ad2a95bbf7f40072ae2a5961ee88edf752c8f2fd3e08f1) |
| 7 | BL4472: escrow 0.20, verifier's ML-DSA failure attestation → refund | [0xd88d005f…](https://explorer-test.qday.info/tx/0xd88d005f8f613a44d2e864c603bbe0c8c99c922c61cdaa45ee027bd8062d2cd3) |
| 8 | Reroute signed with the ML-DSA recovery key, approved, executed after 60 s | [0x9e3543f6…](https://explorer-test.qday.info/tx/0x9e3543f64abd117e35057e33d820982a23f8180c6ff99f965da9dd0a5c2d4ae6) |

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
Exporter 0x55bB56C396E4028E0c69A96e73AeDF8f85772c73 255000n
finality { status: 'Sequenced', blockNumber: 5332984n, batch: 718309n, ... }
```

Full SDK guide: [docs/SDK.md](docs/SDK.md). REST API: [docs/API.md](docs/API.md).

## Post-quantum

ONCE uses **post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2.**

- **ML-DSA-65, checked on-chain** by Aevum's verifier, for:
  - the carrier's signature on the bill of lading;
  - the recovery key that starts a payout reroute;
  - the verifier's failure attestation that triggers a refund.
- **Receipts are signed with ML-DSA-65 by an attestor** and can be verified offline. A receipt is called *PQ-final* only when the signature is valid **and** Aevum reports the batch as ZK-verified.
- **Veil:** private document fields are encrypted for each party with X25519 + ML-KEM-768 and AES-256-GCM. Only the hash goes on-chain.
- **Agent mandates and webhooks are signed with ML-DSA-65.**

The BL token is protocol-level document control. It is not legal title to the goods.

## Offline statuses

The importer can sign the settlement authorization with no network and pass it over as a QR code. The app shows exactly one of these statuses:

| Status | Meaning |
|---|---|
| Document signature valid | The BL signatures were checked locally; nothing is on-chain yet |
| Signed — awaiting settlement | The importer signed; the relayer has not settled yet |
| Last verified on-chain | The cached on-chain state, with its block number |
| Payment confirmed | The settle tx is mined, with status success |

## Attack suite

25 attacks are in `contracts/test/Attacks.t.sol`, and all pass (each attack is stopped). Run them with `pnpm contracts:test`. Results: [docs/STATUS.md](docs/STATUS.md).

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
| Double settlement | State machine |
| Underpayment | Exact-amount check |
| Reentrancy via malicious token | ReentrancyGuard + CEI |
| Cancelling a financed obligation | No path |

Contract tests: 86 passed, plus 4 fork tests against real tUSD8 and the real ML-DSA verifier. There are also fuzz tests and 5 invariants.

## Limitations

- **No fiat.** Only tUSD8 on testnet. Nothing is connected to banks.
- **No KYC.** Identities are registered by an operator. Nobody is checked.
- **No legal title.** The BL token is protocol-level document control. It is not a legal document of title.
- **Duplicate prevention works only inside ONCE.** A bank outside ONCE can still finance the paper bill.
- **Amounts are public.** Only document fields are encrypted (Veil). Payments and payouts can be seen on-chain.
- **ECDSA still signs transactions.** The post-quantum signatures cover the decisions listed above, not gas payment.
- **Aevum's proofs are slow.** ZK verification of batches can take hours, so "PQ-final" can lag well behind payment.
- **AI BL reading is advisory**, and it is off unless `LLM_API_KEY` is set.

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
