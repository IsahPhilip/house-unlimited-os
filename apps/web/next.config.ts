import type { NextConfig } from "next";
import { resolve } from "node:path";

const apiUrl = (
  process.env.API_INTERNAL_URL ||
  "http://localhost:4000"
).replace(/\/$/, "");

const monorepoRoot = process.env.HOUSE_BROWSER_MONOREPO_ROOT ?? resolve(__dirname, "../..");

const nextConfig: NextConfig = {
  turbopack: {
    root: monorepoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      {
        source: "/api/auth/:path*",
        destination: `${apiUrl}/api/auth/:path*`,
      },
      {
        source: "/api/crm/staff/account/:path*",
        destination: `${apiUrl}/staff/account/:path*`,
      },
      {
        source: "/api/crm/leads/:path*",
        destination: `${apiUrl}/leads/:path*`,
      },
      {
        source: "/api/crm/contacts/:path*",
        destination: `${apiUrl}/contacts/:path*`,
      },
      {
        source: "/api/crm/whatsapp-review/:path*",
        destination: `${apiUrl}/whatsapp-review/:path*`,
      },
      {
        source: "/api/crm/whatsapp/:path*",
        destination: `${apiUrl}/whatsapp/:path*`,
      },
      {
        source: "/api/crm/operations/:path*",
        destination: `${apiUrl}/operations/:path*`,
      },
    ];
  },
};

export default nextConfig;
