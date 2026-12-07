/**
 * Shared helpers for the Supabase realtime lobby channels.
 *
 * A bare `channel.track()` gets a random UUID presence key, which made the
 * host show up in the player list as a phantom player. Hosts now join under a
 * sentinel key and are filtered out of every player list, while still counting
 * as "lobby exists" when a player validates a game PIN.
 */
export const HOST_PRESENCE_KEY = "__host__";

export const HOST_PRESENCE_CONFIG = { presence: { key: HOST_PRESENCE_KEY } };

/**
 * The PIN handshake lives on the host-only `in-${pin}` inbox now.
 *
 * `/play` sends a `hello` over REST with a per-tab nonce; the host answers
 * with a `pong` on that tab's private `check-${pin}-${nonce}` topic. There is
 * deliberately no lobby-wide ping/pong: one pong used to wake every waiting
 * phone at once, and fifty pings were fifty events for every phone.
 */

type PresenceEntry = { role?: string; name?: string; keen?: string };

export function isHostKey(key: string): boolean {
  return key === HOST_PRESENCE_KEY;
}

function isHostEntry(key: string, entries: PresenceEntry[]): boolean {
  return isHostKey(key) || entries.some((entry) => entry?.role === "host");
}

/** Unique player names currently in a lobby, with front-of-house clients removed. */
export function onlinePlayers(
  state: Record<string, PresenceEntry[] | undefined> | undefined
): string[] {
  const names = new Set<string>();
  for (const [key, entries] of Object.entries(state ?? {})) {
    const list = entries ?? [];
    if (isHostEntry(key, list)) continue;
    if (list.length === 0) {
      names.add(key);
      continue;
    }
    for (const entry of list) {
      const name = typeof entry?.name === "string" ? entry.name.trim() : "";
      names.add(name || key);
    }
  }
  return Array.from(names);
}

/**
 * The same list, with the Keen each player is wearing.
 *
 * Presence carries the worn Keen alongside the name, so a lobby can draw every
 * player as their own character without asking the database anything — the Keen
 * is a display choice that lives in a cookie, and the cookie travels with the
 * client that tracks presence.
 */
export function onlinePlayerEntries(
  state: Record<string, PresenceEntry[] | undefined> | undefined
): { name: string; keen: string | null }[] {
  const byName = new Map<string, string | null>();
  for (const [key, entries] of Object.entries(state ?? {})) {
    const list = entries ?? [];
    if (isHostEntry(key, list)) continue;
    if (list.length === 0) {
      if (!byName.has(key)) byName.set(key, null);
      continue;
    }
    for (const entry of list) {
      const name = typeof entry?.name === "string" ? entry.name.trim() : "";
      const keen = typeof entry?.keen === "string" && entry.keen ? entry.keen : null;
      const key2 = name || key;
      // The newest entry for a name wins, so re-tracking with a new Keen updates
      // the lobby instead of leaving the first answer stuck on screen.
      byName.set(key2, keen);
    }
  }
  return Array.from(byName.entries()).map(([name, keen]) => ({ name, keen }));
}
