"use client";

import { useEffect } from "react";

/**
 * The root layout itself failed. Next renders this instead of the whole app,
 * so there is no Tailwind shell to rely on — keep it self-contained.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="sv">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#0b1020",
          color: "#e2e8f0",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
          padding: "24px",
        }}
      >
        <main style={{ maxWidth: 420, textAlign: "center" }}>
          <div style={{ fontSize: 44, lineHeight: 1 }} aria-hidden>
            ⚠️
          </div>
          <h1 style={{ margin: "16px 0 8px", fontSize: 26 }}>Något gick snett</h1>
          <p style={{ margin: 0, color: "#94a3b8", fontSize: 14, lineHeight: 1.6 }}>
            QuizKeen kunde inte starta sidan. Ditt konto och dina framsteg är kvar.
          </p>
          {error.digest && (
            <p style={{ margin: "8px 0 0", color: "#64748b", fontSize: 11, fontFamily: "monospace" }}>
              Felkod: {error.digest}
            </p>
          )}
          <div style={{ marginTop: 24, display: "flex", gap: 12, justifyContent: "center" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                border: 0,
                borderRadius: 12,
                background: "#4f46e5",
                color: "#fff",
                padding: "11px 20px",
                fontSize: 14,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              Försök igen
            </button>
            <a
              href="/"
              style={{
                borderRadius: 12,
                border: "1px solid rgba(255,255,255,0.18)",
                color: "#fff",
                padding: "11px 20px",
                fontSize: 14,
                fontWeight: 800,
                textDecoration: "none",
              }}
            >
              Till startsidan
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
