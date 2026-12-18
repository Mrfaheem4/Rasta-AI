import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping } from "three";
import type { Material, WebGLProgramParametersWithUniforms } from "three";

/**
 * Noise comes from a small tileable texture baked once on the CPU: R is 4-octave fbm, G is a single
 * octave of value noise. One texture fetch replaces about sixteen hash evaluations per call, which is
 * what keeps the terrain inside the frame budget on integrated GPUs.
 */
export const noiseGlsl = /* glsl */ `
uniform sampler2D mapNoiseTex;
float mapHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float mapNoise(vec2 p) { return texture2D(mapNoiseTex, p / 32.0).g; }
float mapFbm(vec2 p) { return texture2D(mapNoiseTex, p / 32.0 + 0.37).r; }
`;

const noiseSize = 256;
const noisePeriod = 32;
let noiseTexture: DataTexture | null = null;

export function getNoiseTexture(): DataTexture {
  if (noiseTexture) return noiseTexture;
  const lattice = (period: number, seed: number) => {
    const values = new Float32Array(period * period);
    let state = seed;
    for (let i = 0; i < values.length; i++) {
      state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
      values[i] = state / 4294967296;
    }
    return (x: number, y: number) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const fx = x - xi;
      const fy = y - yi;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const at = (a: number, b: number) => values[((((b % period) + period) % period) * period) + (((a % period) + period) % period)] ?? 0;
      const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * ux;
      const bottom = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * ux;
      return top + (bottom - top) * uy;
    };
  };
  const octaves = [lattice(noisePeriod, 1), lattice(noisePeriod * 2, 2), lattice(noisePeriod * 4, 3), lattice(noisePeriod * 8, 4)];
  const data = new Uint8Array(noiseSize * noiseSize * 4);
  for (let y = 0; y < noiseSize; y++) {
    for (let x = 0; x < noiseSize; x++) {
      const u = (x / noiseSize) * noisePeriod;
      const v = (y / noiseSize) * noisePeriod;
      let fbm = 0;
      let amplitude = 0.5;
      octaves.forEach((octave, i) => {
        fbm += amplitude * octave(u * 2 ** i, v * 2 ** i);
        amplitude *= 0.5;
      });
      const index = (y * noiseSize + x) * 4;
      data[index] = Math.round(Math.min(1, fbm) * 255);
      data[index + 1] = Math.round((octaves[0]?.(u, v) ?? 0) * 255);
      data[index + 2] = 0;
      data[index + 3] = 255;
    }
  }
  noiseTexture = new DataTexture(data, noiseSize, noiseSize, RGBAFormat);
  noiseTexture.wrapS = RepeatWrapping;
  noiseTexture.wrapT = RepeatWrapping;
  noiseTexture.magFilter = LinearFilter;
  noiseTexture.minFilter = LinearMipmapLinearFilter;
  noiseTexture.generateMipmaps = true;
  noiseTexture.needsUpdate = true;
  return noiseTexture;
}

export interface ShaderPatch {
  uniforms?: Record<string, { value: unknown }>;
  /** Declarations added to both stages (attributes go in vertexHead). */
  vertexHead?: string;
  fragmentHead?: string;
  /** Runs after objectNormal is set; mapBase is the undisplaced world position. */
  normal?: string;
  /** Runs after `transformed` is set; may displace it. */
  position?: string;
  /** Runs after diffuseColor is set; vWorld, vObjNormal, vLocal (offset from the cell centre) and mapTop (1 on top faces) are available. */
  color?: string;
  roughness?: string;
  emissive?: string;
}

/**
 * Patches a built-in lit material so terrain keeps three.js lighting and shadows but gets
 * procedural detail. Each patch must have a distinct cache key.
 */
export function patchMaterial<T extends Material>(material: T, key: string, patch: ShaderPatch): T {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, { mapNoiseTex: { value: getNoiseTexture() } }, patch.uniforms ?? {});
    const varyings = "varying vec3 vWorld;\nvarying vec3 vObjNormal;\n";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + noiseGlsl + varyings + (patch.vertexHead ?? ""))
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        vec4 mapBase4 = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          mapBase4 = instanceMatrix * mapBase4;
        #endif
        vec3 mapBase = (modelMatrix * mapBase4).xyz;
        ${patch.normal ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        ${patch.position ?? ""}
        vec4 mapWorld4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mapWorld4 = instanceMatrix * mapWorld4;
        #endif
        vWorld = (modelMatrix * mapWorld4).xyz;
        vObjNormal = objectNormal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + noiseGlsl + varyings + (patch.fragmentHead ?? ""))
      .replace("#include <color_fragment>", "#include <color_fragment>\nvec2 vLocal = fract(vWorld.xz + 0.5) - 0.5;\nfloat mapTop = step(0.5, vObjNormal.y);\n" + (patch.color ?? ""))
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n" + (patch.roughness ?? ""))
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + (patch.emissive ?? ""));
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** Seconds since the map mounted; shared by every animated material. Frozen under reduced motion. */
export const mapClock = { value: 0 };
