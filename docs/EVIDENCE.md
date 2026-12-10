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

> The v1 sections below are the first deployment. The current deployment (v2: lender terms hash, `cancel`) and its demo run in the product description's order are at the end of this file. v1 addresses: deployments/aevum-v1.json.

## v1 (superseded) — Deployment (2026-12-10, `pnpm deploy:aevum`, commit f4cf4da, gas price 1 gwei, all receipts status=1)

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

## v1 (superseded) — Demo run (2026-12-10T03:31:32.518Z, `pnpm demo:aevum`)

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

## v1 (superseded) — Source verification (Blockscout, 2026-12-10)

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

## v2 — Demo run in the product description's order (2026-12-10T08:49:59.918Z, `pnpm demo:aevum`)

Shipment BL4471 `0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b` · Remedi BL4472 `0xd5368931abc2e072edd288106459d6ab0c50eb4ba5acded747d2cc09ae1dc321`

| Step | Action | Status | Gas | Tx |
|---|---|---|---|---|
| 1 | registerDocument BL4471 (ECDSA + ML-DSA-65, Veil ciphertextHash) | success | 4,062,348 | [0xc42d4f39…](https://explorer-test.qday.info/tx/0xc42d4f395b55187562f7978cf8609303d777d621e663a29dfb3e80e95670cf37) |
| 2 | openClaim target 0.70 repay 0.735 expiry 30 min max 10 | success | 139,616 | [0x6b393d56…](https://explorer-test.qday.info/tx/0x6b393d569c3a40b63ee5250718fc5c70117275ea87570d26f0dc3c87ca2f9759) |
| 2 | lender A approve 0.4 | success | 55,580 | [0x584f4e03…](https://explorer-test.qday.info/tx/0x584f4e03d2078da672b3e4e221a84fb03747cfdd877a0f3544d1bc4ff2fb40b0) |
| 2 | lender A contribute 0.4 + ML-DSA terms hash | success | 197,046 | [0x15e923ba…](https://explorer-test.qday.info/tx/0x15e923ba1f5130657962dc1efdbd6b91cadf06bc5a0f7d3e33668a005635d44f) |
| 2 | lender B approve 0.2 | success | 55,580 | [0xec257d1f…](https://explorer-test.qday.info/tx/0xec257d1fdd3ccd575cf39ac678dbe9a6d8371f52461844b3ead333a88dcacbf0) |
| 2 | lender B contribute 0.2 + ML-DSA terms hash | success | 145,746 | [0xde346629…](https://explorer-test.qday.info/tx/0xde3466296b77340b2ac1df2f28abf8510ca124fd73d92d47368ec6482fec56eb) |
| 2 | lender C approve 0.1 | success | 55,580 | [0x69b0c5f0…](https://explorer-test.qday.info/tx/0x69b0c5f0de796db3dd42590c7ea763c336319d68b87282f77c7dbbc943f37f48) |
| 2 | lender C contribute 0.1 + ML-DSA terms hash | success | 191,369 | [0xbb18e374…](https://explorer-test.qday.info/tx/0xbb18e37412828adb80a91df7cc61a54244d93241da9df534d7f12116bb940765) |
| 3 | registerDocument BL4471 with altered vessel (second claim on the same BL) (expected revert: OK) | reverted | 116,613 | [0x5f84da9a…](https://explorer-test.qday.info/tx/0x5f84da9a034a8b2ef8f60a269aab1c48a5db9e2cf87abc8c44360e64e3d9cd38) |
| 3 | openClaim again on the same shipment (expected revert: OK) | reverted | 42,652 | [0x53825cb8…](https://explorer-test.qday.info/tx/0x53825cb80e9baca179320f28aec2383c75ebb043355131a6c2f3bf1861ae64ee) |
| 4 | requestReroute (recovery ML-DSA-65) → payouts frozen | success | 3,852,158 | [0xaa0f9a03…](https://explorer-test.qday.info/tx/0xaa0f9a037ebdef1102ec88bfdaf453e618ba03fa5d9df2184c0dad7ea9ac601b) |
| 4 | approveReroute (independent approver) | success | 30,763 | [0x2502cc64…](https://explorer-test.qday.info/tx/0x2502cc6443710c2c9222d6ffc240578b06beeeaae4e616587e7dfff506e5a6f3) |
| 4 | executeReroute (after 60 s delay) | success | 35,541 | [0xf13f85e3…](https://explorer-test.qday.info/tx/0xf13f85e3fde99ca97f59423a39a5d60f65637b94410fab92527cb35c8c579650) |
| 5 | confirmDelivery (carrier EIP-712) | success | 66,205 | [0x14291665…](https://explorer-test.qday.info/tx/0x14291665233593293cf8b386e0dc5cd0acd5574baff6ab70fbaf647b5476ae02) |
| 6 | settle (importer EIP-3009 auth, relayed) → 5 payouts + BL control | success | 297,466 | [0x4388983b…](https://explorer-test.qday.info/tx/0x4388983bc707a9100eb6dc56f1f2e0bda76eaf4ca3ea693d96e353b03ba36529) |
| 7 | registerDocument BL4472 (0.20, unfinanced) | success | 4,063,073 | [0x2d7b67df…](https://explorer-test.qday.info/tx/0x2d7b67dfde29c6ffc5cd72ae8e170337ac7a7c39609b9ab568d97c3c04b21cac) |
| 7 | deposit 0.20 escrow (importer auth, relayed) | success | 157,193 | [0x68dc0cd1…](https://explorer-test.qday.info/tx/0x68dc0cd1c15de86eac94cb46c452f4b63ed5eff30695ebecd76e2f34c7545718) |
| 7 | refund (verifier ML-DSA-65 failure attestation) | success | 3,877,237 | [0x32a34442…](https://explorer-test.qday.info/tx/0x32a34442f994e7d79508b61d9ad4cde208c84a6ae4368244cf6541e2ebdc55f0) |

Settlement balance deltas (tUSD8, read on-chain before/after step 6): lenderA 0.42 · lenderB 0.21 · lenderC 0.105 · feeReserve 0.01 · exporterNew 0.255 · importer -1. BL controller after settlement: 0x1AD4e5a6831F5729119A50A57846664b39B36Ea4 (importer). **Five payouts match 0.420 / 0.210 / 0.105 / 0.010 / 0.255, the exporter's share to its new wallet.**

Advance to the exporter when the target was met: 0.7 tUSD8. Lender terms: ML-DSA-65 signed, hashes on-chain (docs/evidence/demo-run.json). Veil envelope: docs/evidence/veil-BL4471.json (ciphertextHash 0x1bcb5e3fea51ad135a5422e97eaa1967ac1d5570b81923ce41cc93814ca3678b). Remedi refund to importer: 0.2 tUSD8. Payout after Reroute (before settlement): 0x3c455D2Acdb4DE047137db1cE41D21D00FC00A7a (EXPORTER_NEW ✓).

## v2 — Deployment (2026-12-10, `pnpm deploy:aevum`, start block 5342140)

| Contract | Address | Blockscout |
|---|---|---|
| EthActMLDSA65Adapter | [0xb6c31fb02bb1abacfcfdb502ae14ad1958e8d077](https://explorer-test.qday.info/address/0xb6c31fb02bb1abacfcfdb502ae14ad1958e8d077) | Pass - Verified |
| PaymentIdentity | [0xffd511d78868d7b0b34d06eb7ed511b804dc7abd](https://explorer-test.qday.info/address/0xffd511d78868d7b0b34d06eb7ed511b804dc7abd) | Pass - Verified |
| OnceRegistry | [0x07e0a6a88506b95400bf5e162d3ea5180e8f6e97](https://explorer-test.qday.info/address/0x07e0a6a88506b95400bf5e162d3ea5180e8f6e97) | Pass - Verified |
| OnceFinance | [0xb0907fe0969e2569366d54ef90b547367d39a790](https://explorer-test.qday.info/address/0xb0907fe0969e2569366d54ef90b547367d39a790) | Pass - Verified |
| OnceSettlement | [0xbea30afc4189fd8fb7cef056966ccb09cc571272](https://explorer-test.qday.info/address/0xbea30afc4189fd8fb7cef056966ccb09cc571272) | Pass - Verified |

Deploy txs: create EthActMLDSA65Adapter [0x0eda2410…](https://explorer-test.qday.info/tx/0x0eda24108edc22f090ec6166ac50e0e0f014d6610c3c0e3459d6db0ae0a24ea9) · create PaymentIdentity [0xbeae05f8…](https://explorer-test.qday.info/tx/0xbeae05f8bd14f6ad3e7f59f55bdb87b0d2cdfcb835833fd5c68436fc42f7dd17) · create OnceRegistry [0x01c09ce2…](https://explorer-test.qday.info/tx/0x01c09ce296ce98d6813ee1177edc8581ab7eaf01bfce8fb50465b39f02177b93) · create OnceFinance [0xb937cd56…](https://explorer-test.qday.info/tx/0xb937cd564e29edb37b590c04b5a50f21f05802758059824f7dd2547b7033e5ba) · create OnceSettlement [0xb9ec5593…](https://explorer-test.qday.info/tx/0xb9ec55938c2cb241a062fd12eda91f6421cffca3ce92ce5f0695adb0cb19fe4f) · setModules(address,address) [0xecdfe543…](https://explorer-test.qday.info/tx/0xecdfe543147a1f87a9c955113d52df500d0fd16555a0cfd8de9247f48d728cc4) · addCarrier(bytes32,address,bytes32) [0x22bcbb5b…](https://explorer-test.qday.info/tx/0x22bcbb5b38631c9f15bb005c6b6295da39a853850493da4649610cf33eff9873) · register(bytes32,address,bytes32,address) [0xefd3480f…](https://explorer-test.qday.info/tx/0xefd3480f24a69614f9ba412e7f892da0ebd9976c70752874c3b167f15f052548)

## T8: post-quantum smart account (2026-12-10, `pnpm aa:pq`)

[OncePQAccount 0xf7aC6ded2226cdEB7a15dA2a8208b2b68054198D](https://explorer-test.qday.info/address/0xf7aC6ded2226cdEB7a15dA2a8208b2b68054198D) is an ERC-4337 v0.7 account whose `validateUserOp` accepts only `publicKey ‖ ML-DSA-65(userOpHash)`. It checks the signature on-chain through the v2 adapter against a pinned key hash. No ECDSA key can move its funds.

- deploy [0x2e141a23…](https://explorer-test.qday.info/tx/0x2e141a23466def445b37b10f2ac10cfcd53d4210641d182e2ec3c476bff0c7b1) · EntryPoint deposit 0.03 tQDAY [0x5b6d7bd7…](https://explorer-test.qday.info/tx/0x5b6d7bd7ebe1869af9ebff1d9672b65c90d52c0dd79568fd4f3efe0238a975d7) · fund 0.01 tUSD8 [0xae1fb388…](https://explorer-test.qday.info/tx/0xae1fb388e613b9c7aaeec3f8dbb11f52abb42b4d4820e99dd6ba3009e37406aa)
- `bundler.qday.info`: `eth_estimateUserOperationGas` succeeds (verificationGasLimit 0x4c4b40 = 5,000,000, the bundler's cap). `eth_sendUserOperation` returned `-32603 provider request timeout` on 3 attempts.
- Fallback: the same ML-DSA-signed UserOperation was submitted to `EntryPoint.handleOps` by our EOA. Tx [0x738b3ce7…](https://explorer-test.qday.info/tx/0x738b3ce72aad72738deb55fa8a13deb70480d81e8f3e3de1e0daeb940e3da805): success, 3,908,949 gas, and the account's 0.01 tUSD8 moved to the deployer.

## Proof runs (2026-12-10T17:15:31.498Z, `pnpm proof`): 1 of 5 complete

Each run: fresh shipment 0.05 tUSD8, one claim (0.035, repay 0.03675) funded by 3 lenders, a duplicate openClaim sent as a real transaction (reverted), delivery, settlement relayed by RELAYER for an importer holding **0 tQDAY**. Payouts per run: 0.021 / 0.0105 / 0.00525 / 0.0005 / 0.01275.

| Run | shipmentId | Claim tx | Duplicate claim (reverted) | Settle tx | Block | Payer tQDAY before/after | Result |
|---|---|---|---|---|---|---|---|
| 1 | `0x50fa4fd3…` | [0x8df60217…](https://explorer-test.qday.info/tx/0x8df602172a9208fe06dd85681e72d39d07a1e88d51c685be141ba346cd551e04) | [0x89e32468…](https://explorer-test.qday.info/tx/0x89e324680f84645ca3b6b5e928c8ca141f5c8074e11784f5089a0c196a05cd86) | [0xbe0c512a…](https://explorer-test.qday.info/tx/0xbe0c512a5ccd92525aa2bfc8aa46016afa42c68f544ab0bc32d39f8cfe7c2f30) | 5357995 | 0 / 0 | complete |

## Demo run on v3 (2026-12-10T17:55:44.563Z, `pnpm demo:aevum`, resumed at step 6 after the importer tUSD8 top-up)

Shipment BL4471 `0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b` · Remedi BL4472 `0xd5368931abc2e072edd288106459d6ab0c50eb4ba5acded747d2cc09ae1dc321`

| Step | Action | Status | Gas | Tx |
|---|---|---|---|---|
| 1 | registerDocument BL4471 (ECDSA + ML-DSA-65, Veil ciphertextHash) | success | 4,063,527 | [0x56f79471…](https://explorer-test.qday.info/tx/0x56f79471f029fab72a2ef2ee8bb9d25feebd1b491182613b20471366c28be1d4) |
| 2 | openClaim target 0.70 repay 0.735 expiry 30 min max 10 | success | 139,616 | [0xdd1b5b9a…](https://explorer-test.qday.info/tx/0xdd1b5b9aeb7ec90bc5cad784f74047b2da36b07867e97f97314b286b8f52a603) |
| 2 | lender A approve 0.4 | success | 55,580 | [0xcb2f48c2…](https://explorer-test.qday.info/tx/0xcb2f48c2cface69ff2ff7b19912d6aae1bb2c06ea609cfb73b81344f8273715a) |
| 2 | lender A contribute 0.4 + ML-DSA terms hash | success | 197,058 | [0x491d7aa2…](https://explorer-test.qday.info/tx/0x491d7aa2e0f8cbe1756cc8cba52575ee5997533c36a1c695ec73ea6102407ca0) |
| 2 | lender B approve 0.2 | success | 55,580 | [0x09abacb7…](https://explorer-test.qday.info/tx/0x09abacb7d381fdbfc15d8aa55b2c8481f8f39315cc17eda351d1d565ee20d709) |
| 2 | lender B contribute 0.2 + ML-DSA terms hash | success | 145,746 | [0x18aabb9f…](https://explorer-test.qday.info/tx/0x18aabb9f819271262c60c3edf147dc918d39ab78df8d3c029b61a769e83736d5) |
| 2 | lender C approve 0.1 | success | 55,580 | [0x1bf7a73b…](https://explorer-test.qday.info/tx/0x1bf7a73bba00916722d0143fd5f987cba0b270bd5292e92d1f2b9fc51d7a01c1) |
| 2 | lender C contribute 0.1 + ML-DSA terms hash | success | 191,369 | [0x140d3376…](https://explorer-test.qday.info/tx/0x140d337604b7bf92f32e86ab90f1854284050709b70e0a23473b3d1a56bebfa4) |
| 3 | registerDocument BL4471 with altered vessel (second claim on the same BL) (expected revert: OK) | reverted | 116,457 | [0xd63a3331…](https://explorer-test.qday.info/tx/0xd63a33311c13060271074be9943d87e51cc4f675762e34e11da4fc3d2cedfa18) |
| 3 | openClaim again on the same shipment (expected revert: OK) | reverted | 42,652 | [0x178844a6…](https://explorer-test.qday.info/tx/0x178844a649be26791a8cbc2cf3ab9917df27e8720cb919cc6c975bcafad31daa) |
| 4 | requestReroute (recovery ML-DSA-65) → payouts frozen | success | 3,851,231 | [0xa7f30fc3…](https://explorer-test.qday.info/tx/0xa7f30fc3a77c3a9833fea0300f0e5193196a3b4a4bcbf6c751fd3aa67d5471fd) |
| 4 | approveReroute (independent approver) | success | 30,763 | [0x1f071eea…](https://explorer-test.qday.info/tx/0x1f071eeaff7bd76123f8cf1cb32de85d406fabde00bfe35c47f61316d6494523) |
| 4 | executeReroute (after 60 s delay) | success | 35,541 | [0xa7c187ba…](https://explorer-test.qday.info/tx/0xa7c187ba71f5cd0d968dc29f043253cc39553166c3c6afeaf24d2abaeaa6289b) |
| 5 | confirmDelivery (carrier EIP-712) | success | 66,205 | [0x355b41a4…](https://explorer-test.qday.info/tx/0x355b41a4f4c0220f545fab82219479100c90f47a01c07bff26a597acbccf5e78) |
| 6 | settle (importer EIP-3009 auth, relayed) → 5 payouts + BL control | success | 280,322 | [0x06708e93…](https://explorer-test.qday.info/tx/0x06708e93afdedf01c2fc798f715082620262fa2513d37620f8ad3ad5dab69ffa) |
| 7 | registerDocument BL4472 (0.20, unfinanced) | success | 4,063,258 | [0xa53a7e36…](https://explorer-test.qday.info/tx/0xa53a7e36c001e7abfc5c597619967e144cada379cca40c4f92c5c5f18f34bdad) |
| 7 | deposit 0.20 escrow (importer auth, relayed) | success | 157,225 | [0x5753bc4c…](https://explorer-test.qday.info/tx/0x5753bc4c8e2886b090a0b4097b5cdf6d46fd7cdb137aa8fff4b87c997d0e4b70) |
| 7 | refund (verifier ML-DSA-65 failure attestation) | success | 3,875,963 | [0x1068d022…](https://explorer-test.qday.info/tx/0x1068d022d122c1dbf73c5e866ca886ed7d52031f90588d7a8ba1398d9e4b9e7b) |

Settlement balance deltas (tUSD8, read on-chain before/after step 6): lenderA 0.42 · lenderB 0.21 · lenderC 0.105 · feeReserve 0.01 · exporterNew 0.255 · importer -1. BL controller after settlement: 0x1AD4e5a6831F5729119A50A57846664b39B36Ea4 (importer). **Five payouts match 0.420 / 0.210 / 0.105 / 0.010 / 0.255, the exporter's share to its new wallet.**

Advance to the exporter when the target was met: see step 2 (last contribute tx) tUSD8. Lender terms: ML-DSA-65 signed, hashes on-chain (docs/evidence/demo-run.json). Veil ciphertextHash 0xd539a1420d8dbbc903401bd3e2de223f8fe20635a77a7ecb85698c40ce3829f1 (on-chain). Remedi refund to importer: 0.2 tUSD8. Payout after Reroute (before settlement): 0x3c455D2Acdb4DE047137db1cE41D21D00FC00A7a (EXPORTER_NEW ✓).

## T6.5: time-metered escrow session (2026-12-10T18:05:25.664Z, `pnpm metered:aevum`)

OnceMetered [0x529bf872699f250556b9b3e7bb5f1547dd3fa5c3](https://explorer-test.qday.info/address/0x529bf872699f250556b9b3e7bb5f1547dd3fa5c3) · session `0x002728709b02d205b986204fe565d4ee7b27cb6720b135fd862aee7a9b19e6ee` · 120 s at 0.120000 tUSD8 · payer (importer) holds 0 tQDAY; the relayer opened it.

- open [0x16e97f85…](https://explorer-test.qday.info/tx/0x16e97f85335830953c2623c8b98033b74740601e63c67badcf5ea15ebe8a5348) (success) · stop by the seller's payout after 56 s (block time) [0xed2edfba…](https://explorer-test.qday.info/tx/0xed2edfba2b8f5b7df2db69fb66b4d9d6c79b80dc206576ffd0d97470a3979ca0) (success)
- balance deltas: seller 0.05544 · fee reserve 0.00056 · payer -0.056 (the payer paid 0.056 and got the unused 0.064 back). Expected for 56 s: gross 0.056, fee 0.00056, seller 0.05544: **match**.

## Proof runs (2026-12-10T18:27:54.456Z, `pnpm proof`): 5 of 5 complete

Each run: fresh shipment 0.05 tUSD8, one claim (0.035, repay 0.03675) funded by 3 lenders, a duplicate openClaim sent as a real transaction (reverted), delivery, settlement relayed by RELAYER for an importer holding **0 tQDAY**. Payouts per run: 0.021 / 0.0105 / 0.00525 / 0.0005 / 0.01275.

| Run | shipmentId | Claim tx | Duplicate claim (reverted) | Settle tx | Block | Payer tQDAY before/after | Result |
|---|---|---|---|---|---|---|---|
| 1 | `0x229210f4…` | [0x916f55f5…](https://explorer-test.qday.info/tx/0x916f55f5d1165007d751072f84095279358321ad7b1a7b9a1d4a4ae3544c9234) | [0xaf77bf8d…](https://explorer-test.qday.info/tx/0xaf77bf8dff8f0a3fc9663e3dc843cdeefe763b5969abd576701eab329cde8ce6) | [0x46d18ad8…](https://explorer-test.qday.info/tx/0x46d18ad8250a67193ee10a76760900b6b2ed72ff063f03b7400e2203ee22775b) | 5359207 | 0 / 0 | complete |
| 2 | `0xc3b816c8…` | [0x55a18bac…](https://explorer-test.qday.info/tx/0x55a18bac6e3356a0787141cb503babeed7ae4e34dd1d3da7ff1527dbbf050621) | [0x57ca8744…](https://explorer-test.qday.info/tx/0x57ca874468fbfe4daf62116ec6a6cb42426f2d68a4f04c9851eab32effc5afbe) | [0xb6c1f248…](https://explorer-test.qday.info/tx/0xb6c1f248a013132013622c30179885eabc1da30be4d846aa73a1858f16a0d533) | 5359342 | 0 / 0 | complete |
| 3 | `0xcf31d7c1…` | [0x5bc9e8e0…](https://explorer-test.qday.info/tx/0x5bc9e8e040d803c282ab7f1f912b1fb25e05336223826cf266111ebb5297c49f) | [0x98c18154…](https://explorer-test.qday.info/tx/0x98c18154d54130a110019f836b602f59e4fea33d2138a3e698e8cee42a0178a3) | [0xd74def90…](https://explorer-test.qday.info/tx/0xd74def9023b65d731ded101690e66d814cb62b44f8e4062c5b73709634e61ca0) | 5359440 | 0 / 0 | complete |
| 4 | `0xc84fedaf…` | [0x504cd7b6…](https://explorer-test.qday.info/tx/0x504cd7b6ce14c6436627c27161be981812404b328ddaf12725fd49e3e111f914) | [0x0786700a…](https://explorer-test.qday.info/tx/0x0786700a264f8b0da3bd70000e7a337b44ca3a4dcf6301071c2b21378d14bcb2) | [0x6baee82e…](https://explorer-test.qday.info/tx/0x6baee82e01c1a017a064afe2a937e9c86ee4afd8753b557b92cbb5457a34bdaa) | 5359535 | 0 / 0 | complete |
| 5 | `0x02674a27…` | [0x362ca38b…](https://explorer-test.qday.info/tx/0x362ca38b6e60ec52f8a7d145e2005ed50d122e805cca3b6eae95eb9d3e4b0cdd) | [0xa1865a8b…](https://explorer-test.qday.info/tx/0xa1865a8b3b44dd519cc92c7046d4d35520ec2f545be3ff4f13424f7768869435) | [0x8deb6e65…](https://explorer-test.qday.info/tx/0x8deb6e65dd6d67f6de4798f45df9db8673a40e88e60d3f24207843205b20121f) | 5359653 | 0 / 0 | complete |

## T6.5: time-metered escrow session (2026-12-10T19:18:15.309Z, `pnpm metered:aevum`)

OnceMetered [0x4c704d34857e569e92edfaba9a40e3947f9f9499](https://explorer-test.qday.info/address/0x4c704d34857e569e92edfaba9a40e3947f9f9499) · session `0x865db601bc897c2addd64a0d39988f2f1634652d0aecd066e9253edc1a3c9638` · 120 s at 0.120000 tUSD8 · payer (importer) holds 0 tQDAY; the relayer opened it.

- deploy OnceMetered [0x49364599…](https://explorer-test.qday.info/tx/0x49364599b675a11dab91256329642db40e27cf845f5b9a53c8a0889f29f7135b)
- open [0x39fc1322…](https://explorer-test.qday.info/tx/0x39fc1322bc01f94ee18e79400d85dad69084d436d5d4009568907b82d9e16e2f) (success) · stop by the seller's payout after 55 s (block time) [0x7c413497…](https://explorer-test.qday.info/tx/0x7c413497b506fafaec5c0d269ff8c2800a6921a4ae284bd7ca29dc9bfcb84e78) (success)
- balance deltas: seller 0.05445 · fee reserve 0.00055 · payer -0.055 (the payer paid 0.055 and got the unused 0.065 back). Expected for 55 s: gross 0.055, fee 0.00055, seller 0.05445: **match**.

## T6.5: verified-tick session (2026-12-10T19:19:33.791Z, `tools/metered/ticks.ts`)

OnceMetered [0x4c704d34857e569e92edfaba9a40e3947f9f9499](https://explorer-test.qday.info/address/0x4c704d34857e569e92edfaba9a40e3947f9f9499) · session `0xb6dd712c1a284a301195962e086eed6c7251c22c132904354274972e50ccf06d` · 5 ticks × 0.010000 tUSD8 · payer holds 0 tQDAY; the relayer submitted everything.

- open [0xc6c63b8a…](https://explorer-test.qday.info/tx/0xc6c63b8a81b5ee3c4ae482dfcc2020fa314a87153395ee03cac5a53e77d1f166) · tick 0 released [0x42e4138e…](https://explorer-test.qday.info/tx/0x42e4138e0d53410c826f402547f65a2b0d55dbd300abd785f9a202cd43d6f78f) (ML-DSA checked on-chain, gas 3888319) · tick 1 released [0x0af619fc…](https://explorer-test.qday.info/tx/0x0af619fc660161c5d6d7c4ce18e3ea7f8b75e4a90c29a1030123397659bfee18) · tick 2 failed (halt) [0x86829d8a…](https://explorer-test.qday.info/tx/0x86829d8ab99cbd8fb6933ab0ebe57f2ae6a78291a23e80947931cf5e46b39ced) · refund [0x981ee647…](https://explorer-test.qday.info/tx/0x981ee647f2b55f9ee1dd2ef1fdc641139196ed2c7c778986f6862e09d2ed0985)
- balance deltas: seller 0.0198 · fee reserve 0.0002 · payer -0.02 (paid 0.050000, refunded 0.030000). Expected seller 0.019800, fee 0.000200: **match**.
