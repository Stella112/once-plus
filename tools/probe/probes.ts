// T0 platform probes P1–P6. Every call here is a read (eth_call / eth_getCode / balances).
import { execFileSync } from "node:child_process";
import {
  bytesToHex,
  concat,
  encodeAbiParameters,
  formatEther,
  formatUnits,
  getAddress,
  hexToBytes,
  keccak256,
  parseAbi,
  toBytes,
  toFunctionSelector,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ADDR, BUNDLER_URL, RPC_URL, client, rpc, short, type ProbeResult } from "./lib.ts";

const res = (id: string, title: string): ProbeResult => ({ id, title, status: "PASS", facts: {}, notes: [] });
const errMsg = (e: unknown) => (e instanceof Error ? (e as { shortMessage?: string }).shortMessage || e.message : String(e)).split("\n")[0];

// ---------------------------------------------------------------- P1
export async function p1(): Promise<ProbeResult> {
  const r = res("P1", "Chain ID, latest block, gas price");
  const chainId = await client.getChainId();
  const block = await client.getBlock({ blockTag: "latest" });
  const gasPrice = await client.getGasPrice();
  let castGasPrice = "";
  try {
    castGasPrice = execFileSync("cast", ["gas-price", "--rpc-url", RPC_URL], { encoding: "utf8", timeout: 60_000 }).trim();
  } catch (e) {
    r.notes.push(`cast gas-price failed: ${errMsg(e)}`);
  }
  Object.assign(r.facts, {
    chainId,
    latestBlock: block.number.toString(),
    blockTimestamp: new Date(Number(block.timestamp) * 1000).toISOString(),
    blockGasLimit: block.gasLimit.toString(),
    baseFeePerGas: block.baseFeePerGas?.toString() ?? "none",
    eth_gasPrice_wei: gasPrice.toString(),
    cast_gas_price_wei: castGasPrice,
  });
  if (chainId !== 44005) {
    r.status = "FAIL";
    r.notes.push(`expected chain 44005, got ${chainId}`);
  }
  return r;
}

// ---------------------------------------------------------------- P2
const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function version() view returns (string)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function totalSupply() view returns (uint256)",
  "function authorizationState(address,bytes32) view returns (bool)",
  "function receiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce,uint8 v,bytes32 r,bytes32 s)",
]);
const RWA_SIG = "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)";
const SLOT_1967_IMPL = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const SLOT_ZOS_IMPL = keccak256(toBytes("org.zeppelinos.proxy.implementation"));

async function implementationOf(addr: Hex): Promise<Hex | null> {
  for (const slot of [SLOT_1967_IMPL, SLOT_ZOS_IMPL] as Hex[]) {
    const v = await client.getStorageAt({ address: addr, slot });
    if (v && BigInt(v) !== 0n) return getAddress(`0x${v.slice(-40)}`);
  }
  return null;
}

