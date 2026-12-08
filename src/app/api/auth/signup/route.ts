import { NextResponse } from "next/server";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/client";
import { supabaseAdmin, hasServiceRoleKey } from "@/lib/supabaseAdmin";
import { authErrorSv } from "@/lib/auth-messages";
import { prisma } from "@/lib/prisma";
import { checkEmail, emailProblemText, normalizeEmail } from "@/lib/email-check";
import { normalizeUsername, passwordProblem, usernameProblem } from "@/lib/account-rules";
import { createProfileRow } from "@/lib/create-profile";
import { usernameTaken } from "@/lib/username-lookup";
import { blockedVisitor } from "@/lib/ip-block";

export const dynamic = "force-dynamic";
/**
 * The worst case is a slow MX lookup (4 s) plus the account, profile and token
 * grant (3 s), which does not fit 10 s. A kill in between would leave the auth
 * user without a profile, so the route gets room to finish; Vercel allows this
 * on the plan the app is on.
 */
export const maxDuration = 30;

/**
 * Create the auth account and its profile from QuizKeen's own origin.
 *
 * The browser used to call Supabase directly, and later the browser created the
 * profile with a userId it supplied. Both were fragile:
 *
 * 1. A school proxy (or a Supabase hiccup) answered the signup call with 504,
 *    which auth-js reports as the literal string "HTTP 504".
 * 2. Supabase's signup endpoint hangs when its confirmation mail cannot be
 *    sent. Its built-in mailer is also rate-limited, so most confirmations
 *    never arrived — and an account that is never confirmed cannot sign in.
 *    That is the "my password does not work" report: the password was right,
 *    the account was unconfirmed.
 * 3. Creating the profile afterwards, from the browser, left a confirmed-but-
 *    profileless auth user whenever the tab closed in between: the address was
 *    then locked, because signup said "already registered" while every page
 *    redirected back to /register.
 *
 * So both steps happen here, in one request. With the service key the account
 * is created already confirmed and the profile row is written before we answer;
 * if the profile cannot be written, the auth user is deleted again so the
 * address stays free. Without the service key there is no way to confirm the
 * account or clean up, so the old confirmation-mail path is kept.
 */
const SIGNUP_TIMEOUT_MS = 2_500;
const GRANT_TIMEOUT_MS = 3_000;

type GoTrueUser = {
  id?: string;
  email?: string;
  identities?: unknown[];
};

type GoTrueBody = {
  user?: GoTrueUser | null;
  access_token?: string;
  refresh_token?: string;
  msg?: string;
  message?: string;
  error_description?: string;
  error?: string;
};

type Attempt = { status: number; json: GoTrueBody | null } | { status: 0; json: null };

