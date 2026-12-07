"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

/**
 * A page crashed. Next's default screen is a bare stack trace; a pupil or a
 * teacher needs one sentence, a retry and a way home — and the game state is
 * on the server, so retrying is safe.
 */
export default function AppError({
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
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
      <span className="grid h-16 w-16 place-items-center rounded-2xl border border-rose-400/30 bg-rose-500/10 text-rose-300">
        <AlertTriangle className="h-8 w-8" />
      </span>
      <h1 className="mt-5 font-display text-3xl font-extrabold text-white">Något gick snett</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-400">
        Sidan kunde inte visas. Ditt spel, dina poäng och dina Keens är kvar — försök igen.
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-[11px] text-slate-500">Felkod: {error.digest}</p>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-indigo-500"
        >
          <RotateCcw className="h-4 w-4" />
          Försök igen
        </button>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-5 py-2.5 text-sm font-extrabold text-white transition-colors hover:border-white/30"
        >
          <Home className="h-4 w-4" />
          Till startsidan
        </Link>
      </div>
    </div>
  );
}
