// SAK agent LIVE run for @veil/plugin-veil — exactly ONE live 0.001 SOL
// payment inside a REAL solana-agent-kit 2.0.10 + LangChain (0.3.x) agent
// loop, then a live receipt check.
//
// USER APPROVAL: one live payment of 0.001 SOL, 2026-11-29 23:42 KST.
// Scope is exactly one VEIL_PRIVATE_PAY with dryRun:false. A second
// live call is forbidden; if the live call fails, the run stops and
// reports the failure — no retry.
//
// Flow: create persona SAKAGENT-LIVE -> sign the x402 payment payload
// (same shape as the browser client: canonical payload over
// /api/x402/resource + 1,000,000 lamports + seller bytes + fresh nonce,
// signed with the registry-held persona seed) -> pay 0.001 SOL LIVE
// (exactly once) -> VEIL_CHECK_RECEIPT dryRun:false with the tx
// signature + personaAddress + payloadSignature + nonce.
//
// The payload signature is computed inside this script (the model step
// after persona creation) because the plugin's live pay handler does
// not sign a payload — it only executes the Rings transfer. The
// signature proves the persona authorized THIS payment; the tx
// signature itself is not part of the signed payload, so signing
// before the transfer mirrors the browser client flow.
//
// Usage: node scripts/sak-agent-live-run.mjs   (from packages/plugin-veil,
// after `npm run build -w @veil/sdk` then `npm run build -w @veil/plugin-veil`)
// Exit 0 = live payment landed and live receipt verified, 1 = any failure.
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
const { getPersona } = await import("../dist/registry.js");
const {
  canonicalPaymentPayload,
  randomNonce,
  signPaymentPayload,
} = await import("@veil/sdk");
const { sellerShieldedAddress } = await import("@veil/sdk/server");
const { createReactAgent } = await import("@langchain/langgraph/prebuilt");
const { BaseChatModel } = await import(
  "@langchain/core/language_models/chat_models"
);
const { AIMessage, HumanMessage } = await import("@langchain/core/messages");

const LIVE_AMOUNT_LAMPORTS = 1_000_000; // 0.001 SOL — the approved amount, exactly once
const RESOURCE_URL = "/api/x402/resource";

// Presented-payment values, computed once after persona creation and
// reused for the live receipt check. Filled by the model at step 1.
let presented = null;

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

function pkgVersion(name) {
  try {
    return JSON.parse(
      readFileSync(join(root, "node_modules", name, "package.json"), "utf8"),
    ).version;
  } catch {
    return "unknown";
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

// --- 2. createLangchainTools runtime conversion ---
const tools = createLangchainTools(agent, veilPlugin.actions);
check("converted 3 LangChain tools", tools.length === 3);
const toolByAction = {};
for (const t of tools) toolByAction[t.name] = t;
check(
  "tool names match action names",
  ["VEIL_CREATE_PERSONA", "VEIL_PRIVATE_PAY", "VEIL_CHECK_RECEIPT"].every(
    (n) => toolByAction[n] !== undefined,
  ),
);

// --- 3. Scripted model: one live payment, then a live receipt check ---
// Stateless except `presented`, filled once at step 1. NO retry: if the
// live pay fails, the model ends with a failure message and the run
// stops — a second attempt needs a new user approval.
class ScriptedLiveModel extends BaseChatModel {
  _llmType() {
    return "scripted-live-model";
  }
  _combineLLMOutput() {
    return {};
  }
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
    const final = (content) => gen(new AIMessage({ content }));
    if (step === 0) {
      return gen(
        call("VEIL_CREATE_PERSONA", {
          codename: "SAKAGENT-LIVE",
          perTxCapLamports: 5_000_000,
          dailyCapLamports: 10_000_000,
        }),
      );
    }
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
      // Sign the x402 payment payload BEFORE the transfer, mirroring
      // the browser client: the persona authorizes this exact payment
      // (resource + amount + seller + fresh nonce). The seed is the
      // registry-held server key for this custodial demo.
      const profile = getPersona(personaId);
      if (!profile || !profile.seedBase64) {
        return final(
          "Live run aborted before any payment: no seed for the created persona.",
        );
      }
      const seed = Buffer.from(profile.seedBase64, "base64");
      if (seed.length !== 32) {
        return final(
          "Live run aborted before any payment: persona seed is not 32 bytes.",
        );
      }
      const seller = await sellerShieldedAddress();
      const nonce = randomNonce();
      const canonical = canonicalPaymentPayload({
        resourceUrl: RESOURCE_URL,
        amountLamports: LIVE_AMOUNT_LAMPORTS,
        recipientShieldedAddressB64: seller.bytesBase64,
        nonce,
      });
      const payloadSignature = await signPaymentPayload(seed, canonical);
      presented = {
        personaAddress: profile.shieldedSolanaAddress,
        payloadSignature,
        nonce,
      };
      // THE one live payment. Amount is hard-checked: anything other
      // than the approved 0.001 SOL must never be sent.
      if (LIVE_AMOUNT_LAMPORTS !== 1_000_000) {
        return final("Live run aborted: approved amount mismatch.");
      }
      return gen(
        call("VEIL_PRIVATE_PAY", {
          personaId,
          amountLamports: LIVE_AMOUNT_LAMPORTS,
          dryRun: false,
        }),
      );
    }
    if (step === 2) {
      // The live pay result decides: failure -> stop, no retry.
      let payResult = null;
      try {
        payResult = JSON.parse(String(toolMsgs[toolMsgs.length - 1].content));
      } catch {
        // unparseable — treat as failure
      }
      if (!payResult || payResult.ok !== true || payResult.dryRun !== false) {
        return final(
          `Live payment did not land — stopping with no retry. Result: ${String(toolMsgs[toolMsgs.length - 1].content).slice(0, 300)}`,
        );
      }
      return gen(
        call("VEIL_CHECK_RECEIPT", {
          signature: payResult.signature,
          priceLamports: LIVE_AMOUNT_LAMPORTS,
          personaAddress: presented.personaAddress,
          payloadSignature: presented.payloadSignature,
          nonce: presented.nonce,
          resourceUrl: RESOURCE_URL,
          dryRun: false,
        }),
      );
    }
    return final(
      "Done: persona created, one live 0.001 SOL payment sent, live receipt check ran.",
    );
  }
}

