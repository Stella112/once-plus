// pnpm keys:init — optional helper for the human: writes .env with fresh random TESTNET keys.
// Prints only public addresses / public-key hashes. Refuses to overwrite an existing .env.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { bytesToHex, keccak256 } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

// ONCE_ENV_DIR lets tests target a scratch directory instead of the repo root.
const root = process.env.ONCE_ENV_DIR ?? path.resolve(import.meta.dirname, "..", "..");
const envPath = path.join(root, ".env");
if (existsSync(envPath)) {
  console.error(".env already exists; not overwriting. Delete it yourself first if you really want new keys.");
  process.exit(1);
}
const template = readFileSync(path.join(root, ".env.example"), "utf8");
const lines = template.split(/\r?\n/).map((line) => {
  const m = /^([A-Z0-9_]+)=$/.exec(line);
  if (!m) return line;
  const name = m[1];
  if (name.endsWith("_PK")) {
    const pk = generatePrivateKey();
    console.log(`${name.padEnd(20)} ${privateKeyToAccount(pk).address}`);
    return `${name}=${pk}`;
  }
  if (name.endsWith("_MLDSA_SEED")) {
    const seed = randomBytes(32);
    const { publicKey } = ml_dsa65.keygen(seed);
    console.log(`${name.padEnd(20)} ML-DSA-65 pkHash ${keccak256(publicKey)}`);
    return `${name}=${bytesToHex(seed)}`;
  }
  return line;
});
writeFileSync(envPath, lines.join("\n"), { mode: 0o600 });
console.log(`\nWrote ${envPath}. Fund the addresses above from https://faucet.qday.info, then run: pnpm probe:all`);
