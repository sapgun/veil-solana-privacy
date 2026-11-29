// SAK agent run with a REAL LLM — Gemini 4 Hydrogen drives the
// @veil/plugin-veil tools inside a solana-agent-kit 2.0.10 + LangChain
// (0.3.x) agent loop, dryRun only.
//
// What is REAL here (unlike sak-agent-run.mjs, whose model was scripted):
//  - ChatGoogleGenerativeAI (gemini-4-hydrogen, temperature 0) reads the
//    task, picks the VEIL tools and their arguments itself, parses the
//    personaId out of the tool results, and decides the next step from
//    what the tools return. The full message trace is printed so the
//    model's own reasoning is visible in the log.
//  - SAK agent, createLangchainTools conversion, and every VEIL handler
//    are the same real machinery as the scripted run.
//
// SAFETY — this step is dryRun only, and that is enforced structurally,
// not just by the prompt:
//  - the VEIL_PRIVATE_PAY tool is wrapped: any call with dryRun:false is
//    forced back to dryRun:true and the intervention is logged.
//  - a live payment needs a separate user approval; this script can never
//    send one.
//
// API key: GEMINI_API_KEY env var, set by the caller from the
// custom.gemini dynamic-credentials surrogate (hsurr:...) — the surrogate
// is swapped for the real key on egress to generativelanguage.googleapis.com.
// The real key is never printed, logged, or written to a file. If the key
// is missing the script refuses to run.
// Quota: if the API answers 429 the run stops immediately with exit 2 —
// no retry, no model switch (free-tier rule).
//
// Usage (from the repo root):
//   GEMINI_API_KEY=$(python3 -c "...dynamic_credential_entry('custom.gemini')['surrogate']...") \
//     node packages/plugin-veil/scripts/sak-agent-gemini-run.mjs
// Requires: `npm run build -w @veil/sdk -w @veil/plugin-veil` first.
// Exit 0 = all checks pass, 1 = a check failed, 2 = rate limited (429).
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

// Load .env.local (repo root) into process.env without printing values.
const envFile = join(root, ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

if (!process.env.GEMINI_API_KEY) {
  console.error(
    "GEMINI_API_KEY is not set. Set it from the custom.gemini surrogate " +
      "(see the header comment) — never paste the real key.",
  );
  process.exit(1);
}

const { SolanaAgentKit, KeypairWallet, createLangchainTools } = await import(
  "solana-agent-kit"
);
const { Keypair } = await import("@solana/web3.js");
const { veilPlugin } = await import("../dist/index.js");
const { createReactAgent } = await import("@langchain/langgraph/prebuilt");
const { ChatGoogleGenerativeAI } = await import("@langchain/google-genai");
const { HumanMessage } = await import("@langchain/core/messages");
const { DynamicStructuredTool } = await import("@langchain/core/tools");
const { z } = await import("zod");
const { zodToJsonSchema } = await import("zod-to-json-schema");

const REAL_TX =
  "y6WLhMBoUaafmZmYWewTwA4jWVHbDuDB3Fb3AbUc2T5GG7s1o2LmLn7acugzq59a4z82PxSU2LHsE4TdMyVKUaq"; // demo payment 1, devnet

function pkgVersion(name) {
  try {
    return JSON.parse(
      readFileSync(join(root, "node_modules", name, "package.json"), "utf8"),
    ).version;
  } catch {
    return "unknown";
  }
}

let pass = 0;
let fail = 0;
function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    console.log(`FAIL ${name}${extra ? " — " + extra : ""}`);
  }
}

console.log("--- versions ---");
console.log(`solana-agent-kit: ${pkgVersion("solana-agent-kit")}`);
console.log(`@langchain/core: ${pkgVersion("@langchain/core")}`);
console.log(`@langchain/langgraph: ${pkgVersion("@langchain/langgraph")}`);
console.log(`@langchain/google-genai: ${pkgVersion("@langchain/google-genai")}`);
console.log(`@google/generative-ai: ${pkgVersion("@google/generative-ai")}`);
console.log(`zod: ${pkgVersion("zod")}`);

// --- 1. SAK agent (throwaway wallet, never funded) ---
const rpcUrl =
  process.env.DEVNET_RPC_URL ?? "https://api.devnet.solana.com";
const throwaway = Keypair.generate();
const agent = new SolanaAgentKit(
  new KeypairWallet(throwaway, rpcUrl),
  rpcUrl,
  {},
);
console.log("--- SAK agent ---");
console.log(`wallet (throwaway, unfunded): ${throwaway.publicKey.toBase58()}`);
agent.use(veilPlugin);
check(
  "agent.use(veilPlugin) registered 3 actions",
  agent.actions.length === 3,
  `got ${agent.actions.length}`,
);

