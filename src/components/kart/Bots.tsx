import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { ITEM_BOXES, BOOST_PADS, LAPS, N, S, WALL, gridSlot, lapProgress, leftAt, nearest, yawAt } from "./track";
import { COLOR_PRESETS, KARTS, game, isHost, playerId, type Bot } from "./store";

const BOT_NAMES = [
  "Turbo Tia", "Max Fury", "Nitro Nia", "Zippy", "Rex Racer", "Luna Dash", "Bolt", "Kiki Kart", "Drift King", "Speedy Sam",
  "Rocket Rae", "Vroom Vic", "Blaze", "Comet", "Pixel Pete", "Jet Jen", "Flash Finn", "Neo Nova", "Sparky", "Ace",
  "Dizzy Dee", "Gogo", "Hyper Hal", "Ivy Ignite", "Jinx", "Kobe Kart", "Lightning Lu", "Mo Momentum", "Nash", "Ozzy",
  "Pip Pop", "Quinn Quick", "Rally Ria", "Swift Sol", "Tango", "Ultra Uma", "Viper", "Whiz", "Xeno", "Yoyo",
  "Zed", "Astro", "Bingo", "Cosmo", "Dino", "Echo", "Fizz", "Gizmo", "Hopper", "Indy",
  "Jolt", "Karma", "Loop", "Mango", "Nugget", "Orbit", "Pogo", "Quasar", "Ripley", "Sonic Sue",
];

function spawn(humans: number) {
  game.bots.clear();
  for (let i = 0; i < game.botCount; i++) {
    const slot = humans + i;
    const g = gridSlot(slot);
    const b: Bot = {
      id: `bot-${playerId.slice(0, 6)}-${i}`,
      name: BOT_NAMES[i % BOT_NAMES.length]! + (i >= BOT_NAMES.length ? ` ${Math.floor(i / BOT_NAMES.length) + 1}` : ""),
      kart: KARTS[i % KARTS.length]!.id,
      color: COLOR_PRESETS[(i * 5) % COLOR_PRESETS.length]!,
      x: g.x, z: g.z, ry: g.ry, idx: g.idx, lane: 0, laneT: (Math.random() - 0.5) * 8,
      speed: 0, skill: 0.75 + Math.random() * 0.3, lap: 0, half: true, progress: lapProgress(0, g.idx), finish: 0,
      spinUntil: 0, zapUntil: 0, boostUntil: 0, slot,
    };
    const l = leftAt(g.idx);
    const p = S(g.idx);
    b.lane = (g.x - p.x) * l.x + (g.z - p.z) * l.z;
    game.bots.set(b.id, b);
  }
}

/** Host-only: drives the computer racers that fill up the grid. */
export function Bots() {
  const token = useRef(-1);
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    if (!isHost()) {
      if (game.bots.size) game.bots.clear();
      return;
    }
    if (token.current !== game.resetToken) {
      token.current = game.resetToken;
      const humans = new Set(game.roster.map((r) => r.id).concat(playerId)).size;
      spawn(humans);
    }
    if (game.phase !== "racing" && game.phase !== "finished") return;
    const now = performance.now();
    for (const b of Array.from(game.bots.values())) {
      const spinning = b.spinUntil > now;
      let top = 26 * b.skill * (b.zapUntil > now ? 0.6 : 1);
      // gentle rubber-banding keeps races close
      const gap = game.progress - b.progress;
      if (gap > 0.25) top += 4;
      else if (gap < -0.4) top -= 3;
      if (b.boostUntil > now) top += 11;
      if (spinning) b.speed *= Math.exp(-4 * dt);
      else b.speed += (top - b.speed) * (1 - Math.exp(-0.9 * dt));
      if (b.finish) b.speed = Math.min(b.speed, 14);

      if (Math.random() < dt * 0.3) b.laneT = (Math.random() - 0.5) * 10;
      b.lane += (b.laneT - b.lane) * (1 - Math.exp(-1.2 * dt));
      const ahead = (b.idx + 7) % N;
      const p = S(ahead);
      const l = leftAt(ahead);
      const tx = p.x + l.x * b.lane, tz = p.z + l.z * b.lane;
      const want = Math.atan2(tx - b.x, tz - b.z);
      const d = Math.atan2(Math.sin(want - b.ry), Math.cos(want - b.ry));
      b.ry += THREE_clamp(d, -2.4 * dt, 2.4 * dt);
      b.x += Math.sin(b.ry) * b.speed * dt;
      b.z += Math.cos(b.ry) * b.speed * dt;

      const n = nearest(b.x, b.z, b.idx);
      if (n.d > WALL - 1) {
        const c = S(n.i);
        const f = (WALL - 1.05) / n.d;
        b.x = c.x + (b.x - c.x) * f;
        b.z = c.z + (b.z - c.z) * f;
        b.ry = yawAt(n.i);
      }
      const prev = b.idx;
      b.idx = n.i;
      if (b.idx > N * 0.45 && b.idx < N * 0.6) b.half = true;
      if (prev > N * 0.8 && b.idx < N * 0.2 && b.half) {
        b.half = false;
        b.lap += 1;
        if (b.lap > LAPS && !b.finish) b.finish = Math.round(now - game.raceStart);
      }
      b.progress = lapProgress(b.lap, b.idx);

      for (const pad of BOOST_PADS)
        if ((pad.pos.x - b.x) ** 2 + (pad.pos.z - b.z) ** 2 < 6) b.boostUntil = Math.max(b.boostUntil, now + 1000);
      for (const box of ITEM_BOXES) {
        if (box.cooldown > now) continue;
        if ((box.pos.x - b.x) ** 2 + (box.pos.z - b.z) ** 2 < 3.6) {
          box.cooldown = now + (box.golden ? 25000 : 8000);
          const r = Math.random();
          if (r < 0.55) b.boostUntil = now + (box.golden ? 3000 : 1300);
          else if (r < 0.85) {
            const id = `h-${b.id}-${Math.round(now)}`;
            const h = { id, x: b.x - Math.sin(b.ry) * 2.5, z: b.z - Math.cos(b.ry) * 2.5, by: b.id };
            game.hazards.set(id, { ...h, at: now });
            game.send("drop", h);
          }
        }
      }
      for (const h of Array.from(game.hazards.values())) {
        if (h.by === b.id && now - h.at < 1500) continue;
        if ((h.x - b.x) ** 2 + (h.z - b.z) ** 2 < 2.6) {
          game.hazards.delete(h.id);
          game.send("clear", { id: h.id });
          b.spinUntil = now + 1300;
        }
      }
    }
  });
  return null;
}

function THREE_clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}
