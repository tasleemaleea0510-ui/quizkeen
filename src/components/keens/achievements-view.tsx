import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, Crown, Lock, Package, Sparkles, Trophy } from "lucide-react";
import {
  ACHIEVEMENTS,
  achievementProgress,
  type AchievementTone,
} from "@/lib/keen-achievements";
import { TOTAL_KEENS, collectorRank } from "@/lib/keens";
import type { KeenState } from "@/lib/keens-store";
import { cn } from "@/lib/utils";

/**
 * The badge cabinet.
 *
 * A wall, not a checklist: unlocked badges keep their colour, locked ones are
 * grey but still show how close they are, because a goal you cannot see the
 * distance to is just a locked door. The closest unfinished badge gets its own
 * card at the top — that is the one worth doing next.
 */

const TONE: Record<
  AchievementTone,
  { card: string; orb: string; bar: string; text: string; glow: string }
> = {
  amber: {
    card: "border-amber-400/35 bg-gradient-to-br from-amber-500/15 to-amber-900/5",
    orb: "border-amber-300/40 bg-amber-400/20 text-amber-100",
    bar: "bg-gradient-to-r from-amber-400 to-orange-500",
    text: "text-amber-200",
    glow: "shadow-[0_0_36px_-14px_rgba(251,191,36,0.8)]",
  },
  violet: {
    card: "border-violet-400/35 bg-gradient-to-br from-violet-500/15 to-violet-900/5",
    orb: "border-violet-300/40 bg-violet-400/20 text-violet-100",
    bar: "bg-gradient-to-r from-violet-400 to-fuchsia-500",
    text: "text-violet-200",
    glow: "shadow-[0_0_36px_-14px_rgba(167,139,250,0.8)]",
  },
  sky: {
    card: "border-sky-400/35 bg-gradient-to-br from-sky-500/15 to-sky-900/5",
    orb: "border-sky-300/40 bg-sky-400/20 text-sky-100",
    bar: "bg-gradient-to-r from-sky-400 to-cyan-500",
    text: "text-sky-200",
    glow: "shadow-[0_0_36px_-14px_rgba(56,189,248,0.8)]",
  },
  emerald: {
    card: "border-emerald-400/35 bg-gradient-to-br from-emerald-500/15 to-emerald-900/5",
    orb: "border-emerald-300/40 bg-emerald-400/20 text-emerald-100",
    bar: "bg-gradient-to-r from-emerald-400 to-teal-500",
    text: "text-emerald-200",
    glow: "shadow-[0_0_36px_-14px_rgba(52,211,153,0.8)]",
  },
  rose: {
    card: "border-rose-400/35 bg-gradient-to-br from-rose-500/15 to-rose-900/5",
    orb: "border-rose-300/40 bg-rose-400/20 text-rose-100",
    bar: "bg-gradient-to-r from-rose-400 to-pink-500",
    text: "text-rose-200",
    glow: "shadow-[0_0_36px_-14px_rgba(251,113,133,0.8)]",
  },
  fuchsia: {
    card: "border-fuchsia-400/35 bg-gradient-to-br from-fuchsia-500/15 to-purple-900/5",
    orb: "border-fuchsia-300/40 bg-fuchsia-400/20 text-fuchsia-100",
    bar: "bg-gradient-to-r from-fuchsia-400 to-purple-500",
    text: "text-fuchsia-200",
    glow: "shadow-[0_0_36px_-14px_rgba(232,121,249,0.8)]",
  },
};

