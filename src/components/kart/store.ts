import type { ItemId } from "./items";
import { ITEMS } from "./items";
import { rollQuestion, type KartQuestion } from "./quiz";

export type Phase = "grid" | "countdown" | "racing" | "finished";

export const KARTS = [
  { id: "oobi", label: "Blitz" },
  { id: "oodi", label: "Dash" },
  { id: "ooli", label: "Lulu" },
  { id: "oopi", label: "Pip" },
  { id: "oozi", label: "Zoom" },
] as const;

export const COLOR_PRESETS = [
  "#ff3b3b", "#ff8a1f", "#ffd23b", "#7ee04a", "#20c997", "#22d3ee",
  "#2f7bff", "#8b5cf6", "#ff4fa3", "#ffffff", "#2b2b2b", "#c9a227",
];

/** Status effect bit flags shared over the network. */
export const FX = { spin: 1, star: 2, rocket: 4, shield: 8, zap: 16, boost: 32, ghost: 64 } as const;

export type RemoteState = {
  id: string;
  name: string;
  kart: string;
  color: string;
  x: number;
  y: number;
  z: number;
  ry: number;
  p: number; // progress
  f: number; // finish time ms, 0 if racing
  fx: number;
  bot?: boolean;
  owner: string; // who sends this kart (self for humans, host for bots)
  at: number;
};

export type Bot = {
  id: string; name: string; kart: string; color: string;
  x: number; z: number; ry: number; idx: number; lane: number; laneT: number;
  speed: number; skill: number; lap: number; half: boolean; progress: number; finish: number;
  spinUntil: number; zapUntil: number; boostUntil: number; slot: number;
};

export type Hazard = { id: string; x: number; z: number; by: string; at: number };
export type Shot = { id: string; by: string; target: string; kind: "red" | "blue"; fx: number; fz: number; start: number; dur: number; landed: boolean };

export const playerId =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

export const game = {
  phase: "grid" as Phase,
  countdownEnd: 0,
  raceStart: 0,
  lap: 0,
  progress: 0,
  speed: 0,
  item: null as null | ItemId,
  itemUses: 0,
  /** The question a just-opened power-up asks before it may be used. */
  itemQuiz: null as null | { q: KartQuestion; until: number; item: ItemId },
  /** A wrong answer costs this many milliseconds of top speed. */
  slowUntil: 0,
  rolling: 0, // item roulette end time
  finishTime: 0,
  driftLevel: 0,
  boost: 0,
  offroad: false,
  slot: 0,
  resetToken: 0,
  name: "",
  kart: "oobi",
  color: "#ff3b3b",
  joined: Date.now(),
  botCount: 0,
  training: false,
  /** True when this racer joined after the start; their time is not a record. */
  midrace: false,
  // status effects (performance.now() timestamps)
  spinUntil: 0,
  starUntil: 0,
  rocketUntil: 0,
  shieldUntil: 0,
  zapUntil: 0,
  goldenUntil: 0,
  ghostUntil: 0,
  flashUntil: 0,
  x: 0,
  z: 0,
  roster: [] as { id: string; name: string; kart: string; color: string; joined: number }[],
  /** Last host we actually saw, so a presence blink does not make us host. */
  hostCache: "",
  remotes: new Map<string, RemoteState>(),
  bots: new Map<string, Bot>(),
  hazards: new Map<string, Hazard>(),
  shots: [] as Shot[],
  feed: [] as { id: number; text: string; at: number }[],
  send: (_event: string, _payload: Record<string, unknown>) => {},
  keys: new Set<string>(),
};

let feedId = 0;
export function pushFeed(text: string) {
  game.feed.push({ id: ++feedId, text, at: performance.now() });
  if (game.feed.length > 5) game.feed.shift();
}

