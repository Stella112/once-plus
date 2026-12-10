# ONCE REST API — `/api/v1`

Next.js route handlers in `apps/web/app/api/v1`, a thin layer over `@once/sdk`. Every input is validated with zod (400 with `issues` on failure). Amounts are tUSD8 base units (6 decimals) as decimal strings; prepare endpoints also accept decimal tUSD8 such as `"0.70"`. bigint values are returned as strings.

**Custody model.** The server holds only `RELAYER_PK`, which pays gas. Write endpoints return **unsigned** transactions (`/prepare/*`), and the caller signs with its own wallet. The one relayed write, `POST /obligations/settle`, carries the importer's own EIP-3009 signature. The contract re-derives the nonce from the obligation (chain, settlement, shipment, version, payer, amount, attempt), so a relayer cannot redirect or alter the payment. It can only pay the gas.

| Method | Path | What |
|---|---|---|
| GET | `/verify/:id` | **public, no auth, CORS open**: `id, recipe, state, carrierId, version, documentHash, claimExists, raised, target, expiry, exporterIdentityFrozen, controller, lastVerifiedBlock, lastVerifiedAt`, plus `attestorSignature` (ML-DSA-65 over the canonical JSON). Fresh chain reads, cached ≤15 s. Page: `/verify/:id` |
| GET | `/verify?carrier=<id>&bl=<number>` | same, by carrier and BL number (normalized, shipmentId computed) |
| GET | `/metered/:id` | `{id, state, startTime, duration, amount, elapsed, sellerIdentity}` (recipe 3) |
| POST | `/metered/open` | **relay** `{id, sellerIdentity, duration, amount, authorization}` → `{txHash, status}` (6/min/IP) |
| POST | `/purchases` | **prepare**: open a shared purchase `{target, expiry, seller}` (recipe 4; optional `deliverBy`, `maxFunders` ≤ 10) |
| POST | `/milestones` | **prepare**: open a milestone obligation `{amount, milestones:[{amount, verifier}], id, payer, payeeIdentity, finalDeadline, authorization}` (recipe 5) |
| POST | `/sms/inbound` | SMS relay: Twilio webhook (form-encoded, signature-checked, TwiML reply) when `TWILIO_AUTH_TOKEN` is set; otherwise the labelled **mock gateway** `{from, body}` → `{gateway: "mock", reply}`. One QR frame per SMS; relays when complete |
| POST | `/metered/stop` | **prepare**: stop a session (payer or the seller's payout signs) |
| GET | `/health` | network, block, contract addresses, relayer address |
| GET | `/obligations/:shipmentId` | `{shipmentId, recipe, state, version, documentHash, amount, importer, exporterIdentity, controller, lastVerifiedBlock}`; other recipes return their own fields with `recipe` |
| GET | `/claims/:shipmentId` | `{target, repayment, raised, expiry, contributors:[{lender, amount}]}` |
| GET | `/identities/:identityId` | `{payout, frozen, pendingReroute?:{newPayout, readyAt, approved}}` |
| GET | `/receipts/:shipmentId` | `once.receipt.v1` settlement receipt, re-verified on-chain |
| GET | `/receipts/:shipmentId/attestation` | `{receipt, attestorPublicKey, finality, pqFinal}`; the receipt carries the attestor's base64 ML-DSA-65 signature |
| GET | `/finality/:txHash` | `Pending` / `Sequenced` / `Virtual` / `ZkVerified` (shown as "Abelian ZK-verified") |
| POST | `/identities` | **prepare**: register a payment identity (payout, recovery ML-DSA key hash, approver) |
| POST | `/obligations` | **prepare**: create an obligation (register the carrier-signed BL, ECDSA + ML-DSA-65) |
| POST | `/documents/verify` | `{document, ecdsaSig, mldsaPk, mldsaSig}` → `{ecdsaValid, mldsaValid, carrierRegistered, shipmentId}` |
| POST | `/obligations/finance` | **prepare**: open the one financing claim (amounts `"0.70"` or base units) |
| POST | `/obligations/contribute` | **prepare**: contribute, with the lender's ML-DSA terms hash; also returns the `approve` tx |
| POST | `/identities/reroute` | **prepare**: a Reroute step, `{step: "request" \| "approve" \| "execute" \| "cancel", …}` |
| POST | `/obligations/refund` | **prepare**: Remedi refund (verifier ML-DSA failure attestation, or none after the verify deadline) |
| POST | `/obligations/cancel` | **prepare**: cancel an obligation that never had a claim (exporter only) |
| POST | `/prepare/:action` | generic form of every prepare call (`register-document`, `register-identity`, `open-claim`, `approve`, `contribute`, `confirm-delivery`, `settle`, `deposit`, `release`, `open-dispute`, `withdraw-expired`, `request-reroute`, `approve-reroute`, `execute-reroute`, `cancel-reroute`, `refund`, `cancel`); 60/min/IP |
| POST | `/obligations/settle` | **relay** `{shipmentId, attemptId, validAfter, validBefore, v, r, s}` (or a full `SignedAuthorization` from QR / file) → `{txHash, status}`; 6/min/IP |
| POST | `/documents/extract` | advisory AI reading of an uploaded BL (only with `LLM_API_KEY`; 501 otherwise) |

The `recipe` field is `metered`, `shared-purchasing` or `milestones` for those contracts' ids, `refunds` if a trade obligation's state is `Refunded`, else `trade-finance`.

Errors are `{error: code, message}`: `400 invalid_input`, `404 not_found`, `409 state_conflict` (a contract revert, with `contractError`), `422 signature_invalid`, `429 rate_limited`, `502 chain_unavailable`.

Run the server: `cd apps/web && ONCE_NETWORK=aevum npx next start` (read-only without `RELAYER_PK`), or `ONCE_NETWORK=local ONCE_LOCAL_RPC_URL=… RELAYER_PK=…` against the anvil fork.

## Real output (captured 2026-12-10)

Ports: `:3001` = server on **live Aevum testnet** (demo shipment BL4471 from docs/EVIDENCE.md; reads only). `:3002` = server on an **anvil fork of Aevum** staged by `E2E_STAGE=<dir> pnpm sdk:e2e`: a fresh deployment with anvil dev keys, shipment delivered, and the importer's authorization signed off-line and decoded from QR frames. The relayed settle runs there, so no real tUSD8 is spent. Long hex values in responses are shown unabridged.

### Live Aevum (read, current deployment; demo shipment BL-4471 run in the product description's order)

```
$ curl -s http://localhost:3001/api/v1/health
{
  "ok": true,
  "network": "aevum",
  "chainId": 44005,
  "block": "5342586",
  "contracts": {
    "registry": "0x56df03925e960df364c627922cd2d8360302a067",
    "identity": "0xa1847245b4dbbd3c7c7798d70ae52c06ff149263",
    "finance": "0xa732e82a7692162ae7fa47e7c89d73da66feda18",
    "settlement": "0x52ba73773185ee808a5d2a33d5861022bee7e826",
    "tUSD8": "0x456569838f1d43009A91ebA4263147Afd7233483"
  },
  "relayer": "0xA487d615505be571A3d4c6BD0C31358c91559326"
}
```

```
$ curl -s http://localhost:3001/api/v1/obligations/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b
{
  "shipmentId": "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b",
  "exists": true,
  "shipment": {
    "state": 5,
    "version": 1,
    "verifyDeadline": "1797497163",
    "importer": "0x1AD4e5a6831F5729119A50A57846664b39B36Ea4",
    "carrierId": "0xfe1cdf99c9b8f742eba45aa2dd1458a5d630c9f5ec53fdd10cf4610dfd8958be",
    "exporterIdentity": "0xe24719245c088943568b7e6716f16c4b57d3a3ffb3cd7d663ff45b5e406b5da5",
    "documentHash": "0x58293a2d7dfc6fb8cfeb279dd0b6b531921d97bc9137b160383ed806e52cc787",
    "ciphertextHash": "0x1bcb5e3fea51ad135a5422e97eaa1967ac1d5570b81923ce41cc93814ca3678b",
    "amount": "1000000",
    "stateName": "Settled"
  },
  "claim": {
    "target": "700000",
    "repayment": "735000",
    "raised": "700000",
    "expiry": "1796894184",
    "maxContributors": 10,
    "exists": true,
    "funded": true
  },
  "contributions": [
    {
      "lender": "0x3fA6A52Ebe94420Ac259FeEb74eb812aA8E321a4",
      "amount": "400000"
    },
    {
      "lender": "0xC24a758432828BE78637CDa8bA36e8B4379541Ad",
      "amount": "200000"
    },
    {
      "lender": "0xD0a8dd7176f8A7e109b91dc9B5908AE3BF90e6BF",
      "amount": "100000"
    }
  ],
  "escrow": "0",
  "controller": "0x1AD4e5a6831F5729119A50A57846664b39B36Ea4",
  "waterfall": {
    "lenders": [
      {
        "lender": "0x3fA6A52Ebe94420Ac259FeEb74eb812aA8E321a4",
        "amount": "420000"
      },
      {
        "lender": "0xC24a758432828BE78637CDa8bA36e8B4379541Ad",
        "amount": "210000"
      },
      {
        "lender": "0xD0a8dd7176f8A7e109b91dc9B5908AE3BF90e6BF",
        "amount": "105000"
      }
    ],
    "fee": "10000",
    "exporter": "255000"
  }
}
```

```
$ curl -s http://localhost:3001/api/v1/claims/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b
{
  "shipmentId": "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b",
  "claim": {
    "target": "700000",
    "repayment": "735000",
    "raised": "700000",
    "expiry": "1796894184",
    "maxContributors": 10,
    "exists": true,
    "funded": true
  },
  "contributions": [
    {
      "lender": "0x3fA6A52Ebe94420Ac259FeEb74eb812aA8E321a4",
      "amount": "400000",
      "termsHash": "0x4ad2a86f4eba265d006e43fd3d3e33430e15e7d0916d3097f559d5dc54457f28"
    },
    {
      "lender": "0xC24a758432828BE78637CDa8bA36e8B4379541Ad",
      "amount": "200000",
      "termsHash": "0x18f43a50e81885646bd140f746d68d17f216a1b273012fc1a13aed03006c1dda"
    },
    {
      "lender": "0xD0a8dd7176f8A7e109b91dc9B5908AE3BF90e6BF",
      "amount": "100000",
      "termsHash": "0x167ec68da8f1d6d7e79e5bdd9f3cacbde22791ed1901a2a12604e04ab2379f08"
    }
  ]
}
```

```
$ curl -s http://localhost:3001/api/v1/identities/0xe24719245c088943568b7e6716f16c4b57d3a3ffb3cd7d663ff45b5e406b5da5
{
  "id": "0xe24719245c088943568b7e6716f16c4b57d3a3ffb3cd7d663ff45b5e406b5da5",
  "operator": "0x55bB56C396E4028E0c69A96e73AeDF8f85772c73",
  "payout": "0x3c455D2Acdb4DE047137db1cE41D21D00FC00A7a",
  "approver": "0xA72fF1752f316DB8141d79edfAAa02F5Cd4B3267",
  "nonce": "1",
  "exists": true,
  "recoveryPkHash": "0x6dd74fe5e75f02561d60f1f58fd45c43051c7ae27294cdcc2489556ab49fe40c",
  "frozen": false,
  "pendingReroute": null
}
```

```
$ curl -s http://localhost:3001/api/v1/receipts/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b
{
  "receipt": {
    "shipmentId": "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b",
    "txHash": "0x4388983bc707a9100eb6dc56f1f2e0bda76eaf4ca3ea693d96e353b03ba36529",
    "blockNumber": "5342401",
    "amountIn": "1000000",
    "distributions": [
      {
        "index": "0",
        "recipient": "0x3fa6a52ebe94420ac259feeb74eb812aa8e321a4",
        "amount": "420000",
        "kind": "Lender"
      },
      {
        "index": "1",
        "recipient": "0xc24a758432828be78637cda8ba36e8b4379541ad",
        "amount": "210000",
        "kind": "Lender"
      },
      {
        "index": "2",
        "recipient": "0xd0a8dd7176f8a7e109b91dc9b5908ae3bf90e6bf",
        "amount": "105000",
        "kind": "Lender"
      },
      {
        "index": "3",
        "recipient": "0x98bfef1197609986f565bec63c649017826812ad",
        "amount": "10000",
        "kind": "FeeReserve"
      },
      {
        "index": "4",
        "recipient": "0x3c455d2acdb4de047137db1ce41d21d00fc00a7a",
        "amount": "255000",
        "kind": "Exporter"
      }
    ],
    "controlTo": "0x1ad4e5a6831f5729119a50a57846664b39b36ea4"
  },
  "digest": "0x9aabbfa68b48f1031140208a308b3f67b07127aaed03aae16a1dbee7f83ae06a",
  "verified": true
}
```

```
$ curl -s http://localhost:3001/api/v1/finality/0x4388983bc707a9100eb6dc56f1f2e0bda76eaf4ca3ea693d96e353b03ba36529
{
  "status": "Sequenced",
  "label": "Sequenced",
  "blockNumber": "5342401",
  "batch": "719707",
  "virtualBatch": "718344",
  "verifiedBatch": "717690"
}
```

```
$ curl -s -X POST http://localhost:3001/api/v1/obligations/finance -d '{"shipmentId":"0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b","target":"0.70","repayment":"0.735","expiry":1900000000,"maxContributors":10}'
{"action":"open-claim","tx":{"chainId":44005,"to":"0xa732e82a7692162ae7fa47e7c89d73da66feda18","data":"0x9669e6db311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b00000000000000000000000000000000000000000000000000000000000aae6000000000000000000000000000000000000000000000000000000000000b371800000000000000000000000000000000000000000000000000000000713fb300000000000000000000000000000000000000000000000000000000000000000a","value":"0"}}
```

### Prepare (unsigned tx)
```console
$ curl -s -X POST http://localhost:3001/api/v1/prepare/contribute -H 'content-type: application/json' -d '{"shipmentId":"0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b","amount":"100000"}'
{
  "action": "contribute",
  "tx": {
    "chainId": 44005,
    "to": "0xc537c35cddc294de39bc3b6b6735ce3fe9283caf",
    "data": "0xb9539642311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b00000000000000000000000000000000000000000000000000000000000186a0",
    "value": "0"
  }
}
```

```console
$ curl -s -X POST http://localhost:3001/api/v1/prepare/open-claim -H 'content-type: application/json' -d '{"shipmentId":"0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b","target":"-5"}'
{
  "error": "invalid request",
  "issues": [
    {
      "path": "target",
      "message": "Invalid string: must match pattern /^\\d+$/"
    },
    {
      "path": "repayment",
      "message": "Invalid input"
    },
    {
      "path": "expiry",
      "message": "Invalid input"
    },
    {
      "path": "maxContributors",
      "message": "Invalid input: expected number, received undefined"
    }
  ]
}
```

### Relayed settle (local fork)
```console
$ curl -s -X POST http://localhost:3002/api/v1/obligations/settle -H 'content-type: application/json' --data @auth.json.tmp
{
  "status": "Payment confirmed",
  "hash": "0x82ecfc2245648b4ea6a3d09086db898a8f990e6f0cf09c9708a3f250bf7d0b79",
  "blockNumber": "5333935",
  "receipt": {
    "shipmentId": "0xa5e9701978159a3f0f49f03b80de530740db5ac49a371040860f01f3a9f420de",
    "txHash": "0x82ecfc2245648b4ea6a3d09086db898a8f990e6f0cf09c9708a3f250bf7d0b79",
    "blockNumber": "5333935",
    "amountIn": "1000000",
    "distributions": [
      {
        "index": "0",
        "recipient": "0x15d34aaf54267db7d7c367839aaf71a00a2c6a65",
        "amount": "420000",
        "kind": "Lender"
      },
      {
        "index": "1",
        "recipient": "0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc",
        "amount": "210000",
        "kind": "Lender"
      },
      {
        "index": "2",
        "recipient": "0x976ea74026e726554db657fa54763abd0c3a0aa9",
        "amount": "105000",
        "kind": "Lender"
      },
      {
        "index": "3",
        "recipient": "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
        "amount": "10000",
        "kind": "FeeReserve"
      },
      {
        "index": "4",
        "recipient": "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc",
        "amount": "255000",
        "kind": "Exporter"
      }
    ],
    "controlTo": "0x14dc79964da2c08b23698b3d3cc7ca32193d9955"
  }
}
```

```console
$ curl -s -X POST http://localhost:3002/api/v1/obligations/settle -H 'content-type: application/json' --data @auth.json.tmp
{
  "error": "This action is not allowed in the shipment's current state.",
  "code": "BadState"
}
```

```console
$ curl -s http://localhost:3002/api/v1/receipts/0xa5e9701978159a3f0f49f03b80de530740db5ac49a371040860f01f3a9f420de
{
  "receipt": {
    "shipmentId": "0xa5e9701978159a3f0f49f03b80de530740db5ac49a371040860f01f3a9f420de",
    "txHash": "0x82ecfc2245648b4ea6a3d09086db898a8f990e6f0cf09c9708a3f250bf7d0b79",
    "blockNumber": "5333935",
    "amountIn": "1000000",
    "distributions": [
      {
        "index": "0",
        "recipient": "0x15d34aaf54267db7d7c367839aaf71a00a2c6a65",
        "amount": "420000",
        "kind": "Lender"
      },
      {
        "index": "1",
        "recipient": "0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc",
        "amount": "210000",
        "kind": "Lender"
      },
      {
        "index": "2",
        "recipient": "0x976ea74026e726554db657fa54763abd0c3a0aa9",
        "amount": "105000",
        "kind": "Lender"
      },
      {
        "index": "3",
        "recipient": "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
        "amount": "10000",
        "kind": "FeeReserve"
      },
      {
        "index": "4",
        "recipient": "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc",
        "amount": "255000",
        "kind": "Exporter"
      }
    ],
    "controlTo": "0x14dc79964da2c08b23698b3d3cc7ca32193d9955"
  },
  "digest": "0xc660d0852904543d1ad5747c28a06e0e6ad34beaa80ab706e4aa42e3d71fb96a",
  "verified": true
}
```

```console
$ for i in $(seq 1 6); do curl -s -o /dev/null -w '%{http_code} ' -X POST http://localhost:3002/api/v1/obligations/settle -d '{}'; done
400 400 400 400 400 429 
```
