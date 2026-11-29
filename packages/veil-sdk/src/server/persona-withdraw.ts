// Server-only. Variable-amount withdrawal from the demo shielded wallet:
// the revoke step that drains a persona's remaining private balance back to
// a public address (design spec §3.1, Q8).
//
// This is a sibling of lib/spr-direct.ts's withdraw step, parameterized for
// a variable amount. spr-direct.ts itself is untouched: the fixed demo loop
// (deposit 0.01 -> transfer 0.003 -> withdraw 0.003) still lives there and
// nothing here calls it. The setup helpers below are copied from
// spr-direct.ts because that module does not export them; the withdraw
// mechanics (ConfidentialTransfer -> proveTransact -> transactInstruction)
// follow the same proven path, with all unspent UTXOs as inputs instead of
// one.
//
// Honest limits, stated here and in the UI:
// - This drains the demo wallet (the server-held payer keypair's shielded
//   balance) — the only shielded balance that exists in this build. A
//   persona's device-generated keypair holds no funds yet; it is a profile
//   identity, not the fund holder. That moves to the persona keypair when
//   deposits can target a persona address (a later step).
// - The live run is not verified in this branch: it needs the user's
//   say-so, because it moves real devnet funds (shielded -> public payer).
// - The multi-UTXO proof shape (up to 16 inputs in the SDK's shape list)
//   and the zero-change case (amount == total inputs, so no change output)
//   are supported by the SDK's design — selectSpendInputs adds a change
//   output only when inputs exceed the amount — but neither has been run
//   live from this code yet.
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
import { LocalKeys, SignedTeePolicy } from "@heliuslabs/spr/client";
import {
  TransactWithdrawal,
  transactInstruction,
} from "@heliuslabs/spr/interface";
import {
  AssetRegistry,
  ConfidentialTransfer,
  LocalShieldedKeys,
  ProofInputUtxo,
  WithdrawalTarget,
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

type Client = Awaited<ReturnType<typeof createSprClient>>;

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

export async function loadPayerKey(): Promise<SigningKey> {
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
  // The local path is a dev fallback; never leak it in an error shown to
  // the browser — on a server without the key configured (e.g. a Vercel
  // preview without DEVNET_PAYER_KEYPAIR_JSON) say so plainly.
  let bytes: Uint8Array | null;
  try {
    bytes = parseSecretBytes(
      JSON.parse(await readFile(payerPath, "utf8")),
    );
  } catch {
    throw new Error(
      "the demo server has no payer key configured (set DEVNET_PAYER_KEYPAIR_JSON)",
    );
  }
  if (!bytes) {
    throw new Error("the configured payer keypair is not valid");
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

export interface DrainResult {
  /** Null when there was nothing to withdraw. */
  signature: string | null;
  withdrawnLamports: bigint;
  remainingLamports: bigint;
  log: string[];
}

/**
 * Withdraw the demo shielded wallet's whole remaining SOL balance to the
 * payer's public address, in one transaction. The demo wallet only ever
 * holds SOL (every demo flow is SOL), so unspent UTXOs are the balance.
 * Returns with withdrawn 0 when the shielded balance is already empty.
 */
export async function drainShieldedBalance(): Promise<DrainResult> {
  const log: string[] = [];
  const client = await setupClient();
  const sender = ShieldedKeypair.fromKeypair(await loadPayerKey());
  const senderSigner = sender.toSolanaSigner();
  const senderAddress = sender.shieldedAddress();
  const senderKeys = LocalKeys.fromKeypair(sender, client.proofService);
  const sendAndConfirm = sendAndConfirmFactory(client, senderSigner);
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
  const unspent = wallet.utxos().filter((entry) => !entry.spent);
  const total = unspent.reduce((sum, entry) => sum + entry.utxo.amount, 0n);
  log.push(`sync unspent_utxos=${unspent.length} total_lamports=${total}`);
  if (total === 0n) {
    return { signature: null, withdrawnLamports: 0n, remainingLamports: 0n, log };
  }

  const inputs = unspent.map((entry) =>
    ProofInputUtxo.fromKeypair(entry.utxo, sender),
  );
  const withdrawal = new ConfidentialTransfer(
    senderAddress,
    inputs,
    senderSigner.address,
  );
  withdrawal.withdraw(
    SOL_MINT,
    total,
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
  const signature = withdrawalTx.signature;
  log.push(`withdraw tx=${signature} slot=${withdrawalTx.slot} amount=${total}`);

  // Verify the drain by re-syncing: the remaining balance should be zero.
  const after = new Wallet({
    identity: sender.shieldedAddress(),
    registry: new AssetRegistry(),
  });
  await syncWallet({
    wallet: after,
    keys: LocalShieldedKeys.fromKeypair(sender),
    client,
    config: { pageLimit: 50, requireSlot: withdrawalTx.slot },
  });
  const remaining = after
    .utxos()
    .filter((entry) => !entry.spent)
    .reduce((sum, entry) => sum + entry.utxo.amount, 0n);
  log.push(`after_drain remaining_lamports=${remaining}`);
  return {
    signature,
    withdrawnLamports: total,
    remainingLamports: remaining,
    log,
  };
}
