'use client';

import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  Suspense,
  Component,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { supabase } from '@/lib/supabase';
import { getPullRequestTheme } from '@/lib/pullRequestStyle';
import {
  ALL_LANES,
  DEST_HEX_COLORS,
  LANES_25,
  LANE_X_POS,
  LEVELS,
  MAX_DEEP,
  RACK_LENGTH,
  SLOT_TARGET_SIZE,
  TOTAL_RACK_SLOTS,
  type AtmosphereMode,
  type CameraPreset,
  type CameraTelemetry,
  type ColorDisplayMode,
  type DestFilter,
  type InventoryPallet,
  type LaneId,
  type LaneLevelOccupancy,
  type PalletDesign,
  type ProductPalletMapping,
  type StagingGroup3D,
  type StatusFilter,
  type SuhuZone,
  extractProductCode5,
  getDeepZ,
  getLevelY,
  isStagingRecord,
  normalizeDestinationKey,
} from './warehouse3d/types';
import WarehouseEnvironment, {
  ExplodeProgressDriver,
  SpriteLabel3D,
} from './warehouse3d/WarehouseEnvironment';
import MiniMap2D from './warehouse3d/MiniMap2D';

export type {
  LaneId,
  QCStatus,
  DestinationType,
  SuhuZone,
  CameraPreset,
  ColorDisplayMode,
  AtmosphereMode,
  InventoryPallet,
  PalletDesign,
  ProductPalletMapping,
} from './warehouse3d/types';
export { LANE_X_POS, getLevelY, getDeepZ, extractProductCode5 } from './warehouse3d/types';

// ============================================================================
// SAFE GLB AVAILABILITY CACHE & ERROR BOUNDARY (ANTI-CRASH FALLBACK)
// ============================================================================

const modelExistenceCache = new Map<string, boolean>();
const modelCheckInFlight = new Map<string, Promise<boolean>>();

async function checkGlbFileExists(modelUrl: string): Promise<boolean> {
  if (modelExistenceCache.has(modelUrl)) {
    return modelExistenceCache.get(modelUrl)!;
  }
  if (modelCheckInFlight.has(modelUrl)) {
    return modelCheckInFlight.get(modelUrl)!;
  }

  const promise = fetch(modelUrl, { method: 'HEAD' })
    .then((res) => {
      const ok = res.ok;
      modelExistenceCache.set(modelUrl, ok);
      modelCheckInFlight.delete(modelUrl);
      if (ok) {
        try {
          useGLTF.preload(modelUrl);
        } catch {
          // ignore preload errors
        }
      }
      return ok;
    })
    .catch(() => {
      modelExistenceCache.set(modelUrl, false);
      modelCheckInFlight.delete(modelUrl);
      return false;
    });

  modelCheckInFlight.set(modelUrl, promise);
  return promise;
}

class GLTFErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

// ============================================================================
// STIKER LABEL PRODUK 3D: NOMOR BATCH, STATUS, & DC (RINGKAS & TEGAS)
// ============================================================================

const stickerTextureCache = new Map<string, THREE.CanvasTexture>();

function getOrCreateProductStickerTexture(
  batchId: string,
  destination: string,
  qcStatusLabel: 'RELEASE' | 'QUARANTINE',
  statusHex: string,
  isSelected: boolean
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cleanBatch = String(batchId || '-').trim().toUpperCase();
  const cleanDest = String(destination || '-').trim().toUpperCase() || '-';
  const cacheKey = `${cleanBatch}||${cleanDest}||${qcStatusLabel}||${statusHex}||${isSelected ? 1 : 0}`;
  if (stickerTextureCache.has(cacheKey)) {
    return stickerTextureCache.get(cacheKey)!;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FDFDFD';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const headerH = 62;
  ctx.fillStyle = statusHex;
  ctx.fillRect(8, 8, canvas.width - 16, headerH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 32px sans-serif';
  ctx.fillText(qcStatusLabel, canvas.width / 2, 8 + headerH / 2);

  ctx.lineWidth = isSelected ? 14 : 10;
  ctx.strokeStyle = isSelected ? '#EAB308' : '#333333';
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

  ctx.fillStyle = '#1F2937';
  let batchFontSize = 52;
  ctx.font = `900 ${batchFontSize}px sans-serif`;
  while (ctx.measureText(cleanBatch).width > canvas.width - 52 && batchFontSize > 24) {
    batchFontSize -= 2;
    ctx.font = `900 ${batchFontSize}px sans-serif`;
  }
  ctx.fillText(cleanBatch, canvas.width / 2, headerH + 62);

  ctx.strokeStyle = 'rgba(51, 51, 51, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, headerH + 102);
  ctx.lineTo(canvas.width - 32, headerH + 102);
  ctx.stroke();

  const dcKey = normalizeDestinationKey(cleanDest);
  const dcPalette = DEST_HEX_COLORS[dcKey] || DEST_HEX_COLORS['-'];
  const dcText = cleanDest === '-' ? 'DC: -' : cleanDest;

  let dcFontSize = 34;
  ctx.font = `900 ${dcFontSize}px sans-serif`;
  while (ctx.measureText(dcText).width > canvas.width - 100 && dcFontSize > 20) {
    dcFontSize -= 2;
    ctx.font = `900 ${dcFontSize}px sans-serif`;
  }
  const pillW = Math.min(canvas.width - 56, Math.max(150, ctx.measureText(dcText).width + 46));
  const pillH = 44;
  const pillX = (canvas.width - pillW) / 2;
  const pillY = headerH + 114;

  ctx.fillStyle = dcPalette.badgeBg;
  ctx.fillRect(pillX, pillY, pillW, pillH);
  ctx.strokeStyle = 'rgba(51, 51, 51, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(pillX, pillY, pillW, pillH);

  ctx.fillStyle = dcPalette.badgeFg;
  ctx.fillText(dcText, canvas.width / 2, pillY + pillH / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  stickerTextureCache.set(cacheKey, texture);
  return texture;
}

function ProductBoxStickers({
  batchId,
  destination,
  qcStatusLabel,
  statusHex,
  isSelected,
  centerY,
  halfDepthZ,
  boxWidth,
  boxHeight,
  isDimmed,
}: {
  batchId: string;
  destination: string;
  qcStatusLabel: 'RELEASE' | 'QUARANTINE';
  statusHex: string;
  isSelected: boolean;
  centerY: number;
  halfDepthZ: number;
  boxWidth: number;
  boxHeight: number;
  isDimmed: boolean;
}) {
  const texture = useMemo(
    () =>
      getOrCreateProductStickerTexture(
        batchId,
        destination,
        qcStatusLabel,
        statusHex,
        isSelected
      ),
    [batchId, destination, qcStatusLabel, statusHex, isSelected]
  );

  if (!texture) return null;

  const stickerW = Math.min(1.28, Math.max(0.78, boxWidth * 0.72));
  const stickerH = Math.min(0.6, Math.max(0.36, boxHeight * 0.52));
  const frontZ = halfDepthZ + 0.015;
  const backZ = -halfDepthZ - 0.015;

  return (
    <>
      <mesh position={[0, centerY, frontZ]}>
        <planeGeometry args={[stickerW, stickerH]} />
        <meshBasicMaterial
          map={texture}
          transparent={isDimmed}
          opacity={isDimmed ? 0.2 : 1}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
      <mesh position={[0, centerY, backZ]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[stickerW, stickerH]} />
        <meshBasicMaterial
          map={texture}
          transparent={isDimmed}
          opacity={isDimmed ? 0.2 : 1}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
    </>
  );
}

// ============================================================================
// CAMERA CONTROLLER: PRESETS, TUNNEL, FORKLIFT POV (WASD), & TELEMETRY
// ============================================================================

function CanvasSnapshotBinder({
  onBind,
}: {
  onBind: (gl: THREE.WebGLRenderer) => void;
}) {
  const { gl } = useThree();
  useEffect(() => {
    onBind(gl);
  }, [gl, onBind]);
  return null;
}

function CameraController({
  preset,
  presetVersion,
  focusTarget,
  tunnelLane,
  tunnelLevel,
  explodeProgressRef,
  controlsRef,
  onTelemetry,
}: {
  preset: CameraPreset;
  presetVersion: number;
  focusTarget: [number, number, number] | null;
  tunnelLane: LaneId;
  tunnelLevel: number;
  explodeProgressRef: React.MutableRefObject<number>;
  controlsRef: React.RefObject<any>;
  onTelemetry: (t: CameraTelemetry) => void;
}) {
  const { camera } = useThree();
  const desiredPos = useRef<THREE.Vector3 | null>(null);
  const desiredTarget = useRef<THREE.Vector3 | null>(null);
  const animating = useRef(false);
  const keysPressed = useRef<Set<string>>(new Set());
  const lastTelemetryTime = useRef(0);
  const lastTelemetryVal = useRef<CameraTelemetry>({ x: 15, z: 34, targetX: 0.4, targetZ: 6 });

  // Track WASD / Arrow / Q / E keyboard state for Forklift POV mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keysPressed.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.current.delete(e.code);
    };
    const onBlur = () => keysPressed.current.clear();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const exp = explodeProgressRef.current;

    if (preset === 'FOCUS' && focusTarget) {
      const [tx, ty, tz] = focusTarget;
      desiredTarget.current = new THREE.Vector3(tx, ty, tz);
      desiredPos.current = new THREE.Vector3(tx + 5.2, ty + 2.8, tz + 6.4);
      animating.current = true;
      return;
    }

    if (preset === 'ISO') {
      desiredTarget.current = new THREE.Vector3(0.4, 3.8, 7.5);
      desiredPos.current = new THREE.Vector3(16.5, 12.6, 35.5);
      animating.current = true;
    } else if (preset === 'FRONT') {
      desiredTarget.current = new THREE.Vector3(0.4, 4.3, 14.0);
      desiredPos.current = new THREE.Vector3(0.4, 6.2, 37.5);
      animating.current = true;
    } else if (preset === 'BACK') {
      desiredTarget.current = new THREE.Vector3(0.4, 4.3, -14.0);
      desiredPos.current = new THREE.Vector3(0.4, 6.2, -35.0);
      animating.current = true;
    } else if (preset === 'TOP') {
      desiredTarget.current = new THREE.Vector3(0.4, 1.5, 2.0);
      desiredPos.current = new THREE.Vector3(0.4, 44.0, 2.01);
      animating.current = true;
    } else if (preset === 'TUNNEL') {
      const lx = LANE_X_POS[tunnelLane] ?? 0.75;
      const ly = getLevelY(tunnelLevel, exp);
      desiredTarget.current = new THREE.Vector3(lx, ly, -4.0);
      desiredPos.current = new THREE.Vector3(lx, ly + 0.55, RACK_LENGTH / 2 + 5.8);
      animating.current = true;
    } else if (preset === 'POV') {
      // Forklift driver eye-height at the front aisle facing racks
      desiredTarget.current = new THREE.Vector3(0.4, 2.2, 8.0);
      desiredPos.current = new THREE.Vector3(0.4, 2.4, RACK_LENGTH / 2 + 5.0);
      animating.current = true;
    }
  }, [preset, presetVersion, focusTarget, tunnelLane, tunnelLevel, explodeProgressRef]);

  useFrame(({ clock }, delta) => {
    // 1. Smooth fly-to preset animation
    if (animating.current && desiredPos.current && desiredTarget.current) {
      const step = Math.min(1, delta * 5.2);
      camera.position.lerp(desiredPos.current, step);
      if (controlsRef.current) {
        controlsRef.current.target.lerp(desiredTarget.current, step);
        controlsRef.current.update();
      }
      if (camera.position.distanceTo(desiredPos.current) < 0.08) {
        animating.current = false;
      }
    }

    // 2. Forklift POV WASD / Arrow movement
    if (preset === 'POV' && controlsRef.current && keysPressed.current.size > 0) {
      const keys = keysPressed.current;
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() > 0.0001) forward.normalize();

      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const move = new THREE.Vector3();
      const speed = 13.5 * delta;

      if (keys.has('KeyW') || keys.has('ArrowUp')) move.addScaledVector(forward, speed);
      if (keys.has('KeyS') || keys.has('ArrowDown')) move.addScaledVector(forward, -speed);
      if (keys.has('KeyD') || keys.has('ArrowRight')) move.addScaledVector(right, speed);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) move.addScaledVector(right, -speed);
      if (keys.has('KeyE')) move.y += speed * 0.65;
      if (keys.has('KeyQ')) move.y -= speed * 0.65;

      if (move.lengthSq() > 0) {
        animating.current = false;
        const nextPos = camera.position.clone().add(move);
        nextPos.x = Math.max(-18, Math.min(18, nextPos.x));
        nextPos.y = Math.max(1.35, Math.min(15.5, nextPos.y));
        nextPos.z = Math.max(-36, Math.min(39, nextPos.z));
        const actualDelta = nextPos.sub(camera.position);
        camera.position.add(actualDelta);
        controlsRef.current.target.add(actualDelta);
        controlsRef.current.update();
      }
    }

    // 3. Throttled camera telemetry for Mini-Map 2D (~8 Hz only when moved)
    const now = clock.getElapsedTime();
    if (now - lastTelemetryTime.current > 0.125 && controlsRef.current) {
      const t = controlsRef.current.target;
      const prev = lastTelemetryVal.current;
      const moved =
        Math.abs(camera.position.x - prev.x) > 0.18 ||
        Math.abs(camera.position.z - prev.z) > 0.18 ||
        Math.abs(t.x - prev.targetX) > 0.18 ||
        Math.abs(t.z - prev.targetZ) > 0.18;
      if (moved) {
        const nextVal: CameraTelemetry = {
          x: camera.position.x,
          z: camera.position.z,
          targetX: t.x,
          targetZ: t.z,
        };
        lastTelemetryVal.current = nextVal;
        lastTelemetryTime.current = now;
        onTelemetry(nextVal);
      }
    }
  });

  return null;
}

