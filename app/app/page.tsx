"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

const PAYER = "4ReyXcbLd23LC9wW9576kxeU5hzJEJQk2aMiQp16dLhv";
const PRIVATE_WALLET = "4N4vA7wKvCKzJPJuNbDmG3bHsQv6wrmdnDDT3QfzMyZx";
const RING_PROGRAM = "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW";
const EXPLORER = "https://explorer.solana.com";

type Status = {
  mode: "live" | "demo";
  balanceSol: number | null;
  funded: boolean;
  canExecute: boolean;
  explorer: string;
};

// The receipt of the first real payment, run on devnet 2026-11-29:
// top up → pay privately → change back.
const PAST_TXS: { label: string; amount: string; sig: string }[] = [
  { label: "Private wallet opened", amount: "new shielded wallet", sig: "FzA6VSpdXvVRfUG5qWANxaT5gFTXbycFVsJ57zzfv3ZcZXSQCE1ZKw9hAZaYXv48F3jjaa6BJDskP49gng5jr6Q" },
  { label: "Top up", amount: "0.01 SOL", sig: "7yUoq1QR4fhP2i2WuXnvoSVzhW8VXpbrdX4R5gQtWvHaqTmNamaoUNBzFS6tc7FtFQRbBKmhQvz7mgnS4W8Ta3J" },
  { label: "Lunch payment", amount: "0.003 SOL · hidden", sig: "3cCf9FhFzWowdK5NeViK3vSQJw6P2AkfhRVxA6rCNz8p8GKdSYmajofBA1X5wzJwFweKxZt346CF92saC8C1ya3B" },
  { label: "Change back", amount: "0.003 SOL", sig: "F3kPXdVPSa9HV4QJtLWGbEmkc3SjpdCw9KtmNdamJFmf5pXuGnJD8tVdfJe38Uekr4FjbyMSNCPdGHTDEsZC6r8" },
];

const RECEIPT_LABELS = ["Top up", "Lunch payment", "Change back"];
const RECEIPT_AMOUNTS = ["0.01 SOL", "0.003 SOL · hidden", "0.003 SOL"];

type StepStatus = "waiting" | "in progress" | "paid" | "not run" | "demo";
type Step = { name: string; amountSol: number; status: StepStatus; note: string; sig?: string };

const FRESH_STEPS: Step[] = [
  { name: "Top up", amountSol: 0.01, status: "waiting", note: "Moves 0.01 SOL into your private balance. This part is public." },
  { name: "Pay privately", amountSol: 0.003, status: "waiting", note: "The amount stays hidden — only sender and recipient are visible." },
  { name: "Change back", amountSol: 0.003, status: "waiting", note: "Back to a public address. The rest stays private." },
];

function pillFor(status: StepStatus) {
  if (status === "paid") return "pill ok";
  if (status === "in progress" || status === "demo") return "pill run";
  return "pill wait";
}

function pillLabel(status: StepStatus) {
  if (status === "paid") return "● Paid";
  if (status === "in progress") return "◌ Paying…";
  if (status === "demo") return "Demo — simulated";
  if (status === "not run") return "○ Not run";
  return "○ Waiting";
}

/** The sync log prints `amount=<lamports>` per shielded balance — pull the SOL one out. */
function parsePrivateBalance(output: string): string | null {
  const solLine = output.match(/mint=So11111111111111111111111111111111111111112 amount=(\d+)/);
  const m = solLine ?? output.match(/amount=(\d+)/);
  if (!m) return null;
  const sol = Number(m[1]) / 1_000_000_000;
  return `${sol.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")} SOL`;
}

