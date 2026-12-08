"use server";

import { prisma } from "@/lib/prisma";
import { createClient } from "@supabase/supabase-js";
import { adminKeenHolders, giveAdminKeen, giveKeen, takeKeen, ownedKeens } from "@/lib/keen-grant";
import { ADMIN_KEEN_ID, KEEN_BY_ID, OBTAINABLE_KEEN_IDS, PACK_OPEN_IDS } from "@/lib/keen-catalogue";
import { describeLocation } from "@/lib/geo";
import { GIFT_COINS, GIFT_COOLDOWN_MS, GIFT_LABEL, GIFT_POPUP, giftWait } from "@/lib/gift";
import { XP_PER_LEVEL, levelFor, xpForLevel } from "@/lib/levels";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  process.env.SUPABASE_SERVICE_ROLE_KEY || ""
);

type S = { role: string; code: string };
type Level = "STAFF" | "SECURITY" | "ADMIN" | "OWNER";
type Res = {
  ok: boolean;
  info?: string;
  newOwner?: string;
  role?: string;
  code?: string;
  holders?: string[];
  owned?: { keenId: string; count: number }[];
};

const GENERIC_FAILURE = "Något gick fel. Försök igen.";

/**
 * Every mutating action funnels through here so that
 *  - the caller's code is always checked against the live codes in the DB, and
 *  - a database hiccup returns a clean failure object instead of throwing.
 * A thrown error from a server action becomes an unhandled rejection in the
 * browser (and, in dev, the error overlay), which is exactly what we don't want.
 */
async function withAuth(min: Level, s: S | null | undefined, fn: () => Promise<Res>): Promise<Res> {
  try {
    if (!(await ok(s, min))) {
      // A silent no-op is the worst answer a tool can give: the button looks
      // broken and the person presses it again, harder. Say what it needs.
      return { ok: false, info: `Koden har inte behörighet för detta — kräver ${LEVEL_LABEL[min]}. Lås upp igen.` };
    }
    return await fn();
  } catch {
    return { ok: false, info: GENERIC_FAILURE };
  }
}

const LEVEL_LABEL: Record<Level, string> = {
  STAFF: "personal",
  SECURITY: "säkerhetskoden",
  ADMIN: "adminkoden",
  OWNER: "ägarkoden",
};

/** The strength of each role, weakest first. */
const LEVEL_ORDER: Level[] = ["STAFF", "SECURITY", "ADMIN", "OWNER"];

/**
 * Which role a code really is, read from the live codes.
 *
 * One code can open more than one card if the owner set two of them alike, so
 * the strongest match wins — that is the role the person is holding.
 */
async function roleOf(s: S | null | undefined): Promise<Level | null> {
  if (!s?.code) return null;
  const settings = await prisma.adminSettings.findFirst();
  if (!settings) return null;
  if (s.code === settings.ownerCode) return "OWNER";
  if (s.code === settings.adminCode) return "ADMIN";
  if (s.code === settings.securityCode) return "SECURITY";
  return null;
}

/**
 * Is this session's code one of the live codes, and does it reach `need`?
 *
 * The console pages used to trust `localStorage`: whatever role the browser
 * said it was, that is the console it drew. Anybody could type
 * `{"role":"OWNER"}` into it and be shown the owner's whole control room — every
 * button then failed the server check, but the screens themselves looked like
 * everyone had the keys. Each console asks this on load now and locks itself
 * when the answer is no, so the console you can *see* is the console you hold.
 */
export async function verifySession(s: S | null | undefined, need: Level) {
  try {
    const role = await roleOf(s);
    if (!role) return { ok: false, role: null as string | null };
    return { ok: LEVEL_ORDER.indexOf(role) >= LEVEL_ORDER.indexOf(need), role };
  } catch {
    return { ok: false, role: null as string | null };
  }
}

async function ok(s: S | null | undefined, min: Level): Promise<boolean> {
  if (!s?.code) return false;
  const settings = await prisma.adminSettings.findFirst();
  if (!settings) return false;
  if (min === "STAFF")
    return s.code === settings.ownerCode || s.code === settings.adminCode || s.code === settings.securityCode;
  if (min === "SECURITY") return s.code === settings.ownerCode || s.code === settings.securityCode;
  if (min === "ADMIN") return s.code === settings.ownerCode || s.code === settings.adminCode;
  if (min === "OWNER") return s.code === settings.ownerCode;
  return false;
}

async function log(username: string, action: string) {
  await prisma.activity.create({ data: { username, action } });
}

/**
 * Make every stored level agree with its XP again.
 *
 * One statement, and idempotent: rows that are already right do not match the
 * `WHERE`, so pressing it twice costs nothing. Every mass write below calls it,
 * which is what stops a wipe or a wave from leaving "Lv 27 · 0 XP" standing in
 * a list that only reads the stored level.
 */
export async function repairLevels(): Promise<number> {
  try {
    const res = await prisma.$executeRaw`
      UPDATE "Profile"
         SET level = (FLOOR(GREATEST(0, xp) / ${XP_PER_LEVEL}) + 1)::int, "updatedAt" = NOW()
       WHERE level <> (FLOOR(GREATEST(0, xp) / ${XP_PER_LEVEL}) + 1)::int`;
    return Number(res) || 0;
  } catch {
    return 0;
  }
}

/**
 * Move XP and coins, and keep the stored level exact.
 *
 * The grant buttons used to `increment` a column and stop there: a −500 on an
 * account with 300 XP wrote −200, which no level can be derived from, and a
 * +500 left `level` behind until somebody happened to run a repair. One
 * statement now does both, clamped at zero, so no reader can catch the row in
 * between and "Lv 27 · 0 XP" cannot come back.
 */
async function moveWallet(
  id: string,
  addXp: number,
  addCoins = 0
): Promise<{ xp: number; coins: number; level: number } | null> {
  try {
    const rows = await prisma.$queryRaw<{ xp: number; coins: number; level: number }[]>`
      UPDATE "Profile"
         SET xp = GREATEST(0, xp + ${addXp}),
             coins = GREATEST(0, coins + ${addCoins}),
             level = (FLOOR(GREATEST(0, xp + ${addXp}) / ${XP_PER_LEVEL}) + 1)::int,
             "updatedAt" = NOW()
       WHERE id = ${id}
      RETURNING xp, coins, level`;
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

const userShape = (u: any) => ({
  id: u.id,
  username: u.username,
  role: u.role,
  // Derived, never read: a row an older build left at "Lv 27 · 0 XP" shows up
  // here as level 1 the moment it is listed, so a reset can be *seen* working.
  level: levelFor(u.xp),
  xp: u.xp,
  coins: u.coins,
  warnings: u.warnings,
  bannedUntil: u.bannedUntil ? u.bannedUntil.toISOString() : null,
  lastSeenAt: u.lastSeenAt ? u.lastSeenAt.toISOString() : null,
  livePath: u.livePath,
  secretNote: u.secretNote,
  pinned: Boolean(u.pinned),
});

/**
 * What a console list may print about a connection.
 *
 * The address in full — half an address cannot be compared, pasted into a
 * report or matched against another account. But never the owner's own: the
 * admin and security panels open with a shared code, and a shared code is not
 * a person who has been trusted with that. An account that shares the owner's
 * address is withheld too, otherwise the address leaks through the second
 * account.
 */
function withAddress(u: any, withheld: Set<string>) {
  const hidden = !!u.lastIp && withheld.has(u.lastIp);
  return { ...userShape(u), ip: hidden ? null : u.lastIp ?? null, ipHidden: hidden };
}

/** Every address the owner's own account has been seen from. */
async function ownerAddresses(): Promise<Set<string>> {
  try {
    const rows = await prisma.profile.findMany({ where: { role: "OWNER" }, select: { id: true, lastIp: true } });
    const ids = rows.map((r) => r.id);
    const seen = ids.length
      ? await prisma.profileIp.findMany({ where: { profileId: { in: ids } }, select: { ip: true } }).catch(() => [])
      : [];
    return new Set(
      [...rows.map((r) => r.lastIp), ...seen.map((r) => r.ip)].filter((ip): ip is string => !!ip)
    );
  } catch {
    return new Set();
  }
}

/**
 * A typed address, or null.
 *
 * Deliberately strict about the shape only — whether it exists is not
 * something the console can know, and a mistaken digit is caught by the person
 * who owns the connection rather than silently blocking a stranger.
 */
function cleanAddress(raw: unknown): string | null {
  const ip = String(raw ?? "").trim();
  if (!ip || ip.length > 45) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    return ip.split(".").every((n) => Number(n) <= 255) ? ip : null;
  }
  if (ip.includes(":") && /^[0-9a-fA-F:.]+$/.test(ip)) return ip;
  return null;
}

/** Loopback, LAN and link-local — never a real visitor's public address. */
function internalAddress(ip: string): boolean {
  if (ip.startsWith("10.") || ip.startsWith("127.") || ip.startsWith("192.168.") || ip.startsWith("169.254.")) return true;
  if (/^172\.(\d+)\./.test(ip)) {
    const n = Number(/^172\.(\d+)\./.exec(ip)![1]);
    if (n >= 16 && n <= 31) return true;
  }
  const low = ip.toLowerCase();
  return low.startsWith("fc") || low.startsWith("fd") || low.startsWith("fe80") || low === "::1";
}

/**
 * "Fäst" puts a user on top of every staff list; the queries come back newest
 * first, so a stable sort by the pin flag keeps that order inside each group.
 * Without this the pin button wrote to the database and nothing ever moved.
 */
const byPinnedFirst = (a: { pinned: boolean }, b: { pinned: boolean }) => Number(b.pinned) - Number(a.pinned);

const time = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Whole numbers only, and never NaN.
 *
 * Every duration in this console arrives as a string from a modal. `NaN` used
 * to go straight into `new Date(...)`, which Prisma rejected, so the user saw
 * "Något gick fel" instead of a ban. Clamping at the edge is what keeps those
 * actions honest.
 */
const whole = (value: unknown, fallback = 0): number => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : fallback;
};