// ============================================================================
// X-RAY LASER SLICE PLANE & FULL-BATCH HIGHLIGHT BEAM
// ============================================================================

function XRaySlicePlane3D({
  sliceMinDeep,
  atmosphere,
}: {
  sliceMinDeep: number;
  atmosphere: AtmosphereMode;
}) {
  if (sliceMinDeep <= 1) return null;
  const z = getDeepZ(sliceMinDeep) + 0.78;
  const isDark = atmosphere === 'DARK_CONTROL';

  return (
    <group position={[0.4, 5.2, z]}>
      <mesh>
        <planeGeometry args={[16.2, 11.2]} />
        <meshBasicMaterial
          color={isDark ? '#38BDF8' : '#0284C7'}
          transparent
          opacity={isDark ? 0.12 : 0.08}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, -5.1, 0]}>
        <boxGeometry args={[16.2, 0.08, 0.08]} />
        <meshBasicMaterial color={isDark ? '#38BDF8' : '#0284C7'} />
      </mesh>
    </group>
  );
}

function BatchHighlightBeam3D({
  lane,
  level,
  minDeep,
  maxDeep,
  explodeProgressRef,
}: {
  lane: LaneId;
  level: number;
  minDeep: number;
  maxDeep: number;
  explodeProgressRef: React.MutableRefObject<number>;
}) {
  const beamGroupRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);

  const zStart = getDeepZ(minDeep);
  const zEnd = getDeepZ(maxDeep);
  const zMid = (zStart + zEnd) / 2;
  const length = Math.abs(zStart - zEnd) + 1.48;
  const x = LANE_X_POS[lane] ?? 0;

  useFrame(({ clock }) => {
    if (beamGroupRef.current) {
      beamGroupRef.current.position.y =
        getLevelY(level, explodeProgressRef.current) + 0.86;
    }
    if (matRef.current) {
      matRef.current.opacity = 0.6 + Math.sin(clock.getElapsedTime() * 6) * 0.3;
    }
  });

  return (
    <group ref={beamGroupRef} position={[x, getLevelY(level, 0) + 0.86, zMid]}>
      <mesh>
        <boxGeometry args={[1.86, 0.08, length]} />
        <meshBasicMaterial ref={matRef} color="#FACC15" transparent opacity={0.85} />
      </mesh>
    </group>
  );
}

// ============================================================================
// SHARED STATUS MATERIALS & PALLET MESHES (.GLB + FALLBACK)
// ============================================================================

const sharedFloorMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getSharedStatusFloorMaterial(
  colorHex: string,
  isHighlighted: boolean,
  isDimmed: boolean,
  hovered: boolean,
  isDark: boolean
): THREE.MeshStandardMaterial {
  const key = `${colorHex}|${isHighlighted ? 1 : 0}|${isDimmed ? 1 : 0}|${hovered ? 1 : 0}|${isDark ? 1 : 0}`;
  const existing = sharedFloorMatCache.get(key);
  if (existing) return existing;

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    emissive: new THREE.Color(isHighlighted ? '#CA8A04' : colorHex),
    emissiveIntensity: isHighlighted
      ? isDark
        ? 0.55
        : 0.28
      : hovered
      ? isDark
        ? 0.35
        : 0.16
      : isDark
      ? 0.22
      : 0.05,
    roughness: 0.52,
    metalness: 0.05,
    transparent: isDimmed,
    opacity: isDimmed ? 0.18 : 1,
  });
  sharedFloorMatCache.set(key, mat);
  return mat;
}

function CustomGLBPalletMesh({
  modelUrl,
  floorStatusColorHex,
  qcStatusLabel,
  qcStatusColorHex,
  colorMode,
  isHighlighted,
  isDimmed,
  hovered,
  isDark,
  batchId,
  destination,
}: {
  modelUrl: string;
  floorStatusColorHex: string;
  qcStatusLabel: 'RELEASE' | 'QUARANTINE';
  qcStatusColorHex: string;
  colorMode: ColorDisplayMode;
  isHighlighted: boolean;
  isDimmed: boolean;
  hovered: boolean;
  isDark: boolean;
  batchId: string;
  destination: string;
}) {
  const gltf = useGLTF(modelUrl) as any;

  const {
    clonedScene,
    normScale,
    normOffset,
    stickerCenterY,
    stickerHalfDepthZ,
    scaledWidth,
    scaledHeight,
  } = useMemo(() => {
    const root: THREE.Object3D = gltf.scene.clone(true);

    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const sx = size.x > 0.0001 ? SLOT_TARGET_SIZE.width / size.x : 1;
    const sy = size.y > 0.0001 ? SLOT_TARGET_SIZE.height / size.y : 1;
    const sz = size.z > 0.0001 ? SLOT_TARGET_SIZE.depth / size.z : 1;
    const uniformScale = Math.min(sx, sy, sz);

    const finalW = size.x * uniformScale;
    const finalH = size.y * uniformScale;
    const finalD = size.z * uniformScale;

    const bottomY = -0.68;
    const offset: [number, number, number] = [
      -center.x * uniformScale,
      -box.min.y * uniformScale + bottomY,
      -center.z * uniformScale,
    ];

    const statusFloorMat = getSharedStatusFloorMaterial(
      floorStatusColorHex,
      isHighlighted,
      isDimmed,
      hovered,
      isDark
    );
    const fullTintColor = new THREE.Color(floorStatusColorHex);
    const shouldTintBox = colorMode === 'FULL_STATUS' || colorMode === 'DESTINATION';

    root.traverse((node: any) => {
      if (!node.isMesh) return;

      const meshName = String(node.name || '').toLowerCase();
      const parentName = String(node.parent?.name || '').toLowerCase();

      const processMaterial = (mat: any) => {
        if (!mat) return mat;
        const matName = String(mat.name || '').toLowerCase();

        const isFloorWood =
          meshName.includes('floor_wood') ||
          meshName.includes('palletbase') ||
          meshName.includes('floor') ||
          parentName.includes('floor_wood') ||
          matName.includes('floor_wood') ||
          matName.includes('palletbase');

        if (isFloorWood) {
          return statusFloorMat;
        }

        if (shouldTintBox) {
          const tinted = mat.clone();
          tinted.map = null;
          if (tinted.color) tinted.color.copy(fullTintColor);
          tinted.roughness = 0.48;
          if (isDimmed) {
            tinted.transparent = true;
            tinted.opacity = 0.18;
          }
          tinted.needsUpdate = true;
          return tinted;
        }

        if (isDimmed) {
          const dimmedBoxMat = mat.clone();
          dimmedBoxMat.transparent = true;
          dimmedBoxMat.opacity = 0.18;
          dimmedBoxMat.needsUpdate = true;
          return dimmedBoxMat;
        }

        return mat;
      };

      if (Array.isArray(node.material)) {
        node.material = node.material.map(processMaterial);
      } else if (node.material) {
        node.material = processMaterial(node.material);
      }
    });

    const boxMidY = bottomY + finalH * 0.56;

    return {
      clonedScene: root,
      normScale: uniformScale,
      normOffset: offset,
      stickerCenterY: boxMidY,
      stickerHalfDepthZ: finalD / 2,
      scaledWidth: finalW,
      scaledHeight: finalH * 0.78,
    };
  }, [
    gltf.scene,
    floorStatusColorHex,
    colorMode,
    isHighlighted,
    isDimmed,
    hovered,
    isDark,
  ]);

  const statusRimMat = useMemo(
    () =>
      getSharedStatusFloorMaterial(
        floorStatusColorHex,
        isHighlighted,
        isDimmed,
        hovered,
        isDark
      ),
    [floorStatusColorHex, isHighlighted, isDimmed, hovered, isDark]
  );

  return (
    <group>
      <group position={normOffset} scale={[normScale, normScale, normScale]}>
        <primitive object={clonedScene} />
      </group>

      <mesh position={[0, -0.58, stickerHalfDepthZ + 0.01]} material={statusRimMat}>
        <boxGeometry args={[scaledWidth, 0.2, 0.04]} />
      </mesh>
      <mesh position={[0, -0.58, -stickerHalfDepthZ - 0.01]} material={statusRimMat}>
        <boxGeometry args={[scaledWidth, 0.2, 0.04]} />
      </mesh>

      <ProductBoxStickers
        batchId={batchId}
        destination={destination}
        qcStatusLabel={qcStatusLabel}
        statusHex={qcStatusColorHex}
        isSelected={isHighlighted}
        centerY={stickerCenterY}
        halfDepthZ={stickerHalfDepthZ}
        boxWidth={scaledWidth}
        boxHeight={scaledHeight}
        isDimmed={isDimmed}
      />
    </group>
  );
}

function StandardFallbackPalletMesh({
  floorStatusColorHex,
  qcStatusLabel,
  qcStatusColorHex,
  colorMode,
  isHighlighted,
  isDimmed,
  hovered,
  isDark,
  batchId,
  destination,
}: {
  floorStatusColorHex: string;
  qcStatusLabel: 'RELEASE' | 'QUARANTINE';
  qcStatusColorHex: string;
  colorMode: ColorDisplayMode;
  isHighlighted: boolean;
  isDimmed: boolean;
  hovered: boolean;
  isDark: boolean;
  batchId: string;
  destination: string;
}) {
  const floorMat = useMemo(
    () =>
      getSharedStatusFloorMaterial(
        floorStatusColorHex,
        isHighlighted,
        isDimmed,
        hovered,
        isDark
      ),
    [floorStatusColorHex, isHighlighted, isDimmed, hovered, isDark]
  );

  const shouldTintBox = colorMode === 'FULL_STATUS' || colorMode === 'DESTINATION';
  const boxColor = shouldTintBox ? floorStatusColorHex : '#D4A373';

  return (
    <group>
      <mesh position={[0, -0.57, 0]} material={floorMat} castShadow>
        <boxGeometry args={[1.76, 0.22, 1.42]} />
      </mesh>

      <mesh position={[0, 0.14, 0]} castShadow>
        <boxGeometry args={[1.64, 1.18, 1.32]} />
        <meshStandardMaterial
          color={boxColor}
          roughness={0.62}
          metalness={0.05}
          transparent={isDimmed}
          opacity={isDimmed ? 0.18 : 1}
        />
      </mesh>

      <ProductBoxStickers
        batchId={batchId}
        destination={destination}
        qcStatusLabel={qcStatusLabel}
        statusHex={qcStatusColorHex}
        isSelected={isHighlighted}
        centerY={0.14}
        halfDepthZ={0.66}
        boxWidth={1.64}
        boxHeight={1.18}
        isDimmed={isDimmed}
      />
    </group>
  );
}

