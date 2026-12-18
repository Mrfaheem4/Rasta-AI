import { useFrame } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo, useRef, type RefObject } from "react";
import { Group, Vector3 } from "three";

/** The DOM element labels are drawn into; set by CityMap, read inside the canvas. */
export const LabelLayerContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

const projected = new Vector3();

/**
 * A screen-space label pinned to a 3D point. It is a plain div moved by the render loop, so dozens
 * of labels cost a few style writes per frame and never create extra React roots.
 */
export function MapLabel({ position, text, tone, dot, visible = true }: {
  position: [number, number, number]; text: string; tone: string; dot?: string; visible?: boolean;
}) {
  const layer = useContext(LabelLayerContext);
  const anchor = useRef<Group>(null);
  const element = useMemo(() => document.createElement("div"), []);
  useEffect(() => {
    element.className = "mapLabel " + tone + (dot ? " dotted" : "");
    element.textContent = text;
    if (dot) element.style.setProperty("--dot", dot);
  }, [element, text, tone, dot]);
  useEffect(() => {
    const host = layer?.current;
    if (!host || !visible) return;
    host.appendChild(element);
    return () => { element.remove(); };
  }, [layer, element, visible]);
  useFrame(({ camera, size }) => {
    const node = anchor.current;
    if (!node || !visible) return;
    node.getWorldPosition(projected).project(camera);
    if (projected.z > 1 || projected.z < -1) { element.style.display = "none"; return; }
    element.style.display = "";
    const x = ((projected.x + 1) / 2) * size.width;
    const y = ((1 - projected.y) / 2) * size.height;
    element.style.transform = "translate(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px) translate(-50%, -50%)";
  });
  return <group ref={anchor} position={position} />;
}
