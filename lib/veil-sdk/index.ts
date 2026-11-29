// veil-sdk — entry point.
// Two runtime factories in the thin slice (design §1.3: the SDK splits
// into core/browser/server, and one file cannot hold both runtimes — the
// server modules import node:fs and the payer key, the browser modules
// touch localStorage and WASM):
// - createVeilClient (browser): personas, policy, links, x402.
// - createVeilServerClient (server): payments, audit, policy, x402Server.
// A single unified createVeilClient across runtimes is a follow-up, once
// the signer abstraction lets one client work everywhere.
export * from "./core/index";
export {
  createVeilClient,
  type VeilBrowserClient,
} from "./browser/index";
export {
  createVeilServerClient,
  type VeilServerClient,
} from "./server/index";
