/**
 * Keen badges — the long-term goals a collection can work towards.
 *
 * Nothing is stored: every badge is a pure function of the collection the page
 * already loaded, so there is no "unlocked" flag to get out of sync, no reward
 * to claim twice, and a badge you earn is on the shelf the next time the page
 * opens. The thresholds are fractions of the catalogue rather than hard-coded
 * numbers wherever possible, so adding a pack grows the goals with it.
 *
 * Daily quests answer "what should I do today"; these answer "what am I working
 * towards". Both can be true of the same pack opening, and neither needs its own
 * tracking table.
 */

import {
  KEEN_BY_ID,
  OBTAINABLE_KEENS,
  RARITY_META,
  RANKS,
  collectorRank,
  isGiftKeen,
  packProgress,
  type Rarity,
} from "./keens";
import type { KeenState } from "./keens-store";

export type AchievementTone = "amber" | "violet" | "sky" | "emerald" | "rose" | "fuchsia";

export type Achievement = {
  id: string;
  title: string;
  detail: string;
  emoji: string;
  tone: AchievementTone;
  /** The number that unlocks it. */
  target: number;
  /** How far the collection has got — capped by the caller, not here. */
  value: (state: KeenState) => number;
};

/** True when the collection holds any Keen at or above a rarity. */
function hasAtLeast(state: KeenState, min: Rarity): boolean {
  return Object.entries(state.owned).some(([id, count]) => {
    const keen = KEEN_BY_ID[id];
    return count > 0 && !!keen && RARITY_META[keen.rarity].order >= RARITY_META[min].order;
  });
}

/** How many gifted Keens the collection holds (one each). */
function giftCount(state: KeenState): number {
  return Object.entries(state.owned).filter(([id, count]) => {
    const keen = KEEN_BY_ID[id];
    return count > 0 && !!keen && isGiftKeen(keen);
  }).length;
}

const GAMER = packProgress({}, "gamer").total;
const HALLOWEEN = packProgress({}, "halloween").total;

// The rank badges read the real ladder instead of repeating its length, so
// removing or adding a rank moves the goal with it.
const MASTER_INDEX = Math.max(0, RANKS.findIndex((r) => r.label === "Mästare"));

// The completion badge counts pack Keens only: a student can collect every
// drop without a staff gift, so the headline goal should not need one.
const PACK_KEENS = OBTAINABLE_KEENS.filter((k) => !isGiftKeen(k));
const PACK_TOTAL = PACK_KEENS.length;

function packKeensOwned(state: KeenState): number {
  return PACK_KEENS.filter((k) => (state.owned[k.id] ?? 0) > 0).length;
}

