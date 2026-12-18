import { useEffect, useMemo } from "react";
import { BufferGeometry, Color, InstancedBufferAttribute, InstancedMesh, Material, Matrix4, Quaternion, Vector3 } from "three";

export interface InstanceSpec {
  position: [number, number, number];
  quaternion?: [number, number, number, number];
  scale?: [number, number, number];
  color?: string | Color;
}

const matrix = new Matrix4();
const position = new Vector3();
const rotation = new Quaternion();
const scale = new Vector3();
const color = new Color();

/** Builds an InstancedMesh once per input change and frees its GPU buffers on unmount. */
export function useInstanced(
  geometry: BufferGeometry,
  material: Material,
  items: InstanceSpec[],
  attributes: Record<string, { size: number; values: number[] }> = {},
  options: { castShadow?: boolean; receiveShadow?: boolean } = {},
): InstancedMesh {
  const mesh = useMemo(() => {
    const instanced = new InstancedMesh(geometry, material, Math.max(1, items.length));
    instanced.count = items.length;
    items.forEach((item, index) => {
      position.set(...item.position);
      if (item.quaternion) rotation.set(...item.quaternion);
      else rotation.identity();
      if (item.scale) scale.set(...item.scale);
      else scale.set(1, 1, 1);
      instanced.setMatrixAt(index, matrix.compose(position, rotation, scale));
      if (item.color !== undefined) instanced.setColorAt(index, color.set(item.color));
    });
    // A shared geometry would collide on attribute names, so each mesh gets its own clone when needed.
    const names = Object.keys(attributes);
    if (names.length) {
      instanced.geometry = geometry.clone();
      for (const name of names) {
        const attribute = attributes[name];
        if (!attribute) continue;
        const values = new Float32Array(Math.max(1, items.length) * attribute.size);
        values.set(attribute.values.slice(0, values.length));
        instanced.geometry.setAttribute(name, new InstancedBufferAttribute(values, attribute.size));
      }
    }
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    instanced.castShadow = options.castShadow ?? false;
    instanced.receiveShadow = options.receiveShadow ?? true;
    instanced.computeBoundingSphere();
    instanced.frustumCulled = false;
    return instanced;
    // attributes and options are built inline by callers; items identity is the real key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, material, items]);

  useEffect(() => () => {
    if (mesh.geometry !== geometry) mesh.geometry.dispose();
    mesh.dispose();
  }, [mesh, geometry]);

  useEffect(() => {
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? true;
  }, [mesh, options.castShadow, options.receiveShadow]);

  return mesh;
}
