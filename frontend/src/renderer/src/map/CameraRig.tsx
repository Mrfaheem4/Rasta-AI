import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { MathUtils, PerspectiveCamera } from "three";
import type { CameraPreset } from "./Types";

const presetFov: Record<CameraPreset, number> = { top: 16, iso: 32, orbit: 38 };
const ACTION = CameraControlsImpl.ACTION;

interface CameraRigProps {
  preset: CameraPreset;
  /** World-space extent to frame. */
  width: number;
  depth: number;
  reducedMotion: boolean;
  /** Bumped by the host to re-frame the current preset. */
  resetKey: number;
  /** Screen pixels covered by HUD at the top and bottom; the board is framed in the space between. */
  padTop?: number;
  padBottom?: number;
}

/**
 * Three camera presets on one perspective camera: a near-orthographic top view (very narrow field of
 * view from far away), a fixed isometric angle, and free orbit. Transitions ease unless motion is reduced.
 */
export function CameraRig({ preset, width, depth, reducedMotion, resetKey, padTop = 0, padBottom = 0 }: CameraRigProps) {
  const controls = useRef<CameraControls>(null);
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);
  const fov = useRef(presetFov[preset]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    fov.current = presetFov[preset];
    const aspect = size.width / Math.max(1, size.height);
    const half = MathUtils.degToRad(presetFov[preset]) / 2;
    const usable = Math.max(0.35, 1 - (padTop + padBottom) / Math.max(1, size.height));
    const fitDepth = (depth * 1.04) / 2 / Math.tan(half) / usable;
    const fitWidth = (width * 1.04) / 2 / (Math.tan(half) * aspect);
    const distance = Math.max(fitDepth, fitWidth);
    // move the look-at point so the board centre sits in the middle of the uncovered band
    const worldPerPixel = (2 * distance * Math.tan(half)) / Math.max(1, size.height);
    const shift = ((padBottom - padTop) / 2) * worldPerPixel;
    const animate = !reducedMotion;
    rig.minDistance = distance * 0.12;
    rig.maxDistance = distance * 2.2;
    rig.smoothTime = reducedMotion ? 0 : 0.35;
    if (preset === "top") {
      rig.minPolarAngle = 0;
      rig.maxPolarAngle = 0.0001;
      rig.minAzimuthAngle = 0;
      rig.maxAzimuthAngle = 0;
      rig.mouseButtons.left = ACTION.TRUCK;
      rig.mouseButtons.right = ACTION.TRUCK;
      rig.touches.one = ACTION.TOUCH_TRUCK;
      void rig.setLookAt(0, distance, shift + 0.0001, 0, 0, shift, animate);
    } else if (preset === "iso") {
      const polar = MathUtils.degToRad(52);
      const azimuth = MathUtils.degToRad(35);
      rig.minPolarAngle = MathUtils.degToRad(20);
      rig.maxPolarAngle = MathUtils.degToRad(70);
      rig.minAzimuthAngle = -Infinity;
      rig.maxAzimuthAngle = Infinity;
      rig.mouseButtons.left = ACTION.ROTATE;
      rig.mouseButtons.right = ACTION.TRUCK;
      rig.touches.one = ACTION.TOUCH_ROTATE;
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
      rig.touches.one = ACTION.TOUCH_ROTATE;
      const polar = MathUtils.degToRad(62);
      const azimuth = MathUtils.degToRad(-28);
      const d = distance * 0.7;
      void rig.setLookAt(
        d * Math.sin(polar) * Math.sin(azimuth), d * Math.cos(polar), d * Math.sin(polar) * Math.cos(azimuth),
        0, 0, 2, animate,
      );
    }
  }, [preset, width, depth, size.width, size.height, reducedMotion, resetKey, padTop, padBottom]);

  useFrame((_, delta) => {
    const target = fov.current;
    if (Math.abs(camera.fov - target) < 0.01) return;
    camera.fov = reducedMotion ? target : MathUtils.damp(camera.fov, target, 6, delta);
    camera.updateProjectionMatrix();
  });

  useEffect(() => {
    (window as unknown as { __mapControls?: CameraControls | null }).__mapControls = controls.current;
  });

  return <CameraControls ref={controls} makeDefault dollyToCursor />;
}
