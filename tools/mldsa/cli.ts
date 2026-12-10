// ML-DSA-65 signing CLI (FIPS 204 pure mode, empty context, deterministic).
// Used by forge FFI in the fork test and by humans for manual checks.
//   node tools/mldsa/cli.ts pk   <seed32hex>             -> 0x<1952-byte public key>
//   node tools/mldsa/cli.ts hash <seed32hex>             -> 0x<keccak256(public key)>
//   node tools/mldsa/cli.ts sign <seed32hex> <msghex>    -> 0x<3309-byte signature>
// Seeds passed here must be TEST seeds; never pass a production seed on a command line.
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

const strip = (h: string) => (h.startsWith("0x") ? h.slice(2) : h);
const [cmd, seedHex, msgHex] = process.argv.slice(2);
if (!cmd || !seedHex || !/^(0x)?[0-9a-fA-F]{64}$/.test(seedHex)) {
  console.error("usage: cli.ts pk|hash|sign <seed32hex> [msghex]");
  process.exit(2);
}
const { publicKey, secretKey } = ml_dsa65.keygen(hexToBytes(strip(seedHex)));
let out: Uint8Array;
if (cmd === "pk") out = publicKey;
else if (cmd === "hash") out = keccak_256(publicKey);
else if (cmd === "sign") {
  if (msgHex === undefined) { console.error("sign needs <msghex>"); process.exit(2); }
  out = ml_dsa65.sign(hexToBytes(strip(msgHex)), secretKey, { extraEntropy: false });
} else { console.error(`unknown command ${cmd}`); process.exit(2); }
process.stdout.write("0x" + bytesToHex(out));
