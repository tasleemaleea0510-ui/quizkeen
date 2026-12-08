"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, Key, Loader2, RefreshCw, RotateCcw, ShieldAlert } from "lucide-react";
import { getAdminCodes, modSetCodes } from "@/app/system/codes";
import { codeProblem, randomCodes, type CommandCodes } from "@/lib/command-codes";
import { cn } from "@/lib/utils";

type Info = { text: string; ok: boolean } | null;

const FIELDS: { key: keyof CommandCodes; label: string }[] = [
  { key: "ownerCode", label: "Ägarkod" },
  { key: "adminCode", label: "Admin-kod" },
  { key: "securityCode", label: "Säkerhetskod" },
];

/**
 * The three Command codes, for the owner.
 *
 * Mounted only once the owner opens the tab, and then kept mounted by the panel
 * so a half-written set of codes survives a look at the player list. Both server
 * actions check OWNER again, because a tab is only a hint. The fields start
 * masked — this is the one screen where a shoulder surfer would get more than a
 * laugh — and "Visa" is one click. Changing the owner code does not sign the
 * owner out of QuizKeen (that is a Supabase session); it only changes what
 * Command accepts from then on.
 */
export default function CodesEditor({ active }: { active: boolean }) {
  const [codes, setCodes] = useState<CommandCodes | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [info, setInfo] = useState<Info>(null);
  /** True once the owner has touched a field: a draft must not be re-read away. */
  const [dirty, setDirty] = useState(false);
  /** One lock for every control while a read or a write is in flight. */
  const busy = loading || saving;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getAdminCodes();
      if (next.state === "ok") {
        setCodes(next.codes);
        setDirty(false);
        setInfo(null);
      } else if (next.state === "error") {
        setInfo({ text: "Kunde inte läsa koderna. Försök igen.", ok: false });
      } else {
        setInfo({ text: "Bara ägaren kan se koderna.", ok: false });
      }
    } catch {
      setInfo({ text: "Kunde inte läsa koderna. Försök igen.", ok: false });
    } finally {
      setLoading(false);
    }
  }, []);

  // The tab is the moment the owner is looking at the codes: re-read them when
  // it opens if the form is clean, so a code changed in Command meanwhile is
  // never overwritten by values this tab read an hour ago. A draft is kept.
  useEffect(() => {
    if (!active || dirty) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Closing the panel drops the plaintext codes from memory unless there is a
  // draft to keep; reopening re-reads them.
  useEffect(() => {
    if (active || dirty) return;
    setCodes(null);
    setLoading(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  async function save() {
    if (!codes || busy) return;
    const problem = codeProblem(codes.ownerCode, codes.adminCode, codes.securityCode);
    if (problem) {
      setInfo({ text: problem, ok: false });
      return;
    }
    setSaving(true);
    try {
      const res = await modSetCodes(codes.ownerCode, codes.adminCode, codes.securityCode);
      if (res.ok) setDirty(false);
      setInfo({ text: res.info || (res.ok ? "Koderna är sparade." : "Det gick inte."), ok: res.ok });
    } catch {
      setInfo({ text: "Nätverksfel — försök igen.", ok: false });
    } finally {
      setSaving(false);
    }
  }

  function copyAll() {
    if (!codes) return;
    const text = FIELDS.map((f) => `${f.label}: ${codes[f.key]}`).join("\n");
    const clip = navigator.clipboard;
    const failed = () =>
      setInfo({ text: "Kunde inte kopiera — markera koderna och kopiera manuellt.", ok: false });
    if (!clip) {
      failed();
      return;
    }
    clip.writeText(text).then(() => setCopied(true), failed);
  }

  const missing = !!codes && FIELDS.some((f) => !codes[f.key]);

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.05] p-3">
        <p className="flex items-center gap-1.5 text-xs font-extrabold text-amber-200">
          <Key className="h-3.5 w-3.5" /> Command-koderna
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          Koderna som låser upp QuizKeen Command. Bara ägaren ser den här fliken, och din vanliga
          inloggning här i QuizKeen påverkas inte av ett byte.
        </p>
      </div>

      {loading && !codes && (
        <p className="flex items-center justify-center gap-2 py-8 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Hämtar koderna…
        </p>
      )}

      {info && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold",
            info.ok
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-red-500/40 bg-red-500/10 text-red-200"
          )}
        >
          {info.ok ? (
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span className="flex-1">{info.text}</span>
        </div>
      )}

      {!loading && !codes && (
        <button
          type="button"
          onClick={load}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-bold text-slate-200 transition-colors hover:border-white/30 hover:bg-white/10"
        >
          <RefreshCw className="h-4 w-4" /> Försök igen
        </button>
      )}

      {codes && (
        <>
          {missing && (
            <p className="flex items-start gap-2 rounded-xl border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-[11px] font-semibold text-orange-200">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Alla tre koderna är inte satta än. Fyll i tre olika 8-siffriga koder och spara — då
              fungerar inloggningen i Command.
            </p>
          )}

          {FIELDS.map((f) => (
            <div key={f.key}>
              <label
                htmlFor={`code-${f.key}`}
                className="text-[10px] font-bold uppercase tracking-wider text-slate-400"
              >
                {f.label}
              </label>
              <input
                id={`code-${f.key}`}
                value={codes[f.key]}
                onChange={(e) => {
                  setDirty(true);
                  setCodes((c) =>
                    c ? { ...c, [f.key]: e.target.value.replace(/\D/g, "").slice(0, 8) } : c
                  );
                }}
                type={reveal ? "text" : "password"}
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                disabled={busy}
                placeholder="8 siffror"
                className={cn(
                  "mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-white placeholder:tracking-normal placeholder:text-slate-600 focus:border-amber-400/60 focus:outline-none",
                  reveal ? "font-mono text-lg tracking-[0.25em]" : "text-sm"
                )}
              />
            </div>
          ))}

          <div className="flex flex-wrap gap-1.5">
            <SmallButton onClick={() => setReveal((v) => !v)}>
              {reveal ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {reveal ? "Dölj" : "Visa"}
            </SmallButton>
            <SmallButton
              disabled={busy}
              onClick={() => {
                setCodes(randomCodes());
                setReveal(true);
                setDirty(true);
              }}
            >
              <RefreshCw className="h-3 w-3" /> Slumpa
            </SmallButton>
            <SmallButton onClick={copyAll} disabled={busy}>
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copied ? "Kopierat" : "Kopiera alla"}
            </SmallButton>
            <SmallButton onClick={load} disabled={busy}>
              <RotateCcw className="h-3 w-3" /> {dirty ? "Läs om (kastar)" : "Läs om"}
            </SmallButton>
          </div>

          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Key className="h-4 w-4" />}
            {saving ? "Sparar…" : "Spara koder"}
          </button>

          <p className="text-[10px] leading-relaxed text-slate-500">
            Alla tre måste vara 8 siffror och olika varandra. Den gamla koden slutar fungera direkt —
            efter ett byte loggar du in i Command med den nya ägarkoden. Ändringen loggas utan att
            själva koderna skrivs ner.
          </p>
        </>
      )}
    </div>
  );
}

function SmallButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-bold text-slate-200 transition-colors hover:border-white/30 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