// --- 4. Run the LangChain agent loop ---
console.log("--- agent run (LIVE: exactly one 0.001 SOL payment) ---");
const reactAgent = createReactAgent({
  llm: new ScriptedLiveModel({}),
  tools,
});
const result = await reactAgent.invoke({
  messages: [
    new HumanMessage(
      "Create a VEIL persona codenamed SAKAGENT-LIVE, then pay 0.001 SOL " +
        "LIVE (dryRun false, exactly once), then verify the receipt LIVE.",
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
      const args =
        c.name === "VEIL_CHECK_RECEIPT"
          ? { ...c.args, payloadSignature: "<redacted for log>" }
          : c.args;
      console.log(`AI -> tool ${c.name} args=${JSON.stringify(args)}`);
    }
  } else if (type === "tool") {
    console.log(`tool result: ${String(m.content).slice(0, 400)}`);
    try {
      toolResults.push(JSON.parse(String(m.content)));
    } catch {
      toolResults.push(null);
    }
  } else if (type === "ai") {
    console.log(`AI final: ${String(m.content).slice(0, 300)}`);
  }
}

// --- 5. Assertions on what the agent actually did ---
check("agent made exactly 3 tool calls", toolResults.length === 3);
const [created, livePay, liveReceipt] = toolResults;
check(
  "step 1: persona created (ok, codename SAKAGENT-LIVE, no seed in result)",
  created?.ok === true &&
    created?.codename === "SAKAGENT-LIVE" &&
    !JSON.stringify(created ?? {}).includes("seed"),
  JSON.stringify(created)?.slice(0, 200),
);
check(
  "step 2: exactly one live payment, 0.001 SOL, signature present",
  livePay?.ok === true &&
    livePay?.dryRun === false &&
    livePay?.amountLamports === LIVE_AMOUNT_LAMPORTS &&
    typeof livePay?.signature === "string" &&
    livePay.signature.length >= 80,
  JSON.stringify(livePay)?.slice(0, 300),
);
check(
  "step 3: live receipt verified (seller decrypted exactly 0.001 SOL)",
  liveReceipt?.ok === true &&
    liveReceipt?.dryRun === false &&
    liveReceipt?.decryptedAmountLamports === String(LIVE_AMOUNT_LAMPORTS) &&
    liveReceipt?.amountMatchesPrice === true,
  JSON.stringify(liveReceipt)?.slice(0, 300),
);

// --- 6. Values the report needs (printed, not logged elsewhere) ---
console.log("--- live payment presented values ---");
console.log(`personaAddress: ${presented?.personaAddress ?? "MISSING"}`);
console.log(`payloadSignature: ${presented?.payloadSignature ?? "MISSING"}`);
console.log(`nonce: ${presented?.nonce ?? "MISSING"}`);
console.log(`tx signature: ${livePay?.signature ?? "MISSING"}`);
console.log(`tx slot: ${livePay?.slot ?? "MISSING"}`);
if (created?.personaId) {
  const profile = getPersona(created.personaId);
  if (profile) {
    const { seedBase64: _seed, ...publicProfile } = profile;
    console.log(
      `persona after run: ${JSON.stringify(publicProfile).slice(0, 500)}`,
    );
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
