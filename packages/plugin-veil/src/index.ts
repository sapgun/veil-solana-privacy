// @veil/plugin-veil — VEIL actions for solana-agent-kit (devnet prototype).
export { veilPlugin, createVeilPlugin } from "./plugin.js";
export { veilActions } from "./actions/index.js";
export {
  createPersonaAction,
  privatePayAction,
  checkReceiptAction,
} from "./actions/index.js";
export type { VeilAction, VeilActionExample, VeilPlugin } from "./types.js";
export {
  registerPersona,
  getPersona,
  listPersonas,
  personaSummary,
} from "./registry.js";
