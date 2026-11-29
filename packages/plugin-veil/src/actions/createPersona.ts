// Action 1 — VEIL_CREATE_PERSONA: mint one API agent persona on this
// server (a fresh Ed25519 seed + ShieldedKeypair, derived locally —
// no chain call, no funds moved). Policy caps are part of creation:
// per-payment and daily caps, enforced at the app layer
// ("Prototype — app-layer enforced") by the pay action before any
// chain call. The seed is server-held in this demo and is NEVER
// returned by the handler.
import { z } from "zod";
import { createVeilServerClient } from "@veil/sdk/server";
import { CAP_ENFORCEMENT_LABEL } from "@veil/sdk";
import { registerPersona, personaSummary } from "../registry.js";
import { safeParse } from "./parse.js";
import type { VeilAction } from "../types.js";

export const createPersonaSchema = z.object({
  codename: z
    .string()
    .min(1)
    .max(32)
    .describe("Spy-style codename for the agent persona, e.g. NIGHTINGALE"),
  perTxCapLamports: z
    .number()
    .int()
    .positive()
    .default(5_000_000)
    .describe("Per-payment cap in lamports (default 0.005 SOL)"),
  dailyCapLamports: z
    .number()
    .int()
    .positive()
    .default(10_000_000)
    .describe("Daily cap in lamports (default 0.01 SOL, >= per-payment cap)"),
});

export const createPersonaAction: VeilAction = {
  name: "VEIL_CREATE_PERSONA",
  similes: [
    "create a VEIL persona",
    "mint a private agent identity",
    "make a new shielded persona for an agent",
  ],
  description:
    "Create a VEIL API agent persona: a fresh shielded identity with a spy-style codename and spending caps (per-payment + daily, app-layer enforced). The persona can then pay privately on Solana devnet. Returns the persona id, codename, shielded address and caps — never the seed.",
  examples: [
    [
      {
        input: {
          codename: "NIGHTINGALE",
          perTxCapLamports: 5_000_000,
          dailyCapLamports: 10_000_000,
        },
        output: {
          ok: true,
          personaId: "95085b2c-042b-4069-b8fc-20e1454543de",
          codename: "NIGHTINGALE",
          shieldedSolanaAddress: "4N4vA7wKvCKzJPJuNbDmG3bHsQv6wrmdnDDT3QfzMyZx",
          perTxCapLamports: 5_000_000,
          dailyCapLamports: 10_000_000,
          enforcement: "Prototype — app-layer enforced",
        },
        explanation:
          "A new agent persona is minted locally; nothing touches the chain.",
      },
    ],
  ],
  schema: createPersonaSchema,
  handler: async (_agent, input) => {
    const parsedResult = safeParse(createPersonaSchema, input);
    if (!parsedResult.ok) return parsedResult;
    const parsed = parsedResult.data;
    const client = createVeilServerClient();
    const profile = await client.personas.create({
      name: parsed.codename,
      perTxCapLamports: parsed.perTxCapLamports,
      dailyCapLamports: parsed.dailyCapLamports,
      storage: "server",
    });
    registerPersona(profile);
    return {
      ok: true,
      ...personaSummary(profile),
      enforcement: CAP_ENFORCEMENT_LABEL,
    };
  },
};
