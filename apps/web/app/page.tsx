import { publicDeployment } from "@/lib/deployment";
import { Dashboard } from "@/components/dashboard";
export const dynamic = "force-dynamic";
export default function Home() {
  return <Dashboard dep={publicDeployment()} />;
}
