import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Cell, FleetFrame, Instance, Parcel, SimFrame, TerrainName } from "./api/Types";

/** What the map draws for a replay: a single-vehicle sim frame or a fleet-day frame. */
export type MapReplay = SimFrame | FleetFrame;

interface MapViewProps {
  instance: Instance;
  routes: Cell[][];
  routeLabel?: string | undefined;
  risk?: (number | null)[][] | undefined;
  expanded?: [number, number, number][] | undefined;
  replay?: MapReplay | undefined;
  /** Parcels drawn as small class-coloured squares (schedule screen). */
  parcels?: Parcel[] | undefined;
  /** Chips shown over the top-left of the map (route metrics and similar). */
  chips?: ReactNode;
}

const terrain: [TerrainName, string][] = [
  ["road", "#4b4b51"], ["grass", "#2c332f"], ["mud", "#37302b"], ["ford", "#29323b"],
];
const obstacle = { name: "obstacle", color: "#1b1b1e" };
export const parcelColors: Record<Parcel["parcelClass"], string> = {
  standard: "#86e5b9", fragile: "#f2c58f", cold_chain: "#9ccdf0", hazmat: "#f0a8b4",
};
const palette = {
  background: "#18181a",
  route: ["#86e5b9", "#f2c58f", "#f0a8b4", "#9ccdf0", "#bdaef2"],
  tunnel: "#bdaef2",
  depot: "#86e5b9",
  stop: "#f4f4f5",
  van: "#86e5b9",
  rival: "#f0a8b4",
  ink: "#1c1c1f",
  expanded: "rgba(189, 174, 242, 0.26)",
};

function terrainOf(value: number | undefined): { name: string; color: string } {
  const entry = value === undefined ? undefined : terrain[value];
  return entry ? { name: entry[0], color: entry[1] } : obstacle;
}

/** Soft sky → sand → rose scale for delay probability. */
function riskColor(probability: number): string {
  const p = Math.min(1, Math.max(0, probability));
  const stops = [[110, 175, 214], [226, 186, 112], [232, 120, 138]] as const;
  const [a, b, t] = p < 0.5 ? [stops[0], stops[1], p * 2] : [stops[1], stops[2], (p - 0.5) * 2];
  const mix = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * t);
  // Low risk stays quiet; high risk carries more colour.
  return "rgba(" + mix(0) + ", " + mix(1) + ", " + mix(2) + ", " + (0.18 + 0.5 * p).toFixed(3) + ")";
}

function isFleetFrame(replay: MapReplay): replay is FleetFrame {
  return "vans" in replay;
}

