import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { raceSupabase } from "./net-client";
import {
  FX, KARTS, addShot, applyHit, applyZap, beginCountdown, game, hostId, isHost, joinRace, playerId, pushFeed, nameOf,
  type RemoteState,
} from "./store";

/** Fewer updates per second when the room is big, so 50+ racers stay smooth. */
function tickFor(players: number) {
  if (players <= 10) return 1 / 10;
  if (players <= 25) return 1 / 7;
  return 1 / 5;
}

export function localFx(now = performance.now()) {
  let f = 0;
  if (game.spinUntil > now) f |= FX.spin;
  if (game.starUntil > now) f |= FX.star;
  if (game.rocketUntil > now) f |= FX.rocket;
  if (game.shieldUntil > now) f |= FX.shield;
  if (game.zapUntil > now) f |= FX.zap;
  if (game.boost > 0) f |= FX.boost;
  if (game.ghostUntil > now) f |= FX.ghost;
  return f;
}

/** Owns the single realtime channel for the room. Mount once inside the Canvas. */
export function Net({
  room,
  localRef,
}: {
  room: string;
  localRef: React.MutableRefObject<{ x: number; y: number; z: number; ry: number }>;
}) {
  const acc = useRef(0);
  const botAcc = useRef(0);
  const pruneAt = useRef(0);
  const hostGoneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef({ x: 0, z: 0, ry: 0, p: 0, f: 0, fx: 0, at: -10 });

  useEffect(() => {
    const supabase = raceSupabase();
    const channel = supabase.channel(`keenrace:${room}`, {
      config: { broadcast: { self: false }, presence: { key: playerId } },
    });
    const put = (s: RemoteState) => {
      if (s.id === playerId) return;
      // One client with a stale kart id or junk colour must not blank everyone
      // else's 3D scene, so wire values are normalised on arrival.
      game.remotes.set(s.id, {
        ...s,
        name: String(s.name ?? "Racer").slice(0, 14),
        kart: KARTS.some((k) => k.id === s.kart) ? s.kart : "oobi",
        color: /^#[0-9a-f]{6}$/i.test(String(s.color)) ? s.color : "#ff3b3b",
        at: performance.now(),
      });
    };

    // A sync is a state transition, so it is only honoured when it comes from
    // the room's host: the earliest presence in the room, not merely somebody
    // who claimed the word "sync". The reply can arrive before presence has
    // reached us, so an unverifiable one waits for the next presence event
    // rather than being dropped or blindly applied.
    type Sync = { by: string; to: string; phase: string; bots: number; elapsed: number };
    let pendingSync: Sync | null = null;
    const fromHost = (by: string) =>
      by !== playerId && game.roster.some((r) => r.id === by) && hostId() === by;
    const applySync = (p: Sync) => {
      if (game.phase !== "grid") return;
      if (p.phase === "finished") {
        // The race is already over: dropping a late arrival onto the track makes
        // them drive a race whose clock expired. Wait for the next start instead.
        beginCountdown(p.bots);
        game.phase = "finished";
        game.raceStart = performance.now() - Math.max(0, Math.round(p.elapsed));
        game.finishTime = 0;
        game.midrace = true;
        return;
      }
      if (p.phase === "racing") joinRace(p.elapsed, p.bots);
      else beginCountdown(p.bots);
    };
    channel
      .on("broadcast", { event: "state" }, ({ payload }) => {
        const s = payload as RemoteState;
        if (!game.roster.some((r) => r.id === s.id)) return;
        put({ ...s, owner: s.id });
      })
      .on("broadcast", { event: "bots" }, ({ payload }) => {
        const { by, list } = payload as { by: string; list: RemoteState[] };
        if (by !== hostId() || isHost()) return;
        for (const b of list) put({ ...b, bot: true, owner: by });
      })
      .on("broadcast", { event: "start" }, ({ payload }) => {
        const p = payload as { by: string; bots?: number };
        if (p.by !== hostId()) return;
        beginCountdown(p.bots ?? 0);
      })
      // A racer who was not here for `start` asks what is going on, and the host
      // answers with the phase and how far the race has run.
      .on("broadcast", { event: "hello" }, ({ payload }) => {
        const { by } = payload as { by: string };
        if (!isHost() || game.phase === "grid") return;
        game.send("sync", {
          by: playerId,
          to: by,
          phase: game.phase,
          bots: game.botCount,
          elapsed: performance.now() - game.raceStart,
        });
      })
      .on("broadcast", { event: "sync" }, ({ payload }) => {
        const p = payload as Sync;
        if (p.to !== playerId || p.by === playerId || game.phase !== "grid") return;
        if (fromHost(p.by)) applySync(p);
        else pendingSync = p;
      })
      .on("broadcast", { event: "hit" }, ({ payload }) => {
        const p = payload as { target: string; kind: string; by: string };
        applyHit(p.target, p.kind, p.by);
      })
      .on("broadcast", { event: "shot" }, ({ payload }) => {
        const p = payload as { id: string; by: string; target: string; kind: "red" | "blue"; fx: number; fz: number };
        addShot(p);
        if (p.kind === "blue") pushFeed(`💙 ${nameOf(p.by)} sköt ett Himmelsskal på ${nameOf(p.target)}!`);
      })
      .on("broadcast", { event: "zap" }, ({ payload }) => applyZap((payload as { by: string }).by))
      .on("broadcast", { event: "drop" }, ({ payload }) => {
        const h = payload as { id: string; x: number; z: number; by: string };
        game.hazards.set(h.id, { ...h, at: performance.now() });
      })
      .on("broadcast", { event: "clear" }, ({ payload }) => {
        game.hazards.delete((payload as { id: string }).id);
      })
      .on("presence", { event: "sync" }, () => {
        const st = channel.presenceState<{ name: string; kart: string; color: string; joined: number }>();
        game.roster = Object.entries(st)
          .filter(([id]) => id !== playerId)
          .map(([id, metas]) => ({
            id,
            name: metas[0]?.name ?? "Racer",
            kart: metas[0]?.kart ?? "oobi",
            color: metas[0]?.color ?? "#ff3b3b",
            joined: metas[0]?.joined ?? 0,
          }));
        // Only prune against a roster that is actually there: a presence blink
        // used to empty the room and leave a racer alone with "av 1".
        if (game.roster.length)
          for (const [id, r] of Array.from(game.remotes.entries()))
            if (!game.roster.some((x) => x.id === r.owner)) game.remotes.delete(id);

        // The host closed their tab. Forgetting them immediately would make
        // every client host on a one-tick presence blink, but never forgetting
        // them left the remaining racer with no Start button for good. A short
        // grace, cancelled if they come back, is the middle.
        const cached = game.hostCache;
        if (cached && !game.roster.some((r) => r.id === cached)) {
          if (!hostGoneTimer.current) {
            hostGoneTimer.current = setTimeout(() => {
              hostGoneTimer.current = null;
              if (!game.roster.some((r) => r.id === cached)) game.hostCache = "";
            }, 3500);
          }
        } else if (hostGoneTimer.current) {
          clearTimeout(hostGoneTimer.current);
          hostGoneTimer.current = null;
        }

        if (pendingSync && fromHost(pendingSync.by)) {
          const p = pendingSync;
          pendingSync = null;
          applySync(p);
        } else if (game.phase === "grid" && !isHost()) {
          // Presence has changed and we are still waiting: ask again. A hello is
          // only answered by the host, so this cannot loop with other joiners.
          channel.send({ type: "broadcast", event: "hello", payload: { by: playerId } });
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          channel.track({ name: game.name, kart: game.kart, color: game.color, joined: game.joined });
          // Ask whoever is hosting whether a race is already running.
          channel.send({ type: "broadcast", event: "hello", payload: { by: playerId } });
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") console.warn("[net] channel:", status);
      });

    // A lost `hello` reply used to strand a late joiner on the grid until
    // somebody joined or left. Keep asking while we are waiting, jittered.
    const hello = setInterval(() => {
      if (game.phase !== "grid" || isHost()) return;
      channel.send({ type: "broadcast", event: "hello", payload: { by: playerId } });
    }, 3600 + Math.random() * 1200);

    game.send = (event, payload) => {
      channel.send({ type: "broadcast", event, payload });
    };
    return () => {
      clearInterval(hello);
      if (hostGoneTimer.current) {
        clearTimeout(hostGoneTimer.current);
        hostGoneTimer.current = null;
      }
      game.send = () => {};
      game.roster = [];
      game.remotes.clear();
      supabase.removeChannel(channel);
    };
  }, [room]);

  useFrame(({ clock }, raw) => {
    const dt = Math.min(raw, 0.05);
    if (document.hidden) return;
    // A racer who closed the tab can leave their last packet behind; without
    // this their kart froze on the track and stayed in the standings forever.
    const nowMs = performance.now();
    if (nowMs - pruneAt.current > 3000) {
      pruneAt.current = nowMs;
      for (const [id, r] of Array.from(game.remotes.entries())) {
        if (nowMs - r.at > 15000) game.remotes.delete(id);
      }
    }
    const tick = tickFor(game.roster.length + 1);
    acc.current += dt;
    botAcc.current += dt;

    if (game.bots.size && botAcc.current >= Math.max(tick, 1 / 6) && isHost()) {
      botAcc.current = 0;
      const q = (n: number) => Math.round(n * 100) / 100;
      const now = performance.now();
      const list = Array.from(game.bots.values()).map((b) => ({
        id: b.id, name: b.name, kart: b.kart, color: b.color, x: q(b.x), y: 0, z: q(b.z), ry: q(b.ry),
        p: q(b.progress), f: b.finish,
        fx: (b.spinUntil > now ? FX.spin : 0) | (b.zapUntil > now ? FX.zap : 0) | (b.boostUntil > now ? FX.boost : 0),
      }));
      game.send("bots", { by: playerId, list });
    }

    if (acc.current < tick) return;
    acc.current = 0;
    const s = localRef.current;
    const q = (n: number) => Math.round(n * 100) / 100;
    const x = q(s.x), z = q(s.z), ry = q(s.ry), p = q(game.progress), f = game.finishTime, fx = localFx();
    const l = last.current;
    const moved = Math.abs(x - l.x) + Math.abs(z - l.z) + Math.abs(ry - l.ry) > 0.01 || p !== l.p || f !== l.f || fx !== l.fx;
    if (!moved && clock.elapsedTime - l.at < 1) return;
    last.current = { x, z, ry, p, f, fx, at: clock.elapsedTime };
    game.send("state", {
      id: playerId, name: game.name, kart: game.kart, color: game.color, x, y: q(s.y), z, ry, p, f, fx,
    });
  });

  return null;
}
