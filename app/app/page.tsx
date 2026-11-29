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
      <Link href="/" className="fine">← VEIL Private Pay</Link>
      <h1>Private Pay — devnet demo</h1>
      <p>
        <span className={mode === "live" ? "badge live" : "badge demo"}>
          {mode === "live" ? "● LIVE — devnet" : "● DEMO MODE — payer not funded yet"}
        </span>
      </p>
      <div className="statusline">
        Payer (devnet only): <span className="mono">{PAYER}</span>
        <br />
        Balance:{" "}
        {status === null
          ? "checking…"
          : status.balanceSol === null
            ? "RPC unreachable — check the server"
            : `${status.balanceSol} SOL`}
        {" · "}
        <a href={status?.explorer ?? `${EXPLORER}/address/${PAYER}?cluster=devnet`} target="_blank" rel="noreferrer">
          Explorer ↗
        </a>
        <br />
        <span className="fine">
          {mode === "demo"
            ? "Fund this address with devnet SOL (faucet.solana.com) and the same buttons run the real Rings flow. Until then every step below is simulated and labelled demo."
            : status?.canExecute
              ? "Funded. The buttons below run the real Helius Rings example on devnet."
              : "Funded. This hosted site shows the real balance and the past real transactions below, but it cannot run a new loop — the Rings scripts need a local setup (see the README)."}
        </span>
      </div>

      <div className="statusline">
        Persona: <strong>DAILY</strong> — everyday payments (API and DEFI live in
        the Midnight baseline, not in this Solana demo)
        <br />
        Private wallet (DAILY):{" "}
        <a href={`${EXPLORER}/address/${PRIVATE_WALLET}?cluster=devnet`} target="_blank" rel="noreferrer">
          <span className="mono">{PRIVATE_WALLET.slice(0, 12)}…{PRIVATE_WALLET.slice(-6)} ↗</span>
        </a>
      </div>

      <div className="btnrow">
        <button className="btn" onClick={runLoop} disabled={busy !== null}>
          {busy === "run" ? "Running…" : "Run demo loop: deposit → transfer → withdraw"}
        </button>
        <button className="btn ghost" onClick={sync} disabled={busy !== null}>
          {busy === "sync" ? "Syncing…" : "Sync balance / decrypt"}
        </button>
        <button className="btn ghost" onClick={refresh}>Check funding</button>
      </div>

      <h2>Steps</h2>
      {steps.map((s) => (
        <div className="card" key={s.name} style={{ marginBottom: 10 }}>
          <h3>{s.name} — {s.amountSol} SOL</h3>
          <p>Status: {s.status}</p>
          {s.note ? <p>{s.note}</p> : null}
        </div>
      ))}

      <h2>Public view vs my view</h2>
      <div className="split">
        <div className="card public-view">
          <h3>Public explorer view</h3>
          <p>Confidential transfer</p>
          <p className="big">amount: ???</p>
          <p className="fine">Asset + amount encrypted. Sender/recipient visible.</p>
        </div>
        <div className="card my-view">
          <h3>My view (viewing key)</h3>
          <p>Decrypted private balance</p>
          <p className="big">{decrypted ?? "—"}</p>
          <p className="fine">Only the owner (and an approved auditor) can read it.</p>
        </div>
      </div>
      <p className="fine">SELECTIVE DISCLOSURE. NOT ALL-OR-NOTHING ACCESS. A MOMENT, NOT YOUR WHOLE IDENTITY.</p>

      {sigs.length > 0 && (
        <>
          <h2>Devnet transactions</h2>
          {sigs.map((sig) => (
            <p key={sig} className="mono">
              <a href={`${EXPLORER}/tx/${sig}?cluster=devnet`} target="_blank" rel="noreferrer">
                {sig} ↗
              </a>
            </p>
          ))}
        </>
      )}

      <h2>Real devnet transactions — 2026-11-29 local run</h2>
      <p className="fine">
        Run locally (register → deposit → confidential transfer → withdraw).
        {status?.canExecute
          ? "This site can also start a new loop with the buttons above — it runs the same Rings flow directly on devnet."
          : "This hosted site cannot start a new loop — it shows these past transactions and the live balance above."}
      </p>
      {PAST_TXS.map((tx) => (
        <p key={tx.sig} className="mono">
          {tx.label} —{" "}
          <a href={`${EXPLORER}/tx/${tx.sig}?cluster=devnet`} target="_blank" rel="noreferrer">
            {tx.sig.slice(0, 12)}…{tx.sig.slice(-6)} ↗
          </a>
        </p>
      ))}

      {log && (
        <>
          <h2>Log</h2>
          <pre className="log">{log}</pre>
        </>
      )}

      <footer>
        <p className="fine">
          Devnet only — never mainnet. Amounts: deposit 0.01, transfer 0.003,
          withdraw 0.003 SOL. Rings program{" "}
          <span className="mono">ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW</span>.
          Demo steps are labelled demo until the payer is funded; nothing here
          fakes a transaction. Research prototype, not production anonymity.
        </p>
      </footer>
    </main>
  );
}
