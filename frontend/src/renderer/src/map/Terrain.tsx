import { useMemo } from "react";
import {
  BoxGeometry, DoubleSide, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, PlaneGeometry, ShaderMaterial,
} from "three";
import { useInstanced, type InstanceSpec } from "./Instancing";
import { cellToWorld, hashSeed, makeRandom, neighbourMask, terrainOf, tileBottom, tileTop, waterLevel } from "./Layout";
import { getNoiseTexture, mapClock, noiseGlsl, patchMaterial } from "./Shaders";
import type { CityData, Quality, TerrainName } from "./Types";

const maskHead = "attribute float aMask;\nattribute float aRand;\nvarying float vMask;\nvarying float vRand;\n";
const maskVaryings = "varying float vMask;\nvarying float vRand;\n";
const passMask = "vMask = aMask;\nvRand = aRand;\n";
const bits = `
  float bitN = mod(vMask, 2.0);
  float bitE = mod(floor(vMask / 2.0), 2.0);
  float bitS = mod(floor(vMask / 4.0), 2.0);
  float bitW = mod(floor(vMask / 8.0), 2.0);
  float links = bitN + bitE + bitS + bitW;
`;

function makeRoadMaterial(): MeshStandardMaterial {
  return patchMaterial(new MeshStandardMaterial({ color: "#ffffff", roughness: 0.82, metalness: 0 }), "mapRoad", {
    vertexHead: maskHead,
    fragmentHead: maskVaryings + `
      float mapLine(float d, float width) {
        float w = fwidth(d) * 0.75 + 1e-4;
        return 1.0 - smoothstep(width - w, width + w, abs(d));
      }`,
    position: passMask,
    color: bits + `
      float grain = mapFbm(vWorld.xz * 11.0);
      vec3 asphalt = mix(vec3(0.085, 0.092, 0.105), vec3(0.15, 0.158, 0.172), grain);
      asphalt *= 0.82 + 0.32 * mapNoise(vWorld.xz * 1.7 + vRand * 9.0);
      vec2 p = vLocal;
      float wear = 0.55 + 0.45 * mapNoise(vWorld.xz * 23.0);
      // Dashed centre line toward every connected neighbour; skipped inside junctions.
      float dashX = step(0.45, fract(vWorld.x * 3.0 + 0.25));
      float dashZ = step(0.45, fract(vWorld.z * 3.0 + 0.25));
      float junction = step(2.5, links);
      float centreReach = mix(0.5, 0.24, junction);
      float centre = 0.0;
      centre = max(centre, bitN * mapLine(p.x, 0.022) * step(p.y, 0.0) * step(-centreReach, p.y) * dashZ);
      centre = max(centre, bitS * mapLine(p.x, 0.022) * step(0.0, p.y) * step(p.y, centreReach) * dashZ);
      centre = max(centre, bitE * mapLine(p.y, 0.022) * step(0.0, p.x) * step(p.x, centreReach) * dashX);
      centre = max(centre, bitW * mapLine(p.y, 0.022) * step(p.x, 0.0) * step(-centreReach, p.x) * dashX);
      centre *= 1.0 - junction * step(max(abs(p.x), abs(p.y)), 0.22);
      // Solid edge lines on sides without a road neighbour.
      float edge = 0.0;
      float lo = -0.5;
      edge = max(edge, (1.0 - bitN) * mapLine(p.y + 0.41, 0.014) * step(mix(-0.41, lo, bitW), p.x) * step(p.x, mix(0.41, 0.5, bitE)));
      edge = max(edge, (1.0 - bitS) * mapLine(p.y - 0.41, 0.014) * step(mix(-0.41, lo, bitW), p.x) * step(p.x, mix(0.41, 0.5, bitE)));
      edge = max(edge, (1.0 - bitE) * mapLine(p.x - 0.41, 0.014) * step(mix(-0.41, lo, bitN), p.y) * step(p.y, mix(0.41, 0.5, bitS)));
      edge = max(edge, (1.0 - bitW) * mapLine(p.x + 0.41, 0.014) * step(mix(-0.41, lo, bitN), p.y) * step(p.y, mix(0.41, 0.5, bitS)));
      // Zebra crossings at the mouths of junctions.
      float zebraX = step(0.5, fract(p.x * 8.0)) * step(abs(p.x), 0.3);
      float zebraZ = step(0.5, fract(p.y * 8.0)) * step(abs(p.y), 0.3);
      float zebra = 0.0;
      zebra = max(zebra, bitN * zebraX * step(-0.47, p.y) * step(p.y, -0.33));
      zebra = max(zebra, bitS * zebraX * step(0.33, p.y) * step(p.y, 0.47));
      zebra = max(zebra, bitE * zebraZ * step(0.33, p.x) * step(p.x, 0.47));
      zebra = max(zebra, bitW * zebraZ * step(-0.47, p.x) * step(p.x, -0.33));
      zebra *= junction;
      vec3 paint = asphalt;
      paint = mix(paint, vec3(0.86, 0.7, 0.32), centre * wear * mapTop);
      paint = mix(paint, vec3(0.78, 0.8, 0.82), max(edge, zebra) * wear * 0.85 * mapTop);
      vec3 curb = vec3(0.17, 0.18, 0.2) * (0.8 + 0.3 * mapNoise(vWorld.xy * 14.0 + vWorld.zy * 14.0));
      diffuseColor.rgb = mix(curb, paint, mapTop);
      float mapPaint = max(centre, max(edge, zebra)) * mapTop;`,
    roughness: "roughnessFactor = mix(0.9, 0.55, mapPaint);",
  });
}

