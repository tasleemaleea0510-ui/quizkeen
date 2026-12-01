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
  mushroom: { emoji: "🍄", name: "Turbosvamp", uses: 1, desc: "Snabb speedboost" },
  triple: { emoji: "🍄", name: "Trippelsvamp", uses: 3, desc: "Tre boostar" },
  banana: { emoji: "🍌", name: "Banan", uses: 1, desc: "Släpp bakom dig — rivaler snurrar" },
  redshell: { emoji: "🔴", name: "Jägarskal", uses: 1, desc: "Jagar föraren precis framför dig" },
  shield: { emoji: "🛡️", name: "Bubbelsköld", uses: 1, desc: "Blockerar nästa träff" },
  star: { emoji: "⭐", name: "Superstjärna", uses: 1, legendary: true, desc: "Odödlig + snabbare; knuffar bort karts" },
  lightning: { emoji: "⚡", name: "Åskvigg", uses: 1, legendary: true, desc: "Krymper och saktar ner alla rivaler" },
  rocket: { emoji: "🚀", name: "Raketfärd", uses: 1, legendary: true, desc: "Autopilot i megafart, krossar allt i vägen" },
  blueshell: { emoji: "💙", name: "Himmelsskal", uses: 1, legendary: true, desc: "Flyger rakt till 1:a plats" },
  ghost: { emoji: "👻", name: "Fantom", uses: 1, legendary: true, desc: "Bli spöklik: gå genom karts, immun och snabbare" },
  magnet: { emoji: "🧲", name: "Slipstreammagnet", uses: 1, legendary: true, desc: "Drar dig mot föraren framför" },
  golden: { emoji: "👑", name: "Gyllene svampen", uses: 1, legendary: true, desc: "Oändliga boostar i 7 sekunder" },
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
