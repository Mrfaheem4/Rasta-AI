import { Body, Box, ConvexPolyhedron, Cylinder, Plane, Quaternion, Vec3, World } from "cannon-es";
import { cellToWorld, hashSeed, makeRandom, neighbourMask, terrainOf, tileTop } from "./Layout";
import type { CityData } from "./Types";

/** What stands on an obstacle cell. Roadblocks face roads, buildings fill clusters, rock piles fill the rest. */
export type ObstacleKind = "building" | "roadblock" | "rocks";

export interface Building {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  tint: number;
  seed: number;
}

export type PropKind = "rock0" | "rock1" | "rock2" | "pebble" | "barrier" | "cone" | "debris";

export interface SettledProp {
  kind: PropKind;
  position: [number, number, number];
  quaternion: [number, number, number, number];
  scale: [number, number, number];
  tint: number;
}

export interface ObstacleLayout {
  kinds: Map<number, ObstacleKind>;
  buildings: Building[];
  props: SettledProp[];
  /** Milliseconds spent settling, for the report. */
  settleMs: number;
}

const phi = (1 + Math.sqrt(5)) / 2;
const icoVertices = [
  [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0], [0, -1, phi], [0, 1, phi],
  [0, -1, -phi], [0, 1, -phi], [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
].map(([x, y, z]) => {
  const length = Math.hypot(x!, y!, z!);
  return [x! / length, y! / length, z! / length] as const;
});
const icoFaces = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

/** Convex hull of a squashed icosahedron: the collision shape for rocks and pebbles. */
function rockShape(sx: number, sy: number, sz: number): ConvexPolyhedron {
  return new ConvexPolyhedron({
    vertices: icoVertices.map(([x, y, z]) => new Vec3(x * sx, y * sy, z * sz)),
    faces: icoFaces.map((face) => [...face]),
  });
}

interface Drop {
  kind: PropKind;
  body: Body;
  scale: [number, number, number];
  tint: number;
}

/**
 * Drops props into a walled tray the size of one cell, lets cannon-es settle them, and returns their
 * resting transforms. Each cell is its own tiny world, so the whole map settles in a few dozen ms
 * and the result depends only on the seed.
 */
function settleCell(top: number, cx: number, cz: number, wallHeight: number, makeDrops: (world: World) => Drop[], obstacles: Body[] = []): SettledProp[] {
  const world = new World({ gravity: new Vec3(0, -9.82, 0), allowSleep: true });
  world.defaultContactMaterial.friction = 0.6;
  world.defaultContactMaterial.restitution = 0.12;
  const ground = new Body({ mass: 0, shape: new Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.position.set(cx, top, cz);
  world.addBody(ground);
  const wallShape = new Box(new Vec3(0.5, wallHeight / 2, 0.02));
  for (const [dx, dz, turn] of [[0, -0.5, 0], [0, 0.5, 0], [-0.5, 0, 1], [0.5, 0, 1]] as const) {
    const wall = new Body({ mass: 0, shape: wallShape });
    wall.position.set(cx + dx * 0.96, top + wallHeight / 2, cz + dz * 0.96);
    if (turn) wall.quaternion.setFromEuler(0, Math.PI / 2, 0);
    world.addBody(wall);
  }
  for (const body of obstacles) world.addBody(body);
  const drops = makeDrops(world);
  for (const drop of drops) {
    drop.body.sleepSpeedLimit = 0.05;
    drop.body.sleepTimeLimit = 0.25;
    drop.body.linearDamping = 0.08;
    drop.body.angularDamping = 0.2;
    world.addBody(drop.body);
  }
  for (let step = 0; step < 360; step++) {
    world.fixedStep(1 / 90);
    if (step > 30 && drops.every((drop) => drop.body.sleepState === Body.SLEEPING)) break;
  }
  return drops.map((drop) => ({
    kind: drop.kind,
    position: [drop.body.position.x, drop.body.position.y, drop.body.position.z],
    quaternion: [drop.body.quaternion.x, drop.body.quaternion.y, drop.body.quaternion.z, drop.body.quaternion.w],
    scale: drop.scale,
    tint: drop.tint,
  }));
}

function randomQuaternion(random: () => number): Quaternion {
  const q = new Quaternion();
  q.setFromEuler(random() * Math.PI * 2, random() * Math.PI * 2, random() * Math.PI * 2);
  return q;
}

export function planObstacles(city: CityData): ObstacleLayout {
  const begin = performance.now();
  const seed = hashSeed(city.instanceId);
  const kinds = new Map<number, ObstacleKind>();
  const buildings: Building[] = [];
  const props: SettledProp[] = [];
  const isBlocked = (name: string) => name === "obstacle";

  for (let row = 0; row < city.rows; row++) {
    for (let col = 0; col < city.cols; col++) {
      if (terrainOf(city, row, col) !== "obstacle") continue;
      const random = makeRandom(seed ^ Math.imul(row * city.cols + col + 1, 0x27d4eb2d));
      const blockedNeighbours = neighbourMask(city, row, col, isBlocked);
      const clustered = [1, 2, 4, 8].filter((bit) => blockedNeighbours & bit).length;
      const roadSides = neighbourMask(city, row, col, (name) => name === "road");
      const roll = random();
      const kind: ObstacleKind = clustered >= 2 && roll < 0.8 ? "building"
        : roadSides && roll < 0.6 ? "roadblock"
        : roll < 0.3 ? "building" : "rocks";
      kinds.set(row * city.cols + col, kind);
      const [x, z] = cellToWorld(city, [row, col]);
      const top = tileTop.obstacle;

      if (kind === "building") {
        const height = 0.35 + random() * random() * 1.25 + clustered * 0.08;
        const building: Building = {
          x: x + (random() - 0.5) * 0.06, z: z + (random() - 0.5) * 0.06,
          width: 0.62 + random() * 0.2, depth: 0.62 + random() * 0.2,
          height, tint: random(), seed: Math.floor(random() * 1000),
        };
        buildings.push(building);
        // a little rubble against the walls, knocked loose so it settles naturally
        const wall = new Body({ mass: 0, shape: new Box(new Vec3(building.width / 2, height / 2, building.depth / 2)) });
        wall.position.set(building.x, top + height / 2, building.z);
        props.push(...settleCell(top, x, z, 0.15, () => Array.from({ length: Math.floor(random() * 3) }, () => {
          const size = 0.03 + random() * 0.035;
          const body = new Body({ mass: 0.4, shape: new Box(new Vec3(size, size * 0.6, size * 0.8)) });
          const angle = random() * Math.PI * 2;
          body.position.set(x + Math.cos(angle) * 0.44, top + 0.15 + random() * 0.2, z + Math.sin(angle) * 0.44);
          body.quaternion.copy(randomQuaternion(random));
          return { kind: "debris" as const, body, scale: [size * 2, size * 1.2, size * 1.6] as [number, number, number], tint: random() };
        }), [wall]));
      } else if (kind === "roadblock") {
        props.push(...settleCell(top, x, z, 0.3, () => {
          const drops: Drop[] = [];
          // jersey barriers laid across the road side, then cones tossed in front
          const across = roadSides & 5 ? 0 : Math.PI / 2;
          const barriers = 1 + Math.floor(random() * 2);
          for (let i = 0; i < barriers; i++) {
            const body = new Body({ mass: 30, shape: new Box(new Vec3(0.21, 0.065, 0.05)) });
            const offset = (i - (barriers - 1) / 2) * 0.26 + (random() - 0.5) * 0.06;
            body.position.set(x + (across ? offset : 0) + (random() - 0.5) * 0.1, top + 0.12 + i * 0.05, z + (across ? 0 : offset) + (random() - 0.5) * 0.1);
            body.quaternion.setFromEuler((random() - 0.5) * 0.3, across + (random() - 0.5) * 0.5, (random() - 0.5) * 0.3);
            drops.push({ kind: "barrier", body, scale: [1, 1, 1], tint: i % 2 });
          }
          const cones = 2 + Math.floor(random() * 3);
          for (let i = 0; i < cones; i++) {
            const body = new Body({ mass: 0.6, shape: new Cylinder(0.012, 0.05, 0.15, 8) });
            body.position.set(x + (random() - 0.5) * 0.7, top + 0.35 + random() * 0.5, z + (random() - 0.5) * 0.7);
            // most cones land upright; one in four topples over
            if (random() < 0.25) body.quaternion.setFromEuler(Math.PI / 2 + random(), random() * 6, 0);
            else body.quaternion.setFromEuler((random() - 0.5) * 0.4, random() * 6, (random() - 0.5) * 0.4);
            drops.push({ kind: "cone", body, scale: [1, 1, 1], tint: random() });
          }
          return drops;
        }));
      } else {
        props.push(...settleCell(top, x, z, 0.3, () => Array.from({ length: 3 + Math.floor(random() * 4) }, (_, i) => {
          const base = 0.1 + random() * 0.14 - i * 0.008;
          const sx = base * (0.8 + random() * 0.5);
          const sy = base * (0.55 + random() * 0.35);
          const sz = base * (0.8 + random() * 0.5);
          const body = new Body({ mass: sx * sy * sz * 2000, shape: rockShape(sx, sy, sz) });
          body.position.set(x + (random() - 0.5) * 0.55, top + 0.3 + i * 0.22 + random() * 0.2, z + (random() - 0.5) * 0.55);
          body.quaternion.copy(randomQuaternion(random));
          const variant = Math.floor(random() * 3);
          return { kind: ("rock" + variant) as PropKind, body, scale: [sx, sy, sz] as [number, number, number], tint: random() };
        })));
      }
    }
  }

  // pebbles scattered over mud, each mud cell settled on its own
  for (let row = 0; row < city.rows; row++) {
    for (let col = 0; col < city.cols; col++) {
      if (terrainOf(city, row, col) !== "mud") continue;
      const random = makeRandom(seed ^ Math.imul(row * city.cols + col + 7, 0x165667b1));
      const [x, z] = cellToWorld(city, [row, col]);
      props.push(...settleCell(tileTop.mud - 0.012, x, z, 0.1, () => Array.from({ length: 2 + Math.floor(random() * 4) }, () => {
        const size = 0.022 + random() * 0.03;
        const scale: [number, number, number] = [size * (1 + random() * 0.6), size * 0.6, size];
        const body = new Body({ mass: 0.2, shape: rockShape(...scale) });
        body.position.set(x + (random() - 0.5) * 0.8, tileTop.mud + 0.08 + random() * 0.2, z + (random() - 0.5) * 0.8);
        body.quaternion.copy(randomQuaternion(random));
        return { kind: "pebble" as const, body, scale, tint: random() };
      })));
    }
  }

  return { kinds, buildings, props, settleMs: performance.now() - begin };
}
