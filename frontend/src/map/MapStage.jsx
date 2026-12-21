import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import {
  TILE,
  buildRisk,
  buildTerrain,
  drawDepot,
  drawRival,
  drawStop,
  drawTunnel,
  drawVan,
  mapPalette,
  terrainNames,
} from "./pixel.js";

const mono = '"JetBrains Mono", ui-monospace, monospace';
const layerNames = [
  ["routes", "Routes"],
  ["search", "Search"],
  ["trails", "Trails"],
  ["tunnels", "Tunnels"],
  ["labels", "Labels"],
  ["risk", "Risk"],
];

function adjacent(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= 1; }
const centre = ([r, c]) => [(c + 0.5) * TILE - 0.5, (r + 0.5) * TILE - 0.5];

function drawPath(ctx, path, color, pal, now, dashed = false) {
  const trace = () => {
    ctx.beginPath();
    path.forEach((cell, i) => {
      const [x, y] = centre(cell);
      if (i > 0 && adjacent(path[i - 1], cell)) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
  };
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (dashed) {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = color; ctx.globalAlpha = 0.65; ctx.lineWidth = 2; trace(); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    return;
  }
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
  } else if (replay.agent) list.push({ id: "a", kind: "van", n: null, cell: replay.agent, slot: 0, cargo: 0 });
  if (replay.rival) list.push({ id: "r", kind: "rival", cell: replay.rival, slot: 0 });
  return list;
}

export function MapStage({
  instance,
  theme = "dark",
  routes = [],
  plannedPath,
  expanded,
  risk,
  replay,
  routeLabel,
  hud,
  matchEnd,
  onRestartReplay,
}) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const cam = useRef({ s: 1, x: 0, y: 0, user: false });
  const live = useRef({});
  const assets = useRef({});
  const motion = useRef({
    disp: new Map(),
    heading: new Map(),
    trail: new Map(),
    lastCell: new Map(),
    lastT: -1,
    popups: [],
    expandStart: 0,
    lastExpanded: null,
  });
  const [layers, setLayers] = useState({ routes: true, search: true, trails: true, tunnels: true, labels: true, risk: true });
  const [hover, setHover] = useState(null);
  const { rows, cols } = instance;
  const W = cols * TILE, H = rows * TILE;

  live.current = { ...live.current, instance, theme, routes, plannedPath, expanded, risk, replay, layers };

  useEffect(() => { assets.current.terrain = buildTerrain(instance, theme); }, [instance, theme]);
  useEffect(() => { assets.current.risk = risk ? buildRisk(risk, rows, cols) : null; }, [risk, rows, cols]);

  // Spawn canvas popups when replay events happen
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
        if (ev.type === "delivered") push(cell, "+1 P" + ev.parcel, "#22c55e");
        else if (ev.type === "theft") push(cell, "Stolen!", "#e5534b");
        else if (ev.type === "blocked") push(cell, "Blocked", "#e5534b");
        else if (ev.type === "slip") push(cell, "Slip", "#e5a93c");
        else if (ev.type === "disruption") push(instance.start, ev.kind.replaceAll("_", " "), "#38bdf8");
      }
    } else {
      if (replay.theft) push(replay.agent, "Stolen!", "#e5534b");
      else if (replay.slipped) push(replay.agent, "Slip", "#e5a93c");
    }
  }, [replay, instance.start]);

  const fit = useCallback(() => {
    const box = wrapRef.current.getBoundingClientRect();
    const topPad = 54, bottomPad = 34, sidePad = 24;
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
      const { instance: inst, theme: th, routes: rts, plannedPath: pPath, expanded: exp, replay: rep, layers: lay } = live.current;
      const pal = mapPalette(th);
      const ctx = canvas.getContext("2d");
      const dpr = window.devicePixelRatio || 1, c = cam.current;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * c.s, 0, 0, dpr * c.s, dpr * c.x, dpr * c.y);

      ctx.strokeStyle = pal.frame; ctx.lineWidth = 1.5;
      ctx.strokeRect(-1, -1, W + 1, H + 1);
      ctx.drawImage(assets.current.terrain, 0, 0);
      if (lay.risk && assets.current.risk) ctx.drawImage(assets.current.risk, 0, 0);

      // Animated search expansion frontier
      const m = motion.current;
      if (exp !== m.lastExpanded) {
        m.lastExpanded = exp;
        m.expandStart = now;
      }
      if (lay.search && exp && exp.length > 0) {
        const progress = Math.min(1, (now - m.expandStart) / 900);
        const count = Math.ceil(exp.length * progress);
        const headStart = Math.max(0, count - Math.max(12, Math.floor(exp.length * 0.08)));
        ctx.fillStyle = pal.expand;
        for (let i = 0; i < headStart; i++) {
          const [r, col] = exp[i];
          ctx.fillRect(col * TILE, r * TILE, TILE - 1, TILE - 1);
        }
        ctx.fillStyle = pal.expandHead;
        for (let i = headStart; i < count; i++) {
          const [r, col] = exp[i];
          ctx.fillRect(col * TILE, r * TILE, TILE - 1, TILE - 1);
        }
      }

      // Tunnels
      if (lay.tunnels) {
        ctx.setLineDash([3, 5]); ctx.strokeStyle = pal.tunnel; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
        inst.tunnels.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(...centre(a)); ctx.lineTo(...centre(b)); ctx.stroke(); });
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      inst.tunnels.forEach((pair) => pair.forEach((cell) => drawTunnel(ctx, ...centre(cell), pal, now)));

      // Planned path (single-vehicle Rival preview) & Routes
      if (lay.routes && pPath && pPath.length > 1) drawPath(ctx, pPath, pal.route[0], pal, now, true);
      if (lay.routes) rts.forEach((path, i) => drawPath(ctx, path, pal.route[i % pal.route.length], pal, now));

      // Replay interpolation, headings & trails
      const entities = entitiesOf(rep);
      const t = rep ? (rep.slot ?? 0) * 1000 + (rep.turn ?? rep.step ?? 0) : -1;
      if (!rep || t < m.lastT) {
        m.trail.clear(); m.lastCell.clear(); m.popups = [];
        if (!rep) { m.disp.clear(); m.heading.clear(); }
      }
      m.lastT = t;
      for (const e of entities) {
        const tx = e.cell[1] + 0.5, ty = e.cell[0] + 0.5;
        let d = m.disp.get(e.id);
        if (!d || Math.hypot(d.x - tx, d.y - ty) > 6) { d = { x: tx, y: ty }; m.disp.set(e.id, d); }
        const dx = tx - d.x, dy = ty - d.y;
        if (Math.hypot(dx, dy) > 0.05) m.heading.set(e.id, Math.atan2(dy, dx));
        d.x += dx * 0.24; d.y += dy * 0.24;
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

      // Depot & Stops (stops show checkmarks when delivered in single-vehicle mode!)
      const [dx, dy] = centre(inst.start);
      drawDepot(ctx, dx, dy, pal, mono);
      if (lay.labels) drawTag(ctx, "Depot", dx, dy - 14, pal);

      const deliveredMask = typeof rep?.deliveredMask === "number" ? rep.deliveredMask : 0;
      inst.stops.forEach((cell, i) => {
        const delivered = Boolean(deliveredMask & (1 << i));
        drawStop(ctx, ...centre(cell), i, delivered, pal, mono);
      });

      // Live directional vans & rival interceptor
      for (const e of entities) {
        const d = m.disp.get(e.id);
        const ox = e.slot * 3, oy = e.slot * -2;
        const x = d.x * TILE - 0.5 + ox, y = d.y * TILE - 0.5 + oy;
        if (e.kind === "rival") {
          drawRival(ctx, x, y, pal, mono);
          if (lay.labels) drawTag(ctx, "Rival", x, y - 14, pal);
        } else {
          const fill = pal.vanColors[(e.n ?? 0) % pal.vanColors.length];
          drawVan(ctx, x, y, m.heading.get(e.id) ?? 0, fill, e.cargo, pal);
          if (lay.labels) drawTag(ctx, e.n === null ? "Van" : "V" + e.n, x, y - 13, pal);
        }
      }

      // Floating event pop-ups
      m.popups = m.popups.filter((p) => now - p.born < 1300);
      for (const p of m.popups) {
        const age = (now - p.born) / 1300;
        const [px, py] = centre(p.cell);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - age * age);
        ctx.font = `600 8px ${mono}`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const tw = ctx.measureText(p.text).width + 8;
        const fy = py - 12 - age * 18;
        ctx.fillStyle = pal.labelBg;
        ctx.fillRect(px - tw / 2, fy - 6, tw, 12);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, px, fy + 0.5);
        ctx.restore();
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
        {layerNames
          .filter(([key]) => (key !== "risk" || risk) && (key !== "search" || (expanded && expanded.length > 0)))
          .map(([key, name]) => (
            <button key={key} type="button" aria-pressed={layers[key]}
              onClick={() => setLayers({ ...layers, [key]: !layers[key] })}>{name}</button>
          ))}
      </div>

      {hud && (
        <div className="matchHud" aria-label="Match HUD">
          {hud.map((item) => (
            <div key={item.label} className="hudCell">
              <span>{item.label}</span>
              <strong data-tone={item.tone}>{item.value}</strong>
            </div>
          ))}
        </div>
      )}

      {routes.length > 0 && !hud && (
        <div className="stageRoute">{routeLabel ?? "Route"}</div>
      )}

      {matchEnd && (
        <div className="matchBanner" role="status">
          <div>
            <strong className={"matchTitle " + matchEnd.tone}>{matchEnd.title}</strong>
            <p className="muted">{matchEnd.summary}</p>
          </div>
          {onRestartReplay && (
            <button type="button" className="primary" onClick={onRestartReplay}>
              <RotateCcw size={13} /> Replay
            </button>
          )}
        </div>
      )}

      <div className="stageZoom">
        <button type="button" aria-label="Zoom in" onClick={() => { const b = wrapRef.current.getBoundingClientRect(); zoomAt(1.3, b.width / 2, b.height / 2); }}><ZoomIn size={15} /></button>
        <button type="button" aria-label="Zoom out" onClick={() => { const b = wrapRef.current.getBoundingClientRect(); zoomAt(1 / 1.3, b.width / 2, b.height / 2); }}><ZoomOut size={15} /></button>
        <button type="button" aria-label="Fit map to view" onClick={fit}><Maximize size={15} /></button>
      </div>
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
