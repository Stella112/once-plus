import { publicDeployment } from "@/lib/deployment";
import { ReceiptView } from "@/components/receipt";
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ shipmentId: string }> }) {
  const { shipmentId } = await params;
  return <ReceiptView dep={publicDeployment()} shipmentId={shipmentId as `0x${string}`} />;
}
