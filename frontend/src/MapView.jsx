import React, { useEffect, useRef, useState } from "react";

const terrain = [
  ["road", "#647775"], ["grass", "#426451"], ["mud", "#795845"], ["ford", "#376882"],
];
const obstacle = ["obstacle", "#1b2728"];
const routeColors = ["#bdf67c", "#ffd189", "#fa99ca", "#8adcf9", "#b3a4ff"];
const tunnelColor = "#c5adff";
const cellSize = 18;

function cellCenter([row, col]) {
  return [(col + 0.5) * cellSize, (row + 0.5) * cellSize];
}

function marker(context, cell, label, color) {
  const [x, y] = cellCenter(cell);
  context.beginPath();
  context.arc(x, y, cellSize * 0.48, 0, 2 * Math.PI);
  context.fillStyle = color;
  context.fill();
  context.fillStyle = "#14201d";
  context.font = "bold 11px system-ui";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, x, y);
}

export function MapView({ instance, routes, risk, routeLabel, replay }) {
  const canvas = useRef(null);
  const [hover, setHover] = useState(null);
  const { rows, cols, grid, tunnels, start, stops, terrainCost } = instance;

  useEffect(() => {
    const context = canvas.current.getContext("2d");
    grid.forEach((cells, row) => cells.forEach((value, col) => {
      context.fillStyle = (terrain[value] ?? obstacle)[1];
      context.fillRect(col * cellSize, row * cellSize, cellSize - 1, cellSize - 1);
    }));

    risk?.forEach((cells, row) => cells.forEach((probability, col) => {
      if (probability === null) return;
      context.fillStyle = "hsla(" + (210 - 210 * probability) + ", 88%, 52%, 0.68)";
      context.fillRect(col * cellSize, row * cellSize, cellSize - 1, cellSize - 1);
    }));

    context.lineCap = "round";
    context.lineJoin = "round";
    tunnels.forEach(([a, b]) => {
      context.beginPath();
      context.setLineDash([4, 7]);
      context.strokeStyle = tunnelColor;
      context.lineWidth = 1.5;
      context.moveTo(...cellCenter(a));
      context.lineTo(...cellCenter(b));
      context.stroke();
    });
    context.setLineDash([]);

    routes.forEach((path, index) => {
      context.beginPath();
      context.strokeStyle = routeColors[index % routeColors.length];
      context.lineWidth = 4;
      path.forEach((cell, step) => {
        const previous = path[step - 1];
        const adjacent = previous && Math.abs(previous[0] - cell[0]) + Math.abs(previous[1] - cell[1]) <= 1;
        if (adjacent) context.lineTo(...cellCenter(cell));
        else context.moveTo(...cellCenter(cell));
      });
      context.stroke();
    });

    tunnels.forEach((pair) => pair.forEach((cell) => marker(context, cell, "↔", tunnelColor)));
    marker(context, start, "D", "#a6f2e4");
    stops.forEach((cell, index) => marker(context, cell, index + 1, "#ffdd98"));
    if (replay?.vans) {
      const parked = new Map();
      for (const van of replay.vans) {
        const key = van.cell.join(",");
        if (!parked.has(key)) parked.set(key, []);
        parked.get(key).push(van);
      }
      for (const vans of parked.values()) {
        const label = vans.length === 1 ? "V" + vans[0].id : String(vans.length);
        marker(context, vans[0].cell, label, "#bdf67c");
      }
    } else if (replay?.agent) {
      marker(context, replay.agent, "V", "#bdf67c");
    }
    if (replay) {
      marker(context, replay.rival, "R", "#ff8d9e");
    }
  }, [grid, replay, risk, routes, start, stops, tunnels]);

  function inspect(event) {
    const bounds = canvas.current.getBoundingClientRect();
    const col = Math.floor((event.clientX - bounds.left) * cols / bounds.width);
    const row = Math.floor((event.clientY - bounds.top) * rows / bounds.height);
    if (row >= 0 && row < rows && col >= 0 && col < cols) setHover([row, col]);
  }

  const selectedTerrain = hover && (terrain[grid[hover[0]][hover[1]]] ?? obstacle)[0];
  const cellRisk = hover && risk?.[hover[0]][hover[1]];
  const cellVans = hover && replay?.vans?.filter((van) => van.cell.every((value, index) => value === hover[index]));
  const replayLabel = replay?.vans
    ? " showing " + replay.vans.length + " vans and the rival in slot " + replay.slot + ", turn " + replay.turn
    : replay ? " showing vehicle and rival on turn " + replay.step : "";

  return (
    <figure>
      <canvas ref={canvas} width={cols * cellSize} height={rows * cellSize} onPointerMove={inspect}
        onPointerLeave={() => setHover(null)} role="img"
        aria-label={"City grid showing terrain, depot, delivery stops, tunnels and " + routes.length + " routes" + (risk ? " with delay risk overlay" : "") + replayLabel} />
      <figcaption>
        <ul className="legend">
          {[...terrain, obstacle, ["tunnel", tunnelColor], ["depot", "#a6f2e4"], ["stop", "#ffdd98"],
            ...(replay ? [[replay.vans ? "van or van count" : "vehicle", "#bdf67c"], ["rival", "#ff8d9e"]] : []),
            ...routes.map((_, index) => [routes.length === 1 ? (routeLabel ?? "A* route") : "Route " + (index + 1),
              routeColors[index % routeColors.length]])].map(([label, color]) => (
            <li key={label}><span style={{ backgroundColor: color }} />{label}</li>
          ))}
        </ul>
        {risk && <div className="riskScale" aria-label="Delay probability legend">
          <span>0%</span><div /><span>100% chance of delay</span>
        </div>}
        <div className="cellInfo">{hover
          ? "(" + hover.join(", ") + ") · " + selectedTerrain + " · " +
            (selectedTerrain === "obstacle" ? "Impassable" : "Entry cost " + terrainCost[selectedTerrain]) + (typeof cellRisk === "number" ? " · Delay risk " + Math.round(cellRisk * 100) + "%" : "") +
            (cellVans?.length ? " · " + cellVans.map((van) => "V" + van.id + " (" + van.cargo + " aboard)").join(", ") : "")
          : "Point at a cell to inspect its terrain and entry cost."}</div>
      </figcaption>
    </figure>
  );
}
