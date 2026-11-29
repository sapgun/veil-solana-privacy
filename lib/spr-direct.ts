// Server-only. Direct @heliuslabs/spr calls — no pnpm, no spike dir, no
// shell-out, so the same code runs on a local checkout and on Vercel
// serverless. Devnet only. The payer key never leaves the server and is
// never logged.
//
// This is a port of the exact flow in the Helius privacy-ring-examples
// typescript-client (examples/deposit_transfer_withdraw.ts and
// examples/sync_balance.ts, with the send/confirm helpers from src/lib.ts):
// deposit 0.01 SOL -> confidential transfer 0.003 -> withdraw 0.003, then
// sync/decrypt. Same amounts, same shielded-pool program, same Helius
// devnet RPC + Photon indexer + attested TEE prover.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

import {
  SOL_MINT,
  ShieldedKeypair,
  SigningKey,
  Wallet,
  createSprClient,
  initializePoseidon,
  syncWallet,
  type Bytes32,
  type SprClientConfig,
} from "@heliuslabs/spr";
import {
  LocalKeys,
  SignedTeePolicy,
  atSlot,
} from "@heliuslabs/spr/client";
import {
  DepositAsset,
  TransactWithdrawal,
  depositInstruction,
  transactInstruction,
} from "@heliuslabs/spr/interface";
import {
  AssetRegistry,
  ConfidentialTransfer,
  LocalShieldedKeys,
  ProofInputUtxo,
  WithdrawalTarget,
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

export const DEPOSIT_LAMPORTS = 10_000_000n;
export const TRANSFER_LAMPORTS = 3_000_000n;
export const WITHDRAW_LAMPORTS = 3_000_000n;

type Client = Awaited<ReturnType<typeof createSprClient>>;

interface ConfirmedTransaction {
  signature: Signature;
  /** Slot the transaction landed in; drives the indexer freshness gates. */
  slot: bigint;
}

const RPC_URL = "https://devnet.helius-rpc.com";

let poseidonReady: Promise<void> | null = null;
function ensurePoseidon(): Promise<void> {
  poseidonReady ??= initializePoseidon();
  return poseidonReady;
}

function parseSecretBytes(value: unknown): Uint8Array | null {
  if (
    !Array.isArray(value) ||
    value.length < 32 ||
    value.some(
      (byte) => !Number.isInteger(byte) || byte < 0 || byte > 255,
    )
  ) {
    return null;
  }
  return Uint8Array.from(value.slice(0, 64));
}

/**
 * The devnet payer signing key. Prefers DEVNET_PAYER_KEYPAIR_JSON (the
 * payer.json contents as a JSON string — the only form that exists on
 * Vercel), then falls back to the DEVNET_PAYER_KEYPAIR file path for local
 * dev. The secret is never logged.
 */
async function loadPayerKey(): Promise<SigningKey> {
  const fromJson = process.env.DEVNET_PAYER_KEYPAIR_JSON?.trim();
  if (fromJson) {
    const bytes = parseSecretBytes(JSON.parse(fromJson));
    if (!bytes) {
      throw new Error("DEVNET_PAYER_KEYPAIR_JSON is not a valid keypair");
    }
    return SigningKey.fromEd25519Bytes(bytes.slice(0, 32) as Bytes32);
  }
  const rawPath =
    process.env.DEVNET_PAYER_KEYPAIR ??
    "/home/hatch/workspace/dev3pack-veil-solana-spike/payer.json";
  const payerPath = isAbsolute(rawPath)
    ? rawPath
    : resolve(process.cwd(), rawPath);
  const bytes = parseSecretBytes(
    JSON.parse(await readFile(payerPath, "utf8")),
  );
  if (!bytes) {
    throw new Error(`invalid Solana keypair at ${payerPath}`);
  }
  return SigningKey.fromEd25519Bytes(bytes.slice(0, 32) as Bytes32);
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

async function setupClient(): Promise<Client> {
  await ensurePoseidon();
  return createSprClient(clientConfigFromEnv());
}

/**
 * Sign and send instructions as the given fee payer, then wait for
 * confirmation. Ported from the example client's src/lib.ts
 * (sendAndConfirmFactory): the SDK returns instructions and leaves signing
 * and sending to the application. Confirmation also carries the landed slot.
 */
function sendAndConfirmFactory(
  client: Client,
  feePayer: TransactionSigner,
): (instructions: readonly Instruction[]) => Promise<ConfirmedTransaction> {
  const sendTransaction = sendTransactionWithoutConfirmingFactory({
    rpc: client.solanaRpc,
  });

  return async function sendAndConfirm(
    instructions: readonly Instruction[],
  ): Promise<ConfirmedTransaction> {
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

export interface DirectLoopResult {
  depositSignature: string;
  transferSignature: string;
  withdrawalSignature: string;
  signatures: string[];
  /** Shielded SOL remaining after the full loop (lamports). */
  shieldedRemainingLamports: bigint;
  /** Public SOL balance of the payer after the loop (lamports). */
  solanaBalanceLamports: bigint;
  log: string[];
}

/**
 * The full demo loop, executed directly (no subprocess):
 * deposit 0.01 SOL -> confidential transfer 0.003 -> withdraw 0.003.
 * `log` and `signatures` accumulate as the loop progresses, so a caller can
 * still show partial progress if a later step throws.
 */
export async function runDirectLoop(
  log: string[],
  signatures: string[],
): Promise<DirectLoopResult> {
  const client = await setupClient();
  const sender = ShieldedKeypair.fromKeypair(await loadPayerKey());
  const recipient = ShieldedKeypair.generate();
  const senderSigner = sender.toSolanaSigner();
  const senderAddress = sender.shieldedAddress();
  const senderKeys = LocalKeys.fromKeypair(sender, client.proofService);
  const sendAndConfirm = sendAndConfirmFactory(client, senderSigner);
  const assets = new AssetRegistry();

  // 1. Deposit 0.01 SOL of public balance into the sender's private balance.
  const senderViewTag = senderAddress.confidentialViewTag();
  const depositIx = await depositInstruction({
    tree: client.tree,
    depositor: senderSigner,
    deposits: [
      {
        asset: DepositAsset.sol(),
        viewTag: senderViewTag,
        recipientOwnerHash: senderAddress.ownerHash(),
        amount: DEPOSIT_LAMPORTS,
      },
    ],
  });
  const depositTx = await sendAndConfirm([depositIx]);
  const depositSignature = depositTx.signature;
  signatures.push(depositSignature);
  log.push(`deposit tx=${depositSignature} slot=${depositTx.slot}`);
  const depositResponse =
    await client.getShieldedTransactionsBySignature(
      depositTx.signature,
      atSlot(depositTx.slot),
    );
  const balancesAfterDeposit = await decryptToBalances({
    keypair: sender,
    registry: assets,
    transactions: depositResponse.transactions.map(
      ({ transaction }) => transaction,
    ),
  });
  const depositBalance = balancesAfterDeposit.balance(SOL_MINT);
  if (depositBalance.amount !== DEPOSIT_LAMPORTS) {
    throw new Error(
      `expected deposit amount ${DEPOSIT_LAMPORTS}, got ${depositBalance.amount}`,
    );
  }
  if (depositBalance.utxos.length !== 1) {
    throw new Error(
      `expected 1 deposit utxo, got ${depositBalance.utxos.length}`,
    );
  }

  // 2. Confidential transfer of 0.003 SOL to the recipient's private balance.
  const transferInput = ProofInputUtxo.fromKeypair(
    depositBalance.utxos[0]!,
    sender,
  );
  const transfer = new ConfidentialTransfer(
    senderAddress,
    [transferInput],
    senderSigner.address,
  );
  transfer.send(recipient.shieldedAddress(), SOL_MINT, TRANSFER_LAMPORTS);
  const transferProofInputs = transfer.sign(sender, assets);
  const transferData = await client.proveTransact(
    transferProofInputs,
    senderKeys,
  );
  const transferIx = await transactInstruction({
    payer: senderSigner,
    ownerSigners: [senderSigner],
    inputTree: client.tree,
    outputTree: client.tree,
    data: transferData,
  });
  const transferTx = await sendAndConfirm([transferIx]);
  const transferSignature = transferTx.signature;
  signatures.push(transferSignature);
  log.push(`transfer tx=${transferSignature} slot=${transferTx.slot}`);
  const transferResponse =
    await client.getShieldedTransactionsBySignature(
      transferTx.signature,
      atSlot(transferTx.slot),
    );
  const balancesAfterTransfer = await decryptToBalances({
    keypair: sender,
    registry: assets,
    transactions: transferResponse.transactions.map(
      ({ transaction }) => transaction,
    ),
  });
  const transferBalance = balancesAfterTransfer.balance(SOL_MINT);
  if (transferBalance.amount !== DEPOSIT_LAMPORTS - TRANSFER_LAMPORTS) {
    throw new Error(
      `expected remaining amount from this run ${DEPOSIT_LAMPORTS - TRANSFER_LAMPORTS}, got ${transferBalance.amount}`,
    );
  }
  if (transferBalance.utxos.length !== 1) {
    throw new Error(
      `expected 1 transfer utxo, got ${transferBalance.utxos.length}`,
    );
  }

  // 3. Withdraw 0.003 SOL from the private balance back to public.
  const withdrawalInput = ProofInputUtxo.fromKeypair(
    transferBalance.utxos[0]!,
    sender,
  );
  const withdrawal = new ConfidentialTransfer(
    senderAddress,
    [withdrawalInput],
    senderSigner.address,
  );
  withdrawal.withdraw(
    SOL_MINT,
    WITHDRAW_LAMPORTS,
    WithdrawalTarget.sol({ recipient: senderSigner.address }),
  );
  const withdrawalProofInputs = withdrawal.sign(sender, assets);
  const withdrawalData = await client.proveTransact(
    withdrawalProofInputs,
    senderKeys,
  );
  const withdrawalIx = await transactInstruction({
    payer: senderSigner,
    ownerSigners: [senderSigner],
    inputTree: client.tree,
    outputTree: client.tree,
    withdrawal: TransactWithdrawal.sol({
      recipient: senderSigner.address,
    }),
    data: withdrawalData,
  });
  const withdrawalTx = await sendAndConfirm([withdrawalIx]);
  const withdrawalSignature = withdrawalTx.signature;
  signatures.push(withdrawalSignature);
  log.push(`withdraw tx=${withdrawalSignature} slot=${withdrawalTx.slot}`);
  const withdrawalResponse =
    await client.getShieldedTransactionsBySignature(
      withdrawalTx.signature,
      atSlot(withdrawalTx.slot),
    );
  const balancesAfterWithdrawal = await decryptToBalances({
    keypair: sender,
    registry: assets,
    transactions: withdrawalResponse.transactions.map(
      ({ transaction }) => transaction,
    ),
  });
  const withdrawalBalance = balancesAfterWithdrawal.balance(SOL_MINT);
  if (
    withdrawalBalance.amount !==
    DEPOSIT_LAMPORTS - TRANSFER_LAMPORTS - WITHDRAW_LAMPORTS
  ) {
    throw new Error(
      `expected remaining amount from this run ${DEPOSIT_LAMPORTS - TRANSFER_LAMPORTS - WITHDRAW_LAMPORTS}, got ${withdrawalBalance.amount}`,
    );
  }
  if (withdrawalBalance.utxos.length !== 1) {
    throw new Error(
      `expected 1 withdrawal utxo, got ${withdrawalBalance.utxos.length}`,
    );
  }

  const solanaBalance = await client.getBalance(senderSigner.address);
  log.push(
    `withdraw private_balance=${withdrawalBalance.amount} solana_balance=${solanaBalance} tx=${withdrawalSignature}`,
  );
  return {
    depositSignature,
    transferSignature,
    withdrawalSignature,
    signatures: [...signatures],
    shieldedRemainingLamports: withdrawalBalance.amount,
    solanaBalanceLamports: solanaBalance,
    log,
  };
}

export interface DirectSyncResult {
  solanaAddress: string;
  balances: { mint: string; amount: bigint; utxos: number }[];
  log: string[];
}

/** Decrypt the shielded balance (port of sync_balance.ts). */
export async function syncDirectBalance(): Promise<DirectSyncResult> {
  const client = await setupClient();
  const sender = ShieldedKeypair.fromKeypair(await loadPayerKey());
  const assets = new AssetRegistry();
  const wallet = new Wallet({
    identity: sender.shieldedAddress(),
    registry: assets,
  });
  await syncWallet({
    wallet,
    keys: LocalShieldedKeys.fromKeypair(sender),
    client,
    config: { pageLimit: 50 },
  });
  const solanaAddress = sender.shieldedAddress().solanaAddress();
  const balances: DirectSyncResult["balances"] = [];
  const log: string[] = [];
  for (const b of wallet.balances()) {
    balances.push({
      mint: b.mint,
      amount: b.amount,
      utxos: b.utxos.length,
    });
    log.push(
      `ok solana_address=${solanaAddress} mint=${b.mint} amount=${b.amount} utxos=${b.utxos.length}`,
    );
  }
  if (log.length === 0) {
    log.push(`ok solana_address=${solanaAddress} no shielded balances`);
  }
  return { solanaAddress, balances, log };
}

/**
 * Fast preflight (no network): can this server execute a Rings run directly?
 * True wherever the Helius RPC and the payer key are configured — local dev
 * and Vercel alike. False when the server env is missing either one.
 */
export function directRunAvailable(): { ok: boolean; reason?: string } {
  const hasRpc = Boolean(
    process.env.DEVNET_RPC_URL?.trim() ||
      process.env.HELIUS_API_KEY?.trim(),
  );
  if (!hasRpc) {
    return {
      ok: false,
      reason: "no Helius RPC configured (HELIUS_API_KEY / DEVNET_RPC_URL)",
    };
  }
  const json = process.env.DEVNET_PAYER_KEYPAIR_JSON?.trim();
  if (json) {
    try {
      if (parseSecretBytes(JSON.parse(json))) return { ok: true };
      return {
        ok: false,
        reason: "DEVNET_PAYER_KEYPAIR_JSON is not a valid keypair",
      };
    } catch {
      return {
        ok: false,
        reason: "DEVNET_PAYER_KEYPAIR_JSON is not valid JSON",
      };
    }
  }
  const rawPath =
    process.env.DEVNET_PAYER_KEYPAIR ??
    "/home/hatch/workspace/dev3pack-veil-solana-spike/payer.json";
  const payerPath = isAbsolute(rawPath)
    ? rawPath
    : resolve(process.cwd(), rawPath);
  if (existsSync(payerPath)) return { ok: true };
  return {
    ok: false,
    reason:
      "no payer keypair (DEVNET_PAYER_KEYPAIR_JSON / DEVNET_PAYER_KEYPAIR)",
  };
}

export const DIRECT_UNAVAILABLE_MESSAGE =
  "Direct Rings execution is not configured on this server: the Helius RPC or the devnet payer keypair is missing from the server environment. The site still shows the real devnet balance and the past real transactions.";
