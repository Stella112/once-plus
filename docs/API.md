# ONCE REST API — `/api/v1`

Next.js route handlers in `apps/web/app/api/v1`, a thin layer over `@once/sdk`. Every input is validated with zod (400 with `issues` on failure). Amounts are decimal strings of tUSD8 base units (6 decimals). bigint values are returned as strings.

**Custody model.** The server holds only `RELAYER_PK`, which pays gas. Write endpoints return **unsigned** transactions (`/prepare/*`), and the caller signs with its own wallet. The one relayed write, `POST /obligations/settle`, carries the importer's own EIP-3009 signature. The contract re-derives the nonce from the obligation (chain, settlement, shipment, version, payer, amount, attempt), so a relayer cannot redirect or alter the payment. It can only pay the gas.

| Method | Path | What |
|---|---|---|
| GET | `/health` | network, block, contract addresses, relayer address |
| GET | `/obligations/:shipmentId` | shipment + claim + contributions + escrow + BL controller + waterfall preview |
| GET | `/identities/:identityId` | payout, approver, frozen flag, pending Reroute |
| GET | `/receipts/:shipmentId` | settlement receipt (log scan in ≤1,000-block windows), re-verified on-chain, plus its digest |
| GET | `/finality/:txHash` | `Pending` / `Sequenced` / `Virtual` / `ZkVerified` from zkEVM batch RPCs |
| POST | `/prepare/:action` | unsigned tx for `register-document`, `open-claim`, `approve`, `contribute`, `confirm-delivery`, `settle`, `deposit`, `release`, `open-dispute`, `withdraw-expired` (60/min/IP) |
| POST | `/obligations/settle` | relay a `SignedAuthorization` (from `once.offline.sign` / QR frames); 6/min/IP |

Errors from the chain come back as `422 {error, code}` with a plain-language message (`once.explainError`).

Run the server: `cd apps/web && ONCE_NETWORK=aevum npx next start` (read-only without `RELAYER_PK`), or `ONCE_NETWORK=local ONCE_LOCAL_RPC_URL=… RELAYER_PK=…` against the anvil fork.

## Real output (captured 2026-12-10)

Ports: `:3001` = server on **live Aevum testnet** (demo shipment BL4471 from docs/EVIDENCE.md; reads only). `:3002` = server on an **anvil fork of Aevum** staged by `E2E_STAGE=<dir> pnpm sdk:e2e`: a fresh deployment with anvil dev keys, shipment delivered, and the importer's authorization signed off-line and decoded from QR frames. The relayed settle runs there, so no real tUSD8 is spent. Long hex values in responses are shown unabridged.

### Live Aevum (read)
```console
$ curl -s http://localhost:3001/api/v1/obligations/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b
{
  "shipmentId": "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b",
  "exists": true,
  "shipment": {
    "state": 5,
    "version": 1,
    "verifyDeadline": "1797478060",
    "importer": "0x1AD4e5a6831F5729119A50A57846664b39B36Ea4",
    "carrierId": "0xfe1cdf99c9b8f742eba45aa2dd1458a5d630c9f5ec53fdd10cf4610dfd8958be",
    "exporterIdentity": "0xe24719245c088943568b7e6716f16c4b57d3a3ffb3cd7d663ff45b5e406b5da5",
    "documentHash": "0xf104948cee5f46bae17396034f11c29a3ce014e5a2cfded5658df4abbb541bb4",
    "ciphertextHash": "0x43a672f93a093b0b23b342b9940cfb22e97535f2d132ec511e0a9cc55b5a602e",
    "amount": "1000000",
    "stateName": "Settled"
  },
  "claim": {
    "target": "700000",
    "repayment": "735000",
    "raised": "700000",
    "expiry": "1796875066",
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

```console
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

```console
$ curl -s http://localhost:3001/api/v1/receipts/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b
{
  "receipt": {
    "shipmentId": "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b",
    "txHash": "0x2ac0513ecef368dcf9ad2a95bbf7f40072ae2a5961ee88edf752c8f2fd3e08f1",
    "blockNumber": "5332984",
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
        "recipient": "0x55bb56c396e4028e0c69a96e73aedf8f85772c73",
        "amount": "255000",
        "kind": "Exporter"
      }
    ],
    "controlTo": "0x1ad4e5a6831f5729119a50a57846664b39b36ea4"
  },
  "digest": "0x67c4785e3122495ad9715794dbc5760864edbee779e6cebad94abbab207a5b25",
  "verified": true
}
```

```console
$ curl -s http://localhost:3001/api/v1/finality/0x2ac0513ecef368dcf9ad2a95bbf7f40072ae2a5961ee88edf752c8f2fd3e08f1
{
  "status": "Sequenced",
  "blockNumber": "5332984",
  "batch": "718309",
  "virtualBatch": "717751",
  "verifiedBatch": "717581"
}
```

```console
$ curl -s http://localhost:3001/api/v1/obligations/0x1234
{
  "error": "invalid path parameter",
  "issues": [
    "expected 0x + 64 hex chars"
  ]
}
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