function PalletSlotNode({
  pallet,
  modelUrl,
  colorMode,
  atmosphere,
  isHighlighted,
  isDimmed,
  isBatchSelected,
  isLiveActive = false,
  explodeProgressRef,
  onSelect,
  onHover,
}: {
  pallet: InventoryPallet;
  modelUrl: string | null;
  colorMode: ColorDisplayMode;
  atmosphere: AtmosphereMode;
  isHighlighted: boolean;
  isDimmed: boolean;
  isBatchSelected: boolean;
  isLiveActive?: boolean;
  explodeProgressRef: React.MutableRefObject<number>;
  onSelect: (p: InventoryPallet) => void;
  onHover: (p: InventoryPallet | null) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [canLoadGlb, setCanLoadGlb] = useState<boolean>(() =>
    modelUrl ? modelExistenceCache.get(modelUrl) === true : false
  );
  const posGroupRef = useRef<THREE.Group>(null);
  const scaleGroupRef = useRef<THREE.Group>(null);

  const lane = String(pallet.lane).toUpperCase() as LaneId;
  const level = Number(pallet.level);
  const deep = Number(pallet.deep);
  const isDark = atmosphere === 'DARK_CONTROL';

  const x = LANE_X_POS[lane] ?? 0;
  const z = getDeepZ(deep);
  const initialPosRef = useRef<[number, number, number]>([
    x,
    getLevelY(level, explodeProgressRef.current),
    z,
  ]);
  const spawnScaleRef = useRef<number>(isLiveActive ? 0.25 : 1);

  const isHold = Boolean(pallet.is_hold);
  const isRelease = String(pallet.status || '').trim().toLowerCase() === 'release';
  const qcStatusLabel: 'RELEASE' | 'QUARANTINE' = isRelease ? 'RELEASE' : 'QUARANTINE';
  const qcStatusColorHex = isHold ? '#DC2626' : isRelease ? '#4D7C0F' : '#B84B18';

  const destKey = normalizeDestinationKey(pallet.destination);
  const baseByModeHex = isHold
    ? '#DC2626'
    : colorMode === 'DESTINATION'
    ? (DEST_HEX_COLORS[destKey] || DEST_HEX_COLORS['-']).hex
    : isRelease
    ? '#6E9E31'
    : '#C25722';

  const isEmphasis = isHighlighted || isBatchSelected || isLiveActive;
  const floorStatusColorHex = isEmphasis ? '#EAB308' : baseByModeHex;

  useEffect(() => {
    let mounted = true;
    if (!modelUrl) {
      setCanLoadGlb(false);
      return;
    }
    if (modelExistenceCache.has(modelUrl)) {
      setCanLoadGlb(modelExistenceCache.get(modelUrl)!);
      return;
    }
    checkGlbFileExists(modelUrl).then((exists) => {
      if (mounted) setCanLoadGlb(exists);
    });
    return () => {
      mounted = false;
    };
  }, [modelUrl]);

  useFrame(({ clock }, delta) => {
    const safeDelta = Math.min(0.1, delta);
    if (posGroupRef.current) {
      const targetY = getLevelY(level, explodeProgressRef.current);
      const cur = posGroupRef.current.position;
      const dx = x - cur.x;
      const dz = z - cur.z;
      const dy = targetY - cur.y;
      const moveFactor = Math.min(1, safeDelta * 6.5);
      const horizDist = Math.hypot(dx, dz);

      // Saat palet berpindah rak/slot secara live, animasikan perpindahan mulus di X, Y, Z
      cur.x = Math.abs(dx) < 0.01 ? x : cur.x + dx * moveFactor;
      cur.z = Math.abs(dz) < 0.01 ? z : cur.z + dz * moveFactor;
      const liftArc = horizDist > 0.35 ? Math.min(0.7, horizDist * 0.08) : 0;
      const desiredY = targetY + liftArc;
      cur.y = Math.abs(desiredY - cur.y) < 0.01 && Math.abs(dy) < 0.01
        ? targetY
        : cur.y + (desiredY - cur.y) * Math.min(1, safeDelta * 7.5);
    }

    if (!scaleGroupRef.current) return;
    if (spawnScaleRef.current < 0.995) {
      spawnScaleRef.current += (1 - spawnScaleRef.current) * Math.min(1, safeDelta * 7.5);
    } else {
      spawnScaleRef.current = 1;
    }

    const baseScale = spawnScaleRef.current;
    if (isEmphasis) {
      const pulse = baseScale * (1 + Math.sin(clock.getElapsedTime() * 5) * 0.042);
      scaleGroupRef.current.scale.set(pulse, pulse, pulse);
    } else if (hovered) {
      const s = baseScale * 1.03;
      scaleGroupRef.current.scale.set(s, s, s);
    } else {
      scaleGroupRef.current.scale.set(baseScale, baseScale, baseScale);
    }
  });

  const fallbackBox = (
    <StandardFallbackPalletMesh
      floorStatusColorHex={floorStatusColorHex}
      qcStatusLabel={qcStatusLabel}
      qcStatusColorHex={qcStatusColorHex}
      colorMode={colorMode}
      isHighlighted={isEmphasis}
      isDimmed={isDimmed}
      hovered={hovered}
      isDark={isDark}
      batchId={pallet.batch_id}
      destination={String(pallet.destination || '-')}
    />
  );

  return (
    <group ref={posGroupRef} position={initialPosRef.current}>
      <group
        ref={scaleGroupRef}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(pallet);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          onHover(pallet);
          if (typeof document !== 'undefined') {
            document.body.style.cursor = 'pointer';
          }
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          setHovered(false);
          onHover(null);
          if (typeof document !== 'undefined') {
            document.body.style.cursor = 'auto';
          }
        }}
      >
        {modelUrl && canLoadGlb ? (
          <GLTFErrorBoundary fallback={fallbackBox}>
            <Suspense fallback={fallbackBox}>
              <CustomGLBPalletMesh
                modelUrl={modelUrl}
                floorStatusColorHex={floorStatusColorHex}
                qcStatusLabel={qcStatusLabel}
                qcStatusColorHex={qcStatusColorHex}
                colorMode={colorMode}
                isHighlighted={isEmphasis}
                isDimmed={isDimmed}
                hovered={hovered}
                isDark={isDark}
                batchId={pallet.batch_id}
                destination={String(pallet.destination || '-')}
              />
            </Suspense>
          </GLTFErrorBoundary>
        ) : (
          fallbackBox
        )}
      </group>

      {hovered && (
        <SpriteLabel3D
          position={[0, 1.22, 0]}
          text={pallet.batch_id}
          subText={`${qcStatusLabel} | DC: ${pallet.destination || '-'} | ${lane}-${level} #${deep}`}
          bgColor={isDark ? '#0F172A' : '#333333'}
          borderColor={isEmphasis ? '#EAB308' : qcStatusColorHex}
          textColor="#FDFDFD"
          scale={[4.4, 1.15, 1]}
          depthTest={false}
        />
      )}
    </group>
  );
}

// ============================================================================
// KOMPONEN UTAMA WAREHOUSE 3D DIGITAL TWIN
// ============================================================================

export interface Warehouse3DProps {
  pallets: InventoryPallet[];
  allActiveBatches: Record<string, string>;
  palletDesigns?: PalletDesign[];
  productMappings?: ProductPalletMapping[];
  releaseProductNames?: Record<string, string>;
  masterCodeNames?: Record<string, string>;
  userRole?: string;
  canRequestPull?: boolean;
  christmasMode?: boolean;
  latestLiveOp?: {
    id: string;
    event_type: string;
    batch_id: string;
    from_loc: string;
    to_loc: string;
    operator_name: string;
    qty_pallets: number;
    created_at: string;
  } | null;
  pullRequests?: Record<
    string,
    {
      batch_id: string;
      destination?: string;
      requested_by?: string;
      requester_name?: string;
      requester_dept?: string;
      request_source_role?: string;
      reason_category?: string;
      reason_detail?: string | null;
    }
  >;
  onOpenSpvRequest?: (params: {
    batch_id: string;
    product_code: string;
    rack_location: string;
    destination: string;
    status?: string;
  }) => void;
  onMoveBatch?: (
    batchId: string,
    originKey: string,
    targetKey: string,
    mode: 'front' | 'back'
  ) => void;
  onCompactLane?: (level: number, lane: LaneId) => void;
  onJumpToEye?: (batchId: string) => void;
  onSendBatchToChat?: (batchId: string) => void;
  onShowToast?: (title: string, message: string, type?: 'error' | 'info' | 'ok') => void;
}

