import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { KartModel, newRig } from "./KartModel";
import { BOOST_PADS, ITEM_BOXES, LAPS, N, ROAD_W, gridSlot, lapProgress, nearest, S, yawAt, WALL } from "./track";
import { addShot, answerItemQuiz, applyZap, game, isInvincible, playerId, pushFeed, standings, startItemQuiz } from "./store";
import { ITEMS, rollItem } from "./items";
import { localFx } from "./Net";
import { beep, setEngine } from "./audio";

// Feel constants
const MAX = 26;
const OFF_MAX = 11;
const BOOST_ADD = 12;
const ACCEL = 20;
const BRAKE = 38;
const TURN = 2.1;
const DRIFT_SLIP = 0.32;
const CAM_DIST = 7.5;
const CAM_H = 3.2;

const tmp = new THREE.Vector3();
const look = new THREE.Vector3();

function useItem(s: { x: number; z: number; ry: number; boost: number }, now: number) {
  const it = game.item;
  if (!it) return;
  game.itemUses -= 1;
  if (game.itemUses <= 0) game.item = null;
  switch (it) {
    case "mushroom":
    case "triple":
      s.boost = Math.max(s.boost, 1.6);
      beep(330, 0.3, "sawtooth", 0.1);
      break;
    case "golden":
      game.goldenUntil = now + 7000;
      s.boost = Math.max(s.boost, 1.6);
      pushFeed("👑 Gyllene svampen! Spamma item-knappen för boostar!");
      beep(520, 0.4, "triangle", 0.12);
      break;
    case "banana": {
      const id = `h-${playerId.slice(0, 6)}-${Math.round(now)}`;
      const h = { id, x: s.x - Math.sin(s.ry) * 2.6, z: s.z - Math.cos(s.ry) * 2.6, by: playerId };
      game.hazards.set(id, { ...h, at: now });
      game.send("drop", h);
      beep(200, 0.15, "triangle", 0.08);
      break;
    }
    case "redshell":
    case "blueshell": {
      const rank = standings();
      const me = rank.findIndex((r) => r.id === playerId);
      const target = it === "blueshell" ? (rank[0]?.id === playerId ? rank[1] : rank[0]) : rank[me - 1];
      if (!target) {
        pushFeed("Ingen framför dig att träffa — du leder!");
        break;
      }
      const shot = { id: `s-${playerId.slice(0, 6)}-${Math.round(now)}`, by: playerId, target: target.id, kind: it === "blueshell" ? ("blue" as const) : ("red" as const), fx: s.x, fz: s.z };
      addShot(shot);
      game.send("shot", shot);
      pushFeed(`${ITEMS[it].emoji} Avfyrad på ${target.name}!`);
      beep(it === "blueshell" ? 240 : 600, 0.3, "square", 0.1);
      break;
    }
    case "star":
      game.starUntil = now + 7500;
      pushFeed("⭐ SUPERSTJÄRNA! Ingen stoppar dig!");
      beep(880, 0.5, "triangle", 0.12);
      break;
    case "rocket":
      game.rocketUntil = now + 4200;
      pushFeed("🚀 Raketfärd! Håll i dig!");
      beep(160, 0.6, "sawtooth", 0.12);
      break;
    case "shield":
      game.shieldUntil = now + 15000;
      pushFeed("🛡️ Bubbelsköld på!");
      beep(700, 0.25, "sine", 0.1);
      break;
    case "ghost":
      game.ghostUntil = now + 6000;
      pushFeed("👻 Fantomläge! Inget kan röra dig.");
      beep(250, 0.5, "sine", 0.1);
      break;
    case "magnet": {
      const rank = standings();
      const me = rank.findIndex((r) => r.id === playerId);
      const target = rank[me - 1];
      s.boost = Math.max(s.boost, target ? 3.2 : 2);
      pushFeed(target ? `🧲 Slipstream mot ${target.name}!` : "🧲 Megaboost!");
      beep(420, 0.4, "sawtooth", 0.1);
      break;
    }
    case "lightning":
      game.send("zap", { by: playerId });
      applyZap(playerId);
      beep(90, 0.7, "sawtooth", 0.14);
      break;
  }
}

