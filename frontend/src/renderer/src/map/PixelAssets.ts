// Upgraded 16x16 procedural pixel-art tileset & animated sprites (zero gradients, zero external asset licensing issues).
import { riskRange } from "./Overlays";
import type { CityData, TerrainName } from "./Types";

export const TILE = 16;
export const terrainNames: TerrainName[] = ["road", "grass", "mud", "ford"];

export const terrainPalette = {
  road: "#7d8a93",
  grass: "#2b543a",
  mud: "#6c4b35",
  ford: "#265a78",
  obstacle: "#14271e",
};

function hash(r: number, c: number, k = 0): number {
  let h = (r * 374761393 + c * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function buildPixelTerrain(city: CityData, showGrid = true): HTMLCanvasElement {
  const { rows, cols, grid } = city;
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE;
  canvas.height = rows * TILE;
  const ctx = canvas.getContext("2d")!;

  const at = (r: number, c: number) => (r >= 0 && r < rows && c >= 0 && c < cols ? (grid[r]?.[c] ?? -1) : -99);

  // Pass 1: seamless solid terrain bases
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = grid[r]?.[c] ?? -1;
      const name = v >= 0 && v < terrainNames.length ? terrainNames[v]! : "obstacle";
      ctx.fillStyle = terrainPalette[name];
      ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
    }
  }

  // Optional subtle tile rhythm
  if (showGrid) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.09)";
    for (let r = 1; r < rows; r++) ctx.fillRect(0, r * TILE, canvas.width, 1);
    for (let c = 1; c < cols; c++) ctx.fillRect(c * TILE, 0, 1, canvas.height);
  }

  // Pass 2: auto-tiled curbs, shorelines, cobblestones, meadows & detailed 16x16 obstacles
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = grid[r]?.[c] ?? -1;
      const x = c * TILE;
      const y = r * TILE;

      if (v === 0) {
        // Road: seamless cobblestone corridor with dark stone curbs where road meets non-road
        const n = at(r - 1, c) === 0;
        const s = at(r + 1, c) === 0;
        const w = at(r, c - 1) === 0;
        const e = at(r, c + 1) === 0;

        // Subtle paver lines
        ctx.fillStyle = "#6a7780";
        ctx.fillRect(x + 1, y + 7, TILE - 2, 1);
        const seam1 = 4 + Math.floor(hash(r, c, 1) * 6);
        const seam2 = ((seam1 + 6) % 11) + 2;
        ctx.fillRect(x + seam1, y + 1, 1, 6);
        ctx.fillRect(x + seam2, y + 8, 1, 7);

        // Soft stone highlights
        if (hash(r, c, 2) > 0.42) {
          ctx.fillStyle = "#94a2ac";
          ctx.fillRect(x + 2, y + 2, 3, 1);
        }
        if (hash(r, c, 11) > 0.55) {
          ctx.fillStyle = "#8a98a2";
          ctx.fillRect(x + 9, y + 10, 3, 1);
        }

        // Crisp dark curb along road borders
        ctx.fillStyle = "#434f57";
        if (!n) ctx.fillRect(x, y, TILE, 1);
        if (!s) ctx.fillRect(x, y + TILE - 1, TILE, 1);
        if (!w) ctx.fillRect(x, y, 1, TILE);
        if (!e) ctx.fillRect(x + TILE - 1, y, 1, TILE);
      } else if (v === 1) {
        // Grass: calm meadow with occasional tufts & tiny glade wildflowers
        const h1 = hash(r, c, 4);
        if (h1 > 0.68) {
          const tx = x + 3 + Math.floor(hash(r, c, 5) * 9);
          const ty = y + 4 + Math.floor(hash(r, c, 6) * 8);
          ctx.fillStyle = "#3c6f4d";
          ctx.fillRect(tx, ty, 1, 3);
          ctx.fillRect(tx - 1, ty, 1, 1);
          ctx.fillRect(tx + 1, ty + 1, 1, 1);
        } else if (h1 < 0.08) {
          // Tiny cream/gold glade flower
          const fx = x + 4 + Math.floor(hash(r, c, 9) * 8);
          const fy = y + 4 + Math.floor(hash(r, c, 10) * 8);
          ctx.fillStyle = "#437d56";
          ctx.fillRect(fx, fy + 1, 1, 2);
          ctx.fillStyle = hash(r, c, 12) > 0.5 ? "#e6cfa8" : "#f0c467";
          ctx.fillRect(fx, fy, 1, 1);
        }
      } else if (v === 2) {
        // Mud: warm earthy clay trail with subtle tracks & dark pebbles
        const px = x + 3 + Math.floor(hash(r, c, 7) * 6);
        const py = y + 4 + Math.floor(hash(r, c, 8) * 6);
        ctx.fillStyle = "#563927";
        ctx.fillRect(px, py, 5, 2);
        ctx.fillRect(px + 1, py + 2, 3, 1);
        ctx.fillStyle = "#835f46";
        ctx.fillRect(x + 2, y + 11, 2, 1);
        ctx.fillRect(x + 11, y + 3, 2, 1);
      } else if (v === 3) {
        // Ford: shallow creek with bright shoreline edging wherever water touches land
        ctx.fillStyle = "#5697b5";
        if (at(r - 1, c) !== 3) ctx.fillRect(x, y, TILE, 1);
        if (at(r + 1, c) !== 3) ctx.fillRect(x, y + TILE - 1, TILE, 1);
        if (at(r, c - 1) !== 3) ctx.fillRect(x, y, 1, TILE);
        if (at(r, c + 1) !== 3) ctx.fillRect(x + TILE - 1, y, 1, TILE);
        // Subtle inner water depth band
        ctx.fillStyle = "#1f4b66";
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
        ctx.fillStyle = "#2b6282";
        ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
        // Flat wave dashes
        ctx.fillStyle = "#72b7d4";
        ctx.fillRect(x + 3, y + 5, 4, 1);
        ctx.fillRect(x + 8, y + 10, 4, 1);
      } else {
        // Obstacle: 3 handcrafted variants (Pine Tree, Glade Oak, Mossy Boulder)
        const variant = hash(r, c, 3);
        if (variant > 0.74) {
          // Carved mossy boulder
          ctx.fillStyle = "#0b1611";
          ctx.fillRect(x + 2, y + 5, 12, 9);
          ctx.fillRect(x + 4, y + 3, 8, 2);
          ctx.fillStyle = "#57666c";
          ctx.fillRect(x + 3, y + 5, 10, 7);
          ctx.fillRect(x + 5, y + 4, 6, 1);
          ctx.fillStyle = "#7d8d94";
          ctx.fillRect(x + 4, y + 5, 5, 2);
          ctx.fillStyle = "#3f7d4e";
          ctx.fillRect(x + 8, y + 4, 3, 2);
          ctx.fillRect(x + 9, y + 6, 2, 1);
        } else if (variant > 0.42) {
          // Layered pixel pine tree
          ctx.fillStyle = "#0b1611";
          ctx.fillRect(x + 5, y + 12, 6, 3);
          ctx.fillStyle = "#5c3d28";
          ctx.fillRect(x + 7, y + 11, 2, 3);
          const tiers: [number, number, number, number, string][] = [
            [7, 1, 2, 2, "#46945d"],
            [5, 3, 6, 2, "#357c4b"],
            [3, 5, 10, 3, "#28663d"],
            [2, 8, 12, 3, "#1d5030"],
          ];
          for (const [ox, oy, w, h, col] of tiers) {
            ctx.fillStyle = col;
            ctx.fillRect(x + ox, y + oy, w, h);
          }
          ctx.fillStyle = "#62b574";
          ctx.fillRect(x + 6, y + 3, 2, 1);
          ctx.fillRect(x + 4, y + 6, 2, 1);
        } else {
          // Bushy glade oak tree
          ctx.fillStyle = "#0b1611";
          ctx.fillRect(x + 4, y + 12, 8, 3);
          ctx.fillStyle = "#63412b";
          ctx.fillRect(x + 7, y + 10, 2, 4);
          ctx.fillStyle = "#1d4f32";
          ctx.fillRect(x + 3, y + 3, 10, 8);
          ctx.fillRect(x + 2, y + 5, 12, 5);
          ctx.fillStyle = "#2f7548";
          ctx.fillRect(x + 3, y + 2, 10, 7);
          ctx.fillRect(x + 2, y + 4, 12, 4);
          ctx.fillStyle = "#489960";
          ctx.fillRect(x + 4, y + 2, 6, 3);
          ctx.fillRect(x + 3, y + 4, 3, 2);
          ctx.fillStyle = "#68bd7d";
          ctx.fillRect(x + 5, y + 3, 2, 1);
        }
      }
    }
  }
  return canvas;
}

