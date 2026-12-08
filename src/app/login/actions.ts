"use server";
import { hasServiceRoleKey, supabaseAdmin } from "@/lib/supabaseAdmin";
import { SUPABASE_URL } from "@/lib/supabase/client";
import { createClient } from "@/lib/supabase/server";
import { authErrorSv } from "@/lib/auth-messages";
import { normalizeUsername } from "@/lib/account-rules";
import { normalizeEmail } from "@/lib/email-check";
import { findProfilesByName, findProfilesByRawName, findProfilesLoosely } from "@/lib/username-lookup";

export type LoginResult =
  | { ok: true; session: { access_token: string; refresh_token: string } }
  | { ok: false; message: string };

/** One line for every failure, so the form never says which half was wrong. */
const WRONG = "Fel namn eller lösenord. Kontrollera stavningen och försök igen.";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Attempt =
  | { ok: true; session: { access_token: string; refresh_token: string } }
  | { ok: false; message: string }
  /** This address/user did not match; another profile with the same name may. */
  | { retry: true };

async function confirmUser(userId: string): Promise<boolean> {
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { email_confirm: true });
  return !error;
}

/**
 * The account behind an email address, for a login that failed only because it
 * was never confirmed.
 *
 * The admin API looks users up by id, not by address. The users endpoint's
 * undocumented `filter` (a case-sensitive substring match) answers in one small
 * page; if this auth version ignores it, the first page of users is scanned as
 * a fallback. Only the rare "Email not confirmed" login pays this cost.
 */
async function confirmByEmail(email: string): Promise<boolean> {
  if (!hasServiceRoleKey) return false;

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (key) {
    try {
      const res = await fetch(
        `${SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(email)}`,
        {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
          cache: "no-store",
          signal: AbortSignal.timeout(4_000),
        }
      );
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as {
          users?: { id?: string; email?: string }[];
        } | null;
        const match = body?.users?.find(
          (user) => user.email?.toLowerCase() === email.toLowerCase()
        );
        if (match?.id) return confirmUser(match.id);
      }
    } catch {
      // Fall through to the listing below.
    }
  }

  try {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) return false;
    const match = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    return match ? confirmUser(match.id) : false;
  } catch {
    return false;
  }
}

/**
 * One password attempt.
 *
 * "Email not confirmed" is not a wrong password: it is the state every signup
 * ended in when Supabase's built-in mailer was rate-limited, and it left the
 * account permanently unable to sign in. Someone who knows the password has
 * proved the account is theirs, so confirm the address here and try once more.
 */
async function attemptPassword(
  supabase: Supabase,
  email: string,
  password: string,
  userId: string | null
): Promise<Attempt> {
  let { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error && /email not confirmed/i.test(error.message) && hasServiceRoleKey) {
    const confirmed = userId
      ? !(
          await supabaseAdmin.auth.admin.updateUserById(userId, {
            email_confirm: true,
          })
        ).error
      : await confirmByEmail(email);
    if (confirmed) {
      ({ data, error } = await supabase.auth.signInWithPassword({ email, password }));
    }
  }

  if (!error && data.session) {
    return {
      ok: true,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    };
  }

  // The one failure worth trying another same-named profile for. Anything else
  // (rate limit, network, confirmation) is the real answer.
  if (!error || /invalid login credentials|invalid grant/i.test(error.message)) {
    return { retry: true };
  }
  return { ok: false, message: authErrorSv(error.message) };
}

/**
 * Signing in, by username or by email.
 *
 * Supabase only signs in with an email, so a username has to be resolved on the
 * server: the Profile row gives the account id and the admin API gives the
 * address behind it. That lookup never leaves this function — the browser sees
 * "wrong name or password" and nothing else.
 *
 * Names are matched case-insensitively, and every profile that matches is
 * tried. The database's unique index is case-sensitive, so older data can hold
 * "Ali" and "ali"; a single `findFirst` used to pick one of them at random,
 * which is why the right password worked only sometimes.
 */
export async function signInWithName(identifier: string, password: string): Promise<LoginResult> {
  const typed = identifier.trim();
  if (!typed || !password) return { ok: false, message: "Fyll i namn och lösenord." };

  const supabase = await createClient();
  const name = normalizeUsername(typed);
  const looksLikeEmail = typed.includes("@");

  // A matching profile is tried first, even for something that looks like an
  // email: the old rename form accepted any trimmed string, so "Ali@home" can
  // be a real username that would otherwise be sent to Supabase as an address.
  if (name && hasServiceRoleKey) {
    let profiles = await findProfilesByName(name).catch(() => []);
    if (profiles.length === 0) {
      profiles = await findProfilesByRawName(typed).catch(() => []);
    }
    if (profiles.length === 0) {
      // Legacy names the old rename form saved with doubled spaces.
      profiles = await findProfilesLoosely(typed).catch(() => []);
    }

    // An exact-case match wins; the rest are old duplicates, tried in order.
    const ordered = [...profiles].sort(
      (a, b) => Number(b.username === name) - Number(a.username === name)
    );

    for (const profile of ordered) {
      const { data, error } = await supabaseAdmin.auth.admin.getUserById(profile.id);
      const email = data?.user?.email;
      if (error || !email) continue;

      const result = await attemptPassword(supabase, email, password, profile.id);
      if ("retry" in result) continue;
      return result;
    }
  }

  // The ordinary email path (and the fallback when no profile owns the name).
  if (looksLikeEmail) {
    const result = await attemptPassword(supabase, normalizeEmail(typed), password, null);
    return "retry" in result ? { ok: false, message: WRONG } : result;
  }

  return { ok: false, message: WRONG };
}
