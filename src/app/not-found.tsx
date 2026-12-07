import Link from "next/link";
import { Compass, Home } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
      <span className="grid h-16 w-16 place-items-center rounded-2xl border border-indigo-400/30 bg-indigo-500/10 text-indigo-300">
        <Compass className="h-8 w-8" />
      </span>
      <p className="mt-5 font-mono text-xs font-extrabold uppercase tracking-[0.3em] text-indigo-300">
        404
      </p>
      <h1 className="mt-2 font-display text-3xl font-extrabold text-white">
        Den här sidan finns inte
      </h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-400">
        Länken kan vara gammal eller felstavad. Allt annat i QuizKeen väntar på dig.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-indigo-500"
      >
        <Home className="h-4 w-4" />
        Till startsidan
      </Link>
    </div>
  );
}
