/** Every Keen Race map. The room code's last character picks the map, so joiners always load the host's track. */
export type TreeKind = "round" | "pine" | "cactus" | "palm" | "crystal" | "dead" | "candy" | "none";

export type MapTheme = {
  night: boolean;
  fog: string;
  fogNear: number;
  fogFar: number;
  sun: [number, number, number];
  hemi: [string, string, number];
  sunColor: string;
  sunIntensity: number;
  exposure: number;
  ground: string | null; // null = floating track over a cloud sea
  groundSpecks: string[];
  road: string;
  roadSpecks: string[];
  line: string;
  curb: [string, string];
  wall: [string, string, string, string];
  trees: TreeKind;
  treeTrunk: string;
  leafHue: number;
  leafSat: number;
  mountains: [string, string, string]; // two body colours + cap
  decor: string[]; // balloon/flag colours
  clouds: string;
};

export type MapDef = {
  id: string;
  name: string;
  emoji: string;
  blurb: string;
  laps: number;
  scale: number;
  points: [number, number][];
  theme: MapTheme;
};

const radial = (n: number, f: (a: number) => number): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = f(a);
    return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
  });

const DAY: MapTheme = {
  night: false,
  fog: "#a9dcff",
  fogNear: 110,
  fogFar: 380,
  sun: [80, 60, 40],
  hemi: ["#e6f6ff", "#5fd14a", 0.9],
  sunColor: "#ffffff",
  sunIntensity: 2.2,
  exposure: 1.15,
  ground: "#5fd14a",
  groundSpecks: ["#4fc13d", "#78e05c", "#52b83e", "#8eea6e", "#f7f08a"],
  road: "#52566a",
  roadSpecks: ["#464a5c", "#61667a", "#4b4f62"],
  line: "#f4f1e6",
  curb: ["#ff3b3b", "#f7f4ee"],
  wall: ["#ff3b3b", "#ffffff", "#2f7bff", "#ffffff"],
  trees: "round",
  treeTrunk: "#7a4b2a",
  leafHue: 0.28,
  leafSat: 0.55,
  mountains: ["#4fae6a", "#3f9a73", "#ffffff"],
  decor: ["#ff3b3b", "#ffd23b", "#2f7bff", "#3bd16f", "#ff7ad9", "#ff9a2e"],
  clouds: "#ffffff",
};

const t = (o: Partial<MapTheme>): MapTheme => ({ ...DAY, ...o });

