// Local test network: anvil fork of Aevum (Shanghai) + fresh ONCE deployment with anvil dev keys.
// The fork carries the REAL tUSD8 and the REAL eth-act ML-DSA-65 verifier. Nothing is sent to Aevum.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, encodeAbiParameters, http, keccak256, parseAbi, stringToBytes, toHex, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const AEVUM = "https://rpc-test.qday.info";
const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483" as const;
// Real deployer wallet on Aevum; holds tUSD8 that we can move ON THE FORK ONLY via impersonation.
const TUSD8_SOURCE = "0x98bFeF1197609986F565bEC63c649017826812AD" as const;
const MNEMONIC = "test test test test test test test test test test test junk"; // anvil's public dev mnemonic

export const ROLES = ["deployer", "carrier", "exporter", "exporterNew", "lenderA", "lenderB", "lenderC", "importer", "approver", "relayer"] as const;
export type Role = (typeof ROLES)[number];
/** Public TEST seeds for local ML-DSA keys. */
export const LOCAL_SEEDS = {
  carrier: keccak256(stringToBytes("ONCE-LOCAL-CARRIER-SEED")),
  recovery: keccak256(stringToBytes("ONCE-LOCAL-RECOVERY-SEED")),
  verifier: keccak256(stringToBytes("ONCE-LOCAL-VERIFIER-SEED")),
  attestor: keccak256(stringToBytes("ONCE-LOCAL-ATTESTOR-SEED")),
};

export function devKey(i: number): Hex {
  return toHex(mnemonicToAccount(MNEMONIC, { addressIndex: i }).getHdKey().privateKey!);
}

async function rpc(url: string, method: string, params: unknown[] = []) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: unknown; error?: { message: string } };
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

export interface LocalNet {
  url: string;
  deployment: any;
  keys: Record<Role, Hex>;
  seeds: typeof LOCAL_SEEDS;
  stop(): void;
}

// The fork depends on the public Aevum RPC, which sometimes times out: retry the whole start (fork + deploy) up to 3 times.
export async function startLocal(port = 8546): Promise<LocalNet> {
  for (let attempt = 1; ; attempt++) {
    try { return await startLocalOnce(port); } catch (e) {
      if (attempt >= 3) throw e;
      console.log(`local fork start failed (attempt ${attempt}/3): ${String((e as Error).message).split("\n")[0]}; retrying`);
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
}
async function startLocalOnce(port: number): Promise<LocalNet> {
  const url = `http://127.0.0.1:${port}`;
  const anvil: ChildProcess = spawn("anvil", ["--fork-url", AEVUM, "--hardfork", "shanghai", "--port", String(port), "--silent"], { stdio: "ignore" });
  for (let i = 0; ; i++) {
    try { await rpc(url, "eth_chainId"); break; } catch { if (i > 900) { anvil.kill(); throw new Error("anvil did not start"); }; await new Promise((r) => setTimeout(r, 200)); }
  }
  const keys = Object.fromEntries(ROLES.map((r, i) => [r, devKey(i)])) as Record<Role, Hex>;
  const env = {
    ...process.env,
    AEVUM_RPC_URL: url, DEPLOY_OUT: "local.json", DEPLOY_QUIET: "1", FOUNDRY_BROADCAST: "broadcast-local",
    DEPLOYER_PK: keys.deployer, CARRIER_PK: keys.carrier, EXPORTER_PK: keys.exporter, ROUTE_APPROVER_PK: keys.approver,
    CARRIER_MLDSA_SEED: LOCAL_SEEDS.carrier, RECOVERY_MLDSA_SEED: LOCAL_SEEDS.recovery, VERIFIER_MLDSA_SEED: LOCAL_SEEDS.verifier,
  };
  const d = spawnSync("pnpm", ["--filter", "@once/tools", "exec", "tsx", "deploy/deploy.ts", "--broadcast"], { cwd: root, env, encoding: "utf8", shell: true });
  if (d.status !== 0) { anvil.kill(); throw new Error(`local deploy failed:\n${d.stdout}\n${d.stderr}`); }
  const deployment = JSON.parse(readFileSync(path.join(root, "deployments", "local.json"), "utf8"));

  // fund (fork only): gas via anvil_setBalance, tUSD8 by impersonating the real deployer
  for (const r of ROLES) await rpc(url, "anvil_setBalance", [mnemonicToAccount(MNEMONIC, { addressIndex: ROLES.indexOf(r) }).address, "0x56BC75E2D63100000"]);
  // Top up the source's tUSD8 in FORK storage first, so tests never depend on the real deployer's balance.
  // The balance slot is found by probing: keccak(abi.encode(holder, slot)) must hold balanceOf(holder).
  {
    const pc = createPublicClient({ transport: http(url) });
    const real = await pc.readContract({ address: TUSD8, abi: parseAbi(["function balanceOf(address) view returns (uint256)"]), functionName: "balanceOf", args: [TUSD8_SOURCE] });
    let found = false;
    for (let slot = 0n; slot < 64n && !found; slot++) {
      const key = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [TUSD8_SOURCE, slot]));
      const v = await pc.getStorageAt({ address: TUSD8, slot: key });
      if (v && BigInt(v) === real && real !== 0n) {
        await rpc(url, "anvil_setStorageAt", [TUSD8, key, toHex(100_000_000n, { size: 32 })]);
        found = true;
      }
    }
    if (!found) throw new Error("fork setup: tUSD8 balance slot not found");
  }
  await rpc(url, "anvil_impersonateAccount", [TUSD8_SOURCE]);
  await rpc(url, "anvil_setBalance", [TUSD8_SOURCE, "0x56BC75E2D63100000"]);
  const w = createWalletClient({ account: TUSD8_SOURCE, transport: http(url) });
  const abi = parseAbi(["function transfer(address,uint256) returns (bool)"]);
  for (const [r, amt] of [["importer", 5_000_000n], ["lenderA", 2_000_000n], ["lenderB", 1_000_000n], ["lenderC", 1_000_000n]] as const) {
    const to = mnemonicToAccount(MNEMONIC, { addressIndex: ROLES.indexOf(r) }).address;
    await w.writeContract({ address: TUSD8, abi, functionName: "transfer", args: [to, amt], chain: null });
  }
  await rpc(url, "anvil_stopImpersonatingAccount", [TUSD8_SOURCE]);
  return { url, deployment, keys, seeds: LOCAL_SEEDS, stop: () => anvil.kill() };
}
