import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { FX } from "./store";

export type Rig = {
  speed: number; // m/s signed
  steer: number; // -1..1 (left positive)
  drift: number; // -1,0,1
  driftLevel: number; // 0 none, 1 blue, 2 orange
  boost: number; // seconds remaining
  hop: number; // 0..1 hop height
  fx: number; // status flags (FX)
};

export const newRig = (): Rig => ({ speed: 0, steer: 0, drift: 0, driftLevel: 0, boost: 0, hop: 0, fx: 0 });

const SPARK_COLORS = ["#ffffff", "#5ad1ff", "#ff9a2e"];

/** Recolours the saturated parts of the kart body texture with any colour, keeping greys and shading. */
function tintMaterial(src: THREE.Material, color: string) {
  const m = (src as THREE.MeshStandardMaterial).clone();
  const uTint = { value: new THREE.Color(color) };
  m.onBeforeCompile = (shader) => {
    shader.uniforms["uTint"] = uTint;
    shader.fragmentShader = "uniform vec3 uTint;\n" + shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      float kMx = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b);
      float kMn = min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
      float kLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      float kAmt = max(smoothstep(0.06, 0.25, kMx - kMn), smoothstep(0.18, 0.4, kLum)) * 0.92;
      diffuseColor.rgb = mix(diffuseColor.rgb, uTint * (0.3 + kLum * 0.9), kAmt);`,
    );
  };
  m.customProgramCacheKey = () => "kart-tint-2";
  return { m, uTint };
}

const KART_IDS = ["oobi", "oodi", "ooli", "oopi", "oozi"];

export function KartModel({ kind, color, rig }: { kind: string; color: string; rig: React.MutableRefObject<Rig> }) {
  // A stale id in storage or one bad packet from another client used to request
  // a 404 GLB, which throws inside drei's loader and blanks the whole canvas.
  const safeKind = KART_IDS.includes(kind) ? kind : "oobi";
  const safeColor = /^#[0-9a-f]{6}$/i.test(color) ? color : "#ff3b3b";
  const { scene } = useGLTF(`/kart/models/kart-${safeKind}.glb`);
  const { obj, tint } = useMemo(() => {
    const c = scene.clone(true);
    let tint: { value: THREE.Color } | null = null;
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      let a: THREE.Object3D | null = m, skip = false;
      while (a) { if (/^wheel|^character/.test(a.name)) skip = true; a = a.parent; }
      if (!skip && !Array.isArray(m.material)) {
        const t = tintMaterial(m.material, safeColor);
        m.material = t.m;
        tint = t.uTint;
      }
    });
    return { obj: c, tint: tint as { value: THREE.Color } | null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // Colour changes are applied by the effect below; they must not clone the
    // whole scene and recompile every tinted material.
  }, [scene, safeKind]);
  useEffect(() => {
    tint?.value.set(safeColor);
  }, [tint, safeColor]);

  const parts = useMemo(() => {
    const get = (n: string) => obj.getObjectByName(n) ?? null;
    const w = [get("wheel-front-left"), get("wheel-front-right"), get("wheel-back-left"), get("wheel-back-right")];
    w.forEach((o) => o && (o.rotation.order = "YXZ"));
    return { wheels: w, character: get("character") };
  }, [obj]);

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const flame = useRef<THREE.Group>(null);
  const sparkL = useRef<THREE.Mesh>(null);
  const sparkR = useRef<THREE.Mesh>(null);
  const aura = useRef<THREE.Mesh>(null);
  const bubble = useRef<THREE.Mesh>(null);
  const spin = useRef(0);
  const spinOut = useRef(0);
  const shrink = useRef(1);
  const steerVis = useRef(0);
  const lean = useRef(0);
  const pitch = useRef(0);
  const lastSpeed = useRef(0);

  useFrame(({ clock }, raw) => {
    const dt = Math.min(raw, 0.05);
    const r = rig.current;
    const t = clock.elapsedTime;
    const sp01 = Math.min(1, Math.abs(r.speed) / 28);

    spin.current += (r.speed * dt) / 0.21;
    const k = 1 - Math.exp(-12 * dt);
    steerVis.current += (r.steer * 0.45 - steerVis.current) * k;
    parts.wheels.forEach((w, i) => {
      if (!w) return;
      w.rotation.x = spin.current;
      w.rotation.y = i < 2 ? steerVis.current : 0;
    });

    // Spin-out when hit
    if (r.fx & FX.spin) spinOut.current += dt * 14;
    else {
      const target = Math.round(spinOut.current / (Math.PI * 2)) * Math.PI * 2;
      spinOut.current += (target - spinOut.current) * (1 - Math.exp(-10 * dt));
    }
    // Shrink when zapped by lightning
    const sTarget = r.fx & FX.zap ? 0.55 : r.fx & FX.rocket ? 1.25 : 1;
    shrink.current += (sTarget - shrink.current) * (1 - Math.exp(-8 * dt));
    if (root.current) {
      root.current.rotation.y = spinOut.current;
      root.current.scale.setScalar(shrink.current);
    }

    const accel = (r.speed - lastSpeed.current) / Math.max(dt, 1e-3);
    lastSpeed.current = r.speed;
    const leanTarget = -r.steer * 0.07 * sp01 - r.drift * 0.1;
    lean.current += (leanTarget - lean.current) * (1 - Math.exp(-8 * dt));
    const pitchTarget = THREE.MathUtils.clamp(-accel * 0.004, -0.08, 0.08);
    pitch.current += (pitchTarget - pitch.current) * (1 - Math.exp(-6 * dt));
    if (body.current) {
      body.current.rotation.z = lean.current;
      body.current.rotation.x = pitch.current;
      body.current.rotation.y = r.drift * 0.32;
      const rumble = Math.sin(t * 38) * 0.012 * sp01 + Math.sin(t * 9) * 0.006;
      body.current.position.y = r.hop * 0.6 + rumble + (r.fx & FX.spin ? Math.abs(Math.sin(t * 9)) * 0.5 : 0);
      const squash = 1 - r.hop * 0.08;
      body.current.scale.set(1.6 / squash, 1.6 * squash, 1.6);
    }
    if (parts.character) {
      parts.character.rotation.z = -r.steer * 0.18 * sp01;
      parts.character.rotation.x = Math.sin(t * 6) * 0.03 * sp01;
    }

    const showSpark = r.drift !== 0 && r.speed > 5;
    [sparkL.current, sparkR.current].forEach((s, i) => {
      if (!s) return;
      s.visible = showSpark;
      if (!showSpark) return;
      const m = s.material as THREE.MeshBasicMaterial;
      m.color.set(SPARK_COLORS[r.driftLevel] ?? "#ffffff");
      const f = 0.6 + Math.abs(Math.sin(t * 40 + i * 2)) * 0.7 + r.driftLevel * 0.3;
      s.scale.setScalar(f);
      s.rotation.z = t * 25 * (i ? 1 : -1);
    });

    if (flame.current) {
      const on = r.boost > 0 || (r.fx & (FX.boost | FX.rocket)) !== 0;
      flame.current.visible = on;
      if (on) {
        const big = r.fx & FX.rocket ? 2 : 1;
        const f = (0.8 + Math.sin(t * 60) * 0.25) * big;
        flame.current.scale.set(f, f, (1 + Math.sin(t * 45) * 0.4 + Math.min(r.boost, 1)) * big);
      }
    }
    if (aura.current) {
      const ghost = (r.fx & FX.ghost) !== 0;
      const on = (r.fx & FX.star) !== 0 || ghost;
      aura.current.visible = on;
      if (on) {
        const mat = aura.current.material as THREE.MeshBasicMaterial;
        if (ghost) mat.color.setHSL(0.6, 0.4, 0.75 + Math.sin(t * 6) * 0.1);
        else mat.color.setHSL((t * 1.5) % 1, 1, 0.6);
        aura.current.scale.setScalar(1 + Math.sin(t * 20) * 0.06);
      }
    }
    if (bubble.current) {
      bubble.current.visible = (r.fx & FX.shield) !== 0;
      bubble.current.rotation.y = t;
    }
  });

  return (
    <group ref={root}>
      <group ref={body} scale={1.6}>
        <primitive object={obj} />
        <group ref={flame} position={[0, 0.35, -0.68]} visible={false}>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0, -0.25]}>
            <coneGeometry args={[0.16, 0.6, 10]} />
            <meshBasicMaterial color="#ffb02e" transparent opacity={0.9} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0, -0.18]}>
            <coneGeometry args={[0.09, 0.4, 10]} />
            <meshBasicMaterial color="#fff6c2" />
          </mesh>
        </group>
      </group>
      <mesh ref={aura} position={[0, 0.8, 0]} visible={false}>
        <sphereGeometry args={[1.7, 20, 14]} />
        <meshBasicMaterial transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={bubble} position={[0, 0.8, 0]} visible={false}>
        <icosahedronGeometry args={[1.8, 2]} />
        <meshBasicMaterial color="#7ad3ff" transparent opacity={0.28} wireframe />
      </mesh>
      <mesh ref={sparkL} position={[0.5, 0.2, -0.6]} visible={false}>
        <octahedronGeometry args={[0.18, 0]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <mesh ref={sparkR} position={[-0.5, 0.2, -0.6]} visible={false}>
        <octahedronGeometry args={[0.18, 0]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </group>
  );
}

["oobi", "oodi", "ooli", "oopi", "oozi"].forEach((k) => useGLTF.preload(`/kart/models/kart-${k}.glb`));
