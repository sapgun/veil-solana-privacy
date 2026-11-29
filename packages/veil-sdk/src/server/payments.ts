// veil-sdk/server — payments: variable-amount shielded transfer, shielded
// balance, seller-side decryption (design §4.2, §4.4).
//
// This is NEW code for the Stage D thin slice. It does NOT touch
// lib/spr-direct.ts (the fixed demo loop lives there, untouched) — the
// client setup and send/confirm helpers below are the same small pattern
// lib/persona-withdraw.ts already uses, copied here for the same reason
// (spr-direct.ts does not export them). The transfer mechanics follow the
// proven path (ConfidentialTransfer -> proveTransact ->
// transactInstruction), parameterized for a variable amount and an
// arbitrary shielded recipient instead of the loop's fixed 0.003 SOL to
// a fresh keypair.
//
// Two honest limits, stated here and in the UI:
// - The funds moved are the DEMO server payer's shielded balance
//   (custodial demo). A device persona's key holds no funds yet; the
//   device key proves who authorized the payment, the server moves it.
// - dryRun builds the whole transfer (sync, input selection, proof,
//   instruction) WITHOUT sending, so the pipeline can be verified
//   without moving funds. Only a live call sends.
import { createHash } from "node:crypto";
import {
  SOL_MINT,
  ShieldedAddress,
  ShieldedKeypair,
  SigningKey,
  Wallet,
  createSprClient,
  initializePoseidon,
  syncWallet,
  type Bytes32,
  type SprClientConfig,
} from "@heliuslabs/spr";
import { LocalKeys, SignedTeePolicy, atSlot } from "@heliuslabs/spr/client";
import { transactInstruction } from "@heliuslabs/spr/interface";
import {
  AssetRegistry,
  ConfidentialTransfer,
  LocalShieldedKeys,
  ProofInputUtxo,
  decryptToBalances,
} from "@heliuslabs/spr/transaction";
import {
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  createTransactionMessage,
  getSignatureFromTransaction,
  pipe,
  sendTransactionWithoutConfirmingFactory,
  setTransactionMessageConfig,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type Signature,
  type TransactionSigner,
} from "@solana/kit";
import { VeilError } from "../core/errors.js";
import { serverPayerSigner } from "./signers.js";
import { loadPayerKey } from "./persona-withdraw.js";
import { base58Encode } from "../core/link-attestation.js";

type Client = Awaited<ReturnType<typeof createSprClient>>;

/**
 * Length of ShieldedAddress.toBytes(), verified against the SPR SDK
 * (dist/keypair/shielded.js): signing 34 bytes (32-byte key + 2-byte type
 * tag) + nullifier 32 + viewing 33 (32-byte X25519 key + 1-byte tag) = 99.
 * The SDK declares the same constant (SHIELDED_ADDRESS_LENGTH) in
 * shielded.d.ts but does not re-export it from @heliuslabs/spr/keypair,
 * so the verified value is pinned here. The harness cross-checks it
 * against a fresh ShieldedKeypair.toBytes().length on every run.
 */
export const SHIELDED_ADDRESS_LENGTH = 99;

const RPC_URL = "https://devnet.helius-rpc.com";

let poseidonReady: Promise<void> | null = null;
function ensurePoseidon(): Promise<void> {
  poseidonReady ??= initializePoseidon();
  return poseidonReady;
}

function clientConfigFromEnv(): SprClientConfig {
  const apiKey = process.env.HELIUS_API_KEY?.trim();
  const solanaRpcUrl =
    process.env.DEVNET_RPC_URL?.trim() ||
    (apiKey
      ? `${RPC_URL}/?api-key=${encodeURIComponent(apiKey)}`
      : undefined);
  if (!solanaRpcUrl) {
    throw new Error("set HELIUS_API_KEY or DEVNET_RPC_URL");
  }
  const proverHost = new URL(solanaRpcUrl).hostname;
  const network =
    proverHost === "mainnet.helius-rpc.com"
      ? "mainnet"
      : proverHost === "devnet.helius-rpc.com"
        ? "devnet"
        : undefined;
  return Object.freeze({
    solanaRpcUrl,
    proofDataSource: "prover",
    ...(network ? { proverTee: SignedTeePolicy.forNetwork(network) } : {}),
  }) as SprClientConfig;
}

let clientPromise: Promise<Client> | null = null;
/** Memoized spr client for this server process. */
export function getSprClient(): Promise<Client> {
  clientPromise ??= (async () => {
    await ensurePoseidon();
    return createSprClient(clientConfigFromEnv());
  })();
  return clientPromise;
}