/** Minutes already used today by the shared console budget. */
function startOfDay(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

const ADMIN_COIN_DAILY_CAP = 1000;

/**
 * Who a staff code may act on.
 *
 * The old actions took a username and never looked at the target's role, so a
 * security code could ban an admin and an admin could ban a colleague. The
 * in-app moderation panel already refuses that; this makes both tools agree.
 * Only the owner reaches staff accounts, and nobody reaches the owner.
 */
async function targetGuard(
  actorRole: string,
  username: string
): Promise<{ ok: true; id: string; username: string; role: string } | { ok: false; info: string }> {
  const t = await prisma.profile.findUnique({
    where: { username },
    select: { id: true, username: true, role: true },
  });
  if (!t) return { ok: false, info: "Användaren finns inte." };
  if (t.role === "OWNER") return { ok: false, info: "Ägarens konto är skyddat." };
  if (actorRole !== "OWNER" && (t.role === "ADMIN" || t.role === "SECURITY")) {
    return { ok: false, info: "Bara ägaren kan göra det mot personal." };
  }
  return { ok: true, ...t };
}

/** Security may only lift short sanctions; a day-long ban is someone else's call. */
function secCanUndo(until: Date | null): { ok: true } | { ok: false; info: string } {
  if (!until) return { ok: true };
  if (until.getTime() - Date.now() > 60 * 60_000) {
    return { ok: false, info: "Bara admin eller ägaren kan häva den bannen." };
  }
  return { ok: true };
}

// ─── unlock ──────────────────────────────────────────────────────────────

export async function unlock(code: string, kind: "OWNER" | "ADMIN" | "SECURITY") {
  try {
    const clean = (code || "").trim();
    if (!clean) return { ok: false, role: "", code: "" };
    const settings = await prisma.adminSettings.findFirst();
    if (!settings) return { ok: false, role: "", code: "" };
    if (kind === "OWNER" && clean === settings.ownerCode) return { ok: true, role: "OWNER", code: clean };
    if (kind === "ADMIN" && clean === settings.adminCode) return { ok: true, role: "ADMIN", code: clean };
    if (kind === "SECURITY" && clean === settings.securityCode) return { ok: true, role: "SECURITY", code: clean };
    return { ok: false, role: "", code: "" };
  } catch {
    return { ok: false, role: "", code: "" };
  }
}

// ─── read models ─────────────────────────────────────────────────────────

export async function getOwnerData(s: S) {
  try {
    if (!(await ok(s, "OWNER"))) return null;
    const [users, settings, logRows, quizzes, decks, games, teachers] = await Promise.all([
      prisma.profile.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.adminSettings.findFirst(),
      prisma.activity.findMany({
        where: { NOT: { action: { startsWith: "chat-react:" } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.quiz.count(),
      prisma.flashcardCollection.count(),
      prisma.gameSession.count(),
      prisma.profile.count({ where: { role: "TEACHER" } }),
    ]);
    const totXP = users.reduce((a, u) => a + u.xp, 0);
    const totCoins = users.reduce((a, u) => a + u.coins, 0);
    return {
      // The owner sees their own connection: the withholding in
      // `withAddress` is for the shared admin and security codes.
      users: users.map((u) => withAddress(u, new Set())).sort(byPinnedFirst),
      // Explicit shape, with dates as ISO strings: the console needs to know
      // *when* the notice ends, not just the text.
      settings: settings
        ? {
            ownerCode: settings.ownerCode,
            adminCode: settings.adminCode,
            securityCode: settings.securityCode,
            broadcast: settings.broadcast ?? "",
            broadcastUntil: settings.broadcastUntil ? settings.broadcastUntil.toISOString() : null,
            shutdown: settings.shutdown,
          }
        : {
            ownerCode: "",
            adminCode: "",
            securityCode: "",
            broadcast: "",
            broadcastUntil: null,
            shutdown: false,
          },
      log: logRows.map((l) => ({ username: l.username, action: l.action, createdAt: time(l.createdAt) })),
      stats: { users: users.length, teachers, quizzes, decks, games, totXP, totCoins },
    };
  } catch {
    return null;
  }
}

export async function getAdminData(s: S) {
  try {
    if (!(await ok(s, "ADMIN"))) return null;
    const [users, logRows, settings, gifts, blocks] = await Promise.all([
      prisma.profile.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.activity.findMany({
        where: { NOT: { action: { startsWith: "chat-react:" } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.adminSettings.findFirst({ select: { broadcast: true, broadcastUntil: true } }),
      // The two-hour gift cooldown lives in the ledger, so the countdown below
      // is the same one the in-app panel shows — and the same one that blocks it.
      prisma.coinGrant
        .findMany({
          where: { staffName: GIFT_LABEL, createdAt: { gte: new Date(Date.now() - GIFT_COOLDOWN_MS) } },
          orderBy: { createdAt: "desc" },
          select: { targetId: true, createdAt: true },
        })
        .catch(() => [] as { targetId: string; createdAt: Date }[]),
      // A banned account can come back as a new account; an IP block cannot.
      // The row has to show that difference, and offer to lift it.
      prisma.blockedIp
        .findMany({ select: { ip: true, until: true } })
        .catch(() => [] as { ip: string; until: Date | null }[]),
    ]);
    const until = settings?.broadcastUntil ?? null;
    const live = !!settings?.broadcast?.trim() && (!until || until.getTime() > Date.now());
    const withheld = await ownerAddresses();
    const giftReady = new Map<string, string>();
    for (const g of gifts) {
      if (giftReady.has(g.targetId)) continue;
      giftReady.set(g.targetId, new Date(g.createdAt.getTime() + GIFT_COOLDOWN_MS).toISOString());
    }
    // A timed block that has run out is a row, not a block: the student app
    // stops enforcing it on its own, so the console must not claim otherwise.
    const blockedNow = new Map<string, string | null>();
    for (const b of blocks) {
      if (b.until && b.until.getTime() <= Date.now()) continue;
      blockedNow.set(b.ip, b.until ? b.until.toISOString() : null);
    }
    return {
      users: users
        .map((u) => ({
          ...withAddress(u, withheld),
          giftReadyAt: giftReady.get(u.id) ?? null,
          ipBlocked: !!u.lastIp && blockedNow.has(u.lastIp),
          ipBlockedUntil: u.lastIp ? blockedNow.get(u.lastIp) ?? null : null,
        }))
        .sort(byPinnedFirst),
      // The banner tab needs to show what is already on screen — otherwise an
      // admin opens it, sees an empty box, and assumes nothing is running.
      settings: {
        broadcast: live ? settings!.broadcast : "",
        broadcastUntil: live && until ? until.toISOString() : null,
      },
      log: logRows.map((l) => ({ username: l.username, action: l.action, createdAt: time(l.createdAt) })),
    };
  } catch {
    return null;
  }
}

export async function getSecurityData(s: S) {
  try {
    if (!(await ok(s, "SECURITY"))) return null;
    const [users, logRows, withheld] = await Promise.all([
      prisma.profile.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.activity.findMany({
        where: { NOT: { action: { startsWith: "chat-react:" } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      ownerAddresses(),
    ]);
    return {
      users: users.map((u) => withAddress(u, withheld)).sort(byPinnedFirst),
      log: logRows.map((l) => ({ username: l.username, action: l.action, createdAt: time(l.createdAt) })),
    };
  } catch {
    return null;
  }
}

export async function getOwnerExtra(s: S) {
  try {
    if (!(await ok(s, "OWNER"))) return null;
    const [requests, blocked] = await Promise.all([
      prisma.banRequest.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.blockedIp.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    ]);
    const now = Date.now();
    return {
      requests: requests.map((r) => ({
        id: r.id,
        target: r.targetUsername,
        admin: r.adminUsername,
        minutes: r.minutes,
        reason: r.reason,
        status: r.status,
        createdAt: time(r.createdAt),
      })),
      // A timed block whose end has passed is still a row, but not a block: the
      // student app stops enforcing it on its own. Marked so the list agrees.
      blocked: blocked.map((b) => ({
        id: b.id,
        ip: b.ip,
        reason: b.reason,
        byName: b.byName,
        until: time(b.until),
        createdAt: time(b.createdAt),
        active: !b.until || b.until.getTime() > now,
      })),
    };
  } catch {
    return null;
  }
}

export async function spyOnChats(s: S) {
  try {
    if (!(await ok(s, "STAFF"))) return null;
    const [global, inbox, staff, reqs] = await Promise.all([
      prisma.chatMessage.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
      prisma.ownerMessage.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.staffChat.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.chatRequest.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    return {
      global: global.map((m) => ({ id: m.id, from: m.name, role: m.role, text: m.text, at: time(m.createdAt) })),
      inbox: inbox.map((m) => ({
        id: m.id,
        from: m.fromUsername,
        about: m.aboutUsername,
        // The [chatt:<id>] tag is for dedupe, not for reading: strip it from
        // the staff inbox so a report is a sentence, not a UUID.
        text: m.message.replace(/\s*\[chatt:[^\]]+\]\s*$/, ""),
        resolved: m.resolved,
        at: time(m.createdAt),
      })),
      staff: staff.map((m) => ({ id: m.id, channel: m.channel, from: m.fromRole, text: m.text, at: time(m.createdAt) })),
      requests: reqs.map((r) => ({ id: r.id, from: r.fromUser, to: r.toUser, status: r.status, at: time(r.createdAt) })),
    };
  } catch {
    return null;
  }
}

// ─── staff chat ──────────────────────────────────────────────────────────

export async function getStaffChat(s: S, channel: string) {
  try {
    if (!(await ok(s, "STAFF"))) return [];
    // Newest hundred, oldest-first for reading: `asc + take` stopped showing
    // new messages forever once a channel passed a hundred.
    const rows = await prisma.staffChat.findMany({
      where: { channel },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.reverse();
  } catch {
    return [];
  }
}

/** Remove one chat message. Staff only; the row is gone from every reader. */
export async function deleteStaffChat(s: S, id: string) {
  return withAuth("STAFF", s, async () => {
    const gone = await prisma.staffChat.deleteMany({ where: { id } });
    if (!gone.count) return { ok: false, info: "Meddelandet fanns inte längre." };
    await log("[STAFF]", "raderade ett chattmeddelande");
    return { ok: true, info: "Meddelandet raderat." };
  });
}

/** Close (or reopen) a chat report in the staff inbox. */
export async function resolveOwnerMessage(s: S, id: string, resolved: boolean) {
  return withAuth("STAFF", s, async () => {
    await prisma.ownerMessage.update({ where: { id }, data: { resolved } });
    await log("[STAFF]", resolved ? "markerade en rapport som klar" : "återöppnade en rapport");
    return { ok: true, info: resolved ? "Rapporten markerad som klar." : "Rapporten är öppen igen." };
  });
}

export async function sendStaffChat(s: S, channel: string, text: string) {
  return withAuth("STAFF", s, async () => {
    const body = text.trim().slice(0, 1000);
    if (!body) return { ok: false, info: "" };
    await prisma.staffChat.create({ data: { channel, fromRole: s.role, text: body } });
    return { ok: true };
  });
}

export async function getChats(s: S, channel: string) {
  return getStaffChat(s, channel);
}
export async function sendChat(s: S, channel: string, text: string) {
  return sendStaffChat(s, channel, text);
}

// ─── Keen economy ───────────────────────────────────────────────────────

/**
 * The collection economy, for the owner's Keens panel.
 *
 * Read-only and deliberately day-scoped: "what happened today" is the question
 * a live console can answer, while all-time totals are one number that never
 * changes fast enough to need a screen. `packId: "marknad"` marks a market buy
 * or sale (also recorded in KeenOpen); those are separated from real pack
 * openings so the panel does not call a market trade an opened pack.
 */
export async function getKeenOps(s: S) {
  try {
    if (!(await ok(s, "OWNER"))) return null;
    const since = new Date();
    since.setHours(0, 0, 0, 0);

    const [opensToday, packOpens, marketToday, spent, refunded, rarities, recent, grouped, coins, copies] =
      await Promise.all([
        prisma.keenOpen.count({ where: { createdAt: { gte: since } } }),
        // One pack is one transaction, and every pull in it shares the same
        // createdAt. Counting rows called a five-pack five packs, and counted
        // a staff gift (packId "gava") as one too.
        prisma.keenOpen.groupBy({
          by: ["createdAt"],
          where: { createdAt: { gte: since }, packId: { in: PACK_OPEN_IDS } },
        }),
        prisma.keenOpen.count({ where: { createdAt: { gte: since }, packId: "marknad" } }),
        prisma.keenOpen.aggregate({ _sum: { spent: true }, where: { createdAt: { gte: since } } }),
        // Duplicate refunds only: a market sale also stores its proceeds in
        // `refund`, but that is a payout, not a refund, and mixing them made
        // the "Återbetalt" card look like the economy was leaking coins.
        prisma.keenOpen.aggregate({
          _sum: { refund: true },
          where: { createdAt: { gte: since }, packId: { not: "marknad" } },
        }),
        prisma.keenOpen.groupBy({
          by: ["rarity"],
          _count: { _all: true },
          where: { createdAt: { gte: since } },
        }),
        prisma.keenOpen.findMany({
          orderBy: { createdAt: "desc" },
          take: 12,
          select: {
            id: true,
            username: true,
            keenId: true,
            rarity: true,
            packId: true,
            isNew: true,
            spent: true,
            createdAt: true,
          },
        }),
        // Same definition as the player leaderboard: only what is obtainable
        // now, so an out-of-season Halloween collection is not ranked in
        // December on one screen and dropped on the other.
        prisma.profileKeen.groupBy({
          by: ["profileId"],
          _count: { _all: true },
          where: { keenId: { in: OBTAINABLE_KEEN_IDS } },
        }),
        prisma.profile.aggregate({ _sum: { coins: true } }),
        prisma.profileKeen.aggregate({ _sum: { count: true } }),
      ]);

    // Read a few extra so removing shadowed accounts still leaves eight.
    const ranked = [...grouped].sort((a, b) => b._count._all - a._count._all).slice(0, 20);
    const profiles = await prisma.profile.findMany({
      where: { id: { in: ranked.map((r) => r.profileId) } },
      select: { id: true, username: true, role: true, shadowed: true },
    });
    const byId = new Map(profiles.map((p) => [p.id, p]));
    const total = rarities.reduce((a, r) => a + r._count._all, 0) || 1;

    return {
      stats: {
        opensToday,
        packsToday: packOpens.length,
        marketToday,
        spentToday: spent._sum.spent ?? 0,
        refundedToday: refunded._sum.refund ?? 0,
        coinsHeld: coins._sum.coins ?? 0,
        copies: copies._sum.count ?? 0,
        collectors: grouped.length,
      },
      rarities: rarities
        .map((r) => ({
          rarity: r.rarity,
          count: r._count._all,
          percent: Math.round((r._count._all / total) * 100),
        }))
        .sort((a, b) => b.count - a.count),
      recent: recent.map((r) => ({
        id: r.id,
        username: r.username,
        keenId: r.keenId,
        rarity: r.rarity,
        packId: r.packId,
        isNew: r.isNew,
        spent: r.spent,
        at: time(r.createdAt),
      })),
      top: ranked
        .map((r) => {
          const p = byId.get(r.profileId);
          return {
            username: p?.username ?? "—",
            role: p?.role ?? "STUDENT",
            count: r._count._all,
            shadowed: p?.shadowed ?? false,
          };
        })
        // Number the list after the hidden accounts are gone: numbering first
        // left the visible list starting at #2 or #3.
        .filter((r) => !r.shadowed && r.username !== "—")
        .slice(0, 8)
        .map((r, i) => ({ ...r, pos: i + 1 })),
    };
  } catch {
    return null;
  }
}

// ─── owner powers ────────────────────────────────────────────────────────

export async function banUser(s: S, username: string, minutes: number, msg: string) {
  return withAuth("OWNER", s, async () => {
    const mins = whole(minutes, 0);
    const until = mins <= 0 ? new Date("2099-01-01") : new Date(Date.now() + mins * 60000);
    await prisma.profile.update({ where: { username }, data: { bannedUntil: until, banMessage: msg || null } });
    await log("[OWNER]", `bannade ${username} (${mins <= 0 ? "FÖR ALLTID" : mins + " min"})`);
    return { ok: true, info: `${username} bannad!` };
  });
}

export async function unbanUser(s: S, username: string) {
  return withAuth("OWNER", s, async () => {
    await prisma.profile.update({ where: { username }, data: { bannedUntil: null, banMessage: null } });
    await log("[OWNER]", `unbannade ${username}`);
    return { ok: true, info: `${username} är fri!` };
  });
}

export async function giveXP(s: S, id: string, username: string, amt: number) {
  return withAuth("OWNER", s, async () => {
    const n = whole(amt, 0);
    if (!n) return { ok: false, info: "Skriv ett antal XP." };
    if (Math.abs(n) > 1_000_000) return { ok: false, info: "Max ±1 000 000 XP per gång." };
    const wallet = await moveWallet(id, n);
    if (!wallet) return { ok: false, info: `${username} finns inte längre.` };
    await log("[OWNER]", `gav ${n} XP till ${username} (nu ${wallet.xp} XP · nivå ${wallet.level})`);
    return {
      ok: true,
      info: `${n > 0 ? "+" : ""}${n} XP till ${username} — nu ${wallet.xp} XP · nivå ${wallet.level}.`,
    };
  });
}

export async function giveCoins(s: S, id: string, username: string, amt: number) {
  return withAuth("OWNER", s, async () => {
    const n = whole(amt, 0);
    if (!n) return { ok: false, info: "Skriv ett antal mynt." };
    if (Math.abs(n) > 1_000_000) return { ok: false, info: "Max ±1 000 000 mynt per gång." };
    const wallet = await moveWallet(id, 0, n);
    if (!wallet) return { ok: false, info: `${username} finns inte längre.` };
    await prisma.coinGrant.create({
      data: { staffId: "console:OWNER", staffName: "OWNER", targetId: id, targetName: username, amount: n },
    }).catch(() => {});
    await log("[OWNER]", `gav ${n} mynt till ${username}`);
    return { ok: true, info: `${n > 0 ? "+" : ""}${n} mynt till ${username}` };
  });
}

export async function renameUser(s: S, id: string, old: string, newName: string) {
  return withAuth("OWNER", s, async () => {
    const clean = newName.trim();
    if (clean.length < 3) return { ok: false, info: "Minst 3 tecken i namnet." };
    await prisma.profile.update({ where: { id }, data: { username: clean } });
    await log("[OWNER]", `bytte namn ${old} → ${clean}`);
    return { ok: true, info: `${old} heter nu ${clean}.` };
  });
}

export async function setRole(s: S, id: string, username: string, role: string) {
  return withAuth("OWNER", s, async () => {
    const allowed = ["STUDENT", "TEACHER", "ADMIN", "OWNER", "SECURITY"];
    if (!allowed.includes(role)) return { ok: false, info: "Ogiltig roll." };
    // There is exactly one owner. Without this guard a second click could mint
    // a second account that no one — not even the first owner — can discipline.
    if (role === "OWNER") {
      const others = await prisma.profile.count({ where: { role: "OWNER", NOT: { id } } });
      if (others > 0) return { ok: false, info: "Det finns redan en ägare." };
    }
    await prisma.profile.update({ where: { id }, data: { role: role as any } });
    await log("[OWNER]", `satte roll ${role} på ${username}`);
    return { ok: true, info: `${username} är nu ${role}.` };
  });
}

export async function resetPassword(s: S, id: string, username: string, notify: boolean, customPw: string) {
  return withAuth("OWNER", s, async () => {
    const newPw = customPw.trim() || Math.random().toString(36).slice(-8);
    if (newPw.length < 6) return { ok: false, info: "Lösenordet måste vara minst 6 tecken." };
    const { error } = await supabaseAdmin.auth.admin.updateUserById(id, { password: newPw });
    // The old code reported success no matter what Supabase answered.
    if (error) return { ok: false, info: `Kunde inte byta lösenord: ${error.message}` };
    if (notify) await prisma.profile.update({ where: { id }, data: { passwordNote: newPw } });
    await log("[OWNER]", `återställde lösenord på ${username}`);
    return { ok: true, info: `Nytt lösenord: ${newPw}` };
  });
}

export async function getEmail(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    const { data } = await supabaseAdmin.auth.admin.getUserById(id);
    await log("[OWNER]", `kikade email på ${data?.user?.email}`);
    return { ok: true, info: `${username}: ${data?.user?.email || "okänd"}` };
  });
}

export async function deleteUser(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (error) return { ok: false, info: `Kunde inte radera: ${error.message}` };
    await prisma.profile.delete({ where: { id } });
    await log("[OWNER]", `RADERADE ${username}`);
    return { ok: true, info: `${username} raderad.` };
  });
}

// ─── broadcast ───────────────────────────────────────────────────────────

/** Longest a timed sändning may run: a day. Anything longer is "tills vidare". */
const MAX_BROADCAST_MINUTES = 1440;

/**
 * Turn a chosen duration into the moment the notice stops.
 *
 * `null` (or a nonsense value) means "until someone stops it". Clamping here,
 * on the server, is what makes the duration real: the browser could post any
 * number, and an unchecked one would either expire instantly or run for a year.
 */
function broadcastEndsAt(minutes: number | null | undefined): Date | null {
  if (minutes === null || minutes === undefined) return null;
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m <= 0) return null;
  return new Date(Date.now() + Math.min(m, MAX_BROADCAST_MINUTES) * 60_000);
}

/** "tills vidare" or "10 min", for the log line. */
function describeDuration(minutes: number | null | undefined, until: Date | null): string {
  return until && minutes ? `${minutes} min` : "tills vidare";
}

/**
 * The one place a broadcast is written and cleared, shared by the owner and
 * admin actions so the two consoles can never disagree about what an empty
 * message or a duration means.
 */
async function applyBroadcast(tag: string, text: string, minutes: number | null | undefined): Promise<Res> {
  const existing = await prisma.adminSettings.findFirst();
  if (!existing) return { ok: false, info: GENERIC_FAILURE };

  const clean = (text ?? "").trim();

  // Empty text means "stop it", the same as pressing the stop button. That is
  // what the old clear button posted, and a half-typed message should never
  // turn into a blank banner nobody can dismiss.
  if (!clean) {
    await prisma.adminSettings.update({
      where: { id: existing.id },
      data: { broadcast: null, broadcastUntil: null },
    });
    await log(tag, "stoppade sändningen");
    return { ok: true, info: "Sändningen är stoppad." };
  }

  const until = broadcastEndsAt(minutes);
  await prisma.adminSettings.update({
    where: { id: existing.id },
    data: { broadcast: clean, broadcastUntil: until },
  });
  await log(tag, `sändning (${describeDuration(minutes, until)}): "${clean.slice(0, 50)}"`);
  return {
    ok: true,
    info: until ? `Sänt! Slutar om ${minutes} min.` : "Sänt! Den ligger kvar tills du stoppar den.",
  };
}

export async function setBroadcast(s: S, text: string, minutes: number | null = null) {
  return withAuth("OWNER", s, () => applyBroadcast("[OWNER]", text, minutes));
}

export async function stopBroadcast(s: S) {
  return withAuth("OWNER", s, () => applyBroadcast("[OWNER]", "", null));
}


export async function setShutdown(s: S, on: boolean) {
  return withAuth("OWNER", s, async () => {
    const existing = await prisma.adminSettings.findFirst();
    if (existing) await prisma.adminSettings.update({ where: { id: existing.id }, data: { shutdown: on } });
    await log("[OWNER]", on ? "STÄNGDE sajten" : "öppnade sajten");
    return { ok: true, info: on ? "Sajten är STÄNGD." : "Sajten är öppen igen." };
  });
}

export async function changeCodes(s: S, o: string, a: string, sec: string) {
  return withAuth("OWNER", s, async () => {
    const codes = [o, a, sec].map((c) => (c || "").trim());
    if (codes.some((c) => c.length !== 8)) return { ok: false, info: "Alla koder måste vara 8 tecken." };
    const existing = await prisma.adminSettings.findFirst();
    if (!existing) return { ok: false, info: GENERIC_FAILURE };
    await prisma.adminSettings.update({
      where: { id: existing.id },
      data: { ownerCode: codes[0], adminCode: codes[1], securityCode: codes[2] },
    });
    await log("[OWNER]", "uppdaterade koder");
    return { ok: true, info: "Koderna är sparade.", newOwner: codes[0] };
  });
}

export async function approveBanRequest(s: S, id: string, minutes: number) {
  return withAuth("OWNER", s, async () => {
    const req = await prisma.banRequest.findUnique({ where: { id } });
    if (!req) return { ok: false, info: "Begäran finns inte längre." };
    const mins = whole(minutes, 0);
    const until = mins <= 0 ? new Date("2099-01-01") : new Date(Date.now() + mins * 60000);
    await prisma.profile.update({ where: { username: req.targetUsername }, data: { bannedUntil: until } });
    await prisma.banRequest.update({ where: { id }, data: { status: "APPROVED" } });
    await log("[OWNER]", `godkände ban-request för ${req.targetUsername} (${mins <= 0 ? "FÖR ALLTID" : mins + " min"})`);
    return { ok: true, info: `${req.targetUsername} bannad.` };
  });
}

export async function rejectBanRequest(s: S, id: string) {
  return withAuth("OWNER", s, async () => {
    await prisma.banRequest.update({ where: { id }, data: { status: "REJECTED" } });
    await log("[OWNER]", "avslog ban-request");
    return { ok: true, info: "Begäran avslogs." };
  });
}

export async function resetXP(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    // XP *and* level. Writing XP alone is the bug this file carried for months:
    // the row kept its old level, the list barely changed, and the button looked
    // dead. Level 1 is what zero XP means.
    await prisma.profile.update({ where: { id }, data: { xp: 0, level: 1 } });
    await log("[OWNER]", `reset XP + nivå på ${username}`);
    return { ok: true, info: `${username}: XP och nivå nollställda.` };
  });
}

export async function resetCoins(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    await prisma.profile.update({ where: { id }, data: { coins: 0 } });
    await log("[OWNER]", `reset mynt på ${username}`);
    return { ok: true, info: `${username}: mynt nollställda.` };
  });
}

export async function resetAll(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    await prisma.profile.update({
      where: { id },
      data: { xp: 0, coins: 0, warnings: 0, level: 1 },
    });
    await log("[OWNER]", `TOTAL-RESET på ${username}`);
    return { ok: true, info: `${username}: XP, mynt, varningar och nivå nollställda.` };
  });
}

export async function setLevel(s: S, id: string, username: string, lvl: number) {
  return withAuth("OWNER", s, async () => {
    const level = Math.max(1, Math.min(999, Math.floor(lvl) || 1));
    // Both columns: the XP that the level implies *and* the level itself, or the
    // next read disagrees with itself.
    await prisma.profile.update({ where: { id }, data: { xp: xpForLevel(level), level } });
    await log("[OWNER]", `satte nivå ${level} på ${username}`);
    return { ok: true, info: `${username} är nu nivå ${level}.` };
  });
}

export async function sendPersonalNote(s: S, id: string, username: string, text: string) {
  return withAuth("OWNER", s, async () => {
    const body = text.trim();
    if (!body) return { ok: false, info: "Skriv ett meddelande först." };
    await prisma.profile.update({ where: { id }, data: { passwordNote: body } });
    await log("[OWNER]", `skickade popup till ${username}`);
    return { ok: true, info: `Popup skickad till ${username}.` };
  });
}

export async function clearPersonalNote(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    await prisma.profile.update({ where: { id }, data: { passwordNote: null } });
    await log("[OWNER]", `rensade popup på ${username}`);
    return { ok: true, info: `Popup rensad för ${username}.` };
  });
}

export async function requestRename(s: S, id: string, username: string) {
  return withAuth("STAFF", s, async () => {
    await prisma.profile.update({ where: { id }, data: { renameRequested: true } });
    await log(`[${s.role}]`, `begärde namnbyte från ${username}`);
    return { ok: true, info: `${username} måste byta namn!` };
  });
}

export async function requestLive(s: S, id: string, username: string, pid: string) {
  return withAuth("STAFF", s, async () => {
    await prisma.profile.update({ where: { id }, data: { liveRequested: true, livePeerId: pid } });
    await log(`[${s.role}]`, `begärde LIVE från ${username}`);
    return { ok: true, info: `LIVE-förfrågan skickad till ${username}.` };
  });
}

export async function toggleShadow(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    const u = await prisma.profile.findUnique({ where: { id } });
    if (!u) return { ok: false, info: GENERIC_FAILURE };
    const next = !u.shadowed;
    await prisma.profile.update({ where: { id }, data: { shadowed: next } });
    await log("[OWNER]", next ? `shadow PÅ ${username}` : `shadow AV ${username}`);
    return { ok: true, info: next ? `${username}: osynlig på topplistan!` : `${username}: synlig igen!` };
  });
}

export async function toggleFreezeCoins(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    const u = await prisma.profile.findUnique({ where: { id } });
    if (!u) return { ok: false, info: GENERIC_FAILURE };
    const next = !u.coinsFrozen;
    await prisma.profile.update({ where: { id }, data: { coinsFrozen: next } });
    await log("[OWNER]", next ? `FRYSTE mynt på ${username}` : `TINADE mynt på ${username}`);
    return { ok: true, info: next ? `${username}: kan inte spendera mynt!` : `${username}: mynt upplåsta!` };
  });
}

