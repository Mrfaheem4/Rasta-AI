import type { Cell, CityData, TerrainName } from "./Types";

export const terrainNames: TerrainName[] = ["road", "grass", "mud", "ford"];

/** Height of each tile's top face. Grass sits a curb above the road, mud and ford are sunken. */
export const tileTop = { road: 0, grass: 0.035, mud: -0.025, ford: -0.16, obstacle: 0.07 } as const;
export const waterLevel = -0.045;
export const tileBottom = -0.6;

export const palette = {
  background: "#19191c",
  board: "#1d1d21",
  rim: "#86e5b9",
  grid: "#c9d2da",
  route: ["#86e5b9", "#f2c58f", "#f0a8b4", "#9ccdf0", "#bdaef2"],
  tunnel: ["#bdaef2", "#7fd8f0", "#f5a3d0", "#f2d38f"],
  depot: "#86e5b9",
  stop: "#ffd98a",
  agent: "#86e5b9",
  rival: "#ff6b7d",
  van: "#9ccdf0",
  hover: "#ffffff",
  frontier: "#ffe08a",
  hazard: "#f2c94c",
} as const;

export const terrainSwatch: Record<TerrainName | "obstacle", string> = {
  road: "#3a3f47",
  grass: "#3c6b3a",
  mud: "#5a3e2b",
  ford: "#2f7fa3",
  obstacle: "#2a2c31",
};

export function terrainOf(city: CityData, row: number, col: number): TerrainName | "obstacle" {
  const code = city.grid[row]?.[col];
  return code === undefined || code < 0 ? "obstacle" : terrainNames[code] ?? "obstacle";
}

/** Cell centres sit on whole numbers so shaders can find a cell with fract(). */
export function cellToWorld(city: Pick<CityData, "rows" | "cols">, [row, col]: Cell): [number, number] {
  return [col - Math.floor(city.cols / 2), row - Math.floor(city.rows / 2)];
}

export function boardCenter(city: Pick<CityData, "rows" | "cols">): [number, number] {
  const [x0, z0] = cellToWorld(city, [0, 0]);
  const [x1, z1] = cellToWorld(city, [city.rows - 1, city.cols - 1]);
  return [(x0 + x1) / 2, (z0 + z1) / 2];
}

export function topOf(city: CityData, row: number, col: number): number {
  return tileTop[terrainOf(city, row, col)];
}

/** Bit mask of 4-neighbours that pass the predicate: 1 north, 2 east, 4 south, 8 west. */
export function neighbourMask(city: CityData, row: number, col: number, same: (t: TerrainName | "obstacle") => boolean): number {
  let mask = 0;
  if (row > 0 && same(terrainOf(city, row - 1, col))) mask |= 1;
  if (col < city.cols - 1 && same(terrainOf(city, row, col + 1))) mask |= 2;
  if (row < city.rows - 1 && same(terrainOf(city, row + 1, col))) mask |= 4;
  if (col > 0 && same(terrainOf(city, row, col - 1))) mask |= 8;
  return mask;
}

export function sameCell(a: Cell | undefined, b: Cell | undefined): boolean {
  return !!a && !!b && a[0] === b[0] && a[1] === b[1];
}

export function costLabel(city: CityData, name: TerrainName | "obstacle"): string {
  return name === "obstacle" ? "impassable" : "entry cost " + city.terrainCost[name];
}

/** FNV-1a: turns the instance id into a 32-bit seed. */
export function hashSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32: small, fast, deterministic. */
export function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Teleport-aware polyline points for a path, with arcs over tunnel jumps. */
export function pathPoints(city: CityData, path: Cell[], lift: number): [number, number, number][] {
  const points: [number, number, number][] = [];
  path.forEach((cell, index) => {
    const [x, z] = cellToWorld(city, cell);
    const y = Math.max(0, topOf(city, cell[0], cell[1])) + lift;
    const previous = path[index - 1];
    if (previous && Math.abs(previous[0] - cell[0]) + Math.abs(previous[1] - cell[1]) > 1) {
      const [px, pz] = cellToWorld(city, previous);
      const distance = Math.hypot(x - px, z - pz);
      const height = 1.2 + distance * 0.22;
      for (let s = 1; s < 24; s++) {
        const t = s / 24;
        points.push([px + (x - px) * t, y + Math.sin(Math.PI * t) * height, pz + (z - pz) * t]);
      }
    }
    points.push([x, y, z]);
  });
  return points;
}