/** Host = the earliest player to join the room (stable when others join later). */
export function hostId() {
  const all = [{ id: playerId, joined: game.joined }, ...game.roster];
  all.sort((a, b) => a.joined - b.joined || a.id.localeCompare(b.id));
  const best = all[0]!.id;
  // Presence can drop to nothing for a moment. Forgetting the host then would
  // make every client believe it hosts, spawn its own bot field and drop the
  // real room's racers, so the last host we saw outlives an empty presence. Only
  // an actual roster may replace it.
  if (game.roster.length) game.hostCache = best;
  else if (game.hostCache) return game.hostCache;
  return best;
}
export function isHost() {
  return hostId() === playerId;
}

export function nameOf(id: string) {
  if (id === playerId) return "Du";
  return game.remotes.get(id)?.name ?? game.bots.get(id)?.name ?? game.roster.find((r) => r.id === id)?.name ?? "Någon";
}

export const isInvincible = (now = performance.now()) => game.starUntil > now || game.rocketUntil > now || game.ghostUntil > now;

/** A hit landed on the local player. */
export function hitLocal(kind: string, by: string) {
  const now = performance.now();
  if (isInvincible(now) || game.phase === "finished") return;
  if (game.shieldUntil > now) {
    game.shieldUntil = 0;
    pushFeed(`🛡️ Skölden stoppade ${nameOf(by)}s ${ITEMS[kind as ItemId]?.name ?? kind}!`);
    return;
  }
  game.spinUntil = now + 1300;
  const what = ITEMS[kind as ItemId]?.name ?? kind;
  pushFeed(`💥 ${nameOf(by)} träffade dig med ${what}`);
}

export function hitBot(id: string) {
  const b = game.bots.get(id);
  if (!b) return;
  b.spinUntil = performance.now() + 1300;
}

/** Called on everybody for any hit addressed to `target`. */
export function applyHit(target: string, kind: string, by: string) {
  if (target === playerId) hitLocal(kind, by);
  else if (game.bots.has(target)) hitBot(target);
}

export function applyZap(by: string) {
  const now = performance.now();
  if (by !== playerId && !isInvincible(now)) {
    if (game.shieldUntil > now) game.shieldUntil = 0;
    else {
      game.zapUntil = now + 4500;
      game.spinUntil = now + 900;
      game.item = null;
      game.itemUses = 0;
      game.itemQuiz = null;
    }
  }
  for (const b of Array.from(game.bots.values())) {
    b.zapUntil = now + 4500;
    b.spinUntil = now + 900;
  }
  game.flashUntil = now + 350;
  pushFeed(`⚡ ${nameOf(by)} slog alla med blixt!`);
}

export function addShot(s: Omit<Shot, "start" | "landed" | "dur">) {
  const dur = s.kind === "blue" ? 2600 : 1300;
  game.shots.push({ ...s, start: performance.now(), dur, landed: false });
}

/**
 * A racer who opened the link after the lights went out.
 *
 * Without this, the second pupil to join a race in progress sat on the grid
 * forever: the only thing that ever starts a race is the host's one-shot
 * `start` broadcast, which they were not there for. The host answers a
 * latecomer's `hello` with the race's phase and how long it has been running,
 * and this drops them onto the road with everyone else.
 */
export function joinRace(elapsedMs: number, botCount: number) {
  beginCountdown(botCount);
  game.phase = "racing";
  game.raceStart = performance.now() - Math.max(0, Math.round(elapsedMs));
  game.countdownEnd = 0;
  game.midrace = true;
}

/** Back to the lobby without a reload picking up the old race. */
export function leaveRace() {
  game.phase = "grid";
  game.hostCache = "";
  game.finishTime = 0;
  game.progress = 0;
  game.lap = 0;
  game.bots.clear();
  game.hazards.clear();
  game.shots = [];
  game.feed = [];
  game.itemQuiz = null;
  game.slowUntil = 0;
}

/** Best finish on a track, in this browser. Records stay local on purpose. */
export function bestTimeFor(mapId: string): number {
  try {
    const raw = Number(localStorage.getItem(`kart-best:${mapId}`));
    return Number.isFinite(raw) ? raw : 0;
  } catch {
    return 0;
  }
}