export const MAPS: MapDef[] = [
  {
    id: "sunny",
    name: "Sunny Circuit",
    emoji: "🌞",
    blurb: "The classic. Green hills, big balloons, easy curves.",
    laps: 3,
    scale: 1.4,
    points: [[0, 0], [60, 0], [100, 20], [110, 60], [80, 90], [40, 80], [20, 110], [-30, 120], [-70, 90], [-60, 40], [-95, 10], [-70, -35], [-25, -25]],
    theme: DAY,
  },
  {
    id: "desert",
    name: "Desert Mirage",
    emoji: "🏜️",
    blurb: "Sizzling dunes, cactus alleys and a long top-speed straight.",
    laps: 3,
    scale: 1.4,
    points: [[0, 0], [80, -10], [140, 10], [160, 60], [130, 110], [70, 120], [30, 90], [-10, 120], [-70, 110], [-100, 60], [-80, 10], [-40, -10]],
    theme: t({
      fog: "#f6d9a8", hemi: ["#fff1d6", "#e0a85a", 0.9], sunColor: "#fff0c8", ground: "#e8b96a",
      groundSpecks: ["#d9a75a", "#f2c983", "#c99550", "#f7dca0"], road: "#7a6352", roadSpecks: ["#6b5545", "#86705e"],
      curb: ["#ff7a1a", "#fff4dc"], wall: ["#ff7a1a", "#fff4dc", "#2bb3a3", "#fff4dc"], trees: "cactus", leafHue: 0.3, leafSat: 0.45,
      mountains: ["#d08a4a", "#b8743a", "#f3c27a"], decor: ["#ff7a1a", "#2bb3a3", "#ffd23b", "#e8402f"],
    }),
  },
  {
    id: "frost",
    name: "Frost Peak",
    emoji: "❄️",
    blurb: "Snowy pines and twisty mountain switchbacks.",
    laps: 3,
    scale: 1.4,
    points: [[0, 0], [50, -20], [100, 0], [120, 50], [90, 85], [50, 65], [20, 95], [40, 135], [0, 165], [-50, 145], [-75, 95], [-40, 60], [-75, 20], [-40, -12]],
    theme: t({
      fog: "#dceeff", fogNear: 80, fogFar: 320, hemi: ["#f2f8ff", "#cfe4f5", 1], sunColor: "#eef6ff", ground: "#eef5fb",
      groundSpecks: ["#dbe8f3", "#ffffff", "#cfdeea"], road: "#5d6678", roadSpecks: ["#535b6c", "#6a7386", "#e7eef5"],
      curb: ["#2f7bff", "#ffffff"], wall: ["#2f7bff", "#ffffff", "#7ad3ff", "#ffffff"], trees: "pine", leafHue: 0.42, leafSat: 0.35,
      mountains: ["#9db4cc", "#8aa3bd", "#ffffff"], decor: ["#2f7bff", "#7ad3ff", "#ffffff", "#ff7ad9"],
    }),
  },
  {
    id: "volcano",
    name: "Volcano Run",
    emoji: "🌋",
    blurb: "Black rock, glowing lava and a red-hot sky. Don't slow down!",
    laps: 3,
    scale: 1.4,
    points: [[0, 0], [90, -30], [150, 0], [130, 60], [160, 110], [100, 140], [40, 110], [-20, 140], [-80, 110], [-60, 50], [-100, 10], [-50, -20]],
    theme: t({
      night: true, fog: "#3a1410", fogNear: 70, fogFar: 300, hemi: ["#ff9a6a", "#2a0d08", 0.7], sunColor: "#ff8a4a", sunIntensity: 1.8,
      exposure: 1.25, ground: "#2b1d1b", groundSpecks: ["#ff5a1a", "#3a2622", "#1f1412", "#ff9a2e"], road: "#3b3638",
      roadSpecks: ["#302b2d", "#47403f"], line: "#ffb02e", curb: ["#ff3b1a", "#1c1c1c"], wall: ["#ff3b1a", "#1c1c1c", "#ffb02e", "#1c1c1c"],
      trees: "dead", treeTrunk: "#2a1a14", leafHue: 0.03, leafSat: 0.9, mountains: ["#3a2420", "#2e1b18", "#ff5a1a"],
      decor: ["#ff3b1a", "#ffb02e", "#ff7a1a"], clouds: "#5a2a22",
    }),
  },
  {
    id: "neon",
    name: "Neon Night City",
    emoji: "🌃",
    blurb: "Sharp 90° city corners under glowing lights.",
    laps: 3,
    scale: 1.3,
    points: [[0, 0], [120, 0], [140, 20], [140, 80], [120, 100], [60, 100], [40, 120], [40, 160], [20, 180], [-60, 180], [-80, 160], [-80, 20], [-60, 0]],
    theme: t({
      night: true, fog: "#0b1030", fogNear: 90, fogFar: 340, hemi: ["#5ad1ff", "#1a0f3a", 0.8], sunColor: "#9cc8ff", sunIntensity: 1.2,
      exposure: 1.3, ground: "#141a3a", groundSpecks: ["#1d2550", "#0f1430", "#2b3570"], road: "#22263a", roadSpecks: ["#1b1f30", "#2c3148"],
      line: "#22e6ff", curb: ["#ff2fb3", "#22e6ff"], wall: ["#ff2fb3", "#151530", "#22e6ff", "#151530"], trees: "crystal", leafHue: 0.53,
      leafSat: 1, mountains: ["#1c2350", "#232b60", "#22e6ff"], decor: ["#ff2fb3", "#22e6ff", "#ffe02e", "#7aff6a"], clouds: "#2b2f60",
    }),
  },
  {
    id: "candy",
    name: "Candy Canyon",
    emoji: "🍭",
    blurb: "Sweet pink hills and lollipop trees on a wiggly road.",
    laps: 3,
    scale: 1.35,
    points: [[0, 0], [40, -30], [80, 0], [120, -30], [160, 0], [170, 60], [130, 95], [90, 70], [50, 100], [10, 80], [-30, 110], [-70, 80], [-60, 30], [-30, 10]],
    theme: t({
      fog: "#ffd9ee", hemi: ["#fff0f8", "#ff9ccf", 1], ground: "#ffb3d9", groundSpecks: ["#ff9ccf", "#ffd1e8", "#b6f0ff", "#fff59c"],
      road: "#8a5a7a", roadSpecks: ["#7a4d6b", "#9b6889"], line: "#ffffff", curb: ["#ff4fa3", "#ffffff"],
      wall: ["#ff4fa3", "#ffffff", "#5ad1ff", "#ffffff"], trees: "candy", leafHue: 0.92, leafSat: 0.8,
      mountains: ["#ff8ac4", "#c58aff", "#ffffff"], decor: ["#ff4fa3", "#5ad1ff", "#fff59c", "#a6ff8a"],
    }),
  },
  {
    id: "jungle",
    name: "Jungle Rush",
    emoji: "🌴",
    blurb: "Tight hairpins through a steamy rainforest.",
    laps: 3,
    scale: 1.35,
    points: [[0, 0], [100, 0], [160, 30], [150, 80], [90, 70], [40, 90], [60, 140], [120, 150], [100, 200], [20, 210], [-40, 170], [-50, 110], [-90, 70], [-70, 20]],
    theme: t({
      fog: "#b8e0b0", fogNear: 70, fogFar: 300, hemi: ["#eaffdf", "#2f8a3a", 0.9], ground: "#2f9a3a",
      groundSpecks: ["#278a32", "#3fb04a", "#1f7a2a", "#7a5a2a"], road: "#6a5040", roadSpecks: ["#5d4535", "#7a5d4a"],
      curb: ["#ffd23b", "#2a7a2a"], wall: ["#ffd23b", "#2a7a2a", "#ff7a1a", "#2a7a2a"], trees: "palm", leafHue: 0.3, leafSat: 0.7,
      mountains: ["#2f7a3a", "#256a30", "#5fae5a"], decor: ["#ffd23b", "#ff7a1a", "#e8402f", "#3bd16f"],
    }),
  },
  {
    id: "moon",
    name: "Moon Base",
    emoji: "🌙",
    blurb: "Silver craters, starry sky and a wavy orbital ring.",
    laps: 3,
    scale: 1.2,
    points: radial(16, (a) => 120 + 28 * Math.sin(3 * a)),
    theme: t({
      night: true, fog: "#05060f", fogNear: 120, fogFar: 420, hemi: ["#c8d6ff", "#2a2a3a", 0.8], sunColor: "#e6ecff", sunIntensity: 2,
      ground: "#8a8d99", groundSpecks: ["#7a7d88", "#9a9daa", "#6a6d78", "#b5b8c4"], road: "#2f3240", roadSpecks: ["#272a36", "#383b4a"],
      line: "#7ad3ff", curb: ["#ffffff", "#2f7bff"], wall: ["#ffffff", "#2f3240", "#7ad3ff", "#2f3240"], trees: "crystal", leafHue: 0.6,
      leafSat: 0.8, mountains: ["#6a6d78", "#5a5d68", "#c8ccd8"], decor: ["#7ad3ff", "#ffffff", "#ffd23b"], clouds: "#1a1c2a",
    }),
  },
  {
    id: "ocean",
    name: "Ocean Breeze",
    emoji: "🏖️",
    blurb: "Sandy beaches, palm trees and a sparkling sea.",
    laps: 3,
    scale: 1.4,
    points: [[0, 0], [70, -20], [140, -10], [180, 40], [170, 100], [120, 120], [80, 100], [40, 130], [-20, 140], [-80, 120], [-110, 70], [-90, 20], [-40, 10]],
    theme: t({
      fog: "#bfeaff", hemi: ["#f0fbff", "#f2d79a", 1], ground: "#f2d79a", groundSpecks: ["#e8c985", "#f8e6b8", "#ffffff", "#5ad1ff"],
      road: "#5a6070", roadSpecks: ["#4f5565", "#666c7c"], curb: ["#2bb3a3", "#ffffff"], wall: ["#2bb3a3", "#ffffff", "#ff7a6a", "#ffffff"],
      trees: "palm", leafHue: 0.32, leafSat: 0.65, mountains: ["#3aa3c8", "#2f8fb3", "#e6f8ff"],
      decor: ["#2bb3a3", "#ff7a6a", "#ffd23b", "#5ad1ff"],
    }),
  },
  {
    id: "haunted",
    name: "Haunted Hollow",
    emoji: "👻",
    blurb: "A spooky, twisty night ride past dead trees.",
    laps: 3,
    scale: 1.25,
    points: radial(18, (a) => 105 + 30 * Math.sin(2 * a) + 14 * Math.cos(5 * a)),
    theme: t({
      night: true, fog: "#1a1426", fogNear: 50, fogFar: 260, hemi: ["#9a8acf", "#1a1020", 0.7], sunColor: "#c8b8ff", sunIntensity: 1.3,
      exposure: 1.3, ground: "#2a2a30", groundSpecks: ["#3a3a42", "#22222a", "#4a3a5a", "#7aff6a"], road: "#33303c",
      roadSpecks: ["#2a2832", "#3d3a48"], line: "#7aff6a", curb: ["#ff7a1a", "#1a1a1a"], wall: ["#ff7a1a", "#1a1a1a", "#7aff6a", "#1a1a1a"],
      trees: "dead", treeTrunk: "#1f1a24", leafHue: 0.75, leafSat: 0.5, mountains: ["#2a2438", "#221d2e", "#5a4a7a"],
      decor: ["#ff7a1a", "#7aff6a", "#9a6aff"], clouds: "#3a3050",
    }),
  },
  {
    id: "rainbow",
    name: "Rainbow Skyway",
    emoji: "🌈",
    blurb: "A glowing rainbow road floating above the clouds. The ultimate race!",
    laps: 3,
    scale: 1.25,
    points: radial(20, (a) => 125 + 35 * Math.sin(4 * a)),
    theme: t({
      night: true, fog: "#120a2a", fogNear: 140, fogFar: 460, hemi: ["#ffffff", "#5a3aa0", 1], sunColor: "#ffffff", sunIntensity: 1.6,
      exposure: 1.3, ground: null, road: "#1a1530", roadSpecks: ["#221c3d", "#140f26"], line: "#ffffff",
      curb: ["#ff2f6a", "#ffe02e"], wall: ["#ff2f6a", "#ffe02e", "#22e6ff", "#7aff6a"], trees: "none",
      mountains: ["#2a1a5a", "#3a2a7a", "#ffffff"], decor: ["#ff2f6a", "#ffe02e", "#22e6ff", "#7aff6a", "#ff9a2e"], clouds: "#e8e0ff",
    }),
  },
];

/** Room codes look like "AB3K7": 4 random letters + 1 map character. */
export function mapFromCode(code: string): MapDef {
  const ch = code.trim().slice(-1).toLowerCase();
  const n = parseInt(ch, 36);
  return MAPS[(Number.isNaN(n) ? 0 : n) % MAPS.length]!;
}

export function makeRoomCode(mapIndex: number) {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let s = "";
  for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return s + mapIndex.toString(36).toUpperCase();
}
