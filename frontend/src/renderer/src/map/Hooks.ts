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
  /** Current pixel ratio (the adaptive resolution moves it). */
  dpr: number;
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
    const stats = { frameMs: mean, fps: 1000 / Math.max(0.001, mean), dpr: state.viewport.dpr };
    (window as unknown as { __mapStats?: FrameStats }).__mapStats = stats;
    onStats(stats);
  });
  return null;
}

/**
 * Holds the frame rate by trading resolution: lowers the pixel ratio when frames run long and
 * raises it again when there is headroom. Frames slower than 250 ms are ignored, so a background
 * tab (where the browser throttles animation) does not drag the resolution down.
 */
export function AdaptiveResolution({ max, min }: { max: number; min: number }) {
  const setDpr = useThree((state) => state.setDpr);
  const current = useRef(max);
  const samples = useRef({ time: 0, frames: 0, total: 0 });
  useEffect(() => { current.current = max; setDpr(max); }, [max, setDpr]);
  useFrame((_, delta) => {
    if (delta > 0.25) return;
    const sample = samples.current;
    sample.time += delta;
    sample.frames += 1;
    sample.total += delta;
    if (sample.time < 1.2) return;
    const meanMs = (sample.total / sample.frames) * 1000;
    sample.time = 0;
    sample.frames = 0;
    sample.total = 0;
    let next = current.current;
    if (meanMs > 18.5) next = Math.max(min, next - 0.15);
    else if (meanMs < 12.5) next = Math.min(max, next + 0.1);
    if (Math.abs(next - current.current) > 0.01) {
      current.current = next;
      setDpr(next);
    }
  });
  return null;
}
