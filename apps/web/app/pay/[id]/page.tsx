import { publicDeployment } from "@/lib/deployment";
import { PayPage } from "@/components/pay";
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(id)) return <main style={{ padding: 24 }}><h1>Invalid obligation id</h1></main>;
  return <PayPage dep={publicDeployment()} id={id as `0x${string}`} />;
}
