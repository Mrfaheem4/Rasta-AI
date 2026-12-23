// Response shapes of the FastAPI backend (api/Server.py and the routers in api/).
// Keep these in step with the Python payloads: field names are copied from the JSON the server sends.

/** [row, col] */
export type Cell = [number, number];
export type TerrainName = "road" | "grass" | "mud" | "ford";
export type ParcelClass = "standard" | "fragile" | "cold_chain" | "hazmat";
export type Region = "north" | "south" | "east" | "west" | "centre";
export type Weather = "clear" | "rain";

interface Stamped {
  stamp: string;
}

// GET /health
export interface Health extends Stamped {
  status: "ok";
}

// GET /instance, POST /params, POST /params/reset, POST /mode
export interface Instance extends Stamped {
  mode: "instance" | "city";
  horizonSlots: number;
  /** Fields changed since the last reset; empty means the official instance. */
  edited: string[];
  project: ProjectParams;
  demoNote?: string;
  members: { name: string; cmsId: string }[];
  instanceId: string;
  rows: number;
  cols: number;
  /** Terrain index per cell (0 road, 1 grass, 2 mud, 3 ford); negative means obstacle. */
  grid: number[][];
  terrainCost: Record<TerrainName, number>;
  start: Cell;
  stops: Cell[];
  tunnels: [Cell, Cell][];
  adversary: string;
  adversaryDepth: number;
  slipProbability: number;
  slipPerParcel: number;
  slipCap: number;
  twists: string[];
  geo: Record<string, number | string>;
}

export type Disruption = [slot: number, kind: DisruptionKind, target: number];

/** Project fields that POST /params can change. */
export interface ProjectParams {
  riskLambda: number;
  fleetSize: number;
  vehicleCapacity: number;
  chargingBays: number;
  parcelsPerDay: number;
  disruptions: Disruption[];
}

export interface ParamsRequest {
  overrides: Record<string, unknown>;
}

export interface ModeRequest {
  mode: "instance" | "city";
}

// POST /plan
export type SearchAlgorithm = "bfs" | "ucs" | "greedy" | "astar" | "ids" | "dls";
export type HeuristicName = "tunnelMst" | "exactNearest" | "manhattanNearest" | "manhattanFarthest";

export interface PlanRequest {
  algorithm: SearchAlgorithm;
  heuristic?: HeuristicName;
  weight?: number;
  start?: Cell;
  deliveredMask?: number;
  carriedMask?: number;
  stops?: Cell[];
  limit?: number;
  maxNodes?: number;
}

export interface PlanResult extends Stamped {
  found: boolean;
  cost: number | null;
  path: Cell[];
  actions: string[];
  nodesExpanded: number;
  /** Seconds. */
  runtime: number;
  /** Bytes. */
  peakMemory: number;
  /** [row, col, layer] for the first expansion of each cell per delivered-count layer. */
  expanded: [number, number, number][];
  expansionCount: number;
}

// POST /sim/start, /sim/step, /sim/run
export type RivalPolicy = "blocker" | "passive";

export interface SimRequest {
  seed?: number;
  rival?: RivalPolicy;
  maxSteps?: number;
}

export interface SimFrame {
  step: number;
  agent: Cell;
  rival: Cell;
  deliveredMask: number;
  carriedMask: number;
  cost: number;
  slipped: boolean;
  theft: boolean;
  action: string | null;
  rivalAction: string | null;
  mode: "plan" | "contest" | "sidestep";
  done: boolean;
  plannedPath?: Cell[];
  outcome?: "win" | "draw" | "loss" | "unfinished" | null;
}

export interface SimStart extends Stamped {
  simId: number;
  maxSteps: number;
  rival: RivalPolicy;
  frame: SimFrame;
}

export interface SimStep extends Stamped {
  simId: number;
  frames: SimFrame[];
}

export interface SimRun extends Stamped {
  simId: number;
  maxSteps: number;
  outcome: SimFrame["outcome"];
  frames: SimFrame[];
}

// GET /risk, /risk/query, /risk/routes
export interface RiskEvidence {
  weather?: Weather;
  publicEvent?: boolean;
  sensorOutage?: boolean;
}

interface RiskMetadata extends Stamped {
  slot: number;
  horizonSlots: number;
  lambda: number;
}

export interface RiskGrid extends RiskMetadata {
  /** Delay probability per cell; null for obstacles. */
  risk: (number | null)[][];
}

export interface RiskQuery extends RiskMetadata {
  region: Region;
  delayProbability: number;
  cells: number;
}

export interface RiskRoute {
  path: Cell[];
  baseCost: number;
  riskAdjustedCost: number;
  nodesExpanded: number;
}

export interface RiskRoutes extends RiskMetadata {
  plain: RiskRoute;
  riskAware: RiskRoute;
}

