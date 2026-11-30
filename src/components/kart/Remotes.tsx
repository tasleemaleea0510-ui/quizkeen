import { Suspense, useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { KartModel, newRig } from "./KartModel";
import { game } from "./store";

type Entry = { id: string; name: string; kart: string; color: string; bot: boolean; local: boolean };

function RemoteKart({ id, name, kart, color, bot, local }: Entry) {
  const g = useRef<THREE.Group>(null);
  const rig = useRef(newRig());
  const lastPos = useRef(new THREE.Vector3());
  const lastRy = useRef(0);
  const target = useRef(new THREE.Vector3());

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const grp = g.current;
    if (!grp) return;
    const r = rig.current;
    if (local) {
      // Host-simulated bot: exact position every frame.
      const b = game.bots.get(id);
      if (!b) return void (grp.visible = false);
      grp.visible = true;
      grp.position.set(b.x, 0, b.z);
      grp.rotation.y = b.ry;
      const now = performance.now();
      r.speed = b.speed;
      r.fx = (b.spinUntil > now ? 1 : 0) | (b.zapUntil > now ? 16 : 0) | (b.boostUntil > now ? 32 : 0);
      return;
    }
    const s = game.remotes.get(id);
    if (!s) return void (grp.visible = false);
    grp.visible = true;
    target.current.set(s.x, 0, s.z);
    const t = 1 - Math.exp(-9 * dt);
    if (grp.position.distanceTo(target.current) > 10) grp.position.copy(target.current);
    else grp.position.lerp(target.current, t);
    const dy = s.ry - grp.rotation.y;
    grp.rotation.y += Math.atan2(Math.sin(dy), Math.cos(dy)) * t;

    const moved = grp.position.distanceTo(lastPos.current);
    lastPos.current.copy(grp.position);
    const sp = moved / Math.max(dt, 1e-3);
    r.speed += (sp - r.speed) * (1 - Math.exp(-6 * dt));
    let yawRate = grp.rotation.y - lastRy.current;
    yawRate = Math.atan2(Math.sin(yawRate), Math.cos(yawRate)) / Math.max(dt, 1e-3);
    lastRy.current = grp.rotation.y;
    r.steer += (THREE.MathUtils.clamp(yawRate / 2, -1, 1) - r.steer) * (1 - Math.exp(-6 * dt));
    r.hop = s.y;
    r.fx = s.fx ?? 0;
  });

  return (
    <group ref={g} visible={false}>
      <Suspense fallback={null}>
        <KartModel kind={kart} color={color} rig={rig} />
      </Suspense>
      {!bot && (
        <Html position={[0, 2.6, 0]} center distanceFactor={14} zIndexRange={[5, 0]}>
          <div className="kart-tag">{name}</div>
        </Html>
      )}
    </group>
  );
}

function snapshot(): Entry[] {
  const out: Entry[] = [];
  for (const r of Array.from(game.remotes.values()))
    out.push({ id: r.id, name: r.name, kart: r.kart, color: r.color, bot: !!r.bot, local: false });
  for (const b of Array.from(game.bots.values()))
    out.push({ id: b.id, name: b.name, kart: b.kart, color: b.color, bot: true, local: true });
  return out;
}

export function Remotes() {
  const [list, setList] = useState<Entry[]>([]);
  useEffect(() => {
    const iv = setInterval(() => {
      const next = snapshot();
      const key = next.map((r) => r.id + r.kart + r.color + r.name).join();
      setList((l) => (l.map((r) => r.id + r.kart + r.color + r.name).join() === key ? l : next));
    }, 400);
    return () => clearInterval(iv);
  }, []);
  return (
    <>
      {list.map((r) => (
        <RemoteKart key={r.id} {...r} />
      ))}
    </>
  );
}