export async function setSecretNote(s: S, id: string, username: string, text: string) {
  return withAuth("STAFF", s, async () => {
    const body = text.trim();
    await prisma.profile.update({ where: { id }, data: { secretNote: body || null } });
    await log(`[${s.role}]`, body ? `hemlig anteckning på ${username}` : `rensade hemlig anteckning på ${username}`);
    return { ok: true, info: body ? `Hemlig anteckning sparad på ${username}!` : "Hemlig anteckning rensad!" };
  });
}

export async function forceRelogin(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    await prisma.profile.update({ where: { id }, data: { forceRelogin: true } });
    await log("[OWNER]", `tvingade ${username} att logga in igen`);
    return { ok: true, info: `${username} kastas ut — måste logga in igen!` };
  });
}

export async function getTimeMachine(s: S, username: string, minutesAgo: number) {
  return withAuth("OWNER", s, async () => {
    const since = new Date(Date.now() - Math.max(1, minutesAgo) * 60000);
    const visits = await prisma.pageVisit.findMany({
      where: { username, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    if (visits.length === 0) return { ok: true, info: `${username} besökte inga sidor de senaste ${minutesAgo} min!` };
    const lines = visits.map((v) => `${new Date(v.createdAt).toLocaleTimeString("sv-SE")} → ${v.path}`).join(" · ");
    return { ok: true, info: `${username} senaste ${minutesAgo} min: ${lines}` };
  });
}

export async function peekIP(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    // Used to read `user_metadata.ip`, which nothing ever wrote, so every
    // answer was "okänd". The student app's presence ping now records the
    // address, the country and the city; this only formats them.
    const p = await prisma.profile.findUnique({
      where: { id },
      select: { lastIp: true, ipCountry: true, ipCountryCode: true, ipCity: true, ipAt: true, lastSeenAt: true },
    });
    if (!p) return { ok: false, info: "Användaren finns inte längre." };
    const where = describeLocation(p, { full: true });
    const when = p.ipAt ? ` · uppdaterad ${new Date(p.ipAt).toLocaleString("sv-SE")}` : "";
    // The whole trail matters, not just the current address: "they were on a
    // different network yesterday" is usually the useful part.
    const history = await prisma.profileIp.count({ where: { profileId: id } }).catch(() => 0);
    const trail = history > 1 ? ` · ${history} adresser genom tiderna (se Adresshistorik)` : "";
    await log("[OWNER]", `plats-peek på ${username}`);
    return { ok: true, info: `${username}: ${where}${when}${trail}` };
  });
}

/**
 * Every address this account has ever been seen from, newest use first.
 *
 * Read-only, owner-only, and capped: a person who moves between home, school
 * and a phone hotspot has a handful of rows, not thousands.
 */
export async function getIpHistory(s: S, id: string) {
  try {
    if (!(await ok(s, "OWNER"))) return null;
    const [rows, blocks] = await Promise.all([
      prisma.profileIp.findMany({ where: { profileId: id }, orderBy: { lastAt: "desc" }, take: 100 }),
      prisma.blockedIp.findMany(),
    ]);
    const now = Date.now();
    const blocked = new Map(blocks.map((b) => [b.ip, !b.until || b.until.getTime() > now]));
    return rows.map((r) => ({
      ip: r.ip,
      country: r.country,
      countryCode: r.countryCode,
      city: r.city,
      firstAt: r.firstAt.toISOString(),
      lastAt: r.lastAt.toISOString(),
      hits: r.hits,
      blocked: blocked.get(r.ip) === true,
    }));
  } catch {
    return null;
  }
}

/**
 * Refuse an address at the door — on every device behind it.
 *
 * Different from a ban, and it says so in the log. A ban names an account; this
 * names a connection, so a fresh account from the same network is refused too.
 * Refused for owner addresses by design: locking yourself out of the console's
 * own product is never the intent. Everyone currently sitting on the address
 * is signed out at once, otherwise the block would only bite on their next
 * visit.
 */
/**
 * The part every IP block shares: write the row, throw out everyone sitting on
 * that connection, and put it in the log.
 *
 * Kept apart from `blockIp` so the owner's tool and the red console's shortcut
 * cannot drift — both write the same row, which the student app's door check
 * reads. `role` is the acting code's role; it is what the log and `byName` say.
 */
async function writeIpBlock(ip: string, reason: string, minutes: number, role: string): Promise<string> {
  const mins = whole(minutes, 0);
  const until = mins > 0 ? new Date(Date.now() + Math.min(mins, 525_600) * 60_000) : null;
  const body = (reason || "").trim().slice(0, 200) || null;

  await prisma.blockedIp.upsert({
    where: { ip },
    create: { ip, reason: body, until, byName: role },
    update: { reason: body, until, byName: role, createdAt: new Date() },
  });

  // Throw out everyone on that connection right now. The student app also
  // polls the list every few seconds, so this is the fast path, not the only one.
  const kicked = await prisma.profile.updateMany({
    where: { lastIp: ip, role: { not: "OWNER" } },
    data: { forceRelogin: true, liveRequested: false, livePeerId: null },
  });

  const length = until ? `${mins >= 1440 ? `${Math.round(mins / 1440)} dygn` : `${mins} min`}` : "tills vidare";
  await log(`[${role}]`, `BLOCKERADE IP ${ip} (${length})${body ? `: ${body}` : ""} — ${kicked.count} konton utkastade`);
  return `${ip} blockerad ${length}. ${people(kicked.count)} på den uppkopplingen kastades ut.`;
}

export async function blockIp(s: S, rawIp: string, reason: string, minutes: number) {
  return withAuth("OWNER", s, async () => {
    const ip = cleanAddress(rawIp);
    if (!ip) return { ok: false, info: "Skriv en riktig IP-adress, t.ex. 83.250.14.77." };
    if (internalAddress(ip)) {
      return { ok: false, info: "Det där är en intern adress (routern eller din egen dator) — den kan inte blockeras." };
    }
    if ((await ownerAddresses()).has(ip)) {
      return { ok: false, info: "Den adressen används av ett ägarkonto. Blockera den inte — du låser ute dig själv." };
    }

    return { ok: true, info: await writeIpBlock(ip, reason, minutes, s.role) };
  });
}

/**
 * The red console's IP block: the same row as the owner's tool, made from one
 * person's current address so nobody has to copy it.
 *
 * Capped where the owner's is not — an admin blocks for at most a day and never
 * forever, matching their ban and mute ladder. A block covers the network, not
 * the account, so it names the person in the log and says so before it is sent.
 */
export async function adminBlockIp(s: S, username: string, minutes: number, reason: string) {
  return withAuth("ADMIN", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;

    const u = await prisma.profile.findUnique({ where: { username }, select: { lastIp: true } });
    const ip = cleanAddress(u?.lastIp);
    if (!ip) {
      return { ok: false, info: `${username} har ingen sparad adress än — be personen öppna QuizKeen en gång.` };
    }
    if (internalAddress(ip)) {
      return { ok: false, info: "Det där är en intern adress (routern eller personens egen dator) — den kan inte blockeras." };
    }
    if ((await ownerAddresses()).has(ip)) {
      return { ok: false, info: "Den adressen används av ett ägarkonto. Blockera den inte — ägaren blir utelåst." };
    }

    const mins = whole(minutes, 0);
    if (s.role !== "OWNER") {
      if (mins <= 0) return { ok: false, info: "Bara ägaren kan blockera för alltid." };
      if (mins > 1440) return { ok: false, info: "Max 1 dygn — be ägaren om mer!" };
    }

    return { ok: true, info: await writeIpBlock(ip, reason, mins, s.role) };
  });
}

