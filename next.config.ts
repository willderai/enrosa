// Next.js config wrapped with Eve's withEve; it also ships Playwright's browsers.json with the API routes.
import type { NextConfig } from "next";
import { withEve } from "eve/next";

const config: NextConfig = {
  devIndicators: false,
  agentRules: false,
  // Since Next 16.4, `next dev` writes an upgrade block into AGENTS.md and can
  // stop agent-run dev/build commands with upgrade reminders. Keep both off.
  experimental: { agentUpgrade: false },
  turbopack: { root: process.cwd() },
  // Playwright loads this small manifest through a dynamic require that
  // Next's deployment tracer cannot discover, including for remote CDP use.
  outputFileTracingIncludes: {
    "/api/**": ["./node_modules/playwright-core/browsers.json"],
  },
};
export default withEve(config);
