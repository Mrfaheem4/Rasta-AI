import { Html, Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type ReactNode } from "react";
import { AdditiveBlending, Color, DoubleSide, Group, Mesh, ShaderMaterial } from "three";
import type { Line2, LineMaterial } from "three-stdlib";
import { cellToWorld, palette, tileTop, terrainOf } from "./Layout";
import { mapClock } from "./Shaders";
import type { Cell, CityData } from "./Types";

export function MapLabel({ position, children, tone, visible = true }: {
  position: [number, number, number]; children: ReactNode; tone: string; visible?: boolean;
}) {
  if (!visible) return null;
  return (
    <Html position={position} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
      <div className={"mapLabel " + tone}>{children}</div>
    </Html>
  );
}

function surface(city: CityData, cell: Cell): [number, number, number] {
  const [x, z] = cellToWorld(city, cell);
  return [x, Math.max(0, tileTop[terrainOf(city, cell[0], cell[1])]), z];
}

/** Soft vertical light column, brightest at the base, used for stops and portals. */
function beamMaterial(color: string): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uColor: { value: new Color(color) }, uTime: mapClock },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float fade = pow(1.0 - vUv.y, 2.2);
        float pulse = 0.75 + 0.25 * sin(uTime * 2.4 - vUv.y * 8.0);
        gl_FragColor = vec4(uColor * fade * pulse * 0.9, 1.0);
      }`,
  });
}

function Depot({ city, labels }: { city: CityData; labels: boolean }) {
  const [x, y, z] = surface(city, city.start);
  const ring = useRef<Mesh>(null);
  useFrame(() => { if (ring.current) ring.current.rotation.z = mapClock.value * 0.4; });
  return (
    <group position={[x, y, z]}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.36, 0.46, 6]} />
        <meshBasicMaterial color={palette.depot} toneMapped={false} transparent opacity={0.9} />
      </mesh>
      {/* warehouse: shed, pitched roof, roller door */}
      <mesh position={[0, 0.14, 0]} castShadow>
        <boxGeometry args={[0.5, 0.28, 0.38]} />
        <meshStandardMaterial color="#c9d6d2" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.3, 0]} rotation={[0, 0, Math.PI / 4]} scale={[1, 1, 1]} castShadow>
        <boxGeometry args={[0.26, 0.26, 0.4]} />
        <meshStandardMaterial color={palette.depot} roughness={0.4} emissive={palette.depot} emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[0, 0.1, 0.191]}>
        <planeGeometry args={[0.24, 0.18]} />
        <meshStandardMaterial color="#38413f" roughness={0.5} />
      </mesh>
      <MapLabel position={[0, 0.75, 0]} tone="depot" visible={labels}>DEPOT</MapLabel>
    </group>
  );
}

function Stop({ city, cell, index, labels }: { city: CityData; cell: Cell; index: number; labels: boolean }) {
  const [x, y, z] = surface(city, cell);
  const gem = useRef<Mesh>(null);
  const beam = useMemo(() => beamMaterial(palette.stop), []);
  useFrame(() => {
    if (!gem.current) return;
    gem.current.rotation.y = mapClock.value * 1.2 + index;
    gem.current.position.y = 0.62 + Math.sin(mapClock.value * 2 + index) * 0.04;
  });
  return (
    <group position={[x, y, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
        <ringGeometry args={[0.28, 0.36, 32]} />
        <meshBasicMaterial color={palette.stop} toneMapped={false} transparent opacity={0.85} />
      </mesh>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.018, 0.024, 0.5, 6]} />
        <meshStandardMaterial color="#9aa4ad" metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh ref={gem} position={[0, 0.62, 0]} castShadow>
        <octahedronGeometry args={[0.11, 0]} />
        <meshStandardMaterial color={palette.stop} emissive={palette.stop} emissiveIntensity={1.4} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.5, 0]} material={beam}>
        <cylinderGeometry args={[0.12, 0.3, 1, 16, 1, true]} />
      </mesh>
      <MapLabel position={[0, 0.95, 0]} tone="stop" visible={labels}>{index + 1}</MapLabel>
    </group>
  );
}

function Portal({ city, cell, color, name, labels }: { city: CityData; cell: Cell; color: string; name: string; labels: boolean }) {
  const [x, y, z] = surface(city, cell);
  const ring = useRef<Group>(null);
  const beam = useMemo(() => beamMaterial(color), [color]);
  useFrame(() => { if (ring.current) ring.current.rotation.y = mapClock.value * 1.5; });
  return (
    <group position={[x, y, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <circleGeometry args={[0.34, 32]} />
        <meshBasicMaterial color="#05060a" transparent opacity={0.85} />
      </mesh>
      <group ref={ring} position={[0, 0.06, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.34, 0.035, 8, 40]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.6} toneMapped={false} />
        </mesh>
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[Math.cos((i / 3) * Math.PI * 2) * 0.34, 0.02, Math.sin((i / 3) * Math.PI * 2) * 0.34]}>
            <boxGeometry args={[0.07, 0.06, 0.07]} />
            <meshBasicMaterial color="#ffffff" toneMapped={false} />
          </mesh>
        ))}
      </group>
      <mesh position={[0, 0.4, 0]} material={beam}>
        <cylinderGeometry args={[0.3, 0.3, 0.8, 24, 1, true]} />
      </mesh>
      <MapLabel position={[0, 0.85, 0]} tone="tunnel" visible={labels}><span style={{ color }}>●</span> {name}</MapLabel>
    </group>
  );
}

function TunnelArc({ city, a, b, color, reducedMotion }: { city: CityData; a: Cell; b: Cell; color: string; reducedMotion: boolean }) {
  const points = useMemo(() => {
    const [ax, ay, az] = surface(city, a);
    const [bx, by, bz] = surface(city, b);
    const distance = Math.hypot(bx - ax, bz - az);
    const height = 1.4 + distance * 0.25;
    const list: [number, number, number][] = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      list.push([ax + (bx - ax) * t, ay + (by - ay) * t + 0.1 + Math.sin(Math.PI * t) * height, az + (bz - az) * t]);
    }
    return list;
  }, [city, a, b]);
  const dashes = useRef<Line2>(null);
  useFrame((_, delta) => {
    const material = dashes.current?.material as LineMaterial | undefined;
    if (material && !reducedMotion) material.dashOffset -= delta * 0.9;
  });
  return (
    <group>
      <Line points={points} color={color} lineWidth={6} transparent opacity={0.16} depthWrite={false} toneMapped={false} />
      <Line ref={dashes} points={points} color={color} lineWidth={2} dashed dashSize={0.35} gapSize={0.3} toneMapped={false} />
    </group>
  );
}

export function Landmarks({ city, labels, reducedMotion }: { city: CityData; labels: boolean; reducedMotion: boolean }) {
  return (
    <group>
      <Depot city={city} labels={labels} />
      {city.stops.map((cell, index) => <Stop key={cell.join(",")} city={city} cell={cell} index={index} labels={labels} />)}
      {city.tunnels.map(([a, b], index) => {
        const color = palette.tunnel[index % palette.tunnel.length] ?? palette.tunnel[0];
        return (
          <group key={index}>
            <Portal city={city} cell={a} color={color} name={"T" + (index + 1) + "a"} labels={labels} />
            <Portal city={city} cell={b} color={color} name={"T" + (index + 1) + "b"} labels={labels} />
            <TunnelArc city={city} a={a} b={b} color={color} reducedMotion={reducedMotion} />
          </group>
        );
      })}
    </group>
  );
}
