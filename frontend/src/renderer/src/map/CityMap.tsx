import { Environment, Lightformer } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Actors, Parcels } from "./Actors";
import { Board } from "./Board";
import { CameraRig, type ZoomSignal } from "./CameraRig";
import { AdaptiveResolution, ClockDriver, FrameMeter, useReducedMotion, type FrameStats } from "./Hooks";
import { createHoverStore, type HoverStore } from "./HoverStore";
import { LabelLayerContext, MapLabel } from "./LabelLayer";
import { Landmarks } from "./Landmarks";
import { boardCenter, palette } from "./Layout";
import { Legend, type LegendEntry } from "./Legend";
import { Obstacles } from "./Obstacles";
import { GridLines, HoverHighlight, PickPlane, RiskLayer, RouteLine, riskRange } from "./Overlays";
import { PlaybackBar } from "./PlaybackBar";
import type { ObstacleKind, ObstacleLayout } from "./PropPlan";
import { SearchLayer } from "./SearchLayer";
import { costToReach, prepareTrace, SearchPlayback } from "./SearchTimeline";
import { Terrain } from "./Terrain";
import { describeHover, Tooltip, type TooltipContext } from "./Tooltip";
import type { CameraPreset, Cell, CityData, CityMapProps, MapActors, MapRoute, ParcelMarker, Quality, SearchColoring } from "./Types";
import "./CityMap.css";

function Lights({ city, quality, span }: { city: CityData; quality: Quality; span: number }) {
  const half = Math.max(city.rows, city.cols) / 2 + 2 + span / 2;
  return (
    <>
      <hemisphereLight args={["#9fc4ff", "#1a1410", 0.55]} />
      <directionalLight
        position={[-18, 30, -12]}
        intensity={2.1}
        color="#fff1dc"
        castShadow={quality === "high"}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-camera-near={1}
        shadow-camera-far={90}
      />
      <directionalLight position={[20, 12, 24]} intensity={0.35} color="#7fb6ff" />
      <Environment resolution={64} frames={1}>
        <Lightformer intensity={1.6} color="#cfe6ff" position={[0, 6, -8]} scale={[18, 4, 1]} />
        <Lightformer intensity={0.8} color="#ffd6a8" position={[10, 3, 6]} rotation-y={-Math.PI / 2} scale={[10, 3, 1]} />
        <Lightformer intensity={0.5} color="#7fd8f0" position={[-10, 2, 4]} rotation-y={Math.PI / 2} scale={[10, 2, 1]} />
      </Environment>
    </>
  );
}

const presets: { id: CameraPreset; label: string; hint: string }[] = [
  { id: "top", label: "Top", hint: "Top-down plan view (drag to pan)" },
  { id: "iso", label: "Isometric", hint: "Fixed isometric angle" },
  { id: "orbit", label: "Orbit", hint: "Free orbit (drag to rotate, right-drag to pan)" },
];

export interface BoardLayers {
  city: CityData;
  quality: Quality;
  labels: boolean;
  grid: boolean;
  routes: MapRoute[];
  risk: (number | null)[][] | undefined;
  actors: MapActors | undefined;
  parcels: ParcelMarker[] | undefined;
  reducedMotion: boolean;
  /** Small props (grass tufts, pebbles); off in compare mode where they are sub-pixel. */
  detail: boolean;
}

/** One complete city board: terrain, obstacles, overlays, landmarks and vehicles. */
function CityBoard({ layers, board, offset, store, container, onLayout, children }: {
  layers: BoardLayers; board: number; offset: number; store: HoverStore; container: RefObject<HTMLDivElement | null>;
  onLayout: (layout: ObstacleLayout) => void; children?: ReactNode;
}) {
  const { city, quality, labels, grid, routes, risk, actors, parcels, reducedMotion, detail } = layers;
  const [cx, cz] = boardCenter(city);
  return (
    <group position={[offset - cx, 0, -cz]}>
      <Board city={city} />
      <Terrain city={city} quality={quality} detail={detail} />
      <Obstacles city={city} quality={quality} detail={detail} onLayout={onLayout} />
      {grid && <GridLines city={city} />}
      {risk && <RiskLayer city={city} risk={risk} />}
      {routes.map((route, index) => (
        <RouteLine key={index} city={city} route={route} reducedMotion={reducedMotion}
          color={route.color ?? palette.route[index % palette.route.length] ?? palette.route[0]} />
      ))}
      <Landmarks city={city} labels={labels} reducedMotion={reducedMotion} />
      {parcels && <Parcels city={city} parcels={parcels} />}
      {actors && <Actors city={city} actors={actors} labels={labels} reducedMotion={reducedMotion} />}
      {children}
      <PickPlane city={city} board={board} store={store} container={container} />
      <HoverHighlight city={city} board={board} store={store} reducedMotion={reducedMotion} />
    </group>
  );
}

/**
 * Everything that casts a shadow is static (vehicles only get a ground ring), so the shadow map is
 * rendered a few times after each change and then reused, which removes a whole render pass per frame.
 */
