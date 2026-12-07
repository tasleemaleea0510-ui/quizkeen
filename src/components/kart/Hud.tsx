import { useEffect, useRef, useState } from "react";
import { Button } from "./ui";
import { LAPS } from "./track";
import {
  answerItemQuiz,
  beginCountdown,
  bestTimeFor,
  formatTime,
  game,
  isHost,
  itemEmoji,
  leaveRace,
  ordinal,
  playerId,
  saveBestTime,
  standings,
} from "./store";
import { ITEMS, type ItemId } from "./items";
import { MAX_RACERS } from "./track";
import { beep, initAudio, isMuted, setMuted } from "./audio";

const ROULETTE = Object.keys(ITEMS) as ItemId[];

function useTick(ms = 100) {
  const [, set] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(iv);
  }, [ms]);
}

function TouchBtn({ code, label, className }: { code: string; label: string; className?: string }) {
  return (
    <button
      className={`touch-btn ${className ?? ""}`}
      onPointerDown={(e) => {
        e.preventDefault();
        initAudio();
        game.keys.add(code);
      }}
      onPointerUp={() => game.keys.delete(code)}
      onPointerLeave={() => game.keys.delete(code)}
      onPointerCancel={() => game.keys.delete(code)}
    >
      {label}
    </button>
  );
}

