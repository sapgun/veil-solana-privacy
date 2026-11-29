// MCP smoke test for @veil/plugin-veil — talks real JSON-RPC over
// stdio to the built MCP server (dist/mcp-server.js), dryRun only.
//
// Flow: initialize -> notifications/initialized -> tools/list (expect
// exactly the 3 VEIL tools) -> tools/call:
//   1. VEIL_CREATE_PERSONA (expect ok, personaId, no seed)
//   2. VEIL_PRIVATE_PAY 0.01 SOL dryRun (expect ok:false, blocked by cap)
//   3. VEIL_PRIVATE_PAY 0.001 SOL dryRun (expect ok:true, dryRun:true)
//   4. VEIL_PRIVATE_PAY 0.001 SOL dryRun:false (expect REFUSED — the
//      dryRun-only guard; no chain call, no funds moved)
//   5. VEIL_CHECK_RECEIPT dryRun (demo payment 1 tx, expect ok:true,
//      chainChecks notRun)
// Exit 0 = all checks pass, 1 = any failure. No live payments, no
// /api/run, no withdraw.
//
// Usage: node scripts/mcp-smoke.mjs   (from packages/plugin-veil,
// after `npm run build -w @veil/sdk -w @veil/plugin-veil`)
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));
const serverPath = join(dir, "..", "dist", "mcp-server.js");

const REAL_TX =
  "y6WLhMBoUaafmZmYWewTwA4jWVHbDuDB3Fb3AbUc2T5GG7s1o2LmLn7acugzq59a4z82PxSU2LHsE4TdMyVKUaq"; // demo payment 1, devnet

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

const child = spawn(process.execPath, [serverPath], {
  stdio: ["pipe", "pipe", "pipe"],
});

let stdoutBuf = "";
const pending = new Map();
let nextId = 1;
const stderrLines = [];
child.stderr.on("data", (d) => stderrLines.push(String(d)));

function send(method, params) {
  const id = nextId++;
  const msg = JSON.stringify({ jsonrpc: "2.0", id, method, params });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timeout waiting for ${method} (id ${id})`)),
      15000,
    );
    pending.set(id, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
    child.stdin.write(msg + "\n");
  });
}

child.stdout.on("data", (d) => {
  stdoutBuf += String(d);
  let idx;
  while ((idx = stdoutBuf.indexOf("\n")) >= 0) {
    const line = stdoutBuf.slice(0, idx).trim();
    stdoutBuf = stdoutBuf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      console.log(`(non-JSON stdout line ignored: ${line.slice(0, 120)})`);
      continue;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      const resolve = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  }
});

function toolResultText(callRes) {
  const content = callRes?.result?.content;
  if (!Array.isArray(content) || content.length === 0) return null;
  try {
    return JSON.parse(content[0].text);
  } catch {
    return null;
  }
}

let exitCode = 1;
try {
  // --- initialize ---
  const init = await send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "veil-mcp-smoke", version: "0.1.0" },
  });
  check(
    "initialize returned serverInfo veil-mcp",
    init?.result?.serverInfo?.name === "veil-mcp",
    JSON.stringify(init?.result?.serverInfo ?? init).slice(0, 200),
  );
  child.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
      "\n",
  );

  // --- tools/list ---
  const list = await send("tools/list", {});
  const tools = list?.result?.tools ?? [];
  console.log(
    `tools/list: ${tools.map((t) => t.name).join(", ")}`,
  );
  check("tools/list returned exactly 3 tools", tools.length === 3);
  check(
    "tool names are the 3 VEIL actions",
    ["VEIL_CREATE_PERSONA", "VEIL_PRIVATE_PAY", "VEIL_CHECK_RECEIPT"].every(
      (n) => tools.some((t) => t.name === n),
    ),
  );

  // --- 1. create persona ---
  const created = toolResultText(
    await send("tools/call", {
      name: "VEIL_CREATE_PERSONA",
      arguments: {
        codename: "MCPTEST",
        perTxCapLamports: 5_000_000,
        dailyCapLamports: 10_000_000,
      },
    }),
  );
  check(
    "VEIL_CREATE_PERSONA ok, codename MCPTEST, no seed in result",
    created?.ok === true &&
      created?.codename === "MCPTEST" &&
      typeof created?.personaId === "string" &&
      !JSON.stringify(created).includes("seed"),
    JSON.stringify(created)?.slice(0, 200),
  );
  const personaId = created?.personaId;

  // --- 2. over-cap dryRun pay (blocked) ---
  const blockedPay = toolResultText(
    await send("tools/call", {
      name: "VEIL_PRIVATE_PAY",
      arguments: { personaId, amountLamports: 10_000_000, dryRun: true },
    }),
  );
  check(
    "VEIL_PRIVATE_PAY 0.01 SOL dryRun blocked by per-tx cap",
    blockedPay?.ok === false &&
      blockedPay?.blocked === true &&
      /per-payment cap/.test(String(blockedPay?.reason ?? "")),
    JSON.stringify(blockedPay)?.slice(0, 200),
  );

  // --- 3. in-cap dryRun pay (ok) ---
  const dryPay = toolResultText(
    await send("tools/call", {
      name: "VEIL_PRIVATE_PAY",
      arguments: { personaId, amountLamports: 1_000_000, dryRun: true },
    }),
  );
  check(
    "VEIL_PRIVATE_PAY 0.001 SOL dryRun passed policy (dryRun true, no funds moved)",
    dryPay?.ok === true &&
      dryPay?.dryRun === true &&
      dryPay?.amountLamports === 1_000_000 &&
      dryPay?.policyCheck === "passed",
    JSON.stringify(dryPay)?.slice(0, 200),
  );

  // --- 4. live pay attempt (REFUSED by the guard) ---
  const liveAttempt = toolResultText(
    await send("tools/call", {
      name: "VEIL_PRIVATE_PAY",
      arguments: { personaId, amountLamports: 1_000_000, dryRun: false },
    }),
  );
  check(
    "VEIL_PRIVATE_PAY dryRun:false REFUSED by the MCP dryRun-only guard",
    liveAttempt?.ok === false &&
      /dryRun only/.test(String(liveAttempt?.error ?? "")),
    JSON.stringify(liveAttempt)?.slice(0, 200),
  );

  // --- 5. receipt check dryRun ---
  const receipt = toolResultText(
    await send("tools/call", {
      name: "VEIL_CHECK_RECEIPT",
      arguments: {
        signature: REAL_TX,
        priceLamports: 1_000_000,
        claimedAmountLamports: 1_000_000,
        dryRun: true,
      },
    }),
  );
  check(
    "VEIL_CHECK_RECEIPT dryRun verified offline (signature valid, amount == price, chain notRun)",
    receipt?.ok === true &&
      receipt?.dryRun === true &&
      receipt?.signatureFormat === "valid" &&
      receipt?.amountMatchesPrice === true &&
      receipt?.chainChecks === "notRun",
    JSON.stringify(receipt)?.slice(0, 200),
  );
} catch (err) {
  fail++;
  console.log(`FAIL smoke run threw: ${err.message}`);
} finally {
  child.kill("SIGTERM");
  setTimeout(() => child.kill("SIGKILL"), 2000);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (stderrLines.length) {
  console.log("--- server stderr ---");
  console.log(stderrLines.join("").slice(0, 1000));
}
exitCode = fail === 0 ? 0 : 1;
process.exit(exitCode);
