// pnpm metered:aevum — T6.5: deploy OnceMetered (or reuse METERED_ADDRESS) and run one real session on Aevum.
// 120-second session priced at 0.120000 tUSD8. The importer (0 tQDAY) signs one EIP-3009 authorization and the relayer
// opens it. About 40 s later the seller's payout address stops it. Expected ≈ gross 0.040, fee 0.0004, seller 0.0396, refund 0.080.
import { readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { createWalletClient, formatUnits, http, keccak256, parseSignature, stringToHex, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ADDR, RPC_URL, aevum, client, repoRoot } from "../probe/lib.ts";

const E = "https://explorer-test.qday.info";
const dep = JSON.parse(readFileSync(path.join(repoRoot, "deployments", "aevum.json"), "utf8"));
const art = JSON.parse(readFileSync(path.join(repoRoot, "contracts", "out", "OnceMetered.sol", "OnceMetered.json"), "utf8"));
const abi = art.abi as Abi;
const erc20 = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }] as const;
const acct = (v: string) => privateKeyToAccount(process.env[v] as Hex);
const W = { deployer: acct("DEPLOYER_PK"), importer: acct("IMPORTER_PK"), relayer: acct("RELAYER_PK"), exporter: acct("EXPORTER_PK"), exporterNew: acct("EXPORTER_NEW_PK") };
const gasPrice = await client.getGasPrice();
const wal = (a: typeof W.deployer) => createWalletClient({ account: a, chain: aevum, transport: http(RPC_URL) });
const bal = (a: Hex) => client.readContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "balanceOf", args: [a] });
const idAbi = [{ type: "function", name: "payoutOf", stateMutability: "view", inputs: [{ name: "id", type: "bytes32" }], outputs: [{ type: "address" }] }] as const;
const feeReserve = dep.feeReserve ?? W.deployer.address;
const ev: string[] = [];
const L = (h: Hex) => `[${h.slice(0, 10)}…](${E}/tx/${h})`;

// METERED_DEPLOY=1 deploys a fresh OnceMetered (with verified-tick mode) instead of reusing the recorded one.
let metered = (process.env.METERED_DEPLOY ? undefined : process.env.METERED_ADDRESS ?? dep.contracts.OnceMetered?.address) as Hex | undefined;
if (!metered) {
  const h = await wal(W.deployer).deployContract({ abi, bytecode: art.bytecode.object, args: [ADDR.tUSD8, dep.contracts.PaymentIdentity.address, dep.contracts.EthActMLDSA65Adapter.address, feeReserve, 100n], type: "legacy", gasPrice });
  const rc = await client.waitForTransactionReceipt({ hash: h });
  metered = rc.contractAddress!;
  console.log(`deployed OnceMetered ${metered} tx ${h}`);
  ev.push(`deploy OnceMetered ${L(h)}`);
}
const C = { address: metered, abi };
const sellerId = dep.exporterIdentity as Hex;
const payout = await client.readContract({ address: dep.contracts.PaymentIdentity.address, abi: idAbi, functionName: "payoutOf", args: [sellerId] });
const seller = [W.exporter, W.exporterNew].find((w) => w.address === payout)!;
const id = keccak256(stringToHex(`METERED-${Date.now()}`));
const DUR = 120n, AMT = 120_000n;
const nonce = (await client.readContract({ ...C, functionName: "authorizationNonce", args: [id, W.importer.address, sellerId, DUR, AMT] })) as Hex;
const validBefore = BigInt(Math.floor(Date.now() / 1000) + 3600);
const sig = await W.importer.signTypedData({
  domain: { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: ADDR.tUSD8 as Hex },
  types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
  primaryType: "ReceiveWithAuthorization",
  message: { from: W.importer.address, to: metered, value: AMT, validAfter: 0n, validBefore, nonce },
});
const { v, r, s } = parseSignature(sig);
const watch = { seller: payout, fee: feeReserve as Hex, payer: W.importer.address };
const before: Record<string, bigint> = {};
for (const [k, a] of Object.entries(watch)) before[k] = await bal(a);
const g0 = await client.getBalance({ address: W.importer.address });
const ho = await wal(W.relayer).writeContract({ ...C, functionName: "open", args: [id, W.importer.address, sellerId, DUR, AMT, { validAfter: 0n, validBefore, v: Number(v), r, s }], type: "legacy", gasPrice } as never);
const ro = await client.waitForTransactionReceipt({ hash: ho });
console.log(`open ${ro.status} ${E}/tx/${ho}`);
await new Promise((res) => setTimeout(res, 40_000));
const hs = await wal(seller).writeContract({ ...C, functionName: "stop", args: [id], type: "legacy", gasPrice } as never);
const rs = await client.waitForTransactionReceipt({ hash: hs });
const t0 = (await client.getBlock({ blockNumber: ro.blockNumber })).timestamp, t1 = (await client.getBlock({ blockNumber: rs.blockNumber })).timestamp;
const deltas: Record<string, string> = {};
for (const [k, a] of Object.entries(watch)) deltas[k] = formatUnits((await bal(a)) - before[k], 6);
const el = t1 - t0, gross = (AMT * (el < DUR ? el : DUR)) / DUR, fee = (gross * 100n) / 10_000n;
const ok = ro.status === "success" && rs.status === "success" && deltas.seller === formatUnits(gross - fee, 6) && deltas.fee === formatUnits(fee, 6) && deltas.payer === formatUnits(-(gross), 6) && g0 === 0n;
console.log(`METERED_JSON ${JSON.stringify({ metered, id, open: ho, stop: hs, elapsed: Number(el), deltas })}`);
console.log(`stop ${rs.status} ${E}/tx/${hs} elapsed=${el}s`, deltas, ok ? "METERED PASS" : "METERED CHECK");
appendFileSync(path.join(repoRoot, "docs", "EVIDENCE.md"), `\n## T6.5: time-metered escrow session (${new Date().toISOString()}, \`pnpm metered:aevum\`)\n\nOnceMetered [${metered}](${E}/address/${metered}) · session \`${id}\` · 120 s at 0.120000 tUSD8 · payer (importer) holds ${g0} tQDAY; the relayer opened it.\n\n${ev.map((x) => `- ${x}\n`).join("")}- open ${L(ho)} (${ro.status}) · stop by the seller's payout after ${el} s (block time) ${L(hs)} (${rs.status})\n- balance deltas: seller ${deltas.seller} · fee reserve ${deltas.fee} · payer ${deltas.payer} (the payer paid ${formatUnits(gross, 6)} and got the unused ${formatUnits(AMT - gross, 6)} back). Expected for ${el} s: gross ${formatUnits(gross, 6)}, fee ${formatUnits(fee, 6)}, seller ${formatUnits(gross - fee, 6)}: **${ok ? "match" : "MISMATCH"}**.\n`);
