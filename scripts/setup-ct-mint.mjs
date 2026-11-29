// One-time demo-mint setup for the Stage B confidential-token thin slice.
// Run once from the repo dir:  node scripts/setup-ct-mint.mjs
// Prints the mint address, source token account, and auditor pubkey.
// Hardcode the mint address into lib/confidential-token.ts afterwards.
// The auditor is the payer-derived ElGamal keypair (deriveConfidentialKeys
// over the payer signer), so no extra secret needs storing: the route
// re-derives it from the payer key at runtime.
// Re-run safe: set CT_MINT=<existing mint address> to reuse a mint.
import { readFileSync } from "node:fs";
import {
  deriveConfidentialKeys,
  getCreateConfidentialTransferAccountInstructionPlan,
} from "@solana-program/token-2022/confidential";
import {
  findAssociatedTokenPda,
  getCreateMintInstructionPlan,
  getMintToInstruction,
} from "@solana-program/token-2022";
import { AeKey, ElGamalKeypair, ElGamalSecretKey } from "@solana/zk-sdk";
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
  some,
} from "@solana/kit";
import { solanaRpc } from "@solana/kit-plugin-rpc";
import { planAndSendTransactions } from "@solana/kit-plugin-instruction-plan";

const PAYER_JSON = "/home/hatch/workspace/dev3pack-veil-solana-spike/payer.json";
const DECIMALS = 6;
const MINT_SUPPLY = 1000n * 10n ** BigInt(DECIMALS); // 1,000 tokens, public

function rpcUrlFromEnv() {
  const env = readFileSync(
    "/home/hatch/workspace/dev3pack-veil-solana-spike/.env",
    "utf8",
  );
  const m = env.match(/^HELIUS_API_KEY=(.+)$/m);
  if (!m) throw new Error("HELIUS_API_KEY not in spike .env");
  return `https://devnet.helius-rpc.com/?api-key=${encodeURIComponent(m[1].trim())}`;
}

const payerBytes = new Uint8Array(JSON.parse(readFileSync(PAYER_JSON, "utf8")));
const payer = await createKeyPairSignerFromBytes(payerBytes);
console.log("payer:", payer.address);

const client = await createClient()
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

// Auditor = payer-derived ElGamal keypair. Deterministic from the payer
// signer, so the route can re-derive it without storing another secret.
const { elgamalKeypair: auditor, aesKey: _auditorAes } =
  await deriveConfidentialKeys({ signer: payer });
console.log("auditor elgamal pubkey:", auditor.elgamalPubkey);

const mint = await generateKeyPairSigner();
let mintAddress = process.env.CT_MINT ?? null;
if (!mintAddress) {
  const mintPlan = await getCreateMintInstructionPlan(client, {
    payer,
    newMint: mint,
    decimals: DECIMALS,
    mintAuthority: payer,
    extensions: [
      {
        __kind: "ConfidentialTransferMint",
        authority: some(payer.address),
        autoApproveNewAccounts: true,
        auditorElgamalPubkey: some(auditor.elgamalPubkey),
      },
    ],
  });
  await client.sendTransaction(mintPlan);
  mintAddress = mint.address;
  console.log("mint created:", mintAddress);
} else {
  console.log("reusing mint:", mintAddress);
}

// Source confidential account, owned by the payer.
// deriveConfidentialKeys returns raw bytes — the plan helpers need the
// zk-sdk class instances (ElGamalKeypair / AeKey), so convert first.
const derived = await deriveConfidentialKeys({ signer: payer });
const elgamalSecretKey = ElGamalSecretKey.fromBytes(derived.elgamalKeypair.secretKey);
const elgamalKeypair = ElGamalKeypair.fromSecretKey(elgamalSecretKey);
const aesKey = AeKey.fromBytes(derived.aeKey);
const [sourceToken] = await findAssociatedTokenPda({
  owner: payer.address,
  tokenProgram: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  mint: mintAddress,
});
const acctPlan = await getCreateConfidentialTransferAccountInstructionPlan({
  rpc: client.rpc,
  payer,
  owner: payer,
  mint: mintAddress,
  elgamalKeypair,
  aesKey,
});
await client.sendTransaction(acctPlan);
console.log("source token account:", sourceToken);

// Mint 1,000 public tokens into the source account.
await client.sendTransaction([
  getMintToInstruction({
    mint: mintAddress,
    token: sourceToken,
    mintAuthority: payer,
    amount: MINT_SUPPLY,
  }),
]);
console.log("minted 1000 public tokens to source");
console.log(
  JSON.stringify(
    {
      mint: mintAddress,
      sourceToken,
      auditorElgamalPubkey: auditor.elgamalPubkey,
      decimals: DECIMALS,
    },
    null,
    2,
  ),
);
process.exit(0);
