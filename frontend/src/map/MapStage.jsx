import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { TILE, buildRisk, buildTerrain, mapPalette, terrainNames } from "./pixel.js";

const mono = '"JetBrains Mono", ui-monospace, monospace';
const layerNames = [["routes", "Routes"], ["trails", "Trails"], ["tunnels", "Tunnels"], ["labels", "Labels"], ["risk", "Risk"]];

function adjacent(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= 1; }
const centre = ([r, c]) => [(c + 0.5) * TILE - 0.5, (r + 0.5) * TILE - 0.5];

function drawPath(ctx, path, color, pal, now) {
  const trace = () => {
    ctx.beginPath();
    path.forEach((cell, i) => {
      const [x, y] = centre(cell);
      if (i > 0 && adjacent(path[i - 1], cell)) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
  };
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = pal.routeCasing; ctx.lineWidth = 5.5; trace(); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = 2.8; trace(); ctx.stroke();
  const phase = Math.floor(now / 180);
  ctx.fillStyle = pal.routeTick;
  path.forEach((cell, i) => {
    if ((i - phase) % 5 !== 0 || i === 0 || !adjacent(path[i - 1], cell)) return;
    const [x, y] = centre(cell);
    ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill();
  });
}

function drawTag(ctx, text, x, y, pal) {
  ctx.font = `500 6.5px ${mono}`;
  const w = ctx.measureText(text).width + 6;
  ctx.fillStyle = pal.labelBg;
  ctx.fillRect(x - w / 2, y - 5, w, 10);
  ctx.fillStyle = pal.labelInk;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.2);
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

export function MapStage({ instance, theme = "dark", routes = [], risk, replay, routeLabel }) {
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

  live.current = { ...live.current, instance, theme, routes, risk, replay, layers };

  useEffect(() => { assets.current.terrain = buildTerrain(instance, theme); }, [instance, theme]);
  useEffect(() => { assets.current.risk = risk ? buildRisk(risk, rows, cols) : null; }, [risk, rows, cols]);

  const fit = useCallback(() => {
    const box = wrapRef.current.getBoundingClientRect();
    const topPad = 52, bottomPad = 34, sidePad = 24;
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
      const { instance: inst, theme: th, routes: rts, replay: rep, layers: lay } = live.current;
      const pal = mapPalette(th);
      const ctx = canvas.getContext("2d");
      const dpr = window.devicePixelRatio || 1, c = cam.current;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * c.s, 0, 0, dpr * c.s, dpr * c.x, dpr * c.y);

      // Clean 1px frame around grid
      ctx.strokeStyle = pal.frame; ctx.lineWidth = 1.5;
      ctx.strokeRect(-1, -1, W + 1, H + 1);
      ctx.drawImage(assets.current.terrain, 0, 0);
      if (lay.risk && assets.current.risk) ctx.drawImage(assets.current.risk, 0, 0);

      // Tunnels
      if (lay.tunnels) {
        ctx.setLineDash([3, 5]); ctx.strokeStyle = pal.tunnel; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
        inst.tunnels.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(...centre(a)); ctx.lineTo(...centre(b)); ctx.stroke(); });
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      inst.tunnels.forEach((pair) => pair.forEach((cell) => {
        const [x, y] = centre(cell);
        ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = pal.tunnelBg; ctx.fill();
        ctx.strokeStyle = pal.tunnel; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = pal.tunnel; ctx.fill();
      }));

      // Routes
      if (lay.routes) rts.forEach((path, i) => drawPath(ctx, path, pal.route[i % pal.route.length], pal, now));

      // Replay trails & interpolation
      const m = motion.current;
      const entities = entitiesOf(rep);
      const t = rep ? (rep.slot ?? 0) * 1000 + (rep.turn ?? rep.step ?? 0) : -1;
      if (!rep || t < m.lastT) { m.trail.clear(); m.lastCell.clear(); if (!rep) m.disp.clear(); }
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
        ctx.fillStyle = e.kind === "rival" ? pal.rival : pal.vanColors[(e.n ?? 0) % pal.vanColors.length];
        list.forEach(([x, y], i) => {
          ctx.globalAlpha = 0.14 + 0.52 * (i / list.length);
          ctx.beginPath(); ctx.arc(x * TILE - 0.5, y * TILE - 0.5, 1.8, 0, Math.PI * 2); ctx.fill();
        });
        ctx.globalAlpha = 1;
      }

      // Depot marker
      const [dx, dy] = centre(inst.start);
      ctx.fillStyle = pal.depotBg; ctx.fillRect(dx - 6.5, dy - 6.5, 13, 13);
      ctx.font = `600 8.5px ${mono}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = pal.depotInk; ctx.fillText("D", dx, dy + 0.4);
      if (lay.labels) drawTag(ctx, "Depot", dx, dy - 13, pal);

      // Delivery stops (1-6)
      inst.stops.forEach((cell, i) => {
        const [x, y] = centre(cell);
        ctx.beginPath(); ctx.arc(x, y, 6.8, 0, Math.PI * 2);
        ctx.fillStyle = pal.stopBg; ctx.fill();
        ctx.strokeStyle = pal.routeCasing; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.font = `600 8.5px ${mono}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = pal.stopInk; ctx.fillText(String(i + 1), x, y + 0.4);
      });

      // Live entities (vans & rival)
      for (const e of entities) {
        const d = m.disp.get(e.id);
        const ox = e.slot * 3, oy = e.slot * -2;
        const x = d.x * TILE - 0.5 + ox, y = d.y * TILE - 0.5 + oy;
        if (e.kind === "rival") {
          ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
          ctx.fillStyle = pal.rival; ctx.fillRect(-5.5, -5.5, 11, 11);
          ctx.strokeStyle = pal.routeCasing; ctx.lineWidth = 1.4; ctx.strokeRect(-5.5, -5.5, 11, 11);
          ctx.restore();
          ctx.font = `600 7.5px ${mono}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillStyle = pal.rivalInk; ctx.fillText("R", x, y + 0.3);
          if (lay.labels) drawTag(ctx, "Rival", x, y - 14, pal);
        } else {
          const fill = pal.vanColors[(e.n ?? 0) % pal.vanColors.length];
          ctx.beginPath(); ctx.arc(x, y, 6.8, 0, Math.PI * 2);
          ctx.fillStyle = fill; ctx.fill();
          ctx.strokeStyle = pal.routeCasing; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.font = `600 7px ${mono}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillStyle = pal.vanInk; ctx.fillText(e.n === null ? "V" : "V" + e.n, x, y + 0.3);
          if (lay.labels) drawTag(ctx, e.n === null ? "Van" : "V" + e.n, x, y - 13, pal);
        }
      }

      // Hover cell outline
      const h = live.current.hoverCell;
      if (h) {
        ctx.strokeStyle = pal.hover; ctx.lineWidth = 1.2;
        ctx.strokeRect(h[1] * TILE + 0.5, h[0] * TILE + 0.5, TILE - 2, TILE - 2);
      }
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
  const tipTop = hover ? Math.max(48, Math.min(hover.y - 8, stageH - tipH - 12)) : 0;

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
          <button key={key} type="button" aria-pressed={layers[key]}
            onClick={() => setLayers({ ...layers, [key]: !layers[key] })}>{name}</button>
        ))}
      </div>
      <div className="stageZoom">
        <button type="button" aria-label="Zoom in" onClick={() => { const b = wrapRef.current.getBoundingClientRect(); zoomAt(1.3, b.width / 2, b.height / 2); }}><ZoomIn size={15} /></button>
        <button type="button" aria-label="Zoom out" onClick={() => { const b = wrapRef.current.getBoundingClientRect(); zoomAt(1 / 1.3, b.width / 2, b.height / 2); }}><ZoomOut size={15} /></button>
        <button type="button" aria-label="Fit map to view" onClick={fit}><Maximize size={15} /></button>
      </div>
      {routes.length > 0 && <div className="stageRoute">{routeLabel ?? "Route"}</div>}
      <div className="stageHint">Scroll to zoom · drag to pan</div>
      {info && (
        <div className="tooltip" style={{ left: tipLeft, top: tipTop }}>
          <strong>{info.depot ? "Depot" : info.stop >= 0 ? "Stop " + (info.stop + 1) : info.portal ? "Tunnel portal" : info.name}</strong>
          <span>({info.r}, {info.c}) · {info.name}</span>
          <span>{info.cost === null ? "Impassable" : "Entry cost " + info.cost}</span>
          {typeof info.risk === "number" && <span>Delay risk {Math.round(info.risk * 100)}%</span>}
          {info.agentHere && <span style={{ color: "var(--route)" }}>Delivery vehicle</span>}
          {info.vans.map((van) => <span key={van.id} style={{ color: "var(--route)" }}>V{van.id} · {van.cargo} aboard</span>)}
          {info.rivalHere && <span style={{ color: "var(--rival)" }}>Rival agent</span>}
        </div>
      )}
    </div>
  );
}