// Collection milestones are fractions of that same pack catalogue, not fixed
// counts and not the gift-inclusive total: otherwise "Komplett skåp 5/5"
// unlocked next to a locked "Nästan komplett 5/9". They also shrink when the
// Halloween pack leaves in December, so no badge becomes impossible or
// duplicates the completion goal.
const QUARTER = Math.max(2, Math.round(PACK_TOTAL * 0.25));
const HALF = Math.max(3, Math.round(PACK_TOTAL * 0.5));
const NEARLY = Math.max(4, PACK_TOTAL - 1);

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: "first",
    title: "Första fyndet",
    detail: "Hitta din första Keen.",
    emoji: "🌱",
    tone: "emerald",
    target: 1,
    value: (s) => s.distinct,
  },
  {
    id: "five",
    title: "Liten samling",
    detail: `${QUARTER} Keens från paketen.`,
    emoji: "📦",
    tone: "sky",
    target: QUARTER,
    value: packKeensOwned,
  },
  {
    id: "ten",
    title: "Halvvägs till berömmelse",
    detail: `Hälften av paketkatalogen — ${HALF} Keens.`,
    emoji: "🧭",
    tone: "violet",
    target: HALF,
    value: packKeensOwned,
  },
  {
    id: "fifteen",
    title: "Nästan komplett",
    detail: `Alla utom en — ${NEARLY} Keens från paketen.`,
    emoji: "🌌",
    tone: "fuchsia",
    target: NEARLY,
    value: packKeensOwned,
  },
  {
    id: "gamer",
    title: "Gamer-samlaren",
    detail: `Hela Gamerpaketet (${GAMER} Keens).`,
    emoji: "🎮",
    tone: "violet",
    target: GAMER,
    value: (s) => packProgress(s.owned, "gamer").have,
  },
  {
    id: "halloween",
    title: "Novemberkungen",
    detail: `Hela Halloweenpaketet (${HALLOWEEN} Keens).`,
    emoji: "🎃",
    tone: "amber",
    target: HALLOWEEN,
    value: (s) => packProgress(s.owned, "halloween").have,
  },
  {
    id: "epic",
    title: "Episk ingång",
    detail: "Äg en Episk Keen eller högre.",
    emoji: "🟣",
    tone: "violet",
    target: 1,
    value: (s) => (hasAtLeast(s, "EPISK") ? 1 : 0),
  },
  {
    id: "legendary",
    title: "Legendarisk",
    detail: "Äg en Legendarisk Keen eller högre.",
    emoji: "🌟",
    tone: "amber",
    target: 1,
    value: (s) => (hasAtLeast(s, "LEGENDARISK") ? 1 : 0),
  },
  {
    id: "secret",
    title: "Hemlighetsmakare",
    detail: "Äg en Hemlig eller bättre.",
    emoji: "🕵️",
    tone: "rose",
    target: 1,
    value: (s) => (hasAtLeast(s, "HEMLIG") ? 1 : 0),
  },
  {
    id: "mythic",
    title: "Mytisk tid",
    detail: "Äg en Mystisk Keen.",
    emoji: "🔮",
    tone: "fuchsia",
    target: 1,
    value: (s) => (hasAtLeast(s, "MYSTISK") ? 1 : 0),
  },
  {
    id: "gift",
    title: "Utvald",
    detail: "Få en Keen av personalen eller ägaren.",
    emoji: "🎁",
    tone: "amber",
    target: 1,
    value: giftCount,
  },
  {
    id: "dupes",
    title: "Dubblettkungen",
    detail: "Tio dubbletter att byta in på en gång.",
    emoji: "🃏",
    tone: "sky",
    target: 10,
    value: (s) => s.dupes,
  },
  {
    id: "packs10",
    title: "Paketöppnare",
    detail: "Öppna tio paket.",
    emoji: "📬",
    tone: "emerald",
    target: 10,
    value: (s) => s.packsOpened,
  },
  {
    id: "packs50",
    title: "Paketveteran",
    detail: "Öppna femtio paket.",
    emoji: "🗃️",
    tone: "sky",
    target: 50,
    value: (s) => s.packsOpened,
  },
  {
    id: "today5",
    title: "Fem på en dag",
    detail: "Öppna fem paket samma dag.",
    emoji: "⚡",
    tone: "amber",
    target: 5,
    value: (s) => s.packsToday,
  },
  {
    id: "master",
    title: "Mästarrangen",
    detail: `Nå samlarrangen ${RANKS[MASTER_INDEX]?.label ?? "Mästare"}.`,
    emoji: "🏅",
    tone: "amber",
    // index is 0-based; +1 so the card reads 3/5 instead of 2/5.
    target: MASTER_INDEX + 1,
    value: (s) => collectorRank(s.owned).index + 1,
  },
  {
    id: "king",
    title: "Keen-Kungen",
    detail: "Nå den högsta samlarrangen.",
    emoji: "👑",
    tone: "rose",
    target: RANKS.length,
    value: (s) => collectorRank(s.owned).index + 1,
  },
  {
    id: "complete",
    title: "Komplett skåp",
    detail: `Samla alla ${PACK_TOTAL} Keens som finns i paketen.`,
    emoji: "🏆",
    tone: "fuchsia",
    target: PACK_TOTAL,
    value: packKeensOwned,
  },
];

export type AchievementProgress = {
  value: number;
  target: number;
  ratio: number;
  unlocked: boolean;
  label: string;
};

export function achievementProgress(a: Achievement, state: KeenState): AchievementProgress {
  const raw = Math.max(0, Math.floor(a.value(state)));
  const value = Math.min(raw, a.target);
  return {
    value,
    target: a.target,
    ratio: a.target > 0 ? value / a.target : 1,
    unlocked: raw >= a.target,
    label: `${value}/${a.target}`,
  };
}

/** How many badges a collection has unlocked. */
export function unlockedAchievements(state: KeenState): number {
  return ACHIEVEMENTS.reduce((n, a) => n + (achievementProgress(a, state).unlocked ? 1 : 0), 0);
}
