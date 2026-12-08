/**
 * The rules for QuizKeen Command's three 8-digit codes.
 *
 * Deliberately a plain module: the editor and the server action that saves the
 * codes both call these functions, so the rule the owner sees is the rule the
 * server enforces. No React, no Prisma, no "use server" — this file can be read
 * (and tested) on its own.
 */

export type CommandCodes = {
  ownerCode: string;
  adminCode: string;
  securityCode: string;
};

/** The line to show, or null when the three codes are usable. */
export function codeProblem(ownerCode: string, adminCode: string, securityCode: string): string | null {
  const codes = [ownerCode, adminCode, securityCode].map((c) => (c || "").trim());
  if (codes.some((c) => !/^\d{8}$/.test(c))) return "Alla tre koderna måste vara exakt 8 siffror.";
  if (new Set(codes).size !== 3) {
    return "Koderna måste vara olika varandra — annars vet ingen vilken roll en kod öppnar.";
  }
  return null;
}

/** Three different 8-digit numbers, no leading zero: easy to read aloud. */
export function randomCodes(): CommandCodes {
  const used = new Set<string>();
  const roll = (): string => {
    for (;;) {
      const n = String(Math.floor(10_000_000 + Math.random() * 90_000_000));
      if (!used.has(n)) {
        used.add(n);
        return n;
      }
    }
  };
  return { ownerCode: roll(), adminCode: roll(), securityCode: roll() };
}
