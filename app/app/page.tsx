"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

const PAYER = "4ReyXcbLd23LC9wW9576kxeU5hzJEJQk2aMiQp16dLhv";
const PRIVATE_WALLET = "4N4vA7wKvCKzJPJuNbDmG3bHsQv6wrmdnDDT3QfzMyZx";
const EXPLORER = "https://explorer.solana.com";

type Status = {
  mode: "live" | "demo";
  balanceSol: number | null;
  funded: boolean;
  canExecute: boolean;
  explorer: string;
};

// Real devnet transactions from the 2026-11-29 local run
// (register → deposit → confidential transfer → withdraw).
const PAST_TXS: { label: string; sig: string }[] = [
  { label: "Register private wallet", sig: "FzA6VSpdXvVRfUG5qWANxaT5gFTXbycFVsJ57zzfv3ZcZXSQCE1ZKw9hAZaYXv48F3jjaa6BJDskP49gng5jr6Q" },
  { label: "Deposit 0.01 SOL", sig: "7yUoq1QR4fhP2i2WuXnvoSVzhW8VXpbrdX4R5gQtWvHaqTmNamaoUNBzFS6tc7FtFQRbBKmhQvz7mgnS4W8Ta3J" },
  { label: "Confidential transfer 0.003 SOL", sig: "3cCf9FhFzWowdK5NeViK3vSQJw6P2AkfhRVxA6rCNz8p8GKdSYmajofBA1X5wzJwFweKxZt346CF92saC8C1ya3B" },
  { label: "Withdraw 0.003 SOL", sig: "F3kPXdVPSa9HV4QJtLWGbEmkc3SjpdCw9KtmNdamJFmf5pXuGnJD8tVdfJe38Uekr4FjbyMSNCPdGHTDEsZC6r8" },
];

type Step = { name: string; amountSol: number; status: string; note?: string };

function pillFor(status: string) {
  if (status.includes("confirmed")) return "pill ok";
  if (status.includes("demo")) return "pill run";
  return "pill wait";
}