export async function p2(): Promise<ProbeResult> {
  const r = res("P2", "tUSD8 metadata, EIP-712 domain, receiveWithAuthorization");
  const t = ADDR.tUSD8 as Hex;
  const read = async <T>(fn: string): Promise<T | string> => {
    try {
      return (await client.readContract({ address: t, abi: erc20Abi, functionName: fn as never })) as T;
    } catch (e) {
      return `ERROR: ${errMsg(e)}`;
    }
  };
  const [name, symbol, decimals, version, ds, supply] = await Promise.all([
    read<string>("name"), read<string>("symbol"), read<number>("decimals"),
    read<string>("version"), read<Hex>("DOMAIN_SEPARATOR"), read<bigint>("totalSupply"),
  ]);
  // EIP-712 domain separator expected for {name:"tUSD8", version:"2", chainId:44005, verifyingContract:tUSD8}
  const typeHash = keccak256(toBytes("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
  const expectedDs = keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }],
      [typeHash, keccak256(toBytes("tUSD8")), keccak256(toBytes("2")), 44005n, t],
    ),
  );
  const selector = toFunctionSelector(RWA_SIG);
  const proxyCode = (await client.getCode({ address: t })) ?? "0x";
  const impl = await implementationOf(t);
  const implCode = impl ? ((await client.getCode({ address: impl })) ?? "0x") : "0x";
  const push4 = `63${selector.slice(2)}`;
  const selectorInBytecode = proxyCode.includes(push4) || implCode.includes(push4);

  // eth_call with a dummy authorization: an existing function reverts with a token error
  // (e.g. "caller must be the payee" / "invalid signature"); a missing one hits the fallback.
  const dummy = "0x000000000000000000000000000000000000dEaD" as Hex;
  const callWith = async (from: Hex, to: Hex) => {
    try {
      await client.simulateContract({
        account: from, address: t, abi: erc20Abi, functionName: "receiveWithAuthorization",
        args: [from, to, 1n, 0n, 2n ** 255n, keccak256(toBytes("once-probe")), 27, `0x${"11".repeat(32)}`, `0x${"22".repeat(32)}`],
      });
      return "NO REVERT (unexpected)";
    } catch (e) {
      return errMsg(e);
    }
  };
  const revertNotPayee = await callWith(dummy, "0x000000000000000000000000000000000000bEEF");
  const revertSelfPayee = await callWith(dummy, dummy);

  Object.assign(r.facts, {
    name, symbol, decimals, version, totalSupply: typeof supply === "bigint" ? supply.toString() : supply,
    DOMAIN_SEPARATOR: ds, expectedDomainSeparator_tUSD8_v2_44005: expectedDs,
    domainMatches: ds === expectedDs,
    proxyCodeBytes: (proxyCode.length - 2) / 2,
    implementation: impl ?? "none (not an EIP-1967/zos proxy)",
    implCodeBytes: (implCode.length - 2) / 2,
    receiveWithAuthorization_selector: selector,
    selectorInBytecode,
    ethCall_toNotCaller: revertNotPayee,
    ethCall_toIsCaller_badSig: revertSelfPayee,
  });
  if (decimals !== 6) { r.status = "FAIL"; r.notes.push("decimals != 6"); }
  if (ds !== expectedDs) { r.status = "FAIL"; r.notes.push("DOMAIN_SEPARATOR does not match tUSD8/2/44005/address"); }
  if (!selectorInBytecode) { r.status = "FAIL"; r.notes.push("receiveWithAuthorization selector not found in bytecode"); }
  return r;
}

// ---------------------------------------------------------------- P3
// Public, deterministic TEST seed (not a secret; only used for this probe).
const PROBE_SEED = hexToBytes(keccak256(toBytes("ONCE-T0-P3-PUBLIC-TEST-SEED")));

async function verifierCall(data: Hex): Promise<{ ret: Hex | null; err?: string }> {
  try {
    const out = await client.call({ to: ADDR.mldsaVerifier as Hex, data, gas: 29_000_000n });
    return { ret: out.data ?? "0x" };
  } catch (e) {
    return { ret: null, err: errMsg(e) };
  }
}
const isOne = (h: Hex | null) => h !== null && h.length === 66 && BigInt(h) === 1n;