/** Lift a block. New visitors from that address get in again at once. */
export async function unblockIp(s: S, rawIp: string) {
  return withAuth("OWNER", s, async () => {
    const ip = cleanAddress(rawIp) ?? String(rawIp ?? "").trim();
    if (!ip) return { ok: false, info: "Ingen adress angiven." };
    const res = await prisma.blockedIp.deleteMany({ where: { ip } });
    if (!res.count) return { ok: false, info: `${ip} var inte blockerad.` };
    await log("[OWNER]", `hävde IP-blocket på ${ip}`);
    return { ok: true, info: `${ip} är inte längre blockerad.` };
  });
}

/** The red console's Avblockera. Same row the owner's tool writes. */
export async function adminUnblockIp(s: S, rawIp: string) {
  return withAuth("ADMIN", s, async () => {
    const ip = cleanAddress(rawIp) ?? String(rawIp ?? "").trim();
    if (!ip) return { ok: false, info: "Ingen adress angiven." };
    const res = await prisma.blockedIp.deleteMany({ where: { ip } });
    if (!res.count) return { ok: false, info: `${ip} var inte blockerad.` };
    await log(`[${s.role}]`, `hävde IP-blocket på ${ip}`);
    return { ok: true, info: `${ip} är inte längre blockerad.` };
  });
}

