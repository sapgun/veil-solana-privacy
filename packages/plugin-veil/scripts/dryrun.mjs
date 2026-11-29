// dryRun harness for @veil/plugin-veil — calls the three action
// handlers directly (no solana-agent-kit import: the SAK install in
// this environment failed an execution-risk check, so nothing here
// imports, installs, or runs SAK).
//
// Everything below is OFFLINE: persona creation is local keygen,
// policy checks are pure, link/payload signatures are local Ed25519.
// No chain call, no funds moved, no /api/run, no withdraw. The payer
// key is read only to sign the DAILY side of a link record offline
// (same as /api/link-sign does) and is never printed.
//
// Usage: node scripts/dryrun.mjs   (from packages/plugin-veil,
// after `npm run build -w @veil/plugin-veil`)
// Exit 0 = all checks pass, 1 = any failure.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// Load .env.local (repo root) into process.env without printing values.
const envFile = join(root, ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const { veilPlugin } = await import("../dist/index.js");
const sdk = await import("@veil/sdk");
const serverSdk = await import("@veil/sdk/server");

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
const stubAgent = null; // handlers never use the SAK agent instance.
const REAL_TX =
  "y6WLhMBoUaafmZmYWewTwA4jWVHbDuDB3Fb3AbUc2T5GG7s1o2LmLn7acugzq59a4z82PxSU2LHsE4TdMyVKUaq"; // demo payment 1, devnet

// --- 0. Plugin shape (SAK Plugin form, structural) ---
check("plugin name is veil", veilPlugin.name === "veil");
check("plugin has 3 actions", veilPlugin.actions.length === 3);
check(
  "action names are VEIL_CREATE_PERSONA / VEIL_PRIVATE_PAY / VEIL_CHECK_RECEIPT",
  veilPlugin.actions.map((a) => a.name).join(",") ===
    "VEIL_CREATE_PERSONA,VEIL_PRIVATE_PAY,VEIL_CHECK_RECEIPT",
);
check("initialize is a function", typeof veilPlugin.initialize === "function");
// SAK's createLangchainTools gates on schema instanceof ZodObject (zod v3).
const { ZodObject } = await import("zod");
check(
  "all 3 schemas are zod ZodObjects (SAK transformToZodObject gate)",
  veilPlugin.actions.every((a) => a.schema instanceof ZodObject),
);
check(
  "all actions have >=1 example with input/output/explanation",
  veilPlugin.actions.every(
    (a) =>
      a.examples.length > 0 &&
      a.examples[0].length > 0 &&
      typeof a.examples[0][0].input === "object" &&
      typeof a.examples[0][0].output === "object" &&
      typeof a.examples[0][0].explanation === "string",
  ),
);

const [createAction, payAction, receiptAction] = veilPlugin.actions;

// --- 1. Create persona (handler) ---
const created = await createAction.handler(stubAgent, {
  codename: "DRYRUN",
  perTxCapLamports: 5_000_000,
  dailyCapLamports: 10_000_000,
});
check("create persona ok", created.ok === true, JSON.stringify(created));
check("create returns personaId", typeof created.personaId === "string");
check(
  "create never returns the seed",
  !("seedBase64" in created) && !JSON.stringify(created).includes("seed"),
);
check(
  "create labels enforcement app-layer-prototype",
  created.enforcement === "Prototype — app-layer enforced",
);
const personaId = created.personaId;

// --- 2. Private pay dryRun: within caps ---
const payOk = await payAction.handler(stubAgent, {
  personaId,
  amountLamports: 1_000_000,
  dryRun: true,
});
check("pay dryRun 0.001 SOL ok", payOk.ok === true && payOk.dryRun === true, JSON.stringify(payOk));
check("pay dryRun reports policy passed", payOk.policyCheck === "passed");
check("pay dryRun names demo seller", payOk.recipient === "demo seller (shielded)");

// --- 3. Private pay dryRun: over per-tx cap -> blocked, no chain ---
const payBlocked = await payAction.handler(stubAgent, {
  personaId,
  amountLamports: 10_000_000,
  dryRun: true,
});
check(
  "pay dryRun 0.01 SOL blocked over per-tx cap",
  payBlocked.ok === false && payBlocked.blocked === true,
  JSON.stringify(payBlocked),
);
check(
  "block reason names the 0.005 SOL cap",
  typeof payBlocked.reason === "string" && payBlocked.reason.includes("0.005 SOL"),
);

// --- 4. Private pay: unknown persona ---
const payUnknown = await payAction.handler(stubAgent, {
  personaId: "00000000-0000-4000-8000-000000000000",
  amountLamports: 1_000_000,
  dryRun: true,
});
check("pay unknown persona errors", payUnknown.ok === false && typeof payUnknown.error === "string");

// --- 5. Receipt dryRun: real tx sig, claimed == price ---
const receiptOk = await receiptAction.handler(stubAgent, {
  signature: REAL_TX,
  priceLamports: 1_000_000,
  claimedAmountLamports: 1_000_000,
  dryRun: true,
});
check("receipt dryRun ok", receiptOk.ok === true && receiptOk.dryRun === true, JSON.stringify(receiptOk));
check("receipt signature format valid", receiptOk.signatureFormat === "valid");
check("receipt amount matches price", receiptOk.amountMatchesPrice === true);
check("receipt chain checks notRun", receiptOk.chainChecks === "notRun");

// --- 6. Receipt dryRun: tampered signature / wrong amount ---
const badSig = REAL_TX.slice(0, -1) + (REAL_TX.endsWith("q") ? "r" : "q");
const receiptBadSig = await receiptAction.handler(stubAgent, {
  signature: "not-a-real-signature!!!",
  priceLamports: 1_000_000,
  claimedAmountLamports: 1_000_000,
  dryRun: true,
});
check(
  "receipt garbage signature rejected as invalid input",
  receiptBadSig.ok === false && typeof receiptBadSig.error === "string",
);
// Note: base58 has no checksum, so a one-character change to a real
// signature stays 64 bytes and passes the format check — it only
// fails the live chain check (transaction does not exist). That is
// correct dryRun behaviour, not a bug.
const receiptTampered = await receiptAction.handler(stubAgent, {
  signature: badSig,
  priceLamports: 1_000_000,
  claimedAmountLamports: 1_000_000,
  dryRun: true,
});
check(
  "receipt one-char-tampered signature still well-formed (base58 has no checksum)",
  receiptTampered.ok === true && receiptTampered.signatureFormat === "valid",
);
const receiptWrongAmount = await receiptAction.handler(stubAgent, {
  signature: REAL_TX,
  priceLamports: 1_000_000,
  claimedAmountLamports: 2_000_000,
  dryRun: true,
});
check(
  "receipt claimed != price fails",
  receiptWrongAmount.ok === false && receiptWrongAmount.amountMatchesPrice === false,
);

// --- 7. Payload signature offline (persona signs, handler verifies) ---
const profile = await serverSdk.createVeilServerClient().personas.create({
  name: "HARNESS",
  perTxCapLamports: 5_000_000,
  dailyCapLamports: 10_000_000,
  storage: "server",
});
const seller = await serverSdk.sellerShieldedAddress();
const nonce = "dryrun-nonce-001";
const canonical = sdk.canonicalPaymentPayload({
  resourceUrl: "/api/x402/resource",
  amountLamports: 1_000_000n,
  recipientShieldedAddressB64: seller.bytesBase64,
  nonce,
});
const seedBytes = Buffer.from(profile.seedBase64, "base64");
const payloadSig = await sdk.signPaymentPayload(seedBytes, canonical);
const receiptPayload = await receiptAction.handler(stubAgent, {
  signature: REAL_TX,
  priceLamports: 1_000_000,
  personaAddress: profile.shieldedSolanaAddress,
  payloadSignature: payloadSig,
  nonce,
  resourceUrl: "/api/x402/resource",
  dryRun: true,
});
check(
  "receipt payload signature verifies offline",
  receiptPayload.ok === true && receiptPayload.payloadSignatureValid === true,
  JSON.stringify(receiptPayload),
);
const receiptPayloadBad = await receiptAction.handler(stubAgent, {
  signature: REAL_TX,
  priceLamports: 1_000_000,
  personaAddress: profile.shieldedSolanaAddress,
  payloadSignature: payloadSig.slice(0, -2) + "AA",
  nonce,
  resourceUrl: "/api/x402/resource",
  dryRun: true,
});
check(
  "receipt tampered payload signature fails",
  receiptPayloadBad.ok === false && receiptPayloadBad.payloadSignatureValid === false,
);

// --- 8. Link record offline (dual-signed DAILY <-> persona) ---
const payerKey = await serverSdk.loadPayerKey();
const record = sdk.createLinkRecord({
  personaA: sdk.DAILY_VERIFICATION_ADDRESS,
  personaAName: "DAILY",
  personaB: profile.shieldedSolanaAddress,
  personaBName: profile.codename,
  scope: "audit",
  verifier: "self",
  nowMs: Date.now(),
});
const hash = await sdk.recordHash(record);
const sigA = await sdk.signRecordHash(hash, payerKey.secretBytes());
const sigB = await sdk.signRecordHash(hash, seedBytes);
const complete = { ...record, sigA, sigB };
const receiptLink = await receiptAction.handler(stubAgent, {
  signature: REAL_TX,
  priceLamports: 1_000_000,
  claimedAmountLamports: 1_000_000,
  linkRecord: complete,
  dryRun: true,
});
check(
  "receipt dual-signed link record verifies offline",
  receiptLink.ok === true && receiptLink.linkVerified === true,
  JSON.stringify(receiptLink),
);
const receiptLinkBad = await receiptAction.handler(stubAgent, {
  signature: REAL_TX,
  priceLamports: 1_000_000,
  claimedAmountLamports: 1_000_000,
  linkRecord: { ...complete, sigB: complete.sigB.slice(0, -2) + "AA" },
  dryRun: true,
});
check(
  "receipt tampered link record fails",
  receiptLinkBad.ok === false && receiptLinkBad.linkVerified === false,
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
