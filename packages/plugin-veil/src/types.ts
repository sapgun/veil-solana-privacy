// @veil/plugin-veil — structural types for the solana-agent-kit (SAK)
// Action / Plugin surface.
//
// These are written from SAK 2.0.10's PUBLISHED type declarations
// (solana-agent-kit/dist/index.d.ts: Action, ActionExample, Plugin,
// SolanaAgentKit), not copied from its source. The package does NOT
// import solana-agent-kit at build time: the SAK install in this
// environment failed an execution-risk check, so the package declares
// solana-agent-kit as a peerDependency and these local types stand in
// for it. At runtime the host passes its real SolanaAgentKit instance
// to the handlers; the handlers never use it (they call @veil/sdk),
// so the structural match is all that matters.
//
// What SAK does with these, for reference (read from its published
// bundle, not executed): agent.use(plugin) registers plugin.actions;
// createLangchainTools(agent, actions) wraps each action with
// tool() from @langchain/core/tools, requiring schema to be a
// ZodObject and reading examples[0].input/output/explanation for the
// description. Handler results are JSON-stringified.
import type { z } from "zod";

/** One example run, shown to the model in the tool description. */
export interface VeilActionExample {
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  explanation: string;
}

/**
 * SAK Action shape. The handler receives the host's SolanaAgentKit
 * instance (unused here — VEIL calls go through @veil/sdk) and the
 * validated input, and returns a plain JSON object.
 */
export interface VeilAction {
  name: string;
  similes: string[];
  description: string;
  examples: VeilActionExample[][];
  schema: z.ZodTypeAny;
  handler: (
    agent: unknown,
    input: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
}

/** SAK Plugin shape: a named bag of methods + actions. */
export interface VeilPlugin {
  name: string;
  methods: Record<string, unknown>;
  actions: VeilAction[];
  initialize(agent: unknown): void;
}