function ShadowBaker({ version }: { version: string }) {
  const gl = useThree((state) => state.gl);
  const pending = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    return () => { gl.shadowMap.autoUpdate = true; };
  }, [gl]);
  useEffect(() => { pending.current = 3; }, [version]);
  useFrame(() => {
    if (pending.current <= 0) return;
    gl.shadowMap.needsUpdate = true;
    pending.current--;
  });
  return null;
}

function PlaybackDriver({ playback }: { playback: SearchPlayback }) {
  useFrame((_, delta) => playback.tick(Math.min(delta, 0.1)));
  return null;
}

const coloringNames: Record<SearchColoring, string> = { g: "g cost", order: "expansion order", layer: "parcels delivered" };

export function CityMap({
  city, routes = [], risk, actors, parcels, search, compare, stamp, hud, overlay, background, legendExtra = [], describeCell, initialCamera = "iso", className,
  showLegend = true, showTooltip = true, showFrameMeter = true, onHover,
}: CityMapProps) {
  const reducedMotion = useReducedMotion();
  const container = useRef<HTMLDivElement>(null);
  const labelLayer = useRef<HTMLDivElement>(null);
  const store = useMemo(() => createHoverStore(), []);
  const [preset, setPreset] = useState<CameraPreset>(initialCamera);
  const [quality, setQuality] = useState<Quality>("high");
  const [grid, setGrid] = useState(true);
  const [labels, setLabels] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const [zoomSignal, setZoomSignal] = useState<ZoomSignal>({ dir: 0, id: 0 });
  const [stats, setStats] = useState<FrameStats | null>(null);
  const kinds = useRef<Map<number, ObstacleKind>>(new Map());
  const [layoutVersion, setLayoutVersion] = useState(0);
  const onLayout = useCallback((layout: ObstacleLayout) => {
    kinds.current = layout.kinds;
    setLayoutVersion((version) => version + 1);
  }, []);

  const [coloring, setColoring] = useState<SearchColoring>("g");
  const playback = useMemo(() => new SearchPlayback(), []);
  const reach = useMemo(() => (search || compare ? costToReach(city) : null), [city, search, compare]);
  const prepared = useMemo(() => {
    if (!reach) return [];
    return [search, compare].filter((trace) => !!trace).map((trace) => prepareTrace(city, trace, reach));
  }, [city, search, compare, reach]);
  useEffect(() => {
    if (prepared.length) playback.load(prepared.map((trace) => trace.cells.length), !reducedMotion);
    // reducedMotion only decides autoplay for a new trace; toggling it should not restart playback
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepared, playback]);
  useEffect(() => { (window as unknown as { __mapPlayback?: SearchPlayback }).__mapPlayback = playback; }, [playback]);
  const comparing = prepared.length > 1;
  const gap = 5;
  const offsets = comparing ? [-(city.cols + gap) / 2, (city.cols + gap) / 2] : [0];

  const layers: BoardLayers = { city, quality, labels, grid, routes, risk, actors, parcels, reducedMotion, detail: !comparing };
  const legend: LegendEntry[] = [
    ...(actors?.agent ? [{ label: "Agent vehicle", color: palette.agent, round: true }] : []),
    ...(actors?.vans?.length ? [{ label: "Fleet van", color: palette.agent, round: true }] : []),
    ...(actors?.rival ? [{ label: "Rival", color: palette.rival, round: true }] : []),
    ...routes.map((route, index) => ({
      label: route.label ?? (routes.length === 1 ? "Route" : "Route " + (index + 1)),
      color: route.color ?? palette.route[index % palette.route.length] ?? palette.route[0],
    })),
    ...legendExtra,
  ];
  const riskSpan = useMemo(() => (risk ? riskRange(risk) : undefined), [risk]);
  const tooltipContext: TooltipContext = {
    city, risk, describeCell,
    obstacleKind: (cell: Cell) => kinds.current.get(cell[0] * city.cols + cell[1]),
    searchInfo: (board: number, cell: Cell) => {
      const trace = prepared[board];
      const first = trace?.firstAt.get(cell[0] * city.cols + cell[1]);
      if (!trace || first === undefined || first >= playback.shown(board)) return null;
      return (comparing ? trace.trace.label + ": " : "") + "expanded #" + (first + 1) + " · " + (trace.layers[first] ?? 0)
        + " delivered · g " + Math.round(trace.g[first] ?? 0);
    },
  };
  const contextRef = useRef(tooltipContext);
  contextRef.current = tooltipContext;
  useEffect(() => {
    if (!onHover) return;
    let last = "";
    // report only when the cell changes, so pointer motion inside a cell costs the host nothing
    return store.subscribe(() => {
      const hover = store.get();
      const key = hover ? hover.board + ":" + hover.cell.join(",") : "";
      if (key === last) return;
      last = key;
      onHover(hover ? describeHover(contextRef.current, hover) : null);
    });
  }, [store, onHover]);
  const description = "3D city grid, " + city.rows + " by " + city.cols + ", with depot, " + city.stops.length + " stops and "
    + city.tunnels.length + " tunnel pairs" + (routes.length ? ", " + routes.length + " route" + (routes.length > 1 ? "s" : "") : "")
    + (risk ? ", delay risk overlay" : "") + (actors?.caption ? ", " + actors.caption : "");

  return (
    <div className={"cityMap " + (className ?? "")} ref={container}>
      <LabelLayerContext.Provider value={labelLayer}>
      <Canvas
        className="cityCanvas"
        shadows={quality === "high" ? "percentage" : false}
        /* no dpr prop: Canvas re-applies it on every render, which would undo AdaptiveResolution */
        gl={{ antialias: quality === "high", powerPreference: "high-performance" }}
        camera={{ position: [0, 60, 40], fov: 32, near: 0.2, far: 2000 }}
        onPointerMissed={() => store.set(null)}
        aria-label={description}
        role="img"
      >
        <color attach="background" args={[background ?? palette.background]} />
        <ClockDriver frozen={reducedMotion} />
        <FrameMeter onStats={setStats} />
        <AdaptiveResolution max={quality === "high" ? Math.min(1.5, window.devicePixelRatio || 1) : 0.85} min={quality === "high" ? 0.7 : 0.6} />
        <PlaybackDriver playback={playback} />
        <ShadowBaker version={[layoutVersion, quality, offsets.length, city.instanceId, labels].join(":")} />
        <Lights city={city} quality={quality} span={comparing ? city.cols + gap : 0} />
        {offsets.map((offset, board) => (
          <CityBoard key={board} layers={layers} board={board} offset={offset} store={store} container={container} onLayout={onLayout}>
            {prepared[board] && <SearchLayer city={city} prepared={prepared[board]} coloring={coloring} playback={playback} board={board} reducedMotion={reducedMotion} />}
            {comparing && prepared[board] && (
              <MapLabel position={[boardCenter(city)[0], 0.6, boardCenter(city)[1] - city.rows / 2 - 1.6]} tone="board" text={prepared[board].trace.label} />
            )}
          </CityBoard>
        ))}
        <CameraRig preset={preset} width={comparing ? city.cols * 2 + gap + 2 : city.cols + 2} depth={city.rows + 3}
          reducedMotion={reducedMotion} resetKey={resetKey} zoomSignal={zoomSignal}
          padTop={56} padBottom={prepared.length ? (comparing ? 150 : 140) : 40} />
      </Canvas>
      </LabelLayerContext.Provider>
      <div className="labelLayer" ref={labelLayer} aria-hidden />

      <div className="mapHud top">
        <div className="hudLeft">
          {hud}
          {showFrameMeter && stats && <span className="frameMeter mono" title="Mean frame time and render scale">{stats.frameMs.toFixed(1)} ms · {Math.round(stats.fps)} fps · {stats.dpr.toFixed(2)}x</span>}
        </div>
        <div className="hudRight">
          <div className="segmented" role="group" aria-label="Camera">
            {presets.map((item) => (
              <button key={item.id} type="button" title={item.hint} aria-pressed={preset === item.id}
                onClick={() => { setPreset(item.id); setResetKey((key) => key + 1); }}>{item.label}</button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Zoom">
            <button type="button" title="Zoom in" aria-label="Zoom in"
              onClick={() => setZoomSignal((prev) => ({ dir: 1, id: prev.id + 1 }))}>+</button>
            <button type="button" title="Zoom out" aria-label="Zoom out"
              onClick={() => setZoomSignal((prev) => ({ dir: -1, id: prev.id + 1 }))}>−</button>
            <button type="button" title="Reset camera to fit board" aria-label="Fit map"
              onClick={() => setResetKey((key) => key + 1)}>Fit</button>
          </div>
          <div className="segmented" role="group" aria-label="Layers">
            <button type="button" aria-pressed={grid} onClick={() => setGrid((value) => !value)}>Grid</button>
            <button type="button" aria-pressed={labels} onClick={() => setLabels((value) => !value)}>Labels</button>
            <button type="button" aria-pressed={quality === "low"} title="Fewer details, no shadows, lower resolution"
              onClick={() => setQuality((value) => (value === "high" ? "low" : "high"))}>Low quality</button>
          </div>
        </div>
      </div>
      {showLegend && <Legend city={city} extra={legend} risk={riskSpan} />}
      {prepared.length > 0 && <PlaybackBar city={city} playback={playback} traces={prepared} coloring={coloring} onColoring={setColoring}
        scaleLabel={coloringNames[coloring]} beside={showLegend} />}
      {showTooltip && <Tooltip store={store} context={tooltipContext} />}
      {overlay}
      <div className="mapHud bottom">
        <span />
        <div className="hudRight">
          {stamp && <span className="mapStamp">{stamp}</span>}
        </div>
      </div>
    </div>
  );
}
