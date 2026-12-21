// Refined matte tactical/cartographic terrain & vector assets (Dark Obsidian & Light Stone).
export const TILE = 18;
export const terrainNames = ["road", "grass", "mud", "ford"];

const palettes = {
  dark: {
    terrain: {
      road: "#2f343d",
      grass: "#1f2e26",
      mud: "#352920",
      ford: "#1b3142",
      obstacle: "#14161a",
    },
    roadDash: "#3f4652",
    fordRipple: "#284861",
    obstacleTop: "#20232b",
    obstacleHatch: "#1b1d24",
    gridLine: "#16181c",
    frame: "#2a2c33",
    route: ["#22c55e", "#e5a93c", "#38bdf8", "#f472b6", "#a78bfa"],
    routeCasing: "#09090b",
    routeTick: "#f4f4f5",
    expand: "rgba(56, 189, 248, 0.24)",
    expandHead: "rgba(56, 189, 248, 0.58)",
    tunnel: "#38bdf8",
    tunnelBg: "#0e1d26",
    depotBody: "#e4e4e7",
    depotRoof: "#f4f4f5",
    depotInk: "#09090b",
    stopBg: "#e5a93c",
    stopDoneBg: "#22c55e",
    stopInk: "#09090b",
    vanColors: ["#22c55e", "#38bdf8", "#e5a93c", "#f472b6", "#fb923c", "#a3e635"],
    vanCab: "#09090b",
    vanInk: "#09090b",
    rival: "#e5534b",
    rivalZone: "rgba(229, 83, 75, 0.28)",
    rivalInk: "#ffffff",
    labelBg: "rgba(9, 9, 11, 0.88)",
    labelInk: "#f4f4f5",
    hover: "#f4f4f5",
  },
  light: {
    terrain: {
      road: "#e4e6eb",
      grass: "#d5e4da",
      mud: "#e5dad0",
      ford: "#cde0ee",
      obstacle: "#c2c5cc",
    },
    roadDash: "#cfd3db",
    fordRipple: "#b5d0e4",
    obstacleTop: "#d2d5dc",
    obstacleHatch: "#b2b6be",
    gridLine: "#d4d6dc",
    frame: "#cfd2d9",
    route: ["#15803d", "#c27803", "#0284c7", "#be185d", "#6d28d9"],
    routeCasing: "#ffffff",
    routeTick: "#ffffff",
    expand: "rgba(2, 132, 199, 0.16)",
    expandHead: "rgba(2, 132, 199, 0.45)",
    tunnel: "#0284c7",
    tunnelBg: "#e0f2fe",
    depotBody: "#27272a",
    depotRoof: "#18181b",
    depotInk: "#ffffff",
    stopBg: "#d97706",
    stopDoneBg: "#15803d",
    stopInk: "#ffffff",
    vanColors: ["#15803d", "#0284c7", "#c27803", "#be185d", "#ea580c", "#4d7c0f"],
    vanCab: "#ffffff",
    vanInk: "#ffffff",
    rival: "#dc2626",
    rivalZone: "rgba(220, 38, 38, 0.24)",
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
      const s = TILE - 1;
      ctx.fillStyle = pal.terrain[name];
      ctx.fillRect(x, y, s, s);

      if (name === "road") {
        const rightRoad = c + 1 < cols && grid[r][c + 1] === 0;
        const downRoad = r + 1 < rows && grid[r + 1][c] === 0;
        ctx.fillStyle = pal.roadDash;
        if (rightRoad) ctx.fillRect(x + 7, y + 8, 5, 1);
        else if (downRoad) ctx.fillRect(x + 8, y + 7, 1, 5);
      } else if (name === "ford") {
        ctx.fillStyle = pal.fordRipple;
        ctx.fillRect(x + 4, y + 6, 5, 1);
        ctx.fillRect(x + 9, y + 11, 5, 1);
      } else if (name === "obstacle") {
        // Minimal architectural 2.5D top edge
        ctx.fillStyle = pal.obstacleTop;
        ctx.fillRect(x, y, s, 3);
        ctx.strokeStyle = pal.obstacleHatch;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 3, y + s - 3);
        ctx.lineTo(x + s - 3, y + 4);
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

export function drawDepot(ctx, x, y, pal, mono) {
  // Architectural dispatch warehouse footprint
  ctx.fillStyle = pal.routeCasing;
  ctx.fillRect(x - 8, y - 8, 16, 16);
  ctx.fillStyle = pal.depotBody;
  ctx.fillRect(x - 7, y - 7, 14, 14);
  ctx.fillStyle = pal.depotRoof;
  ctx.fillRect(x - 7, y - 7, 14, 4);
  ctx.font = `600 8px ${mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = pal.depotInk;
  ctx.fillText("D", x, y + 1);
}

export function drawStop(ctx, x, y, index, delivered, pal, mono) {
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fillStyle = delivered ? pal.stopDoneBg : pal.stopBg;
  ctx.fill();
  ctx.strokeStyle = pal.routeCasing;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = `600 8.5px ${mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = pal.stopInk;
  ctx.fillText(delivered ? "✓" : String(index + 1), x, y + 0.4);
}

export function drawTunnel(ctx, x, y, pal, now) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, 5.8, 0, Math.PI * 2);
  ctx.fillStyle = pal.tunnelBg;
  ctx.fill();
  ctx.rotate((now / 1800) % (Math.PI * 2));
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = pal.tunnel;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(0, 0, 2, 0, Math.PI * 2);
  ctx.fillStyle = pal.tunnel;
  ctx.fill();
  ctx.restore();
}

export function drawVan(ctx, x, y, heading, color, cargo, pal) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  // Casing
  ctx.fillStyle = pal.routeCasing;
  ctx.fillRect(-7.5, -5.5, 15, 11);
  // Cargo body
  ctx.fillStyle = color;
  ctx.fillRect(-6.5, -4.5, 13, 9);
  // Windshield at front (+x)
  ctx.fillStyle = pal.vanCab;
  ctx.fillRect(2.5, -3.2, 2.5, 6.4);
  // Roof stripe
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.fillRect(-5, -2, 6, 4);
  ctx.restore();
  if (typeof cargo === "number" && cargo > 0) {
    ctx.beginPath();
    ctx.arc(x + 6, y - 6, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = pal.routeCasing;
    ctx.fill();
    ctx.fillStyle = pal.stopBg;
    ctx.beginPath();
    ctx.arc(x + 6, y - 6, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawRival(ctx, x, y, pal, mono) {
  // 1-cell threat zone indicator (3x3 around rival)
  ctx.save();
  ctx.strokeStyle = pal.rivalZone;
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.strokeRect(x - TILE * 1.5, y - TILE * 1.5, TILE * 3, TILE * 3);
  ctx.setLineDash([]);
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = pal.rival;
  ctx.fillRect(-6, -6, 12, 12);
  ctx.strokeStyle = pal.routeCasing;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-6, -6, 12, 12);
  ctx.restore();
  ctx.font = `600 7.5px ${mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = pal.rivalInk;
  ctx.fillText("R", x, y + 0.3);
}
