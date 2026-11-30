/** Special items. Normal boxes give mostly small items; golden boxes give legendary ones. */
export type ItemId =
  | "mushroom"
  | "triple"
  | "banana"
  | "redshell"
  | "star"
  | "lightning"
  | "rocket"
  | "shield"
  | "blueshell"
  | "golden"
  | "ghost"
  | "magnet";

export const ITEMS: Record<ItemId, { emoji: string; name: string; uses: number; legendary?: boolean; desc: string }> = {
  mushroom: { emoji: "🍄", name: "Turbo Mushroom", uses: 1, desc: "Quick speed boost" },
  triple: { emoji: "🍄", name: "Triple Mushroom", uses: 3, desc: "Three boosts" },
  banana: { emoji: "🍌", name: "Banana", uses: 1, desc: "Drop behind you — racers spin out" },
  redshell: { emoji: "🔴", name: "Homing Shell", uses: 1, desc: "Hunts the racer right ahead of you" },
  shield: { emoji: "🛡️", name: "Bubble Shield", uses: 1, desc: "Blocks the next hit" },
  star: { emoji: "⭐", name: "Super Star", uses: 1, legendary: true, desc: "Invincible + faster; bump karts away" },
  lightning: { emoji: "⚡", name: "Thunderbolt", uses: 1, legendary: true, desc: "Shrinks and slows every rival" },
  rocket: { emoji: "🚀", name: "Rocket Ride", uses: 1, legendary: true, desc: "Autopilot at mega speed, smash through karts" },
  blueshell: { emoji: "💙", name: "Sky Shell", uses: 1, legendary: true, desc: "Flies straight to 1st place" },
  ghost: { emoji: "👻", name: "Phantom", uses: 1, legendary: true, desc: "Turn ghostly: pass through karts, immune to hits, faster" },
  magnet: { emoji: "🧲", name: "Slipstream Magnet", uses: 1, legendary: true, desc: "Rockets you toward the racer ahead" },
  golden: { emoji: "👑", name: "Golden Mushroom", uses: 1, legendary: true, desc: "Unlimited boosts for 7 seconds" },
};

type W = [ItemId, number][];
const FRONT: W = [["banana", 5], ["mushroom", 3], ["shield", 2], ["redshell", 1]];
const MID: W = [["mushroom", 3], ["redshell", 3], ["banana", 2], ["triple", 2], ["shield", 1]];
const BACK: W = [["triple", 4], ["redshell", 3], ["mushroom", 2], ["star", 1], ["lightning", 0.5]];
const GOLD_FRONT: W = [["golden", 3], ["star", 3], ["ghost", 2], ["shield", 2], ["rocket", 1]];
const GOLD_BACK: W = [["rocket", 3], ["star", 3], ["lightning", 2], ["blueshell", 2], ["golden", 2], ["magnet", 2], ["ghost", 1]];

function pick(w: W, rnd: () => number) {
  const total = w.reduce((a, [, n]) => a + n, 0);
  let r = rnd() * total;
  for (const [id, n] of w) {
    r -= n;
    if (r <= 0) return id;
  }
  return w[0]![0];
}

/**
 * Roll an item. `place` is 0-based race position, `count` racers in total.
 * Racers further back get better items, like in classic kart games.
 */
export function rollItem(golden: boolean, place: number, count: number, rnd: () => number = Math.random): ItemId {
  const f = count <= 1 ? 0.5 : place / (count - 1); // 0 = leader, 1 = last
  if (golden) return pick(f < 0.4 ? GOLD_FRONT : GOLD_BACK, rnd);
  if (count > 1 && place === 0) return pick(FRONT, rnd);
  return pick(f < 0.5 ? MID : BACK, rnd);
}
