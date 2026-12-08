"use server";

/**
 * The three 8-digit codes QuizKeen Command signs in with.
 *
 * They live in one AdminSettings row and are normally changed from Command →
 * Koder. That console is itself behind the owner code, so an owner who changes
 * (or forgets) it has no way back in except a database console — this module is
 * the way back in: the player app knows who the owner is from their signed-in
 * Profile, so the moderation panel can rotate all three codes without needing
 * any of them.
 *
 * Only an OWNER may call either action, and only an OWNER is ever handed the
 * current values. Admins and security get `not-owner`, even if they call the
 * action directly: the role is read from the database, never from the browser.
 */

import { prisma } from "@/lib/prisma";
import { ownerLookup } from "@/lib/staff-session";
import { codeProblem, type CommandCodes } from "@/lib/command-codes";

const GENERIC = "Något gick fel. Försök igen.";

type Result = { ok: boolean; info: string };

/**
 * `error` is deliberately separate from `not-owner`: the editor shows a retry
 * button for one and "only the owner" for the other, and confusing the two
 * would lie to the owner exactly when the database is having a bad minute.
 */
export type AdminCodesResult =
  | { state: "ok"; codes: CommandCodes }
  | { state: "not-owner" }
  | { state: "error" };

/**
 * The live codes, for the owner's editor.
 *
 * Empty strings mean the row has never been created; the panel treats that as
 * "set them now" rather than an error. This is deliberately a separate action
 * from getModerationData: these codes are the keys to the other console, so an
 * admin's browser must never receive them even though the same panel is open.
 */
export async function getAdminCodes(): Promise<AdminCodesResult> {
  const me = await ownerLookup();
  if (me.state !== "ok") return me;
  try {
    // findFirst, not findUnique(id: 1): Command reads the codes the same way,
    // and the two consoles must agree even on a database whose row got another
    // id.
    const row = await prisma.adminSettings.findFirst({
      select: { ownerCode: true, adminCode: true, securityCode: true },
    });
    return {
      state: "ok",
      codes: {
        ownerCode: row?.ownerCode ?? "",
        adminCode: row?.adminCode ?? "",
        securityCode: row?.securityCode ?? "",
      },
    };
  } catch {
    return { state: "error" };
  }
}

/**
 * Save all three codes at once.
 *
 * 8 digits each, all three different — see `codeProblem`, which the editor also
 * uses, so the message the owner reads is the one the server would give.
 *
 * The row is created on demand because a database that has never run Command has
 * none yet; the owner should not have to know that.
 */
export async function modSetCodes(ownerCode: string, adminCode: string, securityCode: string): Promise<Result> {
  const me = await ownerLookup();
  if (me.state === "error") return { ok: false, info: GENERIC };
  if (me.state !== "ok") return { ok: false, info: "Bara ägaren kan byta koderna." };

  const problem = codeProblem(ownerCode, adminCode, securityCode);
  if (problem) return { ok: false, info: problem };

  try {
    const data = {
      ownerCode: ownerCode.trim(),
      adminCode: adminCode.trim(),
      securityCode: securityCode.trim(),
    };
    const existing = await prisma.adminSettings.findFirst({ select: { id: true } });
    if (existing) {
      await prisma.adminSettings.update({ where: { id: existing.id }, data });
    } else {
      await prisma.adminSettings.create({ data: { id: 1, ...data } });
    }
    // The values themselves are never written to the log: every staff role can
    // read Activity, and the codes are exactly what must not leak there.
    await prisma.activity
      .create({ data: { username: "[OWNER]", action: "bytte Command-koderna (ägare, admin, säkerhet)" } })
      .catch(() => {});
    return { ok: true, info: "Koderna är sparade. Den gamla koden slutar fungera direkt." };
  } catch {
    return { ok: false, info: GENERIC };
  }
}
