import Link from "next/link";

export default function Landing() {
  return (
    <main className="wrap">
      <span className="badge">Dev3pack 2026 · Solana devnet · Research prototype</span>
      <h1>VEIL Private Pay</h1>
      <p className="lede">
        Private Solana payments with auditor and viewing-key control.
        Your amounts stay yours — until you choose to show them.
      </p>
      <p className="fine">Unlink by Default. Link by Consent.</p>

      <div className="btnrow">
        <Link className="btn" href="/app">Open the demo app →</Link>
        <a className="btn ghost" href="https://github.com/sapgun/VEIL" target="_blank" rel="noreferrer">
          Original VEIL (Midnight)
        </a>
      </div>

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
          <p className="fine">Only the owner — and an auditor they approve — can read the amount.</p>
        </div>
      </div>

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
