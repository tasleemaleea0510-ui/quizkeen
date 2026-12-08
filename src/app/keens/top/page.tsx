import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ArrowRight, Crown, Sparkles, Trophy, Users } from "lucide-react";
import { getKeenView } from "../_data";
import { TOTAL_KEENS, collectorRank } from "@/lib/keens";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Topplista · Keens · QuizKeen",
  description: "De största Keen-samlingarna i QuizKeen.",
};

const MEDALS = ["🥇", "🥈", "🥉"];
const ROLE_TONE: Record<string, string> = {
  OWNER: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  ADMIN: "border-red-400/40 bg-red-500/10 text-red-200",
  SECURITY: "border-sky-400/40 bg-sky-500/10 text-sky-200",
  TEACHER: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
  STUDENT: "border-white/10 bg-white/5 text-slate-300",
};

export default async function KeenTopPage() {
  const { user, profile, state, top } = await getKeenView();
  if (!user) redirect("/login");
  if (!profile || !state) redirect("/register");

  const rank = collectorRank(state.owned);
  const percent = Math.round((state.distinct / TOTAL_KEENS) * 100);
  const myIndex = top.findIndex((row) => row.id === profile.id);
  const myPlace = myIndex >= 0 ? myIndex + 1 : null;

  return (
    <div className="space-y-5">
      <section className="surface relative isolate overflow-hidden px-5 py-6 sm:px-7">
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(90% 140% at 10% -10%, rgba(251,191,36,0.22), transparent 55%), radial-gradient(80% 120% at 90% -20%, rgba(56,189,248,0.18), transparent 60%)",
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-amber-300/35 bg-gradient-to-br from-amber-400/30 to-orange-500/15 text-amber-100 shadow-[0_0_36px_-12px_rgba(251,191,36,0.75)]">
              <Trophy className="h-7 w-7" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-300/80">Hall of fame</p>
              <h2 className="font-display text-2xl font-extrabold text-white sm:text-3xl">Största samlingarna</h2>
              <p className="mt-1 text-sm text-slate-400">Topp 10 efter unika Keens. Märken spelar ingen roll här — bara skåpet.</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/50 px-4 py-3 backdrop-blur-xl">
            <div>
              <p className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-slate-500">Din placering</p>
              <p className="font-display text-xl font-extrabold text-white" data-no-translate>
                {myPlace ? `#${myPlace}` : "Utanför"}
              </p>
            </div>
            <div className="h-9 w-px bg-white/10" />
            <div>
              <p className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-slate-500">Din samling</p>
              <p className="text-sm font-extrabold text-indigo-200" data-no-translate>
                {state.distinct}/{TOTAL_KEENS} · {percent}%
              </p>
              <p className="text-[10px] font-semibold text-slate-500">
                {rank.rank.label} · {rank.points} p
              </p>
            </div>
          </div>
        </div>
      </section>

      {top.length === 0 ? (
        <section className="surface flex flex-col items-center gap-3 px-6 py-12 text-center">
          <Users className="h-8 w-8 text-slate-600" />
          <p className="text-sm font-semibold text-slate-300">Ingen har samlat ännu.</p>
          <p className="max-w-sm text-xs text-slate-500">Öppna ett paket — första platsen står tom och väntar.</p>
          <Link href="/keens/packs" className="mt-1 flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500">
            Till paketen <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3">
            {top.slice(0, 3).map((row, i) => {
              const mine = row.id === profile.id;
              return (
                <article
                  key={row.id}
                  className={cn(
                    "relative isolate overflow-hidden rounded-2xl border px-4 py-4",
                    i === 0
                      ? "border-amber-400/40 bg-gradient-to-br from-amber-500/20 to-amber-900/5 shadow-[0_0_40px_-16px_rgba(251,191,36,0.8)] sm:order-2"
                      : i === 1
                        ? "border-slate-300/25 bg-gradient-to-br from-slate-400/15 to-slate-800/5 sm:order-1"
                        : "border-orange-400/25 bg-gradient-to-br from-orange-500/15 to-orange-900/5 sm:order-3",
                    mine && "ring-1 ring-indigo-400/60"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-3xl" aria-hidden>
                      {MEDALS[i]}
                    </span>
                    <span className="rounded-full border border-white/10 bg-black/20 px-2 py-0.5 text-[10px] font-extrabold text-slate-300" data-no-translate>
                      #{i + 1}
                    </span>
                  </div>
                  <p className="mt-2 truncate font-display text-lg font-extrabold text-white" data-no-translate>
                    {row.username}
                    {mine && <span className="ml-1.5 text-[10px] font-bold text-indigo-300">du</span>}
                  </p>
                  <p className="text-xs text-slate-400">
                    <b className="text-white" data-no-translate>
                      {row.count}
                    </b>{" "}
                    unika Keens
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500"
                      style={{ width: `${Math.max(4, (row.count / TOTAL_KEENS) * 100)}%` }}
                    />
                  </div>
                </article>
              );
            })}
          </section>

          <section className="surface overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-white">
                <Crown className="h-4 w-4 text-amber-300" /> Topp 10
              </h3>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Unika Keens</span>
            </div>
            <ol>
              {top.map((row, i) => {
                const mine = row.id === profile.id;
                return (
                  <li
                    key={row.id}
                    className={cn(
                      "flex items-center gap-3 border-b border-white/[0.06] px-4 py-2.5 last:border-0",
                      mine && "bg-indigo-500/10"
                    )}
                  >
                    <span className="w-7 shrink-0 text-center font-mono text-xs font-extrabold text-slate-400" data-no-translate>
                      {i < 3 ? MEDALS[i] : `#${i + 1}`}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-white" data-no-translate>
                      {row.username}
                      {mine && <span className="ml-1.5 text-[10px] font-bold text-indigo-300">du</span>}
                    </span>
                    <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider", ROLE_TONE[row.role] ?? ROLE_TONE.STUDENT)}>
                      {row.role}
                    </span>
                    <span className="w-16 text-right text-sm font-extrabold tabular-nums text-amber-200" data-no-translate>
                      {row.count}
                      <span className="text-[10px] font-semibold text-slate-500">/{TOTAL_KEENS}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}

      <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] font-bold text-slate-500">
        <Sparkles className="h-3.5 w-3.5 text-fuchsia-300" />
        <span>Samlingen räknas när du äger minst en av varje Keen — dubbletter ger inga placeringar.</span>
        <Link href="/keens/achievements" className="text-indigo-300 hover:text-indigo-200">
          Se märken
        </Link>
      </div>
    </div>
  );
}