/** Blue, sand, red: the same ramp as the 3D risk layer and the legend. */
const riskRamp = [[110, 176, 214], [227, 186, 112], [232, 92, 115]] as const;

function riskColor(t: number): string {
  const [from, to] = t < 0.5 ? [riskRamp[0], riskRamp[1]] : [riskRamp[1], riskRamp[2]];
  const step = t < 0.5 ? t * 2 : t * 2 - 1;
  return `rgba(${from.map((value, i) => Math.round(value + (to[i]! - value) * step)).join(", ")}, 0.72)`;
}

export function buildPixelRisk(risk: (number | null)[][], rows: number, cols: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE;
  canvas.height = rows * TILE;
  const ctx = canvas.getContext("2d")!;
  const [low, high] = riskRange(risk);
  risk.forEach((line, r) =>
    line.forEach((p, c) => {
      if (p === null) return;
      ctx.fillStyle = riskColor(Math.min(1, Math.max(0, (p - low) / (high - low))));
      ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
    }),
  );
  return canvas;
}

const spriteCache = new Map<string, HTMLCanvasElement>();
function makeSprite(size: number, key: string, map: string[], palette: Record<string, string>): HTMLCanvasElement {
  const fullKey = `${size}:${key}:${JSON.stringify(palette)}`;
  const cached = spriteCache.get(fullKey);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  map.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      const ch = line[x]!;
      if (ch === ".") continue;
      ctx.fillStyle = palette[ch] ?? "#fff";
      ctx.fillRect(x, y, 1, 1);
    }
  });
  spriteCache.set(fullKey, canvas);
  return canvas;
}

