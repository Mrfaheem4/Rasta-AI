import { Line } from "@react-three/drei";
import { MapLabel } from "./LabelLayer";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
  AdditiveBlending, BoxGeometry, CircleGeometry, CylinderGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OctahedronGeometry, Quaternion, RingGeometry, ShaderMaterial, TorusGeometry, Vector3,
} from "three";
import { useInstanced, type InstanceSpec } from "./Instancing";
import type { Line2, LineMaterial } from "three-stdlib";
import { cellToWorld, palette, tileTop, terrainOf } from "./Layout";
import { mapClock } from "./Shaders";
import type { Cell, CityData } from "./Types";

function surface(city: CityData, cell: Cell): [number, number, number] {
  const [x, z] = cellToWorld(city, cell);
  return [x, Math.max(0, tileTop[terrainOf(city, cell[0], cell[1])]), z];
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
      <MapLabel position={[0, 0.75, 0]} tone="depot" visible={labels} text="DEPOT" />
    </group>
  );
}

const spin = new Matrix4();
const spinRotation = new Quaternion();
const spinPosition = new Vector3();
const spinScale = new Vector3();
const yAxis = new Vector3(0, 1, 0);

/** Writes one animated instance matrix: position, rotation about y, uniform scale. */
function setSpin(mesh: InstancedMesh, index: number, x: number, y: number, z: number, angle: number, scale = 1): void {
  spinRotation.setFromAxisAngle(yAxis, angle);
  mesh.setMatrixAt(index, spin.compose(spinPosition.set(x, y, z), spinRotation, spinScale.setScalar(scale)));
}

