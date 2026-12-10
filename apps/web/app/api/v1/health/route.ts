import { server } from "@/lib/server";
import { json } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET() {
  const { network, deployment, once, relayerAddress } = server();
  const block = await once.publicClient.getBlockNumber();
  return json({ ok: true, network, chainId: deployment.chainId, block, contracts: once.addresses, relayer: relayerAddress });
}