function makeGrassMaterial(): MeshStandardMaterial {
  return patchMaterial(new MeshStandardMaterial({ color: "#ffffff", roughness: 0.96 }), "mapGrass", {
    vertexHead: maskHead,
    fragmentHead: maskVaryings,
    position: passMask,
    color: `
      float g1 = mapFbm(vWorld.xz * 4.0 + vRand * 3.0);
      float g2 = mapNoise(vWorld.xz * 19.0);
      vec3 lawn = mix(vec3(0.09, 0.2, 0.085), vec3(0.2, 0.33, 0.13), g1);
      lawn = mix(lawn, vec3(0.27, 0.36, 0.15), smoothstep(0.72, 0.9, g2) * 0.5);
      lawn *= 0.85 + 0.25 * g2;
      vec3 soil = mix(vec3(0.16, 0.11, 0.07), vec3(0.22, 0.16, 0.1), mapNoise(vWorld.xy * 12.0 + vWorld.zy * 9.0));
      diffuseColor.rgb = mix(soil, lawn, mapTop);`,
  });
}

/** Puddle mask and height for the mud surface; shared by vertex displacement and shading. */
const mudFunctions = `
  float mudPuddle(vec2 w) { return smoothstep(0.56, 0.62, mapFbm(w * 1.6 + 31.0)); }
  float mudHeight(vec2 w) {
    vec2 local = w - floor(w + 0.5);
    float rim = smoothstep(0.5, 0.36, max(abs(local.x), abs(local.y)));
    float ruts = 0.5 + 0.5 * sin(w.x * 9.0 + mapNoise(w * 2.0) * 4.0);
    float h = (mapFbm(w * 3.1) - 0.5) * 0.07 + ruts * 0.012;
    return mix(h, -0.03, mudPuddle(w)) * rim;
  }
`;

function makeMudMaterial(): MeshStandardMaterial {
  return patchMaterial(new MeshStandardMaterial({ color: "#ffffff", roughness: 0.4, metalness: 0.05, envMapIntensity: 1.4 }), "mapMud", {
    vertexHead: maskHead + mudFunctions,
    fragmentHead: maskVaryings + mudFunctions,
    normal: `
      if (objectNormal.y > 0.5) {
        float e = 0.05;
        float h0 = mudHeight(mapBase.xz);
        float hx = mudHeight(mapBase.xz + vec2(e, 0.0));
        float hz = mudHeight(mapBase.xz + vec2(0.0, e));
        objectNormal = normalize(vec3(-(hx - h0) / e, 1.0, -(hz - h0) / e));
      }`,
    position: passMask + "if (normal.y > 0.5) transformed.y += mudHeight(mapBase.xz);",
    color: `
      float puddle = mudPuddle(vWorld.xz) * mapTop;
      float m = mapFbm(vWorld.xz * 5.0 + vRand * 7.0);
      vec3 mud = mix(vec3(0.12, 0.075, 0.045), vec3(0.27, 0.17, 0.1), m);
      mud *= 0.8 + 0.35 * mapNoise(vWorld.xz * 27.0);
      vec3 water = vec3(0.035, 0.04, 0.045);
      vec3 bank = vec3(0.1, 0.065, 0.04) * (0.8 + 0.4 * mapNoise(vWorld.xy * 15.0 + vWorld.zy * 15.0));
      diffuseColor.rgb = mix(bank, mix(mud, water, puddle), mapTop);`,
    roughness: "roughnessFactor = mix(mix(0.62, 0.3, step(0.55, mapFbm(vWorld.xz * 8.0))), 0.03, mudPuddle(vWorld.xz)) * mapTop + 0.9 * (1.0 - mapTop);",
  });
}

