# Note on x402

ONCE's payment authorization uses the same EIP-3009 primitive as the x402 EVM "exact" scheme
([spec](https://github.com/coinbase/x402/blob/main/specs/schemes/exact/scheme_exact_evm.md), read 2026-12-10).

- **x402 "exact" (EVM):** the payer signs an EIP-3009 `transferWithAuthorization`, and a facilitator submits it.
- **ONCE:** the payer signs an EIP-3009 `receiveWithAuthorization` whose `to` is the settlement contract. The contract re-derives the nonce from the obligation (chain, contract, shipment, version, payer, amount, attempt). Any relayer can submit it and pays only the gas; it cannot redirect or alter the payment.

Both rely on one off-chain signature with no native gas for the payer. ONCE does not support or integrate x402: there is no x402 facilitator on Aevum, and none is built here.
