import path from "node:path";
import type { NextConfig } from "next";
// The server reads deployments/*.json and docs/evidence/*.json from the monorepo root; trace them into the serverless bundle
// so a Vercel deploy (Root Directory = apps/web) has them. NEXT_DIST_DIR keeps the anvil e2e build apart from the normal one.
const root = path.resolve(process.cwd(), "..", "..");
const config: NextConfig = {
  transpilePackages: ["@once/sdk"],
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  outputFileTracingRoot: root,
  outputFileTracingIncludes: { "/**": ["../../deployments/*.json", "../../docs/evidence/*.json"] },
};
export default config;
