// Clean, matte cartographic renderer for the 39x39 delivery grid (dark & light themes).
export const TILE = 18;
export const terrainNames = ["road", "grass", "mud", "ford"];

const palettes = {
  dark: {
    terrain: {
      road: "#2b2e35",
      grass: "#1c2822",
      mud: "#2c241e",
      ford: "#1a2b38",
      obstacle: "#111215",
    },
    gridLine: "#16171a",
    obstacleHatch: "#1b1d22",
    frame: "#26272c",
    route: ["#22c55e", "#e5a93c", "#38bdf8", "#f472b6", "#a78bfa"],
    routeCasing: "#09090b",
    routeTick: "#f4f4f5",
    tunnel: "#38bdf8",
    tunnelBg: "#0d1a22",
    depotBg: "#f4f4f5",
    depotInk: "#09090b",
    stopBg: "#e5a93c",
    stopInk: "#111113",
    vanColors: ["#22c55e", "#38bdf8", "#e5a93c", "#f472b6", "#fb923c", "#a3e635"],
    vanInk: "#09090b",
    rival: "#e5534b",
    rivalInk: "#ffffff",
    labelBg: "rgba(9, 9, 11, 0.86)",
    labelInk: "#f4f4f5",
    hover: "#f4f4f5",
  },
  light: {
    terrain: {
      road: "#e5e7eb",
      grass: "#d6e5db",
      mud: "#e6dcd2",
      ford: "#cfe1ee",
      obstacle: "#c4c6cc",
    },
    gridLine: "#d4d4d8",
    obstacleHatch: "#b4b6bd",
    frame: "#d4d4ce",
    route: ["#15803d", "#c27803", "#0284c7", "#be185d", "#6d28d9"],
    routeCasing: "#ffffff",
    routeTick: "#ffffff",
    tunnel: "#0284c7",
    tunnelBg: "#e0f2fe",
    depotBg: "#18181b",
    depotInk: "#ffffff",
    stopBg: "#d97706",
    stopInk: "#ffffff",
    vanColors: ["#15803d", "#0284c7", "#c27803", "#be185d", "#ea580c", "#4d7c0f"],
    vanInk: "#ffffff",
    rival: "#dc2626",
    rivalInk: "#ffffff",
    labelBg: "rgba(24, 24, 27, 0.88)",
    labelInk: "#ffffff",
    hover: "#18181b",
  },
};

export function mapPalette(theme) {
  return palettes[theme === "light" ? "light" : "dark"];
}

export function buildTerrain(instance, theme = "dark") {
  const { rows, cols, grid } = instance;
  const pal = mapPalette(theme);
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE;
  canvas.height = rows * TILE;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = pal.gridLine;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  grid.forEach((line, r) =>
    line.forEach((value, c) => {
      const name = terrainNames[value] ?? "obstacle";
      const x = c * TILE;
      const y = r * TILE;
      ctx.fillStyle = pal.terrain[name];
      ctx.fillRect(x, y, TILE - 1, TILE - 1);

      if (name === "obstacle") {
        ctx.strokeStyle = pal.obstacleHatch;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 3, y + TILE - 4);
        ctx.lineTo(x + TILE - 4, y + 3);
        ctx.stroke();
      }
    }),
  );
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
      ctx.fillStyle = `hsla(${210 - 210 * p}, 80%, 48%, 0.56)`;
      ctx.fillRect(c * TILE, r * TILE, TILE - 1, TILE - 1);
    }),
  );
  return canvas;
}
