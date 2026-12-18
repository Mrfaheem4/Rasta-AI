import { useEffect, useMemo, useState } from "react";
import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry,
  MeshStandardMaterial, Shape,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useInstanced, type InstanceSpec } from "./Instancing";
import { cellToWorld, hashSeed, makeRandom, neighbourMask, terrainOf, tileBottom, tileTop } from "./Layout";
import { planObstacles, type ObstacleLayout, type PropKind } from "./PropPlan";
import { mapClock, patchMaterial } from "./Shaders";
import type { CityData, Quality } from "./Types";

const layoutCache = new Map<string, ObstacleLayout>();

/**
 * Settles props once per instance (cached). The physics runs in a worker so the terrain paints and
 * stays interactive meanwhile; if workers are unavailable it runs a frame after mount instead.
 */
function useObstacleLayout(city: CityData): ObstacleLayout | null {
  const key = city.instanceId + ":" + city.rows + "x" + city.cols + ":" + hashSeed(JSON.stringify(city.grid));
  const [layout, setLayout] = useState<ObstacleLayout | null>(() => layoutCache.get(key) ?? null);
  useEffect(() => {
    const cached = layoutCache.get(key);
    if (cached) { setLayout(cached); return; }
    let cancelled = false;
    const finish = (next: ObstacleLayout) => {
      layoutCache.set(key, next);
      (window as unknown as { __mapSettleMs?: number }).__mapSettleMs = next.settleMs;
      if (!cancelled) setLayout(next);
    };
    const data: CityData = { instanceId: city.instanceId, rows: city.rows, cols: city.cols, grid: city.grid,
      terrainCost: city.terrainCost, start: city.start, stops: city.stops, tunnels: city.tunnels };
    let worker: Worker | null = null;
    let timer = 0;
    try {
      worker = new Worker(new URL("./SettleWorker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<ObstacleLayout>) => { finish(event.data); worker?.terminate(); };
      worker.onerror = () => { worker?.terminate(); finish(planObstacles(city)); };
      worker.postMessage(data);
    } catch {
      timer = window.setTimeout(() => finish(planObstacles(city)), 30);
    }
    return () => { cancelled = true; worker?.terminate(); window.clearTimeout(timer); };
  }, [key, city]);
  return layout;
}

function plinthMaterial(): MeshStandardMaterial {
  return patchMaterial(new MeshStandardMaterial({ color: "#ffffff", roughness: 0.85 }), "mapPlinth", {
    vertexHead: "attribute float aMask;\nvarying float vMask;\n",
    fragmentHead: "varying float vMask;\n",
    position: "vMask = aMask;",
    color: `
      float bitN = mod(vMask, 2.0);
      float bitE = mod(floor(vMask / 2.0), 2.0);
      float bitS = mod(floor(vMask / 4.0), 2.0);
      float bitW = mod(floor(vMask / 8.0), 2.0);
      vec2 p = vLocal;
      // hazard band only along edges that face open ground, so a cluster reads as one fenced zone
      float band = 0.0;
      band = max(band, (1.0 - bitN) * step(p.y, -0.41));
      band = max(band, (1.0 - bitS) * step(0.41, p.y));
      band = max(band, (1.0 - bitE) * step(0.41, p.x));
      band = max(band, (1.0 - bitW) * step(p.x, -0.41));
      float stripes = step(0.5, fract((vWorld.x + vWorld.z) * 4.5));
      vec3 hazard = mix(vec3(0.03), vec3(0.95, 0.72, 0.16), stripes);
      float crack = smoothstep(0.03, 0.0, abs(mapFbm(vWorld.xz * 3.0) - 0.5));
      vec3 concrete = mix(vec3(0.1, 0.105, 0.115), vec3(0.17, 0.17, 0.18), mapFbm(vWorld.xz * 9.0));
      concrete *= 1.0 - crack * 0.5;
      vec3 side = mix(vec3(0.05), hazard, 0.55);
      diffuseColor.rgb = mix(side, mix(concrete, hazard, band), mapTop);
      float mapHazard = band * mapTop * stripes;`,
    emissive: "totalEmissiveRadiance += vec3(0.95, 0.72, 0.16) * mapHazard * 0.12;",
  });
}

function buildingMaterial(): MeshStandardMaterial {
  return patchMaterial(new MeshStandardMaterial({ color: "#ffffff", roughness: 0.55, metalness: 0.25 }), "mapBuilding", {
    uniforms: { uTime: mapClock },
    vertexHead: "attribute float aSeed;\nattribute float aBase;\nvarying float vSeed;\nvarying float vBase;\nuniform float uTime;\n",
    fragmentHead: "varying float vSeed;\nvarying float vBase;\nuniform float uTime;\n",
    position: "vSeed = aSeed;\nvBase = aBase;",
    color: `
      // windows on the walls: a lit/unlit grid that depends on floor, column and building
      float along = abs(vObjNormal.x) > 0.5 ? vWorld.z : vWorld.x;
      float floorY = (vWorld.y - vBase) * 9.0;
      float column = along * 9.0;
      vec2 cellId = vec2(floor(column), floor(floorY));
      vec2 f = vec2(fract(column), fract(floorY));
      float frame = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.78);
      float lit = step(0.62, mapHash(cellId + vSeed * 13.1));
      float window = frame * (1.0 - mapTop) * step(0.06, vWorld.y - vBase);
      vec3 facade = mix(vec3(0.11, 0.125, 0.15), vec3(0.2, 0.21, 0.24), mapHash(vec2(vSeed, 3.0)));
      facade *= 0.85 + 0.2 * mapNoise(vWorld.xy * 6.0 + vWorld.zy * 6.0);
      vec3 roof = vec3(0.07, 0.075, 0.085) + 0.05 * mapNoise(vWorld.xz * 20.0);
      diffuseColor.rgb = mix(facade, roof, mapTop);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.05, 0.07), window);
      float mapWindow = window * lit;
      vec3 mapWindowColor = mix(vec3(1.0, 0.72, 0.38), vec3(0.55, 0.85, 1.0), step(0.7, mapHash(cellId * 1.7 + vSeed)));`,
    roughness: "roughnessFactor = mix(roughnessFactor, 0.15, window);",
    emissive: "totalEmissiveRadiance += mapWindowColor * mapWindow * 1.6;",
  });
}

function rockGeometry(seed: number): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 1);
  const random = makeRandom(seed);
  const position = geometry.getAttribute("position");
  const jitter = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = position.getX(i).toFixed(3) + position.getY(i).toFixed(3) + position.getZ(i).toFixed(3);
    let amount = jitter.get(key);
    if (amount === undefined) { amount = 0.82 + random() * 0.3; jitter.set(key, amount); }
    position.setXYZ(i, position.getX(i) * amount, position.getY(i) * amount, position.getZ(i) * amount);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function barrierGeometry(): BufferGeometry {
  // jersey barrier profile, extruded along its length (x)
  const profile = new Shape();
  profile.moveTo(-0.05, 0);
  profile.lineTo(0.05, 0);
  profile.lineTo(0.036, 0.04);
  profile.lineTo(0.018, 0.13);
  profile.lineTo(-0.018, 0.13);
  profile.lineTo(-0.036, 0.04);
  profile.closePath();
  const geometry = new ExtrudeGeometry(profile, { depth: 0.42, bevelEnabled: false });
  geometry.rotateY(Math.PI / 2);
  geometry.translate(-0.21, -0.065, 0);
  return geometry;
}

function coneGeometry(): BufferGeometry {
  const body = new ConeGeometry(0.048, 0.14, 12, 1, true).translate(0, 0.005, 0);
  const base = new BoxGeometry(0.11, 0.012, 0.11).translate(0, -0.069, 0);
  const merged = mergeGeometries([body.toNonIndexed(), base.toNonIndexed()]);
  return merged ?? body;
}

function antennaGeometry(): BufferGeometry {
  return new CylinderGeometry(0.006, 0.01, 0.3, 5).translate(0, 0.15, 0);
}

const propColors: Record<PropKind, (tint: number) => string> = {
  rock0: (t) => new Color().setHSL(0.08, 0.06 + t * 0.06, 0.24 + t * 0.12).getStyle(),
  rock1: (t) => new Color().setHSL(0.6, 0.04, 0.22 + t * 0.14).getStyle(),
  rock2: (t) => new Color().setHSL(0.1, 0.1, 0.2 + t * 0.1).getStyle(),
  pebble: (t) => new Color().setHSL(0.07, 0.1, 0.25 + t * 0.2).getStyle(),
  barrier: (t) => (t > 0.5 ? "#c9c9c4" : "#e06a2a"),
  cone: () => "#ff7a1a",
  debris: (t) => new Color().setHSL(0.6, 0.03, 0.2 + t * 0.15).getStyle(),
};

function PropMeshes({ layout, quality, detail }: { layout: ObstacleLayout; quality: Quality; detail: boolean }) {
  const geometries = useMemo(() => ({
    rock0: rockGeometry(11), rock1: rockGeometry(23), rock2: rockGeometry(37), pebble: new IcosahedronGeometry(1, 0),
    barrier: barrierGeometry(), cone: coneGeometry(), debris: new BoxGeometry(1, 1, 1),
  }), []);
  const materials = useMemo(() => ({
    rock: new MeshStandardMaterial({ color: "#ffffff", roughness: 0.92, flatShading: true }),
    wet: new MeshStandardMaterial({ color: "#ffffff", roughness: 0.25, flatShading: true }),
    paint: new MeshStandardMaterial({ color: "#ffffff", roughness: 0.6 }),
    cone: new MeshStandardMaterial({ color: "#ffffff", roughness: 0.5, emissive: "#ff5a00", emissiveIntensity: 0.25 }),
  }), []);
  const byKind = useMemo(() => {
    const groups: Record<PropKind, InstanceSpec[]> = { rock0: [], rock1: [], rock2: [], pebble: [], barrier: [], cone: [], debris: [] };
    for (const prop of layout.props) {
      groups[prop.kind].push({ position: prop.position, quaternion: prop.quaternion, scale: prop.scale, color: propColors[prop.kind](prop.tint) });
    }
    return groups;
  }, [layout]);
  const shadow = { castShadow: quality === "high", receiveShadow: true };
  const meshes = [
    useInstanced(geometries.rock0, materials.rock, byKind.rock0, {}, shadow),
    useInstanced(geometries.rock1, materials.rock, byKind.rock1, {}, shadow),
    useInstanced(geometries.rock2, materials.rock, byKind.rock2, {}, shadow),
    useInstanced(geometries.barrier, materials.paint, byKind.barrier, {}, shadow),
    useInstanced(geometries.cone, materials.cone, byKind.cone, {}, shadow),
    useInstanced(geometries.debris, materials.rock, byKind.debris, {}, shadow),
  ];
  const pebbles = useInstanced(geometries.pebble, materials.wet, byKind.pebble, {}, { receiveShadow: true });
  return (
    <group>
      {meshes.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      {quality === "high" && detail && <primitive object={pebbles} />}
    </group>
  );
}

function Buildings({ layout, quality }: { layout: ObstacleLayout; quality: Quality }) {
  const box = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const material = useMemo(() => buildingMaterial(), []);
  const roofMaterial = useMemo(() => new MeshStandardMaterial({ color: "#2a2f37", roughness: 0.7, metalness: 0.3 }), []);
  const beacon = useMemo(() => new MeshStandardMaterial({ color: "#ff3b4e", emissive: "#ff2038", emissiveIntensity: 3, toneMapped: false }), []);
  const top = tileTop.obstacle;
  const { items, seeds, bases, roofs, antennas, lights } = useMemo(() => {
    const items: InstanceSpec[] = [];
    const seeds: number[] = [];
    const bases: number[] = [];
    const roofs: InstanceSpec[] = [];
    const antennas: InstanceSpec[] = [];
    const lights: InstanceSpec[] = [];
    for (const b of layout.buildings) {
      items.push({ position: [b.x, top + b.height / 2, b.z], scale: [b.width, b.height, b.depth] });
      seeds.push(b.seed);
      bases.push(top);
      const random = makeRandom(b.seed * 7919 + 1);
      // rooftop plant: an AC box or two
      const units = 1 + Math.floor(random() * 2);
      for (let i = 0; i < units; i++) {
        const w = 0.12 + random() * 0.14;
        roofs.push({ position: [b.x + (random() - 0.5) * (b.width - w), top + b.height + 0.035, b.z + (random() - 0.5) * (b.depth - w)], scale: [w, 0.07, w * (0.6 + random() * 0.5)] });
      }
      if (b.height > 1.05) {
        antennas.push({ position: [b.x + b.width * 0.25, top + b.height, b.z - b.depth * 0.2] });
        lights.push({ position: [b.x + b.width * 0.25, top + b.height + 0.31, b.z - b.depth * 0.2], scale: [0.025, 0.025, 0.025] });
      }
    }
    return { items, seeds, bases, roofs, antennas, lights };
  }, [layout, top]);
  const antenna = useMemo(() => antennaGeometry(), []);
  const sphere = useMemo(() => new IcosahedronGeometry(1, 1), []);
  const shadow = { castShadow: quality === "high", receiveShadow: true };
  const mesh = useInstanced(box, material, items, { aSeed: { size: 1, values: seeds }, aBase: { size: 1, values: bases } }, shadow);
  const roofMesh = useInstanced(box, roofMaterial, roofs, {}, shadow);
  const antennaMesh = useInstanced(antenna, roofMaterial, antennas, {}, shadow);
  const lightMesh = useInstanced(sphere, beacon, lights, {}, { receiveShadow: false });
  return (
    <group>
      <primitive object={mesh} />
      <primitive object={roofMesh} />
      <primitive object={antennaMesh} />
      <primitive object={lightMesh} />
    </group>
  );
}

export function Obstacles({ city, quality, detail = true, onLayout }: {
  city: CityData; quality: Quality; detail?: boolean; onLayout?: (layout: ObstacleLayout) => void;
}) {
  const layout = useObstacleLayout(city);
  useEffect(() => { if (layout) onLayout?.(layout); }, [layout, onLayout]);
  const box = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const material = useMemo(() => plinthMaterial(), []);
  const { items, masks } = useMemo(() => {
    const items: InstanceSpec[] = [];
    const masks: number[] = [];
    const height = tileTop.obstacle - tileBottom;
    for (let row = 0; row < city.rows; row++) {
      for (let col = 0; col < city.cols; col++) {
        if (terrainOf(city, row, col) !== "obstacle") continue;
        const [x, z] = cellToWorld(city, [row, col]);
        items.push({ position: [x, tileBottom + height / 2, z], scale: [1, height, 1] });
        masks.push(neighbourMask(city, row, col, (name) => name === "obstacle"));
      }
    }
    return { items, masks };
  }, [city]);
  const plinths = useInstanced(box, material, items, { aMask: { size: 1, values: masks } });
  return (
    <group>
      <primitive object={plinths} />
      {layout && <Buildings layout={layout} quality={quality} />}
      {layout && <PropMeshes layout={layout} quality={quality} detail={detail} />}
    </group>
  );
}
