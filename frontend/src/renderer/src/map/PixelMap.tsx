import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PlaybackBar } from "./PlaybackBar";
import {
  TILE,
  buildPixelRisk,
  buildPixelTerrain,
  depotSprite,
  parcelSprite,
  portalSprite,
  rivalTruckSprite,
  terrainNames,
  vanColors,
  vanSprite,
} from "./PixelAssets";
import { costToReach, prepareTrace, SearchPlayback, type PreparedTrace } from "./SearchTimeline";
import type {
  Cell,
  CityData,
  HoverInfo,
  MapActors,
  MapRoute,
  ParcelMarker,
  SearchColoring,
  SearchTrace,
} from "./Types";

const routeColors = ["#7ad68e", "#f0c467", "#6ec4cf", "#e66873", "#c4a3ff"];
const monoFont = '"JetBrains Mono", ui-monospace, Consolas, monospace';
const coloringNames: Record<SearchColoring, string> = { g: "g cost", order: "expansion order", layer: "parcels delivered" };

function adjacent(a: Cell, b: Cell): boolean {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= 1;
}

function cellCenter([r, c]: Cell, ox = 0): [number, number] {
  return [ox + (c + 0.5) * TILE, (r + 0.5) * TILE];
}

function searchFill(t: number): string {
  // Clean 5-stop perceptual ramp (flat per cell)
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.25) return "rgba(43, 116, 184, 0.52)";
  if (clamped < 0.5) return "rgba(54, 158, 168, 0.52)";
  if (clamped < 0.75) return "rgba(110, 204, 150, 0.52)";
  if (clamped < 0.9) return "rgba(240, 196, 103, 0.56)";
  return "rgba(235, 116, 94, 0.58)";
}

function drawRoute(ctx: CanvasRenderingContext2D, path: Cell[], color: string, now: number, ox = 0, limitSteps?: number) {
  const count = limitSteps === undefined ? path.length : Math.min(path.length, Math.max(0, limitSteps));
  if (count < 2) return;
  const trace = () => {
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const cell = path[i]!;
      const [x, y] = cellCenter(cell, ox);
      if (i > 0 && adjacent(path[i - 1]!, cell)) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
  };
  ctx.lineCap = "square";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#0a1216";
  ctx.lineWidth = 6;
  trace();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  trace();
  ctx.stroke();

  // A tunnel jump joins two distant cells: a dashed line shows where the route continues
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.lineCap = "butt";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 1; i < count; i++) {
    if (adjacent(path[i - 1]!, path[i]!)) continue;
    ctx.moveTo(...cellCenter(path[i - 1]!, ox));
    ctx.lineTo(...cellCenter(path[i]!, ox));
  }
  ctx.stroke();
  ctx.restore();

  const phase = Math.floor(now / 150);
  ctx.fillStyle = "#edf2ee";
  for (let i = 1; i < count; i++) {
    if ((i - phase) % 5 !== 0 || !adjacent(path[i - 1]!, path[i]!)) continue;
    const [x, y] = cellCenter(path[i]!, ox);
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }
}

function drawTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = "#edf2ee", scale = 1) {
  ctx.font = `600 ${6.5 * scale}px ${monoFont}`;
  const w = ctx.measureText(text).width + 6;
  ctx.fillStyle = "rgba(10, 18, 22, 0.92)";
  ctx.fillRect(x - w / 2, y - 5 * scale, w, 10 * scale);
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.3);
}

interface Entity {
  id: string;
  kind: "van" | "rival";
  n: number | null;
  cell: Cell;
  slot: number;
  cargo: number;
}

function entitiesOf(actors?: MapActors): Entity[] {
  if (!actors) return [];
  const list: Entity[] = [];
  if (actors.vans) {
    const seen = new Map<string, number>();
    for (const van of actors.vans) {
      const key = van.cell.join(",");
      const idx = seen.get(key) ?? 0;
      seen.set(key, idx + 1);
      list.push({ id: "v" + van.id, kind: "van", n: van.id, cell: van.cell, slot: idx, cargo: van.cargo ?? 0 });
    }
  } else if (actors.agent) {
    list.push({ id: "a", kind: "van", n: null, cell: actors.agent, slot: 0, cargo: 0 });
  }
  if (actors.rival) list.push({ id: "r", kind: "rival", n: null, cell: actors.rival, slot: 0, cargo: 0 });
  return list;
}

