# IDEAS-LATER

Ideas outside the §7 scope. Parked here, not built.

- Allow `FinancingExpired → Delivered` so a shipment whose claim expired can still settle without financing
  (the §7 edge list does not include it; see ADR-009).
- Lender blacklisting by tUSD8 (FiatToken blacklist) would make `settle` revert for everyone. A pull-payment
  fallback for lender payouts would remove that DoS.