export default function AppPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[]>([
    { name: "Deposit", amountSol: 0.01, status: "waiting" },
    { name: "Confidential transfer", amountSol: 0.003, status: "waiting" },
    { name: "Withdraw", amountSol: 0.003, status: "waiting" },
  ]);
  const [sigs, setSigs] = useState<string[]>([]);
  const [log, setLog] = useState("");
  const [decrypted, setDecrypted] = useState<string | null>(null);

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

  const demoSteps: Step[] = [
    { name: "Deposit", amountSol: 0.01, status: "demo — simulated", note: "public: sender + amount visible" },
    { name: "Confidential transfer", amountSol: 0.003, status: "demo — simulated", note: "public: sender + recipient only — amount hidden" },
    { name: "Withdraw", amountSol: 0.003, status: "demo — simulated", note: "back to a public address" },
  ];

  async function runLoop() {
    setBusy("run");
    setLog("");
    setSigs([]);
    try {
      const res = await fetch("/api/run", { method: "POST" });
      const data = await res.json();
      if (data.mode === "demo") {
        setSteps(demoSteps);
        setDecrypted("0.007 SOL after transfer (illustrative, before withdraw) — 0.004 SOL after withdraw");
        setLog(data.error ?? "Demo mode — payer not funded yet.");
      } else {
        setSteps([
          { name: "Deposit", amountSol: 0.01, status: data.ok ? "confirmed on devnet" : "not run — see log" },
          { name: "Confidential transfer", amountSol: 0.003, status: data.ok ? "confirmed on devnet" : "not run — see log" },
          { name: "Withdraw", amountSol: 0.003, status: data.ok ? "confirmed on devnet" : "not run — see log" },
        ]);
        setSigs(data.signatures ?? []);
        // NB: `??` would keep an empty output string and swallow the error.
        setLog(data.output || data.error || "");
        if (data.ok) setDecrypted("decrypted after sync — press Sync balance");
      }
    } catch (e) {
      setLog(String(e));
    } finally {
      setBusy(null);
      refresh();
    }
  }

  async function sync() {
    setBusy("sync");
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const data = await res.json();
      if (data.mode === "demo") {
        setDecrypted("0.007 SOL after transfer (illustrative, before withdraw) — 0.004 SOL after withdraw");
        setLog(data.error ?? "");
      } else {
        // NB: `??` would keep an empty output string and swallow the error.
        setLog(data.output || data.error || "");
        setDecrypted(data.ok ? "see log — decrypted balance from sync_balance.ts" : "sync failed — see log");
      }
    } catch (e) {
      setLog(String(e));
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
            {mode === "live" ? "Live — devnet" : "Demo mode — payer not funded yet"}
          </span>
        </div>
      </header>

      <p className="eyebrow">Demo app · DAILY persona</p>
      <h1>Private Pay — devnet demo</h1>
      <p className="lede">
        One loop, three real transactions: deposit, confidential transfer,
        withdraw — then decrypt your own balance.
      </p>

      <section className="card status-panel">
        <div className="status-grid">
          <div>
            <p className="eyebrow">Devnet payer balance</p>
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
            {status === null || status.balanceSol === null ? (
              <p className="fine">RPC unreachable — check the server.</p>
            ) : null}
          </div>
          <div className="kv">
            <p>
              Payer (devnet only): <span className="mono">{PAYER.slice(0, 12)}…{PAYER.slice(-6)}</span>{" "}
              <a href={status?.explorer ?? `${EXPLORER}/address/${PAYER}?cluster=devnet`} target="_blank" rel="noreferrer">
                Explorer ↗
              </a>
            </p>
            <p>
              Persona: <strong>DAILY</strong> — everyday payments (API and DEFI live in
              the Midnight baseline, not in this Solana demo)
            </p>
            <p>
              Private wallet (DAILY):{" "}
              <a href={`${EXPLORER}/address/${PRIVATE_WALLET}?cluster=devnet`} target="_blank" rel="noreferrer">
                <span className="mono">{PRIVATE_WALLET.slice(0, 12)}…{PRIVATE_WALLET.slice(-6)} ↗</span>
              </a>
            </p>
            <p className="fine">
              {mode === "demo"
                ? "Fund this address with devnet SOL (faucet.solana.com) and the same buttons run the real Rings flow. Until then every step below is simulated and labelled demo."
                : status?.canExecute
                  ? "Funded. The buttons below run the real Helius Rings example on devnet."
                  : "Funded. This hosted site shows the real balance and the past real transactions below, but it cannot run a new loop — the Rings scripts need a local setup (see the README)."}
            </p>
          </div>
        </div>
      </section>

      <section className="card action-panel">
        <div className="btnrow">
          <button className="btn" onClick={runLoop} disabled={busy !== null}>
            {busy === "run" ? "Running…" : "Run demo loop: deposit → transfer → withdraw"}
          </button>
          <button className="btn ghost" onClick={sync} disabled={busy !== null}>
            {busy === "sync" ? "Syncing…" : "Sync balance / decrypt"}
          </button>
          <button className="btn ghost" onClick={refresh}>Check funding</button>
        </div>
        <p className="fine" style={{ marginTop: 12 }}>
          A real loop takes ~10s warm, up to ~45s on a cold start. Nothing here fakes a transaction.
        </p>
      </section>

      <section className="section">
        <p className="eyebrow">The loop</p>
        <h2>Steps</h2>
        <div className="steps-row">
          {steps.map((s, i) => (
            <div className="card step-status" key={s.name}>
              <div className="row">
                <span className="step-num" style={{ fontSize: 28, marginBottom: 0 }}>0{i + 1}</span>
                <span className={pillFor(s.status)}>{s.status}</span>
              </div>
              <h3>{s.name}</h3>
              <span className="amt">{s.amountSol} SOL</span>
              {s.note ? <p className="fine">{s.note}</p> : null}
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <p className="eyebrow">The proof, side by side</p>
        <h2>Public view vs my view</h2>
        <div className="split">
          <div className="card public-view">
            <span className="seal">Sealed</span>
            <h3>Public explorer view</h3>
            <p>Confidential transfer</p>
            <p className="big">amount: ???</p>
            <p>Asset + amount encrypted. Sender/recipient visible.</p>
          </div>
          <div className="card my-view">
            <span className="seal">Unsealed · yours</span>
            <h3>My view (viewing key)</h3>
            <p>Decrypted private balance</p>
            <p className="big">{decrypted ?? "—"}</p>
            <p>Only the owner (and an approved auditor) can read it.</p>
          </div>
        </div>
        <p className="motto">Selective disclosure. Not all-or-nothing access. A moment, not your whole identity.</p>
      </section>

      {sigs.length > 0 && (
        <section className="section">
          <p className="eyebrow">Just now</p>
          <h2>Devnet transactions</h2>
          <div className="txlist">
            {sigs.map((sig) => (
              <div className="txrow" key={sig}>
                <span className="mono sig">{sig.slice(0, 16)}…{sig.slice(-8)}</span>
                <a href={`${EXPLORER}/tx/${sig}?cluster=devnet`} target="_blank" rel="noreferrer">Explorer ↗</a>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <p className="eyebrow">On-chain proof</p>
        <h2>Real devnet transactions — 2026-11-29 local run</h2>
        <p className="section-sub">
          Run locally (register → deposit → confidential transfer → withdraw).
          {status?.canExecute
            ? " This site can also start a new loop with the buttons above — it runs the same Rings flow directly on devnet."
            : " This hosted site cannot start a new loop — it shows these past transactions and the live balance above."}
        </p>
        <div className="txlist">
          {PAST_TXS.map((tx) => (
            <div className="txrow" key={tx.sig}>
              <span className="tx-label">{tx.label}</span>
              <span className="mono sig">{tx.sig.slice(0, 12)}…{tx.sig.slice(-6)}</span>
              <a href={`${EXPLORER}/tx/${tx.sig}?cluster=devnet`} target="_blank" rel="noreferrer">Explorer ↗</a>
            </div>
          ))}
        </div>
      </section>

      {log && (
        <section className="section">
          <p className="eyebrow">Terminal</p>
          <h2>Log</h2>
          <pre className="log">{log}</pre>
        </section>
      )}

      <footer className="dossier">
        <h3>Devnet only — never mainnet</h3>
        <p>
          Amounts: deposit 0.01, transfer 0.003,
          withdraw 0.003 SOL. Rings program{" "}
          <span className="mono">ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW</span>.
          Demo steps are labelled demo until the payer is funded; nothing here
          fakes a transaction. Research prototype, not production anonymity.
        </p>
      </footer>
    </main>
  );
}
