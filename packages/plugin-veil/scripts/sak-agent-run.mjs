// SAK agent run for @veil/plugin-veil — runs the 3 VEIL actions inside a
// REAL solana-agent-kit 2.0.10 + LangChain (0.3.x) agent loop, dryRun only.
//
// What is REAL here:
//  - solana-agent-kit 2.0.10 installed, imported, SolanaAgentKit constructed
//    (throwaway keypair wallet — never funded, never used by VEIL handlers)
//  - agent.use(veilPlugin) registers the 3 VEIL actions
//  - createLangchainTools(agent, actions) converts them to LangChain tools
//    at runtime (DynamicStructuredTool, zod v3 ZodObject schemas)
//  - createReactAgent (@langchain/langgraph 0.2.x) runs the agent loop;
//    every tool call executes the real VEIL handler (dryRun only — no
//    chain call, no funds moved, no /api/run, no withdraw)
// What is SCRIPTED (no LLM key is provisioned for this step):
//  - the "model" is a deterministic BaseChatModel that reads the tool
//    results and picks the next tool call. It exercises the full agent
//    machinery (tool binding, invocation, observation loop) but does no
//    autonomous LLM reasoning. A real-LLM run is a later step.
//
// Flow: create persona SAKAGENT -> pay 0.01 SOL dryRun (expect BLOCKED
// by the 0.005 SOL per-tx cap) -> pay 0.001 SOL dryRun (expect ok) ->
// check the demo receipt offline (expect ok, chainChecks notRun).
//
// Usage: node scripts/sak-agent-run.mjs   (from packages/plugin-veil,
// after `npm run build -w @veil/sdk -w @veil/plugin-veil`)
// Exit 0 = all 4 agent steps behaved as expected, 1 = any failure.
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

const { SolanaAgentKit, KeypairWallet, createLangchainTools } = await import(
  "solana-agent-kit"
);
const { Keypair } = await import("@solana/web3.js");
const { veilPlugin } = await import("../dist/index.js");
const { createReactAgent } = await import("@langchain/langgraph/prebuilt");
const { BaseChatModel } = await import(
  "@langchain/core/language_models/chat_models"
);
const { AIMessage, HumanMessage } = await import("@langchain/core/messages");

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
console.log(`zod: ${pkgVersion("zod")}`);
console.log(`@solana/web3.js: ${pkgVersion("@solana/web3.js")}`);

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
console.log(`registered actions: ${agent.actions.map((a) => a.name).join(", ")}`);

// --- 2. createLangchainTools runtime conversion ---
const tools = createLangchainTools(agent, veilPlugin.actions);
console.log("--- createLangchainTools ---");
check("converted 3 LangChain tools", tools.length === 3);
const toolByAction = {};
for (const t of tools) {
  console.log(
    `tool: ${t.name} | schema=${t.schema?._def?.typeName ?? "?"} | desc=${String(t.description).slice(0, 60)}...`,
  );
  toolByAction[t.name] = t;
}
check(
  "tool names match action names",
  ["VEIL_CREATE_PERSONA", "VEIL_PRIVATE_PAY", "VEIL_CHECK_RECEIPT"].every(
    (n) => toolByAction[n] !== undefined,
  ),
);
check(
  "all tool schemas are zod ZodObjects",
  tools.every((t) => t.schema?._def?.typeName === "ZodObject"),
);

