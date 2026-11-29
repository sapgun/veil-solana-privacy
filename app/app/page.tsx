"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CT_DECIMALS,
  CT_MINT,
  type CtReceipt,
  type CtState,
} from "@/lib/confidential-token-client";
import {
  DEMO_TRANSFER_LAMPORTS,
  SUGGESTED_DAILY_CAP_LAMPORTS,
  SUGGESTED_PER_TX_CAP_LAMPORTS,
  canSpend,
  formatSol,
  parseSolToLamports,
  recordSpend,
  todaySpent,
  type PersonaProfile,
  type PersonaStore,
} from "@veil/sdk";
import { CAP_ENFORCEMENT_LABEL } from "@veil/sdk";
import {
  discardPersonaKey,
  exportPersonaBundle,
  importPersonaBundle,
  addLinkRecord,
  linkRecordsOf,
  loadStore,
  recordWithdrawal,
  revokePersona,
  saveStore,
  setActivePersona,
  suggestCodename,
  updateLinkRecord,
  updateProfile,
} from "@veil/sdk/browser";
import {
  createLinkRecord,
  DAILY_VERIFICATION_ADDRESS,
  linkExpiryText,
  recordHash,
  revokeLink,
  signRecordHash,
  signRecordHashWithSigner,
  verifyLinkRecord,
  type LinkCheck,
  type LinkRecord,
  type LinkScope,
} from "@veil/sdk";
import {
  connectWallet,
  disconnectWallet,
  getRegisteredWallets,
  supportsVeilWallet,
  WALLET_LINK_NOTE,
  type WalletAdapterSigner,
} from "@veil/sdk/browser";
import type { Wallet } from "@wallet-standard/core";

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

  // Personas (thin slice): profiles live on this device (localStorage).
  const [store, setStore] = useState<PersonaStore | null>(null);
  const [storeSaved, setStoreSaved] = useState(true);
  const [personaBusy, setPersonaBusy] = useState<"create" | "revoke" | "withdraw" | "export" | "import" | null>(null);
  const [personaError, setPersonaError] = useState<string | null>(null);
  const [personaNotice, setPersonaNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [codename, setCodename] = useState("");
  const [perTxCap, setPerTxCap] = useState(String(SUGGESTED_PER_TX_CAP_LAMPORTS / 1_000_000_000));
  const [dailyCap, setDailyCap] = useState(String(SUGGESTED_DAILY_CAP_LAMPORTS / 1_000_000_000));
  const [storageChoice, setStorageChoice] = useState<"device" | "server">("device");
  const [revokeArmed, setRevokeArmed] = useState(false);
  const [exportPass, setExportPass] = useState("");
  const [importPass, setImportPass] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);

  // Link consent records (Stage B): DAILY <-> API, off-chain, device-held.
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [linkScope, setLinkScope] = useState<LinkScope>("audit");
  const [linkChecks, setLinkChecks] = useState<Record<string, LinkCheck>>({});

  // Wallet (Stage D): an optional connected wallet signs DAILY's side
  // of a link record instead of the demo server. The demo runs without
  // one; connecting changes who signs, not who moves the demo funds.
  const [walletSigner, setWalletSigner] = useState<WalletAdapterSigner | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletChoices, setWalletChoices] = useState<Wallet[] | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);

  // Confidential token (Stage B): Token-2022 confidential transfer on a
  // demo mint, with a VEIL auditor key that decrypts transfer amounts.
  const [ctState, setCtState] = useState<CtState | null>(null);
  const [ctReceipt, setCtReceipt] = useState<CtReceipt | null>(null);
  const [ctBusy, setCtBusy] = useState(false);
  const [ctError, setCtError] = useState<string | null>(null);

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

  useEffect(() => {
    setStore(loadStore());
  }, []);

  const activePersona: PersonaProfile | null =
    store?.profiles.find((p) => p.id === store.activeId) ??
    store?.profiles[0] ??
    null;
  const apiPersona = store?.profiles.find((p) => p.type === "agent") ?? null;
  const dailyProfile = store?.profiles.find((p) => p.id === "daily") ?? null;
  const linkRecords: LinkRecord[] = apiPersona ? linkRecordsOf(apiPersona) : [];

  // Re-verify every link record whenever the store changes — a persona
  // revoke or an expiry flips the result without any record edit.
  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (!store || !apiPersona || !dailyProfile) {
        if (!cancelled) setLinkChecks({});
        return;
      }
      const out: Record<string, LinkCheck> = {};
      for (const r of linkRecordsOf(apiPersona)) {
        out[r.id] = await verifyLinkRecord(
          r,
          dailyProfile.status,
          apiPersona.status,
          Date.now(),
        );
      }
      if (!cancelled) setLinkChecks(out);
    }
    check();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  function b64decode(input: string): Uint8Array {
    const s = atob(input);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function findWallets() {
    setWalletError(null);
    const found = getRegisteredWallets().filter(supportsVeilWallet);
    setWalletChoices(found);
    if (found.length === 0) {
      setWalletError(
        "No Wallet Standard wallet found in this browser — install Phantom, Solflare or Backpack, then try again.",
      );
    }
  }

  async function connectWalletFlow(wallet: Wallet) {
    setWalletError(null);
    setWalletBusy(true);
    try {
      const signer = await connectWallet(wallet);
      setWalletSigner(signer);
      setWalletName(wallet.name);
    } catch (e) {
      setWalletError((e as Error)?.message ?? "Could not connect the wallet.");
    } finally {
      setWalletBusy(false);
    }
  }

  async function disconnectWalletFlow() {
    if (!walletSigner) return;
    setWalletBusy(true);
    try {
      await disconnectWallet(walletSigner.wallet);
    } finally {
      setWalletSigner(null);
      setWalletName(null);
      setWalletChoices(null);
      setWalletBusy(false);
    }
  }

  async function createLink() {
    if (!store || !apiPersona || !dailyProfile) return;
    setLinkError(null);
    setLinkNotice(null);
    if (!apiPersona.seedBase64) {
      setLinkError(
        "This persona has no key on this device — it can't sign a link. Create a fresh agent persona first.",
      );
      return;
    }
    if (apiPersona.status !== "active" || dailyProfile.status !== "active") {
      setLinkError("Both personas need to be active to link them.");
      return;
    }
    setLinkBusy(true);
    try {
      const now = Date.now();
      const wallet = walletSigner;
      const unsigned = createLinkRecord({
        personaA: wallet ? wallet.address : DAILY_VERIFICATION_ADDRESS,
        personaAName: "DAILY",
        personaB: apiPersona.shieldedSolanaAddress,
        personaBName: apiPersona.name,
        scope: linkScope,
        verifier: "self",
        nowMs: now,
        ...(wallet ? { custodialNote: WALLET_LINK_NOTE } : {}),
      });
      // The API side signs on this device, with its own key.
      const hash = await recordHash(unsigned);
      const sigB = await signRecordHash(hash, b64decode(apiPersona.seedBase64));
      const withB: LinkRecord = { ...unsigned, sigB };
      let sigA: string;
      if (wallet) {
        // The DAILY side is signed by the user's connected wallet — the
        // demo server never sees that key.
        try {
          sigA = await signRecordHashWithSigner(hash, wallet);
        } catch (e) {
          setLinkError(
            (e as Error)?.message ?? "The wallet couldn't sign the DAILY side.",
          );
          return;
        }
      } else {
        // The DAILY side is signed by the demo server (the key lives there).
        const res = await fetch("/api/link-sign", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ record: withB }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
          sigA?: string;
          signerAddress?: string;
        };
        if (!data.ok || !data.sigA) {
          setLinkError(data.error ?? "The demo server didn't sign the link.");
          return;
        }
        if (data.signerAddress !== DAILY_VERIFICATION_ADDRESS) {
          setLinkError("The demo server signed with an unexpected key — link not saved.");
          return;
        }
        sigA = data.sigA;
      }
      const complete: LinkRecord = { ...withB, sigA };
      const check = await verifyLinkRecord(
        complete,
        dailyProfile.status,
        apiPersona.status,
        Date.now(),
      );
      if (!check.ok) {
        setLinkError(`The finished record doesn't verify: ${check.reason ?? "unknown reason"}`);
        return;
      }
      // The record lives in both personas' disclosures, on this device.
      let next = addLinkRecord(store, apiPersona.id, complete);
      next = addLinkRecord(next, dailyProfile.id, complete);
      persist(next);
      setLinkNotice(
        `Link consent record made — ${apiPersona.name} and DAILY, scope ${linkScope}, good for 30 days. Both signatures check out.`,
      );
    } catch {
      setLinkError("Could not make the link — try again.");
    } finally {
      setLinkBusy(false);
    }
  }

  function breakLink(record: LinkRecord) {
    if (!store || !apiPersona || !dailyProfile) return;
    const now = Date.now();
    let next = updateLinkRecord(store, apiPersona.id, record.id, (r) => revokeLink(r, now));
    next = updateLinkRecord(next, dailyProfile.id, record.id, (r) => revokeLink(r, now));
    persist(next);
    setLinkNotice(
      "Link broken. It no longer verifies. Anyone who already got the record still has what they saw — breaking it doesn't take that back.",
    );
  }

  const refreshCt = useCallback(async () => {
    try {
      const res = await fetch("/api/confidential-token");
      const data = await res.json();
      if (data.ok) setCtState(data as CtState);
    } catch {
      setCtState(null);
    }
  }, []);

  useEffect(() => {
    refreshCt();
  }, [refreshCt]);

  async function runConfidential() {
    setCtError(null);
    setCtBusy(true);
    try {
      const res = await fetch("/api/confidential-token", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Confidential transfer failed.");
      }
      setCtReceipt(data as CtReceipt);
      await refreshCt();
    } catch (e) {
      setCtError((e as Error)?.message ?? "Confidential transfer failed.");
    } finally {
      setCtBusy(false);
    }
  }

  function persist(next: PersonaStore) {
    setStore(next);
    setStoreSaved(saveStore(next));
  }

  async function createPersona() {
    setPersonaError(null);
    setPersonaNotice(null);
    const perTx = parseSolToLamports(perTxCap);
    const daily = parseSolToLamports(dailyCap);
    if (perTx === null) {
      setPersonaError("Per-payment cap: type a number above zero, like 0.005.");
      return;
    }
    if (daily === null) {
      setPersonaError("Daily cap: type a number above zero, like 0.01.");
      return;
    }
    if (!store) return;
    setPersonaBusy("create");
    try {
      // Key generation loads on demand — the shielded-keypair code is a
      // multi-MB chunk the page doesn't pay for until someone creates a
      // persona.
      const { createAgentPersona } = await import("@veil/sdk/browser");
      const profile = await createAgentPersona({
        name: codename,
        perTxCapLamports: perTx,
        dailyCapLamports: daily,
        storage: storageChoice,
      });
      persist({
        ...store,
        profiles: [...store.profiles, profile],
        activeId: profile.id,
      });
      setPersonaNotice(
        `${profile.name} is ready. It is now the active persona — the lunch payment below runs under its caps.`,
      );
      setShowCreate(false);
      setCodename("");
    } catch (e) {
      setPersonaError(
        (e as Error)?.message ?? "Couldn't create the persona — try again.",
      );
    } finally {
      setPersonaBusy(null);
    }
  }

  function doRevoke() {
    if (!store || !apiPersona) return;
    persist(revokePersona(store, apiPersona.id));
    setRevokeArmed(false);
    setPersonaNotice(
      `${apiPersona.name} is revoked. Future payments from it are blocked. Withdraw the remaining balance below to finish the revoke.`,
    );
  }

  async function withdrawRemaining() {
    if (!store || !apiPersona) return;
    setPersonaError(null);
    setPersonaNotice(null);
    setPersonaBusy("withdraw");
    try {
      const res = await fetch("/api/persona-withdraw", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personaId: apiPersona.id }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        signature?: string | null;
        withdrawnLamports?: string;
      };
      if (!data.ok) {
        setPersonaError(
          data.error ??
            "The withdrawal didn't go through — the key is kept, so you can try again.",
        );
        return;
      }
      const withdrawn = Number(data.withdrawnLamports ?? 0);
      let next = recordWithdrawal(store, apiPersona.id, withdrawn, data.signature ?? null);
      next = discardPersonaKey(next, apiPersona.id);
      persist(next);
      setPersonaNotice(
        data.signature
          ? `Withdrew ${formatSol(withdrawn)} to the public wallet. The persona key is discarded — the revoke is finished.`
          : "The shielded balance was already empty — nothing to withdraw. The persona key is discarded.",
      );
      await checkBalance(true);
      refresh();
    } catch {
      setPersonaError(
        "Could not reach the server — the key is kept, so you can try again.",
      );
    } finally {
      setPersonaBusy(null);
    }
  }

  async function exportProfile() {
    if (!apiPersona) return;
    setPersonaError(null);
    setPersonaNotice(null);
    setPersonaBusy("export");
    try {
      const json = await exportPersonaBundle(apiPersona, exportPass);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `veil-persona-${apiPersona.name.toLowerCase()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setPersonaNotice(
        "Export file downloaded. It holds the persona key — keep it private.",
      );
    } catch (e) {
      setPersonaError((e as Error)?.message ?? "Export failed.");
    } finally {
      setPersonaBusy(null);
    }
  }

  async function importProfile() {
    if (!importFile || !store) return;
    setPersonaError(null);
    setPersonaNotice(null);
    setPersonaBusy("import");
    try {
      const text = await importFile.text();
      const profile = await importPersonaBundle(text, importPass);
      persist({
        ...store,
        profiles: [...store.profiles, profile],
        activeId: profile.id,
      });
      setPersonaNotice(`${profile.name} is back on this device.`);
      setImportFile(null);
    } catch (e) {
      setPersonaError((e as Error)?.message ?? "Import failed.");
    } finally {
      setPersonaBusy(null);
    }
  }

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
    // App-layer cap check (prototype — not on-chain enforcement). The demo
    // transfer is a fixed 0.003 SOL; when the active persona's caps don't
    // allow it, nothing runs and no transaction is attempted.
    if (activePersona) {
      const check = canSpend(activePersona, DEMO_TRANSFER_LAMPORTS, Date.now());
      if (!check.ok) {
        setRunError(check.reason);
        setLog("");
        return;
      }
    }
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
          // Record the spend on the active persona's ledger, so its daily
          // cap counts it. The receipt signature is the transfer step's.
          if (activePersona && store) {
            persist(
              updateProfile(store, activePersona.id, (p) =>
                recordSpend(p, DEMO_TRANSFER_LAMPORTS, newSigs[1], Date.now()),
              ),
            );
          }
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

      <p className="eyebrow">Your {activePersona ? activePersona.name : "DAILY"} wallet · Solana devnet</p>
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

      <section className="card persona-panel">
        <p className="eyebrow">Personas · prototype</p>
        <h2>Who is paying?</h2>
        <p className="fine">
          One root, separate contexts. DAILY is the built-in demo persona. Add
          one API agent persona — a spy codename with spending caps — and
          switch between them. {CAP_ENFORCEMENT_LABEL}: caps are checked on
          this page before a payment runs. They are not enforced on-chain, and
          the demo wallet is shared.
        </p>
        {personaError ? (
          <p className="run-error" role="alert">{personaError}</p>
        ) : null}
        {personaNotice ? (
          <p className="statusline">{personaNotice}</p>
        ) : null}
        {!storeSaved ? (
          <p className="fine">This browser blocked local storage — personas won&apos;t survive a reload.</p>
        ) : null}
        {store === null ? (
          <p className="fine">Loading personas…</p>
        ) : (
          <>
            <div className="persona-list">
              {store.profiles.map((p) => {
                const isActive = p.id === store.activeId;
                const spent = todaySpent(p, Date.now());
                return (
                  <div className={`persona-row${isActive ? " active" : ""}`} key={p.id}>
                    <div className="persona-main">
                      <p className="persona-name">
                        {p.codename ?? p.name}{" "}
                        <span className={p.status === "revoked" ? "pill wait" : "pill ok"}>
                          {p.status === "revoked" ? "○ Revoked" : "● Active"}
                        </span>{" "}
                        <span className="pill">{p.type === "agent" ? "Agent" : "Human"} · {p.context}</span>
                      </p>
                      <p className="fine">
                        {p.type === "agent"
                          ? `Per payment up to ${p.perTxCapLamports !== null ? formatSol(p.perTxCapLamports) : "—"} · ${formatSol(spent)} spent today of ${p.dailyCapLamports !== null ? formatSol(p.dailyCapLamports) : "—"}.`
                          : "No caps — the built-in demo persona."}
                      </p>
                      <p className="fine mono">
                        Shielded: {p.shieldedSolanaAddress.slice(0, 8)}…{p.shieldedSolanaAddress.slice(-6)}
                      </p>
                      <p className="fine">
                        {p.keyHeldBy === "device"
                          ? "Key on this device."
                          : p.keyHeldBy === "server-demo"
                            ? "Key held by the demo server (temporary demo structure)."
                            : "Key discarded."}{" "}
                        Auditor: you. Storage: {p.storage === "device" ? "this device" : "server"}.
                      </p>
                      {p.withdrawnLamports !== null ? (
                        <p className="fine">
                          Withdrew {formatSol(p.withdrawnLamports)} at revoke
                          {p.withdrawSig ? (
                            <>
                              {" · "}
                              <a href={`${EXPLORER}/tx/${p.withdrawSig}?cluster=devnet`} target="_blank" rel="noreferrer">
                                Receipt ↗
                              </a>
                            </>
                          ) : null}
                          .
                        </p>
                      ) : null}
                    </div>
                    <div className="persona-actions">
                      {isActive ? (
                        <span className="pill ok">Paying as this persona</span>
                      ) : p.status === "active" ? (
                        <button
                          className="btn ghost small"
                          onClick={() => persist(setActivePersona(store, p.id))}
                          disabled={personaBusy !== null}
                        >
                          Use this one
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {!apiPersona ? (
              <>
                {!showCreate ? (
                  <div className="btnrow">
                    <button className="btn ghost" onClick={() => setShowCreate(true)} disabled={personaBusy !== null}>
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
                          onChange={(e) => setCodename(e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, ""))}
                          placeholder="NIGHTINGALE"
                          maxLength={24}
                        />
                        <button
                          type="button"
                          className="btn ghost small"
                          onClick={() => setCodename(suggestCodename(store.profiles.map((p) => p.codename ?? p.name)))}
                        >
                          Suggest one
                        </button>
                      </span>
                      <span className="fine">The agent&apos;s cover name. Nothing here shows who you are.</span>
                    </label>
                    <div className="field-grid">
                      <label className="field">
                        Per-payment cap (SOL)
                        <input value={perTxCap} onChange={(e) => setPerTxCap(e.target.value)} inputMode="decimal" placeholder="0.005" />
                      </label>
                      <label className="field">
                        Daily cap (SOL)
                        <input value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} inputMode="decimal" placeholder="0.01" />
                      </label>
                    </div>
                    <fieldset className="field">
                      <legend>Where this profile lives</legend>
                      <label className="radio">
                        <input type="radio" name="persona-storage" checked={storageChoice === "device"} onChange={() => setStorageChoice("device")} /> On this device
                      </label>
                      <label className="radio">
                        <input type="radio" name="persona-storage" checked={false} disabled /> On a server{" "}
                        <span className="fine">— not built yet. This prototype has no server store; migration runs as an encrypted file for now.</span>
                      </label>
                    </fieldset>
                    <p className="fine">
                      {CAP_ENFORCEMENT_LABEL}. The cap is checked on this page before a payment runs. It is not enforced on-chain.
                    </p>
                    <div className="btnrow">
                      <button className="btn" onClick={createPersona} disabled={personaBusy !== null}>
                        {personaBusy === "create" ? "Creating…" : "Create agent persona"}
                      </button>
                      <button className="btn ghost" onClick={() => setShowCreate(false)} disabled={personaBusy !== null}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : null}

            {apiPersona && apiPersona.status === "active" ? (
              <div className="persona-danger">
                {!revokeArmed ? (
                  <button className="btn ghost" onClick={() => setRevokeArmed(true)} disabled={personaBusy !== null}>
                    Revoke {apiPersona.name}
                  </button>
                ) : (
                  <p className="run-error" role="alert">
                    Revoking blocks all future payments from {apiPersona.name}. Past payments stay as they are.
                    <span className="btnrow" style={{ marginTop: 10 }}>
                      <button className="btn" onClick={doRevoke} disabled={personaBusy !== null}>
                        Yes, revoke it
                      </button>
                      <button className="btn ghost" onClick={() => setRevokeArmed(false)} disabled={personaBusy !== null}>
                        Keep it
                      </button>
                    </span>
                  </p>
                )}
              </div>
            ) : null}

            {apiPersona && apiPersona.status === "revoked" && apiPersona.withdrawnLamports === null ? (
              <div className="persona-danger">
                <p className="fine">
                  Revoked. To finish the revoke, withdraw the remaining private balance to the public wallet.
                </p>
                <div className="btnrow">
                  <button className="btn" onClick={withdrawRemaining} disabled={personaBusy !== null}>
                    {personaBusy === "withdraw" ? "Withdrawing…" : "Withdraw remaining balance"}
                  </button>
                </div>
                <p className="fine">
                  This moves real devnet funds from the shielded demo wallet to the public payer wallet. The receipt shows on the explorer.
                </p>
              </div>
            ) : null}

            {apiPersona && apiPersona.status === "revoked" && apiPersona.withdrawnLamports !== null ? (
              <p className="fine">Revoke finished — balance withdrawn, key discarded.</p>
            ) : null}

            {apiPersona && apiPersona.keyHeldBy === "device" ? (
              <details className="persona-migrate">
                <summary>Move this profile to another device</summary>
                <p className="fine">
                  The export file holds the persona key. Keep it private — anyone with the file and your passphrase can use the persona.
                </p>
                <label className="field">
                  Passphrase (8+ characters)
                  <input type="password" value={exportPass} onChange={(e) => setExportPass(e.target.value)} autoComplete="off" />
                </label>
                <div className="btnrow">
                  <button className="btn ghost small" onClick={exportProfile} disabled={personaBusy !== null || exportPass.length < 8}>
                    {personaBusy === "export" ? "Exporting…" : "Download export file"}
                  </button>
                </div>
                <label className="field" style={{ marginTop: 16 }}>
                  Import a profile file
                  <input type="file" accept="application/json,.json" onChange={(e) => setImportFile(e.target.files?.[0] ?? null)} />
                </label>
                <label className="field">
                  Passphrase for the import file
                  <input type="password" value={importPass} onChange={(e) => setImportPass(e.target.value)} autoComplete="off" />
                </label>
                <div className="btnrow">
                  <button className="btn ghost small" onClick={importProfile} disabled={personaBusy !== null || !importFile || importPass.length < 8}>
                    {personaBusy === "import" ? "Importing…" : "Import profile"}
                  </button>
                </div>
              </details>
            ) : null}
          </>
        )}
      </section>

      <section className="card persona-panel link-panel">
        <p className="eyebrow">Link by consent · Stage B</p>
        <h2>Link DAILY and the agent — by consent</h2>
        <p className="fine">
          A link consent record says the holders of both persona keys agreed
          to be seen together, for one purpose. It is a record of consent,
          not a proof — Solana can&apos;t prove two personas come from the
          same root. The record stays on this device and is only shown to a
          verifier you choose. Nothing goes on-chain.
        </p>
        {linkError ? (
          <p className="run-error" role="alert">{linkError}</p>
        ) : null}
        {linkNotice ? <p className="statusline">{linkNotice}</p> : null}
        {/* Wallet (Stage D): optional. A connected wallet signs DAILY's
            side of the link instead of the demo server. */}
        {walletError ? (
          <p className="run-error" role="alert">{walletError}</p>
        ) : null}
        {walletSigner ? (
          <>
            <div className="btnrow">
              <span className="pill ok">
                ● {walletName} · {walletSigner.address.slice(0, 8)}…{walletSigner.address.slice(-6)}
              </span>
              <button className="btn ghost small" onClick={disconnectWalletFlow} disabled={walletBusy || linkBusy}>
                Disconnect wallet
              </button>
            </div>
            <p className="fine">
              DAILY now signs with your wallet. Shielded fund movement
              still runs on the custodial demo server — connecting a wallet
              changes who signs DAILY&apos;s consent, not who moves the
              demo funds.
            </p>
          </>
        ) : walletChoices === null ? (
          <>
            <div className="btnrow">
              <button className="btn" onClick={findWallets} disabled={walletBusy || linkBusy}>
                Connect a wallet
              </button>
            </div>
            <p className="fine">
              Optional — Phantom, Solflare or Backpack. Without one, the
              demo server signs DAILY&apos;s side (its key lives on the
              server for now).
            </p>
          </>
        ) : walletChoices.length === 0 ? (
          <p className="fine">
            No Wallet Standard wallet found in this browser — install
            Phantom, Solflare or Backpack, then try again. The demo runs
            without one.
          </p>
        ) : (
          <div className="btnrow">
            {walletChoices.map((w) => (
              <button
                key={w.name}
                className="btn"
                onClick={() => connectWalletFlow(w)}
                disabled={walletBusy || linkBusy}
              >
                Connect {w.name}
              </button>
            ))}
          </div>
        )}
        {store === null ? (
          <p className="fine">Loading personas…</p>
        ) : !apiPersona ? (
          <p className="fine">
            Add an agent persona above first — a link needs two personas.
          </p>
        ) : (
          <>
            {linkRecords.length === 0 ? (
              <>
                <label className="field">
                  What may this link be used for?
                  <span className="field-row">
                    <select
                      value={linkScope}
                      onChange={(e) => setLinkScope(e.target.value as LinkScope)}
                      disabled={linkBusy}
                    >
                      <option value="audit">Audit — see the agent&apos;s spending next to DAILY</option>
                      <option value="reputation">Reputation — count the agent&apos;s activity as DAILY&apos;s</option>
                      <option value="settlement">Settlement — settle the agent&apos;s payments as DAILY</option>
                    </select>
                  </span>
                  <span className="fine">Self-audit links are good for 30 days, then you make a new one.</span>
                </label>
                <div className="btnrow">
                  <button className="btn" onClick={createLink} disabled={linkBusy || apiPersona.status !== "active"}>
                    {linkBusy ? "Making the record…" : `Link ${apiPersona.name} to DAILY`}
                  </button>
                </div>
                <p className="fine">
                  Two signatures: yours on this device for {apiPersona.name}, and{" "}
                  {walletSigner ? (
                    <>your connected wallet&apos;s for DAILY (the demo server never sees that key).</>
                  ) : (
                    <>the demo server&apos;s for DAILY (its key lives on the server for now — a temporary demo structure, not the model).</>
                  )}
                </p>
              </>
            ) : (
              <div className="persona-list">
                {linkRecords.map((r) => {
                  const check = linkChecks[r.id];
                  const spentApi = apiPersona ? todaySpent(apiPersona, Date.now()) : 0;
                  const spentDaily = dailyProfile ? todaySpent(dailyProfile, Date.now()) : 0;
                  return (
                    <div className="persona-row link-row" key={r.id}>
                      <div className="persona-main">
                        <p className="persona-name">
                          {r.personaBName} ↔ {r.personaAName}{" "}
                          <span className={check?.ok ? "pill ok" : "pill wait"}>
                            {r.status === "revoked"
                              ? "○ Broken"
                              : check === undefined
                                ? "○ Checking…"
                                : check.ok
                                  ? "● Signatures check out"
                                  : "○ Doesn't verify"}
                          </span>{" "}
                          <span className="pill">Scope: {r.scope}</span>
                        </p>
                        <p className="fine">
                          Link consent record · verifier: {r.verifier} ·{" "}
                          {linkExpiryText(r, Date.now())}
                          {check && !check.ok && check.reason ? ` · ${check.reason}` : ""}
                        </p>
                        <p className="fine mono">
                          DAILY {r.personaA.slice(0, 8)}…{r.personaA.slice(-6)} ·{" "}
                          {r.personaBName} {r.personaB.slice(0, 8)}…{r.personaB.slice(-6)}
                        </p>
                        {check?.ok ? (
                          <p className="fine">
                            Seen together for audit: {r.personaBName} spent{" "}
                            {formatSol(spentApi)} today, DAILY spent{" "}
                            {formatSol(spentDaily)} today.
                          </p>
                        ) : null}
                        <p className="fine">
                          Breaking this link stops it verifying. Anyone who
                          already got the record still has what they saw.
                        </p>
                      </div>
                      <div className="persona-actions">
                        {r.status === "active" ? (
                          <button
                            className="btn ghost small"
                            onClick={() => breakLink(r)}
                            disabled={linkBusy}
                          >
                            Break the link
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      <section className="card persona-panel ct-panel">
        <p className="eyebrow">Confidential tokens · Stage B</p>
        <h2>Amounts stay hidden, too</h2>
        <p className="fine">
          The shielded pool hides who pays whom. Token-2022 confidential
          transfers hide how much. This demo mint carries a VEIL auditor key
          — the auditor can decrypt the amount of a transfer, and only that.
          It can&apos;t see balances, and it can&apos;t move anything.
        </p>
        {ctState ? (
          <p className="fine mono">
            Demo mint {CT_MINT.slice(0, 8)}…{CT_MINT.slice(-6)} ·{" "}
            source public {ctState.sourcePublicTokens} · source confidential{" "}
            {ctState.sourceConfidentialAvailable} tokens
            {ctState.sourceConfidentialPending !== "0"
              ? ` (+${ctState.sourceConfidentialPending} pending)`
              : ""}
          </p>
        ) : (
          <p className="fine">Loading the demo mint…</p>
        )}
        {ctError ? (
          <p className="run-error" role="alert">{ctError}</p>
        ) : null}
        <div className="btnrow">
          <button className="btn" onClick={runConfidential} disabled={ctBusy}>
            {ctBusy
              ? "Running… this takes a while"
              : "Run a confidential transfer — 10 tokens"}
          </button>
        </div>
        <p className="fine">
          One run: deposit 100 tokens, transfer 10 to a fresh recipient,
          auditor decrypts the 10 from the on-chain instruction, recipient
          withdraws 10. Devnet demo tokens only.
        </p>
        {ctReceipt ? (
          <div className="ct-receipt">
            <p className="fine">
              Auditor saw: <strong>{ctReceipt.auditorDecryptedTokens} tokens</strong>{" "}
              — the transfer amount only, not a balance.
            </p>
            <p className="fine mono">
              Transfer{" "}
              <a
                href={`https://explorer.solana.com/tx/${ctReceipt.transferSig}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
              >
                {ctReceipt.transferSig.slice(0, 12)}…
              </a>{" "}
              · Deposit{" "}
              <a
                href={`https://explorer.solana.com/tx/${ctReceipt.depositSig}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
              >
                {ctReceipt.depositSig.slice(0, 12)}…
              </a>{" "}
              · Withdraw{" "}
              <a
                href={`https://explorer.solana.com/tx/${ctReceipt.withdrawSig}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
              >
                {ctReceipt.withdrawSig.slice(0, 12)}…
              </a>
            </p>
            <p className="fine">
              After: source public {ctReceipt.sourcePublicTokensAfter} ·
              source confidential {ctReceipt.sourceConfidentialAvailableAfter} ·
              recipient confidential {ctReceipt.recipientConfidentialAvailableAfter} ·
              recipient public {ctReceipt.recipientPublicTokensAfter} tokens.
            </p>
            <p className="fine">
              Honest limit: Phantom, Solflare and Backpack can&apos;t show
              confidential balances, and no DEX takes them. This only works
              inside the VEIL app — leaving it means withdrawing to a public
              balance, which reveals the amount. Amounts are hidden; sender,
              recipient, mint and time are public.
            </p>
          </div>
        ) : null}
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
        <p className="fine">
          Stage D: an agent can also pay for a resource over x402 —{" "}
          <Link href="/x402">pay 0.001 SOL privately for a note →</Link>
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
              Persona: <strong>{activePersona ? `${activePersona.name} (${activePersona.context})` : "DAILY"}</strong> — switch
              personas in the Personas panel above. The API agent persona is a
              prototype profile on this device, with app-layer caps.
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
