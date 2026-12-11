# ONCE — Pay right. Pay once.

**A shipment shouldn't be financeable twice, and a payment shouldn't go to the wrong account.**

ONCE is agent-ready programmable stablecoin payment infrastructure built on QDay Aevum. It turns financial obligations into verifiable, fundable, protected and automatically settled on-chain agreements.

One engine. Five payment recipes, all live on Aevum testnet. One developer integration.

**Try it:**
- Live app: https://once-plus.vercel.app
- Public verify (no wallet, no login): https://once-plus.vercel.app/verify/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b
- Attack lab: https://once-plus.vercel.app/attacks
- Proof table: https://once-plus.vercel.app/proof
- Code: https://github.com/Stella112/once-plus

## The Problem

Moving money is easy. Knowing whether it should move, who should receive it, and whether an obligation has already been financed or paid is much harder.

Businesses and financial institutions face several challenges:

- Duplicate financing of invoices and trade documents.
- Fraudulent changes to supplier payment instructions.
- Lost or compromised payment wallets.
- Refunds that conflict with outstanding lender claims.
- Fragmented payments involving multiple beneficiaries.
- Fake payment receipts and screenshots.
- Poor internet connectivity in underserved regions.
- Exposure of sensitive commercial documents.

These problems matter most in international trade, where the global trade finance gap stands at about $2.5 trillion.

## The Solution

ONCE introduces three fundamental guarantees:

- **One claim:** a registered trade document can carry only one financing claim within ONCE.
- **Right recipient:** payments resolve to protected, recoverable payment identities instead of permanently fixed wallet addresses.
- **One settlement:** multiple financial entitlements are resolved atomically in a single transaction.

Trade finance is ONCE's flagship recipe. Its underlying financial primitives also power refunds, metered payments, shared purchasing and milestone payments.

## Core Financial Primitives

**Once Core: Exclusive Financing.** Registers carrier-signed trade documents using permanent canonical identities and cryptographic commitments. Attempts to create additional financing claims against the same registered document are rejected by the smart contract.

**Poolr: Collaborative Funding.** Allows multiple lenders to collectively finance one obligation under a single exclusive claim. Each contributor receives a proportional repayment entitlement, and contributions are refundable if the funding target expires.

**Reroute: Payment Identity Recovery.** Separates payment identities from wallet addresses. Businesses can replace compromised wallets through an ML-DSA recovery key, independent approval and a mandatory delay, without disrupting existing financial obligations. Payouts are frozen while a change is pending.

**Waterfall: Atomic Settlement.** Distributes a single incoming payment across multiple beneficiaries according to predefined priorities. Lenders, protocol fees and business payouts are resolved atomically, with verifiable receipts for each distribution.

**Remedi: Protected Refunds.** Introduces conditional refunds and cancellations while preserving existing lender rights. Financed obligations cannot be improperly cancelled to bypass outstanding claims.

**Veil: Confidential Documents.** Protects sensitive commercial documents through client-side hybrid encryption (X25519 + ML-KEM-768) and on-chain cryptographic commitments, so authorized parties can verify and access records without publicly exposing their contents.

## Post-Quantum Security

ONCE uses ML-DSA-65 alongside conventional ECDSA signatures on the decisions that matter: carrier document registration, lender terms, wallet recovery, refund attestations, verified metering ticks and settlement receipts. These ML-DSA signatures are verified on-chain on Aevum.

Its hybrid document confidentiality design combines X25519 and ML-KEM-768.

Post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2.

## One Signature. No Gas Token. No ONCE Account.

Using tUSD8's EIP-3009 authorization mechanism, a payer can authorize settlement with a single signature.

A relayer submits the authorized transaction and covers network gas fees. The payer does not need to hold tQDAY or register an ONCE account. In every proof run, the payer held 0 tQDAY before and after settlement.

The settlement contract enforces the correct obligation, authorized amount, recipient and financial entitlements.

## Offline Payment Authorization

ONCE is designed for businesses operating in environments with unreliable internet connectivity.

Users can verify signed documents locally, inspect previously synchronized financial records and sign payment authorizations offline for later relay.

Offline authorizations remain pending until confirmed on Aevum. Financing and final settlement require blockchain connectivity.

## Developer Infrastructure

ONCE is infrastructure rather than another standalone payment application.

Its developer layer consists of:

