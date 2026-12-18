import { neighbourMask, terrainOf } from "./Layout";
import type { CityData, SearchColoring, SearchTrace } from "./Types";

/**
 * Cheapest cost to reach each (cell, parcels-delivered) pair from the depot, by Dijkstra over the
 * real state space (cell × delivered mask). Moves pay the entered cell's terrain cost; teleports pay
 * the tunnel cost; entering an undelivered stop delivers it. The /plan trace only records cell and
 * layer, so the colouring uses the minimum over masks with that many parcels delivered.
 */
export function costToReach(city: CityData): Float32Array {
  const cells = city.rows * city.cols;
  const stopBits = new Map<number, number>();
  city.stops.forEach(([row, col], index) => stopBits.set(row * city.cols + col, 1 << index));
  const masks = 1 << city.stops.length;
  const tunnelOf = new Map<number, number>();
  for (const [a, b] of city.tunnels) {
    const ka = a[0] * city.cols + a[1];
    const kb = b[0] * city.cols + b[1];
    tunnelOf.set(ka, kb);
    tunnelOf.set(kb, ka);
  }
  const entry = new Float32Array(cells).fill(Infinity);
  for (let row = 0; row < city.rows; row++) {
    for (let col = 0; col < city.cols; col++) {
      const name = terrainOf(city, row, col);
      if (name !== "obstacle") entry[row * city.cols + col] = city.terrainCost[name];
    }
  }
  const dist = new Float32Array(cells * masks).fill(Infinity);
  // binary heap of [cost, state]
  const heapCost: number[] = [];
  const heapState: number[] = [];
  const push = (cost: number, state: number) => {
    heapCost.push(cost);
    heapState.push(state);
    let i = heapCost.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((heapCost[parent] ?? 0) <= cost) break;
      heapCost[i] = heapCost[parent] ?? 0;
      heapState[i] = heapState[parent] ?? 0;
      i = parent;
    }
    heapCost[i] = cost;
    heapState[i] = state;
  };
  const pop = (): [number, number] => {
    const top: [number, number] = [heapCost[0] ?? 0, heapState[0] ?? 0];
    const lastCost = heapCost.pop() ?? 0;
    const lastState = heapState.pop() ?? 0;
    if (heapCost.length) {
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        let smallestCost = lastCost;
        if (left < heapCost.length && (heapCost[left] ?? 0) < smallestCost) { smallest = left; smallestCost = heapCost[left] ?? 0; }
        if (right < heapCost.length && (heapCost[right] ?? 0) < smallestCost) { smallest = right; smallestCost = heapCost[right] ?? 0; }
        if (smallest === i) break;
        heapCost[i] = heapCost[smallest] ?? 0;
        heapState[i] = heapState[smallest] ?? 0;
        i = smallest;
      }
      heapCost[i] = lastCost;
      heapState[i] = lastState;
    }
    return top;
  };
  const start = city.start[0] * city.cols + city.start[1];
  const startMask = stopBits.get(start) ?? 0;
  dist[start * masks + startMask] = 0;
  push(0, start * masks + startMask);
  const tunnelCost = city.tunnelCost ?? 2;
  while (heapCost.length) {
    const [cost, state] = pop();
    if (cost > (dist[state] ?? Infinity)) continue;
    const cell = Math.floor(state / masks);
    const mask = state % masks;
    const row = Math.floor(cell / city.cols);
    const col = cell % city.cols;
    const relax = (next: number, step: number) => {
      const nextMask = mask | (stopBits.get(next) ?? 0);
      const nextState = next * masks + nextMask;
      const nextCost = cost + step;
      if (nextCost < (dist[nextState] ?? Infinity)) {
        dist[nextState] = nextCost;
        push(nextCost, nextState);
      }
    };
    if (row > 0) relax(cell - city.cols, entry[cell - city.cols] ?? Infinity);
    if (row < city.rows - 1) relax(cell + city.cols, entry[cell + city.cols] ?? Infinity);
    if (col > 0) relax(cell - 1, entry[cell - 1] ?? Infinity);
    if (col < city.cols - 1) relax(cell + 1, entry[cell + 1] ?? Infinity);
    const partner = tunnelOf.get(cell);
    if (partner !== undefined) relax(partner, tunnelCost);
  }
  const layers = city.stops.length + 1;
  const best = new Float32Array(cells * layers).fill(Infinity);
  for (let cell = 0; cell < cells; cell++) {
    for (let mask = 0; mask < masks; mask++) {
      const value = dist[cell * masks + mask] ?? Infinity;
      let bitsSet = 0;
      for (let m = mask; m; m &= m - 1) bitsSet++;
      const index = cell * layers + bitsSet;
      if (value < (best[index] ?? Infinity)) best[index] = value;
    }
  }
  return best;
}