export async function toggleDailyBonus(s: S, id: string, username: string) {
  return withAuth("OWNER", s, async () => {
    const u = await prisma.profile.findUnique({ where: { id } });
    if (!u) return { ok: false, info: GENERIC_FAILURE };
    const next = !u.dailyBonusDisabled;
    await prisma.profile.update({ where: { id }, data: { dailyBonusDisabled: next } });
    await log("[OWNER]", next ? `stängde daglig bonus för ${username}` : `öppnade daglig bonus för ${username}`);
    return { ok: true, info: next ? `${username}: ingen daglig belöning!` : `${username}: får bonus igen!` };
  });
}

// ─── staff powers ────────────────────────────────────────────────────────

/** The same ladder as bans: security an hour, admin a day, owner forever. */
function maxMuteMinutes(role: string): number {
  if (role === "OWNER") return 0;
  if (role === "ADMIN") return 1440;
  return 60;
}

export async function muteChat(s: S, id: string, username: string, minutes: number) {
  return withAuth("STAFF", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    let mins = whole(minutes, 0);
    const cap = maxMuteMinutes(s.role);
    // Every staff console could ask for a permanent mute here, while the
    // in-app panel refuses it for anyone but the owner. One rule now.
    if (mins <= 0 && s.role !== "OWNER") return { ok: false, info: "Bara ägaren kan tysta för alltid." };
    if (cap > 0 && mins > cap) {
      if (mins === 0) return { ok: false, info: "Bara ägaren kan tysta för alltid." };
      mins = cap;
    }
    const until = mins <= 0 ? new Date("2099-01-01") : new Date(Date.now() + mins * 60000);
    await prisma.profile.update({ where: { id }, data: { chatMutedUntil: until } });
    await log(`[${s.role}]`, `mute chat på ${username} (${mins <= 0 ? "FOREVER" : mins + " min"})`);
    return { ok: true, info: `${username}: chat tystad (${mins <= 0 ? "FÖR ALLTID" : mins + " min"})!` };
  });
}

export async function unmuteChat(s: S, id: string, username: string) {
  return withAuth("STAFF", s, async () => {
    await prisma.profile.update({ where: { id }, data: { chatMutedUntil: null } });
    await log(`[${s.role}]`, `unmute chat på ${username}`);
    return { ok: true, info: `${username}: chat öppnad igen!` };
  });
}

export async function togglePin(s: S, id: string, username: string) {
  return withAuth("STAFF", s, async () => {
    const u = await prisma.profile.findUnique({ where: { id } });
    if (!u) return { ok: false, info: GENERIC_FAILURE };
    const next = !u.pinned;
    await prisma.profile.update({ where: { id }, data: { pinned: next } });
    await log(`[${s.role}]`, next ? `pin PÅ ${username}` : `pin AV ${username}`);
    return { ok: true, info: next ? `${username}: fäst högst upp!` : `${username}: avfäst!` };
  });
}

export async function toggleGhost(s: S, id: string, username: string) {
  return withAuth("SECURITY", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    const u = await prisma.profile.findUnique({ where: { id } });
    if (!u) return { ok: false, info: GENERIC_FAILURE };
    const next = !u.ghostMode;
    await prisma.profile.update({ where: { id }, data: { ghostMode: next } });
    await log(`[${s.role}]`, next ? `ghostmode PÅ ${username}` : `ghostmode AV ${username}`);
    return {
      ok: true,
      info: next
        ? `${username}: meddelanden osynliga i gemensamma chattar (direkta samtal fungerar som vanligt)!`
        : `${username}: synlig igen!`,
    };
  });
}

// ─── admin powers ────────────────────────────────────────────────────────

export async function adminBan(s: S, username: string, minutes: number, reason: string) {
  return withAuth("ADMIN", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    const mins = whole(minutes, 10);
    if (mins <= 0) return { ok: false, info: "Bara ägaren kan banna för alltid." };
    if (mins > 1440) return { ok: false, info: "Max 1 dag — be ägaren om mer!" };
    const until = new Date(Date.now() + mins * 60000);
    await prisma.profile.update({ where: { username }, data: { bannedUntil: until, banMessage: reason || null } });
    await log("[ADMIN]", `bannade ${username} (${mins} min)`);
    return { ok: true, info: `${username} bannad ${mins} min!` };
  });
}

export async function adminUnban(s: S, username: string) {
  return withAuth("ADMIN", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    await prisma.profile.update({ where: { username }, data: { bannedUntil: null, banMessage: null } });
    await log("[ADMIN]", `unbannade ${username}`);
    return { ok: true, info: `${username} är fri!` };
  });
}

export async function adminGiveXP(s: S, id: string, username: string, amt: number) {
  return withAuth("ADMIN", s, async () => {
    const amtClean = whole(amt, 0);
    if (!amtClean) return { ok: false, info: "Skriv ett antal XP." };
    if (amtClean > 500 || amtClean < -500) return { ok: false, info: "Max ±500 XP!" };
    const u = await prisma.profile.findUnique({ where: { id } });
    if (!u) return { ok: false, info: GENERIC_FAILURE };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (u.lastGiftAt && new Date(u.lastGiftAt) > today) return { ok: false, info: "Redan belönad idag!" };
    const wallet = await moveWallet(id, amtClean);
    if (!wallet) return { ok: false, info: GENERIC_FAILURE };
    await prisma.profile.update({ where: { id }, data: { lastGiftAt: new Date() } });
    await log("[ADMIN]", `gav ${amtClean} XP till ${username} (nu ${wallet.xp} XP · nivå ${wallet.level})`);
    return {
      ok: true,
      info: `${amtClean > 0 ? "+" : ""}${amtClean} XP till ${username} — nu ${wallet.xp} XP · nivå ${wallet.level}.`,
    };
  });
}

export async function adminRequestBan(s: S, target: string, minutes: number, reason: string) {
  return withAuth("ADMIN", s, async () => {
    if (!target.trim()) return { ok: false, info: "Välj en användare först." };
    // This used to pick `findFirst({ role: "ADMIN" })` — i.e. whichever admin
    // happened to be first in the table — and attribute the request to them.
    const adminLabel = s.role === "OWNER" ? "OWNER" : "ADMIN";
    await prisma.banRequest.create({
      data: {
        targetUsername: target,
        adminUsername: adminLabel,
        minutes: Math.max(0, whole(minutes, 0)),
        reason: reason || null,
      },
    });
    await log("[ADMIN]", `begärde ban på ${target} (${minutes} min) från ägaren`);
    return { ok: true, info: "Begäran skickad till ägaren!" };
  });
}

export async function adminSetBroadcast(s: S, text: string, minutes: number | null = null) {
  return withAuth("ADMIN", s, () => applyBroadcast("[ADMIN]", text, minutes));
}

export async function adminStopBroadcast(s: S) {
  return withAuth("ADMIN", s, () => applyBroadcast("[ADMIN]", "", null));
}

// ─── security powers ─────────────────────────────────────────────────────

