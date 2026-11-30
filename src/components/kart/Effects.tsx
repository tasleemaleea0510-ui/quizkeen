import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { game, hitBot, hitLocal, playerId, type Shot } from "./store";

function targetPos(id: string): { x: number; z: number } | null {
  if (id === playerId) return { x: game.x, z: game.z };
  const b = game.bots.get(id);
  if (b) return b;
  const r = game.remotes.get(id);
  return r ?? null;
}

function ShotMesh({ shot }: { shot: Shot }) {
  const g = useRef<THREE.Group>(null);
  const boom = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const now = performance.now();
    const k = Math.min(1, (now - shot.start) / shot.dur);
    const tp = targetPos(shot.target) ?? { x: shot.fx, z: shot.fz };
    const ease = k * k * (3 - 2 * k);
    const x = shot.fx + (tp.x - shot.fx) * ease;
    const z = shot.fz + (tp.z - shot.fz) * ease;
    const h = shot.kind === "blue" ? Math.sin(k * Math.PI) * 30 + 1 : 1 + Math.sin(k * Math.PI) * 1.5;
    if (g.current) {
      g.current.position.set(x, h, z);
      g.current.rotation.y += 0.3;
      g.current.visible = k < 1;
    }
    if (boom.current) {
      const t = (now - shot.start - shot.dur) / 500;
      boom.current.visible = t > 0 && t < 1;
      boom.current.position.set(tp.x, 1, tp.z);
      boom.current.scale.setScalar(1 + t * (shot.kind === "blue" ? 9 : 4));
      (boom.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - t);
    }
  });
  const col = shot.kind === "blue" ? "#3a7bff" : "#ff2f2f";
  return (
    <>
      <group ref={g}>
        <mesh>
          <sphereGeometry args={[shot.kind === "blue" ? 0.9 : 0.55, 16, 12]} />
          <meshStandardMaterial color={col} emissive={col} emissiveIntensity={1.2} />
        </mesh>
        {shot.kind === "blue" && (
          <mesh scale={1.5}>
            <octahedronGeometry args={[0.9, 0]} />
            <meshBasicMaterial color="#ffffff" wireframe />
          </mesh>
        )}
        <pointLight color={col} intensity={8} distance={8} />
      </group>
      <mesh ref={boom} visible={false}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshBasicMaterial color={shot.kind === "blue" ? "#7ad3ff" : "#ffb02e"} transparent depthWrite={false} />
      </mesh>
    </>
  );
}

function Banana({ x, z }: { x: number; z: number }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) g.current.rotation.y = clock.elapsedTime * 1.5;
  });
  return (
    <group ref={g} position={[x, 0.45, z]}>
      <mesh rotation-z={Math.PI / 2}>
        <torusGeometry args={[0.5, 0.18, 8, 16, Math.PI * 0.9]} />
        <meshStandardMaterial color="#ffd23b" emissive="#7a5a00" emissiveIntensity={0.4} roughness={0.4} />
      </mesh>
    </group>
  );
}

/** Renders items in flight + dropped bananas, and resolves shell landings. */
export function Effects() {
  const [, force] = useState(0);
  const key = useRef("");
  useEffect(() => {
    const iv = setInterval(() => {
      const k = game.shots.map((s) => s.id).join() + "|" + Array.from(game.hazards.keys()).join();
      if (k !== key.current) {
        key.current = k;
        force((n) => n + 1);
      }
    }, 120);
    return () => clearInterval(iv);
  }, []);

  useFrame(() => {
    const now = performance.now();
    for (const s of game.shots) {
      if (!s.landed && now - s.start >= s.dur) {
        s.landed = true;
        const kind = s.kind === "blue" ? "a 💙 Sky Shell" : "a 🔴 shell";
        if (s.target === playerId) hitLocal(kind, s.by);
        else if (game.bots.has(s.target)) hitBot(s.target);
      }
    }
    game.shots = game.shots.filter((s) => now - s.start < s.dur + 600);
    for (const h of Array.from(game.hazards.values())) if (now - h.at > 60000) game.hazards.delete(h.id);
  });

  return (
    <>
      {game.shots.map((s) => (
        <ShotMesh key={s.id} shot={s} />
      ))}
      {Array.from(game.hazards.values()).map((h) => (
        <Banana key={h.id} x={h.x} z={h.z} />
      ))}
    </>
  );
}