export interface PreparedTrace {
  trace: SearchTrace;
  /** Per expansion: cell index (row * cols + col), layer and g estimate. */
  cells: Int32Array;
  layers: Int8Array;
  g: Float32Array;
  maxG: number;
  /** First expansion index per cell, for the tooltip. */
  firstAt: Map<number, number>;
  layerCount: number;
}

export function prepareTrace(city: CityData, trace: SearchTrace, reach: Float32Array): PreparedTrace {
  const count = trace.expanded.length;
  const layerCount = city.stops.length + 1;
  const cells = new Int32Array(count);
  const layers = new Int8Array(count);
  const g = new Float32Array(count);
  const firstAt = new Map<number, number>();
  let maxG = 1;
  trace.expanded.forEach(([row, col, layer], index) => {
    const cell = row * city.cols + col;
    cells[index] = cell;
    layers[index] = layer;
    const value = reach[cell * layerCount + Math.min(layer, layerCount - 1)] ?? 0;
    g[index] = Number.isFinite(value) ? value : 0;
    if (Number.isFinite(value)) maxG = Math.max(maxG, value);
    if (!firstAt.has(cell)) firstAt.set(cell, index);
  });
  return { trace, cells, layers, g, maxG, firstAt, layerCount };
}

/** Colour parameter in [0, 1] per expansion for the chosen colouring. */
export function colourValues(prepared: PreparedTrace, coloring: SearchColoring): Float32Array {
  const count = prepared.cells.length;
  const values = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    values[i] = coloring === "g" ? (prepared.g[i] ?? 0) / prepared.maxG
      : coloring === "order" ? i / Math.max(1, count - 1)
      : (prepared.layers[i] ?? 0) / Math.max(1, prepared.layerCount - 1);
  }
  return values;
}

/**
 * Frontier rebuilt from the trace: states that a neighbour's expansion generated but that have not
 * been expanded yet. The trace omits the open list itself, so this is a faithful estimate for
 * graph search (same delivered layer, 4-neighbours plus tunnel partners).
 */
export class FrontierTracker {
  private expanded = new Set<number>();
  readonly open = new Set<number>();
  private upTo = 0;
  private neighbours: Int32Array[];

  constructor(city: CityData, private prepared: PreparedTrace) {
    const cells = city.rows * city.cols;
    const partner = new Map<number, number>();
    for (const [a, b] of city.tunnels) {
      partner.set(a[0] * city.cols + a[1], b[0] * city.cols + b[1]);
      partner.set(b[0] * city.cols + b[1], a[0] * city.cols + a[1]);
    }
    this.neighbours = Array.from({ length: cells }, (_, cell) => {
      const row = Math.floor(cell / city.cols);
      const col = cell % city.cols;
      const list: number[] = [];
      const open = neighbourMask(city, row, col, (name) => name !== "obstacle");
      if (open & 1) list.push(cell - city.cols);
      if (open & 2) list.push(cell + 1);
      if (open & 4) list.push(cell + city.cols);
      if (open & 8) list.push(cell - 1);
      const jump = partner.get(cell);
      if (jump !== undefined) list.push(jump);
      return Int32Array.from(list);
    });
  }

