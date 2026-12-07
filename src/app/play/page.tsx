"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import Link from "next/link";
import PageHeader, { HeaderStat } from "@/components/page-header";
import { Gamepad2, ArrowRight, Loader2, AlertCircle, Hash, User, BookOpen, Clock, Trophy } from "lucide-react";

export default function PlayPage() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [username, setUsername] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  function join(e: React.FormEvent) {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setChecking(true);

    const cleanPin = pin.trim();
    const playerName = username.trim();
    const supabase = createClient();
    // A private reply topic per phone.
    //
    // The old check joined the shared lobby and listened for a room-wide pong:
    // fifty phones meant fifty pings fanned out to every waiting phone, and the
    // first pong sent *all* of them to the lobby at once — the join stampede
    // that made a class look like a broken game. This tab asks the host on its
    // host-only inbox over REST, and the host answers on this one private topic,
    // so a reply can only ever be consumed by the phone that asked.
    const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const check = supabase.channel(`check-${cleanPin}-${nonce}`);
    const inbox = supabase.channel(`in-${cleanPin}`);
    let found = false;
    let subscribed = false;
    let connectionFailed = false;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;

    const stopTimers = () => {
      if (pingTimer) clearInterval(pingTimer);
      if (deadline) clearTimeout(deadline);
    };

    const foundGame = () => {
      if (found) return;
      found = true;
      stopTimers();
      supabase.removeChannel(check);
      supabase.removeChannel(inbox);
      router.push(`/play/lobby/${cleanPin}?name=${encodeURIComponent(playerName)}`);
    };

    const giveUp = () => {
      if (found) return;
      found = true;
      stopTimers();
      supabase.removeChannel(check);
      supabase.removeChannel(inbox);
      // "Wrong PIN" and "your phone cannot reach the game server" are different
      // problems: telling a pupil the code is wrong when the socket never
      // opened sent a whole class to re-type a correct PIN.
      setError(
        connectionFailed || !subscribed
          ? "Kunde inte ansluta till spelrummet just nu. Kontrollera uppkopplingen och försök igen."
          : `Inget spel hittades med PIN-koden ${cleanPin}. Kontrollera koden och försök igen.`
      );
      setChecking(false);
      busyRef.current = false;
    };

    // One REST event reaches the host and nobody else. The host replies on the
    // private check topic, which this tab subscribed to before asking.
    const pingHost = () => {
      if (found) return;
      inbox.httpSend("hello", { nonce, name: playerName }).catch(() => {});
    };

    check.on("broadcast", { event: "pong" }, () => foundGame());
    check.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        subscribed = true;
        pingHost();
        // Two retries at most: the host answers in milliseconds, and a class
        // that keeps asking is what rate-limited the old handshake.
        pingTimer = setInterval(pingHost, 2500);
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        // The deadline turns this into an honest connection message; a PIN is
        // only "wrong" when the room actually answered and did not know it.
        connectionFailed = true;
      }
    });
    deadline = setTimeout(giveUp, 8000);
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <PageHeader
        accent="orange"
        eyebrow="Live-spel"
        icon={Gamepad2}
        title={
          <>
            Gå med i ett <span className="text-shine">spel</span>
          </>
        }
        lead="Skriv PIN-koden som står på tavlan. Du behöver inget konto för att spela — men ett konto sparar XP:n, mynten och Keensen du tjänar."
        chips={
          <>
            <HeaderStat icon={Hash} label="6 siffror" value="PIN" tone="amber" />
            <HeaderStat icon={Clock} label="svarstid" value="Live" tone="sky" />
            <HeaderStat icon={Trophy} label="belöning" value="XP" tone="emerald" />
          </>
        }
      />

      <Card className="animate-fade-up mt-5">
        <CardContent className="pt-6">
          <form onSubmit={join} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                PIN-kod
              </label>
              <div className="relative">
                <Hash className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <Input
                  placeholder="6 siffror"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  maxLength={6}
                  required
                  inputMode="numeric"
                  className="h-14 pl-10 text-center font-mono text-2xl tracking-[0.35em]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Ditt namn
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <Input
                  placeholder="Välj ett spelarnamn"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  className="pl-10"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" size="lg" className="w-full gap-2" disabled={checking}>
              {checking ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Söker efter spel...</span>
                </>
              ) : (
                <>
                  <span>Anslut till lobby</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* The quiet option: the same questions, no room and no clock. */}
      <Link
        href="/study"
        className="group mt-4 flex items-center justify-between gap-3 rounded-[24px] border border-white/10 bg-white/[0.04] px-5 py-4 backdrop-blur-xl transition hover:-translate-y-0.5 hover:border-indigo-300/40 hover:bg-white/[0.07]"
      >
        <span className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-glow-sm">
            <BookOpen className="h-5 w-5 text-white" />
          </span>
          <span>
            <span className="block text-sm font-extrabold text-white">Study — spela själv</span>
            <span className="block text-xs text-slate-400">Dina quiz och gloskort i ditt eget tempo.</span>
          </span>
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 text-indigo-300 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
