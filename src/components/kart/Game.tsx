"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot, extend } from "@react-three/fiber";
import { Environment, Lightformer, Sky } from "@react-three/drei";
import * as THREE from "three";
import { Track } from "./TrackMesh";
import { Player } from "./Player";
import { Remotes } from "./Remotes";
import { Net } from "./Net";
import { Hud } from "./Hud";
import { game } from "./store";
import { initAudio } from "./audio";
import { Bots } from "./Bots";
import { Effects } from "./Effects";
import { loadTrack } from "./track";
import { mapFromCode } from "./maps";

// The scene tree, unchanged from the standalone game. It is rendered into the
// canvas by the effect below rather than by <Canvas>, for the reason given there.
function Scene({ room, localRef }: { room: string; localRef: React.MutableRefObject<{ x: number; y: number; z: number; ry: number }> }) {
  const th = mapFromCode(room).theme;
  return (
    <>
      <fog attach="fog" args={[th.fog, th.fogNear, th.fogFar]} />
      {th.night ? <color attach="background" args={[th.fog]} /> : <Sky sunPosition={th.sun} turbidity={2} rayleigh={0.5} mieCoefficient={0.003} />}
      <hemisphereLight args={th.hemi} />
      <directionalLight
        position={th.sun}
        color={th.sunColor}
        intensity={th.sunIntensity}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-200}
        shadow-camera-right={200}
        shadow-camera-top={200}
        shadow-camera-bottom={-200}
        shadow-camera-far={400}
        shadow-bias={-0.0005}
      />
      <Environment resolution={64}>
        <Lightformer intensity={2} position={[0, 5, 0]} scale={[10, 10, 1]} />
        <Lightformer intensity={1} color="#9cd3ff" position={[-5, 1, -1]} rotation-y={Math.PI / 2} scale={[20, 1, 1]} />
      </Environment>
      <Suspense fallback={null}>
        <Track />
        <Player localRef={localRef} />
        <Remotes />
        <Effects />
      </Suspense>
      <Net room={room} localRef={localRef} />
      <Bots />
    </>
  );
}

/**
 * The race screen.
 *
 * It lives in a portal on `<body>`, not in the page flow. The app's page
 * transition wrapper carries a transform, which turns any `fixed` descendant
 * into a box pinned to the wrapper — the race was a 100dvh page starting below
 * the 65 px header, so its bottom strip (speed readout, touch buttons) hung off
 * the viewport, and entering from a scrolled lobby cut off the top chips. A
 * portal out of the transformed ancestor is the structural fix: the race owns
 * the viewport, the header/footer/chat are not in it, and the body cannot scroll
 * underneath.
 *
 * Inside the portal, `<Canvas>` from R3F still never attaches its scene in this
 * app: its internal `useMeasure` reported a zero-size container, so the renderer
 * was never configured (the canvas stayed 300×150 and no HUD appeared). Building
 * the root by hand with `createRoot` removes that measurement step — the wrapper
 * is measured here, passed in as an explicit size, and kept in sync with a
 * ResizeObserver, which is all the Canvas wrapper did for us anyway.
 */
export function Game({ room }: { room: string }) {
  const localRef = useRef({ x: 0, y: 0, z: 0, ry: 0 });
  const wrapRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.Camera | null>(null);
  const [ready, setReady] = useState(false);
  // The race is client-only (`ssr: false` in KartApp), so body exists here.
  const [hostEl] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : document.body
  );
  // Load this room's map before any 3D child reads the track.
  const [m] = useState(() => {
    const def = mapFromCode(room);
    loadTrack(def);
    return def;
  });
  const th = m.theme;

  // Keep the page underneath still; the race is the screen while it is open.
  useEffect(() => {
    if (!hostEl) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [hostEl]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      initAudio();
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      game.keys.add(e.code);
    };
    const up = (e: KeyboardEvent) => game.keys.delete(e.code);
    const blur = () => game.keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    // A canvas per mount. React may run this effect twice (StrictMode in dev, or
    // a map switch), and R3F refuses to build a second root on a canvas that
    // already has one — the scene would render once and then freeze. A fresh
    // element each time keeps every root clean.
    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full";
    wrap.appendChild(canvas);

    // The declarative catalogue: without this every <mesh> is an unknown tag.
    extend(THREE);

    const size = () => ({
      width: Math.max(1, wrap.clientWidth),
      height: Math.max(1, wrap.clientHeight),
      top: 0,
      left: 0,
    });

    const root = createRoot(canvas);
    root.configure({
      shadows: true,
      dpr: [1, 2] as [number, number],
      gl: { toneMapping: THREE.NeutralToneMapping, toneMappingExposure: th.exposure },
      camera: { position: [0, 6, -10], fov: 62, near: 0.1, far: 700 },
      size: size(),
      onCreated: (state) => {
        cameraRef.current = state.camera;
        setReady(true);
      },
    });
    root.render(<Scene room={room} localRef={localRef} />);

    // Keep the camera's aspect in step with the box. R3F's own <Canvas> did this
    // from its measurement; a hand-built root has to say it out loud, or the view
    // is stretched on every screen that is not the one it was created on.
    const applySize = () => {
      const s = size();
      root.configure({ size: s });
      const cam = cameraRef.current;
      if (cam instanceof THREE.PerspectiveCamera) {
        cam.aspect = s.width / s.height;
        cam.updateProjectionMatrix();
      }
    };
    applySize();

    const ro = new ResizeObserver(applySize);
    ro.observe(wrap);

    return () => {
      ro.disconnect();
      root.unmount();
      canvas.remove();
    };
  }, [room, th.exposure]);

  if (!hostEl) return null;
  return createPortal(
    <div className="kart-root fixed inset-0 z-[100] overflow-hidden" style={{ background: "#0b1020" }}>
      <div ref={wrapRef} className="absolute inset-0" />
      {ready && <Hud room={room} mapName={`${m.emoji} ${m.name}`} mapId={m.id} />}
    </div>,
    hostEl
  );
}