export function Hud({ room, mapName, mapId }: { room: string; mapName: string; mapId: string }) {
  useTick(100);
  const [copied, setCopied] = useState(false);
  const [muted, setMutedState] = useState(() => isMuted());
  const [best, setBest] = useState(0);
  const [record, setRecord] = useState(false);
  const recorded = useRef(0);
  const [bots, setBots] = useState(() => (game.training ? 7 : 0));
  const now = performance.now();
  const rank = standings();
  const place = rank.findIndex((r) => r.id === playerId);
  const host = isHost();
  const players = [{ id: playerId, name: game.name }, ...game.roster];
  const lap = Math.min(LAPS, Math.max(1, game.lap));
  const kmh = Math.round(Math.abs(game.speed) * 4.2);
  const cd = Math.ceil((game.countdownEnd - now) / 1000);
  const time = game.phase === "racing" ? now - game.raceStart : game.phase === "finished" ? game.finishTime : 0;
  const quiz = game.itemQuiz;
  const quizLeft = quiz ? Math.max(0, Math.ceil((quiz.until - now) / 1000)) : 0;

  useEffect(() => {
    setBest(bestTimeFor(mapId));
  }, [mapId]);

  // The question expires even if the frame loop is paused (a backgrounded
  // phone), so a pending item is never left hanging past its clock.
  useEffect(() => {
    if (!quiz) return;
    const t = setTimeout(() => answerItemQuiz(-1), Math.max(0, quiz.until - performance.now()));
    return () => clearTimeout(t);
  }, [quiz]);

  // A finish is recorded once per race, not on every 100 ms tick.
  useEffect(() => {
    if (game.phase !== "finished" || !game.finishTime || recorded.current === game.finishTime) return;
    recorded.current = game.finishTime;
    if (!game.midrace) {
      setRecord(saveBestTime(mapId, game.finishTime));
      setBest(bestTimeFor(mapId));
    }
  }, [game.phase, game.finishTime, mapId]);

  const start = () => {
    initAudio();
    setRecord(false);
    const humans = game.roster.length + 1;
    const n = Math.max(0, Math.min(bots, MAX_RACERS - humans));
    game.send("start", { by: playerId, bots: n });
    beginCountdown(n);
  };
  const share = async () => {
    const url = `${window.location.origin}/kart?room=${room}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be blocked; the room code is still on screen */
    }
  };
  const quit = () => {
    leaveRace();
    window.location.href = "/kart";
  };
  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setMutedState(next);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      {/* Top bar */}
      <div className="hud-top flex items-start justify-between gap-2 p-4">
        <div className="hud-chip">
          <div className="hud-label">Varv</div>
          <div className="hud-big">
            {lap}<span className="hud-small">/{LAPS}</span>
          </div>
          <div className="hud-label tabular-nums">{formatTime(time)}</div>
        </div>
        <div className="pointer-events-auto flex flex-col items-center gap-2">
          <button onClick={share} className="hud-chip hud-room">
            Rum <b>{room}</b> · {copied ? "Länk kopierad!" : "Kopiera länk"}
          </button>
          <div className="flex items-center gap-2">
            <button onClick={toggleMute} className="hud-chip hud-room" aria-label={muted ? "Slå på ljud" : "Stäng av ljud"}>
              {muted ? "🔇 Ljud av" : "🔊 Ljud på"}
            </button>
            <button onClick={quit} className="hud-chip hud-room">
              🚪 Lämna racet
            </button>
          </div>
        </div>
        <div className="hud-chip text-right">
          <div className="hud-place">{place >= 0 ? ordinal(place + 1) : "–"}</div>
          <div className="hud-label">av {rank.length}</div>
        </div>
      </div>

      {/* Standings */}
      <div className="absolute left-4 top-36 hidden flex-col gap-1 sm:flex">
        {rank.map((r, i) => ({ r, i })).filter(({ i }) => i < 8 || i === place).map(({ r, i }) => (
          <div key={r.id} className={`hud-row ${r.id === playerId ? "hud-row-me" : ""}`}>
            <span className="w-6">{i + 1}</span>
            <span className="truncate">{r.name}</span>
            {r.f ? <span className="ml-auto tabular-nums">{formatTime(r.f)}</span> : null}
          </div>
        ))}
        {rank.length > 8 && <div className="hud-label">+{rank.length - 8} fler förare</div>}
      </div>

      {/* Item feed */}
      <div className="absolute inset-x-0 top-28 flex flex-col items-center gap-1">
        {game.feed.filter((f) => now - f.at < 3500).map((f) => (
          <div key={f.id} className="feed-pill">{f.text}</div>
        ))}
      </div>

      {/* Item slot */}
      <div className="absolute right-4 top-32 flex flex-col items-center gap-1">
        <div className={`item-slot ${game.item ? "item-slot-full" : ""} ${game.item && ITEMS[game.item].legendary ? "item-slot-legend" : ""}`}>
          {game.item ? (game.rolling > now ? itemEmoji(ROULETTE[Math.floor(now / 80) % ROULETTE.length]!) : itemEmoji(game.item)) : game.goldenUntil > now ? "👑" : ""}
        </div>
        <div className="hud-label max-w-32 text-center">
          {game.item && game.itemQuiz ? <><b>{ITEMS[game.item].name}</b><br />Svara!</> : game.item && game.rolling <= now ? <><b>{ITEMS[game.item].name}</b>{game.itemUses > 1 ? ` ×${game.itemUses}` : ""}<br />Tryck E</> : game.goldenUntil > now ? "Spamma E!" : "Item"}
        </div>
      </div>

      {/* Speed + drift */}
      <div className="speed-block absolute bottom-6 right-6 hidden text-right md:block">
        <div className="hud-speed tabular-nums">{kmh}</div>
        <div className="hud-label">km/h {game.boost > 0 ? "· BOOST!" : game.offroad ? "· offroad" : ""}</div>
        {game.driftLevel > 0 && <div className={`drift-pill drift-${game.driftLevel}`}>{game.driftLevel === 2 ? "SUPERDRIFT" : "DRIFT"}</div>}
      </div>

      {/* Countdown */}
      {game.phase === "countdown" && cd > 0 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div key={cd} className="countdown">{cd}</div>
        </div>
      )}
      {game.phase === "racing" && now - game.raceStart < 900 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="countdown countdown-go">KÖR!</div>
        </div>
      )}

      {/* Waiting on grid */}
      {game.phase === "grid" && (
        <div className="absolute inset-x-0 bottom-24 flex justify-center px-4 md:bottom-10">
          <div className="panel pointer-events-auto w-full max-w-md text-center">
            <div className="panel-title">Klart att köra</div>
            <div className="mt-1 text-sm font-bold">{mapName}</div>
            <p className="mt-1 text-sm text-muted-foreground">
              Dela länken så fler kan joina. Kör runt banan medan du väntar!
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {players.slice(0, 24).map((p) => (
                <span key={p.id} className="player-pill">{p.name}{p.id === playerId ? " (du)" : ""}</span>
              ))}
            </div>
            {players.length > 24 && <div className="mt-1 text-xs">+{players.length - 24} fler</div>}
            {best > 0 && (
              <div className="mt-2 text-xs font-bold text-primary">🏁 Personbästa: {formatTime(best)}</div>
            )}
            {host && (
              <label className="mt-3 flex items-center justify-center gap-3 text-sm font-semibold">
                Datorförare: <b className="w-6">{Math.min(bots, MAX_RACERS - players.length)}</b>
                <input type="range" min={0} max={Math.max(0, MAX_RACERS - players.length)} value={Math.min(bots, MAX_RACERS - players.length)} onChange={(e) => setBots(+e.target.value)} className="accent-primary" />
              </label>
            )}
            <div className="mt-4">
              {host ? (
                <Button variant="race" size="lg" onClick={start}>Starta race</Button>
              ) : (
                <div className="text-sm font-semibold">Väntar på att värden ska starta…</div>
              )}
            </div>
            <p className="mt-3 hidden text-xs text-muted-foreground md:block">
              W/↑ gas · S/↓ broms · A D/← → styr · Mellanslag drift (släpp för boost) · E använd item
            </p>
          </div>
        </div>
      )}

      {/* Results */}
      {game.phase === "finished" && (
        <div className="absolute inset-0 flex items-center justify-center px-4">
          <div className="panel pointer-events-auto w-full max-w-sm text-center">
            {game.finishTime ? (
              <>
                <div className="hud-place">{ordinal(place + 1)}</div>
                <div className="panel-title">Klar på {formatTime(game.finishTime)}</div>
              </>
            ) : (
              <>
                <div className="panel-title">Racet är slut</div>
                <p className="mt-1 text-sm font-bold text-muted-foreground">
                  Du kom in efter målgången — vänta på att värden startar nästa race.
                </p>
              </>
            )}
            {!game.finishTime ? null : game.midrace ? (
              <div className="mt-1 text-xs font-bold text-muted-foreground">
                Du hoppade in mitt i racet — tiden räknas från startskottet och sparas inte som rekord.
              </div>
            ) : record ? (
              <div className="mt-1 text-sm font-extrabold text-primary">🏁 Nytt personbästa!</div>
            ) : best > 0 ? (
              <div className="mt-1 text-xs font-bold text-muted-foreground">Personbästa: {formatTime(best)}</div>
            ) : null}
            <div className="mt-3 flex max-h-72 flex-col gap-1 overflow-y-auto text-left">
              {rank.map((r, i) => (
                <div key={r.id} className={`hud-row ${r.id === playerId ? "hud-row-me" : ""}`}>
                  <span className="w-6">{i + 1}</span>
                  <span className="truncate">{r.name}</span>
                  <span className="ml-auto tabular-nums">{r.f ? formatTime(r.f) : "kör…"}</span>
                </div>
              ))}
            </div>
            {host && (
              <Button variant="race" size="lg" className="mt-4" onClick={start}>Kör igen</Button>
            )}
          </div>
        </div>
      )}

      {/* A power-up asks before it lets you use it. */}
      {quiz && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3 pb-[4.5rem] md:pb-0">
          <div className="panel pointer-events-auto max-h-[72vh] w-full max-w-lg overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="hud-label">
                {ITEMS[quiz.item].emoji} {ITEMS[quiz.item].name} · svara för att låsa upp
              </div>
              <div className="rounded-full bg-white/10 px-2 py-0.5 text-xs font-extrabold tabular-nums">{quizLeft} s</div>
            </div>
            <div className="panel-title mt-2 text-balance">{quiz.q.text}</div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {quiz.q.options.map((opt, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    const result = answerItemQuiz(i);
                    beep(result === "right" ? 880 : 160, 0.25, result === "right" ? "triangle" : "sawtooth", 0.1);
                  }}
                  className="rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5 text-left text-sm font-bold text-white transition hover:border-white/40 hover:bg-white/[0.12]"
                >
                  {opt}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] font-semibold text-slate-400">
              Rätt svar låser upp föremålet. Fel svar (eller ingen svar) tar det och saktar ner dig.
            </p>
          </div>
        </div>
      )}

      {/* Touch controls */}
      <div className="touch-row pointer-events-auto absolute inset-x-0 bottom-3 flex justify-between px-3">
        <div className="flex gap-2">
          <TouchBtn code="ArrowLeft" label="◀" />
          <TouchBtn code="ArrowRight" label="▶" />
        </div>
        <div className="flex gap-2">
          <TouchBtn code="KeyE" label="🍄" className="touch-small" />
          <TouchBtn code="Space" label="DRIFT" className="touch-small" />
          <TouchBtn code="ArrowDown" label="▼" />
          <TouchBtn code="ArrowUp" label="GAS" className="touch-gas" />
        </div>
      </div>
    </div>
  );
}