export function MapView({ instance, routes, routeLabel, risk, expanded, replay, parcels, chips }: MapViewProps) {
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const [fontsReady, setFontsReady] = useState(false);
  const [hover, setHover] = useState<Cell | null>(null);
  const { rows, cols, grid, tunnels, start, stops, terrainCost } = instance;
  const cellSize = size / Math.max(rows, cols);

  useEffect(() => { void document.fonts.ready.then(() => setFontsReady(true)); }, []);

  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setSize(Math.max(200, Math.floor(Math.min(width, height))));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || cellSize <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(cols * cellSize * ratio);
    element.height = Math.round(rows * cellSize * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const cs = cellSize;
    const gap = Math.max(1, cs * 0.08);
    const radius = cs * 0.2;
    const center = ([row, col]: Cell): [number, number] => [(col + 0.5) * cs, (row + 0.5) * cs];
    const tile = (row: number, col: number, color: string) => {
      context.fillStyle = color;
      context.beginPath();
      context.roundRect(col * cs + gap / 2, row * cs + gap / 2, cs - gap, cs - gap, radius);
      context.fill();
    };

    context.fillStyle = palette.background;
    context.fillRect(0, 0, cols * cs, rows * cs);
    grid.forEach((cells, row) => cells.forEach((value, col) => tile(row, col, terrainOf(value).color)));
    risk?.forEach((cells, row) => cells.forEach((probability, col) => {
      if (probability !== null) tile(row, col, riskColor(probability));
    }));
    if (expanded) {
      const seen = new Set<number>();
      for (const [row, col] of expanded) {
        const key = row * cols + col;
        if (seen.has(key)) continue;
        seen.add(key);
        tile(row, col, palette.expanded);
      }
    }

    for (const parcel of parcels ?? []) {
      const [x, y] = center(parcel.cell);
      const half = cs * 0.28;
      context.fillStyle = parcelColors[parcel.parcelClass];
      context.beginPath();
      context.roundRect(x - half, y - half, half * 2, half * 2, half * 0.5);
      context.fill();
    }

    context.lineCap = "round";
    context.lineJoin = "round";
    context.setLineDash([cs * 0.25, cs * 0.45]);
    context.strokeStyle = "rgba(189, 174, 242, 0.55)";
    context.lineWidth = Math.max(1, cs * 0.09);
    for (const [a, b] of tunnels) {
      context.beginPath();
      context.moveTo(...center(a));
      context.lineTo(...center(b));
      context.stroke();
    }
    context.setLineDash([]);

    routes.forEach((path, index) => {
      const color = palette.route[index % palette.route.length] ?? palette.route[0]!;
      context.save();
      context.strokeStyle = color;
      context.shadowColor = color;
      context.shadowBlur = cs * 0.9;
      context.lineWidth = Math.max(2, cs * 0.28);
      context.beginPath();
      path.forEach((cell, step) => {
        const previous = path[step - 1];
        const adjacent = previous && Math.abs(previous[0] - cell[0]) + Math.abs(previous[1] - cell[1]) <= 1;
        if (adjacent) context.lineTo(...center(cell));
        else context.moveTo(...center(cell));
      });
      context.stroke();
      context.restore();
    });

    const marker = (cell: Cell, label: string, fill: string, scale = 1) => {
      const [x, y] = center(cell);
      const r = cs * 0.62 * scale;
      context.save();
      context.shadowColor = "rgba(0, 0, 0, 0.45)";
      context.shadowBlur = cs * 0.5;
      context.shadowOffsetY = cs * 0.1;
      context.beginPath();
      context.arc(x, y, r, 0, 2 * Math.PI);
      context.fillStyle = fill;
      context.fill();
      context.restore();
      context.lineWidth = Math.max(1, cs * 0.08);
      context.strokeStyle = palette.ink;
      context.stroke();
      if (!label) return;
      context.fillStyle = palette.ink;
      const fontSize = Math.max(8, cs * (label.length > 2 ? 0.46 : 0.58) * scale);
      context.font = "600 " + fontSize + "px 'Inter Variable', 'Inter', system-ui, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(label, x, y + fontSize * 0.04);
    };

    for (const pair of tunnels) for (const cell of pair) marker(cell, "", palette.tunnel, 0.45);
    marker(start, "D", palette.depot);
    stops.forEach((cell, index) => marker(cell, String(index + 1), palette.stop));
    if (replay && isFleetFrame(replay)) {
      const parked = new Map<string, typeof replay.vans>();
      for (const van of replay.vans) {
        const key = van.cell.join(",");
        parked.set(key, [...(parked.get(key) ?? []), van]);
      }
      for (const vans of parked.values()) {
        const first = vans[0];
        if (first) marker(first.cell, vans.length === 1 ? "V" + first.id : "×" + vans.length, palette.van, 0.9);
      }
    } else if (replay) {
      marker(replay.agent, "V", palette.van, 0.9);
    }
    if (replay) marker(replay.rival, "R", palette.rival, 0.9);
  }, [cellSize, cols, expanded, fontsReady, grid, parcels, replay, risk, routes, rows, start, stops, tunnels]);

  function inspect(event: React.PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const col = Math.floor((event.clientX - bounds.left) * cols / bounds.width);
    const row = Math.floor((event.clientY - bounds.top) * rows / bounds.height);
    setHover(row >= 0 && row < rows && col >= 0 && col < cols ? [row, col] : null);
  }

  const hoverTerrain = hover ? terrainOf(grid[hover[0]]?.[hover[1]]) : null;
  const hoverRisk = hover ? risk?.[hover[0]]?.[hover[1]] : undefined;
  const fleet = replay && isFleetFrame(replay) ? replay : undefined;
  const hoverVans = hover && fleet ? fleet.vans.filter((van) => van.cell[0] === hover[0] && van.cell[1] === hover[1]) : [];
  const stopIndex = hover ? stops.findIndex((cell) => cell[0] === hover[0] && cell[1] === hover[1]) : -1;

  const legend: [string, string, boolean][] = [
    ...terrain.map(([name, color]): [string, string, boolean] => [name, color, false]),
    ["obstacle", obstacle.color, false],
    ["depot", palette.depot, true],
    ["stop", palette.stop, true],
    ["tunnel", palette.tunnel, true],
    ...(parcels?.length ? Object.entries(parcelColors).map(([name, color]): [string, string, boolean] => [name.replace("_", " "), color, false]) : []),
    ...(replay ? [[fleet ? "van" : "vehicle", palette.van, true], ["rival", palette.rival, true]] as [string, string, boolean][] : []),
    ...routes.map((_, index): [string, string, boolean] => [
      routes.length === 1 ? routeLabel ?? "Route" : "Route " + (index + 1),
      palette.route[index % palette.route.length] ?? palette.route[0]!, false]),
  ];
  const description = "City grid with terrain, depot, " + stops.length + " stops and tunnels"
    + (routes.length ? ", " + routes.length + " route" + (routes.length > 1 ? "s" : "") : "")
    + (risk ? ", delay risk overlay" : "")
    + (fleet ? ", " + fleet.vans.length + " vans and the rival in slot " + fleet.slot + " turn " + fleet.turn
      : replay && !isFleetFrame(replay) ? ", vehicle and rival on turn " + replay.step : "");

  return (
    <div className="mapArea">
      <div className="mapBar">
        {chips}
          <div className="chip hoverChip" aria-live="polite">
            {hover && hoverTerrain ? <>
              <span className="mono">{hover[0]}, {hover[1]}</span>
              <span className="muted">{stopIndex >= 0 ? "Stop " + (stopIndex + 1) + " · " : ""}{hoverTerrain.name}</span>
              <strong>{hoverTerrain.name === "obstacle" ? "Impassable" : "Cost " + terrainCost[hoverTerrain.name as TerrainName]}</strong>
              {typeof hoverRisk === "number" && <span className="muted">Risk {Math.round(hoverRisk * 100)}%</span>}
              {hoverVans.length > 0 && <span className="muted">{hoverVans.map((van) => "V" + van.id + " (" + van.cargo + " aboard)").join(", ")}</span>}
            </> : <span className="muted">Point at a cell to inspect it</span>}
          </div>
      </div>
      <div className="mapCenter" ref={area}>
        <div className="mapFrame" style={{ width: cols * cellSize, height: rows * cellSize }}>
          <canvas ref={canvas} style={{ width: cols * cellSize, height: rows * cellSize }} role="img" aria-label={description}
            onPointerMove={inspect} onPointerLeave={() => setHover(null)} />
        </div>
      </div>
      <div className="mapBar bottom">
        <div className="chip legendChip" aria-label="Map legend">
          {legend.map(([label, color, round]) => (
            <span className="legendItem" key={label}>
              <span className={round ? "swatch round" : "swatch"} style={{ backgroundColor: color }} />{label}
            </span>
          ))}
          {risk && <span className="legendItem">0%<span className="riskScale" />100% delay</span>}
        </div>
      </div>
    </div>
  );
}