/** Returns true when this finish beat the stored time. */
export function saveBestTime(mapId: string, ms: number): boolean {
  if (!ms) return false;
  const prev = bestTimeFor(mapId);
  if (prev && prev <= ms) return false;
  try {
    localStorage.setItem(`kart-best:${mapId}`, String(Math.round(ms)));
  } catch {
    /* a browser without storage still races */
  }
  return true;
}

/** Called on every client when a race starts (host broadcast or own click). */
export function beginCountdown(botCount: number) {
  const humans = Array.from(new Set(game.roster.map((r) => r.id).concat(playerId))).sort();
  game.slot = Math.max(0, humans.indexOf(playerId));
  game.botCount = botCount;
  game.phase = "countdown";
  game.midrace = false;
  game.countdownEnd = performance.now() + 3500;
  game.lap = 0;
  game.finishTime = 0;
  game.item = null;
  game.itemUses = 0;
  game.itemQuiz = null;
  game.slowUntil = 0;
  game.boost = 0;
  game.spinUntil = game.starUntil = game.rocketUntil = game.shieldUntil = game.zapUntil = game.goldenUntil = game.ghostUntil = 0;
  game.hazards.clear();
  game.shots = [];
  game.feed = [];
  game.bots.clear();
  for (const id of Array.from(game.remotes.keys())) if (game.remotes.get(id)?.bot) game.remotes.delete(id);
  game.resetToken++;
  return humans.length;
}

export type Standing = { id: string; name: string; p: number; f: number; color: string; bot?: boolean | undefined };

export function standings(): Standing[] {
  const all: Standing[] = [
    { id: playerId, name: game.name, p: game.progress, f: game.finishTime, color: game.color },
    ...Array.from(game.remotes.values()).map((r) => ({ id: r.id, name: r.name, p: r.p, f: r.f, color: r.color, bot: r.bot })),
    ...Array.from(game.bots.values()).map((b) => ({ id: b.id, name: b.name, p: b.progress, f: b.finish, color: b.color, bot: true })),
  ];
  all.sort((a, b) => {
    if (a.f && b.f) return a.f - b.f;
    if (a.f) return -1;
    if (b.f) return 1;
    return b.p - a.p;
  });
  return all;
}

export function ordinal(n: number) {
  // Swedish ordinals: 1:a, 2:a, 3:e … 21:a, 22:a, but 11:e and 12:e.
  const v = n % 100;
  const unit = n % 10;
  const suffix = v === 11 || v === 12 ? "e" : unit === 1 || unit === 2 ? "a" : "e";
  return `${n}:${suffix}`;
}

export function formatTime(ms: number) {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const c = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

export const itemEmoji = (id: ItemId | null) => (id ? ITEMS[id].emoji : "");

/** A box just gave you an item: ask the question that unlocks it. */
export function startItemQuiz(item: ItemId, now: number) {
  game.itemQuiz = { q: rollQuestion(), until: now + 9000, item };
}

/**
 * Answer the power-up's question. A right answer unlocks the item in hand; a
 * wrong one (or the clock running out, `pick < 0`) throws the item away and
 * caps your speed for a couple of seconds. Returns what happened so the HUD
 * can sound the right cue.
 */
export function answerItemQuiz(pick: number, now = performance.now()): "right" | "wrong" | null {
  const quiz = game.itemQuiz;
  if (!quiz) return null;
  game.itemQuiz = null;
  const what = `${ITEMS[quiz.item].emoji} ${ITEMS[quiz.item].name}`;
  if (pick === quiz.q.answer) {
    pushFeed(`✅ Rätt svar! ${what} är laddat — tryck E.`);
    return "right";
  }
  game.item = null;
  game.itemUses = 0;
  game.slowUntil = now + 2600;
  pushFeed(pick < 0 ? `⏱️ Inget svar — ${what} försvann, och du tappar fart.` : `❌ Fel svar — ${what} försvann, och du tappar fart.`);
  return "wrong";
}