// 16x16 Courier Guildhall (Depot) with chimney & lantern
const depotMap = [
  "......kkkk..kk..",
  "....kkrrrrkkcck.",
  "..kkrrRRRRrrcck.",
  ".krrRRRRRRRRrrk.",
  "krrrrrrrrrrrrrrk",
  "kddddddddddddddk",
  ".kwwwwwwwwwwwwk.",
  ".kwbbwwkkwwbbwk.",
  ".kwbbwwkkwwbbwk.",
  ".kwwwwwkkwwLwwk.",
  ".kwwwwwkkwwwwwk.",
  ".kwwwwwkkwwwwwk.",
  ".kssssssssssssk.",
  "..kkkkkkkkkkkk..",
  "................",
  "................",
];

// 16x16 Stone Rune Portal (2 animation states)
const portalMap = [
  "....kkkkkkkk....",
  "..kksssssssskk..",
  ".kssSSssssSSssk.",
  ".ksSccccccccSsk.",
  "kssccCCCCCCccssk",
  "kssccCWWWWCccssk",
  "kssccCWWWWCccssk",
  "kssccCCCCCCccssk",
  "kssccCCCCCCccssk",
  ".ksSccccccccSsk.",
  ".kssddddddddssk.",
  "..kkddddddddkk..",
  "....kkkkkkkk....",
  "................",
  "................",
  "................",
];