// GET /schedule
export interface Parcel {
  id: number;
  cell: Cell;
  parcelClass: ParcelClass;
  windowStart: number;
  windowEnd: number;
  region: Region;
}

export interface Assignment {
  parcelId: number;
  vehicle: number;
  slot: number;
}

export type SolverStatus = "feasible" | "limit" | "infeasible";

export interface ScheduleResult extends Stamped {
  status: SolverStatus;
  slotCost: number;
  fleetSize: number;
  horizonSlots: number;
  parcels: Parcel[];
  assignments: Assignment[] | null;
  emptyDomains: number[];
  /** Result of the problem with every parcel on time; the plan above may relax some deadlines. */
  strictStatus: SolverStatus | "unresolved";
  late: number[];
  deferred: number[];
  assignmentsTried: number;
  runtime: number;
}

// GET /day, POST /day/step
export type DayMode = "csp" | "roundRobin" | "riskAware";
export type DisruptionKind = "rush_parcel" | "depot_outage" | "vehicle_breakdown";

export type FleetEvent =
  | { type: "slotStart" }
  | { type: "loaded"; vehicle: number; parcels: number[] }
  | { type: "delivered"; vehicle: number; parcel: number }
  | { type: "replan"; vehicle: number }
  | { type: "blocked"; vehicle: number }
  | { type: "slip"; vehicle: number; action: string }
  | { type: "theft"; vehicle: number; parcel: number }
  | { type: "disruption"; kind: DisruptionKind; target: number }
  | { type: "reschedule"; reassigned: number; deferred: number[] };

export interface FleetVan {
  id: number;
  cell: Cell;
  cargo: number;
}

export interface FleetFrame {
  turn: number;
  slot: number;
  rival: Cell;
  vans: FleetVan[];
  events: FleetEvent[];
}

export interface DayMetrics {
  parcels: number;
  delivered: number;
  onTime: number;
  early: number;
  late: number;
  lateIncludingDeferred: number;
  onTimeRate: number;
  deferred: number;
  undelivered: number;
  totalCost: number;
  slips: number;
  thefts: number;
  rivalBlocks: number;
  replans: number;
}

export interface ParcelOutcome {
  parcel: number;
  deliveredSlot: number | null;
  onTime: boolean;
  deferred: boolean;
}

export interface DayCompleted extends Stamped {
  status: "completed";
  mode: DayMode;
  seed: number;
  slotCost: number;
  disrupted: boolean;
  metrics: DayMetrics;
  outcomes: ParcelOutcome[];
  log: FleetFrame[];
}

export interface DayUnsolved extends Stamped {
  status: "limit" | "infeasible";
  mode: DayMode;
  seed: number;
  slotCost: number;
  emptyDomains: number[];
}

export type DayResult = DayCompleted | DayUnsolved;

export interface DayStep extends Stamped {
  index: number;
  frame: FleetFrame;
  done: boolean;
}

// GET /dispatch/options, POST /dispatch, POST /dispatch/confirm
export type ToolName = "plan_route" | "simulate" | "reschedule" | "query_risk" | "tunnelShortcut";

export interface ToolAction {
  tool: ToolName | string;
  args: Record<string, unknown>;
}

export interface DispatchSample {
  id: number;
  text: string;
  action: ToolAction;
}

export interface DispatchOptions extends Stamped {
  samples: DispatchSample[];
}

export interface DispatchRequest {
  text: string;
  directAction?: ToolAction;
  /** Which model reads the text. The backend never switches to the other one. */
  provider?: "local" | "gemini";
}

export interface ConfirmRequest {
  token: string;
}

/** Result of plan_route. Other tools return different objects; see the guards in Client.ts. */
export interface RouteToolResult {
  found: boolean;
  cost?: number;
  path?: Cell[];
  nodesExpanded?: number;
  stopVisitOrder?: number[];
  withinBudget?: boolean;
  [key: string]: unknown;
}

/** Result of reschedule after confirmation. */
export interface RescheduleProposal {
  status: "proposed";
  event: string;
  slot: number;
  fixedAssignments: number;
  fleetSize: number;
  horizonSlots: number;
  slotCost: number;
  parcels: Parcel[];
  assignments: Assignment[];
  deferred: number[];
  assignmentsTried: number;
}

export type DispatchMode = "direct" | "local" | "gemini";

export type DispatchStatus =
  | "completed"
  | "pending"
  | "rejected"
  | "toolError"
  | "modelUnavailable"
  | "providerError"
  | "answered"
  | "expired";

export interface DispatchEnvelope extends Stamped {
  status: DispatchStatus;
  /** Null only for an approval the backend no longer knows. */
  answeredBy: { mode: DispatchMode; model: string | null } | null;
  toolCall: ToolAction | null;
  validation: { ok: boolean | null; reason: string | null };
  needsConfirm: boolean;
  token: string | null;
  result: Record<string, unknown> | null;
}
