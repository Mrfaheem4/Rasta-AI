import type { ReactNode } from "react";

/** [row, col]; row 0 is the north edge, col 0 the west edge. */
export type Cell = [number, number];
export type TerrainName = "road" | "grass" | "mud" | "ford";

/** The static city: what /instance returns, trimmed to what the map needs. */
export interface CityData {
  instanceId: string;
  rows: number;
  cols: number;
  /** Terrain code per cell: -1 blocked, 0 road, 1 grass, 2 mud, 3 ford. */
  grid: number[][];
  terrainCost: Record<TerrainName, number>;
  start: Cell;
  stops: Cell[];
  tunnels: [Cell, Cell][];
  /** Teleport cost; the instance uses 2. */
  tunnelCost?: number;
}

export interface VanMarker {
  id: number;
  cell: Cell;
  cargo?: number;
}

/** Moving things on the map. Positions glide between updates. */
export interface MapActors {
  agent?: Cell;
  rival?: Cell;
  vans?: VanMarker[];
  /** Short caption shown in the tooltip and the screen-reader description. */
  caption?: string;
}

export interface ParcelMarker {
  cell: Cell;
  color: string;
  label?: string;
}

/** One search run from POST /plan, with its expansion trace. */
export interface SearchTrace {
  /** Display name, e.g. "A* · tunnelMst". */
  label: string;
  found: boolean;
  cost: number | null;
  path: Cell[];
  nodesExpanded: number;
  /** [row, col, layer] for the first expansion of each cell per delivered-count layer, in order. */
  expanded: [number, number, number][];
  runtime?: number;
}

export interface MapRoute {
  path: Cell[];
  label?: string;
  color?: string;
}

export type CameraPreset = "top" | "iso" | "orbit";
export type Quality = "high" | "low";
export type SearchColoring = "g" | "order" | "layer";

export interface CityMapProps {
  city: CityData;
  routes?: MapRoute[];
  /** Delay probability per cell; null for obstacles. */
  risk?: (number | null)[][];
  actors?: MapActors;
  parcels?: ParcelMarker[];
  /** Animated search; when compare is also set the two runs play side by side. */
  search?: SearchTrace;
  compare?: SearchTrace;
  /** Shown in a corner when the host page has no stamp bar of its own. */
  stamp?: string;
  /** Chips drawn over the top-left corner. */
  hud?: ReactNode;
  /** Floating overlay rendered inside the map viewport (e.g. Match HUD, end banner, event callouts). */
  overlay?: ReactNode;
  /** Solid canvas background colour matching the active UI theme. */
  background?: string;
  /** Extra legend entries from the host, e.g. parcel classes. */
  legendExtra?: { label: string; color: string; round?: boolean }[];
  /** Extra tooltip lines for a cell, e.g. vans parked there. */
  describeCell?: (cell: Cell) => string | null;
  initialCamera?: CameraPreset;
  className?: string;
  /** Hosts with their own legend or hover readout can turn the built-in ones off. */
  showLegend?: boolean;
  showTooltip?: boolean;
  showFrameMeter?: boolean;
  /** Called when the hovered cell changes (null when the pointer leaves the board). */
  onHover?: (info: HoverInfo | null) => void;
}

export interface HoverInfo {
  cell: Cell;
  /** Which board in compare mode (0 = left / only). */
  board: number;
  terrain: TerrainName | "obstacle";
  /** "Entry cost 7" or "Obstacle – impassable (building)". */
  cost: string;
  blocked: boolean;
  lines: { text: string; tone?: string }[];
}
