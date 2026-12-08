import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { isStaffRole, type Actor, type StaffRole } from "@/lib/moderation";

/** What a session lookup can conclude. `error` is not the same as `anonymous`. */
type StaffLookup = { state: "ok"; actor: Actor } | { state: "anonymous" } | { state: "error" };

/**
 * Who is signed in, if they are staff.
 *
 * The moderation panel, the codes editor and every server action behind them
 * must answer the same question, and the answer must come from the session plus
 * `Profile.role` — never from the browser. One implementation keeps those
 * answers from drifting apart. Server-only: it reads cookies and Prisma.
 *
 * A failed auth round trip or profile read is reported as `error`, not as
 * `anonymous`: a caller that prints "you are not staff" during an outage is
 * telling the one person who is allowed to act that they are locked out.
 */
async function lookupStaff(): Promise<StaffLookup> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error) return { state: "error" };
    if (!user) return { state: "anonymous" };
    const p = await prisma.profile.findUnique({
      where: { id: user.id },
      select: { id: true, username: true, role: true },
    });
    if (!p || !isStaffRole(p.role)) return { state: "anonymous" };
    return { state: "ok", actor: { id: p.id, username: p.username, role: p.role as StaffRole } };
  } catch {
    return { state: "error" };
  }
}

/** The signed-in staff member, or null. For callers whose message is generic. */
export async function staffSession(): Promise<Actor | null> {
  const r = await lookupStaff();
  return r.state === "ok" ? r.actor : null;
}

export type OwnerLookup =
  | { state: "ok"; username: string }
  | { state: "not-owner" }
  | { state: "error" };

/**
 * The same answer, but only for the owner, with the failure mode kept apart:
 * the codes editor must be able to say "try again" on an outage instead of
 * "only the owner may see these" to the owner.
 */
export async function ownerLookup(): Promise<OwnerLookup> {
  const r = await lookupStaff();
  if (r.state === "error") return { state: "error" };
  if (r.state !== "ok" || r.actor.role !== "OWNER") return { state: "not-owner" };
  return { state: "ok", username: r.actor.username };
}
