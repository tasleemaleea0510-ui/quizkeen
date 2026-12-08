import { prisma } from "@/lib/prisma";
import { normalizeUsername, usernamePattern } from "@/lib/account-rules";

/**
 * One place that answers "who has this name?".
 *
 * Signup, profile creation, the settings rename, the staff rename and the login
 * form all need the same answer, and all of them compare case-insensitively
 * through Prisma's ILIKE. Doing that four different ways is how a name could be
 * free at signup, taken at creation, or unfindable at login. `usernamePattern`
 * escapes the wildcards; these two helpers are the only callers.
 *
 * Server-only: these import Prisma. Errors are left to the caller, which knows
 * whether a database hiccup should read as "taken" or as "try again".
 */

export async function findProfilesByName(rawName: string, take = 5) {
  const name = normalizeUsername(rawName);
  if (!name) return [];
  return prisma.profile.findMany({
    where: { username: { equals: usernamePattern(name), mode: "insensitive" } },
    select: { id: true, username: true },
    orderBy: { createdAt: "asc" },
    take,
  });
}

/**
 * The lookup of last resort for names stored before the rules were shared.
 *
 * The old rename form only trimmed, so `"Ali  Khan"` could be saved while the
 * login form now collapses spaces. Searching the typed value unchanged finds
 * those rows; new names are always stored normalised, so this only ever runs
 * when the normal lookup came back empty.
 */
export async function findProfilesByRawName(rawName: string, take = 5) {
  const name = (rawName || "").trim();
  if (!name) return [];
  return prisma.profile.findMany({
    where: { username: { equals: usernamePattern(name, { normalize: false }), mode: "insensitive" } },
    select: { id: true, username: true },
    orderBy: { createdAt: "asc" },
    take,
  });
}

/**
 * The loosest lookup: candidates sharing the typed first word, compared after
 * normalisation. A legacy `"Ali  Khan"` row is then found even when the person
 * types the natural `"Ali Khan"`. Bounded to one page; used only after the two
 * exact lookups missed.
 */
export async function findProfilesLoosely(rawName: string, take = 5) {
  const wanted = normalizeUsername(rawName).toLowerCase();
  if (!wanted) return [];
  const firstWord = wanted.split(" ")[0];
  if (!firstWord) return [];

  const rows = await prisma.profile.findMany({
    where: { username: { startsWith: usernamePattern(firstWord), mode: "insensitive" } },
    select: { id: true, username: true },
    orderBy: { createdAt: "asc" },
    take: 100,
  });

  return rows
    .filter((row) => normalizeUsername(row.username).toLowerCase() === wanted)
    .slice(0, take);
}

/** Is this name used by anybody other than `excludeId` (usually yourself)? */
export async function usernameTaken(rawName: string, excludeId?: string): Promise<boolean> {
  const name = normalizeUsername(rawName);
  if (!name) return false;
  const hit = await prisma.profile.findFirst({
    where: {
      username: { equals: usernamePattern(name), mode: "insensitive" },
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
    select: { id: true },
  });
  return Boolean(hit);
}
