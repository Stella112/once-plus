# Recipes

ONCE is one engine: obligations, payment identities, a one-claim financing pool, nonce-bound EIP-3009 authorizations, a payout waterfall, ML-DSA-65 attestations and public verification. A recipe is a way of combining these.

| Recipe | Status | What it does |
|---|---|---|
| Trade finance | **Built** (live on Aevum) | A carrier-signed BL becomes an obligation. One financing claim is funded by up to 10 lenders, and one settlement repays the lenders, pays the fee and pays the exporter, then moves BL control to the importer. |
| Refunds (Remedi) | **Built** (live on Aevum) | An escrowed, unfinanced obligation that fails verification (verifier ML-DSA-65 attestation, or the verify deadline passing) refunds the payer automatically. |
| Metered payments | **Built** (live on Aevum v3: [open](https://explorer-test.qday.info/tx/0x16e97f85335830953c2623c8b98033b74740601e63c67badcf5ea15ebe8a5348), [stop](https://explorer-test.qday.info/tx/0xed2edfba2b8f5b7df2db69fb66b4d9d6c79b80dc206576ffd0d97470a3979ca0)) | Time-metered escrow: pay for the time used, and the unused part is refunded. |
| Shared purchasing | **Built** (OncePurchases, live on Aevum v3: 3 funders → [confirm](https://explorer-test.qday.info/tx/0x0f34e79319384af6b068fa20d761010da8906148ae82c8e618396cb44211f4b4); missed target → [refund](https://explorer-test.qday.info/tx/0xe891dcea2557a2353f3fc35cd1a20e3a4dacd635cdb5d3189ced8e4d41afea53)) | Several agents or businesses fund one purchase. |
| Milestone payments | **Built** (OnceMilestones, live on Aevum v3: [release 0](https://explorer-test.qday.info/tx/0x10ef8e97ac11dacd2704cb41c8bc0f366f3a2183f5c23465de4d8afd05ef7aeb), [release 1](https://explorer-test.qday.info/tx/0xf3543f69aaa0a320a6d8cd9b985256f9468f8ecb50317f9a28acc93943488ee4), [refundRemaining](https://explorer-test.qday.info/tx/0xf56b486dbcd80542b2af35d08b66c7fe17461327ac5ae77c8bf834956d947c3d)) | Funds released against verified progress. |

## Primitives matrix

| Primitive | Trade finance | Refunds | Metered | Shared purchasing | Milestones |
|---|---|---|---|---|---|
| Obligation registry (one id, one claim) | ✓ | ✓ | own contract, same id scheme | ✓ | ✓ |
| PaymentIdentity (reroute with ML-DSA, approval, delay) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Pooled claim (≤10 contributors) | ✓ | — | — | ✓ | — |
| Nonce-bound EIP-3009 authorization (relayed, payer holds no gas) | ✓ | ✓ (deposit) | ✓ | ✓ | ✓ |
| Waterfall (Σ out = in, one tx) | ✓ | — | ✓ | ✓ | ✓ |
| ML-DSA-65 attestation (verifier / attestor) | ✓ | ✓ | ✓ | — | ✓ |
| Public verify endpoint | ✓ | ✓ | ✓ | ✓ | ✓ |