export function Player({ localRef }: { localRef: React.MutableRefObject<{ x: number; y: number; z: number; ry: number }> }) {
  const group = useRef<THREE.Group>(null);
  const rig = useRef(newRig());
  const { camera } = useThree();
  const st = useRef({
    x: 0, z: 0, ry: 0, speed: 0, idx: N - 6, half: true,
    driftDir: 0, driftCharge: 0, driftHeld: false, hopT: 0, boost: 0,
    itemHeld: false, lastHit: 0, token: -1, lastBeep: 4, camYaw: 0,
    bumped: new Map<string, number>(),
  });

  const reset = () => {
    const g = gridSlot(game.slot);
    const s = st.current;
    Object.assign(s, { x: g.x, z: g.z, ry: g.ry, speed: 0, idx: g.idx, half: true, driftDir: 0, driftCharge: 0, boost: 0, camYaw: g.ry });
    game.lap = 0;
    game.progress = lapProgress(0, g.idx);
    const fx = g.x - Math.sin(g.ry) * CAM_DIST;
    const fz = g.z - Math.cos(g.ry) * CAM_DIST;
    camera.position.set(fx, CAM_H + 1, fz);
  };

  useEffect(() => {
    reset();
    st.current.token = game.resetToken;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const s = st.current;
    if (s.token !== game.resetToken) {
      s.token = game.resetToken;
      s.lastBeep = 4;
      reset();
    }
    const now = performance.now();
    const k = game.keys;
    // A power-up question left unanswered for too long is a wrong answer.
    if (game.itemQuiz && now > game.itemQuiz.until) answerItemQuiz(-1, now);
    // The result screen must not open with a power-up question over it.
    if (game.phase === "finished" && game.itemQuiz) game.itemQuiz = null;

    if (game.phase === "countdown") {
      const left = Math.ceil((game.countdownEnd - now) / 1000);
      if (left !== s.lastBeep && left <= 3 && left >= 1) {
        s.lastBeep = left;
        beep(440, 0.18);
      }
      if (now >= game.countdownEnd) {
        game.phase = "racing";
        game.raceStart = now;
        beep(880, 0.4);
      }
    }
    const spinning = game.spinUntil > now;
    const rocket = game.rocketUntil > now;
    const star = game.starUntil > now;
    const zapped = game.zapUntil > now;
    const canDrive = (game.phase === "racing" || game.phase === "grid") && !spinning;
    const finished = game.phase === "finished";

    const up = canDrive && (k.has("ArrowUp") || k.has("KeyW"));
    const down = canDrive && (k.has("ArrowDown") || k.has("KeyS"));
    let steer = spinning ? 0 : (k.has("ArrowLeft") || k.has("KeyA") ? 1 : 0) - (k.has("ArrowRight") || k.has("KeyD") ? 1 : 0);
    const driftKey = canDrive && !rocket && (k.has("Space") || k.has("ShiftLeft"));
    const itemKey =
      game.phase === "racing" &&
      !spinning &&
      !game.itemQuiz &&
      (k.has("KeyE") || k.has("KeyX") || k.has("Enter"));

    const near = nearest(s.x, s.z, s.idx);
    const off = near.d > ROAD_W + 1.3;
    game.offroad = off;
    let max = (off && s.boost <= 0 && !star ? OFF_MAX : MAX) + (s.boost > 0 ? BOOST_ADD : 0);
    if (star) max += 6;
    if (game.ghostUntil > now) max += 4;
    if (zapped) max *= 0.62;
    // A wrong power-up answer is felt on the road, not just in the HUD.
    if (game.slowUntil > now) max *= 0.45;
    if (rocket) max = 48;

    if (rocket) {
      // Autopilot: steer toward the centre line ahead.
      const a = (near.i + 10) % N;
      const p = S(a);
      const want = Math.atan2(p.x - s.x, p.z - s.z);
      const d = Math.atan2(Math.sin(want - s.ry), Math.cos(want - s.ry));
      steer = Math.max(-1, Math.min(1, d * 3));
      s.speed += (max - s.speed) * (1 - Math.exp(-3 * dt));
    } else if (spinning) s.speed *= Math.exp(-3.5 * dt);
    else if (up) s.speed += ACCEL * dt * (s.speed < 8 ? 1.4 : 1);
    else if (down) s.speed -= (s.speed > 0 ? BRAKE : ACCEL * 0.6) * dt;
    else s.speed *= Math.exp(-(finished ? 1.5 : 0.9) * dt);
    if (s.boost > 0) {
      s.speed = Math.max(s.speed, max);
      s.boost -= dt;
    }
    if (s.speed > max) s.speed += (max - s.speed) * (1 - Math.exp(-3 * dt));
    s.speed = Math.max(s.speed, -9);

    if (driftKey && !s.driftHeld) {
      s.hopT = 0.28;
      if (steer !== 0 && s.speed > 10) s.driftDir = steer;
    }
    if (driftKey && s.driftDir === 0 && s.hopT > 0 && steer !== 0 && s.speed > 10) s.driftDir = steer;
    if (!driftKey && s.driftHeld && s.driftDir !== 0) {
      const lvl = s.driftCharge > 2.4 ? 2 : s.driftCharge > 1.1 ? 1 : 0;
      if (lvl) {
        s.boost = Math.max(s.boost, lvl === 2 ? 1.3 : 0.7);
        beep(lvl === 2 ? 660 : 520, 0.2, "sawtooth", 0.08);
      }
      s.driftDir = 0;
      s.driftCharge = 0;
    }
    if (s.speed < 6 || spinning) {
      s.driftDir = 0;
      s.driftCharge = 0;
    }
    s.driftHeld = driftKey;

    let turn: number;
    if (rocket) turn = steer * 3;
    else if (s.driftDir !== 0) {
      turn = s.driftDir * (0.75 + 0.55 * steer * s.driftDir) * TURN;
      s.driftCharge += dt * (0.8 + Math.max(0, steer * s.driftDir));
    } else {
      turn = steer * TURN * Math.min(1, Math.abs(s.speed) / 7) * Math.sign(s.speed || 1);
      turn *= 1 - Math.min(0.35, Math.abs(s.speed) / 90);
    }
    s.ry += turn * dt;
    {
      const ty = yawAt(s.idx);
      const diff = Math.atan2(Math.sin(s.ry - ty), Math.cos(s.ry - ty));
      const LIMIT = 1.4;
      if (Math.abs(diff) > LIMIT) s.ry = ty + Math.sign(diff) * LIMIT;
    }

    const moveYaw = s.ry - s.driftDir * DRIFT_SLIP;
    s.x += Math.sin(moveYaw) * s.speed * dt;
    s.z += Math.cos(moveYaw) * s.speed * dt;

    const n2 = nearest(s.x, s.z, near.i);
    const LIM = WALL - 0.9;
    if (n2.d > LIM) {
      const p = S(n2.i);
      const f = (LIM - 0.05) / n2.d;
      s.x = p.x + (s.x - p.x) * f;
      s.z = p.z + (s.z - p.z) * f;
      if (now - s.lastHit > 250 && !rocket) {
        s.speed *= 0.6;
        s.lastHit = now;
        beep(120, 0.12, "square", 0.08);
      }
      const ty = yawAt(n2.i);
      const d = Math.atan2(Math.sin(ty - s.ry), Math.cos(ty - s.ry));
      s.ry += d * (1 - Math.exp(-6 * dt));
    }

    // Bump other karts — with a Star or Rocket you knock them into a spin.
    const others: { id: string; x: number; z: number }[] = [...Array.from(game.remotes.values()), ...Array.from(game.bots.values())];
    for (const r of others) {
      const dx = s.x - r.x, dz = s.z - r.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01 && d < 2.2) {
        if (game.ghostUntil > now) continue;
        if (isInvincible(now)) {
          if ((s.bumped.get(r.id) ?? 0) < now) {
            s.bumped.set(r.id, now + 1500);
            const kind = rocket ? "a 🚀 Rocket" : "a ⭐ Star";
            game.send("hit", { target: r.id, kind, by: playerId });
            if (game.bots.has(r.id)) game.bots.get(r.id)!.spinUntil = now + 1300;
            beep(300, 0.15, "square", 0.1);
          }
          continue;
        }
        const push = (2.2 - d) * 0.5;
        s.x += (dx / d) * push;
        s.z += (dz / d) * push;
        s.speed *= 0.97;
      }
    }

    for (const b of BOOST_PADS) {
      if ((b.pos.x - s.x) ** 2 + (b.pos.z - s.z) ** 2 < 6) {
        if (s.boost < 0.5) beep(700, 0.12, "triangle", 0.08);
        s.boost = Math.max(s.boost, 1.1);
      }
    }
    for (const b of ITEM_BOXES) {
      if (b.cooldown > now) continue;
      if ((b.pos.x - s.x) ** 2 + (b.pos.z - s.z) ** 2 < 3.6) {
        b.cooldown = now + (b.golden ? 25000 : 8000);
        if (!game.item && game.phase !== "finished") {
          const rank = standings();
          const place = Math.max(0, rank.findIndex((r) => r.id === playerId));
          const it = rollItem(b.golden, place, rank.length);
          game.item = it;
          game.itemUses = ITEMS[it].uses;
          game.rolling = now + 900;
          // You do not get to use it until you answer for it.
          startItemQuiz(it, now);
          if (b.golden) pushFeed(`✨ Gyllene låda! Du fick ${ITEMS[it].emoji} ${ITEMS[it].name}`);
          beep(b.golden ? 1320 : 990, 0.12, "square", 0.08);
        }
      }
    }
    // Bananas
    for (const h of Array.from(game.hazards.values())) {
      if (h.by === playerId && now - h.at < 1500) continue;
      if ((h.x - s.x) ** 2 + (h.z - s.z) ** 2 < 2.6) {
        game.hazards.delete(h.id);
        game.send("clear", { id: h.id });
        if (!isInvincible(now)) {
          if (game.shieldUntil > now) {
            game.shieldUntil = 0;
            pushFeed("🛡️ Skölden räddade dig från en banan!");
          } else {
            game.spinUntil = now + 1200;
            pushFeed("🍌 Du slant på en banan!");
            beep(150, 0.3, "triangle", 0.1);
          }
        }
      }
    }
    // Use item (golden mushroom = unlimited boosts while active)
    const pressed = itemKey && !s.itemHeld;
    if (pressed && game.goldenUntil > now) {
      s.boost = Math.max(s.boost, 1.2);
      beep(380, 0.2, "sawtooth", 0.08);
    } else if (pressed && game.item && game.rolling <= now) useItem(s, now);
    s.itemHeld = itemKey;

    const prev = s.idx;
    s.idx = n2.i;
    if (s.idx > N * 0.45 && s.idx < N * 0.6) s.half = true;
    if (prev > N * 0.8 && s.idx < N * 0.2 && s.half && game.phase !== "finished") {
      s.half = false;
      game.lap += 1;
      if (game.lap > 1 && game.lap <= LAPS) {
        beep(760, 0.15, "triangle");
        if (game.lap === LAPS) pushFeed("🏁 Sista varvet!");
      }
      if (game.lap > LAPS && game.phase === "racing") {
        game.phase = "finished";
        game.finishTime = Math.round(now - game.raceStart);
        beep(1046, 0.6, "triangle", 0.12);
      }
    } else if (prev < N * 0.2 && s.idx > N * 0.8) {
      game.lap = Math.max(0, game.lap - 1);
      s.half = true;
    }
    game.progress = lapProgress(game.lap, s.idx);
    game.speed = s.speed;
    game.boost = s.boost;
    game.x = s.x;
    game.z = s.z;
    game.driftLevel = s.driftDir ? (s.driftCharge > 2.4 ? 2 : s.driftCharge > 1.1 ? 1 : 0) : 0;

    s.hopT = Math.max(0, s.hopT - dt);
    const hop = s.hopT > 0 ? Math.sin((s.hopT / 0.28) * Math.PI) * 0.6 : 0;

    const g = group.current;
    if (g) {
      g.position.set(s.x, rocket ? 0.6 : 0, s.z);
      g.rotation.y = s.ry;
    }
    const r = rig.current;
    r.speed = s.speed;
    r.steer += (steer - r.steer) * (1 - Math.exp(-10 * dt));
    r.drift += (s.driftDir - r.drift) * (1 - Math.exp(-10 * dt));
    r.driftLevel = game.driftLevel;
    r.boost = s.boost;
    r.hop = hop;
    r.fx = localFx(now);
    localRef.current.x = s.x;
    localRef.current.z = s.z;
    localRef.current.y = hop;
    localRef.current.ry = s.ry;

    let dy = s.ry - s.camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    s.camYaw += dy * (1 - Math.exp(-4.5 * dt));
    const back = s.speed < -2 ? -1 : 1;
    tmp.set(s.x - Math.sin(s.camYaw) * CAM_DIST * back, CAM_H, s.z - Math.cos(s.camYaw) * CAM_DIST * back);
    camera.position.lerp(tmp, 1 - Math.exp(-8 * dt));
    look.set(s.x + Math.sin(s.ry) * 3, 1.2, s.z + Math.cos(s.ry) * 3);
    camera.lookAt(look);
    const cam = camera as THREE.PerspectiveCamera;
    const fov = 62 + Math.min(1, Math.abs(s.speed) / MAX) * 8 + (s.boost > 0 || rocket ? 10 : 0);
    cam.fov += (fov - cam.fov) * (1 - Math.exp(-5 * dt));
    cam.updateProjectionMatrix();

    setEngine(Math.min(1, Math.abs(s.speed) / (MAX + BOOST_ADD)), s.boost > 0 || rocket);
  });

  return (
    <group ref={group}>
      <KartModel kind={game.kart} color={game.color} rig={rig} />
    </group>
  );
}
