// Procedural pixel art for the map: tiles and 8x8 sprites. No external assets.
export const TILE = 16;
export const terrainNames = ["road", "grass", "mud", "ford"];
export const terrainSwatch = { road: "#6b7b86", grass: "#3f8a50", mud: "#78563f", ford: "#356f95", obstacle: "#1f5a34" };

function hash(r, c, k = 0) {
  let h = (r * 374761393 + c * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function speckle(ctx, x0, y0, r, c, colors, count, seed) {
  for (let i = 0; i < count; i++) {
    const px = Math.floor(hash(r, c, seed + i * 3) * TILE);
    const py = Math.floor(hash(r, c, seed + i * 3 + 1) * TILE);
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(x0 + px, y0 + py, hash(r, c, seed + i * 3 + 2) > 0.6 ? 2 : 1, 1);
  }
}

const painters = {
  road(ctx, x, y, r, c) {
    ctx.fillStyle = "#6b7b86"; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "#56646e";
    ctx.fillRect(x, y + 7, TILE, 1); ctx.fillRect(x, y + 15, TILE, 1);
    const o = Math.floor(hash(r, c, 1) * 6) + 2;
    ctx.fillRect(x + o, y, 1, 7); ctx.fillRect(x + ((o + 7) % 14) + 1, y + 8, 1, 7);
    speckle(ctx, x, y, r, c, ["#8696a1", "#7a8a95", "#5f6e78"], 6, 10);
  },
  grass(ctx, x, y, r, c) {
    ctx.fillStyle = "#3f8a50"; ctx.fillRect(x, y, TILE, TILE);
    speckle(ctx, x, y, r, c, ["#53a03b", "#2f7043", "#4c9a58"], 12, 20);
    if (hash(r, c, 5) > 0.82) {
      const tx = x + 3 + Math.floor(hash(r, c, 6) * 9), ty = y + 4 + Math.floor(hash(r, c, 7) * 8);
      ctx.fillStyle = "#6bbd52"; ctx.fillRect(tx, ty, 1, 3); ctx.fillRect(tx - 1, ty - 1, 1, 2); ctx.fillRect(tx + 1, ty - 1, 1, 2);
    }
  },
  mud(ctx, x, y, r, c) {
    ctx.fillStyle = "#78563f"; ctx.fillRect(x, y, TILE, TILE);
    speckle(ctx, x, y, r, c, ["#5d402e", "#8f6a50", "#6a4a36"], 10, 30);
    if (hash(r, c, 8) > 0.55) {
      const px = x + 2 + Math.floor(hash(r, c, 9) * 8), py = y + 3 + Math.floor(hash(r, c, 10) * 8);
      ctx.fillStyle = "#4e3425"; ctx.fillRect(px, py, 5, 2); ctx.fillRect(px + 1, py + 2, 3, 1);
    }
  },
  ford(ctx, x, y, r, c) {
    ctx.fillStyle = "#356f95"; ctx.fillRect(x, y, TILE, TILE);
    speckle(ctx, x, y, r, c, ["#2a5b7c", "#3f82aa"], 6, 40);
    ctx.fillStyle = "#74bcdd";
    for (let i = 0; i < 2; i++) {
      const px = x + Math.floor(hash(r, c, 50 + i) * 9), py = y + 3 + i * 7 + Math.floor(hash(r, c, 60 + i) * 3);
      ctx.fillRect(px, py, 4, 1); ctx.fillRect(px + 4, py + 1, 2, 1);
    }
  },
  obstacle(ctx, x, y, r, c) {
    ctx.fillStyle = "#1f5a34"; ctx.fillRect(x, y, TILE, TILE);
    speckle(ctx, x, y, r, c, ["#18472a", "#27693d"], 8, 70);
    if (hash(r, c, 3) > 0.7) { // boulder
      ctx.fillStyle = "#2b2f33"; ctx.fillRect(x + 3, y + 5, 10, 8); ctx.fillRect(x + 4, y + 4, 8, 1);
      ctx.fillStyle = "#6c757c"; ctx.fillRect(x + 4, y + 5, 8, 6);
      ctx.fillStyle = "#8d979e"; ctx.fillRect(x + 5, y + 5, 3, 2);
      ctx.fillStyle = "#4e565c"; ctx.fillRect(x + 4, y + 10, 8, 1);
      return;
    }
    ctx.fillStyle = "#4a2f1b"; ctx.fillRect(x + 7, y + 11, 2, 4);
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const d = Math.hypot(dx, dy * 1.05);
      if (d > 5.6) continue;
      ctx.fillStyle = d > 4.6 || dy > 2 ? "#14502b" : dx + dy < -3 ? "#3f9a52" : "#1f7a3c";
      ctx.fillRect(x + 8 + dx, y + 6 + dy, 1, 1);
    }
  },
};

export function buildTerrain(instance) {
  const { rows, cols, grid } = instance;
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE; canvas.height = rows * TILE;
  const ctx = canvas.getContext("2d");
  grid.forEach((line, r) => line.forEach((value, c) => (painters[terrainNames[value] ?? "obstacle"])(ctx, c * TILE, r * TILE, r, c)));
  return canvas;
}

export function buildRisk(risk, rows, cols) {
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE; canvas.height = rows * TILE;
  const ctx = canvas.getContext("2d");
  risk.forEach((line, r) => line.forEach((p, c) => {
    if (p === null) return;
    ctx.fillStyle = `hsla(${210 - 210 * p}, 90%, 52%, 0.62)`;
    ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
  }));
  return canvas;
}

const cache = new Map();
export function sprite(name, map, palette) {
  const key = name + JSON.stringify(palette);
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = 8; canvas.height = 8;
  const ctx = canvas.getContext("2d");
  map.forEach((line, y) => [...line].forEach((ch, x) => {
    if (ch === ".") return;
    ctx.fillStyle = palette[ch]; ctx.fillRect(x, y, 1, 1);
  }));
  cache.set(key, canvas);
  return canvas;
}

export const vanColors = ["#c6f36b", "#7fd4ff", "#ffc861", "#e59bff", "#ff9d7a", "#7affc4", "#ffe97a", "#b3a4ff"];
export const courierMap = ["..hhhh..", ".hhhhhh.", ".fkffkf.", "..ffff..", ".bbbbbb.", "gbbbbbbg", "..pppp..", "..p..p.."];
export const slimeMap = ["........", "..tttt..", ".tttttt.", "tttttttt", "twwttwwt", "twkttwkt", "tttttttt", ".dddddd."];
export const depotMap = ["...rr...", "..rrrr..", ".rrrrrr.", "rrrrrrrr", ".wwwwww.", ".wkkwww.", ".wkkwww.", ".wwwwww."];

export const courierSprite = (color) => sprite("courier", courierMap, { h: "#5a331b", f: "#f0c39a", k: "#1a1921", b: color, g: "#e5caaa", p: "#2d3a66" });
export const slimeSprite = () => sprite("slime", slimeMap, { t: "#ff6b7a", w: "#ffffff", k: "#1a1921", d: "#b53a4c" });
export const depotSprite = () => sprite("depot", depotMap, { r: "#ad6950", w: "#e5caaa", k: "#1b1a20" });