  /** Moves to `count` expansions; forward is incremental, backward rebuilds. */
  seek(count: number): void {
    const target = Math.max(0, Math.min(count, this.prepared.cells.length));
    if (target < this.upTo) {
      this.expanded.clear();
      this.open.clear();
      this.upTo = 0;
    }
    const layers = this.prepared.layerCount;
    for (let i = this.upTo; i < target; i++) {
      const cell = this.prepared.cells[i] ?? 0;
      const layer = this.prepared.layers[i] ?? 0;
      const key = cell * layers + layer;
      this.expanded.add(key);
      this.open.delete(key);
      for (const next of this.neighbours[cell] ?? []) {
        const nextKey = next * layers + layer;
        if (!this.expanded.has(nextKey)) this.open.add(nextKey);
      }
    }
    this.upTo = target;
  }
}

export interface PlaybackSnapshot {
  time: number;
  duration: number;
  playing: boolean;
  speed: number;
  /** Expansions shown per trace. */
  shown: number[];
  /** 0–1 path drawing progress per trace. */
  pathProgress: number[];
}

export const pathSeconds = 2.6;

/** Smooth start and stop for the path drawing. */
export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * One clock for one or two traces. Expansions play at `speed` per second; each trace then draws its
 * path over pathSeconds. Mutated in the render loop; the UI gets throttled snapshots.
 */
export class SearchPlayback {
  time = 0;
  playing = false;
  speed = 60;
  counts: number[] = [];
  private listeners = new Set<() => void>();
  private snapshot: PlaybackSnapshot = { time: 0, duration: 0, playing: false, speed: 60, shown: [], pathProgress: [] };
  private lastEmit = 0;

  load(counts: number[], autoplay: boolean): void {
    this.counts = counts;
    const largest = Math.max(1, ...counts);
    // aim for a run of about eight seconds for the bigger search, within sensible bounds
    this.speed = Math.min(2500, Math.max(12, Math.round(largest / 8)));
    this.time = autoplay ? 0 : this.duration();
    this.playing = autoplay;
    this.emit(true);
  }

  duration(): number {
    return Math.max(0, ...this.counts.map((count) => count / this.speed + pathSeconds));
  }

  shown(index: number): number {
    const count = this.counts[index] ?? 0;
    return Math.min(count, this.time * this.speed);
  }

  pathProgress(index: number): number {
    const count = this.counts[index] ?? 0;
    return Math.min(1, Math.max(0, (this.time - count / this.speed) / pathSeconds));
  }

  tick(delta: number): void {
    if (!this.playing) return;
    this.time = Math.min(this.duration(), this.time + delta);
    if (this.time >= this.duration()) this.playing = false;
    this.emit(false);
  }

  play(): void {
    if (this.time >= this.duration()) this.time = 0;
    this.playing = true;
    this.emit(true);
  }

  pause(): void { this.playing = false; this.emit(true); }
  toggle(): void { if (this.playing) this.pause(); else this.play(); }

  /** One expansion forward (or back), or a path-length nudge once every trace is fully expanded. */
  step(direction: 1 | -1): void {
    this.playing = false;
    const expansions = Math.max(0, ...this.counts);
    const atExpansion = this.time * this.speed;
    if (direction > 0 && atExpansion < expansions) this.time = (Math.floor(atExpansion + 1e-6) + 1) / this.speed;
    else if (direction < 0 && atExpansion <= expansions) this.time = Math.max(0, (Math.ceil(atExpansion - 1e-6) - 1) / this.speed);
    else this.time = Math.min(this.duration(), Math.max(0, this.time + direction * pathSeconds / 12));
    this.emit(true);
  }

  seek(time: number): void {
    this.time = Math.min(this.duration(), Math.max(0, time));
    this.emit(true);
  }

  setSpeed(speed: number): void {
    // keep the same expansion on screen when the rate changes
    const expansion = this.time * this.speed;
    const pathPart = Math.max(0, this.time - Math.max(0, ...this.counts) / this.speed);
    this.speed = speed;
    this.time = Math.min(expansion, Math.max(0, ...this.counts)) / speed + pathPart;
    this.emit(true);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = () => this.snapshot;

  private emit(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastEmit < 66 && this.playing) return;
    this.lastEmit = now;
    this.snapshot = {
      time: this.time, duration: this.duration(), playing: this.playing, speed: this.speed,
      shown: this.counts.map((_, index) => this.shown(index)),
      pathProgress: this.counts.map((_, index) => this.pathProgress(index)),
    };
    this.listeners.forEach((listener) => listener());
  }
}
