import { useHover, type HoverState, type HoverStore } from "./HoverStore";
import { sameCell, terrainOf } from "./Layout";
import type { ObstacleKind } from "./PropPlan";
import type { Cell, CityData, HoverInfo } from "./Types";

const obstacleNames: Record<ObstacleKind, string> = { building: "building", roadblock: "roadblock", rocks: "rock pile" };

export interface TooltipContext {
  city: CityData;
  risk: (number | null)[][] | undefined;
  obstacleKind: (cell: Cell) => ObstacleKind | undefined;
  /** Search facts per board, e.g. "expanded #12 · g 36". */
  searchInfo: (board: number, cell: Cell) => string | null;
  describeCell: ((cell: Cell) => string | null) | undefined;
}

/** Everything the map knows about the hovered cell, for the floating tooltip or a host readout. */
export function describeHover(context: TooltipContext, hover: HoverState): HoverInfo {
  const { city, risk } = context;
  const [row, col] = hover.cell;
  const terrain = terrainOf(city, row, col);
  const lines: { text: string; tone?: string }[] = [];
  if (sameCell(city.start, hover.cell)) lines.push({ text: "Depot · vehicles start and reload here", tone: "depot" });
  const stop = city.stops.findIndex((cell) => sameCell(cell, hover.cell));
  if (stop >= 0) lines.push({ text: "Delivery stop " + (stop + 1), tone: "stop" });
  city.tunnels.forEach(([a, b], index) => {
    const other = sameCell(a, hover.cell) ? b : sameCell(b, hover.cell) ? a : null;
    if (other) lines.push({ text: "Tunnel T" + (index + 1) + " → (" + other.join(", ") + ") · teleport cost " + (city.tunnelCost ?? 2), tone: "tunnel" });
  });
  const probability = risk?.[row]?.[col];
  if (typeof probability === "number") lines.push({ text: "P(delay) " + (probability * 100).toFixed(1) + "%" });
  const search = context.searchInfo(hover.board, hover.cell);
  if (search) lines.push({ text: search, tone: "search" });
  const extra = context.describeCell?.(hover.cell);
  if (extra) lines.push({ text: extra });
  const kind = terrain === "obstacle" ? context.obstacleKind(hover.cell) : undefined;
  const cost = terrain === "obstacle"
    ? "Obstacle – impassable" + (kind ? " (" + obstacleNames[kind] + ")" : "")
    : "Entry cost " + city.terrainCost[terrain];
  return { cell: hover.cell, board: hover.board, terrain, cost, blocked: terrain === "obstacle", lines };
}

export function Tooltip({ store, context }: { store: HoverStore; context: TooltipContext }) {
  const hover = useHover(store);
  if (!hover) return null;
  const info = describeHover(context, hover);
  const [row, col] = info.cell;
  const flipX = hover.x > 260;
  return (
    <div className="mapTooltip glass" role="status" aria-live="polite"
      style={{ left: hover.x, top: hover.y, transform: `translate(${flipX ? "calc(-100% - 14px)" : "14px"}, 14px)` }}>
      <div className="tooltipHead">
        <span className="mono">({row}, {col})</span>
        <span className={"terrainIcon small " + info.terrain} aria-hidden />
        <strong>{info.terrain === "obstacle" ? "Obstacle" : info.terrain[0]?.toUpperCase() + info.terrain.slice(1)}</strong>
      </div>
      <div className={"tooltipCost" + (info.blocked ? " blocked" : "")}>{info.cost}</div>
      {info.lines.map((line) => <div key={line.text} className={"tooltipLine " + (line.tone ?? "")}>{line.text}</div>)}
    </div>
  );
}