export async function secWarn(s: S, id: string, username: string) {
  return withAuth("SECURITY", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    const u = await prisma.profile.findUnique({ where: { id } });
    if (!u) return { ok: false, info: GENERIC_FAILURE };
    const next = (u.warnings || 0) + 1;
    if (next >= 3) {
      // Three warnings used to mean a permanent ban, handed out by the lowest
      // staff role and impossible to undo from the student app. A day is
      // enough to make the point; the owner can still ban for life.
      await prisma.profile.update({
        where: { id },
        data: { warnings: next, bannedUntil: new Date(Date.now() + 24 * 60 * 60 * 1000), banMessage: "3 varningar" },
      });
      await log("[SECURITY]", `varnade ${username} (3/3 — bannad 24 tim)`);
      return { ok: true, info: `${username} har 3 varningar — bannad i 24 timmar.` };
    }
    await prisma.profile.update({ where: { id }, data: { warnings: next } });
    await log("[SECURITY]", `varnade ${username} (nu ${next}/3)`);
    return { ok: true, info: `${username} varnad (${next}/3)!` };
  });
}

export async function secBan(s: S, username: string, minutes: number) {
  return withAuth("SECURITY", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    const mins = whole(minutes, 10);
    if (mins <= 0) return { ok: false, info: "Bara ägaren kan banna för alltid." };
    if (mins > 60) return { ok: false, info: "Max 1 timme — be ägaren!" };
    const until = new Date(Date.now() + mins * 60000);
    await prisma.profile.update({ where: { username }, data: { bannedUntil: until } });
    await log("[SECURITY]", `bannade ${username} (${mins} min)`);
    return { ok: true, info: `${username} bannad ${mins} min!` };
  });
}

/**
 * Coins from the console.
 *
 * The console cannot tell one admin from another (it only holds a shared code),
 * so every console grant shares one 1000/day budget per target. The in-app
 * panel, which knows exactly who is clicking, keeps a per-admin budget.
 */
export async function adminGiveCoins(s: S, id: string, username: string, amt: number) {
  return withAuth("ADMIN", s, async () => {
    const amount = whole(amt, 0);
    if (amount <= 0) return { ok: false, info: "Skriv ett antal mynt, minst 1." };
    if (amount > ADMIN_COIN_DAILY_CAP) return { ok: false, info: `Max ${ADMIN_COIN_DAILY_CAP} mynt per person och dag.` };

    const used = await prisma.coinGrant.aggregate({
      where: { staffId: "console:ADMIN", targetId: id, createdAt: { gte: startOfDay() } },
      _sum: { amount: true },
    });
    const given = used._sum.amount ?? 0;
    const left = ADMIN_COIN_DAILY_CAP - given;
    if (left <= 0) return { ok: false, info: `${username} har redan fått ${ADMIN_COIN_DAILY_CAP} mynt idag.` };
    if (amount > left) return { ok: false, info: `Bara ${left} mynt kvar till ${username} idag.` };

    await prisma.profile.update({ where: { id }, data: { coins: { increment: amount } } });
    await prisma.coinGrant.create({
      data: { staffId: "console:ADMIN", staffName: "ADMIN", targetId: id, targetName: username, amount },
    });
    await log("[ADMIN]", `gav ${amount} mynt till ${username}`);
    return { ok: true, info: `+${amount} mynt till ${username}. ${left - amount} kvar idag.` };
  });
}

/**
 * The admin's own gift: 100 mynt, at most once every two hours.
 *
 * The console signs in with one shared admin code, so it cannot know which
 * profile is "me" — the button therefore sits on the admin's own row in the
 * user list. What it cannot fake is the ledger: a grant to any admin account,
 * from here or from the in-app panel, starts the same two-hour cooldown, and a
 * second press inside it is refused on the server.
 */