function sendAndConfirmFactory(
  client: Client,
  feePayer: TransactionSigner,
): (instructions: readonly Instruction[]) => Promise<{ signature: Signature; slot: bigint }> {
  const sendTransaction = sendTransactionWithoutConfirmingFactory({
    rpc: client.solanaRpc,
  });

  return async function sendAndConfirm(
    instructions: readonly Instruction[],
  ): Promise<{ signature: Signature; slot: bigint }> {
    const { value: lifetime } = await client.solanaRpc
      .getLatestBlockhash()
      .send();
    const signed = await signTransactionMessageWithSigners(
      pipe(
        createTransactionMessage({ version: 1 }),
        (message) => setTransactionMessageFeePayerSigner(feePayer, message),
        (message) =>
          setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
        (message) =>
          setTransactionMessageConfig(
            {
              computeUnitLimit: 450_000,
              loadedAccountsDataSizeLimit: 64 * 1024 * 1024,
            },
            message,
          ),
        (message) =>
          appendTransactionMessageInstructions(instructions, message),
      ),
    );
    assertIsTransactionWithBlockhashLifetime(signed);
    await sendTransaction(signed, { commitment: "confirmed" });
    const signature = getSignatureFromTransaction(signed);
    const slot = await client.confirmTransaction(signature);
    return { signature, slot };
  };
}

function b64decode(input: string): Uint8Array {
  const s = atob(input);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function b64encode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

// ---------- demo seller (x402 resource server) ----------
// The seller's shielded key is derived deterministically from the payer
// seed, so every server invocation (including fresh Vercel instances)
// derives the SAME seller address and can decrypt with the SAME viewing
// key. The derivation label is fixed; changing it moves the seller.
// Demo-only: the seller is the demo server itself, and the derivation is
// documented, not hidden.

export const SELLER_DERIVATION_LABEL = "veil/x402-demo-seller/v1";

let sellerKeypair: ShieldedKeypair | null = null;

export async function getSellerKeypair(): Promise<ShieldedKeypair> {
  if (sellerKeypair) return sellerKeypair;
  // ShieldedKeypair.fromKeypair needs the Poseidon hasher loaded
  // (role expansion hashes); without this a cold server throws
  // KEYPAIR_POSEIDON on the first 402.
  await ensurePoseidon();
  const payerSigning = await loadPayerKey();
  const seed = payerSigning.secretBytes();
  const derived = createHash("sha256")
    .update(seed)
    .update(SELLER_DERIVATION_LABEL, "utf8")
    .digest();
  const sellerSigning = SigningKey.fromEd25519Bytes(
    derived as unknown as Bytes32,
  );
  sellerKeypair = ShieldedKeypair.fromKeypair(sellerSigning);
  return sellerKeypair;
}

export async function sellerShieldedAddress(): Promise<{
  solanaAddress: string;
  bytesBase64: string;
}> {
  const seller = await getSellerKeypair();
  const address = seller.shieldedAddress();
  return {
    solanaAddress: address.solanaAddress(),
    bytesBase64: b64encode(address.toBytes()),
  };
}

// ---------- shielded balance (read-only) ----------

export interface ShieldedBalance {
  lamports: bigint;
  utxos: number;
}

/** Sync the demo payer's shielded wallet and sum its unspent SOL. */
export async function shieldedBalanceLamports(): Promise<ShieldedBalance> {
  const client = await getSprClient();
  const payer = await serverPayerSigner();
  const sender = payer.shieldedKeypair;
  const assets = new AssetRegistry();
  const wallet = new Wallet({ identity: sender.shieldedAddress(), registry: assets });
  await syncWallet({
    wallet,
    keys: LocalShieldedKeys.fromKeypair(sender),
    client,
    config: { pageLimit: 50 },
  });
  const unspent = wallet
    .utxos()
    .filter((entry) => !entry.spent && entry.utxo.asset === SOL_MINT);
  const lamports = unspent.reduce((sum, entry) => sum + entry.utxo.amount, 0n);
  return { lamports, utxos: unspent.length };
}

// ---------- variable-amount shielded transfer ----------

export interface TransferInput {
  /** base64, ShieldedAddress.toBytes() of the recipient (99 bytes:
   * signing 34 + nullifier 32 + viewing 33, per SHIELDED_ADDRESS_LENGTH). */
  recipientShieldedAddressB64: string;
  amountLamports: bigint;
  /**
   * When true, build everything (sync, input selection, proof,
   * instruction) but do NOT send. The pipeline is verified without
   * moving funds.
   */
  dryRun?: boolean;
}

export interface TransferResult {
  /** Null on a dry run — nothing was sent. */
  signature: string | null;
  slot: bigint | null;
  amountLamports: bigint;
  inputCount: number;
  inputLamports: bigint;
  changeLamports: bigint;
  dryRun: boolean;
}

/**
 * One confidential transfer from the demo payer's shielded wallet to a
 * shielded recipient, for a variable amount. Same proven path as the
 * demo loop's transfer step, parameterized. Throws VeilError
 * SETTLEMENT_FAILED when the balance does not cover the amount.
 */
export async function transferShielded(
  input: TransferInput,
): Promise<TransferResult> {
  if (input.amountLamports <= 0n) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "A transfer amount must be above zero.",
    );
  }
  let recipient: ShieldedAddress;
  try {
    const bytes = b64decode(input.recipientShieldedAddressB64);
    if (bytes.length !== SHIELDED_ADDRESS_LENGTH) {
      throw new Error(`not ${SHIELDED_ADDRESS_LENGTH} bytes`);
    }
    recipient = ShieldedAddress.fromBytes(bytes);
  } catch {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      "The recipient shielded address is not a valid shielded address.",
    );
  }

  const client = await getSprClient();
  const payer = await serverPayerSigner();
  const sender = payer.shieldedKeypair;
  const senderSigner = payer.kitSigner;
  const senderAddress = sender.shieldedAddress();
  const senderKeys = LocalKeys.fromKeypair(sender, client.proofService);
  const assets = new AssetRegistry();

  const wallet = new Wallet({ identity: senderAddress, registry: assets });
  await syncWallet({
    wallet,
    keys: LocalShieldedKeys.fromKeypair(sender),
    client,
    config: { pageLimit: 50 },
  });
  const unspent = wallet
    .utxos()
    .filter((entry) => !entry.spent && entry.utxo.asset === SOL_MINT)
    .sort((a, b) => (a.utxo.amount < b.utxo.amount ? -1 : 1));
  const total = unspent.reduce((sum, entry) => sum + entry.utxo.amount, 0n);
  if (total < input.amountLamports) {
    throw new VeilError(
      "SETTLEMENT_FAILED",
      `Insufficient shielded balance: ${total} lamports available, ${input.amountLamports} requested.`,
    );
  }
  // Smallest-first: one UTXO usually covers the amount, keeping the
  // change to a single output.
  const picked: typeof unspent = [];
  let pickedTotal = 0n;
  for (const entry of unspent) {
    picked.push(entry);
    pickedTotal += entry.utxo.amount;
    if (pickedTotal >= input.amountLamports) break;
  }

  const transferInputs = picked.map((entry) =>
    ProofInputUtxo.fromKeypair(entry.utxo, sender),
  );
  const transfer = new ConfidentialTransfer(
    senderAddress,
    transferInputs,
    senderSigner.address,
  );
  transfer.send(recipient, SOL_MINT, input.amountLamports);
  const proofInputs = transfer.sign(sender, assets);
  const proofData = await client.proveTransact(proofInputs, senderKeys);
  const ix = await transactInstruction({
    payer: senderSigner,
    ownerSigners: [senderSigner],
    inputTree: client.tree,
    outputTree: client.tree,
    data: proofData,
  });

  const changeLamports = pickedTotal - input.amountLamports;
  if (input.dryRun) {
    return {
      signature: null,
      slot: null,
      amountLamports: input.amountLamports,
      inputCount: picked.length,
      inputLamports: pickedTotal,
      changeLamports,
      dryRun: true,
    };
  }

  const sendAndConfirm = sendAndConfirmFactory(client, senderSigner);
  const tx = await sendAndConfirm([ix]);
  return {
    signature: tx.signature,
    slot: tx.slot,
    amountLamports: input.amountLamports,
    inputCount: picked.length,
    inputLamports: pickedTotal,
    changeLamports,
    dryRun: false,
  };
}

