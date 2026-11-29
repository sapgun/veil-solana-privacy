// Wallet harness for @veil/sdk/browser — WalletAdapterSigner + wallet
// paths, verified against a MOCK Wallet Standard wallet (a real noble
// Ed25519 keypair behind the standard feature shapes). No browser, no
// real wallet, no chain, no funds move.
//
// What this proves:
// - the adapter wraps a Wallet Standard wallet as a VeilSigner and the
//   signatures it returns verify against the wallet's public key
// - a wallet that modifies the signed message (or returns a bad
//   signature) is caught loudly instead of producing a record that
//   fails verification later
// - the kit TransactionSigner bridge signs real compiled messages
// - a wallet-signed link record verifies (DAILY side = wallet address)
// - a wallet-signed x402 payload verifies (server-side check, local)
// - the policy check runs BEFORE any wallet signing in fetchWithVeilPayment,
//   and a wallet-signed payment presents the wallet address
//
// What it does NOT prove: a real Phantom/Solflare/Backpack install
// accepting these calls. That needs a phone with a wallet installed.
// Run: node packages/veil-sdk/scripts/wallet-harness.mjs (after
// `npm run build -w @veil/sdk`). Exit 0 = all pass.
import { getPublicKeyAsync, signAsync, verifyAsync } from "@noble/ed25519";
import {
  appendTransactionMessageInstruction,
  compileTransactionMessage,
  createTransactionMessage,
  getCompiledTransactionMessageEncoder,
  partiallySignTransactionMessageWithSigners,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import {
  base58Encode,
  canonicalPaymentPayload,
  canSpend,
  createLinkRecord,
  recordHash,
  signPaymentPayloadWithSigner,
  signRecordHash,
  signRecordHashWithSigner,
  verifyLinkRecord,
  verifyPaymentPayload,
} from "../dist/index.js";
import {
  connectWallet,
  disconnectWallet,
  getRegisteredWallets,
  supportsVeilWallet,
  walletAdapterSigner,
  WALLET_LINK_NOTE,
} from "../dist/browser/index.js";
import { fetchWithVeilPayment } from "../dist/browser/x402.js";

let passed = 0;
let failed = 0;
const results = [];
async function check(name, fn) {
  try {
    await fn();
    passed++;
    results.push(`PASS ${name}`);
  } catch (err) {
    failed++;
    results.push(`FAIL ${name}: ${(err && err.message) || err}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}
function b64encode(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function b64decode(input) {
  const s = atob(input);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// --- mock Wallet Standard wallet ---------------------------------------
const WALLET_SEED = new Uint8Array(32).fill(7);
const WALLET_PUBKEY = await getPublicKeyAsync(WALLET_SEED);
const WALLET_ADDRESS = base58Encode(WALLET_PUBKEY);
const DEVICE_SEED = new Uint8Array(32).fill(9);
const DEVICE_PUBKEY = await getPublicKeyAsync(DEVICE_SEED);
const DEVICE_ADDRESS = base58Encode(DEVICE_PUBKEY);

const walletAccount = {
  address: WALLET_ADDRESS,
  publicKey: WALLET_PUBKEY,
  chains: ["solana:devnet"],
  features: ["solana:signMessage", "solana:signTransaction"],
};

function makeMockWallet({ tamper = null, refuseConnect = false } = {}) {
  let disconnectCalled = false;
  const wallet = {
    name: "MockPhantom",
    icon: "",
    version: "1.0.0",
    chains: ["solana:devnet"],
    accounts: [walletAccount],
    features: {
      "standard:connect": {
        version: "1.0.0",
        connect: async () => {
          if (refuseConnect) throw new Error("User rejected the request.");
          return { accounts: [walletAccount] };
        },
      },
      "standard:disconnect": {
        version: "1.0.0",
        disconnect: async () => {
          disconnectCalled = true;
        },
      },
      "solana:signMessage": {
        version: "1.0.0",
        signMessage: async ({ message }) => {
          if (tamper === "prefix") {
            const prefixed = new Uint8Array(message.length + 1);
            prefixed[0] = 0xff;
            prefixed.set(message, 1);
            return [
              {
                signedMessage: prefixed,
                signature: await signAsync(prefixed, WALLET_SEED),
              },
            ];
          }
          if (tamper === "bad-sig") {
            return [{ signedMessage: message, signature: new Uint8Array(64) }];
          }
          return [
            { signedMessage: message, signature: await signAsync(message, WALLET_SEED) },
          ];
        },
      },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signTransaction: async ({ transaction }) => {
          // Wire tx: [count][signatures][message]. Sign the message bytes.
          const message = transaction.slice(1 + 64);
          const signature = await signAsync(message, WALLET_SEED);
          const signed = new Uint8Array(1 + 64 + message.length);
          signed[0] = 1;
          signed.set(signature, 1);
          signed.set(message, 1 + 64);
          return [{ signedTransaction: signed }];
        },
      },
    },
    wasDisconnectCalled: () => disconnectCalled,
  };
  return wallet;
}

// --- tests ---------------------------------------------------------------
await check("getRegisteredWallets() returns [] in Node without crashing", () => {
  const wallets = getRegisteredWallets();
  assert(Array.isArray(wallets) && wallets.length === 0, "expected []");
});

await check("supportsVeilWallet: mock wallet yes, message-less no, connect-less no", () => {
  const good = makeMockWallet();
  assert(supportsVeilWallet(good) === true, "mock should be supported");
  const noMsg = makeMockWallet();
  delete noMsg.features["solana:signMessage"];
  assert(supportsVeilWallet(noMsg) === false, "no signMessage should fail");
  const noConnect = makeMockWallet();
  delete noConnect.features["standard:connect"];
  assert(supportsVeilWallet(noConnect) === false, "no connect should fail");
});

await check("connectWallet returns a signer at the wallet address", async () => {
  const signer = await connectWallet(makeMockWallet());
  assert(signer.address === WALLET_ADDRESS, `address ${signer.address}`);
  assert(signer.wallet.name === "MockPhantom", "wallet ref kept");
  assert(typeof signer.kitSigner.signTransactions === "function", "kit bridge present");
});

await check("connectWallet refusal throws WALLET_NOT_CONNECTED", async () => {
  let code = null;
  try {
    await connectWallet(makeMockWallet({ refuseConnect: true }));
  } catch (err) {
    code = err.code;
  }
  assert(code === "WALLET_NOT_CONNECTED", `code was ${code}`);
});

await check("disconnectWallet calls the wallet disconnect feature", async () => {
  const wallet = makeMockWallet();
  const signer = await connectWallet(wallet);
  await disconnectWallet(signer.wallet);
  assert(wallet.wasDisconnectCalled() === true, "disconnect not called");
});

await check("signMessage returns a 64-byte signature that verifies", async () => {
  const signer = await connectWallet(makeMockWallet());
  const hash = new Uint8Array(32).fill(3);
  const sig = await signer.signMessage(hash);
  assert(sig.length === 64, "signature length");
  assert(await verifyAsync(sig, hash, WALLET_PUBKEY), "signature must verify");
});

await check("signMessage throws when the wallet signs different bytes", async () => {
  const signer = await connectWallet(makeMockWallet({ tamper: "prefix" }));
  let code = null;
  try {
    await signer.signMessage(new Uint8Array(32).fill(3));
  } catch (err) {
    code = err.code;
  }
  assert(code === "WALLET_NOT_CONNECTED", `code was ${code}`);
});

await check("signMessage throws when the wallet returns a bad signature", async () => {
  const signer = await connectWallet(makeMockWallet({ tamper: "bad-sig" }));
  let code = null;
  try {
    await signer.signMessage(new Uint8Array(32).fill(3));
  } catch (err) {
    code = err.code;
  }
  assert(code === "WALLET_NOT_CONNECTED", `code was ${code}`);
});

await check("signTransaction signature verifies against the message bytes", async () => {
  const signer = await connectWallet(makeMockWallet());
  const message = new Uint8Array(64).fill(11);
  const sig = await signer.signTransaction(message);
  assert(sig.length === 64, "signature length");
  assert(await verifyAsync(sig, message, WALLET_PUBKEY), "signature must verify");
});

await check("kitSigner bridge signs a real compiled message", async () => {
  const signer = await connectWallet(makeMockWallet());
  const blockhash = base58Encode(new Uint8Array(32));
  // A no-op instruction: the fee payer is the only signer in this
  // message, which is all the bridge test needs (the message is never
  // submitted, so its content is irrelevant).
  const noopInstruction = {
    programAddress: base58Encode(new Uint8Array(32).fill(2)),
    accounts: [],
    data: new Uint8Array(0),
  };
  let message = createTransactionMessage({ version: 0 });
  message = setTransactionMessageFeePayerSigner(signer.kitSigner, message);
  message = setTransactionMessageLifetimeUsingBlockhash(
    { blockhash, lastValidBlockHeight: 1000n },
    message,
  );
  message = appendTransactionMessageInstruction(noopInstruction, message);
  const signed = await partiallySignTransactionMessageWithSigners(message);
  const sig = signed.signatures[WALLET_ADDRESS];
  assert(sig !== undefined && sig !== null, "no signature for the wallet");
  const compiled = compileTransactionMessage(message);
  const messageBytes = getCompiledTransactionMessageEncoder().encode(compiled);
  assert(
    await verifyAsync(new Uint8Array(sig), new Uint8Array(messageBytes), WALLET_PUBKEY),
    "kit bridge signature must verify against the compiled message",
  );
});

await check("wallet-signed link record verifies (DAILY side = wallet)", async () => {
  const signer = await connectWallet(makeMockWallet());
  const record = createLinkRecord({
    personaA: signer.address,
    personaAName: "DAILY",
    personaB: DEVICE_ADDRESS,
    personaBName: "HARNESS-AGENT",
    scope: "audit",
    verifier: "self",
    nowMs: Date.now(),
    custodialNote: WALLET_LINK_NOTE,
  });
  assert(record.custodialNote === WALLET_LINK_NOTE, "wallet note kept");
  const hash = await recordHash(record);
  const sigA = await signRecordHashWithSigner(hash, signer);
  const sigB = await signRecordHash(hash, DEVICE_SEED);
  const complete = { ...record, sigA, sigB };
  const checkResult = await verifyLinkRecord(complete, "active", "active", Date.now());
  assert(checkResult.ok === true, `verify failed: ${checkResult.reason}`);
  // Tampered sigA must fail.
  const tampered = { ...complete, sigA: b64encode(new Uint8Array(64).fill(1)) };
  const bad = await verifyLinkRecord(tampered, "active", "active", Date.now());
  assert(bad.ok === false, "tampered record must not verify");
});

await check("wallet-signed x402 payload verifies against the wallet address", async () => {
  const signer = await connectWallet(makeMockWallet());
  const canonical = canonicalPaymentPayload({
    resourceUrl: "/api/x402/resource",
    amountLamports: 1_000_000,
    recipientShieldedAddressB64: b64encode(new Uint8Array(99)),
    nonce: "925fb7e6e500511691f51e402fa9ba36",
  });
  const sig = await signPaymentPayloadWithSigner(signer, canonical);
  assert(
    (await verifyPaymentPayload(signer.address, canonical, sig)) === true,
    "payload must verify",
  );
  assert(
    (await verifyPaymentPayload(DEVICE_ADDRESS, canonical, sig)) === false,
    "payload must not verify against another address",
  );
});

function harnessPersona() {
  return {
    id: "harness-persona",
    name: "WALLETHARNESS",
    type: "agent",
    context: "api",
    codename: "WALLETHARNESS",
    shieldedSolanaAddress: WALLET_ADDRESS,
    seedBase64: null,
    keyHeldBy: "discarded",
    status: "active",
    perTxCapLamports: 5_000_000,
    dailyCapLamports: 10_000_000,
    expiryMs: null,
    allowedRecipients: [],
    auditor: "self",
    disclosures: [],
    ledger: [],
    lastUsedAt: null,
  };
}

function veilOption(amountLamports) {
  return {
    scheme: "exact",
    network: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
    amount: String(amountLamports),
    asset: "So11111111111111111111111111111111111111112",
    payTo: base58Encode(new Uint8Array(32).fill(4)),
    settlement: "veil-private",
    veilShieldedAddress: b64encode(new Uint8Array(99)),
  };
}

await check("over-cap wallet payment is blocked BEFORE any wallet signing", async () => {
  const wallet = makeMockWallet();
  const signer = await connectWallet(wallet);
  let signCalls = 0;
  const countingSigner = {
    ...signer,
    signMessage: async (m) => {
      signCalls++;
      return signer.signMessage(m);
    },
  };
  let fetchCalls = 0;
  const fetchFn = async () => {
    fetchCalls++;
    return new Response(
      JSON.stringify({
        paymentRequired: { x402Version: 2, accepted: [veilOption(10_000_000)] },
      }),
      { status: 402, headers: { "content-type": "application/json" } },
    );
  };
  let code = null;
  try {
    await fetchWithVeilPayment("/api/x402/resource", {
      persona: harnessPersona(),
      signer: countingSigner,
      fetchFn,
    });
  } catch (err) {
    code = err.code;
  }
  assert(code === "POLICY_CAP_EXCEEDED", `code was ${code}`);
  assert(signCalls === 0, `wallet signed ${signCalls} times before the cap check`);
  assert(fetchCalls === 1, `fetch called ${fetchCalls} times, expected 1 (the 402)`);
  // Same amount with the seed path would also block — the check is
  // signer-agnostic by construction. Assert the REASON names the cap,
  // so this test proves cap-blocking, not revoked-blocking.
  const capCheck = canSpend(harnessPersona(), 10_000_000, Date.now());
  assert(capCheck.ok === false, "canSpend must block 0.01 SOL");
  assert(
    (capCheck.reason ?? "").includes("per-payment cap"),
    `cap reason was: ${capCheck.reason}`,
  );
});

await check("under-cap wallet payment presents the wallet address", async () => {
  const signer = await connectWallet(makeMockWallet());
  const fakeSig = base58Encode(
    new Uint8Array(64).map((_, i) => (i * 37 + 11) % 256),
  );
  let payBody = null;
  let calls = 0;
  const fetchFn = async (url, init) => {
    calls++;
    if (calls === 1) {
      return new Response(
        JSON.stringify({
          paymentRequired: { x402Version: 2, accepted: [veilOption(1_000_000)] },
        }),
        { status: 402, headers: { "content-type": "application/json" } },
      );
    }
    if (calls === 2) {
      payBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({ ok: true, signature: fakeSig, slot: 42 }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        resource: { note: "ok" },
        receipt: {
          signature: fakeSig,
          decryptedAmountLamports: 1_000_000,
          linkVerified: null,
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const result = await fetchWithVeilPayment("/api/x402/resource", {
    persona: harnessPersona(),
    signer,
    fetchFn,
  });
  assert(calls === 3, `expected 3 fetch calls, got ${calls}`);
  assert(result.receipt !== null, "no receipt");
  assert(result.receipt.signature === fakeSig, "receipt signature mismatch");
  assert(result.receipt.amountLamports === 1_000_000, "receipt amount mismatch");
  assert(payBody !== null, "pay endpoint never called");
  assert(
    payBody.personaAddress === WALLET_ADDRESS,
    `pay presented ${payBody.personaAddress}, not the wallet`,
  );
  const canonical = canonicalPaymentPayload({
    resourceUrl: payBody.resourceUrl,
    amountLamports: payBody.amountLamports,
    recipientShieldedAddressB64: payBody.recipientShieldedAddress,
    nonce: payBody.nonce,
  });
  assert(
    (await verifyPaymentPayload(WALLET_ADDRESS, canonical, payBody.payloadSignature)) ===
      true,
    "pay payload signature must verify against the wallet",
  );
  assert(
    result.updatedPersona !== null && result.updatedPersona.ledger.length === 1,
    "spend must be recorded",
  );
  assert(
    result.updatedPersona.ledger[0].amountLamports === 1_000_000,
    "recorded spend amount mismatch",
  );
});

// --- report --------------------------------------------------------------
for (const line of results) console.log(line);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
