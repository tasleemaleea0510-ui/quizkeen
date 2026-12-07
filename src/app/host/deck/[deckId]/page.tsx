"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { generateGamePin } from "@/lib/utils";
import { HOST_PRESENCE_CONFIG, onlinePlayers } from "@/lib/presence";
import { getDeck, awardXP } from "./actions";
import { Swords, Users, Clock, HelpCircle, CheckCircle2, ArrowRight, Trophy, Flag } from "lucide-react";

type BQ = { text: string; options: string[]; correctIndex: number };

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export default function HostDeckPage() {
  const params = useParams();
  const deckId = params.deckId as string;

  const [pin] = useState(() => generateGamePin());
  const [deck, setDeck] = useState<{ title: string; cards: { front: string; back: string }[] } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [roomEpoch, setRoomEpoch] = useState(0);
  const rebuildAttemptsRef = useRef(0);
  const [phase, setPhase] = useState<"lobby" | "question" | "reveal" | "end">("lobby");
  const [qIndex, setQIndex] = useState(0);
  const [players, setPlayers] = useState<string[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [timer, setTimer] = useState(20);

  const supabaseRef = useRef(createClient());
  const lobbyRef = useRef<any>(null);
  const gameRef = useRef<any>(null);
  const questionsRef = useRef<BQ[]>([]);
  const answersRef = useRef<Record<string, { choice: number; t: number }>>({});
  const accountRef = useRef<Record<string, string>>({});
  const startRef = useRef(0);
  const scoresRef = useRef<Record<string, number>>({});
  const phaseRef = useRef(phase);
  const qIndexRef = useRef(qIndex);
  const startedRef = useRef(false);

  useEffect(() => { scoresRef.current = scores; }, [scores]);
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { qIndexRef.current = qIndex; }, [qIndex]);

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    setLoadError(false);
    getDeck(deckId)
      .then((d) => {
        if (!alive) return;
        setLoaded(true);
        if (!d) return;
        setDeck(d);
      questionsRef.current = shuffle(d.cards).map((c, idx, arr) => {
        const parts = c.back.split("|").filter(Boolean);
        const correct = parts[0] ?? c.back;
        let wrongs = parts.slice(1);
        if (wrongs.length < 3) {
          const others = arr
            .filter((o) => o !== c)
            .map((o) => o.back.split("|")[0])
            .filter((w) => w && w !== correct && !wrongs.includes(w));
          wrongs = [...wrongs, ...shuffle(others).slice(0, 3 - wrongs.length)];
        } else {
          wrongs = shuffle(wrongs).slice(0, 3);
        }
        const options = shuffle([correct, ...wrongs]);
        return { text: c.front, options, correctIndex: options.indexOf(correct) };
      });
      })
      .catch(() => {
        if (!alive) return;
        setLoaded(true);
        setLoadError(true);
      });
    return () => {
      alive = false;
    };
  }, [deckId]);

  useEffect(() => {
    const supabase = supabaseRef.current;

    let disposed = false;
    let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
    let stableTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRebuild = () => {
      if (disposed || rebuildTimer) return;
      const attempt = rebuildAttemptsRef.current++;
      const delay = Math.min(30000, 2500 * 2 ** Math.min(attempt, 4));
      rebuildTimer = setTimeout(() => {
        rebuildTimer = null;
        if (!disposed) setRoomEpoch((n) => n + 1);
      }, delay);
    };
    const lobby = supabase.channel(`lobby-${pin}`, { config: HOST_PRESENCE_CONFIG });
    const syncPlayers = () => setPlayers(onlinePlayers(lobby.presenceState()));
    // join/leave arrive the moment someone joins, sync only afterwards
    lobby.on("presence", { event: "sync" }, syncPlayers);
    lobby.on("presence", { event: "join" }, syncPlayers);
    lobby.on("presence", { event: "leave" }, syncPlayers);
    // a player's first position packet is the earliest sign of life we get
    lobby.on("broadcast", { event: "pos" }, (msg: any) => {
      const who = (msg.payload as { name?: string } | null)?.name;
      if (who) setPlayers((prev) => (prev.includes(who) ? prev : [...prev, who]));
    });
    const joinLobby = () => {
      lobby.subscribe((status: string) => {
        if (disposed) return;
        if (status === "SUBSCRIBED") {
          lobby.track({ role: "host" });
          syncPlayers();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          // dropped socket: re-join so the PIN stays visible to students
          setTimeout(joinLobby, 2000);
        }
      });
    };
    joinLobby();
    lobbyRef.current = lobby;

    const game = supabase.channel(`game-${pin}`);
    // Answers and syncs arrive on the host-only inbox over REST. This page used
    // to listen for them on the room channel, which the player screen stopped
    // sending to — a new-architecture answer never reached the projector.
    const inbox = supabase.channel(`in-${pin}`);
    const onAnswer = (msg: { payload: { name: string; choice?: number; choices?: number[]; acc?: string } }) => {
      const { name, choice, choices, acc } = msg.payload;
      // A battle card always has one answer, but the player screen now sends
      // the pick as a list (quizzes can have several right answers), so take
      // the first — or the legacy single number.
      const picked = Array.isArray(choices) ? choices[0] : choice;
      if (!name || typeof picked !== "number") return;
      answersRef.current[name] = { choice: picked, t: Date.now() };
      if (acc) accountRef.current[name] = acc;
    };
    const onSync = () => {
      const ph = phaseRef.current;
      const i = qIndexRef.current;
      const q = questionsRef.current[i];
      if (!q) return;
      if (ph === "question") {
        gameRef.current?.send({
          type: "broadcast", event: "state",
          payload: { kind: "question", index: i, text: q.text, options: q.options },
        });
      } else if (ph === "reveal") {
        gameRef.current?.send({
          type: "broadcast", event: "state",
          payload: { kind: "reveal", index: i, text: q.text, options: q.options, correctIndex: q.correctIndex, scores: scoresRef.current },
        });
      } else if (ph === "end") {
        gameRef.current?.send({
          type: "broadcast", event: "state",
          payload: { kind: "end", scores: scoresRef.current },
        });
      }
    };
    game.on("broadcast", { event: "answer" }, onAnswer);
    game.on("broadcast", { event: "sync" }, onSync);
    inbox.on("broadcast", { event: "answer" }, onAnswer);
    inbox.on("broadcast", { event: "sync" }, onSync);
    // PIN check: answer on the phone's own private topic, never the room.
    inbox.on("broadcast", { event: "hello" }, (msg: any) => {
      const nonce = (msg?.payload as { nonce?: string } | null)?.nonce;
      if (typeof nonce !== "string" || !/^[a-z0-9]{6,40}$/i.test(nonce)) return;
      const reply = supabase.channel(`check-${pin}-${nonce}`);
      void reply.httpSend("pong", { pin }).then(
        () => supabase.removeChannel(reply),
        () => supabase.removeChannel(reply)
      );
    });
    // The answer path is the game: a dead inbox means every tap in the room
    // vanishes. Rebuild both channels rather than trusting them to heal.
    const onStatus = (status: string) => {
      if (disposed) return;
      if (status === "SUBSCRIBED") {
        onSync();
        // Only ten stable seconds count as healthy, or a flapping channel
        // resets the backoff on every brief subscribe.
        if (!stableTimer) {
          stableTimer = setTimeout(() => {
            stableTimer = null;
            rebuildAttemptsRef.current = 0;
          }, 10000);
        }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        if (stableTimer) {
          clearTimeout(stableTimer);
          stableTimer = null;
        }
        scheduleRebuild();
      }
    };
    game.subscribe(onStatus);
    inbox.subscribe(onStatus);
    gameRef.current = game;

    return () => {
      disposed = true;
      if (rebuildTimer) clearTimeout(rebuildTimer);
      if (stableTimer) clearTimeout(stableTimer);
      supabase.removeChannel(lobby);
      supabase.removeChannel(game);
      supabase.removeChannel(inbox);
    };
  }, [pin, roomEpoch]);

  useEffect(() => {
    if (phase !== "question") return;
    setTimer(20);
    const iv = setInterval(() => {
      setTimer((t) => {
        if (t <= 1) {
          clearInterval(iv);
          setTimeout(reveal, 0);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [phase, qIndex]);

  function broadcast(event: string, payload: unknown) {
    gameRef.current?.send({ type: "broadcast", event, payload });
  }

  function sendQuestion(i: number) {
    const q = questionsRef.current[i];
    if (!q) return;
    answersRef.current = {};
    startRef.current = Date.now();
    broadcast("question", { index: i, text: q.text, options: q.options });
    setPhase("question");
  }

  function startGame() {
    if (startedRef.current || questionsRef.current.length === 0) return;
    startedRef.current = true;
    lobbyRef.current?.send({ type: "broadcast", event: "start", payload: {} });
    setQIndex(0);
    setTimeout(() => sendQuestion(0), 3000);
  }

  function reveal() {
    const q = questionsRef.current[qIndex];
    if (!q) return;
    const newScores = { ...scoresRef.current };
    Object.entries(answersRef.current).forEach(([name, a]) => {
      if (a.choice === q.correctIndex) {
        const speed = Math.max(0, 50 - Math.floor((a.t - startRef.current) / 400));
        newScores[name] = (newScores[name] || 0) + 100 + speed;
      }
    });
    setScores(newScores);
    broadcast("reveal", { correctIndex: q.correctIndex, scores: newScores });
    setPhase("reveal");
  }

  function next() {
    const n = qIndex + 1;
    if (n < questionsRef.current.length) {
      setQIndex(n);
      sendQuestion(n);
    } else {
      finish();
    }
  }

  function finish() {
    broadcast("end", { scores: scoresRef.current });
    const top = Object.entries(scoresRef.current)
      .sort((a, b) => b[1] - a[1])
      .map(([display, s], i) => ({
        username: accountRef.current[display] || display,
        xp: s,
        coins: [50, 30, 20][i] || 10,
      }));
    // A failed payout must not become an unhandled rejection on the projector.
    awardXP(deckId, top).catch((error) => console.error("Could not award deck XP", error));
    phaseRef.current = "end";
    setPhase("end");
  }

  if (!loaded) return <div className="py-20 text-center text-slate-400">Laddar kortleken…</div>;

  if (loadError || !deck)
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <p className="text-lg font-bold text-white">Kortleken kunde inte öppnas</p>
        <p className="mt-1 text-sm text-slate-400">
          Den kan vara borttagen, eller så är du inte inloggad som ägaren till den.
        </p>
        <a
          href="/flashcards"
          className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-5 py-2.5 text-sm font-extrabold text-white hover:border-white/30"
        >
          Till mina kortlekar <ArrowRight className="h-4 w-4" />
        </a>
      </div>
    );

  const leaderboard = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const q = questionsRef.current[qIndex];

  return (
    <div data-accent="violet" className="mx-auto max-w-4xl px-4 py-10">
      <div className="text-center">
        <p className="flex items-center justify-center gap-2 text-slate-400 font-semibold tracking-wide uppercase text-sm">
          <Swords className="h-4 w-4 text-purple-400" />
          <span>Flashcard Battle — Game PIN</span>
        </p>
        <p className="text-6xl font-extrabold tracking-widest text-purple-400 mt-2">{pin}</p>
        <p className="mt-2 text-slate-400">{deck.title}</p>
      </div>

      {phase === "lobby" && (
        <Card className="mt-8 border-white/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-indigo-400" />
              <span>Deltagare i lobbyn ({players.length})</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {players.map((p) => (
                <span key={p} className="rounded-full bg-slate-800 px-3 py-1 text-sm font-medium">{p}</span>
              ))}
            </div>
            <Button size="lg" className="mt-6 w-full gap-2 bg-purple-600 hover:bg-purple-500 font-bold" onClick={startGame} disabled={questionsRef.current.length === 0}>
              <Swords className="h-5 w-5" />
              <span>STARTA STRIDEN</span>
            </Button>
            {questionsRef.current.length === 0 && (
              <p className="mt-2 text-center text-slate-500 text-sm">Lägg till några kort i den här kortleken först!</p>
            )}
          </CardContent>
        </Card>
      )}

      {phase === "question" && q && (
        <Card className="mt-8 border-white/10">
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Kort {qIndex + 1}/{questionsRef.current.length}</span>
              <span className="flex items-center gap-1.5 text-purple-400 font-mono text-base">
                <Clock className="h-4 w-4" /> {timer}s
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-bold text-white">{q.text}</p>
          </CardContent>
        </Card>
      )}

      {phase === "reveal" && q && (
        <Card className="mt-8 border-white/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
              <span>Svar: {q.options[q.correctIndex]}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {leaderboard.slice(0, 5).map(([name, s], i) => (
              <div key={name} className="flex justify-between items-center rounded-xl bg-slate-800/50 px-4 py-2.5">
                <span className="font-medium text-white">{i + 1}. {name}</span>
                <span className="font-bold text-purple-400">{s} p</span>
              </div>
            ))}
            <Button className="mt-4 w-full gap-2 bg-indigo-600 hover:bg-indigo-500" onClick={next}>
              {qIndex + 1 < questionsRef.current.length ? (
                <>
                  <span>Nästa kort</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              ) : (
                <>
                  <span>Avsluta</span>
                  <Flag className="h-4 w-4" />
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}

      {phase === "end" && (
        <Card className="mt-8 border-white/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-400">
              <Trophy className="h-5 w-5" />
              <span>Slutresultat</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {leaderboard.map(([name, s], i) => (
              <div key={name} className="flex justify-between items-center rounded-xl bg-slate-800/50 px-4 py-2.5">
                <span className="font-semibold text-white">
                  <span className={`inline-block w-6 text-xs font-bold ${i === 0 ? "text-amber-400" : i === 1 ? "text-slate-300" : i === 2 ? "text-amber-600" : "text-slate-500"}`}>
                    #{i + 1}
                  </span>
                  {name}
                </span>
                <span className="font-bold text-purple-400">{s} p</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}