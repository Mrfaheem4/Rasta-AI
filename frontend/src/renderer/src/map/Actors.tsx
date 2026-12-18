import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { MapLabel } from "./LabelLayer";
import { cellToWorld, palette, tileTop, terrainOf } from "./Layout";
import { mapClock } from "./Shaders";
import type { Cell, CityData, MapActors, ParcelMarker, VanMarker } from "./Types";

type VehicleStyle = "van" | "rival";

/** Low-poly delivery van (or the rival's pickup), facing +x before rotation. */
export function VehicleModel({ color, style }: { color: string; style: VehicleStyle }) {
  const light = useRef<Mesh>(null);
  const body = useMemo(() => new MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3, emissive: color, emissiveIntensity: 0.18 }), [color]);
  useFrame(() => {
    const node = light.current;
    if (!node) return;
    const on = style === "rival" ? Math.sin(mapClock.value * 14) > 0 : Math.sin(mapClock.value * 3) > 0.2;
    (node.material as MeshStandardMaterial).emissiveIntensity = on ? 4 : 0.4;
  });
  const wheels: [number, number][] = [[0.13, 0.11], [0.13, -0.11], [-0.13, 0.11], [-0.13, -0.11]];
  return (
    <group>
      {style === "van" ? (
        <>
          <mesh position={[-0.04, 0.13, 0]} material={body}>
            <boxGeometry args={[0.34, 0.18, 0.22]} />
          </mesh>
          <mesh position={[0.16, 0.1, 0]} material={body}>
            <boxGeometry args={[0.1, 0.12, 0.21]} />
          </mesh>
          <mesh position={[0.205, 0.12, 0]}>
            <boxGeometry args={[0.012, 0.07, 0.18]} />
            <meshStandardMaterial color="#0d1a24" roughness={0.1} metalness={0.6} />
          </mesh>
          <mesh position={[-0.04, 0.13, 0.111]}>
            <planeGeometry args={[0.2, 0.08]} />
            <meshBasicMaterial color="#0b1512" />
          </mesh>
        </>
      ) : (
        <>
          <mesh position={[-0.07, 0.085, 0]} material={body}>
            <boxGeometry args={[0.24, 0.07, 0.22]} />
          </mesh>
          <mesh position={[0.08, 0.12, 0]} material={body}>
            <boxGeometry args={[0.16, 0.14, 0.21]} />
          </mesh>
          <mesh position={[0.165, 0.14, 0]}>
            <boxGeometry args={[0.012, 0.07, 0.18]} />
            <meshStandardMaterial color="#1a0d12" roughness={0.1} metalness={0.6} />
          </mesh>
        </>
      )}
      <mesh ref={light} position={[style === "van" ? 0.02 : 0.08, style === "van" ? 0.235 : 0.205, 0]}>
        <boxGeometry args={[0.05, 0.025, 0.14]} />
        <meshStandardMaterial color={style === "van" ? "#ffd36b" : "#ff2244"} emissive={style === "van" ? "#ffb020" : "#ff1030"} emissiveIntensity={2} toneMapped={false} />
      </mesh>
      {wheels.map(([x, z]) => (
        <mesh key={x + ":" + z} position={[x, 0.045, z]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 0.035, 10]} />
          <meshStandardMaterial color="#111317" roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

function surface(city: CityData, cell: Cell): [number, number, number] {
  const [x, z] = cellToWorld(city, cell);
  return [x, Math.max(0, tileTop[terrainOf(city, cell[0], cell[1])]), z];
}

/**
 * Glides to its cell each time the cell changes, turning to face the direction of travel.
 * A jump longer than two cells is a teleport, so the vehicle blinks there instead of sliding across.
 */
export function Vehicle({ city, cell, color, style, label, offset = [0, 0], size = 1, reducedMotion }: {
  city: CityData; cell: Cell; color: string; style: VehicleStyle; label?: string | undefined; offset?: [number, number]; size?: number; reducedMotion: boolean;
}) {
  const group = useRef<Group>(null);
  const ring = useRef<Mesh>(null);
  const heading = useRef(0);
  const placed = useRef(false);
  const [tx, ty, tz] = surface(city, cell);
  const target = { x: tx + offset[0], y: ty, z: tz + offset[1] };
  useFrame((_, delta) => {
    const node = group.current;
    if (!node) return;
    const dx = target.x - node.position.x;
    const dz = target.z - node.position.z;
    const distance = Math.hypot(dx, dz);
    if (!placed.current || reducedMotion || distance > 2.5) {
      node.position.set(target.x, target.y, target.z);
      placed.current = true;
    } else if (distance > 0.001) {
      node.position.x = MathUtils.damp(node.position.x, target.x, 9, delta);
      node.position.z = MathUtils.damp(node.position.z, target.z, 9, delta);
      node.position.y = MathUtils.damp(node.position.y, target.y, 9, delta);
      if (distance > 0.05) heading.current = Math.atan2(-dz, dx);
    }
    node.rotation.y = reducedMotion ? heading.current : node.rotation.y + angleDelta(node.rotation.y, heading.current) * Math.min(1, delta * 12);
    if (ring.current) {
      const pulse = reducedMotion ? 1 : 1 + 0.12 * Math.sin(mapClock.value * (style === "rival" ? 6 : 3));
      ring.current.scale.setScalar(pulse);
    }
  });
  return (
    <group ref={group} scale={size}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.3, 0.36, 32]} />
        <meshBasicMaterial color={color} toneMapped={false} transparent opacity={0.85} />
      </mesh>
      <VehicleModel color={color} style={style} />
      {label && <MapLabel position={[0, 0.55, 0]} tone={style === "rival" ? "rival" : "vehicle"} text={label} />}
    </group>
  );
}

function angleDelta(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/** Vans sharing a cell fan out on a small circle so each stays visible. */
function vanOffsets(vans: VanMarker[]): Map<number, [number, number]> {
  const byCell = new Map<string, VanMarker[]>();
  for (const van of vans) {
    const key = van.cell.join(",");
    byCell.set(key, [...(byCell.get(key) ?? []), van]);
  }
  const offsets = new Map<number, [number, number]>();
  for (const group of byCell.values()) {
    group.forEach((van, index) => {
      if (group.length === 1) { offsets.set(van.id, [0, 0]); return; }
      const angle = (index / group.length) * Math.PI * 2;
      offsets.set(van.id, [Math.cos(angle) * 0.22, Math.sin(angle) * 0.22]);
    });
  }
  return offsets;
}

export function Actors({ city, actors, labels, reducedMotion }: { city: CityData; actors: MapActors; labels: boolean; reducedMotion: boolean }) {
  const offsets = useMemo(() => vanOffsets(actors.vans ?? []), [actors.vans]);
  return (
    <group>
      {actors.agent && <Vehicle city={city} cell={actors.agent} color={palette.agent} style="van" label={labels ? "AGENT" : undefined} reducedMotion={reducedMotion} />}
      {actors.vans?.map((van) => (
        <Vehicle key={van.id} city={city} cell={van.cell} color={palette.agent} style="van" label={labels ? "V" + van.id : undefined}
          offset={offsets.get(van.id) ?? [0, 0]} size={0.85} reducedMotion={reducedMotion} />
      ))}
      {actors.rival && <Vehicle city={city} cell={actors.rival} color={palette.rival} style="rival" label={labels ? "RIVAL" : undefined} reducedMotion={reducedMotion} />}
    </group>
  );
}

/** 2×2 spots on a cell; a fifth parcel stacks on the first and so on. */
const parcelSpots: [number, number][] = [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]];
const parcelSize = 0.3;

/** Class-coloured crates with a glowing ring beneath each, instanced so 50 parcels cost two draw calls. */
export function Parcels({ city, parcels }: { city: CityData; parcels: ParcelMarker[] }) {
  const crates = useRef<InstancedMesh>(null);
  const rings = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const crateMesh = crates.current;
    const ringMesh = rings.current;
    if (!crateMesh || !ringMesh) return;
    const keyOf = (cell: Cell) => cell[0] + ":" + cell[1];
    const total = new Map<string, number>();
    for (const parcel of parcels) total.set(keyOf(parcel.cell), (total.get(keyOf(parcel.cell)) ?? 0) + 1);
    const perCell = new Map<string, number>();
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
    const tint = new Color();
    parcels.forEach((parcel, index) => {
      const key = keyOf(parcel.cell);
      const slot = perCell.get(key) ?? 0;
      perCell.set(key, slot + 1);
      const alone = total.get(key) === 1;
      const [x, y, z] = surface(city, parcel.cell);
      const [dx, dz] = alone ? [0, 0] : parcelSpots[slot % parcelSpots.length] ?? [0, 0];
      const level = Math.floor(slot / parcelSpots.length);
      const scale = alone ? 1.35 : 0.8;
      const ring = alone ? 1.35 : 0.6;
      turn.setFromAxisAngle(new Vector3(0, 1, 0), ((index * 37) % 11) / 11 - 0.5);
      matrix.compose(new Vector3(x + dx, y + scale * (parcelSize / 2 + level * parcelSize) + 0.02, z + dz), turn, new Vector3(scale, scale, scale));
      crateMesh.setMatrixAt(index, matrix);
      matrix.compose(new Vector3(x + dx, y + 0.015, z + dz), flat, new Vector3(ring, ring, ring));
      ringMesh.setMatrixAt(index, matrix);
      tint.set(parcel.color);
      crateMesh.setColorAt(index, tint);
      ringMesh.setColorAt(index, tint);
    });
    crateMesh.count = ringMesh.count = parcels.length;
    for (const mesh of [crateMesh, ringMesh]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [city, parcels]);
  const capacity = Math.max(1, parcels.length);
  return (
    <group>
      <instancedMesh key={"c" + capacity} ref={crates} args={[undefined, undefined, capacity]} castShadow>
        <boxGeometry args={[parcelSize, parcelSize, parcelSize]} />
        <meshStandardMaterial roughness={0.5} emissive="#ffffff" emissiveIntensity={0.22} />
      </instancedMesh>
      <instancedMesh key={"r" + capacity} ref={rings} args={[undefined, undefined, capacity]} renderOrder={4}>
        <ringGeometry args={[0.24, 0.32, 24]} />
        <meshBasicMaterial transparent opacity={0.85} toneMapped={false} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}
