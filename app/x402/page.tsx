"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createVeilClient } from "@/lib/veil-sdk/browser";
import {
  formatSol,
  parseSolToLamports,
  todaySpent,
  type LinkRecord,
  type PersonaProfile,
  type PersonaStore,
} from "@/lib/veil-sdk/core";
import { CAP_ENFORCEMENT_LABEL } from "@/lib/veil-ring-policy";
import {
  linkRecordsOf,
  loadStore,
  saveStore,
  setActivePersona,
  suggestCodename,
  updateProfile,
} from "@/lib/veil-sdk/browser/personas";

const EXPLORER = "https://explorer.solana.com";
const RESOURCE_PATH = "/api/x402/resource";
const PREMIUM_PATH = "/api/x402/resource-premium";

interface ReceiptView {
  signature: string;
  slot: number | null;
  amountLamports: number;
  decryptedAmountLamports: number | null;
  linkVerified: boolean | null;
  resource: { title?: string; body?: string; price?: string } | null;
  resourcePath: string;
}

export default function X402DemoPage() {
  const [store, setStore] = useState<PersonaStore | null>(null);
  const [storeSaved, setStoreSaved] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  const [presentLink, setPresentLink] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [codename, setCodename] = useState("");
  const [perTxCap, setPerTxCap] = useState("0.005");
  const [dailyCap, setDailyCap] = useState("0.01");

  useEffect(() => {
    setStore(loadStore());
  }, []);

  const persist = (next: PersonaStore) => {
    setStore(next);
    setStoreSaved(saveStore(next));
  };

  const apiPersona: PersonaProfile | null =
    store?.profiles.find((p) => p.type === "agent") ?? null;
  const activeApi: PersonaProfile | null =
    store && apiPersona && store.activeId === apiPersona.id ? apiPersona : null;

  const activeLinks: LinkRecord[] = apiPersona
    ? linkRecordsOf(apiPersona).filter(
        (r) => r.status === "active" && r.expiresAt > Date.now(),
      )
    : [];
  const linkToPresent =
    presentLink && activeLinks.length > 0 ? activeLinks[0]! : null;

  async function createPersona() {
    if (!store) return;
    setError(null);
    const perTx = parseSolToLamports(perTxCap);
    const daily = parseSolToLamports(dailyCap);
    if (!codename.trim()) {
      setError("Give the agent a codename first.");
      return;
    }
    if (perTx === null || daily === null) {
      setError("Caps must be positive SOL amounts.");
      return;
    }
    setBusy("create");
    try {
      const client = createVeilClient();
      const profile = await client.personas.create({
        name: codename.trim(),
        perTxCapLamports: perTx,
        dailyCapLamports: daily,
        storage: "device",
      });
      persist(
        setActivePersona(
          { ...store, profiles: [...store.profiles, profile] },
          profile.id,
        ),
      );
      setShowCreate(false);
    } catch (e) {
      setError((e as Error)?.message ?? "Could not create the persona.");
    } finally {
      setBusy(null);
    }
  }

  async function pay(resourcePath: string, label: string) {
    if (!store || !apiPersona) {
      setError("Create an agent persona first — the demo agent pays.");
      return;
    }
    if (apiPersona.status !== "active") {
      setError("This persona is revoked. It can't pay anymore.");
      return;
    }
    setError(null);
    setReceipt(null);
    setSteps([`Requesting ${label}…`]);
    setBusy(resourcePath);
    try {
      const client = createVeilClient();
      const result = await client.x402.fetch(resourcePath, {
        persona: apiPersona,
        presentLink: linkToPresent,
      });
      const receipt = result.receipt;
      const updatedPersona = result.updatedPersona;
      if (!receipt || !updatedPersona) {
        setSteps((s) => [...s, "The resource needed no payment."]);
        return;
      }
      setSteps((s) => [
        ...s,
        "402 received — the server asked for payment.",
        "Policy check passed on this device.",
        `Payment sent: ${receipt.signature}`,
        "Server verified the payment and returned the resource.",
      ]);
      const r = receipt;
      setReceipt({
        signature: r.signature,
        slot: r.slot,
        amountLamports: r.amountLamports,
        decryptedAmountLamports: r.decryptedAmountLamports,
        linkVerified: r.linkVerified,
        resource: (r.resource as ReceiptView["resource"]) ?? null,
        resourcePath,
      });
      persist(updateProfile(store, apiPersona.id, () => updatedPersona));
    } catch (e) {
      const err = e as { code?: string; message?: string };
      if (err.code === "POLICY_CAP_EXCEEDED") {
        // The policy check ran on this device BEFORE any chain call.
        // Nothing was paid, nothing is on-chain.
        setSteps((s) => [
          ...s,
          "Policy check blocked the payment — nothing touched the chain.",
        ]);
        setError(
          err.message ?? "Over the cap for this persona.",
        );
      } else {
        setError(err.message ?? "The payment failed.");
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="x402-page">
      <section className="card x402-panel">
        <p className="eyebrow">x402 · Stage D thin slice</p>
        <h2>Pay with VEIL, privately.</h2>
        <p className="fine">
          An agent pays for a resource with the VEIL private rail, over
          x402. The price is public — the payer is not. The seller decrypts
          the amount to verify the payment; nobody else sees it.{" "}
          {CAP_ENFORCEMENT_LABEL}: caps are checked on this device before a
          payment runs. They are not enforced on-chain.
        </p>
        <p className="fine">
          Custodial demo: the demo server holds the funds and executes the
          transfer. Your device key proves the persona authorized the
          payment. A wallet-held persona will sign and fund its own transfer
          once wallet signing lands.{" "}
          <Link href="/app">Back to the demo →</Link>
        </p>
        {!storeSaved ? (
          <p className="fine">
            This browser blocked local storage — personas won&apos;t survive
            a reload.
          </p>
        ) : null}
        {error ? (
          <p className="run-error" role="alert">
            {error}
          </p>
        ) : null}
        {store === null ? (
          <p className="fine">Loading personas…</p>
        ) : !apiPersona ? (
          <>
            {!showCreate ? (
              <div className="btnrow">
                <button
                  className="btn"
                  onClick={() => setShowCreate(true)}
                  disabled={busy !== null}
                >
                  Add an agent persona
                </button>
              </div>
            ) : (
              <div className="persona-form">
                <label className="field">
                  Codename
                  <span className="field-row">
                    <input
                      value={codename}
                      onChange={(e) =>
                        setCodename(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, ""),
                        )
                      }
                      placeholder="NIGHTINGALE"
                      maxLength={24}
                    />
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() =>
                        setCodename(
                          suggestCodename(
                            store.profiles.map((p) => p.codename ?? p.name),
                          ),
                        )
                      }
                    >
                      Suggest one
                    </button>
                  </span>
                </label>
                <div className="field-grid">
                  <label className="field">
                    Per-payment cap (SOL)
                    <input
                      value={perTxCap}
                      onChange={(e) => setPerTxCap(e.target.value)}
                      inputMode="decimal"
                      placeholder="0.005"
                    />
                  </label>
                  <label className="field">
                    Daily cap (SOL)
                    <input
                      value={dailyCap}
                      onChange={(e) => setDailyCap(e.target.value)}
                      inputMode="decimal"
                      placeholder="0.01"
                    />
                  </label>
                </div>
                <div className="btnrow">
                  <button
                    className="btn"
                    onClick={createPersona}
                    disabled={busy !== null}
                  >
                    {busy === "create" ? "Creating…" : "Create agent persona"}
                  </button>
                  <button
                    className="btn ghost"
                    onClick={() => setShowCreate(false)}
                    disabled={busy !== null}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="persona-list">
              <div className="persona-row active">
                <div className="persona-main">
                  <p className="persona-name">
                    {apiPersona.codename ?? apiPersona.name}{" "}
                    <span className="pill ok">● Active</span>{" "}
                    <span className="pill">Agent · API</span>
                  </p>
                  <p className="fine">
                    Per payment up to{" "}
                    {apiPersona.perTxCapLamports !== null
                      ? formatSol(apiPersona.perTxCapLamports)
                      : "—"}{" "}
                    · {formatSol(todaySpent(apiPersona, Date.now()))} spent
                    today of{" "}
                    {apiPersona.dailyCapLamports !== null
                      ? formatSol(apiPersona.dailyCapLamports)
                      : "—"}
                    .
                  </p>
                  <p className="fine mono">
                    Shielded: {apiPersona.shieldedSolanaAddress.slice(0, 8)}…
                    {apiPersona.shieldedSolanaAddress.slice(-6)}
                  </p>
                </div>
                <div className="persona-actions">
                  {activeApi ? (
                    <span className="pill ok">Paying as this persona</span>
                  ) : (
                    <button
                      className="btn ghost small"
                      onClick={() =>
                        persist(setActivePersona(store, apiPersona.id))
                      }
                      disabled={busy !== null}
                    >
                      Use this one
                    </button>
                  )}
                </div>
              </div>
            </div>

            {activeLinks.length > 0 ? (
              <label className="field">
                <span className="field-row">
                  <input
                    type="checkbox"
                    checked={presentLink}
                    onChange={(e) => setPresentLink(e.target.checked)}
                  />{" "}
                  Present the link record with DAILY ({activeLinks[0]!.scope}
                  , {activeLinks[0]!.personaBName} ↔{" "}
                  {activeLinks[0]!.personaAName})
                </span>
                <span className="fine">
                  The seller verifies the record&apos;s two signatures. Uncheck
                  it and the payment is simply anonymous.
                </span>
              </label>
            ) : (
              <p className="fine">
                No link record for this persona — the payment is anonymous.
                Make one on <Link href="/app">/app</Link> to present it here.
              </p>
            )}

            <div className="field-grid">
              <div className="card x402-resource">
                <p className="eyebrow">0.001 SOL</p>
                <h3>The private note</h3>
                <p className="fine">
                  A note that costs 0.001 SOL. Within the 0.005 SOL
                  per-payment cap — the agent pays and reads it.
                </p>
                <div className="btnrow">
                  <button
                    className="btn"
                    onClick={() => pay(RESOURCE_PATH, "The private note")}
                    disabled={busy !== null}
                  >
                    {busy === RESOURCE_PATH
                      ? "Paying…"
                      : "Pay 0.001 SOL with VEIL"}
                  </button>
                </div>
              </div>
              <div className="card x402-resource">
                <p className="eyebrow">0.01 SOL</p>
                <h3>The premium note</h3>
                <p className="fine">
                  A note that costs 0.01 SOL — above the per-payment cap. The
                  agent refuses it before anything touches the chain.
                </p>
                <div className="btnrow">
                  <button
                    className="btn ghost"
                    onClick={() => pay(PREMIUM_PATH, "The premium note")}
                    disabled={busy !== null}
                  >
                    {busy === PREMIUM_PATH
                      ? "Checking…"
                      : "Pay 0.01 SOL with VEIL"}
                  </button>
                </div>
              </div>
            </div>

            {steps.length > 0 ? (
              <div className="log" aria-live="polite">
                {steps.map((s, i) => (
                  <p key={i} className="mono">
                    {s}
                  </p>
                ))}
              </div>
            ) : null}

            {receipt ? (
              <div className="ct-receipt x402-receipt">
                <p className="eyebrow">Receipt · {receipt.resourcePath}</p>
                <h3>{receipt.resource?.title ?? "Paid."}</h3>
                {receipt.resource?.body ? (
                  <p className="fine">{receipt.resource.body}</p>
                ) : null}
                <p className="fine">
                  Paid {formatSol(receipt.amountLamports)}. Seller decrypted:{" "}
                  {receipt.decryptedAmountLamports !== null
                    ? formatSol(receipt.decryptedAmountLamports)
                    : "could not decrypt"}{" "}
                  — the transfer amount only, not a balance.
                </p>
                <p className="fine">
                  Link:{" "}
                  {receipt.linkVerified === true
                    ? "presented and verified."
                    : receipt.linkVerified === false
                      ? "presented but did not verify."
                      : "none presented — anonymous payment."}
                </p>
                <p className="fine mono">
                  <a
                    href={`${EXPLORER}/tx/${receipt.signature}?cluster=devnet`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {receipt.signature.slice(0, 12)}…
                    {receipt.signature.slice(-8)} ↗
                  </a>
                  {receipt.slot !== null ? ` · slot ${receipt.slot}` : ""}
                </p>
              </div>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
}
