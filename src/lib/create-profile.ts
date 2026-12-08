import { prisma } from "@/lib/prisma";
import { supabaseAdmin, hasServiceRoleKey } from "@/lib/supabaseAdmin";
import { checkEmail, normalizeEmail } from "@/lib/email-check";
import { normalizeUsername, usernameProblem } from "@/lib/account-rules";
import { usernameTaken } from "@/lib/username-lookup";

export type ProfileResult = { ok: true } | { ok: false; error: string };

/**
 * The address Supabase itself holds for this account — the only source we
 * can't be lied to about. "" means "couldn't ask", never "no email": either no
 * service-role key is configured or the lookup failed.
 */
async function authoritativeEmail(userId: string): Promise<string> {
  if (!hasServiceRoleKey) return "";
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    return normalizeEmail(data?.user?.email ?? "");
  } catch {
    return "";
  }
}

/**
 * Create the profile row every page needs.
 *
 * Server-only, and the `userId` must come from Supabase's own signup answer —
 * never from the browser. This used to be a server action that accepted a
 * userId from the client; anyone could pass somebody else's id and either take
 * over an unprofiled account or have it deleted. The signup route is now the
 * only caller.
 *
 * `deleteAuthUserOnFailure` is true for a brand-new account (a half-made user
 * must not hold the address) and false when finishing a pre-existing signup,
 * where deleting the account would destroy someone's data.
 *
 * `emailChecked` skips the DNS check when the caller verified this exact
 * address a moment ago; otherwise a slow resolver is paid for twice.
 */
export async function createProfileRow(
  userId: string,
  username: string,
  role: "STUDENT" | "TEACHER",
  emailHint = "",
  {
    deleteAuthUserOnFailure = true,
    emailChecked = false,
  }: { deleteAuthUserOnFailure?: boolean; emailChecked?: boolean } = {}
): Promise<ProfileResult> {
  const name = normalizeUsername(username);
  const problem = usernameProblem(name);
  if (problem) return { ok: false, error: problem };

  // Ask the auth service what address this account actually has, rather than
  // trusting anything the browser sent us. Only when that is impossible — no
  // service-role key on this deploy (see supabaseAdmin.ts) or a failing lookup
  // — fall back to the address from the form, which faces the same DNS check.
  const email = (await authoritativeEmail(userId)) || normalizeEmail(emailHint);

  const verdict = email
    ? emailChecked
      ? ({ ok: true as const, email } as const)
      : await checkEmail(email)
    : ({ ok: false as const } as const);
  if (!verdict.ok) {
    if (deleteAuthUserOnFailure) await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    return {
      ok: false,
      error: "E-postadressen kunde inte verifieras, så kontot skapades inte. Använd en riktig adress.",
    };
  }

  // The database's unique index is case-sensitive, so "Ali" and "ali" could
  // both exist. Signup is where that has to stop: the login form treats them
  // as the same name (see username-lookup.ts, which also escapes wildcards).
  let taken = false;
  try {
    taken = await usernameTaken(name, userId);
  } catch {
    if (deleteAuthUserOnFailure) await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    return { ok: false, error: "Kunde inte skapa profilen — försök igen." };
  }
  if (taken) {
    if (deleteAuthUserOnFailure) await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    return { ok: false, error: "Användarnamnet är upptaget — välj ett annat." };
  }

  try {
    await prisma.profile.upsert({
      where: { id: userId },
      update: {},
      create: { id: userId, username: name, role },
    });
  } catch (error: unknown) {
    if (deleteAuthUserOnFailure) await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    const code = (error as { code?: string } | null)?.code;
    return {
      ok: false,
      error:
        code === "P2002"
          ? "Användarnamnet är upptaget — välj ett annat."
          : "Kunde inte skapa profilen — försök igen.",
    };
  }

  return { ok: true };
}
