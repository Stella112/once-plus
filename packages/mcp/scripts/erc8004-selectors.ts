import { createPublicClient, http, toFunctionSelector, toEventSelector } from "viem";
const pc = createPublicClient({ transport: http("https://rpc-test.qday.info") });
const code = (await pc.getCode({ address: "0x57f5b243fb3648973a8a7dd53081f82f32135934" }))!.toLowerCase();
const fns = [
  "getMetadata(uint256,string)", "setMetadata(uint256,string,bytes)", "setAgentWallet(uint256,address,uint256,bytes)",
  "getAgentWallet(uint256)", "unsetAgentWallet(uint256)", "register(string,(string,bytes)[])", "register(string)", "register()",
  "setAgentURI(uint256,string)", "ownerOf(uint256)", "tokenURI(uint256)", "balanceOf(address)", "name()", "symbol()",
];
for (const f of fns) { const s = toFunctionSelector(`function ${f}`).slice(2); console.log(code.includes(`63${s}`) ? "FOUND  " : "absent ", s, f); }
for (const e of ["Registered(uint256,string,address)", "URIUpdated(uint256,string,address)", "MetadataSet(uint256,string,string,bytes)"]) {
  const t = toEventSelector(`event ${e}`).slice(2); console.log(code.includes(t) ? "FOUND  " : "absent ", "event", e);
}
console.log("code bytes", (code.length - 2) / 2);
console.log(code.includes("62339509") ? "FOUND   00339509 getAgentWallet(uint256) (PUSH3: leading zero byte)" : "absent getAgentWallet even as PUSH3");
// read calls through the proxy, using the spec ABI
import { parseAbi } from "viem";
const abi = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)", "function balanceOf(address) view returns (uint256)"]);
const reg = "0xF45E7f39Caba1d2055f613970575a7e7069636Be" as const;
for (const fn of ["name", "symbol"] as const) console.log(fn, "=", await pc.readContract({ address: reg, abi, functionName: fn }));
console.log("balanceOf(ONCE deployer) =", await pc.readContract({ address: reg, abi, functionName: "balanceOf", args: ["0x98bFeF1197609986F565bEC63c649017826812AD"] }));
const logs = await pc.getLogs({ address: reg, event: parseAbi(["event Registered(uint256 indexed agentId, string agentURI, address indexed owner)"])[0], fromBlock: (await pc.getBlockNumber()) - 999n });
console.log("Registered events in last 1000 blocks:", logs.length);
