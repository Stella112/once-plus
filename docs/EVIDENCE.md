# EVIDENCE — real Aevum testnet transactions

## Wallet funding from DEPLOYER (2026-12-10, `pnpm fund:send`, all status SUCCESS)

| Transfer | Tx |
|---|---|
| 0.10 tQDAY → CARRIER | [0x27c61b65…](https://explorer-test.qday.info/tx/0x27c61b65962631fb05dc2264789d19c071cff04e13f6fede962b4143fcfe38ab) |
| 0.05 tQDAY → EXPORTER | [0x163bc94c…](https://explorer-test.qday.info/tx/0x163bc94cbf8b0a524c8fa984dfef84ac3b73adf6804ff0912fb3a56228b53d00) |
| 0.03 tQDAY → EXPORTER_NEW | [0x51dd9065…](https://explorer-test.qday.info/tx/0x51dd9065e277bd5af3db2b96e742b9bbf5f85746b225017513a5123aa018b86d) |
| 0.03 tQDAY → LENDER_A | [0xa0366c4a…](https://explorer-test.qday.info/tx/0xa0366c4a99330789ca98d727b0a9ea8389b491bf43c89faaf8fbe959e2af35d0) |
| 0.4 tUSD8 → LENDER_A | [0x97688f2a…](https://explorer-test.qday.info/tx/0x97688f2a155210869b192b1006df8fe4bc3af1daf81c8b330bd539daa30d3761) |
| 0.03 tQDAY → LENDER_B | [0xa1c5bed5…](https://explorer-test.qday.info/tx/0xa1c5bed521cd4e63f47f3374511cd0a0db5494eff8baee88aca89491ee8be3e7) |
| 0.2 tUSD8 → LENDER_B | [0xc7d81c3e…](https://explorer-test.qday.info/tx/0xc7d81c3ec09c6d0023548961b6db83c702244c95b6e49904d67cf09399db65e5) |
| 0.03 tQDAY → LENDER_C | [0x91bcdf51…](https://explorer-test.qday.info/tx/0x91bcdf51ee7922793b18e7d3e33a5a03e6d31de1d6f801a5b74a7c7e748da736) |
| 0.1 tUSD8 → LENDER_C | [0x521d7a9d…](https://explorer-test.qday.info/tx/0x521d7a9d66bbad864044bd22bd65ac313f8d45f5acab25b370654e2c6bdc3ce7) |
| 0.05 tQDAY → IMPORTER | [0xf9e52e90…](https://explorer-test.qday.info/tx/0xf9e52e906266fb641f574265b21c14a7201ae21d36337f7f6dcadcce19861d7b) |
| 1.5 tUSD8 → IMPORTER | [0x09f122aa…](https://explorer-test.qday.info/tx/0x09f122aa8b76a45eb51a18db996e388c04253d2f1f6aafc9700ee14be84f6655) |
| 0.03 tQDAY → ROUTE_APPROVER | [0xc5d37037…](https://explorer-test.qday.info/tx/0xc5d37037285f41f39ede92a2515acd50c5d297ede9cf7bf03483491d0eb7cf0f) |
| 0.10 tQDAY → RELAYER | [0x204c3035…](https://explorer-test.qday.info/tx/0x204c3035cc16b520f48575b0b6b1c9e7e85aeddc9e64d3221aeb73c6c2febfdd) |

## Deployment (2026-12-10, `pnpm deploy:aevum`, commit f4cf4da, gas price 1 gwei, all receipts status=1)

| Contract | Address | Block |
|---|---|---|
| EthActMLDSA65Adapter | [0xfc1cdc0a9108b514f676a86aaafcbcb4c806de9f](https://explorer-test.qday.info/address/0xfc1cdc0a9108b514f676a86aaafcbcb4c806de9f) | 5332712 |
| PaymentIdentity | [0x615feca5e46bb89a8114cebded62781855fa8d75](https://explorer-test.qday.info/address/0x615feca5e46bb89a8114cebded62781855fa8d75) | 5332715 |
| OnceRegistry | [0xe921ad688e8f4d2c2f3ee10cf2da351008b95f98](https://explorer-test.qday.info/address/0xe921ad688e8f4d2c2f3ee10cf2da351008b95f98) | 5332718 |
| OnceFinance | [0xc537c35cddc294de39bc3b6b6735ce3fe9283caf](https://explorer-test.qday.info/address/0xc537c35cddc294de39bc3b6b6735ce3fe9283caf) | 5332720 |
| OnceSettlement | [0x0e20a04802ac989e5a49cdbed0098126fd6a90ed](https://explorer-test.qday.info/address/0x0e20a04802ac989e5a49cdbed0098126fd6a90ed) | 5332722 |

| Tx | What | Gas used |
|---|---|---|
| [0x344ee30e…](https://explorer-test.qday.info/tx/0x344ee30e0990ea8a072fd85eea6725e1f0a49d10cb92e0719c6045fd34da59a6) | create EthActMLDSA65Adapter | 229,140 |
| [0xf587dfbc…](https://explorer-test.qday.info/tx/0xf587dfbcaf31e31eaacfa64a19080052a970951b0bf01c3e63565052b837d042) | create PaymentIdentity | 1,232,644 |
| [0x4b2abe1b…](https://explorer-test.qday.info/tx/0x4b2abe1b285ce82fed1f2e56e73a68d8b80092102e3c148e8a002c8ca9166cc8) | create OnceRegistry | 2,735,673 |
| [0xdb9406d8…](https://explorer-test.qday.info/tx/0xdb9406d8f1e24b7387fdcb630f533d0bdf1ff13893166ade81aec9d9d899cc61) | create OnceFinance | 1,487,070 |
| [0x48fdf6d9…](https://explorer-test.qday.info/tx/0x48fdf6d9b08a6b3f4c22c7ba411e9d1ba33d5bc21756374a608a68ec76644d9e) | create OnceSettlement | 3,018,351 |
| [0x9ae3ee91…](https://explorer-test.qday.info/tx/0x9ae3ee917d628156da3818db375ca232930bf034f30ef9e84774edfd502a7a96) | setModules(address,address) | 68,205 |
| [0xcf8949c0…](https://explorer-test.qday.info/tx/0xcf8949c06792bb2e2a0eba8edb563489c16b14d7f1b1b21f209cb4456d22f804) | addCarrier(bytes32,address,bytes32) | 69,439 |
| [0x37bc5019…](https://explorer-test.qday.info/tx/0x37bc501984acf19989cb84949c4fa047697f9e77ea13081f2dcc47bd4e77f6b8) | register(bytes32,address,bytes32,address) | 115,072 |

Total deploy gas: 8,955,594 (0.00896 tQDAY at 1 gwei). Post-deploy checks (cast): `registry.finance()/settlement()` = deployed modules; `getCarrier(keccak("ONCE-DEMO-CARRIER"))` = (carrier signer, active, pkHash 0xea64f365…); `identity.payoutOf(keccak("ONCE-DEMO-EXPORTER"))` = exporter 0x55bB…2c73; code present at all 5 addresses.

## Demo run (2026-12-10T03:31:32.518Z, `pnpm demo:aevum`)

Shipment BL4471 `0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b` · Remedi BL4472 `0xd5368931abc2e072edd288106459d6ab0c50eb4ba5acded747d2cc09ae1dc321`

| Step | Action | Status | Gas | Tx |
|---|---|---|---|---|
| 1 | registerDocument BL4471 (ECDSA + ML-DSA-65) | success | 4,063,602 | [0x69def092…](https://explorer-test.qday.info/tx/0x69def0929fb6fe67f225d68d0933e3794e6c22596f47742d6c2c1124ff8c53ab) |
| 2 | openClaim target 0.70 repay 0.735 max 10 | success | 139,592 | [0x9431781f…](https://explorer-test.qday.info/tx/0x9431781f94e8901f77438a8315aacced3da92d3a3f4cb67bbcc6eb130f8c5e6d) |
| 3 | openClaim again (duplicate claim) (expected revert: OK) | reverted | 42,651 | [0xef87aeb4…](https://explorer-test.qday.info/tx/0xef87aeb484991cff3fffb237bb09c81039cd796ff570658a06f374d527a76203) |
| 4 | lender A approve 0.4 | success | 55,580 | [0xca219046…](https://explorer-test.qday.info/tx/0xca21904649be05dfb5d8f5d90e8624f6c7aaa6afb1e96b8476d7d71dbb81efb6) |
| 4 | lender A contribute 0.4 | success | 167,694 | [0x60d5930d…](https://explorer-test.qday.info/tx/0x60d5930d7c7a46d0a2dacced006ea0aaf65812cb4b353764aca3c1d41d836936) |
| 4 | lender B approve 0.2 | success | 55,580 | [0xf08ca0ea…](https://explorer-test.qday.info/tx/0xf08ca0ea44ddc18624745cabe89cf7fdab2069af03a3d77fd45564443775fe33) |
| 4 | lender B contribute 0.2 | success | 116,394 | [0xed566c33…](https://explorer-test.qday.info/tx/0xed566c338fe45e52b65a40b906211f4d65bcad94449c1c841c208fa1194169ba) |
| 4 | lender C approve 0.1 | success | 55,580 | [0xe9679ee7…](https://explorer-test.qday.info/tx/0xe9679ee76d6274d7e13afd45a081c1f01c2e1e7d66c98054325ff42f09059c41) |
| 4 | lender C contribute 0.1 | success | 179,105 | [0x287dcb3d…](https://explorer-test.qday.info/tx/0x287dcb3d66eeb44d3e6f4b1f5f207ecbd7215a2fa887c3c4251ecae6f95e4a3c) |
| 5 | confirmDelivery (carrier ECDSA) | success | 66,182 | [0x3c252029…](https://explorer-test.qday.info/tx/0x3c252029d7a1301471cf8c490745b5021516ea76692564ae512b8271ee068027) |
| 6 | settle (importer EIP-3009 auth, relayed) → 5 payouts | success | 331,644 | [0x2ac0513e…](https://explorer-test.qday.info/tx/0x2ac0513ecef368dcf9ad2a95bbf7f40072ae2a5961ee88edf752c8f2fd3e08f1) |
| 7 | registerDocument BL4472 | success | 4,062,398 | [0x9e703c5f…](https://explorer-test.qday.info/tx/0x9e703c5f9c9aca853c7fe9f20878523c5d5cf9ad27a9d2d573d48ab937d34d5f) |
| 7 | deposit 0.20 escrow (importer auth, relayed) | success | 157,247 | [0x88ea2421…](https://explorer-test.qday.info/tx/0x88ea2421adfd520a76537cf598f5c593403dfef77134368ffa839e60c185fe30) |
| 7 | refund (verifier ML-DSA-65 Failure attestation) | success | 3,876,989 | [0xd88d005f…](https://explorer-test.qday.info/tx/0xd88d005f8f613a44d2e864c603bbe0c8c99c922c61cdaa45ee027bd8062d2cd3) |
| 8 | requestReroute (recovery ML-DSA-65) → payouts frozen | success | 3,851,149 | [0x265dbbae…](https://explorer-test.qday.info/tx/0x265dbbae13adba09416bb51442f2c58c8163f74dff0901ece80e36ed5b0fc659) |
| 8 | approveReroute | success | 30,763 | [0xa5d14f56…](https://explorer-test.qday.info/tx/0xa5d14f5629e620a3f325b9c5cbda1985c0000095e30ff1f21301222b13cc426f) |
| 8 | executeReroute (after 60 s delay) | success | 35,541 | [0x9e3543f6…](https://explorer-test.qday.info/tx/0x9e3543f64abd117e35057e33d820982a23f8180c6ff99f965da9dd0a5c2d4ae6) |

Settlement balance deltas (tUSD8, read on-chain before/after step 6): lenderA 0.42 · lenderB 0.21 · lenderC 0.105 · feeReserve 0.01 · exporter 0.255 · importer -1. BL controller after settlement: 0x1AD4e5a6831F5729119A50A57846664b39B36Ea4 (importer). **Five payouts match 0.42 / 0.21 / 0.105 / 0.01 / 0.255.**

Remedi refund to importer: 0.2 tUSD8. Payout after Reroute: 0x3c455D2Acdb4DE047137db1cE41D21D00FC00A7a (EXPORTER_NEW ✓).

Independent check of the settle receipt (`cast receipt 0x2ac0513e… --json`, decoded `Distribution` logs): status 0x1, 5 events —
idx 0 LENDER_A 0.42 (Lender) · idx 1 LENDER_B 0.21 (Lender) · idx 2 LENDER_C 0.105 (Lender) · idx 3 DEPLOYER/fee reserve 0.01 (FeeReserve) · idx 4 EXPORTER 0.255 (Exporter).
Step 3 receipt status: `false` (mined, reverted, 42,651 gas: `BadState(FinancingOpen)` path; rehearsed on a Shanghai anvil fork first).

## Source verification (Blockscout, `forge verify-contract --verifier blockscout`, 2026-12-10)

All five contracts: **Pass - Verified** — OnceRegistry, EthActMLDSA65Adapter, PaymentIdentity, OnceFinance, OnceSettlement.

## T5: post-quantum receipt and finality on Aevum (2026-12-10)

- The attestor's ML-DSA-65 key hash is `0xda93203469c0f4cef0cabe8e1f96aaa25496d4c9f0edc604f762645b200a4fb4` (1952-byte public key, from `ATTESTOR_MLDSA_SEED`).
- `GET /api/v1/receipts/0x311da938…4e0b/attestation` on live Aevum returned the 5 distributions (420000 / 210000 / 105000 / 10000 / 255000). Its finality was **Sequenced**, so `pqFinal: false`. The offline check gave `{"digestOk":true,"keyOk":true,"signatureOk":true,"pqFinal":false}`. With `amountIn` altered, `signatureOk` was false.
- docs/screens/aevum-receipt-sequenced.png shows the live receipt page. The signature was verified in the browser with the network cut, and the page reads "not PQ-final yet: batch is Sequenced".
- **Observed finality states** for settle tx `0x2ac0513ecef368dcf9ad2a95bbf7f40072ae2a5961ee88edf752c8f2fd3e08f1` (batch 718309). This is the record so far. The watcher appends to docs/evidence/finality-watch.json:

| Time (UTC) | State | Tx batch | Virtual batch | Verified batch |
|---|---|---|---|---|
| 2026-12-10T04:24:13.829Z | Sequenced | 718309 | 717809 | 717612 |

## ERC-8004 registration (2026-12-10T08:15:12.108Z)

Agent "ONCE settlement agent" registered in the ERC-8004 Identity Registry `0xF45E7f39Caba1d2055f613970575a7e7069636Be`: tx `0x2245a2fd366fb64b5e6ef25219efd097543e85360c8e2fbb85e890a34ba4abb0` (status success, gas 500272), agentId **1871**, ownerOf → `0x98bFeF1197609986F565bEC63c649017826812AD` (DEPLOYER). Card (data: URI): `0x7b226e616d65223a…`.
