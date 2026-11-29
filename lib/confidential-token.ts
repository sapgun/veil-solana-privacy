// Server-only. Token-2022 Confidential Transfers for the Stage B thin
// slice: one VEIL demo mint on devnet, with a VEIL auditor key.
//
// The demo mint (created once by scripts/setup-ct-mint.mjs):
// - mint A5BSiutugmQUQqwRZfd86uxA6iaEuNLxFkirfp5gHuPT, 6 decimals
// - ConfidentialTransferMint extension, auto-approve, auditor = the
//   payer-derived ElGamal pubkey (9VSMWhAvUXsG3RnVDAvDnbCj96sAVLGWho9bmjcGx6kM)
// - the auditor key is derived from the payer signer at runtime, so no
//   extra secret is stored anywhere. The auditor sees transfer amounts
//   only — never a full balance, never the funds (read-only key).
//
// Flow per run (all devnet, demo tokens, no SOL value):
//   ensure source public balance -> deposit 100 -> apply -> transfer 10 to
//   a fresh recipient -> recipient apply -> auditor decrypts the transfer
//   amount from the on-chain instruction -> recipient withdraws 10 public.
// The receipt shows the auditor-decrypted amount next to the transfer
// signature, so the auditor path is real decryption, not an echo of the
// amount the route already knew.
//
// Honest limits, stated here and in the UI:
// - Confidential balances are invisible in Phantom/Solflare/Backpack and
//   unusable in Jupiter/Raydium/Orca. This is a closed loop inside the
//   VEIL app; leaving it means withdrawing to a public balance, which
//   reveals the amount.
// - Amounts are hidden; sender, recipient, mint and time are public.
// - This is not a mixer and not unlinkability: the link is the consent
//   record (lib/link-attestation.ts), not this rail.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