- **TypeScript SDK:** reusable financial primitives for application developers. Checking an obligation takes about a dozen lines.
- **REST API:** financial obligation management, transaction preparation and settlement relay.
- **Public verification API:** lets people and AI agents check registered obligations without creating an account.
- **MCP integration:** AI agents interact with financial obligations only under ML-DSA-signed mandates (scope, maximum amount, expiry).
- **Signed webhooks:** financial notifications signed with ML-DSA-65 for automated business workflows.
- **ERC-8004 agent identity:** registered on Aevum (agentId 1871).

Developers can integrate ONCE into existing applications without rebuilding financing, payment recovery and settlement infrastructure.

## Flagship Recipe: Trade Finance

Consider a Nigerian cocoa exporter selling a shipment worth $10,000 to an international buyer.

1. An authorized carrier signs and registers the bill of lading.
2. Three lenders collectively provide a $7,000 financing advance through Poolr.
3. An attempt to obtain another financing claim against the same registered shipment is rejected.
4. The exporter's compromised wallet is replaced through Reroute.
5. The carrier confirms delivery.
6. The importer authorizes settlement with one signature.
7. Waterfall distributes the $10,000 payment:

| Recipient | Amount |
|---|---|
| Lender A | $4,200 |
| Lender B | $2,100 |
| Lender C | $1,050 |
| Protocol fee | $100 |
| Exporter | $2,550 |
| **Total** | **$10,000** |

Every payout has verifiable transaction evidence, and protocol-level control of the bill of lading transfers to the importer.

The Aevum testnet demonstration uses proportionally scaled tUSD8 amounts (1.000 tUSD8 settled in one transaction).

## One Engine, Five Recipes (all live on Aevum testnet)

- **Trade Finance:** exclusive financing and atomic repayment.
- **Protected Refunds:** conditional refunds that preserve financial rights.
- **Metered Payments:** pay for actual usage and recover unused funds. In verified-tick mode, each tick pays only when a verifier signs it with ML-DSA; when a delivery fails, payment stops and the rest is refunded.
- **Shared Purchasing:** multiple businesses or agents funding one purchase, with refunds if the target is missed.
- **Milestone Payments:** conditional release of funds against verified progress.

Further recipes are extensions of the shared infrastructure and form part of ONCE's roadmap.

## Why QDay Aevum?

ONCE brings together programmable stablecoin payments, financial security and post-quantum authentication.

Aevum provides the execution environment for exclusive financing claims, protected payment identities, tUSD8 settlements and verifiable financial records.

Post-quantum authentication is particularly valuable for commercial records that must remain trustworthy for years after their original issuance.

## Technology Stack

- QDay Aevum testnet
- tUSD8 stablecoin
- Solidity and Foundry
- TypeScript, Next.js and viem
- EIP-712 structured signatures
- EIP-3009 payment authorizations
- ML-DSA-65 signatures
- ML-KEM-768 hybrid encryption
- REST API and TypeScript SDK
- Model Context Protocol (MCP)
- Progressive Web Application architecture

## Security and Trust

ONCE's security design includes carrier authorization, exclusive financing claims, replay protection, delayed wallet recovery, restricted document transfers, atomic settlement and lender-preserving refunds. Every function that moves funds is guarded against reentrancy, and ONCE fails closed: an error, an unverifiable signature or an unreachable verifier leaves funds where they are.

The Foundry suite (over 100 tests, including fuzz and invariant tests) targets duplicate financing, forged documents, unauthorized wallet changes, double settlement, improper refunds and other financial attack scenarios.

**Live attack lab:** five real frauds were sent to the deployed contracts on Aevum (double financing, an altered document, a forged carrier signature, an early reroute and a payment signed by the wrong payer). All five reverted with the contract's own error. Five complete proof runs are published with explorer links.

ONCE prevents duplicate financing within its participating registry. It does not claim to prevent financing outside the protocol, independently verify physical cargo or confer legal ownership through its document token.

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

## Business Model

ONCE's primary revenue model is settlement fees, with additional opportunities through financing origination fees, hosted developer infrastructure and enterprise integrations.

The core SDK is intended to remain open source to encourage adoption.

## Vision

ONCE aims to become the financial trust infrastructure behind programmable commerce, serving businesses, financial institutions, developers and autonomous AI agents.

Not another payment app, but an engine that other applications can build upon.

**One claim. Right recipient. One settlement.**

**ONCE — Pay right. Pay once.**
