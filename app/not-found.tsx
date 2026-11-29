import Link from "next/link";

/** Branded 404 — same Veil tokens, one line, one way home. */
export default function NotFound() {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#111111",
        color: "#e8e2d8",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        padding: 24,
        textAlign: "center",
        fontFamily: "'Segoe UI', Inter, -apple-system, BlinkMacSystemFont, Arial, sans-serif",
      }}
    >
      <p style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 28, letterSpacing: ".35em", margin: 0 }}>
        VEIL
      </p>
      <p style={{ fontSize: 11, letterSpacing: ".15em", color: "#96928c", margin: 0 }}>404 · NO SUCH RECORD</p>
      <h1 style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontWeight: 400, fontSize: 34, margin: "8px 0 0" }}>
        This page is sealed.
      </h1>
      <p style={{ color: "#b3afa7", fontSize: 14, lineHeight: 1.7, margin: 0, maxWidth: 420 }}>
        Nothing here — the record you asked for does not exist in this archive.
      </p>
      <Link href="/" style={{ color: "#cec3b0", fontSize: 14, borderBottom: "1px solid #57534e", paddingBottom: 2, textDecoration: "none" }}>
        Back to VEIL Private Pay →
      </Link>
    </main>
  );
}
