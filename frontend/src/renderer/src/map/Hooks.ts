import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { mapClock } from "./Shaders";

export function useReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setReduced(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** Drives mapClock; frozen when motion is reduced so water and grass stay still. */
export function ClockDriver({ frozen }: { frozen: boolean }) {
  useFrame((_, delta) => {
    if (!frozen) mapClock.value += Math.min(delta, 0.1);
  });
  return null;
}

export interface FrameStats {
  /** Mean frame time in ms over the last second. */
  frameMs: number;
  fps: number;
}

/** Measures frame time inside the render loop and reports about twice a second. */
export function FrameMeter({ onStats }: { onStats: (stats: FrameStats) => void }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    // GPU-bound benchmark for verification: renders n frames back to back, each forced to finish.
    (window as unknown as { __mapBench?: (n: number) => number }).__mapBench = (n: number) => {
      const context = gl.getContext();
      const pixel = new Uint8Array(4);
      const begin = performance.now();
      for (let i = 0; i < n; i++) {
        gl.render(scene, camera);
        context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
      }
      return (performance.now() - begin) / n;
    };
    (window as unknown as { __mapThree?: unknown }).__mapThree = { gl, scene, camera };
  }, [gl, scene, camera]);
  const samples = useRef<number[]>([]);
  const last = useRef(0);
  useFrame((state, delta) => {
    samples.current.push(delta * 1000);
    if (samples.current.length > 120) samples.current.shift();
    const now = state.clock.elapsedTime;
    if (now - last.current < 0.5) return;
    last.current = now;
    const list = samples.current;
    const mean = list.reduce((sum, value) => sum + value, 0) / Math.max(1, list.length);
    const stats = { frameMs: mean, fps: 1000 / Math.max(0.001, mean) };
    (window as unknown as { __mapStats?: FrameStats }).__mapStats = stats;
    onStats(stats);
  });
  return null;
}
