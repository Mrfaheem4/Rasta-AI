import { useEffect, useMemo } from "react";
import { BoxGeometry, CanvasTexture, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, ShaderMaterial } from "three";
import { boardCenter, palette, tileBottom } from "./Layout";
import type { CityData } from "./Types";

/** Paints row and column numbers onto a strip so the board edge reads like a plotting table. */
function rulerTexture(count: number, vertical: boolean): CanvasTexture {
  const scale = 64;
  const canvas = document.createElement("canvas");
  canvas.width = count * scale;
  canvas.height = 48;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "rgba(0,0,0,0)";
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (let i = 0; i < count; i++) {
      const x = (i + 0.5) * scale;
      const major = i % 5 === 0;
      context.fillStyle = major ? "rgba(160, 235, 225, 0.95)" : "rgba(140, 170, 190, 0.55)";
      context.font = (major ? "600 30px" : "500 22px") + " 'Inter Variable', Inter, system-ui, sans-serif";
      context.fillText(String(i), x, 24);
      context.fillRect(i * scale, vertical ? 0 : 0, 2, major ? 14 : 8);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function Board({ city }: { city: CityData }) {
  const [cx, cz] = boardCenter(city);
  const width = city.cols + 1.6;
  const depth = city.rows + 1.6;
  const slab = useMemo(() => new BoxGeometry(width, 0.5, depth), [width, depth]);
  const slabMaterial = useMemo(() => new MeshStandardMaterial({ color: palette.board, roughness: 0.6, metalness: 0.4 }), []);
  const rimMaterial = useMemo(() => new MeshBasicMaterial({ color: palette.rim, toneMapped: false }), []);
  const colTexture = useMemo(() => rulerTexture(city.cols, false), [city.cols]);
  const rowTexture = useMemo(() => rulerTexture(city.rows, true), [city.rows]);
  useEffect(() => () => { colTexture.dispose(); rowTexture.dispose(); }, [colTexture, rowTexture]);
  const floor = useMemo(() => new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {},
    vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `
      varying vec3 vW;
      void main() {
        vec2 g = abs(fract(vW.xz / 4.0 - 0.5) - 0.5) / fwidth(vW.xz / 4.0);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        float fade = smoothstep(90.0, 20.0, length(vW.xz));
        gl_FragColor = vec4(vec3(0.25, 0.45, 0.55), line * 0.16 * fade);
      }`,
  }), []);
  const top = tileBottom;
  const edgeX = cx - width / 2;
  const edgeZ = cz - depth / 2;
  return (
    <group>
      <mesh geometry={slab} material={slabMaterial} position={[cx, top - 0.25, cz]} receiveShadow />
      {/* thin glowing rim around the slab */}
      {[
        [cx, edgeZ, width, 0.04], [cx, edgeZ + depth, width, 0.04],
      ].map(([x, z, w, d], i) => <mesh key={"h" + i} material={rimMaterial} position={[x!, top + 0.005, z!]}><boxGeometry args={[w!, 0.02, d!]} /></mesh>)}
      {[
        [edgeX, cz, 0.04, depth], [edgeX + width, cz, 0.04, depth],
      ].map(([x, z, w, d], i) => <mesh key={"v" + i} material={rimMaterial} position={[x!, top + 0.005, z!]}><boxGeometry args={[w!, 0.02, d!]} /></mesh>)}
      {/* column numbers along the north edge, row numbers along the west edge */}
      <mesh position={[cx, top + 0.01, cz - city.rows / 2 - 0.45]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[city.cols, 0.75]} />
        <meshBasicMaterial map={colTexture} transparent toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[cx - city.cols / 2 - 0.45, top + 0.01, cz]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
        <planeGeometry args={[city.rows, 0.75]} />
        <meshBasicMaterial map={rowTexture} transparent toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[cx, top - 0.52, cz]} rotation={[-Math.PI / 2, 0, 0]} material={floor}>
        <planeGeometry args={[400, 400]} />
      </mesh>
    </group>
  );
}
