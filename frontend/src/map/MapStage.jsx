import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { TILE, buildRisk, buildTerrain, courierSprite, depotSprite, slimeSprite, terrainNames, vanColors } from "./pixel.js";

const routeColors = ["#7ad68e", "#f0c467", "#6ec4cf", "#e66873", "#c4a3ff"];
const font = '"Pixelify Sans", "Inter", monospace';
const mono = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
const layerNames = [["routes", "Routes"], ["trails", "Trails"], ["tunnels", "Tunnels"], ["labels", "Labels"], ["risk", "Risk"]];

function adjacent(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= 1; }
const centre = ([r, c]) => [(c + 0.5) * TILE, (r + 0.5) * TILE];

function drawPath(ctx, path, color, now) {
  const trace = () => {
    ctx.beginPath();
    path.forEach((cell, i) => {
      const [x, y] = centre(cell);
      if (i > 0 && adjacent(path[i - 1], cell)) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
  };
  ctx.lineCap = "square"; ctx.lineJoin = "round";
  ctx.strokeStyle = "#0a1216"; ctx.lineWidth = 6; trace(); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = 3; trace(); ctx.stroke();
  const phase = Math.floor(now / 160);
  ctx.fillStyle = "#edf2ee";
  path.forEach((cell, i) => {
    if ((i - phase) % 5 !== 0 || i === 0 || !adjacent(path[i - 1], cell)) return;
    const [x, y] = centre(cell); ctx.fillRect(x - 1, y - 1, 2, 2);
  });
}

function drawTag(ctx, text, x, y, color = "#edf2ee") {
  ctx.font = `600 6.5px ${mono}`;
  const w = ctx.measureText(text).width + 6;
  ctx.fillStyle = "rgba(10, 18, 22, 0.9)";
  ctx.fillRect(x - w / 2, y - 5, w, 10);
  ctx.fillStyle = color;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.3);
}

function entitiesOf(replay) {
  if (!replay) return [];
  const list = [];
  if (replay.vans) {
    const seen = new Map();
    for (const van of replay.vans) {
      const key = van.cell.join(",");
      const index = seen.get(key) ?? 0; seen.set(key, index + 1);
      list.push({ id: "v" + van.id, kind: "van", n: van.id, cell: van.cell, slot: index, cargo: van.cargo });
    }
  } else if (replay.agent) list.push({ id: "a", kind: "van", n: null, cell: replay.agent, slot: 0, cargo: 0 });
  if (replay.rival) list.push({ id: "r", kind: "rival", cell: replay.rival, slot: 0 });
  return list;
}

export function MapStage({ instance, routes = [], risk, replay, routeLabel }) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const cam = useRef({ s: 1, x: 0, y: 0, user: false });
  const live = useRef({});
  const assets = useRef({});
  const motion = useRef({ disp: new Map(), trail: new Map(), lastCell: new Map(), lastT: -1, popups: [] });
  const [layers, setLayers] = useState({ routes: true, trails: true, tunnels: true, labels: true, risk: true });
  const [hover, setHover] = useState(null);
  const { rows, cols } = instance;
  const W = cols * TILE, H = rows * TILE;

  live.current = { ...live.current, instance, routes, risk, replay, layers };

  useEffect(() => { assets.current.terrain = buildTerrain(instance); }, [instance]);
  useEffect(() => { assets.current.risk = risk ? buildRisk(risk, rows, cols) : null; }, [risk, rows, cols]);
  useEffect(() => { void document.fonts?.load(`600 8px "Pixelify Sans"`); }, []);

  // Spawn floating pixel event pop-ups on Rival events
  useEffect(() => {
    if (!replay) return;
    const now = performance.now();
    const list = motion.current.popups;
    const push = (cell, text, color) => {
      if (!cell) return;
      list.push({ cell, text, color, born: now });
      if (list.length > 14) list.shift();
    };
    if (replay.vans && Array.isArray(replay.events)) {
      const vanMap = new Map(replay.vans.map((v) => [v.id, v.cell]));
      for (const ev of replay.events) {
        const cell = vanMap.get(ev.vehicle) ?? replay.rival;
        if (ev.type === "delivered") push(cell, "+1 P" + ev.parcel, "#7ad68e");
        else if (ev.type === "theft") push(cell, "Stolen!", "#e66873");
        else if (ev.type === "blocked") push(cell, "Blocked", "#e66873");
        else if (ev.type === "slip") push(cell, "Slip", "#f0c467");
      }
    } else {
      if (replay.theft) push(replay.agent, "Stolen!", "#e66873");
      else if (replay.slipped) push(replay.agent, "Slip", "#f0c467");
    }
  }, [replay]);

  const fit = useCallback(() => {
    const box = wrapRef.current.getBoundingClientRect();
    const topPad = 52, bottomPad = 34, sidePad = 30;
    const availW = Math.max(40, box.width - sidePad * 2);
    const availH = Math.max(40, box.height - topPad - bottomPad);
    const s = Math.max(0.2, Math.min(availW / W, availH / H));
    cam.current = { s, x: (box.width - W * s) / 2, y: topPad + (availH - H * s) / 2, user: false };
  }, [W, H]);

  const zoomAt = useCallback((factor, px, py) => {
    const c = cam.current;
    const s = Math.min(8, Math.max(0.3, c.s * factor));
    const k = s / c.s;
    cam.current = { s, x: px - (px - c.x) * k, y: py - (py - c.y) * k, user: true };
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current, canvas = canvasRef.current;
    const resize = () => {
      const box = wrap.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(box.width * dpr); canvas.height = Math.round(box.height * dpr);
      if (!cam.current.user) fit();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrap); resize();
    const wheel = (event) => {
      event.preventDefault();
      const box = canvas.getBoundingClientRect();
      zoomAt(event.deltaY < 0 ? 1.15 : 1 / 1.15, event.clientX - box.left, event.clientY - box.top);
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => { observer.disconnect(); canvas.removeEventListener("wheel", wheel); };
  }, [fit, zoomAt]);

  useEffect(() => {
    let raf = 0;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const canvas = canvasRef.current;
      if (!canvas || !assets.current.terrain) return;
      const { instance: inst, routes: rts, replay: rep, layers: lay } = live.current;
      const ctx = canvas.getContext("2d");
      const dpr = window.devicePixelRatio || 1, c = cam.current;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * c.s, 0, 0, dpr * c.s, dpr * c.x, dpr * c.y);
      ctx.imageSmoothingEnabled = false;

      // Crisp 2px pixel-art border frame
      ctx.fillStyle = "#060b0e"; ctx.fillRect(-5, -5, W + 10, H + 10);
      ctx.fillStyle = "#2f4d4b"; ctx.fillRect(-3, -3, W + 6, H + 6);
      ctx.fillStyle = "#0a1216"; ctx.fillRect(-1, -1, W + 2, H + 2);
      ctx.drawImage(assets.current.terrain, 0, 0);

      // Clean coordinate ticks (0, 5, 10...)
      ctx.font = `500 6.5px ${mono}`;
      ctx.fillStyle = "#5c7a78";
      ctx.textAlign = "center"; ctx.textBaseline = "bottom";
      for (let col = 0; col < inst.cols; col += 5) ctx.fillText(String(col), (col + 0.5) * TILE, -7);
      ctx.textAlign = "right"; ctx.textBaseline = "middle";
      for (let row = 0; row < inst.rows; row += 5) ctx.fillText(String(row), -8, (row + 0.5) * TILE);

      if (lay.risk && assets.current.risk) ctx.drawImage(assets.current.risk, 0, 0);

      // Tunnels (subtle dashed links + stone rune portals)
      const pulse = 0.5 + 0.5 * Math.sin(now / 420);
      if (lay.tunnels) {
        ctx.setLineDash([2, 5]); ctx.strokeStyle = "rgba(110, 196, 207, 0.32)"; ctx.lineWidth = 1;
        inst.tunnels.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(...centre(a)); ctx.lineTo(...centre(b)); ctx.stroke(); });
        ctx.setLineDash([]);
      }
      inst.tunnels.forEach((pair) => pair.forEach((cell) => {
        const [x, y] = centre(cell);
        ctx.fillStyle = "#0c1c24"; ctx.fillRect(x - 6, y - 6, 12, 12);
        ctx.strokeStyle = "#6ec4cf"; ctx.lineWidth = 1.4;
        ctx.strokeRect(x - 5.5, y - 5.5, 11, 11);
        ctx.fillStyle = pulse > 0.5 ? "#a6ecf0" : "#6ec4cf";
        ctx.fillRect(x - 2, y - 2, 4, 4);
      }));

      // Routes
      if (lay.routes) rts.forEach((path, i) => drawPath(ctx, path, routeColors[i % routeColors.length], now));

      // Replay interpolation & trails
      const m = motion.current;
      const entities = entitiesOf(rep);
      const t = rep ? (rep.slot ?? 0) * 1000 + (rep.turn ?? rep.step ?? 0) : -1;
      if (!rep || t < m.lastT) { m.trail.clear(); m.lastCell.clear(); m.popups = []; if (!rep) m.disp.clear(); }
      m.lastT = t;
      for (const e of entities) {
        const tx = e.cell[1] + 0.5, ty = e.cell[0] + 0.5;
        let d = m.disp.get(e.id);
        if (!d || Math.hypot(d.x - tx, d.y - ty) > 6) { d = { x: tx, y: ty }; m.disp.set(e.id, d); }
        d.x += (tx - d.x) * 0.22; d.y += (ty - d.y) * 0.22;
        const key = e.cell.join(",");
        if (m.lastCell.get(e.id) !== key) {
          m.lastCell.set(e.id, key);
          const list = m.trail.get(e.id) ?? []; list.push([tx, ty]); if (list.length > 16) list.shift(); m.trail.set(e.id, list);
        }
      }
      if (lay.trails) for (const e of entities) {
        const list = m.trail.get(e.id) ?? [];
        ctx.fillStyle = e.kind === "rival" ? "#e66873" : vanColors[(e.n ?? 0) % vanColors.length];
        list.forEach(([x, y], i) => { ctx.globalAlpha = 0.16 + 0.52 * (i / list.length); ctx.fillRect(x * TILE - 1.5, y * TILE - 1.5, 3, 3); });
        ctx.globalAlpha = 1;
      }

      // Depot (16x16 guildhall) & Stops (1-6, turning into green checkmarks when delivered!)
      const [dx, dy] = centre(inst.start);
      ctx.drawImage(depotSprite(), dx - 8, dy - 8, 16, 16);
      if (lay.labels) drawTag(ctx, "DEPOT", dx, dy - 13, "#e6cfa8");

      const deliveredMask = typeof rep?.deliveredMask === "number" ? rep.deliveredMask : 0;
      inst.stops.forEach((cell, i) => {
        const [x, y] = centre(cell);
        const done = Boolean(deliveredMask & (1 << i));
        ctx.fillStyle = "#121518"; ctx.fillRect(x - 7, y - 7, 14, 14);
        ctx.fillStyle = done ? "#7ad68e" : "#f0c467"; ctx.fillRect(x - 6, y - 6, 12, 12);
        ctx.fillStyle = done ? "#b2f0be" : "#fce2a6"; ctx.fillRect(x - 6, y - 6, 12, 2);
        ctx.font = `700 9px ${font}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "#171513"; ctx.fillText(done ? "✓" : String(i + 1), x, y + 0.6);
      });

      // Live 16x16 couriers & rival slime with 3x3 danger zone
      for (const e of entities) {
        const d = m.disp.get(e.id);
        const ox = e.slot * 3, oy = e.slot * -2;
        const x = d.x * TILE + ox, y = d.y * TILE + oy;
        ctx.fillStyle = "rgba(0,0,0,0.42)"; ctx.fillRect(x - 5, y + 5, 10, 2.5);
        if (e.kind === "rival") {
          ctx.strokeStyle = "rgba(230, 104, 115, 0.35)"; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
          ctx.strokeRect(x - TILE * 1.5, y - TILE * 1.5, TILE * 3, TILE * 3);
          ctx.setLineDash([]);
          ctx.drawImage(slimeSprite(), x - 8, y - 8 + Math.round(Math.sin(now / 240)), 16, 16);
          if (lay.labels) drawTag(ctx, "RIVAL", x, y - 13, "#e66873");
        } else {
          ctx.drawImage(courierSprite(vanColors[(e.n ?? 0) % vanColors.length]), x - 8, y - 8, 16, 16);
          if (e.cargo > 0) {
            ctx.fillStyle = "#121518"; ctx.fillRect(x + 3, y - 8, 5, 5);
            ctx.fillStyle = "#f0c467"; ctx.fillRect(x + 4, y - 7, 3, 3);
          }
          if (lay.labels) drawTag(ctx, e.n === null ? "VAN" : "V" + e.n, x, y - 13, "#7ad68e");
        }
      }

      // Floating pixel event pop-ups
      m.popups = m.popups.filter((p) => now - p.born < 1300);
      for (const p of m.popups) {
        const age = (now - p.born) / 1300;
        const [px, py] = centre(p.cell);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - age * age);
        drawTag(ctx, p.text, px, py - 12 - age * 16, p.color);
        ctx.restore();
      }

      const h = live.current.hoverCell;
      if (h) { ctx.strokeStyle = "#edf2ee"; ctx.lineWidth = 1.2; ctx.strokeRect(h[1] * TILE + 0.5, h[0] * TILE + 0.5, TILE - 1, TILE - 1); }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [W, H]);

  const drag = useRef(null);
  useEffect(() => {
    const endDrag = () => { drag.current = null; };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("blur", endDrag);
    return () => { window.removeEventListener("pointerup", endDrag); window.removeEventListener("blur", endDrag); };
  }, []);

  function cellAt(event) {
    const box = canvasRef.current.getBoundingClientRect(), c = cam.current;
    const col = Math.floor(((event.clientX - box.left - c.x) / c.s) / TILE);
    const row = Math.floor(((event.clientY - box.top - c.y) / c.s) / TILE);
    return row >= 0 && row < rows && col >= 0 && col < cols ? [row, col] : null;
  }
  function onMove(event) {
    if (drag.current) {
      const c = cam.current;
      cam.current = { ...c, x: c.x + event.clientX - drag.current.x, y: c.y + event.clientY - drag.current.y, user: true };
      drag.current = { x: event.clientX, y: event.clientY };
      return;
    }
    const cell = cellAt(event);
    live.current.hoverCell = cell;
    const box = wrapRef.current.getBoundingClientRect();
    setHover(cell ? { cell, x: event.clientX - box.left, y: event.clientY - box.top } : null);
  }

  const info = (() => {
    if (!hover) return null;
    const [r, c] = hover.cell, name = terrainNames[instance.grid[r][c]] ?? "obstacle";
    const stop = instance.stops.findIndex(([sr, sc]) => sr === r && sc === c);
    const portal = instance.tunnels.some((pair) => pair.some(([pr, pc]) => pr === r && pc === c));
    const risk_ = risk?.[r][c];
    const vans = replay?.vans?.filter((van) => van.cell[0] === r && van.cell[1] === c) ?? [];
    const agentHere = Boolean(replay?.agent && replay.agent[0] === r && replay.agent[1] === c);
    const rivalHere = Boolean(replay?.rival && replay.rival[0] === r && replay.rival[1] === c);
    return {
      r, c, name, stop, portal, risk: risk_, vans, agentHere, rivalHere,
      depot: instance.start[0] === r && instance.start[1] === c,
      cost: name === "obstacle" ? null : instance.terrainCost[name],
    };
  })();

  const tipW = 185, tipH = 112;
  const stageW = wrapRef.current?.clientWidth ?? 600;
  const stageH = wrapRef.current?.clientHeight ?? 500;
  const tipLeft = hover ? Math.max(8, Math.min(hover.x + 16, stageW - tipW - 46)) : 0;
  const tipTop = hover ? Math.max(46, Math.min(hover.y - 8, stageH - tipH - 12)) : 0;

  const aria = "City grid showing terrain, depot, delivery stops, tunnels and " + routes.length + " routes" + (risk ? " with delay risk overlay" : "") +
    (replay ? (replay.vans ? ", with " + replay.vans.length + " vans and the rival" : ", with the vehicle and the rival") : "");

  return (
    <div className="stage" ref={wrapRef}>
      <canvas ref={canvasRef} role="img" aria-label={aria} className="stageCanvas"
        onPointerDown={(event) => {
          event.preventDefault();
          drag.current = { x: event.clientX, y: event.clientY };
          live.current.hoverCell = null;
          setHover(null);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}
        onPointerMove={onMove}
        onPointerLeave={() => { live.current.hoverCell = null; setHover(null); }} />
      <div className="stageLayers" role="group" aria-label="Map layers">
        {layerNames.filter(([key]) => key !== "risk" || risk).map(([key, name]) => (
          <button key={key} type="button" className="chip" aria-pressed={layers[key]}
            onClick={() => setLayers({ ...layers, [key]: !layers[key] })}>{name}</button>
        ))}
      </div>
      <div className="stageZoom">
        <button type="button" aria-label="Zoom in" onClick={() => { const b = wrapRef.current.getBoundingClientRect(); zoomAt(1.3, b.width / 2, b.height / 2); }}><ZoomIn size={16} /></button>
        <button type="button" aria-label="Zoom out" onClick={() => { const b = wrapRef.current.getBoundingClientRect(); zoomAt(1 / 1.3, b.width / 2, b.height / 2); }}><ZoomOut size={16} /></button>
        <button type="button" aria-label="Fit map to view" onClick={fit}><Maximize size={16} /></button>
      </div>
      {routes.length > 0 && <div className="stageRoute px">{routeLabel ?? "Route"}</div>}
      <div className="stageHint">Scroll to zoom · drag to pan</div>
      {info && (
        <div className="tooltip px" style={{ left: tipLeft, top: tipTop }}>
          <strong>{info.depot ? "Depot" : info.stop >= 0 ? "Stop " + (info.stop + 1) : info.portal ? "Tunnel portal" : info.name}</strong>
          <span>({info.r}, {info.c}) · {info.name}</span>
          <span>{info.cost === null ? "Impassable" : "Entry cost " + info.cost}</span>
          {typeof info.risk === "number" && <span>Delay risk {Math.round(info.risk * 100)}%</span>}
          {info.agentHere && <span style={{ color: "var(--agent)" }}>Delivery vehicle</span>}
          {info.vans.map((van) => <span key={van.id} style={{ color: "var(--agent)" }}>V{van.id} · {van.cargo} aboard</span>)}
          {info.rivalHere && <span style={{ color: "var(--rival)" }}>Rival agent</span>}
        </div>
      )}
    </div>
  );
}
