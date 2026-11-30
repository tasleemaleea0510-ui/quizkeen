import * as THREE from "three";
import { MAPS, type MapDef } from "./maps";

/**
 * The currently loaded track. Values are `let` exports (live bindings), rebuilt by
 * loadTrack(). Every 3D component that reads them is remounted when the room changes.
 */
export const N = 800;
export const ROAD_W = 8; // half width
/** Distance from centre line to the barrier wall. */
export const WALL = ROAD_W + 4.5;

export let map: MapDef = MAPS[0]!;
export let LAPS = 3;
export let curve: THREE.CatmullRomCurve3;
export let samples: THREE.Vector3[] = [];
export let tangents: THREE.Vector3[] = [];
export let trackLength = 0;
/** Centre and radius of the track's bounding circle (for scenery placement). */
export let CENTER = new THREE.Vector3();
export let RADIUS = 150;

export type ItemBox = { pos: THREE.Vector3; golden: boolean; cooldown: number };
export let ITEM_BOXES: ItemBox[] = [];
export let BOOST_PADS: { pos: THREE.Vector3; ry: number }[] = [];

export const S = (i: number) => samples[((i % N) + N) % N]!;
export const T = (i: number) => tangents[((i % N) + N) % N]!;
/** Track heading (yaw) at sample i. */
export const yawAt = (i: number) => Math.atan2(T(i).x, T(i).z);

/** Left-pointing unit vector at sample i. */
export function leftAt(i: number) {
  const t = T(i);
  return new THREE.Vector3(t.z, 0, -t.x).normalize();
}

export function loadTrack(m: MapDef) {
  map = m;
  LAPS = m.laps;
  curve = new THREE.CatmullRomCurve3(
    m.points.map(([x, z]) => new THREE.Vector3(x * m.scale, 0, z * m.scale)),
    true,
    "centripetal",
  );
  samples = curve.getSpacedPoints(N).slice(0, N);
  tangents = samples.map((_, i) => curve.getTangentAt(i / N));
  trackLength = curve.getLength();
  const box = new THREE.Box3().setFromPoints(samples);
  box.getCenter(CENTER);
  CENTER.y = 0;
  RADIUS = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + 30;

  // Regular item boxes: only two rows per lap (harder to find than before).
  ITEM_BOXES = [N * 0.2, N * 0.62].flatMap((i) =>
    [-5, 0, 5].map((o) => {
      const p = S(Math.round(i));
      const l = leftAt(Math.round(i));
      return { pos: new THREE.Vector3(p.x + l.x * o, 1.2, p.z + l.z * o), golden: false, cooldown: 0 };
    }),
  );
  // Golden mystery boxes: tucked against the wall, off the racing line. Rare, powerful.
  [N * 0.37, N * 0.84].forEach((i, n) => {
    const k = Math.round(i);
    const p = S(k);
    const l = leftAt(k);
    const o = (WALL - 1.8) * (n % 2 ? 1 : -1);
    ITEM_BOXES.push({ pos: new THREE.Vector3(p.x + l.x * o, 1.4, p.z + l.z * o), golden: true, cooldown: 0 });
  });
  BOOST_PADS = [0.08, 0.3, 0.55, 0.75, 0.92].map((f, n) => {
    const i = Math.round(f * N);
    const p = S(i);
    const l = leftAt(i);
    const o = n % 2 ? 3.5 : -3.5;
    const t = T(i);
    return { pos: new THREE.Vector3(p.x + l.x * o, 0.04, p.z + l.z * o), ry: Math.atan2(t.x, t.z) };
  });
}
loadTrack(MAPS[0]!);

/** Nearest sample index to (x,z). Windowed search around `hint` when given. */
export function nearest(x: number, z: number, hint = -1) {
  let best = 0;
  let bd = Infinity;
  const from = hint < 0 ? 0 : hint - 40;
  const to = hint < 0 ? N : hint + 40;
  for (let k = from; k < to; k++) {
    const i = ((k % N) + N) % N;
    const p = S(i);
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return { i: best, d: Math.sqrt(bd) };
}

export const MAX_RACERS = 80;
/** Grid spawn slot behind the start line: 4 karts per row, up to MAX_RACERS. */
export function gridSlot(slot: number) {
  const s = Math.min(slot, MAX_RACERS - 1);
  const row = Math.floor(s / 4);
  const col = (s % 4) - 1.5;
  const i = N - 6 - row * 5;
  const p = S(i);
  const l = leftAt(i);
  const t = T(i);
  return {
    x: p.x + l.x * col * 3.6,
    z: p.z + l.z * col * 3.6,
    ry: Math.atan2(t.x, t.z),
    idx: i,
  };
}

export function lapProgress(lap: number, idx: number) {
  return lap + idx / N;
}