export async function p3(): Promise<ProbeResult> {
  const r = res("P3", "Live ML-DSA-65 verifier (eth-act ml-dsa-fv)");
  const code = (await client.getCode({ address: ADDR.mldsaVerifier as Hex })) ?? "0x";
  r.facts.verifierCodeBytes = (code.length - 2) / 2;
  if (code.length <= 2) {
    r.status = "FAIL";
    r.notes.push("no code at verifier address → use qID MLDSAKeyStore fallback (vendored, MIT)");
    return r;
  }
  const { publicKey, secretKey } = ml_dsa65.keygen(PROBE_SEED);
  const msg = hexToBytes(keccak256(toBytes("ONCE T0 P3 probe message")));
  r.facts.pkBytes = publicKey.length;
  r.facts.message = bytesToHex(msg);

  const variants: { name: string; sig: Uint8Array; msgOnWire: Uint8Array }[] = [];
  const pureSig = ml_dsa65.sign(msg, secretKey, { extraEntropy: false }); // FIPS 204 pure, empty context
  variants.push({ name: "pure ML-DSA, empty context, raw 32-byte msg", sig: pureSig, msgOnWire: msg });
  const hexMsg = toBytes(bytesToHex(msg)); // UTF-8 of the "0x…" hex string
  variants.push({ name: "pure ML-DSA, empty context, hex-string msg", sig: ml_dsa65.sign(hexMsg, secretKey, { extraEntropy: false }), msgOnWire: hexMsg });
  variants.push({ name: "ML-DSA internal (no M' framing), raw msg", sig: ml_dsa65.internal.sign(msg, secretKey, { extraEntropy: false }), msgOnWire: msg });
  r.facts.sigBytes = pureSig.length;
  if (!ml_dsa65.verify(pureSig, msg, publicKey)) r.notes.push("local noble verify of pure signature FAILED");

  let winner: (typeof variants)[number] | null = null;
  const tried: Record<string, string> = {};
  for (const v of variants) {
    const data = bytesToHex(concat([publicKey, v.sig, v.msgOnWire]));
    const { ret, err } = await verifierCall(data);
    tried[v.name] = err ? `revert: ${err}` : String(ret);
    if (isOne(ret)) { winner = v; break; }
  }
  r.facts.attempts = tried;
  if (!winner) {
    r.status = "FAIL";
    r.notes.push("no variant returned 1 → switch to qID MLDSAKeyStore fallback");
    return r;
  }
  r.facts.acceptedFormat = winner.name;
  const flipped = new Uint8Array(winner.msgOnWire);
  flipped[flipped.length - 1] ^= 0x01;
  const neg = await verifierCall(bytesToHex(concat([publicKey, winner.sig, flipped])));
  r.facts.oneBitFlipResult = neg.err ? `revert: ${neg.err}` : String(neg.ret);
  const negIsZero = !neg.err && neg.ret !== null && neg.ret !== "0x" && BigInt(neg.ret) === 0n;
  if (!negIsZero) { r.status = "FAIL"; r.notes.push("one-bit flip did not return 0"); }
  try {
    const gas = await client.estimateGas({ to: ADDR.mldsaVerifier as Hex, data: bytesToHex(concat([publicKey, winner.sig, winner.msgOnWire])) });
    r.facts.estimateGas_validVerify = gas.toString();
  } catch (e) {
    r.facts.estimateGas_validVerify = `error: ${errMsg(e)}`;
  }
  return r;
}

// ---------------------------------------------------------------- P4
export async function p4(): Promise<ProbeResult> {
  const r = res("P4", "ERC-8004 registry, EntryPoint v0.7, bundler");
  const reg = (await client.getCode({ address: ADDR.erc8004Registry as Hex })) ?? "0x";
  const ep = (await client.getCode({ address: ADDR.entryPointV07 as Hex })) ?? "0x";
  r.facts.erc8004RegistryCodeBytes = (reg.length - 2) / 2;
  r.facts.entryPointV07CodeBytes = (ep.length - 2) / 2;
  for (const m of ["eth_chainId", "eth_supportedEntryPoints"]) {
    try {
      r.facts[`bundler_${m}`] = await rpc(BUNDLER_URL, m);
    } catch (e) {
      r.facts[`bundler_${m}`] = `error: ${errMsg(e)}`;
    }
  }
  if (reg.length <= 2) r.notes.push("no code at ERC-8004 registry → T6 skips ERC-8004");
  if (ep.length <= 2) r.notes.push("no code at canonical EntryPoint v0.7 → T8 PQ smart account skipped");
  r.status = reg.length > 2 && ep.length > 2 ? "PASS" : "WARN";
  return r;
}

// ---------------------------------------------------------------- P5
export async function p5(): Promise<ProbeResult> {
  const r = res("P5", "Abelian zkEVM finality RPC");
  const latest = await client.getBlockNumber();
  const calls: [string, unknown[]][] = [
    ["zkevm_batchNumberByBlockNumber", [`0x${latest.toString(16)}`]],
    ["zkevm_batchNumber", []],
    ["zkevm_virtualBatchNumber", []],
    ["zkevm_verifiedBatchNumber", []],
  ];
  let ok = 0;
  r.facts.block = latest.toString();
  for (const [m, p] of calls) {
    const out = await rpc(RPC_URL, m, p);
    r.facts[m] = out.error ? { error: out.error } : { result: out.result };
    if (!out.error && m !== "zkevm_batchNumber") ok++;
  }
  r.status = ok === 3 ? "PASS" : "WARN";
  if (ok < 3) r.notes.push("some zkevm_* methods unavailable → finality badge falls back to block confirmations");
  return r;
}