// 16x16 Top-Down Pixel Courier (idle & walk bob)
const courierMaps = [
  [
    ".....kkkkkk.....",
    "....khhhhhhk....",
    "...khhHHHHhhk...",
    "...kffffffffk...",
    "...kfkffffkfk...",
    "....kffffffk....",
    "...kkbbbbbbkk...",
    "..kggbBBBBbggk..",
    "..kggbbbbbbggk..",
    "...kkbbbbbbkk...",
    "....kppkkppk....",
    "....kppkkppk....",
    "....kdd..ddk....",
    ".....kk..kk.....",
    "................",
    "................",
  ],
  [
    "................",
    ".....kkkkkk.....",
    "....khhhhhhk....",
    "...khhHHHHhhk...",
    "...kffffffffk...",
    "...kfkffffkfk...",
    "....kffffffk....",
    "...kkbbbbbbkk...",
    "..kggbBBBBbggk..",
    "..kggbbbbbbggk..",
    "...kkbbbbbbkk...",
    "...kppk..kppk...",
    "...kddk..kddk...",
    "....kk....kk....",
    "................",
    "................",
  ],
];

// 16x16 Expressive Rival Slime (normal & squished bounce)
const slimeMaps = [
  [
    "................",
    ".....kkkkkk.....",
    "...kkttttttkk...",
    "..kttTTttttttk..",
    ".kttTTttttttttk.",
    ".kttttttttttttk.",
    "ktttwwttttwwtttk",
    "ktttwkttttwktttk",
    "kttttttttttttttk",
    "kttddddddddddttk",
    ".kddddddddddddk.",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
    "................",
    "................",
  ],
  [
    "................",
    "................",
    "....kkkkkkkk....",
    "..kkttTTttttkk..",
    ".kttTTttttttttk.",
    "kttttttttttttttk",
    "ktttwwttttwwtttk",
    "ktttwkttttwktttk",
    "kttddddddddddttk",
    "kddddddddddddddk",
    ".kkkkkkkkkkkkkk.",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
];

// 8x8 Bound Parcel Crate
const parcelMap = [
  ".kkkkkk.",
  "kcccccck",
  "kccsscck",
  "kssssssk",
  "kccsscck",
  "kccsscck",
  "kddddddk",
  ".kkkkkk.",
];

export const vanColors = ["#7ad68e", "#6ec4cf", "#f0c467", "#c4a3ff", "#f29c74", "#8ce6c0"];

export const depotSprite = () =>
  makeSprite(16, "depot", depotMap, {
    k: "#121518",
    c: "#7a5343",
    r: "#a85a44",
    R: "#d17a60",
    d: "#7a3e2e",
    w: "#e6cfa8",
    b: "#467a8c",
    L: "#f7d47c",
    s: "#b59d79",
  });

export const portalSprite = (bright: boolean) =>
  makeSprite(16, bright ? "portal1" : "portal0", portalMap, {
    k: "#0e171c",
    s: "#5c6d75",
    S: "#8ca0a8",
    d: "#3a474f",
    c: "#3d8f9e",
    C: bright ? "#7ce0e8" : "#5bbcc7",
    W: bright ? "#e3fcff" : "#a8eef2",
  });

export const courierSprite = (color: string, frame: 0 | 1) =>
  makeSprite(16, "courier" + frame, courierMaps[frame]!, {
    k: "#121518",
    h: "#5c3620",
    H: "#855233",
    f: "#f2c6a0",
    b: color,
    B: "#edf2ee",
    g: "#d6ba8c",
    p: "#2c3d59",
    d: "#1f2938",
  });

export const slimeSprite = (frame: 0 | 1) =>
  makeSprite(16, "slime" + frame, slimeMaps[frame]!, {
    k: "#181014",
    t: "#e66873",
    T: "#ff9ea6",
    d: "#ad3e4b",
    w: "#ffffff",
  });

export const parcelSprite = (color: string) =>
  makeSprite(8, "parcel", parcelMap, {
    k: "#121518",
    c: color,
    s: "#f7ebd2",
    d: "#2d353b",
  });