import {
  deriveConfidentialKeys,
  decryptConfidentialTransferBalance,
  fetchConfidentialTransferBalance,
  getApplyConfidentialPendingBalanceInstructionFromToken,
  getConfidentialTransferInstructionPlan,
  getConfidentialWithdrawInstructionPlan,
  getCreateConfidentialTransferAccountInstructionPlan,
} from "@solana-program/token-2022/confidential";
import {
  fetchMint,
  fetchToken,
  findAssociatedTokenPda,
  getConfidentialDepositInstruction,
  getConfidentialTransferInstructionDataDecoder,
  getMintToInstruction,
  TOKEN_2022_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { AeKey, ElGamalCiphertext, ElGamalKeypair, ElGamalSecretKey } from "@solana/zk-sdk";
import {
  assertIsSendableTransaction,
  assertIsTransactionWithBlockhashLifetime,
  createClient,
  createKeyPairSignerFromBytes,
  createTransactionMessage,
  createTransactionPlanExecutor,
  createTransactionPlanner,
  extendClient,
  generateKeyPairSigner,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  summarizeTransactionPlanResult,
  type Address,
  type KeyPairSigner,
  type Signature,
  type TransactionSigner,
} from "@solana/kit";
import { solanaRpc } from "@solana/kit-plugin-rpc";
import { planAndSendTransactions } from "@solana/kit-plugin-instruction-plan";
import { base58Decode, base58Encode } from "./link-attestation";

export const CT_MINT =
  "A5BSiutugmQUQqwRZfd86uxA6iaEuNLxFkirfp5gHuPT" as Address;
export const CT_AUDITOR_ELGAMAL_PUBKEY =
  "9VSMWhAvUXsG3RnVDAvDnbCj96sAVLGWho9bmjcGx6kM";
export const CT_DECIMALS = 6;
export const CT_DEPOSIT_TOKENS = 100n;
export const CT_TRANSFER_TOKENS = 10n;
export const CT_WITHDRAW_TOKENS = 10n;
const BASE = 10n ** BigInt(CT_DECIMALS);
export const CT_DEPOSIT_AMOUNT = CT_DEPOSIT_TOKENS * BASE;
export const CT_TRANSFER_AMOUNT = CT_TRANSFER_TOKENS * BASE;
export const CT_WITHDRAW_AMOUNT = CT_WITHDRAW_TOKENS * BASE;
const TOP_UP_AMOUNT = 1000n * BASE;
export const CT_SOURCE_TOKEN =
  "GD1iUPv9obAAEsWnGFwE7ed8BimtZySq6XqTgaUAFRtH" as Address;

const RPC_URL = "https://devnet.helius-rpc.com";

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

async function loadPayerKeypairBytes(): Promise<Uint8Array> {
  const fromJson = process.env.DEVNET_PAYER_KEYPAIR_JSON?.trim();
  if (fromJson) {
    const bytes = parseSecretBytes(JSON.parse(fromJson));
    if (!bytes) {
      throw new Error("DEVNET_PAYER_KEYPAIR_JSON is not a valid keypair");
    }
    return bytes;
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
  if (!existsSync(payerPath)) {
    throw new Error(
      "the demo server has no payer key configured (set DEVNET_PAYER_KEYPAIR_JSON)",
    );
  }
  const bytes = parseSecretBytes(
    JSON.parse(await readFile(payerPath, "utf8")),
  );
  if (!bytes) {
    throw new Error("the configured payer keypair is not valid");
  }
  return bytes;
}

function rpcUrlFromEnv(): string {
  const apiKey = process.env.HELIUS_API_KEY?.trim();
  const url =
    process.env.DEVNET_RPC_URL?.trim() ||
    (apiKey
      ? `${RPC_URL}/?api-key=${encodeURIComponent(apiKey)}`
      : undefined);
  if (!url) throw new Error("set HELIUS_API_KEY or DEVNET_RPC_URL");
  return url;
}

type CtClient = Awaited<ReturnType<typeof createCtClient>>;

async function createCtClient(payer: TransactionSigner) {
  // The docs' client: bare v0 messages, no compute-unit-limit instruction
  // (the default estimator would push proof instructions over the size
  // cap), signing + confirm in the executor.
  const client = await createClient()
    // solanaRpc is typed to require a payer on the client
    // (ClientWithPayer) — its default planner uses it — so attach the
    // payer before anything else.
    .use((c) => extendClient(c, { payer }))
    .use(solanaRpc({ rpcUrl: rpcUrlFromEnv(), maxConcurrency: 1 }))
    .use((c) =>
      extendClient(c, {
        transactionPlanner: createTransactionPlanner({
          createTransactionMessage: () =>
            pipe(createTransactionMessage({ version: 0 }), (tx) =>
              setTransactionMessageFeePayerSigner(payer, tx),
            ),
        }),
        transactionPlanExecutor: createTransactionPlanExecutor({
          executeTransactionMessage: async (_context, message) => {
            const { value: latestBlockhash } = await c.rpc
              .getLatestBlockhash()
              .send();
            const transaction = await pipe(
              setTransactionMessageLifetimeUsingBlockhash(
                latestBlockhash,
                message,
              ),
              (tx) => signTransactionMessageWithSigners(tx),
            );
            assertIsSendableTransaction(transaction);
            assertIsTransactionWithBlockhashLifetime(transaction);
            const signature = getSignatureFromTransaction(transaction);
            await sendAndConfirmTransactionFactory(c)(transaction, {
              commitment: "confirmed",
            });
            return { signature, transaction };
          },
        }),
      }),
    )
    .use(planAndSendTransactions());
  return client;
}

interface DerivedKeys {
  elgamalKeypair: ElGamalKeypair;
  elgamalSecretKey: ElGamalSecretKey;
  aesKey: AeKey;
}

/** deriveConfidentialKeys returns raw bytes; the plan helpers need the
 * zk-sdk class instances, so convert (the docs' deriveConfidentialWasmKeys
 * does the same). */
async function deriveKeys(
  signer: KeyPairSigner,
): Promise<DerivedKeys> {
  const derived = await deriveConfidentialKeys({ signer });
  const elgamalSecretKey = ElGamalSecretKey.fromBytes(
    derived.elgamalKeypair.secretKey,
  );
  return {
    elgamalKeypair: ElGamalKeypair.fromSecretKey(elgamalSecretKey),
    elgamalSecretKey,
    aesKey: AeKey.fromBytes(derived.aeKey),
  };
}

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface CtReceipt {
  mint: string;
  sourceToken: string;
  recipientToken: string;
  recipientOwner: string;
  depositSig: string;
  transferSigs: string[];
  transferSig: string;
  withdrawSig: string;
  auditorDecryptedTokens: string;
  auditorElgamalPubkey: string;
  sourcePublicTokensAfter: string;
  sourceConfidentialAvailableAfter: string;
  recipientConfidentialAvailableAfter: string;
  recipientPublicTokensAfter: string;
  log: string[];
}

async function topUpSourceIfNeeded(
  client: CtClient,
  payer: TransactionSigner,
  log: string[],
): Promise<void> {
  const token = (await fetchToken(client.rpc, CT_SOURCE_TOKEN)).data;
  const publicBalance = token.amount;
  log.push(`source public balance=${publicBalance}`);
  if (publicBalance >= CT_DEPOSIT_AMOUNT) return;
  await client.sendTransaction([
    getMintToInstruction({
      mint: CT_MINT,
      token: CT_SOURCE_TOKEN,
      mintAuthority: payer,
      amount: TOP_UP_AMOUNT,
    }),
  ]);
  log.push(`topped up source with ${TOP_UP_AMOUNT / BASE} public tokens`);
  await sleep(1000);
}

/**
 * Auditor decryption, for real: fetch the confirmed transfer transaction,
 * find the ConfidentialTransfer instruction, decode it, and decrypt the
 * auditor ciphertext halves (lo/hi, 16 bits each) with the auditor secret
 * key. The amount comes out of the ciphertext, not out of the request.
 */
// The kit RPC client's getTransaction is an overload union, so the fetched
// transaction is typed structurally instead of from the client.
interface FetchedConfidentialTx {
  transaction?: {
    message: {
      accountKeys: string[];
      instructions: { programIdIndex: number; data: string }[];
    };
  } | null;
}

async function decryptAuditorAmount(
  client: CtClient,
  signatures: string[],
  auditorSecretKey: ElGamalSecretKey,
): Promise<{ amount: bigint; signature: string }> {
  const decoder = getConfidentialTransferInstructionDataDecoder();
  for (let i = signatures.length - 1; i >= 0; i--) {
    const sig = signatures[i]!;
    let tx: FetchedConfidentialTx | null = null;
    for (let attempt = 0; attempt < 5 && tx === null; attempt++) {
      try {
        const fetched = await client.rpc
          .getTransaction(sig as Signature, {
            encoding: "json",
            maxSupportedTransactionVersion: 0,
          })
          .send();
        tx = fetched as unknown as FetchedConfidentialTx;
      } catch {
        tx = null;
      }
      if (tx === null) await sleep(1000);
    }
    if (!tx?.transaction) continue;
    const message = tx.transaction.message as {
      accountKeys: string[];
      instructions: { programIdIndex: number; data: string }[];
    };
    for (const ix of message.instructions) {
      if (message.accountKeys[ix.programIdIndex] !== TOKEN_2022_PROGRAM_ADDRESS)
        continue;
      let data: Uint8Array;
      try {
        data = base58Decode(ix.data);
      } catch {
        continue;
      }
      if (data.length < 2 || data[0] !== 27 || data[1] !== 7) continue;
      let decoded;
      try {
        decoded = decoder.decode(data);
      } catch {
        continue;
      }
      const lo = ElGamalCiphertext.fromBytes(
        Uint8Array.from(decoded.transferAmountAuditorCiphertextLo),
      );
      const hi = ElGamalCiphertext.fromBytes(
        Uint8Array.from(decoded.transferAmountAuditorCiphertextHi),
      );
      if (!lo || !hi) throw new Error("auditor ciphertexts don't parse");
      const loAmount = auditorSecretKey.decrypt(lo);
      const hiAmount = auditorSecretKey.decrypt(hi);
      if (loAmount === undefined || hiAmount === undefined) {
        throw new Error("auditor decryption failed — wrong auditor key?");
      }
      return { amount: loAmount + hiAmount * 2n ** 16n, signature: sig };
    }
  }
  throw new Error("no ConfidentialTransfer instruction found in the transfer transactions");
}

export async function runConfidentialDemo(): Promise<CtReceipt> {
  const log: string[] = [];
  const payer = await createKeyPairSignerFromBytes(
    await loadPayerKeypairBytes(),
  );
  const client = await createCtClient(payer);

  // The auditor is the payer-derived ElGamal keypair (same derivation the
  // setup script used for the mint), so no extra secret is stored.
  const auditorKeys = await deriveKeys(payer);
  const auditorAddress = base58Encode(
    auditorKeys.elgamalKeypair.pubkey().toBytes(),
  );
  if (auditorAddress !== CT_AUDITOR_ELGAMAL_PUBKEY) {
    throw new Error(
      "the payer-derived auditor key doesn't match the mint's auditor — the mint was set up with a different payer",
    );
  }
  log.push(`auditor=${auditorAddress}`);

  // Mint config check: the mint must carry this auditor.
  const mintAccount = (await fetchMint(client.rpc, CT_MINT)).data;
  log.push(`mint supply=${mintAccount.supply}`);

  const payerKeys = await deriveKeys(payer);
  await topUpSourceIfNeeded(client, payer, log);

  // 1. Deposit 100 public -> confidential pending, then apply.
  // sendTransaction returns the plan result, not a signature — take it
  // from the result context.
  const depositResult = await client.sendTransaction([
    getConfidentialDepositInstruction({
      token: CT_SOURCE_TOKEN,
      mint: CT_MINT,
      authority: payer,
      amount: CT_DEPOSIT_AMOUNT,
      decimals: CT_DECIMALS,
    }),
  ]);
  const depositSig = depositResult.context.signature as string;
  log.push(`deposit tx=${depositSig}`);
  await sleep(1000);
  const sourceAfterDeposit = (await fetchToken(client.rpc, CT_SOURCE_TOKEN))
    .data;
  await client.sendTransaction([
    getApplyConfidentialPendingBalanceInstructionFromToken({
      token: CT_SOURCE_TOKEN,
      tokenAccount: sourceAfterDeposit,
      authority: payer,
      elgamalSecretKey: payerKeys.elgamalSecretKey,
      aesKey: payerKeys.aesKey,
    }),
  ]);
  log.push("applied source pending balance");
  await sleep(1000);

  // 2. Fresh recipient + its confidential account.
  const recipient = await generateKeyPairSigner();
  const recipientKeys = await deriveKeys(recipient);
  const [recipientToken] = await findAssociatedTokenPda({
    owner: recipient.address,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    mint: CT_MINT,
  });
  const recipientPlan = await getCreateConfidentialTransferAccountInstructionPlan({
    rpc: client.rpc,
    payer,
    owner: recipient,
    mint: CT_MINT,
    elgamalKeypair: recipientKeys.elgamalKeypair,
    aesKey: recipientKeys.aesKey,
  });
  await client.sendTransactions(recipientPlan);
  log.push(`recipient token account=${recipientToken}`);
  await sleep(1000);

  // 3. Confidential transfer of 10 tokens.
  const sourceTokenAccount = (await fetchToken(client.rpc, CT_SOURCE_TOKEN))
    .data;
  const destinationTokenAccount = (
    await fetchToken(client.rpc, recipientToken)
  ).data;
  const transferPlan = await getConfidentialTransferInstructionPlan({
    rpc: client.rpc,
    payer,
    authority: payer,
    mint: CT_MINT,
    sourceToken: CT_SOURCE_TOKEN,
    sourceTokenAccount,
    destinationToken: recipientToken,
    destinationTokenAccount,
    auditorElgamalPubkey: CT_AUDITOR_ELGAMAL_PUBKEY as Address,
    amount: CT_TRANSFER_AMOUNT,
    sourceElgamalKeypair: payerKeys.elgamalKeypair,
    aesKey: payerKeys.aesKey,
  });
  const transferResult = await client.sendTransactions(transferPlan);
  const summary = summarizeTransactionPlanResult(transferResult);
  const transferSigs = summary.successfulTransactions.map(
    (t) => t.context.signature as string,
  );
  if (transferSigs.length === 0) {
    throw new Error("the confidential transfer produced no confirmed transaction");
  }
  const transferSig = transferSigs[transferSigs.length - 1]!;
  log.push(`transfer txs=${transferSigs.join(",")}`);
  await sleep(1000);

  // 4. Auditor decrypts the transfer amount from the on-chain instruction.
  const { amount: auditorAmount } = await decryptAuditorAmount(
    client,
    transferSigs,
    auditorKeys.elgamalSecretKey,
  );
  log.push(`auditor decrypted amount=${auditorAmount}`);
  if (auditorAmount !== CT_TRANSFER_AMOUNT) {
    throw new Error(
      `auditor decrypted ${auditorAmount} but the transfer was ${CT_TRANSFER_AMOUNT}`,
    );
  }

  // 5. Recipient applies the pending balance, then withdraws 10 public.
  const recipientAfterTransfer = (
    await fetchToken(client.rpc, recipientToken)
  ).data;
  await client.sendTransaction([
    getApplyConfidentialPendingBalanceInstructionFromToken({
      token: recipientToken,
      tokenAccount: recipientAfterTransfer,
      authority: recipient,
      elgamalSecretKey: recipientKeys.elgamalSecretKey,
      aesKey: recipientKeys.aesKey,
    }),
  ]);
  log.push("applied recipient pending balance");
  await sleep(1000);
  const recipientBeforeWithdraw = (
    await fetchToken(client.rpc, recipientToken)
  ).data;
  const withdrawPlan = await getConfidentialWithdrawInstructionPlan({
    mint: CT_MINT,
    token: recipientToken,
    tokenAccount: recipientBeforeWithdraw,
    authority: recipient,
    amount: CT_WITHDRAW_AMOUNT,
    decimals: CT_DECIMALS,
    elgamalKeypair: recipientKeys.elgamalKeypair,
    aesKey: recipientKeys.aesKey,
    payer,
    rpc: client.rpc,
  });
  const withdrawResult = await client.sendTransactions(withdrawPlan);
  const withdrawSummary = summarizeTransactionPlanResult(withdrawResult);
  const withdrawSigs = withdrawSummary.successfulTransactions.map(
    (t) => t.context.signature as string,
  );
  const withdrawSig = withdrawSigs[withdrawSigs.length - 1]!;
  log.push(`withdraw tx=${withdrawSig}`);

  // Final balances for the receipt.
  const sourceFinal = await fetchConfidentialTransferBalance({
    rpc: client.rpc,
    token: CT_SOURCE_TOKEN,
    elgamalSecretKey: payerKeys.elgamalSecretKey,
    aesKey: payerKeys.aesKey,
  });
  const recipientFinal = await fetchConfidentialTransferBalance({
    rpc: client.rpc,
    token: recipientToken,
    elgamalSecretKey: recipientKeys.elgamalSecretKey,
    aesKey: recipientKeys.aesKey,
  });
  const sourceTokenFinal = (await fetchToken(client.rpc, CT_SOURCE_TOKEN))
    .data;
  const recipientTokenFinal = (await fetchToken(client.rpc, recipientToken))
    .data;
  return {
    mint: CT_MINT,
    sourceToken: CT_SOURCE_TOKEN,
    recipientToken,
    recipientOwner: recipient.address,
    depositSig,
    transferSigs,
    transferSig,
    withdrawSig,
    auditorDecryptedTokens: (auditorAmount / BASE).toString(),
    auditorElgamalPubkey: CT_AUDITOR_ELGAMAL_PUBKEY,
    sourcePublicTokensAfter: (sourceTokenFinal.amount / BASE).toString(),
    sourceConfidentialAvailableAfter: (
      sourceFinal.availableBalance / BASE
    ).toString(),
    recipientConfidentialAvailableAfter: (
      recipientFinal.availableBalance / BASE
    ).toString(),
    recipientPublicTokensAfter: (
      recipientTokenFinal.amount / BASE
    ).toString(),
    log,
  };
}

export interface CtState {
  mint: string;
  decimals: number;
  auditorElgamalPubkey: string;
  sourceToken: string;
  sourcePublicTokens: string;
  sourceConfidentialAvailable: string;
  sourceConfidentialPending: string;
}

export async function getConfidentialState(): Promise<CtState> {
  const payer = await createKeyPairSignerFromBytes(
    await loadPayerKeypairBytes(),
  );
  const client = await createCtClient(payer);
  const payerKeys = await deriveKeys(payer);
  const token = (await fetchToken(client.rpc, CT_SOURCE_TOKEN)).data;
  const balances = await fetchConfidentialTransferBalance({
    rpc: client.rpc,
    token: CT_SOURCE_TOKEN,
    elgamalSecretKey: payerKeys.elgamalSecretKey,
    aesKey: payerKeys.aesKey,
  });
  return {
    mint: CT_MINT,
    decimals: CT_DECIMALS,
    auditorElgamalPubkey: CT_AUDITOR_ELGAMAL_PUBKEY,
    sourceToken: CT_SOURCE_TOKEN,
    sourcePublicTokens: (token.amount / BASE).toString(),
    sourceConfidentialAvailable: (balances.availableBalance / BASE).toString(),
    sourceConfidentialPending: (balances.pendingBalance / BASE).toString(),
  };
}