export default function AppPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"pay" | "balance" | "refresh" | null>(null);
  const [steps, setSteps] = useState<Step[]>(FRESH_STEPS);
  const [sigs, setSigs] = useState<string[]>([]);
  const [log, setLog] = useState("");
  const [privateBalance, setPrivateBalance] = useState<string | null>(null);
  const [privateNote, setPrivateNote] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/status");
      setStatus(await res.json());
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const checkBalance = useCallback(async (silent = false) => {
    if (!silent) setBusy("balance");
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const data = await res.json();
      if (data.mode === "demo") {
        setPrivateBalance("0.004 SOL");
        setPrivateNote("Illustrative — demo mode, nothing decrypted on-chain yet.");
        if (!silent) setLog(data.error ?? "");
      } else if (data.ok) {
        const parsed = parsePrivateBalance(data.output || "");
        setPrivateBalance(parsed);
        setPrivateNote(parsed ? "Decrypted with your viewing key — only you (and an approved auditor) can read it." : "No shielded balance found yet.");
        if (!silent) setLog(data.output || data.error || "");
      } else {
        setPrivateNote("Could not decrypt just now — try again.");
        if (!silent) setLog(data.output || data.error || "");
      }
    } catch (e) {
      setPrivateNote("Could not reach the server — try again.");
      if (!silent) setLog(String(e));
    } finally {
      if (!silent) setBusy(null);
    }
  }, []);

  async function payForLunch() {
    setBusy("pay");
    setLog("");
    setRunError(null);
    setSigs([]);
    setSteps([
      { ...FRESH_STEPS[0], status: "in progress" },
      FRESH_STEPS[1],
      FRESH_STEPS[2],
    ]);
    try {
      const res = await fetch("/api/run", { method: "POST" });
      const data = await res.json();
      if (data.mode === "demo") {
        setSteps(FRESH_STEPS.map((s) => ({ ...s, status: "demo" as StepStatus, note: "Simulated — fund the wallet with devnet SOL to run it for real." })));
        setPrivateBalance("0.004 SOL");
        setPrivateNote("Illustrative — demo mode, nothing decrypted on-chain yet.");
        setLog(data.error ?? "Demo mode — wallet needs devnet SOL first.");
      } else {
        const newSigs: string[] = data.signatures ?? [];
        setSteps(FRESH_STEPS.map((s, i) => ({
          ...s,
          status: (data.ok ? "paid" : "not run") as StepStatus,
          sig: newSigs[i],
          note: data.ok ? s.note : "Not run — see the run log in Technical details.",
        })));
        setSigs(newSigs);
        // NB: `??` would keep an empty output string and swallow the error.
        setLog(data.output || data.error || "");
        if (!data.ok) {
          setRunError("The payment didn't go through — try again. If it keeps failing, the run log in Technical details has the details.");
        }
        if (data.ok) {
          refresh();
          // Decrypt the change that stayed private, so "My private balance" updates.
          await checkBalance(true);
        }
      }
    } catch (e) {
      setRunError("Could not reach the server — check your connection and try again.");
      setLog(String(e));
      setSteps(FRESH_STEPS.map((s) => ({ ...s, status: "not run" as StepStatus })));
    } finally {
      setBusy(null);
    }
  }

  const mode = status?.mode ?? "demo";

  return (
    <main className="wrap">
      <header className="topbar">
        <Link href="/" className="vl-wordmark" aria-label="VEIL home"><img src="/veil/wordmark.svg" alt="VEIL" width="126" height="33" /></Link>
        <div className="right">
          <span className={mode === "live" ? "badge live" : "badge demo"}>
            <span className="dot" />
            {mode === "live" ? "Live — devnet" : "Demo mode — wallet needs devnet SOL"}
          </span>
        </div>
      </header>

      <p className="eyebrow">Your DAILY wallet · Solana devnet</p>
      <h1>Pay for lunch, privately.</h1>
      <p className="lede">
        Imagine paying for lunch: top up 0.01 SOL, pay 0.003 privately, get
        0.003 back as change. This page runs that payment for real on devnet —
        the receipt below is the proof.
      </p>
      <p className="fine">One slice of Veil — the DAILY private-pay flow, built on Helius Rings.</p>

      <section className="card status-panel">
        <div className="status-grid">
          <div>
            <p className="eyebrow">My wallet</p>
            <p className="balance-big">
              {status === null
                ? "…"
                : status.balanceSol === null
                  ? "—"
                  : status.balanceSol}
              <small> SOL</small>
            </p>
            <p>
              <span className={status?.funded ? "pill ok" : "pill wait"}>
                {status?.funded ? "● Funded" : "○ Not funded"}
              </span>{" "}
              <span className="pill">{status?.canExecute ? "Runs on this site" : "Runs locally"}</span>
            </p>
            <p className="fine">Devnet SOL that funds the payment. Not real money.</p>
            {status === null ? (
              <p className="fine">Could not reach the server — check your connection and try again.</p>
            ) : status.balanceSol === null ? (
              <p className="fine">No balance to show yet — the demo wallet needs devnet SOL.</p>
            ) : null}
          </div>
          <div>
            <p className="eyebrow">My private balance</p>
            <p className="balance-big">
              {privateBalance ?? "—"}
            </p>
            <p className="fine">
              {privateNote ?? "Press “Check my private balance” below to decrypt it."}
            </p>
          </div>
        </div>
      </section>

      <section className="card action-panel">
        <div className="btnrow">
          <button className="btn" onClick={payForLunch} disabled={busy !== null}>
            {busy === "pay" ? "Paying…" : "Pay for lunch — 0.003 SOL"}
          </button>
          <button className="btn ghost" onClick={() => checkBalance(false)} disabled={busy !== null}>
            {busy === "balance" ? "Checking…" : "Check my private balance"}
          </button>
          <button className="btn ghost" onClick={async () => { setBusy("refresh"); await refresh(); setBusy(null); }} disabled={busy !== null}>
            {busy === "refresh" ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        <p className="fine" style={{ marginTop: 12 }}>
          A real payment takes ~10s warm, up to ~45s on a cold start. Nothing here fakes a transaction.
        </p>
        {runError ? (
          <p className="run-error" role="alert">{runError}</p>
        ) : null}
        {mode === "demo" ? (
          <p className="fine">
            Demo mode — fund {PAYER.slice(0, 8)}… with devnet SOL at faucet.solana.com and the same buttons run the real payment.
          </p>
        ) : null}
      </section>

      <section className="section">
        <p className="eyebrow">Your lunch, step by step</p>
        <h2>Top up → pay → change back</h2>
        <div className="steps-row">
          {steps.map((s, i) => (
            <div className="card step-status" key={s.name}>
              <div className="row">
                <span className="step-num" style={{ fontSize: 28, marginBottom: 0 }}>0{i + 1}</span>
                <span className={pillFor(s.status)}>{pillLabel(s.status)}</span>
              </div>
              <h3>{s.name}</h3>
              <span className="amt">{s.amountSol} SOL</span>
              <p className="fine">{s.note}</p>
              {s.sig ? (
                <p className="fine">
                  <a href={`${EXPLORER}/tx/${s.sig}?cluster=devnet`} target="_blank" rel="noreferrer">
                    View on explorer ↗
                  </a>
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <p className="eyebrow">The proof, side by side</p>
        <h2>What anyone sees vs what you see</h2>
        <div className="split">
          <div className="card public-view">
            <span className="seal">Sealed</span>
            <h3>What anyone sees</h3>
            <p>Lunch payment</p>
            <p className="big">amount: ???</p>
            <p>Amount encrypted. Sender and recipient are visible.</p>
          </div>
          <div className="card my-view">
            <span className="seal">Unsealed · yours</span>
            <h3>What you see</h3>
            <p>Your private balance</p>
            <p className="big">{privateBalance ?? "—"}</p>
            <p>Only you (and an approved auditor) can read it.</p>
          </div>
        </div>
        <p className="motto">Selective disclosure. Not all-or-nothing access. A moment, not your whole identity.</p>
      </section>

      {sigs.length > 0 && (
        <section className="section">
          <p className="eyebrow">Your receipt — just now</p>
          <h2>This payment, on devnet</h2>
          <div className="txlist">
            {sigs.map((sig, i) => (
              <div className="txrow" key={sig}>
                <span className="tx-label">{RECEIPT_LABELS[i] ?? `Step ${i + 1}`}</span>
                <span className="amt">{RECEIPT_AMOUNTS[i] ?? ""}</span>
                <span className="mono sig">{sig.slice(0, 12)}…{sig.slice(-6)}</span>
                <a href={`${EXPLORER}/tx/${sig}?cluster=devnet`} target="_blank" rel="noreferrer">View on explorer ↗</a>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <p className="eyebrow">Your receipt — 2026-11-29</p>
        <h2>The first time this payment ran</h2>
        <p className="section-sub">
          Top up, pay privately, change back — on devnet, for real. Use the
          buttons above to run the same payment again.
        </p>
        <div className="txlist">
          {PAST_TXS.map((tx) => (
            <div className="txrow" key={tx.sig}>
              <span className="tx-label">{tx.label}</span>
              <span className="amt">{tx.amount}</span>
              <span className="mono sig">{tx.sig.slice(0, 12)}…{tx.sig.slice(-6)}</span>
              <a href={`${EXPLORER}/tx/${tx.sig}?cluster=devnet`} target="_blank" rel="noreferrer">View on explorer ↗</a>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <details className="card" style={{ padding: "20px 24px" }}>
          <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 15 }}>
            Technical details
          </summary>
          <div className="kv" style={{ marginTop: 14 }}>
            <p>
              Rings program: <span className="mono">{RING_PROGRAM.slice(0, 12)}…{RING_PROGRAM.slice(-6)}</span>{" "}
              <a href={`${EXPLORER}/address/${RING_PROGRAM}?cluster=devnet`} target="_blank" rel="noreferrer">
                Explorer ↗
              </a>
            </p>
            <p>
              My wallet (devnet only): <span className="mono">{PAYER.slice(0, 12)}…{PAYER.slice(-6)}</span>{" "}
              <a href={status?.explorer ?? `${EXPLORER}/address/${PAYER}?cluster=devnet`} target="_blank" rel="noreferrer">
                Explorer ↗
              </a>
            </p>
            <p>
              Private wallet (DAILY):{" "}
              <a href={`${EXPLORER}/address/${PRIVATE_WALLET}?cluster=devnet`} target="_blank" rel="noreferrer">
                <span className="mono">{PRIVATE_WALLET.slice(0, 12)}…{PRIVATE_WALLET.slice(-6)} ↗</span>
              </a>
            </p>
            <p>
              Persona: <strong>DAILY</strong> — everyday payments. API and DeFi live in
              the Midnight baseline, not in this Solana demo.
            </p>
          </div>
          {log ? (
            <>
              <p className="eyebrow" style={{ marginTop: 18 }}>Run log</p>
              <pre className="log">{log}</pre>
            </>
          ) : null}
        </details>
      </section>

      <footer className="dossier">
        <h3>Devnet only — never mainnet</h3>
        <p>
          Demo funds, not real money. One slice of Veil — the DAILY
          private-pay flow, built on Helius Rings. Research prototype, not
          production anonymity.
        </p>
        <p className="fine" style={{ marginTop: 12 }}>
          <Link href="/">VEIL Private Pay</Link>
          {" · "}
          <a href="https://github.com/sapgun/veil-solana-privacy" target="_blank" rel="noreferrer">Source on GitHub ↗</a>
          {" · "}
          <a href="https://github.com/sapgun/veil-solana-privacy#readme" target="_blank" rel="noreferrer">Docs ↗</a>
          {" · "}
          <a href="https://x.com/0xSAPGUN" target="_blank" rel="noreferrer">X · @0xSAPGUN ↗</a>
        </p>
      </footer>
    </main>
  );
}
