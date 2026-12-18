import { Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, PlaneGeometry, RingGeometry, ShaderMaterial,
} from "three";
import type { Line2 } from "three-stdlib";
import { VehicleModel } from "./Actors";
import { cellToWorld, palette, pathPoints, tileTop, terrainNames } from "./Layout";
import { BoardDimmer } from "./Overlays";
import { mapClock } from "./Shaders";
import { colourValues, easeInOut, FrontierTracker, type PreparedTrace, type SearchPlayback } from "./SearchTimeline";
import type { CityData, SearchColoring } from "./Types";

const rampGlsl = `
vec3 searchRamp(float t) {
  vec3 c0 = vec3(0.106, 0.227, 0.541);
  vec3 c1 = vec3(0.137, 0.651, 0.788);
  vec3 c2 = vec3(0.498, 0.878, 0.69);
  vec3 c3 = vec3(0.965, 0.827, 0.42);
  vec3 c4 = vec3(1.0, 0.478, 0.349);
  t = clamp(t, 0.0, 1.0) * 4.0;
  if (t < 1.0) return mix(c0, c1, t);
  if (t < 2.0) return mix(c1, c2, t - 1.0);
  if (t < 3.0) return mix(c2, c3, t - 2.0);
  return mix(c3, c4, t - 3.0);
}`;

const layerLift = 0.03;

function surfaceY(city: CityData, cell: number): number {
  const row = Math.floor(cell / city.cols);
  const code = city.grid[row]?.[cell % city.cols] ?? -1;
  const name = code < 0 ? "obstacle" : terrainNames[code] ?? "obstacle";
  return Math.max(0, tileTop[name]);
}

/**
 * Every expanded (cell, layer) is one instance. The vertex shader hides instances past uCount and
 * pops in the newest ones, so playback costs one uniform write per frame however long the trace is.
 */
function ExpandedTiles({ city, prepared, coloring, playback, board, reducedMotion }: {
  city: CityData; prepared: PreparedTrace; coloring: SearchColoring; playback: SearchPlayback; board: number; reducedMotion: boolean;
}) {
  const count = prepared.cells.length;
  const material = useMemo(() => new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uCount: { value: 0 }, uRate: { value: 60 }, uPop: { value: 1 }, uTime: mapClock, uPath: { value: 0 } },
    vertexShader: `
      attribute float aOrder;
      attribute float aNext;
      attribute float aValue;
      uniform float uCount;
      uniform float uRate;
      uniform float uPop;
      uniform float uPath;
      varying float vValue;
      varying float vFresh;
      varying vec2 vUv;
      void main() {
        vValue = aValue;
        vUv = uv;
        float age = (uCount - aOrder) / max(uRate, 1.0);
        // a cell expanded again with more parcels aboard hands over to its newer instance
        float visible = step(aOrder + 0.5, uCount + 0.5) * step(uCount, aNext);
        vFresh = uPop * exp(-age * 3.5) * visible;
        float grow = mix(1.0, smoothstep(0.0, 0.18, age), uPop);
        // once the path draws, the explored area settles back so the route reads on top
        float settle = 1.0 - 0.35 * uPath;
        vec3 p = position * (0.82 * grow * visible) ;
        p.y += vFresh * 0.35;
        vValue = aValue;
        vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * viewMatrix * world;
        vFresh *= settle;
      }`,
    fragmentShader: rampGlsl + `
      uniform float uPath;
      varying float vValue;
      varying float vFresh;
      varying vec2 vUv;
      void main() {
        vec2 d = abs(vUv - 0.5);
        float edge = max(d.x, d.y);
        float rim = smoothstep(0.36, 0.5, edge);
        vec3 col = searchRamp(vValue);
        col = mix(col, vec3(1.0), clamp(vFresh, 0.0, 1.0) * 0.85);
        float alpha = (0.62 + 0.3 * rim) * (1.0 - 0.4 * uPath) + vFresh * 0.4;
        gl_FragColor = vec4(col * (1.0 + vFresh * 1.6), alpha);
      }`,
  }), []);
  const geometry = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const mesh = useMemo(() => {
    const instanced = new InstancedMesh(geometry.clone(), material, Math.max(1, count));
    const matrix = new Matrix4();
    const order = new Float32Array(Math.max(1, count));
    const next = new Float32Array(Math.max(1, count));
    const later = new Map<number, number>();
    for (let i = count - 1; i >= 0; i--) {
      const cell = prepared.cells[i] ?? 0;
      next[i] = later.get(cell) ?? 1e9;
      later.set(cell, i);
    }
    for (let i = 0; i < count; i++) {
      const cell = prepared.cells[i] ?? 0;
      const [x, z] = cellToWorld(city, [Math.floor(cell / city.cols), cell % city.cols]);
      instanced.setMatrixAt(i, matrix.makeTranslation(x, surfaceY(city, cell) + 0.11 + (prepared.layers[i] ?? 0) * layerLift, z));
      order[i] = i;
    }
    instanced.count = count;
    instanced.geometry.setAttribute("aOrder", new InstancedBufferAttribute(order, 1));
    instanced.geometry.setAttribute("aNext", new InstancedBufferAttribute(next, 1));
    instanced.geometry.setAttribute("aValue", new InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1));
    instanced.frustumCulled = false;
    instanced.renderOrder = 4;
    return instanced;
  }, [city, prepared, count, geometry, material]);
  useEffect(() => {
    const attribute = mesh.geometry.getAttribute("aValue") as InstancedBufferAttribute;
    (attribute.array as Float32Array).set(colourValues(prepared, coloring));
    attribute.needsUpdate = true;
  }, [mesh, prepared, coloring]);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.dispose(); }, [mesh]);
  useFrame(() => {
    material.uniforms.uCount!.value = playback.shown(board);
    material.uniforms.uRate!.value = playback.speed;
    material.uniforms.uPop!.value = reducedMotion ? 0 : 1;
    material.uniforms.uPath!.value = playback.pathProgress(board);
  });
  return <primitive object={mesh} />;
}

