import { withEve } from "eve/next";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ["eve", "postgres"],
  outputFileTracingIncludes: { "/*": ["./artifacts/*.json", "./blueprints/*.yaml"] },
  redirects() {
    return [{ source: "/report/:path*", destination: "/reports/:path*", permanent: true }];
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default process.env.VERCEL || process.env.MOLLY_EVE === "1"
  ? withEve(nextConfig, { agents: { molly: "./agents/molly" } })
  : nextConfig;
