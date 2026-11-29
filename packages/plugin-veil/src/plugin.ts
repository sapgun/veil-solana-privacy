// @veil/plugin-veil — the SAK plugin object.
//
// SAK plugin shape (from the published type declarations):
//   { name, methods, actions, initialize(agent) }
// The host registers it with agent.use(veilPlugin). initialize()
// takes the host's SolanaAgentKit instance; VEIL handlers do not use
// it (all VEIL calls go through @veil/sdk), so initialize is a no-op
// that keeps the instance for a future method if needed.
import { veilActions } from "./actions/index.js";
import type { VeilPlugin } from "./types.js";

export const veilPlugin: VeilPlugin = {
  name: "veil",
  methods: {},
  actions: veilActions,
  initialize(_agent: unknown): void {
    // No host state needed: handlers call @veil/sdk directly.
  },
};

/** Build a fresh plugin instance (same actions; no per-instance state). */
export function createVeilPlugin(): VeilPlugin {
  return {
    name: "veil",
    methods: {},
    actions: [...veilActions],
    initialize(_agent: unknown): void {},
  };
}
