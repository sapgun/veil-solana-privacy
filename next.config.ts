import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // The Rings loop runs by calling @heliuslabs/spr directly from the API
  // routes (server-only). Secrets stay in server env.
  // @heliuslabs/spr ships a browser wasm build whose .wasm imports webpack
  // cannot resolve, but plain Node loads it fine (verified locally) — so
  // keep it (and @solana/kit) out of the webpack bundle and require it at
  // runtime, exactly like the tsx example scripts do.
  // Stage B: @solana/zk-sdk and the token-2022 confidential helpers ship
  // WASM the same way (the zk-sdk's wasm is Node-loaded at runtime), so
  // they join the external list too.
  serverExternalPackages: [
    "@heliuslabs/spr",
    "@solana/kit",
    "@solana/kit-plugin-instruction-plan",
    "@solana/kit-plugin-rpc",
    "@solana-program/token-2022",
    "@solana-program/zk-elgamal-proof",
    "@solana/zk-sdk",
  ],
  experimental: { serverActions: { allowedOrigins: ["*"] } },
  webpack(config, { isServer }) {
    if (!isServer) {
      // lib/personas.ts generates a ShieldedKeypair in the browser. The
      // hasher behind it loads its WASM via
      // `new URL('hasher_wasm_simd_bg.wasm', import.meta.url)` — a bare
      // filename webpack cannot resolve on its own. Point the names at the
      // real files (plain paths, not package subpaths — the package's
      // exports map doesn't expose these files) and emit them as assets
      // so the browser can fetch them.
      // Server code is unaffected: it keeps using serverExternalPackages
      // above and never touches this.
      config.resolve.alias = {
        ...config.resolve.alias,
        "hasher_wasm_simd_bg.wasm": path.join(
          root,
          "node_modules/@lightprotocol/hasher.rs/dist/hasher_wasm_simd_bg.wasm",
        ),
        "light_wasm_hasher_bg.wasm": path.join(
          root,
          "node_modules/@lightprotocol/hasher.rs/dist/light_wasm_hasher_bg.wasm",
        ),
      };
      config.module.rules.push({ test: /\.wasm$/, type: "asset/resource" });
    }
    return config;
  },
};

export default nextConfig;