export interface PixelMapProps {
  city: CityData;
  routes?: MapRoute[];
  risk?: (number | null)[][];
  actors?: MapActors;
  parcels?: ParcelMarker[];
  deliveredMask?: number;
  search?: SearchTrace;
  compare?: SearchTrace;
  background?: string;
  /** Size of the text drawn on the map; above 1 for a projector. */
  textScale?: number;
  overlay?: ReactNode;
  hud?: ReactNode;
  describeCell?: (cell: Cell) => string | null;
  onHover?: (info: HoverInfo | null) => void;
}

export function PixelMap({
  city,
  routes = [],
  risk,
  actors,
  parcels,
  deliveredMask = 0,
  search,
  compare,
  background = "#0a1216",
  textScale = 1,
  overlay,
  hud,
  describeCell,
  onHover,
}: PixelMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cam = useRef({ s: 1, x: 0, y: 0, user: false });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const motion = useRef({
    disp: new Map<string, { x: number; y: number }>(),
    heading: new Map<string, number>(),
    trail: new Map<string, [number, number][]>(),
    lastCell: new Map<string, string>(),
    lastFrameTime: performance.now(),
  });
  const assets = useRef<{ terrain?: HTMLCanvasElement; risk?: HTMLCanvasElement | null }>({});
  const hoverKey = useRef("");
  const [grid, setGrid] = useState(true);
  const [labels, setLabels] = useState(true);
  const [showTunnels, setShowTunnels] = useState(true);
  const [coloring, setColoring] = useState<SearchColoring>("g");

  // Search playback support (works identically for single & side-by-side compare!)
  const playback = useMemo(() => new SearchPlayback(), []);
  const reach = useMemo(() => (search || compare ? costToReach(city) : null), [city, search, compare]);
  const prepared = useMemo<PreparedTrace[]>(() => {
    if (!reach) return [];
    return [search, compare].filter((t): t is SearchTrace => Boolean(t)).map((t) => prepareTrace(city, t, reach));
  }, [city, search, compare, reach]);

  useEffect(() => {
    if (prepared.length) playback.load(prepared.map((t) => t.cells.length), true);
  }, [prepared, playback]);

  const comparing = prepared.length > 1;
  const boardW = city.cols * TILE;
  const boardH = city.rows * TILE;
  const gapPx = 4 * TILE;
  const totalW = comparing ? boardW * 2 + gapPx : boardW;
  const totalH = boardH;

  const live = useRef({
    city, routes, risk, actors, parcels, deliveredMask, prepared, comparing, grid, labels, showTunnels, coloring, textScale,
    hoverCell: null as { board: number; cell: Cell } | null,
    describeCell,
    onHover,
  });
  live.current = {
    ...live.current,
    city, routes, risk, actors, parcels, deliveredMask, prepared, comparing, grid, labels, showTunnels, coloring, textScale,
    describeCell, onHover,
  };

  useEffect(() => { assets.current.terrain = buildPixelTerrain(city, grid); }, [city, grid]);
  useEffect(() => { assets.current.risk = risk ? buildPixelRisk(risk, city.rows, city.cols) : null; }, [risk, city.rows, city.cols]);

  const fit = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const box = wrap.getBoundingClientRect();
    const topPad = 56;
    const bottomPad = prepared.length > 0 ? 132 : 30;
    const sidePad = 32;
    const availW = Math.max(40, box.width - sidePad * 2);
    const availH = Math.max(40, box.height - topPad - bottomPad);
    const s = Math.max(0.2, Math.min(availW / totalW, availH / totalH));
    cam.current = { s, x: (box.width - totalW * s) / 2, y: topPad + (availH - totalH * s) / 2, user: false };
  }, [totalW, totalH, prepared.length]);

  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    const c = cam.current;
    const s = Math.min(8, Math.max(0.25, c.s * factor));
    const k = s / c.s;
    cam.current = { s, x: px - (px - c.x) * k, y: py - (py - c.y) * k, user: true };
  }, []);

  // Re-fit when switching between single and compare layout
  useEffect(() => { fit(); }, [comparing, fit]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const box = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(box.width * dpr);
      canvas.height = Math.round(box.height * dpr);
      if (!cam.current.user) fit();
    };
    const obs = new ResizeObserver(resize);
    obs.observe(wrap);
    resize();
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = canvas.getBoundingClientRect();
      zoomAt(event.deltaY < 0 ? 1.24 : 1 / 1.24, event.clientX - box.left, event.clientY - box.top);
    };
    const endDrag = () => { drag.current = null; };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("blur", endDrag);
    return () => {
      obs.disconnect();
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("blur", endDrag);
    };
  }, [fit, zoomAt]);

  // Main 60fps render loop
  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const canvas = canvasRef.current;
      const terrain = assets.current.terrain;
      if (!canvas || !terrain) return;

      const m = motion.current;
      const dt = Math.min(0.1, (now - m.lastFrameTime) / 1000);
      m.lastFrameTime = now;
      playback.tick(dt);

      const {
        city: inst, routes: rts, actors: act, parcels: prc, deliveredMask: dMask,
        prepared: traces, comparing: isComp, labels: showLbl, showTunnels: showTun, coloring: colMode, textScale: txt,
      } = live.current;
      const ctx = canvas.getContext("2d")!;
      const dpr = window.devicePixelRatio || 1;
      const c = cam.current;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * c.s, 0, 0, dpr * c.s, dpr * c.x, dpr * c.y);
      ctx.imageSmoothingEnabled = false;

      const boardOffsets = isComp ? [0, boardW + gapPx] : [0];
      const portalBright = Math.floor(now / 500) % 2 === 0;
      const beaconOn = Math.floor(now / 420) % 2 === 0;
      const sirenOn = Math.floor(now / 220) % 2 === 0;

      boardOffsets.forEach((ox, boardIdx) => {
        // Crisp 2px pixel board frame
        ctx.fillStyle = "#060b0e"; ctx.fillRect(ox - 5, -5, boardW + 10, boardH + 10);
        ctx.fillStyle = "#2f4d4b"; ctx.fillRect(ox - 3, -3, boardW + 6, boardH + 6);
        ctx.fillStyle = "#0a1216"; ctx.fillRect(ox - 1, -1, boardW + 2, boardH + 2);
        ctx.drawImage(terrain, ox, 0);

        // Coordinate ticks
        ctx.font = `500 ${6.5 * txt}px ${monoFont}`;
        ctx.fillStyle = "#6c8988";
        ctx.textAlign = "center"; ctx.textBaseline = "bottom";
        for (let col = 0; col < inst.cols; col += 5) ctx.fillText(String(col), ox + (col + 0.5) * TILE, -7);
        ctx.textAlign = "right"; ctx.textBaseline = "middle";
        for (let row = 0; row < inst.rows; row += 5) ctx.fillText(String(row), ox - 8, (row + 0.5) * TILE);

        if (isComp && traces[boardIdx]) {
          drawTag(ctx, traces[boardIdx]!.trace.label, ox + boardW / 2, -20, "#e6cfa8", txt * 1.6);
        }

        // Risk overlay
        if (assets.current.risk) ctx.drawImage(assets.current.risk, ox, 0);

        // Animated search expansion cells
        const trace = traces[boardIdx];
        if (trace) {
          const shown = Math.floor(playback.shown(boardIdx) + 1e-6);
          const total = Math.max(1, trace.cells.length);
          const frontierStart = Math.max(0, shown - Math.max(10, Math.floor(total * 0.04)));
          for (let i = 0; i < shown; i++) {
            const flat = trace.cells[i]!;
            const r = Math.floor(flat / inst.cols);
            const col = flat % inst.cols;
            const norm = colMode === "order"
              ? i / total
              : colMode === "layer"
                ? (trace.layers[i] ?? 0) / Math.max(1, inst.stops.length)
                : (trace.g[i] ?? 0) / Math.max(1, trace.maxG);
            ctx.fillStyle = searchFill(norm);
            ctx.fillRect(ox + col * TILE, r * TILE, TILE, TILE);
            if (i >= frontierStart) {
              ctx.strokeStyle = "#f0c467";
              ctx.lineWidth = 1;
              ctx.strokeRect(ox + col * TILE + 0.5, r * TILE + 0.5, TILE - 1, TILE - 1);
            }
          }
          const pathProg = playback.pathProgress(boardIdx);
          if (trace.trace.found && pathProg > 0) {
            const steps = Math.max(2, Math.ceil(trace.trace.path.length * pathProg));
            drawRoute(ctx, trace.trace.path, boardIdx === 0 ? "#7ad68e" : "#f0c467", now, ox, steps);
          }
        }

        // Tunnels
        if (showTun) {
          ctx.setLineDash([2, 5]);
          ctx.strokeStyle = "rgba(110, 196, 207, 0.34)";
          ctx.lineWidth = 1;
          inst.tunnels.forEach(([a, b]) => {
            ctx.beginPath();
            ctx.moveTo(...cellCenter(a, ox));
            ctx.lineTo(...cellCenter(b, ox));
            ctx.stroke();
          });
          ctx.setLineDash([]);
        }
        const pSpr = portalSprite(portalBright);
        inst.tunnels.forEach((pair) => pair.forEach((cell) => {
          const [px, py] = cellCenter(cell, ox);
          ctx.drawImage(pSpr, px - 8, py - 8, 16, 16);
        }));

        // Static routes (when not playing a found search trace)
        if (!trace?.trace.found) {
          rts.forEach((r, idx) => drawRoute(ctx, r.path, r.color ?? routeColors[idx % routeColors.length]!, now, ox));
        }

        // Schedule parcel crates
        if (prc && prc.length > 0) {
          for (const item of prc) {
            const [px, py] = cellCenter(item.cell, ox);
            ctx.drawImage(parcelSprite(item.color), px - 4, py - 4, 8, 8);
          }
        }

        // Depot (16x16 guildhall) & Stops (1-6, turning into green checkmarks when delivered)
        const [dx, dy] = cellCenter(inst.start, ox);
        ctx.drawImage(depotSprite(), dx - 8, dy - 8, 16, 16);
        if (showLbl) drawTag(ctx, "DEPOT", dx, dy - 13, "#e6cfa8", txt);

        inst.stops.forEach((cell, i) => {
          const [sx, sy] = cellCenter(cell, ox);
          const done = Boolean(dMask & (1 << i));
          ctx.fillStyle = "#121518"; ctx.fillRect(sx - 10, sy - 10, 20, 20);
          ctx.fillStyle = done ? "#7ad68e" : "#f0c467"; ctx.fillRect(sx - 9, sy - 9, 18, 18);
          ctx.fillStyle = done ? "#b2f0be" : "#fce2a6"; ctx.fillRect(sx - 9, sy - 9, 18, 2);
          ctx.font = `700 15px ${monoFont}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillStyle = "#171513"; ctx.fillText(done ? "✓" : String(i + 1), sx, sy + 1);
        });

        // Live actors (only on primary board)
        if (boardIdx === 0) {
          const entities = entitiesOf(act);
          if (!act) { m.trail.clear(); m.lastCell.clear(); m.disp.clear(); m.heading.clear(); }
          for (const e of entities) {
            const tx = e.cell[1] + 0.5;
            const ty = e.cell[0] + 0.5;
            let d = m.disp.get(e.id);
            if (!d || Math.hypot(d.x - tx, d.y - ty) > 6) {
              d = { x: tx, y: ty };
              m.disp.set(e.id, d);
            }
            const ddx = tx - d.x;
            const ddy = ty - d.y;
            if (Math.hypot(ddx, ddy) > 0.05) {
              // Snap heading to 4 cardinal directions for crisp pixel-art van rotation
              const angle = Math.abs(ddx) >= Math.abs(ddy)
                ? (ddx >= 0 ? 0 : Math.PI)
                : (ddy >= 0 ? Math.PI / 2 : -Math.PI / 2);
              m.heading.set(e.id, angle);
            }
            d.x += ddx * 0.24;
            d.y += ddy * 0.24;
            const key = e.cell.join(",");
            if (m.lastCell.get(e.id) !== key) {
              m.lastCell.set(e.id, key);
              const list = m.trail.get(e.id) ?? [];
              list.push([tx, ty]);
              if (list.length > 16) list.shift();
              m.trail.set(e.id, list);
            }
          }

          // Fading trails
          for (const e of entities) {
            const list = m.trail.get(e.id) ?? [];
            ctx.fillStyle = e.kind === "rival" ? "#e66873" : vanColors[(e.n ?? 0) % vanColors.length]!;
            list.forEach(([tx, ty], i) => {
              ctx.globalAlpha = 0.16 + 0.5 * (i / list.length);
              ctx.fillRect(ox + tx * TILE - 1.5, ty * TILE - 1.5, 3, 3);
            });
            ctx.globalAlpha = 1;
          }

          // Sprites (directional 16x16 delivery vans & rival interceptor truck with 3x3 danger zone)
          for (const e of entities) {
            const d = m.disp.get(e.id)!;
            const ex = ox + d.x * TILE + e.slot * 3;
            const ey = d.y * TILE + e.slot * -2;
            const heading = m.heading.get(e.id) ?? 0;
            if (e.kind === "rival") {
              ctx.strokeStyle = "rgba(230, 104, 115, 0.4)";
              ctx.setLineDash([3, 3]);
              ctx.lineWidth = 1;
              ctx.strokeRect(ex - TILE * 1.5, ey - TILE * 1.5, TILE * 3, TILE * 3);
              ctx.setLineDash([]);
              ctx.save();
              ctx.translate(ex, ey);
              ctx.rotate(heading);
              ctx.drawImage(rivalTruckSprite(sirenOn), -8, -8, 16, 16);
              ctx.restore();
              if (showLbl) drawTag(ctx, "RIVAL", ex, ey - 13, "#e66873", txt);
            } else {
              ctx.save();
              ctx.translate(ex, ey);
              ctx.rotate(heading);
              ctx.drawImage(vanSprite(vanColors[(e.n ?? 0) % vanColors.length]!, beaconOn), -8, -8, 16, 16);
              ctx.restore();
              if (e.cargo > 0) {
                ctx.fillStyle = "#121518"; ctx.fillRect(ex + 3, ey - 8, 5, 5);
                ctx.fillStyle = "#f0c467"; ctx.fillRect(ex + 4, ey - 7, 3, 3);
              }
              if (showLbl) drawTag(ctx, e.n === null ? "VAN" : "V" + e.n, ex, ey - 13, "#7ad68e", txt);
            }
          }
        }

        // Hover cursor outline
        const h = live.current.hoverCell;
        if (h && h.board === boardIdx) {
          ctx.strokeStyle = "#f4f4f5";
          ctx.lineWidth = 1.4;
          ctx.strokeRect(ox + h.cell[1] * TILE + 0.5, h.cell[0] * TILE + 0.5, TILE - 1, TILE - 1);
        }
      });
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [boardW, boardH, gapPx, playback]);

  function pickCell(event: React.PointerEvent<HTMLCanvasElement>): { board: number; cell: Cell } | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const box = canvas.getBoundingClientRect();
    const c = cam.current;
    const wx = (event.clientX - box.left - c.x) / c.s;
    const wy = (event.clientY - box.top - c.y) / c.s;
    const row = Math.floor(wy / TILE);
    if (row < 0 || row >= city.rows) return null;
    const boardOffsets = comparing ? [0, boardW + gapPx] : [0];
    for (let b = 0; b < boardOffsets.length; b++) {
      const col = Math.floor((wx - boardOffsets[b]!) / TILE);
      if (col >= 0 && col < city.cols) return { board: b, cell: [row, col] };
    }
    return null;
  }

  function emitHover(picked: { board: number; cell: Cell } | null) {
    live.current.hoverCell = picked;
    const key = picked ? `${picked.board}:${picked.cell[0]},${picked.cell[1]}` : "";
    if (key === hoverKey.current) return;
    hoverKey.current = key;
    if (!live.current.onHover) return;
    if (!picked) {
      live.current.onHover(null);
      return;
    }
    const [r, c] = picked.cell;
    const v = city.grid[r]?.[c] ?? -1;
    const blocked = v < 0 || v >= terrainNames.length;
    const terrain: "obstacle" | (typeof terrainNames)[number] = blocked ? "obstacle" : terrainNames[v]!;
    const costText = terrain === "obstacle" ? "Impassable" : "Entry cost " + city.terrainCost[terrain];
    const lines: { text: string; tone?: string }[] = [];
    if (city.start[0] === r && city.start[1] === c) lines.push({ text: "Depot", tone: "depot" });
    const stopIdx = city.stops.findIndex(([sr, sc]) => sr === r && sc === c);
    if (stopIdx >= 0) lines.push({ text: "Stop " + (stopIdx + 1), tone: "stop" });
    if (city.tunnels.some((pair) => pair.some(([tr, tc]) => tr === r && tc === c))) lines.push({ text: "Tunnel portal", tone: "tunnel" });
    const cellRisk = risk?.[r]?.[c];
    if (typeof cellRisk === "number") lines.push({ text: "Delay risk " + Math.round(cellRisk * 100) + "%" });
    const extra = live.current.describeCell?.(picked.cell);
    if (extra) lines.push({ text: extra });
    live.current.onHover({
      cell: picked.cell,
      board: picked.board,
      terrain,
      cost: costText,
      blocked,
      lines,
    });
  }

  return (
    <div className="cityMap pixelMap" ref={wrapRef} style={{ background }}>
      <canvas
        ref={canvasRef}
        className="cityCanvas"
        style={{ width: "100%", height: "100%", cursor: drag.current ? "grabbing" : "grab" }}
        role="img"
        aria-label={`Pixel delivery map, ${city.rows} by ${city.cols} cells`}
        onPointerDown={(event) => {
          event.preventDefault();
          drag.current = { x: event.clientX, y: event.clientY };
          emitHover(null);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}
        onPointerMove={(event) => {
          if (drag.current) {
            const c = cam.current;
            cam.current = { ...c, x: c.x + event.clientX - drag.current.x, y: c.y + event.clientY - drag.current.y, user: true };
            drag.current = { x: event.clientX, y: event.clientY };
            return;
          }
          emitHover(pickCell(event));
        }}
        onPointerLeave={() => emitHover(null)}
      />

      <div className="mapHud top">
        <div className="hudLeft">{hud}</div>
        <div className="hudRight">
          <div className="segmented" role="group" aria-label="Zoom">
            <button type="button" title="Zoom in" aria-label="Zoom in"
              onClick={() => { const b = wrapRef.current?.getBoundingClientRect(); if (b) zoomAt(1.35, b.width / 2, b.height / 2); }}>+</button>
            <button type="button" title="Zoom out" aria-label="Zoom out"
              onClick={() => { const b = wrapRef.current?.getBoundingClientRect(); if (b) zoomAt(1 / 1.35, b.width / 2, b.height / 2); }}>−</button>
            <button type="button" title="Fit map to view" aria-label="Fit map" onClick={fit}>Fit</button>
          </div>
          <div className="segmented" role="group" aria-label="Layers">
            <button type="button" aria-pressed={grid} onClick={() => setGrid((v) => !v)}>Grid</button>
            <button type="button" aria-pressed={showTunnels} onClick={() => setShowTunnels((v) => !v)}>Tunnels</button>
            <button type="button" aria-pressed={labels} onClick={() => setLabels((v) => !v)}>Labels</button>
          </div>
        </div>
      </div>

      {overlay}

      {prepared.length > 0 && (
        <PlaybackBar
          city={city}
          playback={playback}
          traces={prepared}
          coloring={coloring}
          onColoring={setColoring}
          scaleLabel={coloringNames[coloring]}
          beside={false}
        />
      )}
    </div>
  );
}
