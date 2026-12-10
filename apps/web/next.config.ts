import type { NextConfig } from "next";
// NEXT_DIST_DIR lets the anvil e2e build (with local demo keys) live apart from the normal build.
const config: NextConfig = { transpilePackages: ["@once/sdk"], distDir: process.env.NEXT_DIST_DIR ?? ".next" };
export default config;