// ---------------------------------------------------------------- P6
const KEY_VARS = ["DEPLOYER_PK", "CARRIER_PK", "EXPORTER_PK", "EXPORTER_NEW_PK", "LENDER_A_PK", "LENDER_B_PK", "LENDER_C_PK", "IMPORTER_PK", "ROUTE_APPROVER_PK", "RELAYER_PK"] as const;
const SEED_VARS = ["CARRIER_MLDSA_SEED", "RECOVERY_MLDSA_SEED", "VERIFIER_MLDSA_SEED", "ATTESTOR_MLDSA_SEED"] as const;
// Minimum balances for the T2 demo (see docs/DECISIONS.md ADR-003). tQDAY in ether units, tUSD8 in token units.
const NEED: Record<string, { gas: string; usd: string }> = {
  DEPLOYER_PK: { gas: "0.5", usd: "0" },
  CARRIER_PK: { gas: "0.2", usd: "0" },
  EXPORTER_PK: { gas: "0.1", usd: "0" },
  EXPORTER_NEW_PK: { gas: "0.05", usd: "0" },
  LENDER_A_PK: { gas: "0.05", usd: "0.4" },
  LENDER_B_PK: { gas: "0.05", usd: "0.2" },
  LENDER_C_PK: { gas: "0.05", usd: "0.1" },
  IMPORTER_PK: { gas: "0.05", usd: "1.2" },
  ROUTE_APPROVER_PK: { gas: "0.05", usd: "0" },
  RELAYER_PK: { gas: "0.3", usd: "0" },
};

export async function p6(): Promise<ProbeResult> {
  const r = res("P6", "Wallet funding table");
  const rows: Record<string, unknown>[] = [];
  let missing = 0;
  for (const v of KEY_VARS) {
    const pk = process.env[v];
    if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
      rows.push({ var: v, address: "NOT SET", tQDAY: "-", tUSD8: "-", status: "MISSING KEY" });
      missing++;
      continue;
    }
    const address = privateKeyToAccount(pk as Hex).address; // key never printed
    const [gas, usd] = await Promise.all([
      client.getBalance({ address }),
      client.readContract({ address: ADDR.tUSD8 as Hex, abi: parseAbi(["function balanceOf(address) view returns (uint256)"]), functionName: "balanceOf", args: [address] }),
    ]);
    const need = NEED[v];
    const lowGas = Number(formatEther(gas)) < Number(need.gas);
    const lowUsd = Number(formatUnits(usd, 6)) < Number(need.usd);
    if (lowGas || lowUsd) missing++;
    rows.push({
      var: v, address, tQDAY: formatEther(gas), needTQDAY: need.gas, tUSD8: formatUnits(usd, 6), needTUSD8: need.usd,
      status: lowGas || lowUsd ? `TOP UP ${[lowGas && "tQDAY", lowUsd && "tUSD8"].filter(Boolean).join("+")}` : "OK",
    });
  }
  const seeds: Record<string, string> = {};
  for (const v of SEED_VARS) {
    const s = process.env[v];
    if (!s || !/^(0x)?[0-9a-fA-F]{64}$/.test(s)) { seeds[v] = "NOT SET"; missing++; continue; }
    const { publicKey } = ml_dsa65.keygen(hexToBytes((s.startsWith("0x") ? s : `0x${s}`) as Hex));
    seeds[v] = `ok, pkHash=${short(keccak256(publicKey))}`; // public-key hash only
  }
  r.facts.wallets = rows;
  r.facts.mldsaSeeds = seeds;
  r.status = missing === 0 ? "PASS" : "WARN";
  if (missing) r.notes.push(`${missing} wallet(s)/seed(s) missing or underfunded`);
  return r;
}