export default function AchievementsView({ state }: { state: KeenState }) {
  const rank = collectorRank(state.owned);
  const rows = ACHIEVEMENTS.map((a) => ({ achievement: a, progress: achievementProgress(a, state) }));
  const unlocked = rows.filter((r) => r.progress.unlocked).length;
  const percent = Math.round((unlocked / rows.length) * 100);
  // The nearest badge is the one with the least left to do, not the one with
  // the largest percentage: a fresh collection is already "20 %" of a rank
  // badge simply by being rank one, which would bury "find your first Keen".
  const next = rows
    .filter((r) => !r.progress.unlocked)
    .sort(
      (a, b) =>
        a.progress.target - a.progress.value - (b.progress.target - b.progress.value) ||
        b.progress.ratio - a.progress.ratio
    )[0];

  const stats: { label: string; value: string | number; hint: string }[] = [
    { label: "Märken", value: `${unlocked}/${rows.length}`, hint: "upplåsta" },
    { label: "Öppnade paket", value: state.packsOpened, hint: "totalt" },
    { label: "Paket idag", value: state.packsToday, hint: "sedan midnatt" },
    { label: "Unika Keens", value: `${state.distinct}/${TOTAL_KEENS}`, hint: "i samlingen" },
    { label: "Samlarrang", value: rank.rank.label, hint: `${rank.points} p` },
  ];

  return (
    <div className="space-y-5">
      <section className="surface relative isolate overflow-hidden px-5 py-6 sm:px-7">
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(90% 140% at 8% -10%, rgba(251,191,36,0.2), transparent 55%), radial-gradient(80% 120% at 94% -20%, rgba(217,70,239,0.2), transparent 60%)",
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex min-w-0 items-center gap-4">
            <span className="relative grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-amber-300/35 bg-gradient-to-br from-amber-400/30 to-fuchsia-500/20 text-amber-100 shadow-[0_0_40px_-12px_rgba(251,191,36,0.75)]">
              <Trophy className="h-8 w-8" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-300/80">Märkesskåpet</p>
              <h2 className="font-display text-2xl font-extrabold text-white sm:text-3xl">Dina bedrifter</h2>
              <p className="mt-1 text-sm text-slate-400">
                {unlocked === rows.length
                  ? "Alla märken är dina. Skåpet är fullt."
                  : `${rows.length - unlocked} märken kvar — de låser upp sig själva när samlingen växer.`}
              </p>
            </div>
          </div>

          <div className="min-w-[11rem]">
            <div className="flex items-baseline justify-between">
              <span className="font-display text-3xl font-extrabold text-white" data-no-translate>
                {unlocked}
                <span className="text-lg text-slate-500">/{rows.length}</span>
              </span>
              <span className="text-sm font-extrabold text-amber-300" data-no-translate>
                {percent}%
              </span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-fuchsia-400 to-sky-400 transition-[width] duration-700"
                style={{ width: `${Math.max(3, percent)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
              <p className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-slate-500">{s.label}</p>
              <p className="mt-0.5 truncate text-lg font-extrabold text-white" data-no-translate>
                {s.value}
              </p>
              <p className="text-[10px] font-semibold text-slate-500">{s.hint}</p>
            </div>
          ))}
        </div>
      </section>

      {next && (
        <section className="relative isolate overflow-hidden rounded-2xl border border-indigo-400/30 bg-indigo-500/10 p-4 sm:p-5">
          <span aria-hidden className="pointer-events-none absolute -right-6 -top-10 h-32 w-32 rounded-full bg-indigo-400/20 blur-2xl" />
          <div className="relative flex flex-wrap items-center gap-4">
            <span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-2xl border text-3xl", TONE[next.achievement.tone].orb)}>
              {next.achievement.emoji}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-indigo-300">
                <Sparkles className="h-3 w-3" /> Närmast att låsa upp
              </p>
              <p className="mt-0.5 truncate font-display text-lg font-extrabold text-white">{next.achievement.title}</p>
              <p className="text-xs text-slate-400">{next.achievement.detail}</p>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                  <div className={cn("h-full rounded-full", TONE[next.achievement.tone].bar)} style={{ width: `${Math.max(4, next.progress.ratio * 100)}%` }} />
                </div>
                <span className="font-mono text-[11px] font-bold text-slate-300" data-no-translate>
                  {next.progress.label}
                </span>
              </div>
            </div>
            <Link
              href="/keens/packs"
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white transition-colors hover:bg-indigo-500"
            >
              <Package className="h-3.5 w-3.5" /> Till paketen <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-end justify-between">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-white">
            <Crown className="h-4 w-4 text-amber-300" /> Alla märken
          </h2>
          <span className="text-[11px] font-bold text-slate-500" data-no-translate>
            {unlocked} upplåsta
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(({ achievement: a, progress: p }) => {
            const tone = TONE[a.tone];
            return (
              <article
                key={a.id}
                className={cn(
                  "relative isolate overflow-hidden rounded-2xl border p-4 transition-colors",
                  p.unlocked ? cn(tone.card, tone.glow) : "border-white/10 bg-white/[0.02]"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "grid h-11 w-11 shrink-0 place-items-center rounded-xl border text-2xl",
                      p.unlocked ? tone.orb : "border-white/10 bg-white/[0.04] grayscale"
                    )}
                  >
                    {a.emoji}
                  </span>
                  <span
                    className={cn(
                      "grid h-6 w-6 place-items-center rounded-full border",
                      p.unlocked
                        ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
                        : "border-white/10 bg-white/[0.03] text-slate-500"
                    )}
                    title={p.unlocked ? "Upplåst" : "Låst"}
                  >
                    {p.unlocked ? <Check className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
                  </span>
                </div>

                <h3 className={cn("mt-2.5 font-display text-base font-extrabold", p.unlocked ? "text-white" : "text-slate-300")}>
                  {a.title}
                </h3>
                <p className="mt-0.5 min-h-[2rem] text-[11px] leading-snug text-slate-400">{a.detail}</p>

                <div className="mt-2.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={cn("h-full rounded-full", p.unlocked ? tone.bar : "bg-slate-600")}
                      style={{ width: `${Math.max(4, p.ratio * 100)}%` }}
                    />
                  </div>
                  <span className={cn("font-mono text-[10px] font-bold", p.unlocked ? tone.text : "text-slate-500")} data-no-translate>
                    {p.unlocked ? "Klar" : p.label}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-[11px] font-bold text-slate-500">
        <Link href="/keens/packs" className="text-indigo-300 hover:text-indigo-200">
          Öppna paket
        </Link>
        <span aria-hidden>·</span>
        <Link href="/keens/market" className="text-indigo-300 hover:text-indigo-200">
          Handla i marknaden
        </Link>
        <span aria-hidden>·</span>
        <span>Märken kostar inget — de bara händer.</span>
      </div>
    </div>
  );
}