async function askGoTrue(email: string, password: string, redirectTo: string): Promise<Attempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SIGNUP_TIMEOUT_MS);
  try {
    const url = `${SUPABASE_URL}/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json: GoTrueBody | null = null;
    try {
      json = JSON.parse(text) as GoTrueBody;
    } catch {
      json = null;
    }
    return { status: res.status, json };
  } catch {
    // Timeout or connection failure: the gateway never answered.
    return { status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
}

/** The same tokens a successful signup would have returned. */
async function passwordGrant(email: string, password: string) {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(GRANT_TIMEOUT_MS),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as GoTrueBody | null;
    if (!res.ok || !body?.access_token || !body.refresh_token) return null;
    return { access_token: body.access_token, refresh_token: body.refresh_token };
  } catch {
    return null;
  }
}

/**
 * A confirmed account, made with the service key.
 *
 * `email_confirm: true` is deliberate: this deploy's confirmation mail is
 * unreliable, and its absence must not leave people with an account they cannot
 * sign in to. The address still has to pass the same syntax, provider and DNS
 * checks as before, so a made-up domain is still refused.
 */
async function createConfirmed(email: string, password: string) {
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error) {
    const message = String(error.message || "");
    if (/already (been )?registered|already exists|email address .* already|user already/i.test(message)) {
      return { ok: true as const, existing: true as const };
    }
    return { ok: false as const, error: authErrorSv(message) };
  }

  const userId = data?.user?.id;
  if (!userId) return { ok: false as const, error: "Kontot kunde inte skapas — försök igen." };
  return { ok: true as const, existing: false as const, userId };
}

function json(body: Record<string, unknown>) {
  return NextResponse.json(body, { status: 200 });
}

export async function POST(req: Request) {
  let body:
    | { email?: string; password?: string; username?: string; role?: string }
    | null = null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Ogiltig begäran." }, { status: 400 });
  }

  const email = normalizeEmail(String(body?.email ?? ""));
  const password = String(body?.password ?? "");
  const name = normalizeUsername(String(body?.username ?? ""));
  const role = String(body?.role ?? "STUDENT").toUpperCase() === "TEACHER" ? "TEACHER" : "STUDENT";

  if (!email || !password) {
    return NextResponse.json({ ok: false, error: "E-post och lösenord krävs." }, { status: 400 });
  }

  const nameProblem = usernameProblem(name);
  if (nameProblem) return json({ ok: false, error: nameProblem });

  const passwordIssue = passwordProblem(password);
  if (passwordIssue) return json({ ok: false, error: passwordIssue });

  // The route is public even though the form checks first, so every rule is
  // repeated here (and a blocked connection gets no account either).
  const block = await blockedVisitor();
  if (block) return json({ ok: false, error: "Den här uppkopplingen är blockerad från QuizKeen." });

  // The same lookup signup, the settings rename and the login form use, with
  // LIKE's wildcards escaped (a literal `_` is a legal name character). Run it
  // before the DNS check: a taken name answers instantly and a DNS lookup can
  // take seconds.
  try {
    if (await usernameTaken(name)) {
      return json({ ok: false, error: "Användarnamnet är upptaget — välj ett annat." });
    }
  } catch {
    return json({ ok: false, error: "Kunde inte kontrollera användarnamnet — försök igen." });
  }

  const verdict = await checkEmail(email);
  if (!verdict.ok) return json({ ok: false, error: emailProblemText(email, verdict) });

  // Without a service key the account cannot be confirmed or cleaned up, so
  // fall back to Supabase's own signup and its confirmation mail.
  if (!hasServiceRoleKey) {
    const answer = await askGoTrue(email, password, new URL(req.url).origin + "/login");
    const result = answer.json;

    if (answer.status >= 200 && answer.status < 500 && result) {
      if (answer.status >= 400) {
        const raw = result.msg || result.message || result.error_description || result.error || "";
        return json({ ok: false, error: authErrorSv(raw) });
      }

      const user = result.user ?? null;
      const hasSession = Boolean(result.access_token && result.refresh_token);

      if (!user || (Array.isArray(user.identities) && user.identities.length === 0)) {
        return json({ ok: true, existing: true });
      }

      const made = await createProfileRow(user.id ?? "", name, role, email, {
        deleteAuthUserOnFailure: false,
      });
      if (!made.ok) return json({ ok: false, error: made.error });

      return json({
        ok: true,
        existing: false,
        noMail: false,
        session: hasSession
          ? { access_token: result.access_token, refresh_token: result.refresh_token }
          : null,
      });
    }

    // The confirmation endpoint never answered. Without a service key there is
    // nothing to fall back on; say so instead of returning an HTML 500.
    return json({
      ok: false,
      error: "Kontot kunde inte skapas just nu — försök igen om en stund.",
    });
  }

  const created = await createConfirmed(email, password);

  if (!created.ok) return json({ ok: false, error: created.error });

  if (created.existing) {
    // A half-finished signup leaves an auth user with no profile. Whoever knows
    // the password may finish it: signing in proves the account is theirs, and
    // this is the only way out of "address already registered" + "go to
    // /register" looping forever. A real account (one with a profile) is never
    // touched.
    const session = await passwordGrant(email, password);
    if (session) {
      const { data } = await supabaseAdmin.auth.getUser(session.access_token);
      const userId = data?.user?.id;
      if (userId) {
        const existing = await prisma.profile
          .findUnique({ where: { id: userId }, select: { id: true } })
          .catch(() => null);
        if (!existing) {
          const made = await createProfileRow(userId, name, role, email, {
            deleteAuthUserOnFailure: false,
            emailChecked: true,
          });
          if (!made.ok) return json({ ok: false, error: made.error });
          return json({ ok: true, existing: false, noMail: true, session });
        }
      }
    }
    return json({ ok: true, existing: true });
  }

  const made = await createProfileRow(created.userId, name, role, email, { emailChecked: true });
  if (!made.ok) return json({ ok: false, error: made.error });

  // The browser adopts this session, so the student lands signed in rather than
  // being asked for the password they just typed. If the grant is slow, the
  // client falls back to the server-side login action.
  const session = await passwordGrant(email, password);

  return json({ ok: true, existing: false, noMail: true, session });
}
