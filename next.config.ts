import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Rings example scripts live outside this app; API routes shell out to them.
  // Keep the build lean and server-only for secrets.
  experimental: { serverActions: { allowedOrigins: ["*"] } },
};

export default nextConfig;
