# Demo video script (4:00)

Record it at 1080p, screen-capturing the dashboard (`pnpm web:dev`) and the Aevum explorer. **Bold** lines are on-screen captions.

| Time | Screen | Voice-over | Caption |
|---|---|---|---|
| 0:00–0:20 | Title card | "Trade finance still runs on paper. One shipment can be financed twice, and one spoofed email can redirect the payment. ONCE fixes three things." | **ONCE — one claim, the right recipient, one settlement** |
| 0:20–0:45 | Carrier panel: sign BL4471 | "The carrier signs the bill of lading with ECDSA and with ML-DSA-65, a post-quantum signature that Aevum checks on-chain." | **BL signed: ECDSA + ML-DSA-65, verified on-chain** |
| 0:45–1:10 | Exporter opens a claim, then tries a second | "The exporter asks for 0.70 of financing. A second claim on the same bill reverts. You can see the reverted transaction on the explorer." | **Second claim: reverted** |
| 1:10–1:35 | Three lenders contribute | "Three lenders fund 0.4, 0.2 and 0.1. Their repayment terms are fixed in the claim." | **Funded 0.70 / 0.70 by 3 lenders** |
| 1:35–2:05 | Importer goes offline, signs, shows the QR | "At delivery, the importer is offline. They sign a payment authorization on their device and show it as a QR code. The status reads 'Signed — awaiting settlement'." | **Offline: Signed — awaiting settlement** |
| 2:05–2:40 | Relayer settles; explorer shows 5 transfers | "The relayer submits it. One transaction pays all five parties: 0.42, 0.21 and 0.105 to the lenders, 0.01 in fees, and 0.255 to the exporter." | **One tx, five payouts — Payment confirmed** |
| 2:40–3:00 | Receipt page with ML-DSA signature, network off | "The receipt is signed with ML-DSA-65 and verifies with the network cut. It becomes PQ-final only once Aevum's ZK proof covers its batch." | **Receipt verified offline · PQ-final at ZK-verified** |
| 3:00–3:25 | Reroute: request, frozen, execute | "Changing where the exporter is paid takes their post-quantum recovery key, an approval and a delay. Payouts are frozen until then." | **Payee change: ML-DSA key + approval + delay** |
| 3:25–3:40 | Remedi BL4472 refund | "If an unfinanced shipment fails, the verifier's signed attestation refunds the importer's escrow." | **Failure attestation → refund** |
| 3:40–3:55 | MCP demo terminal | "AI agents can use ONCE over MCP, but only within a signed mandate. Over the limit, expired or out of scope is refused." | **Agents act only under signed mandates** |
| 3:55–4:00 | README | "Post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2. Testnet only." | **github: ONCE · Aevum testnet 44005** |

Tx hashes to show are in [EVIDENCE.md](EVIDENCE.md).
