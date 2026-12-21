import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { TILE, buildRisk, buildTerrain, courierSprite, depotSprite, slimeSprite, terrainNames, vanColors } from "./pixel.js";

const routeColors = ["#c6f36b", "#ffd189", "#fa99ca", "#8adcf9", "#b3a4ff"];
const font = '"Pixelify Sans", "Inter", monospace';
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
  ctx.strokeStyle = "rgba(8,14,12,.85)"; ctx.lineWidth = 6; trace(); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = 3; trace(); ctx.stroke();
  const phase = Math.floor(now / 140);
  ctx.fillStyle = "#fff";
  path.forEach((cell, i) => {
    if ((i - phase) % 4 !== 0 || i === 0 || !adjacent(path[i - 1], cell)) return;
    const [x, y] = centre(cell); ctx.fillRect(x - 1, y - 1, 2, 2);
  });
}

function label(ctx, text, x, y, color = "#fff", size = 7) {
  ctx.font = `600 ${size}px ${font}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = 2.5; ctx.strokeStyle = "rgba(8,14,12,.95)"; ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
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
  } else if (replay.agent) list.push({ id: "a", kind: "van", n: null, cell: replay.agent, slot: 0 });
  if (replay.rival) list.push({ id: "r", kind: "rival", cell: replay.rival, slot: 0 });
  return list;
}

export function MapStage({ instance, routes = [], risk, replay, routeLabel }) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const cam = useRef({ s: 1, x: 0, y: 0, user: false });
  const live = useRef({});
  const assets = useRef({});
  const motion = useRef({ disp: new Map(), trail: new Map(), lastCell: new Map(), lastT: -1 });
  const [layers, setLayers] = useState({ routes: true, trails: true, tunnels: true, labels: true, risk: true });
  const [hover, setHover] = useState(null);
  const { rows, cols } = instance;
  const W = cols * TILE, H = rows * TILE;

  live.current = { ...live.current, instance, routes, risk, replay, layers };

  useEffect(() => { assets.current.terrain = buildTerrain(instance); }, [instance]);
  useEffect(() => { assets.current.risk = risk ? buildRisk(risk, rows, cols) : null; }, [risk, rows, cols]);
  useEffect(() => { void document.fonts?.load(`600 8px "Pixelify Sans"`); }, []);

  const fit = useCallback(() => {
    const box = wrapRef.current.getBoundingClientRect();
    const topPad = 48, bottomPad = 32, sidePad = 24;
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

      ctx.fillStyle = "#1a1921"; ctx.fillRect(-7, -7, W + 14, H + 14);
      ctx.fillStyle = "#405d4f"; ctx.fillRect(-5, -5, W + 10, H + 10);
      ctx.fillStyle = "#47877a"; ctx.fillRect(-5, -5, W + 10, 1.5);
      ctx.fillStyle = "#1a1921"; ctx.fillRect(-2, -2, W + 4, H + 4);
      ctx.drawImage(assets.current.terrain, 0, 0);
      if (lay.risk && assets.current.risk) ctx.drawImage(assets.current.risk, 0, 0);

      const pulse = 0.5 + 0.5 * Math.sin(now / 380);
      if (lay.tunnels) {
        ctx.setLineDash([2, 4]); ctx.strokeStyle = "rgba(101,177,184,.35)"; ctx.lineWidth = 1;
        inst.tunnels.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(...centre(a)); ctx.lineTo(...centre(b)); ctx.stroke(); });
        ctx.setLineDash([]);
      }
      inst.tunnels.forEach((pair) => pair.forEach((cell) => {
        const [x, y] = centre(cell), r = 5 + pulse * 1.5;
        ctx.fillStyle = "rgba(14,30,40,.9)"; ctx.fillRect(x - 6, y - 6, 12, 12);
        ctx.strokeStyle = `rgba(101,177,184,${0.6 + pulse * 0.4})`; ctx.lineWidth = 1.5; ctx.strokeRect(x - r + 0.5, y - r + 0.5, 2 * r - 1, 2 * r - 1);
        ctx.fillStyle = "#a6f2e4"; ctx.fillRect(x - 1, y - 1, 2, 2);
      }));

      if (lay.routes) rts.forEach((path, i) => drawPath(ctx, path, routeColors[i % routeColors.length], now));

      const m = motion.current;
      const entities = entitiesOf(rep);
      const t = rep ? (rep.slot ?? 0) * 1000 + (rep.turn ?? rep.step ?? 0) : -1;
      if (!rep || t < m.lastT) { m.trail.clear(); m.lastCell.clear(); if (!rep) m.disp.clear(); }
      m.lastT = t;
      for (const e of entities) {
        const tx = e.cell[1] + 0.5, ty = e.cell[0] + 0.5;
        let d = m.disp.get(e.id);
        if (!d || Math.hypot(d.x - tx, d.y - ty) > 6) { d = { x: tx, y: ty }; m.disp.set(e.id, d); }
        d.x += (tx - d.x) * 0.2; d.y += (ty - d.y) * 0.2;
        const key = e.cell.join(",");
        if (m.lastCell.get(e.id) !== key) {
          m.lastCell.set(e.id, key);
          const list = m.trail.get(e.id) ?? []; list.push([tx, ty]); if (list.length > 16) list.shift(); m.trail.set(e.id, list);
        }
      }
      if (lay.trails) for (const e of entities) {
        const list = m.trail.get(e.id) ?? [];
        ctx.fillStyle = e.kind === "rival" ? "#ff6b7a" : vanColors[(e.n ?? 0) % vanColors.length];
        list.forEach(([x, y], i) => { ctx.globalAlpha = 0.12 + 0.5 * (i / list.length); ctx.fillRect(x * TILE - 1.5, y * TILE - 1.5, 3, 3); });
        ctx.globalAlpha = 1;
      }

      const [dx, dy] = centre(inst.start);
      ctx.drawImage(depotSprite(), dx - 8, dy - 9, 16, 16);
      if (lay.labels) label(ctx, "DEPOT", dx, dy - 12, "#e5caaa", 6);
      inst.stops.forEach((cell, i) => {
        const [x, y] = centre(cell);
        ctx.fillStyle = "#1a1921"; ctx.fillRect(x - 7, y - 7, 14, 14);
        ctx.fillStyle = "#ffc861"; ctx.fillRect(x - 6, y - 6, 12, 12);
        ctx.fillStyle = "#fff0b8"; ctx.fillRect(x - 6, y - 6, 12, 2);
        ctx.font = `700 9px ${font}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "#1b1a20"; ctx.fillText(String(i + 1), x, y + 0.5);
      });

      for (const e of entities) {
        const d = m.disp.get(e.id);
        const ox = e.slot * 3, oy = e.slot * -2;
        const x = d.x * TILE + ox, y = d.y * TILE + oy;
        ctx.fillStyle = "rgba(0,0,0,.4)"; ctx.fillRect(x - 5, y + 5, 10, 3);
        if (e.kind === "rival") {
          ctx.strokeStyle = `rgba(255,107,122,${0.4 + pulse * 0.5})`; ctx.lineWidth = 1.5;
          ctx.strokeRect(x - 9, y - 9, 18, 18);
          ctx.drawImage(slimeSprite(), x - 8, y - 8 + Math.round(Math.sin(now / 220)), 16, 16);
          if (lay.labels) label(ctx, "RIVAL", x, y - 13, "#ff9aa6", 6);
        } else {
          ctx.drawImage(courierSprite(vanColors[(e.n ?? 0) % vanColors.length]), x - 8, y - 9, 16, 16);
          if (lay.labels) label(ctx, e.n === null ? "VAN" : "V" + e.n, x, y - 13, "#c6f36b", 6);
        }
      }

      const h = live.current.hoverCell;
      if (h) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.strokeRect(h[1] * TILE + 0.5, h[0] * TILE + 0.5, TILE - 1, TILE - 1); }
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
    return { r, c, name, stop, portal, risk: risk_, vans, agentHere, rivalHere,
      depot: instance.start[0] === r && instance.start[1] === c,
      cost: name === "obstacle" ? null : instance.terrainCost[name] };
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
      {routes.length > 0 && <div className="stageRoute px">{routeLabel ?? "Route"} · {routes.length === 1 ? "1 route" : routes.length + " routes"}</div>}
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
