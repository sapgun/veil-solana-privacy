// @veil/sdk — root entry point: core only (isomorphic, pure).
// The SDK splits three ways (design §1.3) and one file cannot hold all
// three runtimes — the server modules import node:fs and the payer key,
// the browser modules touch localStorage and WASM. So the package has
// three entries:
// - "@veil/sdk" (this file): core — types, policy checks, link records,
//   errors, payload signing. Safe to import anywhere.
// - "@veil/sdk/browser": createVeilClient — personas, policy, links, x402.
// - "@veil/sdk/server": createVeilServerClient — payments, audit, policy,
//   x402Server. Node only; reads HELIUS_API_KEY / DEVNET_RPC_URL and the
//   demo payer key (see README.md for the env contract).
// A single unified createVeilClient across runtimes is a follow-up, once
// the signer abstraction lets one client work everywhere.
export * from "./core/index.js";
