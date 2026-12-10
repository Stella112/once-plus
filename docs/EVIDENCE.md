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