/** Instanced beams for stops and portals: one draw call for every light column on the board. */
function beamInstancedMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uTime: mapClock },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vColor = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #endif
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        float fade = pow(1.0 - vUv.y, 2.2);
        float pulse = 0.75 + 0.25 * sin(uTime * 2.4 - vUv.y * 8.0);
        gl_FragColor = vec4(vColor * fade * pulse * 0.9, 1.0);
      }`,
  });
}

/**
 * Stops (ring, pole, floating gem, beam) and tunnel portals (dark disc, glowing torus, three studs,
 * beam) for the whole board, drawn as a handful of instanced meshes.
 */
function Markers({ city, labels }: { city: CityData; labels: boolean }) {
  const geometries = useMemo(() => ({
    stopRing: new RingGeometry(0.28, 0.36, 32).rotateX(-Math.PI / 2),
    pole: new CylinderGeometry(0.018, 0.024, 0.5, 6).translate(0, 0.25, 0),
    gem: new OctahedronGeometry(0.11, 0),
    beam: new CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0),
    disc: new CircleGeometry(0.34, 32).rotateX(-Math.PI / 2),
    torus: new TorusGeometry(0.34, 0.035, 8, 40).rotateX(-Math.PI / 2),
    stud: new BoxGeometry(0.07, 0.06, 0.07),
  }), []);
  const materials = useMemo(() => ({
    ring: new MeshBasicMaterial({ color: "#ffffff", toneMapped: false, transparent: true, opacity: 0.85 }),
    pole: new MeshStandardMaterial({ color: "#9aa4ad", metalness: 0.6, roughness: 0.3 }),
    gem: new MeshStandardMaterial({ color: palette.stop, emissive: palette.stop, emissiveIntensity: 1.4, toneMapped: false }),
    beam: beamInstancedMaterial(),
    disc: new MeshBasicMaterial({ color: "#05060a", transparent: true, opacity: 0.85 }),
    torus: new MeshStandardMaterial({ color: "#ffffff", emissive: "#ffffff", emissiveIntensity: 1.2, toneMapped: false }),
    stud: new MeshBasicMaterial({ color: "#ffffff", toneMapped: false }),
  }), []);
  const stops = useMemo(() => city.stops.map((cell) => surface(city, cell)), [city]);
  const portals = useMemo(() => city.tunnels.flatMap(([a, b], index) => {
    const color = palette.tunnel[index % palette.tunnel.length] ?? palette.tunnel[0];
    return [
      { at: surface(city, a), color, name: "T" + (index + 1) + "a" },
      { at: surface(city, b), color, name: "T" + (index + 1) + "b" },
    ];
  }), [city]);
  const ringItems = useMemo((): InstanceSpec[] => stops.map(([x, y, z]) => ({ position: [x, y + 0.025, z], color: palette.stop })), [stops]);
  const poleItems = useMemo((): InstanceSpec[] => stops.map(([x, y, z]) => ({ position: [x, y, z] })), [stops]);
  const gemItems = useMemo((): InstanceSpec[] => stops.map(([x, y, z]) => ({ position: [x, y + 0.62, z] })), [stops]);
  const beamItems = useMemo((): InstanceSpec[] => [
    ...stops.map(([x, y, z]): InstanceSpec => ({ position: [x, y, z], scale: [0.22, 1, 0.22], color: palette.stop })),
    ...portals.map(({ at: [x, y, z], color }): InstanceSpec => ({ position: [x, y, z], scale: [0.3, 0.8, 0.3], color })),
  ], [stops, portals]);
  const discItems = useMemo((): InstanceSpec[] => portals.map(({ at: [x, y, z] }) => ({ position: [x, y + 0.03, z] })), [portals]);
  const torusItems = useMemo((): InstanceSpec[] => portals.map(({ at: [x, y, z], color }) => ({ position: [x, y + 0.06, z], color })), [portals]);
  const studItems = useMemo((): InstanceSpec[] => portals.flatMap(({ at: [x, y, z] }) => [0, 1, 2].map((): InstanceSpec => ({ position: [x, y + 0.08, z] }))), [portals]);

  const ring = useInstanced(geometries.stopRing, materials.ring, ringItems, {}, { receiveShadow: false });
  const pole = useInstanced(geometries.pole, materials.pole, poleItems, {}, { castShadow: true });
  const gem = useInstanced(geometries.gem, materials.gem, gemItems, {}, { receiveShadow: false });
  const beam = useInstanced(geometries.beam, materials.beam, beamItems, {}, { receiveShadow: false });
  const disc = useInstanced(geometries.disc, materials.disc, discItems, {}, { receiveShadow: false });
  const torus = useInstanced(geometries.torus, materials.torus, torusItems, {}, { receiveShadow: false });
  const stud = useInstanced(geometries.stud, materials.stud, studItems, {}, { receiveShadow: false });

  useFrame(() => {
    const t = mapClock.value;
    stops.forEach(([x, y, z], index) => setSpin(gem, index, x, y + 0.62 + Math.sin(t * 2 + index) * 0.04, z, t * 1.2 + index));
    gem.instanceMatrix.needsUpdate = true;
    portals.forEach(({ at: [x, y, z] }, index) => {
      for (let k = 0; k < 3; k++) {
        const angle = t * 1.5 + (k / 3) * Math.PI * 2 + index;
        setSpin(stud, index * 3 + k, x + Math.cos(angle) * 0.34, y + 0.08, z + Math.sin(angle) * 0.34, -angle);
      }
    });
    stud.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <primitive object={ring} />
      <primitive object={pole} />
      <primitive object={gem} />
      <primitive object={disc} />
      <primitive object={torus} />
      <primitive object={stud} />
      <primitive object={beam} />
      {stops.map(([x, y, z], index) => (
        <MapLabel key={"s" + index} position={[x, y + 0.95, z]} tone="stop" visible={labels} text={String(index + 1)} />
      ))}
      {portals.map(({ at: [x, y, z], color, name }) => (
        <MapLabel key={name} position={[x, y + 0.85, z]} tone="tunnel" visible={labels} dot={color} text={name} />
      ))}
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
      <Markers city={city} labels={labels} />
      {city.tunnels.map(([a, b], index) => (
        <TunnelArc key={index} city={city} a={a} b={b} reducedMotion={reducedMotion}
          color={palette.tunnel[index % palette.tunnel.length] ?? palette.tunnel[0]} />
      ))}
    </group>
  );
}