/** Outline squares on the generated-but-unexpanded states, refreshed when the expansion count changes. */
function Frontier({ city, prepared, playback, board }: { city: CityData; prepared: PreparedTrace; playback: SearchPlayback; board: number }) {
  const tracker = useMemo(() => new FrontierTracker(city, prepared), [city, prepared]);
  const capacity = city.rows * city.cols * prepared.layerCount;
  const material = useMemo(() => new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: mapClock, uFade: { value: 1 } },
    vertexShader: "void main(){ gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform float uTime;
      uniform float uFade;
      void main() { gl_FragColor = vec4(vec3(1.0, 0.86, 0.45) * (0.75 + 0.25 * sin(uTime * 5.0)) * uFade, 1.0); }`,
  }), []);
  const mesh = useMemo(() => {
    const ring = new RingGeometry(0.34, 0.44, 4, 1).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2);
    const instanced = new InstancedMesh(ring, material, capacity);
    instanced.count = 0;
    instanced.frustumCulled = false;
    instanced.renderOrder = 5;
    return instanced;
  }, [capacity, material]);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.dispose(); }, [mesh]);
  const last = useRef(-1);
  const matrix = useMemo(() => new Matrix4(), []);
  useFrame(() => {
    const shown = Math.floor(playback.shown(board) + 1e-6);
    const path = playback.pathProgress(board);
    material.uniforms.uFade!.value = 1 - path;
    mesh.visible = path < 1;
    if (shown === last.current) return;
    last.current = shown;
    tracker.seek(shown);
    let i = 0;
    for (const key of tracker.open) {
      const cell = Math.floor(key / prepared.layerCount);
      const layer = key % prepared.layerCount;
      const [x, z] = cellToWorld(city, [Math.floor(cell / city.cols), cell % city.cols]);
      mesh.setMatrixAt(i++, matrix.makeTranslation(x, surfaceY(city, cell) + 0.13 + layer * layerLift, z));
    }
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

/** The found path draws itself as a glowing line; the agent van rides its leading edge. */
function PathReveal({ city, prepared, playback, board, reducedMotion }: {
  city: CityData; prepared: PreparedTrace; playback: SearchPlayback; board: number; reducedMotion: boolean;
}) {
  const points = useMemo(() => pathPoints(city, prepared.trace.path, 0.2), [city, prepared]);
  const lengths = useMemo(() => {
    const list = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      list.push((list[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    return list;
  }, [points]);
  const core = useRef<Line2>(null);
  const glow = useRef<Line2>(null);
  const agent = useRef<Group>(null);
  const spark = useRef<Mesh>(null);
  useFrame(() => {
    const progress = easeInOut(playback.pathProgress(board));
    const total = lengths[lengths.length - 1] ?? 0;
    const distance = progress * total;
    let segment = 0;
    while (segment < lengths.length - 2 && (lengths[segment + 1] ?? 0) < distance) segment++;
    const span = (lengths[segment + 1] ?? 0) - (lengths[segment] ?? 0);
    const local = span > 0 ? (distance - (lengths[segment] ?? 0)) / span : 0;
    const visibleSegments = progress <= 0 ? 0 : Math.min(points.length - 1, segment + (local > 0 ? 1 : 0));
    for (const line of [core.current, glow.current]) {
      if (line) line.geometry.instanceCount = visibleSegments;
    }
    const a = points[segment];
    const b = points[segment + 1] ?? a;
    const node = agent.current;
    if (!node || !a || !b) return;
    node.visible = progress > 0;
    const x = a[0] + (b[0] - a[0]) * local;
    const y = a[1] + (b[1] - a[1]) * local - 0.2;
    const z = a[2] + (b[2] - a[2]) * local;
    node.position.set(x, y, z);
    if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 1e-3) node.rotation.y = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
    if (spark.current) {
      const pulse = reducedMotion ? 1 : 1 + 0.25 * Math.sin(mapClock.value * 10);
      spark.current.scale.setScalar(progress < 1 ? pulse : 0.001);
    }
  });
  if (points.length < 2) return null;
  return (
    <group>
      <Line ref={glow} points={points} color={palette.agent} lineWidth={12} transparent opacity={0.25} depthWrite={false} toneMapped={false} renderOrder={10} />
      <Line ref={core} points={points} color="#d9fff0" lineWidth={3.6} toneMapped={false} renderOrder={11} />
      <group ref={agent} visible={false}>
        <VehicleModel color={palette.agent} style="van" />
        <mesh ref={spark} position={[0, 0.2, 0]}>
          <sphereGeometry args={[0.09, 12, 12]} />
          <meshBasicMaterial color="#e8fff6" toneMapped={false} transparent opacity={0.9} />
        </mesh>
      </group>
    </group>
  );
}

/** Dims the city under an active search so the expansion wave reads against busy terrain. */
export function SearchLayer({ city, prepared, coloring, playback, board, reducedMotion }: {
  city: CityData; prepared: PreparedTrace; coloring: SearchColoring; playback: SearchPlayback; board: number; reducedMotion: boolean;
}) {
  return (
    <group>
      <BoardDimmer city={city} />
      <ExpandedTiles city={city} prepared={prepared} coloring={coloring} playback={playback} board={board} reducedMotion={reducedMotion} />
      <Frontier city={city} prepared={prepared} playback={playback} board={board} />
      {prepared.trace.found && <PathReveal city={city} prepared={prepared} playback={playback} board={board} reducedMotion={reducedMotion} />}
    </group>
  );
}
