import { Environment, Lightformer } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useState } from "react";
import { Board } from "./Board";
import { CameraRig } from "./CameraRig";
import { ClockDriver, FrameMeter, useReducedMotion, type FrameStats } from "./Hooks";
import { boardCenter, palette } from "./Layout";
import { Obstacles } from "./Obstacles";
import { Terrain } from "./Terrain";
import type { CameraPreset, CityData, CityMapProps, Quality } from "./Types";
import "./CityMap.css";

function Lights({ city, quality }: { city: CityData; quality: Quality }) {
  const span = Math.max(city.rows, city.cols) / 2 + 2;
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
        shadow-camera-left={-span}
        shadow-camera-right={span}
        shadow-camera-top={span}
        shadow-camera-bottom={-span}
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

const presets: { id: CameraPreset; label: string }[] = [
  { id: "top", label: "Top" },
  { id: "iso", label: "Isometric" },
  { id: "orbit", label: "Orbit" },
];

export function CityMap({ city, stamp, hud, initialCamera = "iso", className }: CityMapProps) {
  const reducedMotion = useReducedMotion();
  const [preset, setPreset] = useState<CameraPreset>(initialCamera);
  const [quality, setQuality] = useState<Quality>("high");
  const [resetKey, setResetKey] = useState(0);
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [cx, cz] = boardCenter(city);

  return (
    <div className={"cityMap " + (className ?? "")}>
      <Canvas
        className="cityCanvas"
        shadows={quality === "high"}
        dpr={quality === "high" ? [1, 1.75] : 1}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        camera={{ position: [0, 60, 40], fov: 32, near: 0.5, far: 600 }}
      >
        <color attach="background" args={[palette.background]} />
        <ClockDriver frozen={reducedMotion} />
        <FrameMeter onStats={setStats} />
        <Lights city={city} quality={quality} />
        <group position={[-cx, 0, -cz]}>
          <Board city={city} />
          <Terrain city={city} quality={quality} />
          <Obstacles city={city} quality={quality} />
        </group>
        <CameraRig preset={preset} width={city.cols + 2} depth={city.rows + 2} reducedMotion={reducedMotion} resetKey={resetKey} />
      </Canvas>

      <div className="mapHud top">
        <div className="hudLeft">{hud}</div>
        <div className="hudRight">
          <div className="segmented" role="group" aria-label="Camera">
            {presets.map((item) => (
              <button key={item.id} type="button" aria-pressed={preset === item.id}
                onClick={() => { setPreset(item.id); setResetKey((key) => key + 1); }}>{item.label}</button>
            ))}
          </div>
          <button type="button" className="hudToggle" aria-pressed={quality === "low"}
            onClick={() => setQuality((value) => (value === "high" ? "low" : "high"))}>Low quality</button>
        </div>
      </div>
      <div className="mapHud bottom">
        {stats && <span className="frameMeter mono">{stats.frameMs.toFixed(1)} ms · {Math.round(stats.fps)} fps</span>}
        {stamp && <span className="mapStamp">{stamp}</span>}
      </div>
    </div>
  );
}
