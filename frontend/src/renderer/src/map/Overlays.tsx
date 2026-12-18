import { Line } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, MathUtils, PlaneGeometry, ShaderMaterial,
} from "three";
import type { Line2, LineMaterial } from "three-stdlib";
import { useInstanced, type InstanceSpec } from "./Instancing";
import { boardCenter, cellToWorld, palette, pathPoints, terrainOf, tileTop } from "./Layout";
import { useHover, type HoverStore } from "./HoverStore";
import type { CityData, MapRoute } from "./Types";

const overlayY = 0.095;

export function GridLines({ city }: { city: CityData }) {
  const geometry = useMemo(() => {
    const [x0, z0] = cellToWorld(city, [0, 0]);
    const left = x0 - 0.5;
    const top = z0 - 0.5;
    const positions: number[] = [];
    for (let col = 0; col <= city.cols; col++) positions.push(left + col, overlayY, top, left + col, overlayY, top + city.rows);
    for (let row = 0; row <= city.rows; row++) positions.push(left, overlayY, top + row, left + city.cols, overlayY, top + row);
    const built = new BufferGeometry();
    built.setAttribute("position", new Float32BufferAttribute(positions, 3));
    return built;
  }, [city]);
  const material = useMemo(() => new LineBasicMaterial({ color: palette.grid, transparent: true, opacity: 0.2, depthWrite: false }), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <lineSegments geometry={geometry} material={material} renderOrder={2} />;
}

/** Darkens the board under an overlay so its colours read over the terrain. Draws before the overlay. */
export function BoardDimmer({ city, opacity = 0.42 }: { city: CityData; opacity?: number }) {
  const [x0, z0] = cellToWorld(city, [0, 0]);
  const [x1, z1] = cellToWorld(city, [city.rows - 1, city.cols - 1]);
  return (
    <mesh position={[(x0 + x1) / 2, 0.092, (z0 + z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
      <planeGeometry args={[city.cols, city.rows]} />
      <meshBasicMaterial color="#0c0c0e" transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
}

/**
 * The span the risk colours stretch over: the slot's lowest to highest delay probability, at least
 * 10 points wide so near-uniform slots stay calm instead of amplifying noise.
 */
export function riskRange(risk: (number | null)[][]): [number, number] {
  let low = 1;
  let high = 0;
  for (const cells of risk) for (const value of cells) {
    if (value === null) continue;
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  if (low > high) return [0, 1];
  const span = Math.max(0.1, high - low);
  const start = Math.min(Math.max(0, low), 1 - span);
  return [start, start + span];
}

/** Delay probability per cell: sky → sand → rose over the slot's range, opacity from the absolute value. */
export function RiskLayer({ city, risk }: { city: CityData; risk: (number | null)[][] }) {
  const [low, high] = useMemo(() => riskRange(risk), [risk]);
  const geometry = useMemo(() => new PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2), []);
  const material = useMemo(() => new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uLow: { value: 0 }, uHigh: { value: 1 } },
    vertexShader: `
      attribute float aRisk;
      varying float vRisk;
      varying vec2 vUv;
      void main() { vRisk = aRisk; vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uLow;
      uniform float uHigh;
      varying float vRisk;
      varying vec2 vUv;
      void main() {
        float t = clamp((vRisk - uLow) / max(0.001, uHigh - uLow), 0.0, 1.0);
        vec3 a = vec3(0.43, 0.69, 0.84);
        vec3 b = vec3(0.89, 0.73, 0.44);
        vec3 c = vec3(0.91, 0.36, 0.45);
        vec3 col = t < 0.5 ? mix(a, b, t * 2.0) : mix(b, c, (t - 0.5) * 2.0);
        vec2 d = abs(vUv - 0.5);
        float rim = smoothstep(0.42, 0.5, max(d.x, d.y));
        gl_FragColor = vec4(col, min(0.9, 0.52 + 0.25 * t + 0.15 * vRisk) * (0.8 + rim * 0.2));
        #include <colorspace_fragment>
      }`,
  }), []);
  const { items, values } = useMemo(() => {
    const items: InstanceSpec[] = [];
    const values: number[] = [];
    risk.forEach((cells, row) => cells.forEach((value, col) => {
      if (value === null || terrainOf(city, row, col) === "obstacle") return;
      const [x, z] = cellToWorld(city, [row, col]);
      items.push({ position: [x, Math.max(0.05, tileTop[terrainOf(city, row, col)] + 0.03), z] });
      values.push(Math.min(1, Math.max(0, value)));
    }));
    return { items, values };
  }, [city, risk]);
  const mesh = useInstanced(geometry, material, items, { aRisk: { size: 1, values } }, { receiveShadow: false });
  useEffect(() => {
    material.uniforms.uLow!.value = low;
    material.uniforms.uHigh!.value = high;
  }, [material, low, high]);
  return (
    <>
      <BoardDimmer city={city} opacity={0.3} />
      <primitive object={mesh} renderOrder={3} />
    </>
  );
}

/** Invisible plane over one board that turns pointer positions into cells. */
export function PickPlane({ city, board, store, container }: {
  city: CityData; board: number; store: HoverStore; container: React.RefObject<HTMLDivElement | null>;
}) {
  const [cx, cz] = boardCenter(city);
  const onMove = (event: ThreeEvent<PointerEvent>) => {
    const [x0, z0] = cellToWorld(city, [0, 0]);
    const local = event.object.parent?.worldToLocal(event.point.clone()) ?? event.point;
    const col = Math.round(local.x - x0);
    const row = Math.round(local.z - z0);
    const bounds = container.current?.getBoundingClientRect();
    if (row < 0 || col < 0 || row >= city.rows || col >= city.cols || !bounds) { store.set(null); return; }
    store.set({ cell: [row, col], board, x: event.nativeEvent.clientX - bounds.left, y: event.nativeEvent.clientY - bounds.top });
  };
  return (
    <mesh position={[cx, 0.08, cz]} rotation={[-Math.PI / 2, 0, 0]} onPointerMove={onMove} onPointerLeave={() => store.set(null)}>
      <planeGeometry args={[city.cols, city.rows]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
    </mesh>
  );
}

export function HoverHighlight({ city, board, store, reducedMotion }: { city: CityData; board: number; store: HoverStore; reducedMotion: boolean }) {
  const hover = useHover(store);
  const group = useRef<Group>(null);
  const active = hover && hover.board === board ? hover.cell : null;
  const blocked = active ? terrainOf(city, active[0], active[1]) === "obstacle" : false;
  const outline = useMemo(() => {
    const h = 0.5;
    const built = new BufferGeometry();
    built.setAttribute("position", new Float32BufferAttribute([-h, 0, -h, h, 0, -h, h, 0, -h, h, 0, h, h, 0, h, -h, 0, h, -h, 0, h, -h, 0, -h], 3));
    return built;
  }, []);
  useFrame((_, delta) => {
    const node = group.current;
    if (!node || !active) return;
    const [x, z] = cellToWorld(city, active);
    const y = Math.max(0.06, tileTop[terrainOf(city, active[0], active[1])]) + 0.04;
    if (reducedMotion || Math.hypot(node.position.x - x, node.position.z - z) > 6) node.position.set(x, y, z);
    else {
      node.position.x = MathUtils.damp(node.position.x, x, 28, delta);
      node.position.z = MathUtils.damp(node.position.z, z, 28, delta);
      node.position.y = y;
    }
  });
  const color = blocked ? "#ff6b7d" : palette.hover;
  return (
    <group ref={group} visible={!!active}>
      <lineSegments geometry={outline} renderOrder={6}>
        <lineBasicMaterial color={color} transparent opacity={0.95} depthTest={false} toneMapped={false} />
      </lineSegments>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color={color} transparent opacity={0.12} depthWrite={false} depthTest={false} />
      </mesh>
    </group>
  );
}

/** A route as a glowing tube-like line with dashes flowing in the travel direction. */
export function RouteLine({ city, route, color, reducedMotion }: { city: CityData; route: MapRoute; color: string; reducedMotion: boolean }) {
  const points = useMemo(() => pathPoints(city, route.path, 0.16), [city, route.path]);
  const dashes = useRef<Line2>(null);
  useFrame((_, delta) => {
    const material = dashes.current?.material as LineMaterial | undefined;
    if (material && !reducedMotion) material.dashOffset -= delta * 1.4;
  });
  if (points.length < 2) return null;
  return (
    <group>
      <Line points={points} color={color} lineWidth={9} transparent opacity={0.22} depthWrite={false} toneMapped={false} renderOrder={7} />
      <Line points={points} color={color} lineWidth={3.2} toneMapped={false} renderOrder={8} />
      <Line ref={dashes} points={points} color="#ffffff" lineWidth={1.6} dashed dashSize={0.25} gapSize={0.55} transparent opacity={0.85} toneMapped={false} renderOrder={9} />
    </group>
  );
}
