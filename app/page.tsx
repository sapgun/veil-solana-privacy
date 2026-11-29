import Link from "next/link";

export default function Landing() {
  return (
    <main className="wrap">
      <span className="badge">Dev3pack 2026 · Solana devnet · Research prototype</span>
      <h1>VEIL Private Pay</h1>
      <p className="tagline">Unlink by Default. Link by Consent.</p>
      <p className="lede">
        One verified root. One DAILY persona for everyday payments — unlinkable
        by default, linkable only when you approve it. Private Solana payments
        with auditor and viewing-key control.
      </p>

      <div className="btnrow">
        <Link className="btn" href="/app">Open the demo app →</Link>
        <a className="btn ghost" href="https://github.com/sapgun/VEIL" target="_blank" rel="noreferrer">
          Original VEIL (Midnight)
        </a>
      </div>

      <figure className="concept">
        <img src="/veil-teaser-intent-protected.png" alt="VEIL — Intent Protected teaser visual" width={512} height={512} />
        <figcaption>Concept visual — the original VEIL &ldquo;Intent Protected&rdquo; teaser from the Midnight project. Artwork, not the live app: the Solana demo below runs on devnet.</figcaption>
      </figure>

      <h2>The problem</h2>
      <p>
        On Solana, every payment is public: who paid whom, and exactly how much.
        Salaries, supplier invoices, donations — all readable by anyone with an
        explorer link. Privacy should not mean hiding from accountability.
      </p>

      <h2>How it works — 3 steps</h2>
      <div className="step"><div className="n">1</div><div><strong>Deposit 0.01 SOL</strong><br /><span className="fine">Public SOL moves into your shielded balance. This step is visible — sender, amount, everything.</span></div></div>
      <div className="step"><div className="n">2</div><div><strong>Confidential transfer 0.003 SOL</strong><br /><span className="fine">A Groth16 proof moves funds inside the Helius shielded pool. An observer sees sender and recipient — not the asset, not the amount.</span></div></div>
      <div className="step"><div className="n">3</div><div><strong>Withdraw / decrypt</strong><br /><span className="fine">Withdraw 0.003 SOL back to a public address, or decrypt your own balance with your viewing key. An auditor key can reveal amounts to someone you choose — nobody else.</span></div></div>

      <figure className="concept">
        <img src="/veil-app-ui-vault.png" alt="Original Midnight VEIL vault app mockup" width={512} height={512} />
        <figcaption>Concept visual — the original Midnight VEIL vault mockup (credential vault). The Solana demo moves shielded SOL instead; it does not store ID cards.</figcaption>
      </figure>

      <h2>What an observer sees vs what you see</h2>
      <div className="split">
        <div className="card public-view">
          <h3>Public explorer view</h3>
          <p>Confidential transfer</p>
          <p className="big">amount: ???</p>
          <p className="fine">Sender and recipient visible. Asset and amount encrypted. That is the whole point.</p>
        </div>
        <div className="card my-view">
          <h3>My view (viewing key)</h3>
          <p>Same transfer, decrypted locally</p>
          <p className="big">0.003 SOL</p>
          <p className="fine">Transfer amount, decrypted locally. Shielded balance after the full loop: 0.004 SOL.</p>
        </div>
      </div>
      <p className="fine">SELECTIVE DISCLOSURE. NOT ALL-OR-NOTHING ACCESS. A MOMENT, NOT YOUR WHOLE IDENTITY.</p>

      <h2>Real transactions — Solana devnet, 2026-11-29</h2>
      <p className="mono">
        Register private wallet —{" "}
        <a href="https://explorer.solana.com/tx/FzA6VSpdXvVRfUG5qWANxaT5gFTXbycFVsJ57zzfv3ZcZXSQCE1ZKw9hAZaYXv48F3jjaa6BJDskP49gng5jr6Q?cluster=devnet" target="_blank" rel="noreferrer">
          FzA6VS…5jr6Q ↗
        </a>
      </p>
      <p className="mono">
        Deposit 0.01 SOL —{" "}
        <a href="https://explorer.solana.com/tx/7yUoq1QR4fhP2i2WuXnvoSVzhW8VXpbrdX4R5gQtWvHaqTmNamaoUNBzFS6tc7FtFQRbBKmhQvz7mgnS4W8Ta3J?cluster=devnet" target="_blank" rel="noreferrer">
          7yUoq1…8Ta3J ↗
        </a>
      </p>
      <p className="mono">
        Confidential transfer 0.003 SOL —{" "}
        <a href="https://explorer.solana.com/tx/3cCf9FhFzWowdK5NeViK3vSQJw6P2AkfhRVxA6rCNz8p8GKdSYmajofBA1X5wzJwFweKxZt346CF92saC8C1ya3B?cluster=devnet" target="_blank" rel="noreferrer">
          3cCf9F…C1ya3B ↗
        </a>
      </p>
      <p className="mono">
        Withdraw 0.003 SOL —{" "}
        <a href="https://explorer.solana.com/tx/F3kPXdVPSa9HV4QJtLWGbEmkc3SjpdCw9KtmNdamJFmf5pXuGnJD8tVdfJe38Uekr4FjbyMSNCPdGHTDEsZC6r8?cluster=devnet" target="_blank" rel="noreferrer">
          F3kPXd…sZC6r8 ↗
        </a>
      </p>
      <p className="fine">Deposit / transfer signatures were identified by execution order and the payer&apos;s signature history — see README.</p>

      <h2>Built on</h2>
      <div className="grid">
        <div className="card"><h3>Helius Privacy Rings</h3><p>Shared shielded pool on Solana. UTXO notes + Groth16 proofs. Program <span className="mono">ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW</span></p></div>
        <div className="card"><h3>VEIL (Midnight)</h3><p>Consent-based linking from the original VEIL project: unlink by default, link only when you approve it. The Solana side extends the same idea — it does not reuse Midnight proofs.</p></div>
      </div>

      <footer>
        <p className="fine">
          Honest limits: research prototype, not production anonymity. Built on the
          Helius Rings example code, which is unaudited and not for production use;
          its escrow/swap programs use fixed public test keys. This demo runs on
          Solana devnet only, with test SOL. VEIL is not a mixer and not a way
          around KYC/AML — it is confidential payment with auditor control.
        </p>
      </footer>
    </main>
  );
}
