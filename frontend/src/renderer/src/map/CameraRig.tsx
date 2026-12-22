import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { MathUtils, PerspectiveCamera } from "three";
import type { CameraPreset } from "./Types";

const presetFov: Record<CameraPreset, number> = { top: 24, iso: 34, orbit: 40 };
const ACTION = CameraControlsImpl.ACTION;

export interface ZoomSignal {
  /** Positive zooms in, negative zooms out. */
  dir: number;
  id: number;
}

interface CameraRigProps {
  preset: CameraPreset;
  /** World-space extent to frame. */
  width: number;
  depth: number;
  reducedMotion: boolean;
  /** Bumped by the host to re-frame the current preset. */
  resetKey: number;
  /** Bumped by +/- HUD buttons to smoothly zoom in or out. */
  zoomSignal?: ZoomSignal | undefined;
  /** Screen pixels covered by HUD at the top and bottom; the board is framed in the space between. */
  padTop?: number;
  padBottom?: number;
}

/**
 * Three camera presets on one perspective camera: a near-orthographic top view, a fixed isometric
 * angle, and free orbit. Keeps zoom smooth without clipping the far plane or resetting user zoom.
 */
export function CameraRig({
  preset,
  width,
  depth,
  reducedMotion,
  resetKey,
  zoomSignal,
  padTop = 0,
  padBottom = 0,
}: CameraRigProps) {
  const controls = useRef<CameraControls>(null);
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const fov = useRef(presetFov[preset]);
  const userMoved = useRef(false);
  const lastFrameKey = useRef("");

  // Mark manual user zoom/pan/rotate so minor HUD/layout resizes do not snap the camera back.
  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    const onControlStart = () => { userMoved.current = true; };
    rig.addEventListener("controlstart", onControlStart);
    return () => { rig.removeEventListener("controlstart", onControlStart); };
  }, []);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;

    const frameKey = `${preset}:${width}:${depth}:${resetKey}`;
    const explicitReframe = frameKey !== lastFrameKey.current;
    if (explicitReframe) {
      lastFrameKey.current = frameKey;
      userMoved.current = false;
    }

    fov.current = presetFov[preset];
    const aspect = size.width / Math.max(1, size.height);
    const half = MathUtils.degToRad(presetFov[preset]) / 2;
    const usable = Math.max(0.35, 1 - (padTop + padBottom) / Math.max(1, size.height));
    const fitDepth = (depth * 1.06) / 2 / Math.tan(half) / usable;
    const fitWidth = (width * 1.06) / 2 / (Math.tan(half) * aspect);
    const distance = Math.max(fitDepth, fitWidth);

    rig.minDistance = 6;
    rig.maxDistance = Math.max(distance * 3.0, 240);
    rig.dollySpeed = 3.6;
    rig.truckSpeed = 2.0;
    rig.smoothTime = reducedMotion ? 0 : 0.14;
    rig.draggingSmoothTime = reducedMotion ? 0 : 0.1;

    // If user manually zoomed/panned, only keep limits updated—don't yank camera back on resize.
    if (!explicitReframe && userMoved.current) return;

    const worldPerPixel = (2 * distance * Math.tan(half)) / Math.max(1, size.height);
    const shift = ((padBottom - padTop) / 2) * worldPerPixel;
    const animate = !reducedMotion;

    if (preset === "top") {
      rig.minPolarAngle = 0;
      rig.maxPolarAngle = 0.01;
      rig.minAzimuthAngle = 0;
      rig.maxAzimuthAngle = 0;
      rig.mouseButtons.left = ACTION.TRUCK;
      rig.mouseButtons.right = ACTION.TRUCK;
      rig.mouseButtons.wheel = ACTION.DOLLY;
      rig.touches.one = ACTION.TOUCH_TRUCK;
      rig.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
      void rig.setLookAt(0, distance, shift + 0.01, 0, 0, shift, animate);
    } else if (preset === "iso") {
      const polar = MathUtils.degToRad(52);
      const azimuth = MathUtils.degToRad(35);
      rig.minPolarAngle = MathUtils.degToRad(18);
      rig.maxPolarAngle = MathUtils.degToRad(74);
      rig.minAzimuthAngle = -Infinity;
      rig.maxAzimuthAngle = Infinity;
      rig.mouseButtons.left = ACTION.ROTATE;
      rig.mouseButtons.right = ACTION.TRUCK;
      rig.mouseButtons.wheel = ACTION.DOLLY;
      rig.touches.one = ACTION.TOUCH_ROTATE;
      rig.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
      const d = distance * 0.92;
      void rig.setLookAt(
        d * Math.sin(polar) * Math.sin(azimuth), d * Math.cos(polar), shift * 0.8 + d * Math.sin(polar) * Math.cos(azimuth),
        0, -0.3, shift * 0.8, animate,
      );
    } else {
      rig.minPolarAngle = 0;
      rig.maxPolarAngle = MathUtils.degToRad(84);
      rig.minAzimuthAngle = -Infinity;
      rig.maxAzimuthAngle = Infinity;
      rig.mouseButtons.left = ACTION.ROTATE;
      rig.mouseButtons.right = ACTION.TRUCK;
      rig.mouseButtons.wheel = ACTION.DOLLY;
      rig.touches.one = ACTION.TOUCH_ROTATE;
      rig.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
      const polar = MathUtils.degToRad(62);
      const azimuth = MathUtils.degToRad(-28);
      const d = distance * 0.72;
      void rig.setLookAt(
        d * Math.sin(polar) * Math.sin(azimuth), d * Math.cos(polar), d * Math.sin(polar) * Math.cos(azimuth),
        0, 0, 2, animate,
      );
    }
  }, [preset, width, depth, size.width, size.height, reducedMotion, resetKey, padTop, padBottom]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig || !zoomSignal || zoomSignal.id === 0) return;
    userMoved.current = true;
    const step = Math.max(10, rig.distance * 0.42) * zoomSignal.dir;
    void rig.dolly(step, !reducedMotion);
  }, [zoomSignal, reducedMotion]);

  useFrame((_, delta) => {
    const target = fov.current;
    if (Math.abs(camera.fov - target) < 0.01) return;
    camera.fov = reducedMotion ? target : MathUtils.damp(camera.fov, target, 8, delta);
    camera.updateProjectionMatrix();
  });

  useEffect(() => {
    (window as unknown as { __mapControls?: CameraControls | null }).__mapControls = controls.current;
  });

  return <CameraControls ref={controls} makeDefault dollyToCursor={preset !== "top"} />;
}