function makeFordBedMaterial(): MeshStandardMaterial {
  return patchMaterial(new MeshStandardMaterial({ color: "#ffffff", roughness: 0.7 }), "mapFordBed", {
    vertexHead: maskHead,
    fragmentHead: maskVaryings,
    position: passMask,
    color: `
      float stones = smoothstep(0.55, 0.7, mapNoise(vWorld.xz * 14.0));
      vec3 sand = mix(vec3(0.24, 0.22, 0.17), vec3(0.36, 0.33, 0.25), mapFbm(vWorld.xz * 6.0));
      sand = mix(sand, vec3(0.42, 0.42, 0.4), stones * 0.6);
      vec3 wall = vec3(0.2, 0.17, 0.13) * (0.8 + 0.3 * mapNoise(vWorld.xy * 10.0 + vWorld.zy * 10.0));
      diffuseColor.rgb = mix(wall, sand, mapTop);`,
  });
}

function makeWaterMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: mapClock, mapNoiseTex: { value: getNoiseTexture() } },
    vertexShader: `
      attribute float aMask;
      varying vec3 vW;
      varying float vMask;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vMask = aMask;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: noiseGlsl + `
      uniform float uTime;
      varying vec3 vW;
      varying float vMask;
      void main() {
        vec2 p = vW.xz;
        float t = uTime;
        float n = mapFbm(p * 2.6 + vec2(t * 0.22, t * 0.15));
        float n2 = mapFbm(p * 5.5 - vec2(t * 0.35, -t * 0.12));
        vec3 deep = vec3(0.03, 0.17, 0.26);
        vec3 shallow = vec3(0.1, 0.42, 0.5);
        vec3 col = mix(deep, shallow, n);
        float caustic = pow(1.0 - abs(n2 - 0.5) * 2.0, 10.0);
        col += vec3(0.45, 0.8, 0.85) * caustic * 0.35;
        vec2 l = fract(p + 0.5) - 0.5;
        float bitN = mod(vMask, 2.0);
        float bitE = mod(floor(vMask / 2.0), 2.0);
        float bitS = mod(floor(vMask / 4.0), 2.0);
        float bitW = mod(floor(vMask / 8.0), 2.0);
        float bank = 0.0;
        bank = max(bank, (1.0 - bitN) * smoothstep(-0.36, -0.5, l.y));
        bank = max(bank, (1.0 - bitS) * smoothstep(0.36, 0.5, l.y));
        bank = max(bank, (1.0 - bitE) * smoothstep(0.36, 0.5, l.x));
        bank = max(bank, (1.0 - bitW) * smoothstep(-0.36, -0.5, l.x));
        float foam = bank * smoothstep(0.35, 0.75, mapNoise(p * 12.0 + t * 0.6));
        col = mix(col, vec3(0.85, 0.95, 0.97), foam * 0.7);
        float flow = smoothstep(0.92, 1.0, sin((p.x + p.y) * 6.0 - t * 2.2 + n * 6.0));
        col += vec3(0.6, 0.9, 1.0) * flow * 0.12;
        gl_FragColor = vec4(col, 0.8 + foam * 0.15);
        #include <colorspace_fragment>
      }`,
  });
}

function makeTuftMaterial(): MeshStandardMaterial {
  return patchMaterial(new MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, side: DoubleSide }), "mapTuft", {
    uniforms: { uTime: mapClock },
    vertexHead: "uniform float uTime;\n",
    fragmentHead: "uniform float uTime;\n",
    position: `
      float sway = sin(uTime * 1.7 + mapBase.x * 0.9 + mapBase.z * 0.7) + 0.4 * sin(uTime * 3.1 + mapBase.x * 2.3);
      transformed.x += sway * 0.22 * position.y * position.y;
      transformed.z += sway * 0.12 * position.y * position.y;`,
    color: `
      float tip = clamp(vWorld.y * 6.0, 0.0, 1.0);
      diffuseColor.rgb *= mix(vec3(0.07, 0.17, 0.06), vec3(0.42, 0.58, 0.2), tip);`,
  });
}

/** Five crossed blades about 0.2 tall, base at y = 0. */
function makeTuftGeometry(): BufferGeometry {
  const positions: number[] = [];
  for (let blade = 0; blade < 5; blade++) {
    const angle = (blade / 5) * Math.PI + 0.3;
    const lean = (blade % 2 ? 0.05 : -0.04);
    const height = 0.13 + (blade % 3) * 0.035;
    const dx = Math.cos(angle) * 0.022;
    const dz = Math.sin(angle) * 0.022;
    const ox = Math.cos(angle + 1.6) * 0.03 * (blade - 2) * 0.5;
    const oz = Math.sin(angle + 1.6) * 0.03 * (blade - 2) * 0.5;
    positions.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox + lean, height, oz + lean * 0.5);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

interface TileSet {
  items: InstanceSpec[];
  mask: number[];
  rand: number[];
}

function tileSets(city: CityData): Record<TerrainName, TileSet> {
  const random = makeRandom(hashSeed(city.instanceId) ^ 0x9e3779b9);
  const sets: Record<TerrainName, TileSet> = {
    road: { items: [], mask: [], rand: [] },
    grass: { items: [], mask: [], rand: [] },
    mud: { items: [], mask: [], rand: [] },
    ford: { items: [], mask: [], rand: [] },
  };
  for (let row = 0; row < city.rows; row++) {
    for (let col = 0; col < city.cols; col++) {
      const name = terrainOf(city, row, col);
      if (name === "obstacle") continue;
      const [x, z] = cellToWorld(city, [row, col]);
      const top = tileTop[name];
      const height = top - tileBottom;
      const set = sets[name];
      set.items.push({ position: [x, tileBottom + height / 2, z], scale: [1, height, 1] });
      set.mask.push(neighbourMask(city, row, col, (other) => other === name));
      set.rand.push(random());
    }
  }
  return sets;
}

export function Terrain({ city, quality, detail = true }: { city: CityData; quality: Quality; detail?: boolean }) {
  const sets = useMemo(() => tileSets(city), [city]);
  const box = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const mudBox = useMemo(() => new BoxGeometry(1, 1, 1, 6, 1, 6), []);
  const materials = useMemo(() => ({
    road: makeRoadMaterial(),
    grass: makeGrassMaterial(),
    mud: makeMudMaterial(),
    ford: makeFordBedMaterial(),
    water: makeWaterMaterial(),
    tuft: makeTuftMaterial(),
  }), []);
  const attributes = (set: TileSet) => ({ aMask: { size: 1, values: set.mask }, aRand: { size: 1, values: set.rand } });

  const road = useInstanced(box, materials.road, sets.road.items, attributes(sets.road));
  const grass = useInstanced(box, materials.grass, sets.grass.items, attributes(sets.grass));
  const mud = useInstanced(mudBox, materials.mud, sets.mud.items, attributes(sets.mud));
  const ford = useInstanced(box, materials.ford, sets.ford.items, attributes(sets.ford));

  const waterGeometry = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const waterItems = useMemo(() => sets.ford.items.map((item): InstanceSpec => ({ position: [item.position[0], waterLevel, item.position[2]] })), [sets]);
  const water = useInstanced(waterGeometry, materials.water, waterItems, { aMask: { size: 1, values: sets.ford.mask } }, { receiveShadow: false });

  const tuftGeometry = useMemo(() => makeTuftGeometry(), []);
  const tufts = useMemo(() => {
    const random = makeRandom(hashSeed(city.instanceId) ^ 0x51ed270b);
    const items: InstanceSpec[] = [];
    for (const tile of sets.grass.items) {
      const count = 6 + Math.floor(random() * 5);
      for (let i = 0; i < count; i++) {
        const angle = random() * Math.PI * 2;
        const size = 0.65 + random() * 0.7;
        items.push({
          position: [tile.position[0] + (random() - 0.5) * 0.86, tileTop.grass, tile.position[2] + (random() - 0.5) * 0.86],
          quaternion: [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)],
          scale: [size, size * (0.8 + random() * 0.5), size],
          color: random() < 0.08 ? "#d8c46a" : "#ffffff",
        });
      }
    }
    return items;
  }, [city.instanceId, sets]);
  const tuftMesh = useInstanced(tuftGeometry, materials.tuft, tufts, {}, { receiveShadow: true });

  return (
    <group>
      <primitive object={road} />
      <primitive object={grass} />
      <primitive object={mud} />
      <primitive object={ford} />
      <primitive object={water} />
      {quality === "high" && detail && <primitive object={tuftMesh} />}
    </group>
  );
}
