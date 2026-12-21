// Auto-tiled pixel-art terrain & crisp 16x16 sprites for Glade Ops (zero gradients).
export const TILE = 16;
export const terrainNames = ["road", "grass", "mud", "ford"];
export const terrainSwatch = {
  road: "#7d8a92",
  grass: "#2d563c",
  mud: "#6d4c36",
  ford: "#285b78",
  obstacle: "#152920",
};

function hash(r, c, k = 0) {
  let h = (r * 374761393 + c * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function buildTerrain(instance) {
  const { rows, cols, grid } = instance;
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE;
  canvas.height = rows * TILE;
  const ctx = canvas.getContext("2d");

  const at = (r, c) => (r >= 0 && r < rows && c >= 0 && c < cols ? grid[r][c] : -99);

  // Pass 1: seamless base fills so adjacent cells of the same terrain merge cleanly
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const name = terrainNames[grid[r][c]] ?? "obstacle";
      ctx.fillStyle = terrainSwatch[name];
      ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
    }
  }

  // Pass 2: subtle cell rhythm + auto-tiled edges & clean pixel details
  ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
  for (let r = 1; r < rows; r++) ctx.fillRect(0, r * TILE, canvas.width, 1);
  for (let c = 1; c < cols; c++) ctx.fillRect(c * TILE, 0, 1, canvas.height);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = grid[r][c];
      const x = c * TILE;
      const y = r * TILE;

      if (v === 0) {
        // Road: seamless warm-slate cobblestone with dark curbs only along non-road borders
        const n = at(r - 1, c) === 0;
        const s = at(r + 1, c) === 0;
        const w = at(r, c - 1) === 0;
        const e = at(r, c + 1) === 0;

        // Subtle stone joints
        ctx.fillStyle = "#6c7880";
        ctx.fillRect(x + 1, y + 7, TILE - 2, 1);
        const seam = 5 + Math.floor(hash(r, c, 1) * 5);
        ctx.fillRect(x + seam, y + 1, 1, 6);
        ctx.fillRect(x + ((seam + 6) % 12) + 2, y + 8, 1, 7);

        // Occasional light stone highlight
        if (hash(r, c, 2) > 0.5) {
          ctx.fillStyle = "#919fa8";
          ctx.fillRect(x + 3, y + 3, 2, 1);
        }

        // Crisp curb where road meets terrain
        ctx.fillStyle = "#465159";
        if (!n) ctx.fillRect(x, y, TILE, 1);
        if (!s) ctx.fillRect(x, y + TILE - 1, TILE, 1);
        if (!w) ctx.fillRect(x, y, 1, TILE);
        if (!e) ctx.fillRect(x + TILE - 1, y, 1, TILE);
      } else if (v === 1) {
        // Grass: calm meadow with minimal tufts so routes & units pop
        if (hash(r, c, 4) > 0.72) {
          const tx = x + 3 + Math.floor(hash(r, c, 5) * 9);
          const ty = y + 4 + Math.floor(hash(r, c, 6) * 8);
          ctx.fillStyle = "#3c6f4e";
          ctx.fillRect(tx, ty, 1, 3);
          ctx.fillRect(tx - 1, ty, 1, 1);
          ctx.fillRect(tx + 1, ty + 1, 1, 1);
        }
      } else if (v === 2) {
        // Mud: warm earthy clay with soft darker tracks/pebbles
        ctx.fillStyle = "#5a3d2a";
        const px = x + 3 + Math.floor(hash(r, c, 7) * 6);
        const py = y + 4 + Math.floor(hash(r, c, 8) * 6);
        ctx.fillRect(px, py, 4, 2);
        ctx.fillStyle = "#825d44";
        ctx.fillRect(x + 2, y + 11, 2, 1);
        ctx.fillRect(x + 11, y + 3, 2, 1);
      } else if (v === 3) {
        // Ford: shallow creek with crisp light-cyan shoreline where water meets land
        ctx.fillStyle = "#5695b3";
        if (at(r - 1, c) !== 3) ctx.fillRect(x, y, TILE, 1);
        if (at(r + 1, c) !== 3) ctx.fillRect(x, y + TILE - 1, TILE, 1);
        if (at(r, c - 1) !== 3) ctx.fillRect(x, y, 1, TILE);
        if (at(r, c + 1) !== 3) ctx.fillRect(x + TILE - 1, y, 1, TILE);
        ctx.fillStyle = "#6db0cc";
        ctx.fillRect(x + 3, y + 5, 4, 1);
        ctx.fillRect(x + 8, y + 10, 4, 1);
      } else {
        // Obstacle: crisp pixel-art pine tree or mossy boulder
        if (hash(r, c, 3) > 0.72) {
          // Carved mossy boulder
          ctx.fillStyle = "#0e1b16";
          ctx.fillRect(x + 2, y + 5, 12, 9);
          ctx.fillRect(x + 4, y + 3, 8, 2);
          ctx.fillStyle = "#58666b";
          ctx.fillRect(x + 3, y + 5, 10, 7);
          ctx.fillRect(x + 5, y + 4, 6, 1);
          ctx.fillStyle = "#7a8a90";
          ctx.fillRect(x + 4, y + 5, 5, 2);
          ctx.fillStyle = "#3f7a4d"; // moss patch
          ctx.fillRect(x + 8, y + 4, 3, 2);
        } else {
          // Layered pixel pine tree
          ctx.fillStyle = "#0d1a14";
          ctx.fillRect(x + 6, y + 12, 4, 3);
          ctx.fillStyle = "#593b26";
          ctx.fillRect(x + 7, y + 11, 2, 3);
          // Canopy tiers
          const tiers = [
            [7, 2, 2, 2, "#3c8552"],
            [5, 4, 6, 2, "#2f7344"],
            [3, 6, 10, 3, "#256139"],
            [2, 9, 12, 3, "#1c4d2e"],
          ];
          for (const [ox, oy, w, h, col] of tiers) {
            ctx.fillStyle = col;
            ctx.fillRect(x + ox, y + oy, w, h);
          }
          // Sunlit left highlights
          ctx.fillStyle = "#54a668";
          ctx.fillRect(x + 6, y + 4, 2, 1);
          ctx.fillRect(x + 4, y + 7, 2, 1);
        }
      }
    }
  }
  return canvas;
}

