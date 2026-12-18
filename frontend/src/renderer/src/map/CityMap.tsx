import { Environment, Lightformer } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Actors, Parcels } from "./Actors";
import { Board } from "./Board";
import { CameraRig } from "./CameraRig";
import { ClockDriver, FrameMeter, useReducedMotion, type FrameStats } from "./Hooks";
import { createHoverStore, type HoverStore } from "./HoverStore";
import { Landmarks } from "./Landmarks";
import { boardCenter, palette } from "./Layout";
import { Legend, type LegendEntry } from "./Legend";
import { Obstacles } from "./Obstacles";
import { GridLines, HoverHighlight, PickPlane, RiskLayer, RouteLine } from "./Overlays";
import type { ObstacleKind, ObstacleLayout } from "./PropPlan";
import { Terrain } from "./Terrain";
import { Tooltip } from "./Tooltip";
import type { CameraPreset, Cell, CityData, CityMapProps, MapActors, MapRoute, ParcelMarker, Quality } from "./Types";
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
}

/** One complete city board: terrain, obstacles, overlays, landmarks and vehicles. */
function CityBoard({ layers, board, offset, store, container, onLayout, children }: {
  layers: BoardLayers; board: number; offset: number; store: HoverStore; container: RefObject<HTMLDivElement | null>;
  onLayout: (layout: ObstacleLayout) => void; children?: ReactNode;
}) {
  const { city, quality, labels, grid, routes, risk, actors, parcels, reducedMotion } = layers;
  const [cx, cz] = boardCenter(city);
  return (
    <group position={[offset - cx, 0, -cz]}>
      <Board city={city} />
      <Terrain city={city} quality={quality} />
      <Obstacles city={city} quality={quality} onLayout={onLayout} />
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

export function CityMap({
  city, routes = [], risk, actors, parcels, stamp, hud, legendExtra = [], describeCell, initialCamera = "iso", className,
}: CityMapProps) {
  const reducedMotion = useReducedMotion();
  const container = useRef<HTMLDivElement>(null);
  const store = useMemo(() => createHoverStore(), []);
  const [preset, setPreset] = useState<CameraPreset>(initialCamera);
  const [quality, setQuality] = useState<Quality>("high");
  const [grid, setGrid] = useState(true);
  const [labels, setLabels] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const [stats, setStats] = useState<FrameStats | null>(null);
  const kinds = useRef<Map<number, ObstacleKind>>(new Map());
  const onLayout = useCallback((layout: ObstacleLayout) => { kinds.current = layout.kinds; }, []);

  const layers: BoardLayers = { city, quality, labels, grid, routes, risk, actors, parcels, reducedMotion };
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
  const description = "3D city grid, " + city.rows + " by " + city.cols + ", with depot, " + city.stops.length + " stops and "
    + city.tunnels.length + " tunnel pairs" + (routes.length ? ", " + routes.length + " route" + (routes.length > 1 ? "s" : "") : "")
    + (risk ? ", delay risk overlay" : "") + (actors?.caption ? ", " + actors.caption : "");

  return (
    <div className={"cityMap " + (className ?? "")} ref={container}>
      <Canvas
        className="cityCanvas"
        shadows={quality === "high"}
        dpr={quality === "high" ? [1, 1.5] : 0.85}
        gl={{ antialias: quality === "high", powerPreference: "high-performance" }}
        camera={{ position: [0, 60, 40], fov: 32, near: 0.5, far: 600 }}
        onPointerMissed={() => store.set(null)}
        aria-label={description}
        role="img"
      >
        <color attach="background" args={[palette.background]} />
        <ClockDriver frozen={reducedMotion} />
        <FrameMeter onStats={setStats} />
        <Lights city={city} quality={quality} span={0} />
        <CityBoard layers={layers} board={0} offset={0} store={store} container={container} onLayout={onLayout} />
        <CameraRig preset={preset} width={city.cols + 2} depth={city.rows + 2} reducedMotion={reducedMotion} resetKey={resetKey} />
      </Canvas>

      <div className="mapHud top">
        <div className="hudLeft">{hud}</div>
        <div className="hudRight">
          <div className="segmented" role="group" aria-label="Camera">
            {presets.map((item) => (
              <button key={item.id} type="button" title={item.hint} aria-pressed={preset === item.id}
                onClick={() => { setPreset(item.id); setResetKey((key) => key + 1); }}>{item.label}</button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Layers">
            <button type="button" aria-pressed={grid} onClick={() => setGrid((value) => !value)}>Grid</button>
            <button type="button" aria-pressed={labels} onClick={() => setLabels((value) => !value)}>Labels</button>
            <button type="button" aria-pressed={quality === "low"} title="Fewer details, no shadows, lower resolution"
              onClick={() => setQuality((value) => (value === "high" ? "low" : "high"))}>Low quality</button>
          </div>
        </div>
      </div>
      <Legend city={city} extra={legend} risk={!!risk} search={null} />
      <Tooltip store={store} context={{
        city, risk, describeCell,
        obstacleKind: (cell: Cell) => kinds.current.get(cell[0] * city.cols + cell[1]),
        searchInfo: () => null,
      }} />
      <div className="mapHud bottom">
        <span />
        <div className="hudRight">
          {stats && <span className="frameMeter mono" title="Mean frame time">{stats.frameMs.toFixed(1)} ms · {Math.round(stats.fps)} fps</span>}
          {stamp && <span className="mapStamp">{stamp}</span>}
        </div>
      </div>
    </div>
  );
}