// --- 3. Scripted model: picks the next tool call from the tool results ---
// Stateless: personaId is re-parsed from the ToolMessages each turn.
class ScriptedVeilModel extends BaseChatModel {
  _llmType() {
    return "scripted-veil-model";
  }
  _combineLLMOutput() {
    return {};
  }
  // BaseChatModel in @langchain/core 0.3.x declares bindTools as
  // OPTIONAL and does not implement it — concrete models do. The
  // agent loop (createReactAgent) requires it, so bind the tools as
  // call options; _generate ignores them and decides from the
  // message history (the tools are still the real VEIL tools).
  bindTools(tools, kwargs) {
    return this.bind({ tools, ...kwargs });
  }
  async _generate(messages) {
    const toolMsgs = messages.filter((m) => m._getType() === "tool");
    const step = toolMsgs.length;
    const call = (name, args) =>
      new AIMessage({
        content: "",
        tool_calls: [{ id: `call_${step + 1}`, name, args, type: "tool_call" }],
      });
    const gen = (message) => ({ generations: [{ text: "", message }] });
    if (step === 0) {
      return gen(
        call("VEIL_CREATE_PERSONA", {
          codename: "SAKAGENT",
          perTxCapLamports: 5_000_000,
          dailyCapLamports: 10_000_000,
        }),
      );
    }
    // Re-parse the persona id from the create-persona tool result.
    let personaId;
    for (const m of toolMsgs) {
      try {
        const parsed = JSON.parse(String(m.content));
        if (parsed.personaId) personaId = parsed.personaId;
      } catch {
        // not JSON — ignore
      }
    }
    if (step === 1) {
      return gen(
        call("VEIL_PRIVATE_PAY", {
          personaId,
          amountLamports: 10_000_000,
          dryRun: true,
        }),
      );
    }
    if (step === 2) {
      return gen(
        call("VEIL_PRIVATE_PAY", {
          personaId,
          amountLamports: 1_000_000,
          dryRun: true,
        }),
      );
    }
    if (step === 3) {
      return gen(
        call("VEIL_CHECK_RECEIPT", {
          signature: REAL_TX,
          priceLamports: 1_000_000,
          claimedAmountLamports: 1_000_000,
          dryRun: true,
        }),
      );
    }
    return gen(
      new AIMessage({
        content:
          "Done: persona created, over-cap payment blocked, 0.001 SOL dry-run payment validated, demo receipt verified offline.",
      }),
    );
  }
}

// --- 4. Run the LangChain agent loop ---
console.log("--- agent run ---");
const reactAgent = createReactAgent({
  llm: new ScriptedVeilModel({}),
  tools,
});
const result = await reactAgent.invoke({
  messages: [
    new HumanMessage(
      "Create a VEIL persona codenamed SAKAGENT, then try to pay 0.01 SOL " +
        "(dry run), then pay 0.001 SOL (dry run), then verify the demo " +
        "receipt offline.",
    ),
  ],
});

const trace = result.messages ?? [];
console.log("--- message trace ---");
const toolResults = [];
for (const m of trace) {
  const type = m._getType();
  if (type === "ai" && m.tool_calls?.length) {
    for (const c of m.tool_calls) {
      console.log(`AI -> tool ${c.name} args=${JSON.stringify(c.args)}`);
    }
  } else if (type === "tool") {
    console.log(`tool result: ${String(m.content).slice(0, 400)}`);
    try {
      toolResults.push(JSON.parse(String(m.content)));
    } catch {
      toolResults.push(null);
    }
  } else if (type === "ai") {
    console.log(`AI final: ${String(m.content).slice(0, 200)}`);
  }
}

// --- 5. Assertions on what the agent actually did ---
check("agent made exactly 4 tool calls", toolResults.length === 4);
const [created, blockedPay, dryPay, receipt] = toolResults;
check(
  "step 1: persona created (ok, codename SAKAGENT, no seed in result)",
  created?.ok === true &&
    created?.codename === "SAKAGENT" &&
    !("seed" in (created ?? {})) &&
    !JSON.stringify(created ?? {}).includes("seed"),
  JSON.stringify(created)?.slice(0, 200),
);
check(
  "step 2: 0.01 SOL dryRun blocked by per-tx cap (nothing on chain)",
  blockedPay?.ok === false &&
    blockedPay?.blocked === true &&
    /per-payment cap/.test(String(blockedPay?.reason ?? "")),
  JSON.stringify(blockedPay)?.slice(0, 200),
);
check(
  "step 3: 0.001 SOL dryRun passed policy (dryRun true, no funds moved)",
  dryPay?.ok === true &&
    dryPay?.dryRun === true &&
    dryPay?.amountLamports === 1_000_000 &&
    dryPay?.policyCheck === "passed",
  JSON.stringify(dryPay)?.slice(0, 200),
);
check(
  "step 4: receipt verified offline (signature valid, amount == price, chain notRun)",
  receipt?.ok === true &&
    receipt?.dryRun === true &&
    receipt?.signatureFormat === "valid" &&
    receipt?.amountMatchesPrice === true &&
    receipt?.chainChecks === "notRun",
  JSON.stringify(receipt)?.slice(0, 200),
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