export function buildRisk(risk, rows, cols) {
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE;
  canvas.height = rows * TILE;
  const ctx = canvas.getContext("2d");
  risk.forEach((line, r) =>
    line.forEach((p, c) => {
      if (p === null) return;
      ctx.fillStyle = `hsla(${210 - 210 * p}, 82%, 50%, 0.56)`;
      ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
    }),
  );
  return canvas;
}

const cache = new Map();
function sprite16(name, map, palette) {
  const key = name + JSON.stringify(palette);
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d");
  map.forEach((line, y) =>
    [...line].forEach((ch, x) => {
      if (ch === ".") return;
      ctx.fillStyle = palette[ch];
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  cache.set(key, canvas);
  return canvas;
}

// 16x16 Courier Guildhall (Depot)
const depotMap = [
  "......kkkk......",
  "....kkrrrrkk....",
  "..kkrrRRRRrrkk..",
  ".krrRRRRRRRRrrk.",
  "krrrrrrrrrrrrrrk",
  "kddddddddddddddk",
  ".kwwwwwwwwwwwwk.",
  ".kwbbwwkkwwbbwk.",
  ".kwbbwwkkwwbbwk.",
  ".kwwwwwkkwwwwwk.",
  ".kwwwwwkkwwwwwk.",
  ".kwwwwwkkwwwwwk.",
  ".kssssssssssssk.",
  "..kkkkkkkkkkkk..",
  "................",
  "................",
];

// 16x16 Top-Down Pixel Courier
const courierMap = [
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
];

// 16x16 Expressive Rival Slime
const slimeMap = [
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
];

export const vanColors = ["#7ad68e", "#6ec4cf", "#f0c467", "#c4a3ff", "#f29c74", "#8ce6c0"];

export const depotSprite = () =>
  sprite16("depot", depotMap, {
    k: "#121518",
    r: "#a85a44",
    R: "#cc765c",
    d: "#7a3e2e",
    w: "#e6cfa8",
    b: "#4a7a8a",
    s: "#b59d79",
  });

export const courierSprite = (color) =>
  sprite16("courier", courierMap, {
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

export const slimeSprite = () =>
  sprite16("slime", slimeMap, {
    k: "#181014",
    t: "#e66873",
    T: "#ff9ea6",
    d: "#ad3e4b",
    w: "#ffffff",
  });