export async function adminSelfGift(s: S, id: string) {
  return withAuth("ADMIN", s, async () => {
    const target = await prisma.profile.findUnique({
      where: { id },
      select: { id: true, username: true, role: true },
    });
    if (!target) return { ok: false, info: "Användaren finns inte längre." };
    // Players have their own gift in the app; this one exists so an admin can
    // top themselves up without needing a colleague to press anything.
    if (target.role !== "ADMIN") return { ok: false, info: "Gåvan är bara för admin-konton." };

    const last = await prisma.coinGrant.findFirst({
      where: {
        targetId: id,
        staffName: GIFT_LABEL,
        createdAt: { gte: new Date(Date.now() - GIFT_COOLDOWN_MS) },
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (last) {
      const left = last.createdAt.getTime() + GIFT_COOLDOWN_MS - Date.now();
      return { ok: false, info: `Gåvan är redan tagen — nästa om ${giftWait(left)}.` };
    }

    await prisma.$transaction([
      prisma.profile.update({
        where: { id },
        data: { coins: { increment: GIFT_COINS }, passwordNote: GIFT_POPUP },
      }),
      prisma.coinGrant.create({
        data: {
          staffId: "console:ADMIN",
          staffName: GIFT_LABEL,
          targetId: id,
          targetName: target.username,
          amount: GIFT_COINS,
        },
      }),
    ]);
    await log("[ADMIN]", `tog gåvan: ${GIFT_COINS} mynt`);
    return { ok: true, info: `+${GIFT_COINS} mynt till ${target.username}. Nästa gåva om 2 tim.` };
  });
}

/** Was returning ok:false even on success, so the UI always claimed failure. */
export async function secUnban(s: S, username: string) {
  return withAuth("SECURITY", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    const target = await prisma.profile.findUnique({
      where: { username },
      select: { bannedUntil: true },
    });
    const allowed = secCanUndo(target?.bannedUntil ?? null);
    if (!allowed.ok) return allowed;
    await prisma.profile.update({ where: { username }, data: { bannedUntil: null, banMessage: null } });
    await log("[SECURITY]", `unbannade ${username}`);
    return { ok: true, info: `${username} är fri!` };
  });
}

// ─── the Admin Keens ─────────────────────────────────────────────────────

/**
 * Give one of the Admin Keens to one person.
 *
 * ADMIN and above, like every other power in this console, and the whole thing
 * is logged with the [ADMIN] tag so the owner can see who handed one out. The
 * delivery itself lives in `lib/keen-grant.ts` — it writes the row straight
 * into the shared database, because QuizKeen Command and QuizKeen are separate
 * deployments. Clicking twice is safe: the helper reports "already owned"
 * instead of adding a second one.
 *
 * `keenId` comes from the console, so it is not trusted: the helper refuses any
 * id that is not on the `admin` shelf, which is what keeps the owner-only
 * dragons out of an admin's reach.
 */
export async function adminGiveAdminKeen(s: S, profileId: string, username: string, keenId: string = ADMIN_KEEN_ID) {
  return withAuth("ADMIN", s, async () => {
    const name = KEEN_BY_ID[keenId]?.name ?? "Admin-Keenen";
    const res = await giveAdminKeen(profileId, username, keenId);
    if (!res.ok) {
      if (res.error === "denied") return { ok: false, info: "Den Keenen delas inte ut härifrån." };
      return { ok: false, info: res.error === "missing" ? "Användaren finns inte längre." : GENERIC_FAILURE };
    }
    if (res.alreadyOwned) {
      await log("[ADMIN]", `försökte ge ${name} till ${username}, som redan hade den`);
      return { ok: true, info: `${username} har redan ${name}.` };
    }
    await log("[ADMIN]", `gav ${name} till ${username}`);
    return { ok: true, info: `${username} fick ${name}! Den ligger i samlingen nu.` };
  });
}

/** Profile ids that already own one of the Admin Keens, for the picker's badges. */
export async function adminKeenHoldersList(s: S, keenId: string = ADMIN_KEEN_ID) {
  return withAuth("ADMIN", s, async () => ({ ok: true, info: "", holders: await adminKeenHolders(keenId) }));
}

// ─── superpowers (owner) ─────────────────────────────────────────────────
//
// The tools in this block act on *many* people at once, which is why they sit
// behind the owner code and nowhere else. Two rules run through all of them:
//
//   1. the owner's own account is never in the set — a mass reset can be
//      pressed by mistake, and locking the last owner out of the console
//      would need a database edit to undo;
//   2. every action logs how many people it touched, not just that it ran.
//      "23 konton" in the log is the difference between a tool that worked
//      and a tool that quietly matched nobody.

/** Who a mass action reaches. `ALL` means everyone except the owner. */
type MassRole = "ALL" | "STUDENT" | "TEACHER" | "ADMIN" | "SECURITY";

const MASS_ROLES: MassRole[] = ["ALL", "STUDENT", "TEACHER", "ADMIN", "SECURITY"];

/** A Prisma filter for "everyone in this group", with a safe fallback. */
function massWhere(role: MassRole) {
  const clean = MASS_ROLES.includes(role) ? role : "STUDENT";
  if (clean === "ALL") return { role: { not: "OWNER" as const } };
  return { role: clean as any };
}

/** "23 konton", "1 konto" — plural matters when the number is read aloud. */
const people = (n: number) => `${n} ${n === 1 ? "konto" : "konton"}`;

/**
 * Everything the superpower tab shows, in one round trip.
 *
 * The alt detector groups the stored addresses in full: this page is reachable
 * only with the owner code, and "same connection" is only checkable against the
 * real address. It is still a hint, not proof — siblings share a home network.
 */
export async function getOwnerPowers(s: S) {
  try {
    if (!(await ok(s, "OWNER"))) return null;
    const dayStart = startOfDay();
    const now = new Date();
    const onlineSince = new Date(now.getTime() - 120_000);

    const [total, newToday, online, banned, muted, ghosted, frozen, shadowed, coinsToday, grantsToday, visitsToday] =
      await Promise.all([
        prisma.profile.count(),
        prisma.profile.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.profile.count({ where: { lastSeenAt: { gte: onlineSince } } }),
        prisma.profile.count({ where: { bannedUntil: { gt: now } } }),
        prisma.profile.count({ where: { chatMutedUntil: { gt: now } } }),
        prisma.profile.count({ where: { ghostMode: true } }),
        prisma.profile.count({ where: { coinsFrozen: true } }),
        prisma.profile.count({ where: { shadowed: true } }),
        prisma.coinGrant.aggregate({ where: { createdAt: { gte: dayStart } }, _sum: { amount: true } }),
        prisma.coinGrant.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.pageVisit.count({ where: { createdAt: { gte: dayStart } } }),
      ]);

    const [flagRows, visitRows, assigned, history] = await Promise.all([
      prisma.profile.findMany({
        where: { OR: [{ shadowed: true }, { ghostMode: true }, { coinsFrozen: true }, { pinned: true }, { chatMutedUntil: { gt: now } }] },
        select: { id: true, username: true, shadowed: true, ghostMode: true, coinsFrozen: true, pinned: true, chatMutedUntil: true },
        orderBy: { username: "asc" },
        take: 300,
      }),
      prisma.pageVisit.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      prisma.profile.findMany({
        select: {
          id: true,
          username: true,
          role: true,
          lastIp: true,
          lastSeenAt: true,
          bannedUntil: true,
          ipCountry: true,
          ipCountryCode: true,
          ipCity: true,
        },
      }),
      // The whole address trail, not just today's connection. An account that
      // switched networks to dodge a cluster still turns up in it here.
      prisma.profileIp.findMany({
        select: { profileId: true, ip: true, country: true, countryCode: true, city: true, lastAt: true },
        orderBy: { lastAt: "desc" },
        take: 5000,
      }),
    ]);

    const byId = new Map(assigned.map((p) => [p.id, p] as const));
    const addressCount = new Map<string, number>();
    const clusters = new Map<string, { ids: Set<string>; geo: { country: string | null; countryCode: string | null; city: string | null } | null }>();
    for (const r of history) {
      addressCount.set(r.profileId, (addressCount.get(r.profileId) ?? 0) + 1);
      const entry = clusters.get(r.ip) ?? { ids: new Set<string>(), geo: null };
      entry.ids.add(r.profileId);
      if (!entry.geo && (r.countryCode || r.city || r.country)) {
        entry.geo = { country: r.country, countryCode: r.countryCode, city: r.city };
      }
      clusters.set(r.ip, entry);
    }
    // Accounts that predate the history table still match on their current
    // address, so the detector does not go blind on old data.
    for (const p of assigned) {
      if (!p.lastIp) continue;
      const entry = clusters.get(p.lastIp) ?? { ids: new Set<string>(), geo: null };
      entry.ids.add(p.id);
      if (!entry.geo && (p.ipCountryCode || p.ipCity || p.ipCountry)) {
        entry.geo = { country: p.ipCountry, countryCode: p.ipCountryCode, city: p.ipCity };
      }
      clusters.set(p.lastIp, entry);
    }

    const alts = Array.from(clusters.entries())
      .map(([ip, entry]) => {
        const list = Array.from(entry.ids).flatMap((id) => {
          const person = byId.get(id);
          return person ? [person] : [];
        });
        return {
          ip,
          ids: list.map((p) => p.id),
          count: list.length,
          country: entry.geo?.country ?? null,
          countryCode: entry.geo?.countryCode ?? null,
          city: entry.geo?.city ?? null,
          online: list.filter((p) => p.lastSeenAt && now.getTime() - p.lastSeenAt.getTime() < 120_000).length,
          users: list.map((p) => ({
            id: p.id,
            username: p.username,
            role: p.role,
            banned: Boolean(p.bannedUntil && p.bannedUntil > now),
            lastSeenAt: p.lastSeenAt ? p.lastSeenAt.toISOString() : null,
            addresses: addressCount.get(p.id) ?? 0,
          })),
        };
      })
      .filter((c) => c.count > 1)
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    return {
      pulse: {
        total,
        newToday,
        online,
        banned,
        muted,
        ghosted,
        frozen,
        shadowed,
        coinsToday: coinsToday._sum.amount ?? 0,
        grantsToday,
        visitsToday,
      },
      flags: flagRows.map((p) => ({
        id: p.id,
        username: p.username,
        shadowed: p.shadowed,
        ghostMode: p.ghostMode,
        coinsFrozen: p.coinsFrozen,
        pinned: p.pinned,
        mutedUntil: p.chatMutedUntil ? p.chatMutedUntil.toISOString() : null,
      })),
      visits: visitRows.map((v) => ({ id: v.id, username: v.username, path: v.path, at: time(v.createdAt) })),
      alts,
    };
  } catch {
    return null;
  }
}

/**
 * One wave of XP and/or coins to a whole group.
 *
 * Each value is clamped per person: a mass tool is for "everyone gets a
 * reward", not for writing a million into an account by accident.
 */
export async function ownerMassGrant(s: S, role: MassRole, xp: number, coins: number) {
  return withAuth("OWNER", s, async () => {
    const x = Math.max(-10_000, Math.min(10_000, whole(xp, 0)));
    const c = Math.max(-10_000, Math.min(10_000, whole(coins, 0)));
    if (!x && !c) return { ok: false, info: "Skriv XP eller mynt först." };

    const data: any = {};
    if (x) data.xp = { increment: x };
    if (c) data.coins = { increment: c };
    const where = massWhere(role);
    // `updateMany` can increment a column but cannot derive one from it, so the
    // level is re-derived straight afterwards in one statement.
    // Who is about to receive coins, read before the update. The coin ledger is
    // what "mynt ut idag" and the admin's ledger view count, so a mass wave has
    // to leave the same trace a single gift does.
    const targets = c
      ? await prisma.profile.findMany({ where, select: { id: true, username: true }, take: 1000 })
      : [];
    const res = await prisma.profile.updateMany({ where, data });
    if (x) await repairLevels();
    if (c && targets.length) {
      await prisma.coinGrant
        .createMany({
          data: targets.map((t) => ({
            staffId: "console:OWNER",
            staffName: "OWNER",
            targetId: t.id,
            targetName: t.username,
            amount: c,
          })),
        })
        .catch(() => {});
    }

    const bits = [x ? `${x > 0 ? "+" : ""}${x} XP` : "", c ? `${c > 0 ? "+" : ""}${c} mynt` : ""]
      .filter(Boolean)
      .join(" och ");
    await log("[OWNER]", `massvåg ${role}: ${bits} till ${people(res.count)}`);
    return { ok: true, info: `${bits} till ${people(res.count)}.` };
  });
}

/**
 * Wipe a counter for a whole group.
 *
 * Three things this used to get wrong, and now does not:
 *
 *  1. it cleared `xp` and left `level` alone — the list still read "Lv 27" next
 *     to 0 XP, so the owner concluded the button was broken. XP, coins and the
 *     level move together now, and `repairLevels` sweeps up older rows;
 *  2. the owner's own account was always skipped (a mass wipe must not be able
 *     to lock the last owner out), which meant an owner testing it on their own
 *     account saw *nothing change*. `includeSelf` is how you say "me too" —
 *     and the answer always says whether the owner was left out;
 *  3. `VARNINGAR` on its own is common enough to be worth not asking twice
 *     about, but the two destructive ones change numbers people earned, so the
 *     page asks first.
 */
export async function ownerMassReset(
  s: S,
  role: MassRole,
  what: "XP" | "MYNT" | "VARNINGAR" | "ALLT",
  includeSelf = false
) {
  return withAuth("OWNER", s, async () => {
    const data: any =
      what === "XP"
        ? { xp: 0, level: 1 }
        : what === "MYNT"
          ? { coins: 0 }
          : what === "VARNINGAR"
            ? { warnings: 0 }
            : {
                xp: 0,
                coins: 0,
                warnings: 0,
                level: 1,
                chatMutedUntil: null,
                shadowed: false,
                ghostMode: false,
              };

    const where: any = massWhere(role);
    if (!includeSelf) {
      const owners = await prisma.profile.findMany({ where: { role: "OWNER" }, select: { id: true } });
      where.id = { notIn: owners.map((o) => o.id) };
    }

    const res = await prisma.profile.updateMany({ where, data });
    await repairLevels();
    await log("[OWNER]", `mass-reset ${what.toLowerCase()} för ${role} (${people(res.count)})`);
    return {
      ok: true,
      info: `${what} nollställt för ${people(res.count)}${includeSelf ? " (inkl. dig)" : " — ägarkontot undantogs"}.`,
    };
  });
}

/**
 * Fix every level its XP does not justify.
 *
 * The one-button repair for accounts that were touched by an older build (or by
 * a hand-edited row): after this, every list, badge and leaderboard agrees.
 */
export async function ownerRepairLevels(s: S) {
  return withAuth("OWNER", s, async () => {
    const fixed = await repairLevels();
    await log("[OWNER]", `reparerade ${fixed} nivåer`);
    return {
      ok: true,
      info: fixed
        ? `${fixed} ${fixed === 1 ? "nivå" : "nivåer"} rättade — alla konton stämmer nu.`
        : "Alla nivåer stämde redan. Inget att rätta.",
    };
  });
}

/**
 * The panic button.
 *
 * Stops whatever is on the banner, ends every live session and throws everyone
 * out to the login — the three things you want in one press when something is
 * spreading. It deliberately does not ban or mute anybody: that stays a
 * decision, not a reflex.
 */
export async function ownerPanic(s: S) {
  return withAuth("OWNER", s, async () => {
    const existing = await prisma.adminSettings.findFirst();
    if (existing) {
      await prisma.adminSettings.update({
        where: { id: existing.id },
        data: { broadcast: null, broadcastUntil: null },
      });
    }
    const res = await prisma.profile.updateMany({
      where: { role: { not: "OWNER" } },
      data: { forceRelogin: true, liveRequested: false, livePeerId: null, livePath: null },
    });
    await log("[OWNER]", `NÖDBROMS: kastade ut ${people(res.count)} och stoppade sändningen`);
    return { ok: true, info: `NÖDBROMS: ${people(res.count)} kastades ut, sändningen är stoppad.` };
  });
}

/** Undo the panic: let everyone back in and end the live requests. */
export async function ownerAllClear(s: S) {
  return withAuth("OWNER", s, async () => {
    const res = await prisma.profile.updateMany({
      where: {},
      data: { forceRelogin: false, liveRequested: false, livePeerId: null },
    });
    await log("[OWNER]", `släppte in alla igen (${people(res.count)})`);
    return { ok: true, info: `${people(res.count)} är insläppta igen och alla LIVE-förfrågningar är avslutade.` };
  });
}

/** End every live session without touching anyone's access. */
export async function ownerKickLive(s: S) {
  return withAuth("OWNER", s, async () => {
    const res = await prisma.profile.updateMany({
      where: {},
      data: { liveRequested: false, livePeerId: null, livePath: null },
    });
    await log("[OWNER]", `stängde alla LIVE-sessioner (${people(res.count)})`);
    return { ok: true, info: `Alla LIVE-sessioner är stängda.` };
  });
}

/**
 * Empty one chat store.
 *
 * Split into named boxes on purpose: clearing the staff channel by accident
 * while trying to empty the global one is the kind of mistake that cannot be
 * undone, so each box has to be chosen by name.
 */
export async function ownerPurgeChat(s: S, scope: "global" | "inbox" | "staff" | "all") {
  return withAuth("OWNER", s, async () => {
    const gone: string[] = [];
    let total = 0;
    if (scope === "global" || scope === "all") {
      const r = await prisma.chatMessage.deleteMany({});
      total += r.count;
      gone.push(`${r.count} globala`);
    }
    if (scope === "inbox" || scope === "all") {
      const r = await prisma.ownerMessage.deleteMany({});
      total += r.count;
      gone.push(`${r.count} inkorg`);
    }
    if (scope === "staff" || scope === "all") {
      const r = await prisma.staffChat.deleteMany({});
      total += r.count;
      gone.push(`${r.count} stabs`);
    }
    if (!gone.length) return { ok: false, info: "" };
    await log("[OWNER]", `RENSADE chatt (${gone.join(" · ")})`);
    return { ok: true, info: `${total} meddelanden borta (${gone.join(" · ")}).` };
  });
}

/** Remove one person's messages from the shared chats, keeping the rest. */
export async function ownerPurgeChatFrom(s: S, username: string) {
  return withAuth("OWNER", s, async () => {
    const r = await prisma.chatMessage.deleteMany({ where: { name: username } });
    await log("[OWNER]", `rensade ${r.count} meddelanden från ${username}`);
    return { ok: true, info: `${r.count} meddelanden från ${username} borta.` };
  });
}

/** Throw a whole group out to the login. */
export async function ownerKick(s: S, ids: string[]) {
  return withAuth("OWNER", s, async () => {
    const clean = (ids || []).filter((id) => typeof id === "string").slice(0, 200);
    if (!clean.length) return { ok: false, info: "Ingen att kasta ut." };
    const res = await prisma.profile.updateMany({
      where: { id: { in: clean }, role: { not: "OWNER" } },
      data: { forceRelogin: true, liveRequested: false, livePeerId: null },
    });
    await log("[OWNER]", `kastade ut ${people(res.count)}`);
    return { ok: true, info: `${people(res.count)} måste logga in igen.` };
  });
}

/**
 * Ban everyone who has been seen from one connection.
 *
 * The one-click answer to "five accounts, one kid": the same address turns up
 * under five names, and banning them one at a time invites four of them back.
 * Staff and the owner are never swept up — a bulk action must not become a
 * way to ban a colleague by guessing their IP — and a bad press is undoable
 * with the amnesty button.
 */
export async function ownerBanSameIp(s: S, usernames: string[], minutes: number) {
  return withAuth("OWNER", s, async () => {
    const mins = whole(minutes, 60);
    if (mins <= 0) return { ok: false, info: "Välj hur länge bannen ska gälla." };
    const clean = (usernames || [])
      .filter((n): n is string => typeof n === "string" && !!n.trim())
      .map((n) => n.trim())
      .slice(0, 100);
    if (!clean.length) return { ok: false, info: "Ingen att banna." };

    const until = new Date(Date.now() + Math.min(mins, 525_600) * 60_000);
    const res = await prisma.profile.updateMany({
      where: { username: { in: clean }, role: { in: ["STUDENT", "TEACHER"] } },
      data: { bannedUntil: until, banMessage: "Bannad med resten av sin IP" },
    });
    await log("[OWNER]", `IP-bann: ${people(res.count)} i ${mins} min`);
    return {
      ok: true,
      info: `${people(res.count)} bannade i ${mins >= 1440 ? `${Math.round(mins / 1440)} dygn` : `${mins} min`}. Ångra med Amnesti.`,
    };
  });
}

/**
 * A popup to everyone in one group, written in one go.
 *
 * Same field as the personal popup, so it lands exactly where the person
 * already looks. Sent to staff too if that is the group chosen — the owner's
 * own account is the only one left out.
 */
export async function ownerRoleNote(s: S, role: MassRole, text: string) {
  return withAuth("OWNER", s, async () => {
    const body = (text || "").trim().slice(0, 300);
    if (!body) return { ok: false, info: "Skriv ett meddelande först." };
    const res = await prisma.profile.updateMany({ where: massWhere(role), data: { passwordNote: body } });
    await log("[OWNER]", `popup till ${role} (${people(res.count)}): "${body.slice(0, 40)}"`);
    return { ok: true, info: `Popup skickad till ${people(res.count)} (${role}).` };
  });
}

/** Amnesty: every ban in the database lifted at once. */
export async function ownerUnbanAll(s: S) {
  return withAuth("OWNER", s, async () => {
    const res = await prisma.profile.updateMany({
      where: { bannedUntil: { not: null } },
      data: { bannedUntil: null, banMessage: null },
    });
    await log("[OWNER]", `AMNESTI: tog bort alla bannlysningar (${people(res.count)})`);
    return { ok: true, info: `Alla bannlysningar borta (${people(res.count)}).` };
  });
}

/** Warn amnesty: every warning counter back to zero. */
export async function ownerWarnAmnesty(s: S) {
  return withAuth("OWNER", s, async () => {
    const res = await prisma.profile.updateMany({ where: { warnings: { gt: 0 } }, data: { warnings: 0 } });
    await log("[OWNER]", `AMNESTI: nollställde varningar (${people(res.count)})`);
    return { ok: true, info: `Varningarna är nollställda (${people(res.count)}).` };
  });
}

/** Delete log rows older than N days. Keeps the console fast as the log grows. */
export async function ownerPruneLog(s: S, days: number) {
  return withAuth("OWNER", s, async () => {
    const d = Math.max(1, Math.min(365, whole(days, 30)));
    const before = new Date(Date.now() - d * 24 * 60 * 60_000);
    const res = await prisma.activity.deleteMany({ where: { createdAt: { lt: before } } });
    await log("[OWNER]", `städade loggen: ${res.count} rader äldre än ${d} dagar`);
    return { ok: true, info: `${res.count} loggrader äldre än ${d} dagar är borta.` };
  });
}

/** Delete page-visit history older than N days (the time machine's raw data). */
export async function ownerPruneVisits(s: S, days: number) {
  return withAuth("OWNER", s, async () => {
    const d = Math.max(1, Math.min(365, whole(days, 14)));
    const before = new Date(Date.now() - d * 24 * 60 * 60_000);
    const res = await prisma.pageVisit.deleteMany({ where: { createdAt: { lt: before } } });
    await log("[OWNER]", `städade besökshistoriken: ${res.count} rader äldre än ${d} dagar`);
    return { ok: true, info: `${res.count} besök äldre än ${d} dagar är borta.` };
  });
}

// ─── the Keen vault ─────────────────────────────────────────────────────
//
// The Admin-Keen cards are trophies; the vault is the whole catalogue.
// Both go through `lib/keen-grant.ts`, which writes straight into the shared
// database, so a Keen handed out here is in the collection before the person
// refreshes the page.

export async function ownerKeenVault(s: S, profileId: string) {
  return withAuth("OWNER", s, async () => ({ ok: true, info: "", owned: await ownedKeens(profileId) }));
}

/**
 * Give one Keen to one person.
 *
 * A second copy stacks (the collection counts duplicates, and a spare is what
 * the market sells), which is the difference between this and the one-per-person
 * Admin-Keen button. Only ids from the generated catalogue are accepted, so a
 * typo cannot write a row the game will never show.
 */
export async function ownerGiveKeen(s: S, profileId: string, username: string, keenId: string) {
  return withAuth("OWNER", s, async () => {
    const entry = KEEN_BY_ID[keenId];
    if (!entry) return { ok: false, info: "Den Keenen finns inte i katalogen." };
    // Both gift Keens are trophies, not stacks: one per person, exactly like the
    // Admin-Keen tab. Pack Keens stack, because a spare copy is what the
    // collection screen counts and what the market sells.
    const trophy = entry.pack === "admin" || entry.pack === "owner";
    const res = await giveKeen(profileId, username, entry.id, entry.rarity, trophy ? "once" : "stack");
    if (!res.ok) {
      return { ok: false, info: res.error === "missing" ? "Användaren finns inte längre." : GENERIC_FAILURE };
    }
    await log("[OWNER]", `gav ${entry.name} till ${username}${res.alreadyOwned ? " (hade den redan)" : ""}`);
    if (res.alreadyOwned) {
      return {
        ok: true,
        info: trophy
          ? `${username} har redan ${entry.name}.`
          : `${username} har nu ${res.count} × ${entry.name}.`,
      };
    }
    return { ok: true, info: `${username} fick ${entry.name} ${entry.emoji}!` };
  });
}

/** Take one copy back. The pull history is kept — the log should still show it. */
export async function ownerTakeKeen(s: S, profileId: string, username: string, keenId: string) {
  return withAuth("OWNER", s, async () => {
    const entry = KEEN_BY_ID[keenId];
    if (!entry) return { ok: false, info: "Den Keenen finns inte i katalogen." };
    const res = await takeKeen(profileId, username, entry.id);
    if (!res.ok) {
      if (res.error === "notowned") return { ok: false, info: `${username} har inte ${entry.name}.` };
      return { ok: false, info: res.error === "missing" ? "Användaren finns inte längre." : GENERIC_FAILURE };
    }
    await log("[OWNER]", `tog ${entry.name} från ${username}${res.removed ? " (sista kopian)" : ""}`);
    return {
      ok: true,
      info: res.removed ? `${entry.name} borta från ${username}.` : `${username} har ${res.count} × ${entry.name} kvar.`,
    };
  });
}

// ─── extra tools (admin) ─────────────────────────────────────────────────
//
// One size smaller than the owner's: a fixed, once-a-day reward wave, a popup
// to students and teachers only, and read-only sight of the coin ledger. No
// resets, no purges, no panic button — those stay upstairs.

export async function adminRewardWave(s: S) {
  return withAuth("ADMIN", s, async () => {
    // The log is the ledger: today's wave leaves a row, and the next press
    // finds it. One per day, whichever admin presses first.
    const already = await prisma.activity.findFirst({
      where: { username: "[ADMIN]", action: { startsWith: "våg:" }, createdAt: { gte: startOfDay() } },
      select: { id: true },
    });
    if (already) return { ok: false, info: "Dagens våg är redan skickad — nästa går imorgon." };

    const res = await prisma.profile.updateMany({
      where: { role: "STUDENT", bannedUntil: null },
      data: { xp: { increment: 25 } },
    });
    await log("[ADMIN]", `våg: +25 XP till alla elever (${people(res.count)})`);
    return { ok: true, info: `+25 XP till ${people(res.count)}. En våg per dag.` };
  });
}

/** Popup to students/teachers only — staff rows stay the owner's business. */
export async function adminRoleNote(s: S, role: "STUDENT" | "TEACHER", text: string) {
  return withAuth("ADMIN", s, async () => {
    const body = (text || "").trim().slice(0, 300);
    if (!body) return { ok: false, info: "Skriv ett meddelande först." };
    if (role !== "STUDENT" && role !== "TEACHER") return { ok: false, info: "Välj elever eller lärare." };
    const res = await prisma.profile.updateMany({ where: { role }, data: { passwordNote: body } });
    await log("[ADMIN]", `popup till ${role} (${people(res.count)}): "${body.slice(0, 40)}"`);
    return { ok: true, info: `Popup skickad till ${people(res.count)} (${role}).` };
  });
}

/** Today's coin grants, read-only. Lets an admin see the shared daily budget. */
export async function adminCoinLedger(s: S) {
  try {
    if (!(await ok(s, "ADMIN"))) return null;
    const rows = await prisma.coinGrant.findMany({
      where: { createdAt: { gte: startOfDay() } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const byStaff = new Map<string, number>();
    let total = 0;
    for (const r of rows) {
      total += r.amount;
      byStaff.set(r.staffName, (byStaff.get(r.staffName) ?? 0) + r.amount);
    }
    return {
      total,
      count: rows.length,
      byStaff: Array.from(byStaff.entries())
        .map(([name, sum]) => ({ name, sum }))
        .sort((a, b) => b.sum - a.sum),
      rows: rows.slice(0, 40).map((r) => ({
        id: r.id,
        staff: r.staffName,
        target: r.targetName,
        amount: r.amount,
        at: time(r.createdAt),
      })),
    };
  } catch {
    return null;
  }
}

// ─── amnesty (security) ──────────────────────────────────────────────────

/**
 * Clear one person's warnings.
 *
 * Security hands out the warnings, so security may take them back for someone
 * who behaved afterwards — one person at a time, never a whole group. Admins
 * and the owner keep their own, larger tools.
 */
export async function secClearWarnings(s: S, id: string, username: string) {
  return withAuth("SECURITY", s, async () => {
    const guard = await targetGuard(s.role, username);
    if (!guard.ok) return guard;
    await prisma.profile.update({ where: { id }, data: { warnings: 0 } });
    await log("[SECURITY]", `nollställde varningar på ${username}`);
    return { ok: true, info: `${username}: varningarna är borta (0/3).` };
  });
}
