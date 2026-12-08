/**
 * Who may register, and with what name and password.
 *
 * Shared by the browser form and the server so the two cannot disagree; the
 * server is the side that actually enforces it (`/api/auth/signup`).
 *
 * Usernames used to be ASCII + ÅÄÖ only. That silently refused perfectly
 * ordinary names: Arabic, Somali, names with a space or a hyphen, and anything
 * over 20 characters. The rule below keeps names readable and searchable while
 * letting people write their own name.
 */

// Two characters is a real name (李明, 김유); three refused them for no reason.
export const USERNAME_MIN = 2;
export const USERNAME_MAX = 24;

/**
 * The form the name is stored and looked up in: Unicode-normalised, no
 * zero-width characters, single spaces, no leading/trailing whitespace.
 */
export function normalizeUsername(raw: string): string {
  return (raw || "")
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The name as a case-insensitive SQL comparison value.
 *
 * Prisma renders `equals` + `mode: "insensitive"` as ILIKE, where `_` and `%`
 * are wildcards — so a literal underscore in "Ali_Khan" would match any
 * character and report a free name as taken. Escaping the three special
 * characters keeps a name a name.
 */
export function usernamePattern(raw: string, { normalize = true }: { normalize?: boolean } = {}): string {
  const value = normalize ? normalizeUsername(raw) : (raw || "").trim();
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** A Swedish sentence for the first thing wrong with the name, or null. */
export function usernameProblem(raw: string): string | null {
  const name = normalizeUsername(raw);
  const length = Array.from(name).length;

  if (length < USERNAME_MIN) return `Användarnamnet måste vara minst ${USERNAME_MIN} tecken.`;
  if (length > USERNAME_MAX) return `Användarnamnet får vara högst ${USERNAME_MAX} tecken.`;

  // \p{L} is a letter in any alphabet (Arabic, Somali, …), \p{M} a mark that
  // belongs to one, \p{N} a digit. The separators are the ones people actually
  // put in names: space, _ - . and '.
  if (!/^[\p{L}\p{M}\p{N} _.'-]+$/u.test(name)) {
    return "Användarnamnet får bara innehålla bokstäver, siffror, mellanslag, _ - . och '.";
  }
  if (!/^[\p{L}\p{N}]/u.test(name)) return "Användarnamnet måste börja med en bokstav eller siffra.";
  if (!/[\p{L}\p{N}\p{M}]$/u.test(name)) return "Användarnamnet måste sluta med en bokstav eller siffra.";

  return null;
}

/** A Swedish sentence for the first thing wrong with the password, or null. */
export function passwordProblem(password: string): string | null {
  if (!password) return "Välj ett lösenord.";
  // Supabase's own minimum, so the form never sends something it will refuse.
  if (password.length < 6) return "Lösenordet måste vara minst 6 tecken.";
  // bcrypt hashes 72 bytes and silently ignores the rest, so a longer password
  // would not be the password the person thinks they chose.
  if (new TextEncoder().encode(password).length > 72) return "Lösenordet får vara högst 72 tecken.";
  return null;
}