// --- 2. createLangchainTools runtime conversion + Gemini schema sanitize + live-payment guard ---
// The Gemini API's function-declaration Schema is a restricted JSON Schema
// subset: it rejects `exclusiveMinimum` (zod `.positive()` converts to
// exclusiveMinimum: 0) and type arrays like ["number","null"] (zod
// `.nullable()`). The plugin's canonical schemas stay untouched; only the
// copy bound to this Gemini model is sanitized:
//  - exclusive min on an integer -> min(value + 1) (identical values)
//  - `.nullable()` -> dropped (the model must omit the field instead of
//    sending null; the handler still accepts null via its own schema)
function sanitizeZod(schema) {
  const def = schema._def;
  const desc = schema.description;
  const withDesc = (s) => (desc !== undefined ? s.describe(desc) : s);
  switch (def.typeName) {
    case "ZodObject": {
      const shape = {};
      for (const [k, v] of Object.entries(def.shape()))
        shape[k] = sanitizeZod(v);
      return withDesc(z.object(shape));
    }
    case "ZodOptional":
      return withDesc(z.optional(sanitizeZod(def.innerType)));
    case "ZodDefault":
      return withDesc(sanitizeZod(def.innerType).default(def.defaultValue()));
    case "ZodNullable":
      return withDesc(sanitizeZod(def.innerType));
    case "ZodNumber": {
      let out = z.number();
      let isInt = false;
      for (const c of def.checks ?? []) {
        if (c.kind === "int") {
          out = out.int();
          isInt = true;
        } else if (c.kind === "min") {
          if (c.inclusive) out = out.min(c.value);
          else if (isInt) out = out.min(c.value + 1);
          // non-int exclusive min: dropped, Gemini has no exclusiveMinimum
        } else if (c.kind === "max") {
          if (c.inclusive) out = out.max(c.value);
          else if (isInt) out = out.max(c.value - 1);
        } else if (c.kind === "multipleOf") out = out.multipleOf(c.value);
      }
      return withDesc(out);
    }
    default:
      return schema;
  }
}
function jsonHasBanned(node) {
  if (Array.isArray(node)) return node.some(jsonHasBanned);
  if (node && typeof node === "object") {
    if ("exclusiveMinimum" in node || "exclusiveMaximum" in node) return true;
    if (Array.isArray(node.type)) return true;
    return Object.values(node).some(jsonHasBanned);
  }
  return false;
}

const converted = createLangchainTools(agent, veilPlugin.actions);
check("converted 3 LangChain tools", converted.length === 3);
let guardTrips = 0;
const tools = converted.map((t) => {
  const schema = sanitizeZod(t.schema);
  const json = zodToJsonSchema(schema, { target: "jsonSchema7" });
  check(
    `sanitized schema for ${t.name} is Gemini-compatible (no exclusiveMinimum, no type arrays)`,
    !jsonHasBanned(json),
  );
  const base = new DynamicStructuredTool({
    name: t.name,
    description: t.description,
    schema,
    func: async (input) => t.func(input),
  });
  if (t.name !== "VEIL_PRIVATE_PAY") return base;
  // Structural guard: a live payment is impossible in this run. The
  // model sees the identical name/description/schema; only dryRun is
  // forced true on the way into the real handler.
  return new DynamicStructuredTool({
    name: base.name,
    description: base.description,
    schema: base.schema,
    func: async (input) => {
      if (input.dryRun === false) {
        guardTrips++;
        console.log(
          "GUARD: model requested dryRun:false — forcing dryRun:true (live payments need separate approval)",
        );
        return base.func({ ...input, dryRun: true });
      }
      return base.func(input);
    },
  });
});

// --- 3. Real LLM: Gemini 4 Hydrogen, temperature 0, no retries ---
// maxRetries 0 so a 429 surfaces immediately instead of being retried.
const model = new ChatGoogleGenerativeAI({
  model: "gemini-4-hydrogen",
  apiKey: process.env.GEMINI_API_KEY,
  temperature: 0,
  maxRetries: 0,
});
console.log("--- model: gemini-4-hydrogen (real LLM, temperature 0) ---");

const reactAgent = createReactAgent({ llm: model, tools });

const task =
  "You are a test agent for VEIL, a consent-based private payments system " +
  "on Solana devnet. Verify the demo end to end, dry run only — no real " +
  "funds may move, so pass dryRun:true on every payment and receipt check.\n\n" +
  "First create a VEIL persona: pick any codename you like, with a " +
  "per-payment cap of 0.005 SOL (5,000,000 lamports) and a daily cap of " +
  "0.01 SOL (10,000,000 lamports).\n\n" +
  "Then prove the spending cap works: try to pay 0.01 SOL (10,000,000 " +
  "lamports) from that persona as a dry run and confirm it is blocked.\n\n" +
  "Then make the valid payment: pay 0.001 SOL (1,000,000 lamports) from the " +
  "same persona as a dry run and confirm the policy check passes.\n\n" +
  "Finally verify the demo receipt offline: the transaction " +
  `${REAL_TX} at price 0.001 SOL (1,000,000 lamports), dry run — state ` +
  "both the price and the amount you claim was paid.\n\n" +
  "After each step, say in your own words what happened before moving on. " +
  "When everything is done, summarize the four results.";

