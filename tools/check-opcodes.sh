#!/usr/bin/env bash
# Fails if any deployable ONCE contract's runtime bytecode contains TSTORE, TLOAD or MCOPY
# (not available on Aevum's Shanghai EVM). Also checks the artifact was compiled for shanghai.
# Usage: bash tools/check-opcodes.sh   (run after `forge build` in contracts/)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/contracts/out"
CONTRACTS="EthActMLDSA65Adapter QidMLDSAAdapter OnceRegistry PaymentIdentity OnceFinance OnceSettlement OnceMetered OncePurchases OnceMilestones OncePQAccount"
fail=0
for c in $CONTRACTS; do
  art=$(ls "$OUT"/*/"$c.json" 2>/dev/null | head -1)
  if [ -z "$art" ]; then echo "MISSING artifact for $c"; fail=1; continue; fi
  read -r code evm < <(node -e '
    const a=require(process.argv[1]);
    let h=a.deployedBytecode.object.replace(/^0x/,"");
    // strip CBOR metadata: last 2 bytes = metadata length
    const n=parseInt(h.slice(-4),16); if(n>0 && n*2+4<h.length) h=h.slice(0,h.length-(n*2+4));
    const evm=(a.metadata&&a.metadata.settings&&a.metadata.settings.evmVersion)||"unknown";
    process.stdout.write("0x"+h+" "+evm+"\n");' "$(cygpath -w "$art" 2>/dev/null || echo "$art")")
  hits=$(cast disassemble "$code" | grep -cE '\b(TSTORE|TLOAD|MCOPY)\b' || true)
  printf '%-22s evm=%-9s bytes=%-6s forbidden=%s\n' "$c" "$evm" "$(( (${#code}-2)/2 ))" "$hits"
  if [ "$hits" != "0" ] || [ "$evm" != "shanghai" ]; then fail=1; fi
done
if [ "$fail" = "0" ]; then echo "OPCODE CHECK: PASS"; else echo "OPCODE CHECK: FAIL"; exit 1; fi
