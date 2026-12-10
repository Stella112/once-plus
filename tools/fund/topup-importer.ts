// One-off: deployer → importer TOPUP_UNITS tUSD8 base units (user-approved 2026-12-10: 0.6, then 0.4). No tQDAY moves.
import { createWalletClient, formatUnits, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ADDR, RPC_URL, aevum, client } from "../probe/lib.ts";
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const dep = privateKeyToAccount(process.env.DEPLOYER_PK as Hex), imp = privateKeyToAccount(process.env.IMPORTER_PK as Hex).address;
const bal = (a: Hex) => client.readContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "balanceOf", args: [a] });
console.log("importer before", formatUnits(await bal(imp), 6));
const h = await createWalletClient({ account: dep, chain: aevum, transport: http(RPC_URL) }).writeContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "transfer", args: [imp, BigInt(process.env.TOPUP_UNITS ?? "600000")], type: "legacy", gasPrice: await client.getGasPrice() });
const rc = await client.waitForTransactionReceipt({ hash: h, timeout: 300_000 });
console.log(rc.status, h, "importer after", formatUnits(await bal(imp), 6), "importer tQDAY", await client.getBalance({ address: imp }));
