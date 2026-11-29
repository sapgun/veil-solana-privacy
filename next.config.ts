import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Rings loop runs by calling @heliuslabs/spr directly from the API
  // routes (server-only). Secrets stay in server env.
  // @heliuslabs/spr ships a browser wasm build whose .wasm imports webpack
  // cannot resolve, but plain Node loads it fine (verified locally) — so
  // keep it (and @solana/kit) out of the webpack bundle and require it at
  // runtime, exactly like the tsx example scripts do.
  serverExternalPackages: ["@heliuslabs/spr", "@solana/kit"],
  experimental: { serverActions: { allowedOrigins: ["*"] } },
};

export default nextConfig;