export default function Warehouse3D({
  pallets,
  allActiveBatches,
  palletDesigns: propDesigns,
  productMappings: propMappings,
  releaseProductNames: propReleaseNames,
  masterCodeNames: propMasterNames,
  userRole = 'operator',
  canRequestPull,
  christmasMode = true,
  latestLiveOp = null,
  pullRequests = {},
  onOpenSpvRequest,
  onMoveBatch,
  onCompactLane,
  onJumpToEye,
  onSendBatchToChat,
  onShowToast,
}: Warehouse3DProps) {
  const controlsRef = useRef<any>(null);
  const glRef = useRef<THREE.WebGLRenderer | null>(null);
  const explodeProgressRef = useRef<number>(0);

  // --- VIEW & ANALYTICS STATES ---
  const [atmosphere, setAtmosphere] = useState<AtmosphereMode>('DAYLIGHT');
  const [threeSuhu, setThreeSuhu] = useState<SuhuZone>('ALL');
  const [threeLevel, setThreeLevel] = useState<number | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [destFilter, setDestFilter] = useState<DestFilter>('ALL');
  const [colorMode, setColorMode] = useState<ColorDisplayMode>('BASE_AND_LABEL');

  // --- DIGITAL TWIN VISUAL TOGGLES ---
  const [explodedView, setExplodedView] = useState(false);
  const [xrayPanelOpen, setXrayPanelOpen] = useState(false);
  const [sliceMinDeep, setSliceMinDeep] = useState<number>(1);
  const [sliceMaxDeep, setSliceMaxDeep] = useState<number>(MAX_DEEP);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showShuttle, setShowShuttle] = useState(true);
  const [showEmptyWireframe, setShowEmptyWireframe] = useState(false);
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [advancedDockOpen, setAdvancedDockOpen] = useState(false);

  // --- CAMERA & SELECTION STATES ---
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('ISO');
  const [presetVersion, setPresetVersion] = useState(0);
  const [tunnelLane, setTunnelLane] = useState<LaneId>('C');
  const [tunnelLevel, setTunnelLevel] = useState<number>(1);
  const [focusTarget, setFocusTarget] = useState<[number, number, number] | null>(null);
  const [cameraTelemetry, setCameraTelemetry] = useState<CameraTelemetry>({
    x: 16.5,
    z: 35.5,
    targetX: 0.4,
    targetZ: 7.5,
  });

  // --- SEARCH & INSPECTOR STATES ---
  const [threeSearchQuery, setThreeSearchQuery] = useState('');
  const [threeSearchOpen, setThreeSearchOpen] = useState(false);
  const [threeSearchExpanded, setThreeSearchExpanded] = useState(false);
  const [highlightedBatch3D, setHighlightedBatch3D] = useState<string | null>(null);
  const [selectedPallet3D, setSelectedPallet3D] = useState<InventoryPallet | null>(null);
  const [hoveredPallet3D, setHoveredPallet3D] = useState<InventoryPallet | null>(null);

  // --- QUICK MOVE FORM IN 3D INSPECTOR ---
  const [moveDrawerOpen, setMoveDrawerOpen] = useState(false);
  const [moveTargetLane, setMoveTargetLane] = useState<LaneId>('A');
  const [moveTargetLevel, setMoveTargetLevel] = useState<number>(1);
  const [moveTargetDoor, setMoveTargetDoor] = useState<'front' | 'back'>('front');
  const [activeLiveOp, setActiveLiveOp] = useState<Warehouse3DProps['latestLiveOp']>(null);

  useEffect(() => {
    if (!latestLiveOp?.id) return;
    setActiveLiveOp(latestLiveOp);
    const t = setTimeout(() => {
      setActiveLiveOp((curr) => (curr?.id === latestLiveOp.id ? null : curr));
    }, 10000);
    return () => clearTimeout(t);
  }, [latestLiveOp]);

  const threeSearchWrapRef = useRef<HTMLDivElement>(null);
  const threeSearchInputRef = useRef<HTMLInputElement>(null);

  // --- FALLBACK INTERNAL DATA ---
  const [localDesigns, setLocalDesigns] = useState<PalletDesign[]>([]);
  const [localMappings, setLocalMappings] = useState<ProductPalletMapping[]>([]);
  const [localReleaseNames, setLocalReleaseNames] = useState<Record<string, string>>({});
  const [localMasterNames, setLocalMasterNames] = useState<Record<string, string>>({});

  const palletDesigns = propDesigns && propDesigns.length > 0 ? propDesigns : localDesigns;
  const productMappings =
    propMappings && propMappings.length > 0 ? propMappings : localMappings;
  const releaseProductNames =
    propReleaseNames && Object.keys(propReleaseNames).length > 0
      ? propReleaseNames
      : localReleaseNames;
  const masterCodeNames =
    propMasterNames && Object.keys(propMasterNames).length > 0
      ? propMasterNames
      : localMasterNames;

  const isDark = atmosphere === 'DARK_CONTROL';
  const normalizedRole = String(userRole || 'operator').toLowerCase();
  const canRequestPullFrom3D =
    canRequestPull !== undefined
      ? canRequestPull
      : normalizedRole === 'admin' ||
        normalizedRole === 'spv_qa_prod' ||
        normalizedRole === 'spv' ||
        normalizedRole === 'qa' ||
        normalizedRole === 'prod' ||
        normalizedRole === 'viewer';

  const triggerPreset = useCallback((next: CameraPreset) => {
    if (next === 'POV') setAutoOrbit(false);
    setCameraPreset(next);
    setPresetVersion((v) => v + 1);
  }, []);

  // Escape & klik di luar untuk menutup search / POV / seleksi palet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setThreeSearchOpen(false);
        setThreeSearchExpanded(false);
        setSelectedPallet3D(null);
        setMoveDrawerOpen(false);
        if (cameraPreset === 'POV') {
          triggerPreset('ISO');
        }
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        threeSearchWrapRef.current &&
        !threeSearchWrapRef.current.contains(e.target as Node)
      ) {
        setThreeSearchOpen(false);
        if (!threeSearchQuery.trim()) {
          setThreeSearchExpanded(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [threeSearchQuery, cameraPreset, triggerPreset]);

  // Fetch fallback hanya jika parent tidak mengoper data
  useEffect(() => {
    if (propDesigns !== undefined) return;
    let active = true;
    async function loadFallback() {
      try {
        const [{ data: d }, { data: m }, { data: r }, { data: mc }] = await Promise.all([
          supabase.from('pallet_designs').select('*').order('design_code'),
          supabase.from('product_pallet_mappings').select('*').order('product_code'),
          supabase.from('release_suggestions').select('batch_id, product_name').limit(2000),
          supabase.from('master_codes').select('unique_code, product_name').limit(1000),
        ]);
        if (!active) return;
        if (d) {
          setLocalDesigns(
            d.map((x: any) => ({
              design_code: String(x.design_code || '').trim(),
              design_name: String(x.design_name || x.design_code || '').trim(),
              file_name: String(x.file_name || '').trim(),
            }))
          );
        }
        if (m) {
          setLocalMappings(
            m.map((x: any) => ({
              product_code: String(x.product_code || '').trim().toUpperCase(),
              product_name: String(x.product_name || '').trim(),
              design_code: String(x.design_code || '').trim(),
            }))
          );
        }
        if (r) {
          const map: Record<string, string> = {};
          r.forEach((x: any) => {
            const b = String(x.batch_id || '').trim().toUpperCase();
            const n = String(x.product_name || '').trim();
            if (b && n) map[b] = n;
          });
          setLocalReleaseNames(map);
        }
        if (mc) {
          const map: Record<string, string> = {};
          mc.forEach((x: any) => {
            const c = String(x.unique_code || '').trim().toUpperCase();
            const n = String(x.product_name || '').trim();
            if (c && n) map[c] = n;
          });
          setLocalMasterNames(map);
        }
      } catch {
        // ignore fallback error
      }
    }
    loadFallback();
    return () => {
      active = false;
    };
  }, [propDesigns]);

  // Preload file .glb yang terdaftar
  useEffect(() => {
    palletDesigns.forEach((d) => {
      if (!d.file_name) return;
      const cleanFile = d.file_name.replace(/^\/?models\//, '');
      checkGlbFileExists(`/models/${cleanFile}`);
    });
  }, [palletDesigns]);

  const { designFileMap, designNameMap, productToMappingMap } = useMemo(() => {
    const dMap = new Map<string, string>();
    const dNameMap = new Map<string, string>();
    palletDesigns.forEach((d) => {
      if (d.design_code && d.file_name) {
        const cleanFile = d.file_name.replace(/^\/?models\//, '');
        dMap.set(d.design_code, `/models/${cleanFile}`);
        dNameMap.set(d.design_code, d.design_name || d.design_code);
      }
    });

    const pMap = new Map<string, ProductPalletMapping>();
    productMappings.forEach((m) => {
      if (m.product_code) {
        pMap.set(m.product_code.toUpperCase(), m);
      }
    });

    return { designFileMap: dMap, designNameMap: dNameMap, productToMappingMap: pMap };
  }, [palletDesigns, productMappings]);

  const resolvePalletInfo = useMemo(() => {
    return (
      batchId: string
    ): {
      designCode: string | null;
      designName: string;
      modelUrl: string | null;
      productName: string;
    } => {
      const clean = String(batchId || '').trim().toUpperCase();
      if (!clean) {
        return { designCode: null, designName: 'Standar', modelUrl: null, productName: '' };
      }

      const code5 = extractProductCode5(clean);
      const codePrefix5 = clean.length >= 5 ? clean.substring(0, 5).trim() : clean;

      let matchedMapping: ProductPalletMapping | undefined;

      if (code5 && productToMappingMap.has(code5)) {
        matchedMapping = productToMappingMap.get(code5);
      } else if (codePrefix5 && productToMappingMap.has(codePrefix5)) {
        matchedMapping = productToMappingMap.get(codePrefix5);
      } else {
        for (const [prodCode, mapRow] of productToMappingMap.entries()) {
          if (prodCode && clean.includes(prodCode)) {
            matchedMapping = mapRow;
            break;
          }
        }
      }

      const mappingName = matchedMapping?.product_name?.trim() || '';
      const releaseName = releaseProductNames[clean] || '';
      const masterName = masterCodeNames[code5] || masterCodeNames[codePrefix5] || '';

      let finalProductName = '';
      if (mappingName && mappingName.toUpperCase() !== code5) {
        finalProductName = mappingName;
      } else if (releaseName) {
        finalProductName = releaseName;
      } else if (masterName) {
        finalProductName = masterName;
      } else if (mappingName) {
        finalProductName = mappingName;
      } else {
        finalProductName = code5 || clean;
      }

      if (!matchedMapping?.design_code) {
        return {
          designCode: null,
          designName: 'Standar',
          modelUrl: null,
          productName: finalProductName,
        };
      }

      const designCode = matchedMapping.design_code;
      const fileUrl = designFileMap.get(designCode) || `/models/${designCode}.glb`;
      return {
        designCode,
        designName: designNameMap.get(designCode) || designCode,
        modelUrl: fileUrl,
        productName: finalProductName,
      };
    };
  }, [productToMappingMap, designFileMap, designNameMap, releaseProductNames, masterCodeNames]);

  const activeLanes = useMemo(() => {
    if (threeSuhu === '25') return ['E', 'D'] as LaneId[];
    if (threeSuhu === '30') return ['C', 'B', 'A'] as LaneId[];
    return ALL_LANES;
  }, [threeSuhu]);

  const activeLevels = useMemo(() => {
    if (threeLevel === 'ALL') return LEVELS;
    return [threeLevel];
  }, [threeLevel]);

  // --- GLOBAL KPI & STAGING COMPUTATIONS ---
  const { occupancyMap, stagingGroups, kpiStats } = useMemo(() => {
    const occ: Record<string, LaneLevelOccupancy> = {};
    for (const ln of ALL_LANES) {
      for (const lv of LEVELS) {
        occ[`${lv}-${ln}`] = {
          key: `${lv}-${ln}`,
          lane: ln,
          level: lv,
          count: 0,
          pct: 0,
          maxDeep: 0,
        };
      }
    }

    const stgMap = new Map<string, StagingGroup3D>();
    let totalInRack = 0;
    let total25 = 0;
    let total30 = 0;
    let totalStagingPallets = 0;

    for (const p of pallets) {
      if (!p.batch_id) continue;
      if (isStagingRecord(p)) {
        totalStagingPallets += 1;
        const bKey = p.batch_id.toUpperCase();
        const ex = stgMap.get(bKey);
        if (ex) {
          ex.count += 1;
        } else {
          stgMap.set(bKey, {
            batch_id: p.batch_id,
            count: 1,
            status: p.status || 'Release',
            destination: p.destination || '-',
            samplePallet: p,
          });
        }
      } else {
        const ln = String(p.lane).toUpperCase() as LaneId;
        const lv = Number(p.level);
        const dp = Number(p.deep);
        const key = `${lv}-${ln}`;
        if (occ[key]) {
          occ[key].count += 1;
          occ[key].maxDeep = Math.max(occ[key].maxDeep, dp);
          totalInRack += 1;
          if (LANES_25.includes(ln)) total25 += 1;
          else total30 += 1;
        }
      }
    }

    Object.values(occ).forEach((entry) => {
      entry.pct = Math.round((entry.count / MAX_DEEP) * 100);
    });

    return {
      occupancyMap: occ,
      stagingGroups: Array.from(stgMap.values()),
      kpiStats: {
        totalInRack,
        occupancyPct: Math.round((totalInRack / TOTAL_RACK_SLOTS) * 100),
        total25,
        total30,
        totalStagingPallets,
        stagingBatchCount: stgMap.size,
      },
    };
  }, [pallets]);

  // --- VISIBLE PALLETS (ZONE, LEVEL, STATUS, DEST, X-RAY DEPTH SLICE) ---
  const visiblePallets = useMemo(() => {
    return pallets.filter((p) => {
      if (isStagingRecord(p)) return false;
      const ln = String(p.lane).toUpperCase() as LaneId;
      const lvl = Number(p.level);
      const dp = Number(p.deep);
      if (!activeLanes.includes(ln)) return false;
      if (!activeLevels.includes(lvl)) return false;
      if (dp < sliceMinDeep || dp > sliceMaxDeep) return false;
      if (statusFilter !== 'ALL') {
        const isQ = String(p.status).toLowerCase() === 'quarantine';
        if (statusFilter === 'RELEASE' && isQ) return false;
        if (statusFilter === 'QUARANTINE' && !isQ) return false;
      }
      if (destFilter !== 'ALL') {
        if (normalizeDestinationKey(p.destination) !== destFilter) return false;
      }
      return true;
    });
  }, [pallets, activeLanes, activeLevels, sliceMinDeep, sliceMaxDeep, statusFilter, destFilter]);

  const occupiedSlotSet = useMemo(() => {
    const s = new Set<string>();
    visiblePallets.forEach((p) => {
      s.add(`${p.level}-${String(p.lane).toUpperCase()}-${p.deep}`);
    });
    return s;
  }, [visiblePallets]);

  const statusCounts = useMemo(() => {
    let release = 0;
    let quarantine = 0;
    for (const p of visiblePallets) {
      if (String(p.status).toLowerCase() === 'quarantine') quarantine += 1;
      else release += 1;
    }
    return { release, quarantine };
  }, [visiblePallets]);

  // --- SELECTED BATCH SUMMARY (ENTIRE BATCH ACROSS ALL ITS PALLETS) ---
  const selectedBatchInfo = useMemo(() => {
    if (!selectedPallet3D) return null;
    const bUp = selectedPallet3D.batch_id.toUpperCase();
    const matching = pallets.filter((p) => p.batch_id.toUpperCase() === bUp);
    if (matching.length === 0) return null;

    const inStaging = isStagingRecord(matching[0]);
    const deeps = matching
      .map((p) => Number(p.deep))
      .filter((d) => d > 0)
      .sort((a, b) => a - b);
    const lane = String(matching[0].lane).toUpperCase() as LaneId;
    const level = Number(matching[0].level);
    const resolved = resolvePalletInfo(matching[0].batch_id);

    return {
      batch_id: matching[0].batch_id,
      status: String(matching[0].status || 'Quarantine'),
      destination: String(matching[0].destination || '-'),
      isHold: matching.some((p) => Boolean(p.is_hold)),
      holdReason: matching.find((p) => p.hold_reason)?.hold_reason || null,
      palletCount: matching.length,
      inStaging,
      lane: inStaging ? null : lane,
      level: inStaging ? null : level,
      minDeep: deeps.length > 0 ? deeps[0] : 0,
      maxDeep: deeps.length > 0 ? deeps[deeps.length - 1] : 0,
      originKey: inStaging ? 'staging' : `${level}-${lane}`,
      productName: resolved.productName,
      designName: resolved.designName,
    };
  }, [selectedPallet3D, pallets, resolvePalletInfo]);

  // Determine where the Radio Shuttle robot rides (follows live op, selected batch, or busiest active lane)
  const { shuttleLane, shuttleLevel } = useMemo(() => {
    if (activeLiveOp) {
      const parseRackLoc = (rawLoc: string): { lane: LaneId; level: number } | null => {
        const s = String(rawLoc || '').trim().toUpperCase();
        const m1 = s.match(/^([A-E])[- ]?([1-5])$/);
        if (m1) return { lane: m1[1] as LaneId, level: Number(m1[2]) };
        const m2 = s.match(/^([1-5])[- ]?([A-E])$/);
        if (m2) return { lane: m2[2] as LaneId, level: Number(m2[1]) };
        return null;
      };
      const targetParsed =
        parseRackLoc(activeLiveOp.to_loc) || parseRackLoc(activeLiveOp.from_loc);
      if (targetParsed) {
        return { shuttleLane: targetParsed.lane, shuttleLevel: targetParsed.level };
      }
    }
    if (selectedBatchInfo && !selectedBatchInfo.inStaging && selectedBatchInfo.lane && selectedBatchInfo.level) {
      return { shuttleLane: selectedBatchInfo.lane, shuttleLevel: selectedBatchInfo.level };
    }
    if (cameraPreset === 'TUNNEL') {
      return { shuttleLane: tunnelLane, shuttleLevel: tunnelLevel };
    }
    // Otherwise pick the active (lane, level) with pallets, prioritizing Level 1..5
    let bestLane: LaneId = activeLanes[0] || 'C';
    let bestLevel: number = activeLevels[0] || 1;
    let bestCount = -1;
    for (const ln of activeLanes) {
      for (const lv of activeLevels) {
        const c = occupancyMap[`${lv}-${ln}`]?.count ?? 0;
        if (c > bestCount) {
          bestCount = c;
          bestLane = ln;
          bestLevel = lv;
        }
      }
    }
    return { shuttleLane: bestLane, shuttleLevel: bestLevel };
  }, [activeLiveOp, selectedBatchInfo, cameraPreset, tunnelLane, tunnelLevel, activeLanes, activeLevels, occupancyMap]);

  // --- SEARCH ---
  const activeBatchNames = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const p of pallets) {
      const b = p.batch_id.trim();
      if (b && !seen.has(b.toUpperCase())) {
        seen.add(b.toUpperCase());
        list.push(b);
      }
    }
    return list;
  }, [pallets]);

  const threeSearchMatches = useMemo(() => {
    const term = threeSearchQuery.trim().toUpperCase();
    if (!term) return [];
    return activeBatchNames
      .filter((b) => b.toUpperCase().includes(term))
      .slice(0, 25);
  }, [threeSearchQuery, activeBatchNames]);

  const locateBatchIn3D = (batchId: string) => {
    setThreeSearchOpen(false);
    setThreeSearchQuery(batchId);
    setAutoOrbit(false);

    const matching = pallets.filter(
      (p) => p.batch_id.toUpperCase() === batchId.toUpperCase()
    );
    if (matching.length === 0) return;

    const inRack = matching.filter((p) => !isStagingRecord(p));
    if (inRack.length === 0) {
      // Batch is in Staging Area 3D -> fly straight to front Staging bay!
      setHighlightedBatch3D(batchId);
      setSelectedPallet3D(matching[0]);
      setFocusTarget([0.4, 1.2, RACK_LENGTH / 2 + 7.2]);
      triggerPreset('FOCUS');
      return;
    }

    inRack.sort((a, b) => Number(a.deep) - Number(b.deep));
    const midPallet = inRack[Math.floor(inRack.length / 2)];
    const lane = String(midPallet.lane).toUpperCase() as LaneId;
    const level = Number(midPallet.level);
    const deep = Number(midPallet.deep);

    setThreeSuhu('ALL');
    setThreeLevel('ALL');
    setStatusFilter('ALL');
    setDestFilter('ALL');
    setSliceMinDeep(1);
    setSliceMaxDeep(MAX_DEEP);
    setHighlightedBatch3D(batchId);
    setSelectedPallet3D(midPallet);
    setFocusTarget([
      LANE_X_POS[lane] ?? 0,
      getLevelY(level, explodeProgressRef.current),
      getDeepZ(deep),
    ]);
    triggerPreset('FOCUS');
  };

  const handleClickLaneGate = useCallback(
    (lane: LaneId, level?: number) => {
      setTunnelLane(lane);
      setTunnelLevel(level ?? (threeLevel === 'ALL' ? 1 : threeLevel));
      setAutoOrbit(false);
      triggerPreset('TUNNEL');
    },
    [threeLevel, triggerPreset]
  );

  const handleTeleportFromMiniMap = useCallback(
    (lane: LaneId, deep: number) => {
      const targetLevel = threeLevel === 'ALL' ? 2 : threeLevel;
      setAutoOrbit(false);
      setFocusTarget([
        LANE_X_POS[lane] ?? 0,
        getLevelY(targetLevel, explodeProgressRef.current),
        getDeepZ(deep),
      ]);
      triggerPreset('FOCUS');
    },
    [threeLevel, triggerPreset]
  );

  // --- 1-CLICK 3D SNAPSHOT PNG DOWNLOAD ---
  const handleCaptureSnapshot = () => {
    const renderer = glRef.current;
    if (!renderer) {
      onShowToast?.('Gagal Ambil Foto', 'Viewport 3D belum siap.', 'error');
      return;
    }
    try {
      const dataUrl = renderer.domElement.toDataURL('image/png');
      const link = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
      link.download = `RackFlow-3D-${stamp}.png`;
      link.href = dataUrl;
      link.click();
      onShowToast?.('Foto 3D Tersimpan', `Snapshot ${link.download} berhasil diunduh.`, 'ok');
    } catch (err: any) {
      onShowToast?.('Gagal Ekspor PNG', err?.message || 'Tidak dapat menangkap canvas.', 'error');
    }
  };

  // --- LIVE IN-3D QUICK MOVE HANDLER ---
  const handleExecuteMoveFrom3D = (targetKey: string) => {
    if (!selectedBatchInfo || !onMoveBatch) return;
    if (selectedBatchInfo.originKey === targetKey) {
      onShowToast?.('Lokasi Sama', 'Batch sudah berada di lokasi tujuan tersebut.', 'info');
      return;
    }
    onMoveBatch(
      selectedBatchInfo.batch_id,
      selectedBatchInfo.originKey,
      targetKey,
      moveTargetDoor
    );
    setMoveDrawerOpen(false);
    setSelectedPallet3D(null);
    onShowToast?.(
      'Batch Dipindahkan',
      `${selectedBatchInfo.batch_id} (${selectedBatchInfo.palletCount} palet) dipindah ke ${
        targetKey === 'staging' ? 'STAGING' : `Rak ${targetKey.split('-')[1]}-${targetKey.split('-')[0]}`
      }.`,
      'ok'
    );
  };

  const hasActiveXRayOrFilter =
    sliceMinDeep > 1 ||
    sliceMaxDeep < MAX_DEEP ||
    statusFilter !== 'ALL' ||
    destFilter !== 'ALL';

  // HUD Surface Classes (Adapts cleanly between Daylight & Dark Control Room)
  const hudCard = isDark
    ? 'border-[#334155] bg-[#111A24]/92 text-[#E2E8F0]'
    : 'border-[#E4E7EC] bg-white/95 text-[#101828]';
  const hudDivider = isDark ? 'border-[#253244]' : 'border-[#E4E7EC]';
  const hudBtnIdle = isDark
    ? 'text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white'
    : 'text-[#344054] hover:bg-[#F2F4F7]';
  const hudBtnActiveGreen = isDark
    ? 'bg-[#25D366]/20 text-[#4ADE80] ring-1 ring-[#25D366]'
    : 'bg-[#ECFDF3] text-[#166534] ring-1 ring-[#A6F4C5]';
  const hudBtnActiveSolid = isDark
    ? 'bg-[#38BDF8] text-[#0B1118]'
    : 'bg-[#101828] text-white';

  return (
    <main
      className={`relative flex h-full w-full flex-col overflow-hidden transition-colors duration-300 ${
        isDark ? 'bg-[#0B1118]' : 'bg-[#F0F4F2]'
      }`}
    >
      {/* ==================== LIVE ACTIVITY TICKER (3D REALTIME) ==================== */}
      {activeLiveOp && (
        <div className="pointer-events-none absolute top-[58px] left-1/2 z-20 -translate-x-1/2">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#87BD40] bg-[#1F2937]/95 px-3.5 py-1.5 text-[11px] font-bold text-white shadow-lg">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#87BD40]" />
            <span className="rounded bg-[#87BD40] px-1.5 py-0.5 text-[9.5px] font-black text-[#111827] uppercase">
              {activeLiveOp.event_type}
            </span>
            <span className="font-mono font-black text-[#FDE047]">
              {activeLiveOp.batch_id}
            </span>
            <span className="text-gray-200">
              {activeLiveOp.from_loc} -&gt; {activeLiveOp.to_loc} ({activeLiveOp.qty_pallets} plt)
            </span>
            <span className="hidden text-gray-400 sm:inline">
              oleh {activeLiveOp.operator_name}
            </span>
          </div>
        </div>
      )}

      {/* ==================== TOP FLOATING HUD BAR ==================== */}
      <div className="pointer-events-none absolute top-2.5 right-3 left-3 z-20 flex flex-wrap items-start justify-between gap-2">
        {/* TOP-LEFT: Suhu, Level, & Kamera */}
        <div
          className={`pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border p-1 shadow-sm ${hudCard}`}
        >
          {/* Zona Suhu (25 Kiri, 30 Kanan) */}
          <div className={`flex items-center gap-0.5 border-r pr-1.5 ${hudDivider}`}>
            {(
              [
                { id: 'ALL', label: 'Semua' },
                { id: '25', label: '25C' },
                { id: '30', label: '30C' },
              ] as const
            ).map((z) => (
              <button
                key={z.id}
                type="button"
                aria-pressed={threeSuhu === z.id}
                onClick={() => setThreeSuhu(z.id)}
                className={`min-h-[30px] rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                  threeSuhu === z.id ? hudBtnActiveGreen : hudBtnIdle
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          {/* Filter Level */}
          <div className={`flex items-center gap-0.5 border-r pr-1.5 ${hudDivider}`}>
            <button
              type="button"
              aria-pressed={threeLevel === 'ALL'}
              onClick={() => setThreeLevel('ALL')}
              className={`min-h-[30px] rounded-lg px-2 py-1 text-[11px] font-bold ${
                threeLevel === 'ALL' ? hudBtnActiveSolid : hudBtnIdle
              }`}
            >
              ALL
            </button>
            {LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                aria-pressed={threeLevel === lv}
                onClick={() => setThreeLevel(lv)}
                className={`min-h-[30px] rounded-lg px-1.5 py-1 text-[11px] font-bold ${
                  threeLevel === lv ? hudBtnActiveGreen : hudBtnIdle
                }`}
              >
                L{lv}
              </button>
            ))}
          </div>

          {/* Preset Kamera: Iso, Depan, Belakang, Atas, Lorong, POV, Tur */}
          <div className="flex flex-wrap items-center gap-0.5">
            {(
              [
                { id: 'ISO', label: 'Iso' },
                { id: 'FRONT', label: 'Depan' },
                { id: 'BACK', label: 'Belakang' },
                { id: 'TOP', label: 'Atas' },
                { id: 'TUNNEL', label: 'Lorong' },
                { id: 'POV', label: 'POV' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                aria-pressed={cameraPreset === cam.id}
                onClick={() => triggerPreset(cam.id)}
                className={`min-h-[30px] rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                  cameraPreset === cam.id ? hudBtnActiveSolid : hudBtnIdle
                }`}
              >
                {cam.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={autoOrbit}
              onClick={() => {
                if (cameraPreset === 'POV') triggerPreset('ISO');
                setAutoOrbit((v) => !v);
              }}
              title="Putaran kamera otomatis sinematik"
              className={`min-h-[30px] rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                autoOrbit ? hudBtnActiveGreen : hudBtnIdle
              }`}
            >
              Tur
            </button>
          </div>
        </div>

        {/* TOP-RIGHT: Live KPI Pill + Siang/Malam + Foto PNG + Kaca Pembesar */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {/* Live Occupancy KPI Pill */}
          <div
            className={`hidden items-center gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-bold shadow-sm lg:flex ${hudCard}`}
          >
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#6E9E31]" />
              <span>
                {kpiStats.totalInRack}/{TOTAL_RACK_SLOTS}
              </span>
              <span className={isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'}>
                ({kpiStats.occupancyPct}%)
              </span>
            </span>
            <span className={isDark ? 'text-[#334155]' : 'text-[#D1D5DB]'}>|</span>
            <span className={isDark ? 'text-[#38BDF8]' : 'text-[#0369A1]'}>
              25C: {kpiStats.total25}
            </span>
            <span className={isDark ? 'text-[#4ADE80]' : 'text-[#4D7C0F]'}>
              30C: {kpiStats.total30}
            </span>
            <span className={isDark ? 'text-[#FDE047]' : 'text-[#92400E]'}>
              Stg: {kpiStats.totalStagingPallets}
            </span>
          </div>

          {/* Toggle Siang / Malam (Control Room) */}
          <button
            type="button"
            aria-pressed={isDark}
            onClick={() =>
              setAtmosphere((a) => (a === 'DAYLIGHT' ? 'DARK_CONTROL' : 'DAYLIGHT'))
            }
            title="Ubah tema pencahayaan: Siang Terang atau Ruang Kontrol Malam"
            className={`flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold shadow-sm transition ${hudCard} ${
              isDark ? 'hover:border-[#38BDF8]' : 'hover:border-[#333333]'
            }`}
          >
            {isDark ? (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-[#FDE047]">
                <path d="M12 4.5V2m0 20v-2.5M4.5 12H2m20 0h-2.5m-2.8-4.7 1.77-1.77M5.53 18.47l1.77-1.77m0-9.4L5.53 5.53m12.94 12.94-1.77-1.77M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z" stroke="#FDE047" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z" />
              </svg>
            )}
            <span>{isDark ? 'Siang' : 'Malam'}</span>
          </button>

          {/* 1-Click Snapshot 3D PNG */}
          <button
            type="button"
            onClick={handleCaptureSnapshot}
            title="Unduh tangkapan layar viewport 3D (.png)"
            className={`flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold shadow-sm transition ${hudCard} ${
              isDark ? 'hover:border-[#38BDF8]' : 'hover:border-[#333333]'
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
              <path d="M9 3 7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9Zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10Zm0-2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
            </svg>
            <span className="hidden sm:inline">Foto</span>
          </button>

          {/* 3D Batch Search: Ringkas Ikon Kaca Pembesar */}
          <div ref={threeSearchWrapRef} className="relative">
            {!threeSearchExpanded ? (
              <button
                type="button"
                aria-label="Cari Batch di 3D"
                title="Cari Batch di 3D"
                onClick={() => {
                  setThreeSearchExpanded(true);
                  setTimeout(() => threeSearchInputRef.current?.focus(), 30);
                }}
                className={`relative flex h-9 w-9 items-center justify-center rounded-xl border shadow-sm transition ${
                  highlightedBatch3D ? hudBtnActiveGreen : hudCard
                }`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                  <path d="M10.5 3a7.5 7.5 0 1 0 4.65 13.38l4.23 4.24a1 1 0 0 0 1.42-1.42l-4.24-4.23A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
                </svg>
                {highlightedBatch3D && (
                  <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-[#6FA032] ring-2 ring-[#FDFDFD]" />
                )}
              </button>
            ) : (
              <div className="w-60 sm:w-68">
                <label htmlFor="three-batch-search" className="sr-only">
                  Cari Batch di 3D
                </label>
                <div
                  className={`flex items-center rounded-xl border-2 px-2.5 py-1.5 shadow-md ${
                    isDark
                      ? 'border-[#38BDF8] bg-[#111A24] text-[#F8FAFC]'
                      : 'border-[#333333] bg-[#FDFDFD] text-[#333333]'
                  }`}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="mr-1.5 h-3.5 w-3.5 shrink-0 fill-current">
                    <path d="M10.5 3a7.5 7.5 0 1 0 4.65 13.38l4.23 4.24a1 1 0 0 0 1.42-1.42l-4.24-4.23A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
                  </svg>
                  <input
                    ref={threeSearchInputRef}
                    id="three-batch-search"
                    type="text"
                    value={threeSearchQuery}
                    onChange={(e) => {
                      setThreeSearchQuery(e.target.value);
                      setThreeSearchOpen(true);
                      if (!e.target.value.trim()) setHighlightedBatch3D(null);
                    }}
                    onFocus={() => setThreeSearchOpen(true)}
                    placeholder="Cari Batch di 3D..."
                    className="w-full bg-transparent text-xs font-bold placeholder-[#6B7280] focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Tutup pencarian batch"
                    onClick={() => {
                      setThreeSearchQuery('');
                      setHighlightedBatch3D(null);
                      setSelectedPallet3D(null);
                      setThreeSearchOpen(false);
                      setThreeSearchExpanded(false);
                    }}
                    className="ml-1 flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold opacity-75 hover:opacity-100"
                  >
                    X
                  </button>
                </div>

                {threeSearchOpen && threeSearchQuery.trim().length > 0 && (
                  <div
                    className={`mt-1 max-h-56 overflow-y-auto rounded-xl border p-1 shadow-md ${hudCard}`}
                  >
                    {threeSearchMatches.length > 0 ? (
                      threeSearchMatches.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            locateBatchIn3D(b);
                            setThreeSearchExpanded(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${hudBtnIdle}`}
                        >
                          <span className="truncate">{b}</span>
                          <span
                            className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              isDark ? 'bg-[#1E293B] text-[#CBD5E1]' : 'bg-[#F3F4F6] text-[#333333]'
                            }`}
                          >
                            {allActiveBatches[b.toUpperCase()] || '-'}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="px-3 py-2 text-xs font-bold opacity-70">
                        Batch tidak ditemukan.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ==================== RIGHT OVERLAY: INSPECTOR PANEL & MINI-MAP RADAR ==================== */}
      <div className="pointer-events-none absolute top-14 right-3 bottom-16 z-20 flex flex-col items-end justify-between gap-2">
        {/* Rich Selected Batch Inspector + Direct 3D Quick Actions */}
        {selectedBatchInfo ? (
          <div
            className={`pointer-events-auto w-72 rounded-xl border-2 p-3 shadow-lg ${
              isDark
                ? 'border-[#38BDF8] bg-[#111A24]/95 text-[#F8FAFC]'
                : 'border-[#333333] bg-[#FDFDFD]/98 text-[#333333]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-black tracking-tight">
                  {selectedBatchInfo.batch_id}
                </div>
                <div
                  className={`truncate text-[11px] font-semibold ${
                    isDark ? 'text-[#94A3B8]' : 'text-[#525252]'
                  }`}
                >
                  {selectedBatchInfo.productName}
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup panel detail batch"
                onClick={() => {
                  setSelectedPallet3D(null);
                  setHighlightedBatch3D(null);
                  setMoveDrawerOpen(false);
                }}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-bold ${hudDivider} ${hudBtnIdle}`}
              >
                X
              </button>
            </div>

            {/* Status & Destination Chips */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {selectedBatchInfo.isHold && (
                <span
                  title={selectedBatchInfo.holdReason || 'Ditahan oleh Admin'}
                  className="rounded bg-[#DC2626] px-2 py-0.5 text-[10px] font-black text-white uppercase"
                >
                  HOLD{selectedBatchInfo.holdReason ? `: ${selectedBatchInfo.holdReason}` : ''}
                </span>
              )}
              <span
                className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                  selectedBatchInfo.status.toLowerCase() === 'quarantine'
                    ? 'bg-[#B84B18] text-white'
                    : 'bg-[#4D7C0F] text-white'
                }`}
              >
                {selectedBatchInfo.status}
              </span>
              <span
                className={`rounded border px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                  isDark
                    ? 'border-[#334155] bg-[#1E293B] text-[#E2E8F0]'
                    : 'border-[#D1D5DB] bg-[#F3F4F6] text-[#333333]'
                }`}
              >
                DC: {selectedBatchInfo.destination}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-[10px] font-extrabold ${
                  isDark ? 'bg-[#1E293B] text-[#38BDF8]' : 'bg-[#EDF5E3] text-[#223F0B]'
                }`}
              >
                {selectedBatchInfo.palletCount} Palet
              </span>
            </div>

            {/* Location & 3D Model Info */}
            <div
              className={`mt-2.5 grid grid-cols-2 gap-1.5 rounded-lg border p-2 text-[11px] ${
                isDark ? 'border-[#253244] bg-[#0B1118]' : 'border-gray-200 bg-[#F8FAFC]'
              }`}
            >
              <div>
                <div className="text-[9px] font-bold uppercase opacity-65">Lokasi</div>
                <div className="font-black">
                  {selectedBatchInfo.inStaging
                    ? 'AREA STAGING'
                    : `Rak ${selectedBatchInfo.lane}-${selectedBatchInfo.level}`}
                </div>
              </div>
              <div>
                <div className="text-[9px] font-bold uppercase opacity-65">
                  {selectedBatchInfo.inStaging ? 'Model 3D' : 'Rentang Deep'}
                </div>
                <div className="truncate font-black">
                  {selectedBatchInfo.inStaging
                    ? selectedBatchInfo.designName
                    : selectedBatchInfo.minDeep === selectedBatchInfo.maxDeep
                    ? `#${selectedBatchInfo.minDeep}`
                    : `#${selectedBatchInfo.minDeep} - #${selectedBatchInfo.maxDeep}`}
                </div>
              </div>
            </div>

            {/* Active Pull Request Status Banner in 3D Inspector */}
            {(() => {
              const req = pullRequests[selectedBatchInfo.batch_id.toUpperCase()];
              if (!req) return null;
              const reqTheme = getPullRequestTheme(req);
              return (
                <div
                  className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[10.5px] font-bold ${reqTheme.rowBorderClass} ${reqTheme.rowBgClass} ${reqTheme.badgeTextClass}`}
                >
                  <div className="flex items-center gap-1 font-bold">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="h-3 w-3 shrink-0"
                      style={{ fill: reqTheme.starFill }}
                    >
                      <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                    </svg>
                    {reqTheme.kind === 'operator'
                      ? `Request Muat (${req.destination || '-'})`
                      : `Request ${req.requester_dept || reqTheme.label}`}
                  </div>
                  <div className="mt-0.5 font-medium">
                    {req.requester_name || req.requested_by} · {req.reason_category || 'Turun Batch'}
                  </div>
                </div>
              );
            })()}

            {/* Direct 3D Operational Quick Actions */}
            <div className="mt-2.5 grid grid-cols-2 gap-1.5">
              {canRequestPullFrom3D && onOpenSpvRequest && !selectedBatchInfo.inStaging && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenSpvRequest({
                      batch_id: selectedBatchInfo.batch_id,
                      product_code: extractProductCode5(selectedBatchInfo.batch_id),
                      rack_location: `Rak ${selectedBatchInfo.lane}-${selectedBatchInfo.level}`,
                      destination: selectedBatchInfo.destination,
                      status: selectedBatchInfo.status,
                    })
                  }
                  className={`col-span-2 flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:brightness-95 ${
                    normalizedRole === 'admin' ? 'bg-[#D97706]' : 'bg-[#2563EB]'
                  }`}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                    <path d="M12 2.5 14.95 8.48 21.55 9.44 16.77 14.1 17.9 20.68 12 17.57 6.1 20.68 7.23 14.1 2.45 9.44 9.05 8.48 12 2.5Z" />
                  </svg>
                  {pullRequests[selectedBatchInfo.batch_id.toUpperCase()]
                    ? 'Lihat / Kelola Request Turun'
                    : 'Request Turun Batch'}
                </button>
              )}
              {onMoveBatch && (
                <button
                  type="button"
                  onClick={() => setMoveDrawerOpen((v) => !v)}
                  className={`min-h-[32px] rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                    moveDrawerOpen ? hudBtnActiveSolid : hudBtnActiveGreen
                  }`}
                >
                  Pindah Batch
                </button>
              )}
              {onCompactLane &&
                !selectedBatchInfo.inStaging &&
                selectedBatchInfo.lane &&
                selectedBatchInfo.level && (
                  <button
                    type="button"
                    onClick={() => {
                      onCompactLane(selectedBatchInfo.level!, selectedBatchInfo.lane!);
                      onShowToast?.(
                        'Lorong Dipadatkan',
                        `Rak ${selectedBatchInfo.lane}-${selectedBatchInfo.level} dirapatkan live.`,
                        'ok'
                      );
                    }}
                    className={`min-h-[32px] rounded-lg border px-2 py-1 text-[11px] font-bold transition ${hudDivider} ${hudBtnIdle}`}
                  >
                    Padatkan {selectedBatchInfo.lane}-{selectedBatchInfo.level}
                  </button>
                )}
              {onJumpToEye && (
                <button
                  type="button"
                  onClick={() => onJumpToEye(selectedBatchInfo.batch_id)}
                  className={`min-h-[32px] rounded-lg border px-2 py-1 text-[11px] font-bold transition ${hudDivider} ${hudBtnIdle}`}
                >
                  Buka di EYE
                </button>
              )}
              {onSendBatchToChat && (
                <button
                  type="button"
                  onClick={() => onSendBatchToChat(selectedBatchInfo.batch_id)}
                  className={`min-h-[32px] rounded-lg border px-2 py-1 text-[11px] font-bold transition ${hudDivider} ${hudBtnIdle}`}
                >
                  Tag ke CHAT
                </button>
              )}
            </div>

            {/* Inline Move Target Picker (0ms Live Move Inside 3D) */}
            {moveDrawerOpen && onMoveBatch && (
              <div
                className={`mt-2.5 rounded-lg border p-2 text-[11px] ${
                  isDark ? 'border-[#334155] bg-[#0B1118]' : 'border-[#D1D5DB] bg-[#F8FAFC]'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-black uppercase">Tujuan Pindah</span>
                  {!selectedBatchInfo.inStaging && (
                    <button
                      type="button"
                      onClick={() => handleExecuteMoveFrom3D('staging')}
                      className="rounded bg-[#EAB308] px-2 py-0.5 text-[10px] font-black text-[#111827] hover:brightness-105"
                    >
                      Ke Staging
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  <select
                    aria-label="Pilih Lane tujuan"
                    value={moveTargetLane}
                    onChange={(e) => setMoveTargetLane(e.target.value as LaneId)}
                    className={`h-7 rounded border px-1 text-[11px] font-bold ${
                      isDark
                        ? 'border-[#334155] bg-[#1E293B] text-white'
                        : 'border-[#D1D5DB] bg-white text-[#333333]'
                    }`}
                  >
                    {ALL_LANES.map((ln) => (
                      <option key={ln} value={ln}>
                        Lane {ln}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Pilih Level tujuan"
                    value={moveTargetLevel}
                    onChange={(e) => setMoveTargetLevel(Number(e.target.value))}
                    className={`h-7 rounded border px-1 text-[11px] font-bold ${
                      isDark
                        ? 'border-[#334155] bg-[#1E293B] text-white'
                        : 'border-[#D1D5DB] bg-white text-[#333333]'
                    }`}
                  >
                    {LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        Lv {lv}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Pilih Pintu masuk"
                    value={moveTargetDoor}
                    onChange={(e) => setMoveTargetDoor(e.target.value as 'front' | 'back')}
                    className={`h-7 rounded border px-1 text-[11px] font-bold ${
                      isDark
                        ? 'border-[#334155] bg-[#1E293B] text-white'
                        : 'border-[#D1D5DB] bg-white text-[#333333]'
                    }`}
                  >
                    <option value="front">Depan</option>
                    <option value="back">Belakang</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleExecuteMoveFrom3D(`${moveTargetLevel}-${moveTargetLane}`)
                  }
                  className="mt-2 h-8 w-full rounded-lg bg-[#6E9E31] text-[11px] font-black text-white uppercase hover:brightness-105"
                >
                  Pindah ke {moveTargetLane}-{moveTargetLevel}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div />
        )}

        {/* Interactive 2D Radar Mini-Map */}
        {showMiniMap && (
          <div className="hidden md:block">
            <MiniMap2D
              pallets={pallets}
              activeLevel={threeLevel}
              colorMode={colorMode}
              atmosphere={atmosphere}
              highlightedBatch3D={highlightedBatch3D}
              selectedBatchId={selectedBatchInfo?.batch_id || null}
              cameraTelemetry={cameraTelemetry}
              sliceMinDeep={sliceMinDeep}
              sliceMaxDeep={sliceMaxDeep}
              onTeleport={handleTeleportFromMiniMap}
            />
          </div>
        )}
      </div>

      {/* ==================== POV / TUNNEL CONTEXTUAL HINT ==================== */}
      {cameraPreset === 'POV' && (
        <div
          className={`pointer-events-none absolute top-16 left-1/2 z-20 -translate-x-1/2 rounded-xl border px-3.5 py-1.5 text-[11px] font-bold shadow-md ${hudCard}`}
        >
          Mode Forklift POV: gunakan tombol W/A/S/D atau Panah untuk bergerak, Q/E naik-turun, Esc untuk keluar.
        </div>
      )}

      {cameraPreset === 'TUNNEL' && (
        <div
          className={`pointer-events-auto absolute top-16 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold shadow-md ${hudCard}`}
        >
          <span>Lorong:</span>
          {ALL_LANES.map((ln) => (
            <button
              key={`tn-${ln}`}
              type="button"
              onClick={() => handleClickLaneGate(ln, tunnelLevel)}
              className={`h-6 w-6 rounded-md text-[11px] font-black ${
                tunnelLane === ln ? hudBtnActiveGreen : hudBtnIdle
              }`}
            >
              {ln}
            </button>
          ))}
        </div>
      )}

      {/* Empty State Info */}
      {visiblePallets.length === 0 && (
        <div
          className={`pointer-events-none absolute top-24 left-1/2 z-10 -translate-x-1/2 rounded-xl border px-4 py-2 text-xs font-bold shadow-sm ${hudCard}`}
        >
          Belum ada palet pada filter/irisan ini. Ubah filter atau geser X-Ray kedalaman.
        </div>
      )}

      {/* ==================== THREE.JS DIGITAL TWIN CANVAS ==================== */}
      <Canvas
        shadows
        camera={{ position: [16.5, 12.6, 35.5], fov: 40 }}
        gl={{ preserveDrawingBuffer: true, antialias: true }}
        onPointerMissed={() => {
          setSelectedPallet3D(null);
          setMoveDrawerOpen(false);
        }}
        dpr={[1, 2]}
      >
        <CanvasSnapshotBinder
          onBind={(gl) => {
            glRef.current = gl;
          }}
        />
        <ExplodeProgressDriver
          exploded={explodedView}
          progressRef={explodeProgressRef}
        />
        <CameraController
          preset={cameraPreset}
          presetVersion={presetVersion}
          focusTarget={focusTarget}
          tunnelLane={tunnelLane}
          tunnelLevel={tunnelLevel}
          explodeProgressRef={explodeProgressRef}
          controlsRef={controlsRef}
          onTelemetry={setCameraTelemetry}
        />
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.08}
          autoRotate={autoOrbit && cameraPreset !== 'POV'}
          autoRotateSpeed={0.85}
          maxPolarAngle={Math.PI / 2 - 0.02}
          minDistance={2.5}
          maxDistance={76}
        />

        {/* Industrial Warehouse Floor, Racks, Heatmap Gates, Staging 3D, & Radio Shuttle */}
        <WarehouseEnvironment
          atmosphere={atmosphere}
          threeSuhu={threeSuhu}
          activeLanes={activeLanes}
          activeLevels={activeLevels}
          cameraPreset={cameraPreset}
          showHeatmap={showHeatmap}
          showShuttle={showShuttle}
          christmasMode={christmasMode}
          shuttleLane={shuttleLane}
          shuttleLevel={shuttleLevel}
          occupancyMap={occupancyMap}
          stagingGroups={stagingGroups}
          highlightedBatch3D={highlightedBatch3D}
          selectedBatchId={selectedBatchInfo?.batch_id || null}
          explodeProgressRef={explodeProgressRef}
          onClickLaneGate={handleClickLaneGate}
          onSelectStaging={(pal) => setSelectedPallet3D(pal)}
        />

        {/* X-Ray Depth Slice Visual Plane */}
        <XRaySlicePlane3D sliceMinDeep={sliceMinDeep} atmosphere={atmosphere} />

        {/* Full-Batch Connecting Selection Beam */}
        {selectedBatchInfo &&
          !selectedBatchInfo.inStaging &&
          selectedBatchInfo.lane &&
          selectedBatchInfo.level &&
          selectedBatchInfo.minDeep > 0 && (
            <BatchHighlightBeam3D
              lane={selectedBatchInfo.lane}
              level={selectedBatchInfo.level}
              minDeep={selectedBatchInfo.minDeep}
              maxDeep={selectedBatchInfo.maxDeep}
              explodeProgressRef={explodeProgressRef}
            />
          )}

        {/* Empty Slot Wireframes */}
        {showEmptyWireframe &&
          activeLanes.map((lane) =>
            activeLevels.map((lvl) =>
              Array.from({ length: MAX_DEEP }, (_, idx) => idx + 1)
                .filter((deep) => deep >= sliceMinDeep && deep <= sliceMaxDeep)
                .map((deep) => {
                  const slotKey = `${lvl}-${lane}-${deep}`;
                  if (occupiedSlotSet.has(slotKey)) return null;
                  return (
                    <mesh
                      key={`empty-${slotKey}`}
                      position={[
                        LANE_X_POS[lane],
                        getLevelY(lvl, explodedView ? 1 : 0),
                        getDeepZ(deep),
                      ]}
                    >
                      <boxGeometry args={[1.64, 1.24, 1.32]} />
                      <meshBasicMaterial
                        color={isDark ? '#38BDF8' : '#64748B'}
                        wireframe
                        transparent
                        opacity={0.2}
                      />
                    </mesh>
                  );
                })
            )
          )}

        {/* Live Rack Pallets (.GLB Custom Blender or Fallback) */}
        {(() => {
          const rankCounter = new Map<string, number>();
          const sortedVisible = [...visiblePallets].sort((a, b) => {
            const ba = String(a.batch_id).toUpperCase();
            const bb = String(b.batch_id).toUpperCase();
            if (ba !== bb) return ba.localeCompare(bb);
            return Number(a.deep) - Number(b.deep);
          });
          const liveBatchUpper = activeLiveOp?.batch_id
            ? String(activeLiveOp.batch_id).trim().toUpperCase()
            : '';

          return sortedVisible.map((p) => {
            const bUp = String(p.batch_id).toUpperCase();
            const rank = rankCounter.get(bUp) ?? 0;
            rankCounter.set(bUp, rank + 1);
            // Kunci stabil per (batch, urutan palet) agar animasi perpindahan antar rak mulus saat ID berubah
            const stableKey = `${bUp}#${rank}`;
            const isHighlighted =
              !!highlightedBatch3D && bUp === highlightedBatch3D.toUpperCase();
            const isBatchSelected =
              !!selectedBatchInfo && bUp === selectedBatchInfo.batch_id.toUpperCase();
            const isLiveActive = !!liveBatchUpper && bUp === liveBatchUpper;
            const isDimmed =
              (!!highlightedBatch3D && !isHighlighted) ||
              (!!selectedBatchInfo && !isBatchSelected);

            const { modelUrl } = resolvePalletInfo(p.batch_id);

            return (
              <PalletSlotNode
                key={stableKey}
                pallet={p}
                modelUrl={modelUrl}
                colorMode={colorMode}
                atmosphere={atmosphere}
                isHighlighted={isHighlighted}
                isDimmed={isDimmed}
                isBatchSelected={isBatchSelected}
                isLiveActive={isLiveActive}
                explodeProgressRef={explodeProgressRef}
                onSelect={(pal) => {
                  setSelectedPallet3D(pal);
                  setMoveDrawerOpen(false);
                }}
                onHover={(pal) => setHoveredPallet3D(pal)}
              />
            );
          });
        })()}
      </Canvas>

      {/* ==================== X-RAY & FILTER POPOVER PANEL ==================== */}
      {xrayPanelOpen && (
        <div
          className={`pointer-events-auto absolute bottom-16 left-1/2 z-30 w-[calc(100%-24px)] max-w-[540px] -translate-x-1/2 rounded-2xl border p-3 shadow-xl ${hudCard}`}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-black tracking-wide uppercase">
              X-Ray Irisan Kedalaman & Filter Analitik
            </span>
            <div className="flex items-center gap-1.5">
              {hasActiveXRayOrFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSliceMinDeep(1);
                    setSliceMaxDeep(MAX_DEEP);
                    setStatusFilter('ALL');
                    setDestFilter('ALL');
                  }}
                  className="rounded-md bg-[#B84B18] px-2 py-0.5 text-[10px] font-bold text-white"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                aria-label="Tutup panel X-Ray"
                onClick={() => setXrayPanelOpen(false)}
                className={`flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${hudBtnIdle}`}
              >
                X
              </button>
            </div>
          </div>

          {/* Dual Depth Slice Sliders */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] font-bold">
                <span>Potong Dari Depan</span>
                <span>Deep #{sliceMinDeep}</span>
              </div>
              <input
                type="range"
                aria-label="Potong kedalaman mulai dari Deep"
                min={1}
                max={sliceMaxDeep}
                value={sliceMinDeep}
                onChange={(e) => setSliceMinDeep(Number(e.target.value))}
                className="w-full accent-[#6E9E31]"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] font-bold">
                <span>Batas Belakang</span>
                <span>Deep #{sliceMaxDeep}</span>
              </div>
              <input
                type="range"
                aria-label="Batas kedalaman sampai Deep"
                min={sliceMinDeep}
                max={MAX_DEEP}
                value={sliceMaxDeep}
                onChange={(e) => setSliceMaxDeep(Number(e.target.value))}
                className="w-full accent-[#6E9E31]"
              />
            </div>
          </div>

          {/* Quick Slice Presets + Status & Destination Filters */}
          <div className={`mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2 ${hudDivider}`}>
            <span className="text-[10px] font-bold uppercase opacity-70">Status:</span>
            {(['ALL', 'RELEASE', 'QUARANTINE'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                  statusFilter === st ? hudBtnActiveGreen : hudBtnIdle
                }`}
              >
                {st === 'ALL' ? 'Semua' : st === 'RELEASE' ? 'Release' : 'Quarantine'}
              </button>
            ))}

            <span className="ml-1 text-[10px] font-bold uppercase opacity-70">DC:</span>
            {(['ALL', 'DC1', 'DC2', 'DC3', 'DD', 'STUFFING'] as const).map((dc) => (
              <button
                key={dc}
                type="button"
                onClick={() => setDestFilter(dc)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                  destFilter === dc ? hudBtnActiveSolid : hudBtnIdle
                }`}
              >
                {dc === 'ALL' ? 'Semua' : dc}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ==================== BOTTOM HUD: LEGEND + DIGITAL TWIN DOCK ==================== */}
      <div className="pointer-events-none absolute right-3 bottom-2.5 left-3 z-20 flex flex-wrap items-end justify-between gap-2">
        {/* Bottom-Left: Dynamic Legend (Status vs Destination) */}
        <div
          className={`pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold shadow-sm ${hudCard}`}
        >
          {colorMode === 'DESTINATION' ? (
            <>
              {(['DC1', 'DC2', 'DC3', 'DD', 'STUFFING'] as const).map((dk) => (
                <span key={dk} className="flex items-center gap-1">
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: DEST_HEX_COLORS[dk].hex }}
                  />
                  {dk}
                </span>
              ))}
            </>
          ) : (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#6E9E31]" />
                Release ({statusCounts.release})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#C85A24]" />
                Quarantine ({statusCounts.quarantine})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#EAB308]" />
                Terpilih
              </span>
            </>
          )}
        </div>

        {/* Bottom-Center/Right: Simplified Digital Twin Feature Dock (Progressive Disclosure) */}
        <div className="pointer-events-auto relative flex items-center gap-1">
          {advancedDockOpen && (
            <div
              className={`absolute right-0 bottom-11 z-30 flex w-[270px] flex-col gap-2.5 rounded-2xl border p-3 shadow-xl ${hudCard}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Opsi Tampilan 3D</span>
                <button
                  type="button"
                  aria-label="Tutup opsi tampilan 3D"
                  onClick={() => setAdvancedDockOpen(false)}
                  className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-xs font-bold ${hudBtnIdle}`}
                >
                  X
                </button>
              </div>
              <div>
                <div className="mb-1 text-[10.5px] font-semibold opacity-70">Mode Warna Palet</div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'BASE_AND_LABEL', label: 'Alas+Label' },
                      { id: 'FULL_STATUS', label: 'Status' },
                      { id: 'DESTINATION', label: 'DC' },
                    ] as const
                  ).map((cm) => (
                    <button
                      key={cm.id}
                      type="button"
                      aria-pressed={colorMode === cm.id}
                      onClick={() => setColorMode(cm.id)}
                      className={`min-h-[30px] cursor-pointer rounded-lg px-2 text-[11px] font-semibold transition ${
                        colorMode === cm.id ? hudBtnActiveSolid : hudBtnIdle
                      }`}
                    >
                      {cm.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10.5px] font-semibold opacity-70">Lapisan Visual</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    aria-pressed={showHeatmap}
                    onClick={() => setShowHeatmap((v) => !v)}
                    className={`min-h-[30px] cursor-pointer rounded-lg px-2 text-[11px] font-semibold transition ${
                      showHeatmap ? hudBtnActiveGreen : hudBtnIdle
                    }`}
                  >
                    Heatmap Rak
                  </button>
                  <button
                    type="button"
                    aria-pressed={showShuttle}
                    onClick={() => setShowShuttle((v) => !v)}
                    className={`min-h-[30px] cursor-pointer rounded-lg px-2 text-[11px] font-semibold transition ${
                      showShuttle ? hudBtnActiveGreen : hudBtnIdle
                    }`}
                  >
                    Robot Shuttle
                  </button>
                  <button
                    type="button"
                    aria-pressed={showEmptyWireframe}
                    onClick={() => setShowEmptyWireframe((v) => !v)}
                    className={`min-h-[30px] cursor-pointer rounded-lg px-2 text-[11px] font-semibold transition ${
                      showEmptyWireframe ? hudBtnActiveGreen : hudBtnIdle
                    }`}
                  >
                    Slot Kosong
                  </button>
                  <button
                    type="button"
                    aria-pressed={showMiniMap}
                    onClick={() => setShowMiniMap((v) => !v)}
                    className={`min-h-[30px] cursor-pointer rounded-lg px-2 text-[11px] font-semibold transition ${
                      showMiniMap ? hudBtnActiveGreen : hudBtnIdle
                    }`}
                  >
                    Mini Radar
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className={`flex flex-wrap items-center gap-1 rounded-xl border p-1 shadow-sm ${hudCard}`}>
            <button
              type="button"
              aria-pressed={xrayPanelOpen || hasActiveXRayOrFilter}
              onClick={() => {
                setAdvancedDockOpen(false);
                setXrayPanelOpen((v) => !v);
              }}
              title="Iris kedalaman lorong (Deep 1-28) & filter status/DC"
              className={`relative min-h-[30px] cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                xrayPanelOpen || hasActiveXRayOrFilter ? hudBtnActiveGreen : hudBtnIdle
              }`}
            >
              Filter &amp; X-Ray
              {hasActiveXRayOrFilter && (
                <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[#EAB308]" />
              )}
            </button>

            <button
              type="button"
              aria-pressed={explodedView}
              onClick={() => setExplodedView((v) => !v)}
              title="Rentangkan jarak antar Level 1 sampai 5 ke atas"
              className={`min-h-[30px] cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                explodedView ? hudBtnActiveGreen : hudBtnIdle
              }`}
            >
              Pecah Level
            </button>

            <button
              type="button"
              aria-expanded={advancedDockOpen}
              onClick={() => {
                setXrayPanelOpen(false);
                setAdvancedDockOpen((v) => !v);
              }}
              className={`min-h-[30px] cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                advancedDockOpen ? hudBtnActiveSolid : hudBtnIdle
              }`}
            >
              Opsi 3D
            </button>
          </div>
        </div>

        {/* Hover Quick Pill when no batch is actively locked */}
        {!selectedBatchInfo && hoveredPallet3D && (
          <div
            className={`pointer-events-none hidden items-center gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-bold shadow-sm xl:flex ${hudCard}`}
          >
            <span className="font-black">{hoveredPallet3D.batch_id}</span>
            <span className="opacity-70">
              {hoveredPallet3D.lane}-{hoveredPallet3D.level} #{hoveredPallet3D.deep}
            </span>
          </div>
        )}
      </div>
    </main>
  );
}