// ---------- seller-side decryption (x402 verification, check 2) ----------

/**
 * Decrypt what the SELLER received in one transaction: the amount of the
 * transfer output(s) in that transaction, and nothing else. Returns null
 * when the seller cannot decrypt anything in it (not the seller's
 * transaction). The seller's viewing key decrypts the received amount
 * only — it never sees the sender's balance or other activity.
 */
export async function decryptTransferAmount(input: {
  signature: string;
  slot: bigint;
}): Promise<{ amountLamports: bigint | null; utxos: number }> {
  const client = await getSprClient();
  const seller = await getSellerKeypair();
  const assets = new AssetRegistry();
  const response = await client.getShieldedTransactionsBySignature(
    input.signature as Signature,
    atSlot(input.slot),
  );
  const transactions = response.transactions.map(
    ({ transaction }) => transaction,
  );
  if (transactions.length === 0) {
    return { amountLamports: null, utxos: 0 };
  }
  const balances = await decryptToBalances({
    keypair: seller,
    registry: assets,
    transactions,
  });
  const sol = balances.balance(SOL_MINT);
  if (sol.utxos.length === 0) {
    return { amountLamports: null, utxos: 0 };
  }
  return { amountLamports: sol.amount, utxos: sol.utxos.length };
}

export { base58Encode };