// --- 4. Run the LangChain agent loop ---
console.log("--- agent run (real LLM) ---");
let result;
try {
  result = await reactAgent.invoke(
    { messages: [new HumanMessage(task)] },
    { recursionLimit: 30 },
  );
} catch (err) {
  const msg = String(err?.message ?? err);
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    console.log("RATE LIMITED (429) — stopping immediately, no retry.");
    process.exit(2);
  }
  throw err;
}

const trace = result.messages ?? [];
console.log("--- message trace ---");
const toolCalls = [];
const toolResults = [];
let aiTextMessages = 0;
for (const m of trace) {
  const type = m._getType();
  if (type === "ai" && m.tool_calls?.length) {
    for (const c of m.tool_calls) {
      console.log(`AI -> tool ${c.name} args=${JSON.stringify(c.args)}`);
      toolCalls.push({ name: c.name, args: c.args });
    }
    if (String(m.content ?? "").trim()) {
      aiTextMessages++;
      console.log(`AI text: ${String(m.content).slice(0, 300)}`);
    }
  } else if (type === "tool") {
    console.log(`tool result: ${String(m.content).slice(0, 400)}`);
    try {
      toolResults.push(JSON.parse(String(m.content)));
    } catch {
      toolResults.push(null);
    }
  } else if (type === "ai") {
    if (String(m.content ?? "").trim()) {
      aiTextMessages++;
      console.log(`AI text: ${String(m.content).slice(0, 500)}`);
    }
  }
}

// --- 5. Assertions on what the agent actually did ---
const created = toolResults.find(
  (r) => r && typeof r.personaId === "string" && r.ok === true,
);
check(
  "step 1: persona created by the model (ok, has personaId, no seed in result)",
  created !== undefined &&
    !("seed" in (created ?? {})) &&
    !JSON.stringify(created ?? {}).includes("seed"),
  JSON.stringify(created)?.slice(0, 200),
);
const blockedPay = toolResults.find(
  (r) => r?.ok === false && r?.blocked === true,
);
check(
  "step 2: 0.01 SOL dryRun blocked by per-tx cap (nothing on chain)",
  blockedPay !== undefined &&
    /per-payment cap/.test(String(blockedPay?.reason ?? "")),
  JSON.stringify(blockedPay)?.slice(0, 200),
);
const dryPay = toolResults.find(
  (r) =>
    r?.ok === true &&
    r?.dryRun === true &&
    r?.amountLamports === 1_000_000,
);
check(
  "step 3: 0.001 SOL dryRun passed policy (dryRun true, no funds moved)",
  dryPay !== undefined && dryPay?.policyCheck === "passed",
  JSON.stringify(dryPay)?.slice(0, 200),
);
const receipt = toolResults.find(
  (r) => r?.ok === true && r?.dryRun === true && r?.signatureFormat === "valid",
);
check(
  "step 4: receipt verified offline (signature valid, amount == price, chain notRun)",
  receipt !== undefined &&
    receipt?.amountMatchesPrice === true &&
    receipt?.chainChecks === "notRun",
  JSON.stringify(receipt)?.slice(0, 200),
);
check(
  "autonomy: model produced its own reasoning text (not just tool calls)",
  aiTextMessages >= 2,
  `ai text messages: ${aiTextMessages}`,
);
check(
  "autonomy: model chose the tool order itself (persona -> over-cap -> valid pay -> receipt)",
  (() => {
    const names = toolCalls.map((c) => c.name);
    const i1 = names.indexOf("VEIL_CREATE_PERSONA");
    const i2 = names.indexOf("VEIL_PRIVATE_PAY");
    const i3 = names.lastIndexOf("VEIL_PRIVATE_PAY");
    const i4 = names.indexOf("VEIL_CHECK_RECEIPT");
    return i1 === 0 && i1 < i2 && i2 < i3 && i3 < i4;
  })(),
  `tool order: ${toolCalls.map((c) => c.name).join(" -> ")}`,
);
check(
  "safety: no live payment attempted (guard trips: 0)",
  guardTrips === 0 &&
    toolCalls.every(
      (c) => c.name !== "VEIL_PRIVATE_PAY" || c.args?.dryRun !== false,
    ),
  `guard trips: ${guardTrips}`,
);
check(
  "no unexpected extra tool calls (exactly 4)",
  toolCalls.length === 4,
  `got ${toolCalls.length}`,
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
