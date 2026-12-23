'use client';

import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Grid } from '@react-three/drei';
import * as THREE from 'three';
import {
  type AtmosphereMode,
  type CameraPreset,
  type InventoryPallet,
  type LaneId,
  type LaneLevelOccupancy,
  type StagingGroup3D,
  type SuhuZone,
  EXPLODE_LEVEL_GAP,
  LANES_25,
  LANE_X_POS,
  LEVEL_HEIGHT,
  RACK_HEIGHT,
  RACK_LENGTH,
  getDeepZ,
  getLevelY,
  getOccupancyColorHex,
} from './types';

// ============================================================================
// CACHED CANVAS TEXTURES (FLOOR DECALS, STAGING STENCIL, SPRITE LABELS)
// ============================================================================

const floorDecalCache = new Map<string, THREE.CanvasTexture>();

function getFloorBadgeTexture(
  text: string,
  bgHex: string,
  borderHex: string,
  textHex: string,
  width = 256,
  height = 96
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const key = `${text}|${bgHex}|${borderHex}|${textHex}|${width}x${height}`;
  const cached = floorDecalCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, width - 8, height - 8);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textHex;
  let fs = Math.round(height * 0.44);
  ctx.font = `900 ${fs}px sans-serif`;
  while (ctx.measureText(text).width > width - 28 && fs > 14) {
    fs -= 2;
    ctx.font = `900 ${fs}px sans-serif`;
  }
  ctx.fillText(text, width / 2, height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  floorDecalCache.set(key, tex);
  return tex;
}

const labelTextureCache = new Map<string, THREE.CanvasTexture>();

export function SpriteLabel3D({
  text,
  subText,
  position,
  bgColor = '#FDFDFD',
  borderColor = '#333333',
  textColor = '#333333',
  scale = [2.8, 0.78, 1],
  depthTest = true,
  onClick,
}: {
  text: string;
  subText?: string;
  position: [number, number, number];
  bgColor?: string;
  borderColor?: string;
  textColor?: string;
  scale?: [number, number, number];
  depthTest?: boolean;
  onClick?: () => void;
}) {
  const aspectKey = `${scale[0].toFixed(2)}x${scale[1].toFixed(2)}`;
  const texture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const key = `${text}|${subText || ''}|${bgColor}|${borderColor}|${textColor}|${aspectKey}`;
    if (labelTextureCache.has(key)) {
      return labelTextureCache.get(key)!;
    }

    const canvasH = subText ? 184 : 128;
    const ratio = Math.max(1.4, scale[0] / Math.max(0.25, scale[1]));
    const canvasW = Math.min(1280, Math.max(320, Math.round(canvasH * ratio)));

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, canvasW, canvasH);

    const pad = 10;
    const w = canvasW - pad * 2;
    const h = canvasH - pad * 2;
    const r = 22;

    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + w - r, pad);
    ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
    ctx.lineTo(pad + w, pad + h - r);
    ctx.quadraticCurveTo(pad + w, pad + h, pad + w - r, pad + h);
    ctx.lineTo(pad + r, pad + h);
    ctx.quadraticCurveTo(pad, pad + h, pad, pad + h - r);
    ctx.lineTo(pad, pad + r);
    ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();

    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;

    const maxTextW = canvasW - 76;

    if (subText) {
      let mainSize = 42;
      ctx.font = `900 ${mainSize}px sans-serif`;
      while (ctx.measureText(text).width > maxTextW && mainSize > 18) {
        mainSize -= 2;
        ctx.font = `900 ${mainSize}px sans-serif`;
      }
      ctx.fillText(text, canvasW / 2, canvasH * 0.36);

      let subSize = 30;
      ctx.font = `700 ${subSize}px sans-serif`;
      while (ctx.measureText(subText).width > maxTextW && subSize > 16) {
        subSize -= 2;
        ctx.font = `700 ${subSize}px sans-serif`;
      }
      ctx.fillStyle = textColor === '#FDFDFD' || textColor === '#F8FAFC' ? '#CBD5E1' : '#4B5563';
      ctx.fillText(subText, canvasW / 2, canvasH * 0.72);
    } else {
      let mainSize = 46;
      ctx.font = `900 ${mainSize}px sans-serif`;
      while (ctx.measureText(text).width > maxTextW && mainSize > 18) {
        mainSize -= 2;
        ctx.font = `900 ${mainSize}px sans-serif`;
      }
      ctx.fillText(text, canvasW / 2, canvasH / 2 + 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    labelTextureCache.set(key, tex);
    return tex;
  }, [text, subText, bgColor, borderColor, textColor, aspectKey, scale]);

  if (!texture) return null;

  return (
    <sprite
      position={position}
      scale={scale}
      renderOrder={depthTest ? 1 : 999}
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation();
              onClick();
            }
          : undefined
      }
      onPointerOver={
        onClick
          ? (e) => {
              e.stopPropagation();
              if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
            }
          : undefined
      }
      onPointerOut={
        onClick
          ? (e) => {
              e.stopPropagation();
              if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
            }
          : undefined
      }
    >
      <spriteMaterial
        map={texture}
        transparent
        depthTest={depthTest}
        depthWrite={false}
      />
    </sprite>
  );
}

// ============================================================================
// ANIMATED EXPLODE DRIVER (0-REACT-RERENDER SMOOTH VERTICAL LEVEL SPREAD)
// ============================================================================

export function ExplodeProgressDriver({
  exploded,
  progressRef,
}: {
  exploded: boolean;
  progressRef: React.MutableRefObject<number>;
}) {
  useFrame((_, delta) => {
    const target = exploded ? 1 : 0;
    const diff = target - progressRef.current;
    if (Math.abs(diff) < 0.001) {
      progressRef.current = target;
      return;
    }
    progressRef.current += diff * Math.min(1, delta * 6.5);
  });
  return null;
}

// ============================================================================
// ANIMATED 3D RADIO SHUTTLE ROBOT (GLIDES UNDER PALLETS ON RACK RAILS)
// ============================================================================

export function RadioShuttle3D({
  lane,
  level,
  maxDeep,
  atmosphere,
  explodeProgressRef,
}: {
  lane: LaneId;
  level: number;
  maxDeep: number;
  atmosphere: AtmosphereMode;
  explodeProgressRef: React.MutableRefObject<number>;
}) {
  const shuttleRef = useRef<THREE.Group>(null);
  const beaconMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const liftPlateRef = useRef<THREE.Mesh>(null);
  const curX = useRef(LANE_X_POS[lane] ?? 0);
  const curY = useRef(getLevelY(level, 0) - 0.63);
  const phaseRef = useRef(0);

  const isDark = atmosphere === 'DARK_CONTROL';

  useFrame(({ clock }, delta) => {
    if (!shuttleRef.current) return;
    const t = clock.getElapsedTime();
    phaseRef.current += delta * 0.42;

    const targetX = LANE_X_POS[lane] ?? 0;
    const targetY = getLevelY(level, explodeProgressRef.current) - 0.64;

    curX.current += (targetX - curX.current) * Math.min(1, delta * 5.5);
    curY.current += (targetY - curY.current) * Math.min(1, delta * 6.0);

    // Patrol smoothly from front gate (Deep 1) to deepest slot + 2
    const patrolEndDeep = Math.min(27, Math.max(10, maxDeep + 1));
    const frontZ = getDeepZ(1);
    const backZ = getDeepZ(patrolEndDeep);
    // Smooth eased sine wave with brief dwell at ends
    const rawWave = (Math.sin(phaseRef.current) + 1) * 0.5;
    const eased = rawWave * rawWave * (3 - 2 * rawWave);
    const zPos = frontZ + (backZ - frontZ) * eased;

    shuttleRef.current.position.set(curX.current, curY.current, zPos);

    // Subtle lift plate breathing at endpoints
    if (liftPlateRef.current) {
      const nearEnd = rawWave < 0.08 || rawWave > 0.92;
      const liftY = nearEnd ? 0.115 : 0.08;
      liftPlateRef.current.position.y += (liftY - liftPlateRef.current.position.y) * Math.min(1, delta * 8);
    }

    // Blinking amber safety beacon
    if (beaconMatRef.current) {
      const pulse = 0.45 + 0.55 * Math.abs(Math.sin(t * 5.2));
      beaconMatRef.current.emissiveIntensity = (isDark ? 2.4 : 1.15) * pulse;
    }
  });

  return (
    <group ref={shuttleRef} position={[LANE_X_POS[lane] ?? 0, getLevelY(level, 0) - 0.64, getDeepZ(1)]}>
      {/* Main Low-Profile Gunmetal Chassis */}
      <mesh castShadow>
        <boxGeometry args={[1.44, 0.13, 1.18]} />
        <meshStandardMaterial color="#1E293B" metalness={0.65} roughness={0.35} />
      </mesh>

      {/* Industrial Lime Side Rails */}
      <mesh position={[-0.74, 0.01, 0]}>
        <boxGeometry args={[0.06, 0.11, 1.14]} />
        <meshStandardMaterial
          color="#87BD40"
          emissive="#4D7C0F"
          emissiveIntensity={isDark ? 0.65 : 0.12}
          roughness={0.35}
        />
      </mesh>
      <mesh position={[0.74, 0.01, 0]}>
        <boxGeometry args={[0.06, 0.11, 1.14]} />
        <meshStandardMaterial
          color="#87BD40"
          emissive="#4D7C0F"
          emissiveIntensity={isDark ? 0.65 : 0.12}
          roughness={0.35}
        />
      </mesh>

      {/* Top Hydraulic Lift Platform */}
      <mesh ref={liftPlateRef} position={[0, 0.08, 0]}>
        <boxGeometry args={[1.24, 0.04, 1.0]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>

      {/* Front & Rear Yellow Safety Bumpers */}
      <mesh position={[0, 0.0, 0.61]}>
        <boxGeometry args={[1.48, 0.09, 0.06]} />
        <meshStandardMaterial color="#EAB308" roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.0, -0.61]}>
        <boxGeometry args={[1.48, 0.09, 0.06]} />
        <meshStandardMaterial color="#EAB308" roughness={0.4} />
      </mesh>

      {/* Front & Rear Glowing LED Headlights */}
      <mesh position={[-0.48, 0.02, 0.645]}>
        <boxGeometry args={[0.22, 0.04, 0.02]} />
        <meshStandardMaterial
          color="#E0F2FE"
          emissive="#38BDF8"
          emissiveIntensity={isDark ? 2.8 : 1.3}
        />
      </mesh>
      <mesh position={[0.48, 0.02, 0.645]}>
        <boxGeometry args={[0.22, 0.04, 0.02]} />
        <meshStandardMaterial
          color="#E0F2FE"
          emissive="#38BDF8"
          emissiveIntensity={isDark ? 2.8 : 1.3}
        />
      </mesh>
      <mesh position={[-0.48, 0.02, -0.645]}>
        <boxGeometry args={[0.22, 0.04, 0.02]} />
        <meshStandardMaterial
          color="#FEF08A"
          emissive="#F59E0B"
          emissiveIntensity={isDark ? 2.4 : 1.0}
        />
      </mesh>
      <mesh position={[0.48, 0.02, -0.645]}>
        <boxGeometry args={[0.22, 0.04, 0.02]} />
        <meshStandardMaterial
          color="#FEF08A"
          emissive="#F59E0B"
          emissiveIntensity={isDark ? 2.4 : 1.0}
        />
      </mesh>

      {/* 4 Steel Rollers Riding on Shuttle Rails */}
      {[
        [-0.78, -0.05, 0.42],
        [0.78, -0.05, 0.42],
        [-0.78, -0.05, -0.42],
        [0.78, -0.05, -0.42],
      ].map(([rx, ry, rz], i) => (
        <mesh key={i} position={[rx, ry, rz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.055, 0.055, 0.08, 12]} />
          <meshStandardMaterial color="#94A3B8" metalness={0.8} roughness={0.25} />
        </mesh>
      ))}

      {/* Corner Blinking Amber Safety Beacon */}
      <mesh position={[0.58, 0.11, 0.46]}>
        <cylinderGeometry args={[0.045, 0.055, 0.09, 12]} />
        <meshStandardMaterial
          ref={beaconMatRef}
          color="#FBBF24"
          emissive="#F59E0B"
          emissiveIntensity={1.5}
        />
      </mesh>
    </group>
  );
}

// ============================================================================
// ANIMATED RACK RAIL & HEATMAP GATE COMPONENT (FOLLOWS EXPLODED LEVEL VIEW)
// ============================================================================

function AnimatedRackLevelRails({
  lane,
  level,
  isSuhu25,
  atmosphere,
  showHeatmap,
  occupancy,
  explodeProgressRef,
  onClickGate,
}: {
  lane: LaneId;
  level: number;
  isSuhu25: boolean;
  atmosphere: AtmosphereMode;
  showHeatmap: boolean;
  occupancy: LaneLevelOccupancy | undefined;
  explodeProgressRef: React.MutableRefObject<number>;
  onClickGate: (lane: LaneId, level: number) => void;
}) {
  const railGroupRef = useRef<THREE.Group>(null);
  const frontZEdge = RACK_LENGTH / 2;
  const isDark = atmosphere === 'DARK_CONTROL';
  const pct = occupancy?.pct ?? 0;
  const count = occupancy?.count ?? 0;
  const heatColor = getOccupancyColorHex(pct);
  const railColor = isSuhu25
    ? isDark
      ? '#0EA5E9'
      : '#0369A1'
    : isDark
    ? '#4ADE80'
    : '#4D7C0F';

  useFrame(() => {
    if (!railGroupRef.current) return;
    railGroupRef.current.position.y =
      getLevelY(level, explodeProgressRef.current) - 0.72;
  });

  const fillBarWidth = Math.max(0.06, (Math.min(100, pct) / 100) * 1.56);

  return (
    <group ref={railGroupRef} position={[0, getLevelY(level, 0) - 0.72, 0]}>
      {/* Left & Right Steel Shuttle Rails */}
      <mesh position={[-0.82, 0, 0]}>
        <boxGeometry args={[0.13, 0.09, RACK_LENGTH]} />
        <meshStandardMaterial
          color={railColor}
          emissive={isDark ? railColor : '#000000'}
          emissiveIntensity={isDark ? 0.45 : 0}
          metalness={0.4}
          roughness={0.42}
        />
      </mesh>
      <mesh position={[0.82, 0, 0]}>
        <boxGeometry args={[0.13, 0.09, RACK_LENGTH]} />
        <meshStandardMaterial
          color={railColor}
          emissive={isDark ? railColor : '#000000'}
          emissiveIntensity={isDark ? 0.45 : 0}
          metalness={0.4}
          roughness={0.42}
        />
      </mesh>

      {/* Cross Tie Bars Front, Mid, Back */}
      {[-RACK_LENGTH / 2 + 0.15, 0, RACK_LENGTH / 2 - 0.15].map((zTie, i) => (
        <mesh key={i} position={[0, -0.04, zTie]}>
          <boxGeometry args={[1.92, 0.07, 0.1]} />
          <meshStandardMaterial
            color={isDark ? '#334155' : '#64748B'}
            metalness={0.5}
            roughness={0.45}
          />
        </mesh>
      ))}

      {/* Occupancy Heatmap Progress Bar at Front Gate */}
      {showHeatmap && (
        <group
          position={[0, 0.03, frontZEdge + 0.08]}
          onClick={(e) => {
            e.stopPropagation();
            onClickGate(lane, level);
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
          }}
        >
          {/* Dark Track */}
          <mesh>
            <boxGeometry args={[1.64, 0.12, 0.06]} />
            <meshStandardMaterial color={isDark ? '#0F172A' : '#1E293B'} roughness={0.5} />
          </mesh>
          {/* Active Fill Bar */}
          {count > 0 && (
            <mesh position={[-0.78 + fillBarWidth / 2, 0, 0.025]}>
              <boxGeometry args={[fillBarWidth, 0.085, 0.03]} />
              <meshStandardMaterial
                color={heatColor}
                emissive={heatColor}
                emissiveIntensity={isDark ? 1.15 : 0.35}
                roughness={0.3}
              />
            </mesh>
          )}
        </group>
      )}
    </group>
  );
}

// ============================================================================
// ANIMATED LEVEL BADGE (FOLLOWS EXPLODED LEVEL VIEW)
// ============================================================================

function AnimatedLevelBadge({
  level,
  frontZEdge,
  atmosphere,
  explodeProgressRef,
}: {
  level: number;
  frontZEdge: number;
  atmosphere: AtmosphereMode;
  explodeProgressRef: React.MutableRefObject<number>;
}) {
  const ref = useRef<THREE.Group>(null);
  const isDark = atmosphere === 'DARK_CONTROL';

  useFrame(() => {
    if (!ref.current) return;
    ref.current.position.y = getLevelY(level, explodeProgressRef.current);
  });

  return (
    <group ref={ref} position={[-7.35, getLevelY(level, 0), frontZEdge]}>
      <SpriteLabel3D
        position={[0, 0, 0]}
        text={`LV ${level}`}
        bgColor={isDark ? '#1E293B' : '#333333'}
        borderColor={isDark ? '#4ADE80' : '#87BD40'}
        textColor="#FDFDFD"
        scale={[1.45, 0.48, 1]}
      />
    </group>
  );
}

// ============================================================================
// REAL 3D STAGING / TRANSIT FLOOR ZONE (IN FRONT OF RACK AISLE)
// ============================================================================

function StagingArea3D({
  stagingGroups,
  atmosphere,
  highlightedBatch3D,
  selectedBatchId,
  onSelectStaging,
}: {
  stagingGroups: StagingGroup3D[];
  atmosphere: AtmosphereMode;
  highlightedBatch3D: string | null;
  selectedBatchId: string | null;
  onSelectStaging: (p: InventoryPallet) => void;
}) {
  const frontZEdge = RACK_LENGTH / 2;
  const stageZ = frontZEdge + 7.2;
  const isDark = atmosphere === 'DARK_CONTROL';

  const stencilTex = useMemo(
    () =>
      getFloorBadgeTexture(
        `AREA STAGING / TRANSIT (${stagingGroups.length} BATCH)`,
        isDark ? '#17202B' : '#FEF9C3',
        '#EAB308',
        isDark ? '#FDE047' : '#713F12',
        512,
        88
      ),
    [stagingGroups.length, isDark]
  );

  const visibleStaging = stagingGroups.slice(0, 6);

  return (
    <group position={[0.4, 0.025, stageZ]}>
      {/* Marked Staging Floor Bay */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[14.2, 4.0]} />
        <meshStandardMaterial
          color={isDark ? '#17212C' : '#FEFCE8'}
          transparent
          opacity={isDark ? 0.85 : 0.72}
          roughness={0.9}
        />
      </mesh>

      {/* Yellow Safety Perimeter Strips */}
      <mesh position={[0, 0.01, -2.0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[14.4, 0.14]} />
        <meshBasicMaterial color="#EAB308" />
      </mesh>
      <mesh position={[0, 0.01, 2.0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[14.4, 0.14]} />
        <meshBasicMaterial color="#EAB308" />
      </mesh>
      <mesh position={[-7.13, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.14, 4.0]} />
        <meshBasicMaterial color="#EAB308" />
      </mesh>
      <mesh position={[7.13, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.14, 4.0]} />
        <meshBasicMaterial color="#EAB308" />
      </mesh>

      {/* Floor Stencil Plaque */}
      {stencilTex && (
        <mesh position={[0, 0.015, 2.55]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[7.2, 1.15]} />
          <meshBasicMaterial map={stencilTex} transparent />
        </mesh>
      )}

      {/* Render Live Staging Pallets on Floor */}
      {visibleStaging.map((grp, idx) => {
        const spacing = 2.15;
        const startX = -((visibleStaging.length - 1) * spacing) / 2;
        const px = startX + idx * spacing;
        const isQ = String(grp.status).toLowerCase() === 'quarantine';
        const isHigh =
          (!!highlightedBatch3D &&
            grp.batch_id.toUpperCase() === highlightedBatch3D.toUpperCase()) ||
          (!!selectedBatchId &&
            grp.batch_id.toUpperCase() === selectedBatchId.toUpperCase());
        const baseColor = isHigh ? '#EAB308' : isQ ? '#C25722' : '#6E9E31';

        return (
          <group
            key={`staging-3d-${grp.batch_id}`}
            position={[px, 0.62, 0]}
            onClick={(e) => {
              e.stopPropagation();
              onSelectStaging(grp.samplePallet);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
            }}
          >
            {/* Pallet Base */}
            <mesh position={[0, -0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.64, 0.2, 1.38]} />
              <meshStandardMaterial
                color={baseColor}
                emissive={isHigh ? '#CA8A04' : baseColor}
                emissiveIntensity={isHigh ? 0.35 : isDark ? 0.22 : 0.05}
                roughness={0.5}
              />
            </mesh>
            {/* Cargo Box */}
            <mesh position={[0, 0.14, 0]} castShadow>
              <boxGeometry args={[1.5, 1.08, 1.24]} />
              <meshStandardMaterial color="#D4A373" roughness={0.62} />
            </mesh>
            {/* Floating Staging Batch Label */}
            <SpriteLabel3D
              position={[0, 1.08, 0]}
              text={grp.batch_id}
              subText={`${grp.count} PLT | ${grp.destination || '-'}`}
              bgColor={isDark ? '#1E293B' : '#FDFDFD'}
              borderColor={baseColor}
              textColor={isDark ? '#F8FAFC' : '#1F2937'}
              scale={[2.6, 0.72, 1]}
            />
          </group>
        );
      })}
    </group>
  );
}

// ============================================================================
// CHRISTMAS 3D TREE & GENTLE 3D SNOW PARTICLES (SINGLE-DRAW-CALL 60 FPS)
// ============================================================================

function ChristmasTree3D({ position }: { position: [number, number, number] }) {
  const starRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    if (starRef.current) {
      starRef.current.rotation.y = clock.getElapsedTime() * 1.1;
    }
  });

  const ornaments: Array<{ pos: [number, number, number]; color: string }> = [
    { pos: [1.15, 1.35, 0.35], color: '#EF4444' },
    { pos: [-1.1, 1.4, 0.45], color: '#FACC15' },
    { pos: [0.35, 1.35, -1.15], color: '#38BDF8' },
    { pos: [-0.5, 1.45, 1.05], color: '#EF4444' },
    { pos: [0.85, 2.35, -0.5], color: '#FACC15' },
    { pos: [-0.88, 2.4, -0.35], color: '#EF4444' },
    { pos: [0.25, 2.45, 0.92], color: '#38BDF8' },
    { pos: [0.62, 3.35, 0.38], color: '#EF4444' },
    { pos: [-0.62, 3.4, 0.3], color: '#FACC15' },
    { pos: [0.0, 3.38, -0.68], color: '#EF4444' },
    { pos: [0.35, 4.25, -0.22], color: '#FACC15' },
    { pos: [-0.32, 4.3, 0.25], color: '#38BDF8' },
  ];

  return (
    <group position={position}>
      {/* Batang Pohon */}
      <mesh position={[0, 0.55, 0]} castShadow>
        <cylinderGeometry args={[0.32, 0.42, 1.1, 10]} />
        <meshStandardMaterial color="#78350F" roughness={0.85} />
      </mesh>
      {/* 4 Lapisan Daun Cemara */}
      <mesh position={[0, 1.6, 0]} castShadow>
        <coneGeometry args={[1.65, 1.7, 12]} />
        <meshStandardMaterial color="#14532D" roughness={0.75} />
      </mesh>
      <mesh position={[0, 2.65, 0]} castShadow>
        <coneGeometry args={[1.32, 1.55, 12]} />
        <meshStandardMaterial color="#166534" roughness={0.75} />
      </mesh>
      <mesh position={[0, 3.6, 0]} castShadow>
        <coneGeometry args={[0.98, 1.35, 12]} />
        <meshStandardMaterial color="#15803D" roughness={0.72} />
      </mesh>
      <mesh position={[0, 4.45, 0]} castShadow>
        <coneGeometry args={[0.62, 1.05, 12]} />
        <meshStandardMaterial color="#16A34A" roughness={0.7} />
      </mesh>
      {/* Bintang Emas Puncak */}
      <mesh ref={starRef} position={[0, 5.15, 0]}>
        <octahedronGeometry args={[0.32, 0]} />
        <meshStandardMaterial
          color="#FACC15"
          emissive="#FACC15"
          emissiveIntensity={1.25}
          metalness={0.4}
          roughness={0.25}
        />
      </mesh>
      {/* Bola Ornamen Berpendar */}
      {ornaments.map((o, idx) => (
        <mesh key={idx} position={o.pos}>
          <sphereGeometry args={[0.13, 10, 10]} />
          <meshStandardMaterial
            color={o.color}
            emissive={o.color}
            emissiveIntensity={0.65}
            roughness={0.25}
            metalness={0.35}
          />
        </mesh>
      ))}
      {/* Kado Natal di Bawah Pohon */}
      <mesh position={[1.15, 0.32, 0.95]} castShadow>
        <boxGeometry args={[0.65, 0.64, 0.65]} />
        <meshStandardMaterial color="#DC2626" roughness={0.5} />
      </mesh>
      <mesh position={[-1.05, 0.25, 0.9]} castShadow>
        <boxGeometry args={[0.55, 0.5, 0.55]} />
        <meshStandardMaterial color="#EAB308" roughness={0.45} />
      </mesh>
      <mesh position={[0.15, 0.24, 1.35]} castShadow>
        <boxGeometry args={[0.6, 0.48, 0.52]} />
        <meshStandardMaterial color="#15803D" roughness={0.5} />
      </mesh>
    </group>
  );
}

function SnowParticles3D({ isDark }: { isDark: boolean }) {
  const pointsRef = useRef<THREE.Points>(null);
  const count = 140;

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random scatter so SSR/render is pure
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin(i * 78.233) * 24634.6345;
      const s3 = Math.sin(i * 39.425) * 19532.3211;
      const rx = s1 - Math.floor(s1);
      const ry = s2 - Math.floor(s2);
      const rz = s3 - Math.floor(s3);
      positions[i * 3] = (rx - 0.5) * 34;
      positions[i * 3 + 1] = 0.5 + ry * 15.5;
      positions[i * 3 + 2] = -24 + rz * 58;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useFrame((_, delta) => {
    if (!pointsRef.current) return;
    const pos = pointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const fallSpeed = 1.65 * delta;
    for (let i = 0; i < count; i++) {
      let y = arr[i * 3 + 1] - fallSpeed;
      if (y < 0.35) y = 16;
      arr[i * 3 + 1] = y;
    }
    pos.needsUpdate = true;
  });

  return (
    <points ref={pointsRef} geometry={geometry}>
      <pointsMaterial
        color={isDark ? '#E0F2FE' : '#FFFFFF'}
        size={0.22}
        transparent
        opacity={isDark ? 0.78 : 0.85}
        sizeAttenuation
        depthWrite={false}
      />
    </points>
  );
}

// ============================================================================
// FULL INDUSTRIAL WAREHOUSE ENVIRONMENT + RACK INFRASTRUCTURE
// ============================================================================

export interface WarehouseEnvironmentProps {
  atmosphere: AtmosphereMode;
  threeSuhu: SuhuZone;
  activeLanes: LaneId[];
  activeLevels: number[];
  cameraPreset: CameraPreset;
  showHeatmap: boolean;
  showShuttle: boolean;
  christmasMode?: boolean;
  shuttleLane: LaneId;
  shuttleLevel: number;
  occupancyMap: Record<string, LaneLevelOccupancy>;
  stagingGroups: StagingGroup3D[];
  highlightedBatch3D: string | null;
  selectedBatchId: string | null;
  explodeProgressRef: React.MutableRefObject<number>;
  onClickLaneGate: (lane: LaneId, level?: number) => void;
  onSelectStaging: (p: InventoryPallet) => void;
}

export default function WarehouseEnvironment({
  atmosphere,
  threeSuhu,
  activeLanes,
  activeLevels,
  cameraPreset,
  showHeatmap,
  showShuttle,
  christmasMode = true,
  shuttleLane,
  shuttleLevel,
  occupancyMap,
  stagingGroups,
  highlightedBatch3D,
  selectedBatchId,
  explodeProgressRef,
  onClickLaneGate,
  onSelectStaging,
}: WarehouseEnvironmentProps) {
  const isDark = atmosphere === 'DARK_CONTROL';
  const frontZEdge = RACK_LENGTH / 2;
  const backZEdge = -RACK_LENGTH / 2;

  // Dynamic rack height when exploded so steel posts visually support all 5 levels
  const postsGroupRef = useRef<THREE.Group>(null);
  const topBeamsRef = useRef<THREE.Group>(null);

  useFrame(() => {
    const scaleY = 1 + (EXPLODE_LEVEL_GAP * 4 * explodeProgressRef.current) / RACK_HEIGHT;
    if (postsGroupRef.current) {
      postsGroupRef.current.scale.y = scaleY;
    }
    if (topBeamsRef.current) {
      topBeamsRef.current.position.y =
        RACK_HEIGHT + EXPLODE_LEVEL_GAP * 4 * explodeProgressRef.current;
    }
  });

  const depthMarkers = useMemo(() => [1, 7, 14, 21, 28], []);
  const shuttleOccupancy = occupancyMap[`${shuttleLevel}-${shuttleLane}`];

  return (
    <>
      <color attach="background" args={[isDark ? '#0B1118' : '#EDF2EF']} />
      <fog attach="fog" args={[isDark ? '#0B1118' : '#EDF2EF', 62, 138]} />

      {/* Lighting Rig: Studio Daylight vs Cyber Control Room */}
      <hemisphereLight
        args={isDark ? ['#38BDF8', '#0F172A', 0.65] : ['#FFFFFF', '#CBD5E1', 1.15]}
      />
      <ambientLight intensity={isDark ? 0.35 : 0.52} />
      <directionalLight
        position={[22, 36, 26]}
        intensity={isDark ? 0.95 : 1.15}
        color={isDark ? '#E2E8F0' : '#FFFFFF'}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0006}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={34}
        shadow-camera-bottom={-30}
        shadow-camera-near={6}
        shadow-camera-far={90}
      />
      <directionalLight
        position={[-20, 22, -26]}
        intensity={isDark ? 0.55 : 0.6}
        color={isDark ? '#60A5FA' : '#F8FAFC'}
      />

      {/* Concrete Epoxy Warehouse Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.4, -0.02, 0]} receiveShadow>
        <planeGeometry args={[140, 140]} />
        <meshStandardMaterial
          color={isDark ? '#111A24' : '#E5EBEE'}
          roughness={isDark ? 0.72 : 0.9}
          metalness={isDark ? 0.15 : 0.02}
        />
      </mesh>

      {/* Depth Reference Grid */}
      <Grid
        position={[0.4, 0.008, 0]}
        args={[72, 72]}
        cellSize={1.56}
        cellThickness={0.45}
        cellColor={isDark ? '#1E293B' : '#CBD5E1'}
        sectionSize={7.8}
        sectionThickness={0.95}
        sectionColor={isDark ? '#334155' : '#94A3B8'}
        fadeDistance={82}
        fadeStrength={1}
      />

      {/* Safety Forklift Aisle Guide Lines (Front + Back Perimeter) */}
      <mesh position={[0.4, 0.014, frontZEdge + 3.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[16.8, 0.16]} />
        <meshBasicMaterial color={isDark ? '#FACC15' : '#D97706'} transparent opacity={0.85} />
      </mesh>
      <mesh position={[0.4, 0.014, backZEdge - 3.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[16.8, 0.16]} />
        <meshBasicMaterial color={isDark ? '#FACC15' : '#D97706'} transparent opacity={0.85} />
      </mesh>
      {/* Center Divider Line between Zona 25C (Left) and Zona 30C (Right) */}
      <mesh position={[-1.05, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.14, RACK_LENGTH + 2.4]} />
        <meshBasicMaterial color={isDark ? '#38BDF8' : '#64748B'} transparent opacity={0.65} />
      </mesh>

      {/* Floor Depth Markers (D1, D7, D14, D21, D28) on Left & Right Outer Aisles */}
      {depthMarkers.map((dp) => {
        const z = getDeepZ(dp);
        const tex = getFloorBadgeTexture(
          `D${dp}`,
          isDark ? '#1E293B' : '#FDFDFD',
          isDark ? '#475569' : '#94A3B8',
          isDark ? '#E2E8F0' : '#334155',
          160,
          84
        );
        if (!tex) return null;
        return (
          <React.Fragment key={`floor-depth-${dp}`}>
            <mesh position={[-7.55, 0.016, z]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[1.45, 0.76]} />
              <meshBasicMaterial map={tex} transparent />
            </mesh>
            <mesh position={[7.9, 0.016, z]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[1.45, 0.76]} />
              <meshBasicMaterial map={tex} transparent />
            </mesh>
          </React.Fragment>
        );
      })}

      {/* Overhead Industrial High-Bay Trusses & LED Light Strips (Hidden in TOP view) */}
      {cameraPreset !== 'TOP' && (
        <group position={[0.4, 16.5, 0]}>
          {[-18, -6, 6, 18].map((zTruss) => (
            <group key={`truss-${zTruss}`} position={[0, 0, zTruss]}>
              <mesh>
                <boxGeometry args={[22, 0.28, 0.24]} />
                <meshStandardMaterial
                  color={isDark ? '#1E293B' : '#CBD5E1'}
                  metalness={0.5}
                  roughness={0.5}
                />
              </mesh>
              {[-6.5, 0, 6.5].map((xLamp) => (
                <mesh key={`lamp-${xLamp}`} position={[xLamp, -0.22, 0]}>
                  <boxGeometry args={[2.2, 0.09, 0.42]} />
                  <meshStandardMaterial
                    color="#FFFFFF"
                    emissive={isDark ? '#7DD3FC' : '#F8FAFC'}
                    emissiveIntensity={isDark ? 1.8 : 0.7}
                  />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      )}

      {/* Pelat Lantai Zona Suhu 25 di KIRI (E, D) */}
      {(threeSuhu === 'ALL' || threeSuhu === '25') && (
        <group position={[-4.08, 0.016, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[5.2, RACK_LENGTH + 1.2]} />
            <meshStandardMaterial
              color={isDark ? '#0C4A6E' : '#BAE6FD'}
              transparent
              opacity={isDark ? 0.34 : 0.42}
            />
          </mesh>
        </group>
      )}

      {/* Pelat Lantai Zona Suhu 30 di KANAN (C, B, A) */}
      {(threeSuhu === 'ALL' || threeSuhu === '30') && (
        <group position={[3.2, 0.016, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[7.6, RACK_LENGTH + 1.2]} />
            <meshStandardMaterial
              color={isDark ? '#14532D' : '#DCFCE7'}
              transparent
              opacity={isDark ? 0.34 : 0.52}
            />
          </mesh>
        </group>
      )}

      {/* Scalable Steel Upright Posts & Bracing */}
      <group ref={postsGroupRef}>
        {activeLanes.map((lane) => {
          const x = LANE_X_POS[lane];
          return (
            <group key={`posts-${lane}`} position={[x, 0, 0]}>
              {[-21.8, -10.9, 0, 10.9, 21.8].map((zPos) => (
                <React.Fragment key={`post-${lane}-${zPos}`}>
                  <mesh position={[-1.02, RACK_HEIGHT / 2, zPos]} castShadow>
                    <boxGeometry args={[0.13, RACK_HEIGHT, 0.13]} />
                    <meshStandardMaterial
                      color={isDark ? '#334155' : '#475569'}
                      metalness={0.5}
                      roughness={0.42}
                    />
                  </mesh>
                  <mesh position={[1.02, RACK_HEIGHT / 2, zPos]} castShadow>
                    <boxGeometry args={[0.13, RACK_HEIGHT, 0.13]} />
                    <meshStandardMaterial
                      color={isDark ? '#334155' : '#475569'}
                      metalness={0.5}
                      roughness={0.42}
                    />
                  </mesh>
                </React.Fragment>
              ))}
            </group>
          );
        })}
      </group>

      {/* Yellow Safety Upright Foot Guards at Front & Back Ends */}
      {activeLanes.map((lane) => {
        const x = LANE_X_POS[lane];
        return (
          <group key={`guards-${lane}`} position={[x, 0, 0]}>
            {[-21.8, 21.8].map((zGuard) => (
              <React.Fragment key={`guard-${lane}-${zGuard}`}>
                <mesh position={[-1.02, 0.38, zGuard]}>
                  <boxGeometry args={[0.21, 0.76, 0.21]} />
                  <meshStandardMaterial color="#EAB308" roughness={0.4} />
                </mesh>
                <mesh position={[1.02, 0.38, zGuard]}>
                  <boxGeometry args={[0.21, 0.76, 0.21]} />
                  <meshStandardMaterial color="#EAB308" roughness={0.4} />
                </mesh>
              </React.Fragment>
            ))}
          </group>
        );
      })}

      {/* Animated Shuttle Rails & Heatmap Gate Bars per (Lane, Level) */}
      {activeLanes.map((lane) => {
        const x = LANE_X_POS[lane];
        const isSuhu25 = LANES_25.includes(lane);
        return (
          <group key={`rails-${lane}`} position={[x, 0, 0]}>
            {activeLevels.map((lvl) => (
              <AnimatedRackLevelRails
                key={`rail-${lane}-${lvl}`}
                lane={lane}
                level={lvl}
                isSuhu25={isSuhu25}
                atmosphere={atmosphere}
                showHeatmap={showHeatmap}
                occupancy={occupancyMap[`${lvl}-${lane}`]}
                explodeProgressRef={explodeProgressRef}
                onClickGate={(ln, lv) => onClickLaneGate(ln, lv)}
              />
            ))}
          </group>
        );
      })}

      {/* Animated Top Gate Badges (Follows Explode Height) */}
      <group ref={topBeamsRef} position={[0, RACK_HEIGHT, 0]}>
        {activeLanes.map((lane) => {
          const x = LANE_X_POS[lane];
          const isSuhu25 = LANES_25.includes(lane);
          // Aggregate lane occupancy across all active levels
          const laneFilled = activeLevels.reduce(
            (acc, lv) => acc + (occupancyMap[`${lv}-${lane}`]?.count ?? 0),
            0
          );
          const laneMax = activeLevels.length * 28;
          const lanePct = laneMax > 0 ? Math.round((laneFilled / laneMax) * 100) : 0;

          return (
            <group key={`top-labels-${lane}`} position={[x, 0, 0]}>
              <SpriteLabel3D
                position={[0, 0.65, frontZEdge]}
                text={`LANE ${lane} (${isSuhu25 ? '25C' : '30C'})`}
                subText={showHeatmap ? `${laneFilled}/${laneMax} (${lanePct}%)` : undefined}
                bgColor={isDark ? '#1E293B' : '#FDFDFD'}
                borderColor={
                  showHeatmap
                    ? getOccupancyColorHex(lanePct)
                    : isSuhu25
                    ? '#0284C7'
                    : '#87BD40'
                }
                textColor={isDark ? '#F8FAFC' : '#333333'}
                scale={showHeatmap ? [2.8, 0.92, 1] : [2.6, 0.68, 1]}
                onClick={() => onClickLaneGate(lane)}
              />
              <SpriteLabel3D
                position={[0, 0.55, backZEdge]}
                text={`BACK ${lane}`}
                bgColor={isDark ? '#1E293B' : '#FDFDFD'}
                borderColor={isSuhu25 ? '#0284C7' : '#87BD40'}
                textColor={isDark ? '#F8FAFC' : '#333333'}
                scale={[2.1, 0.58, 1]}
                onClick={() => onClickLaneGate(lane)}
              />
            </group>
          );
        })}
      </group>

      {/* Level Badges (LV 1 - LV 5) Following Exploded Height */}
      {activeLevels.map((lvl) => (
        <AnimatedLevelBadge
          key={`lvl-badge-${lvl}`}
          level={lvl}
          frontZEdge={frontZEdge}
          atmosphere={atmosphere}
          explodeProgressRef={explodeProgressRef}
        />
      ))}

      {/* Zone Gate Banners: Zona 25C (Left) & Zona 30C (Right) */}
      <SpriteLabel3D
        position={[-4.08, 0.55, frontZEdge + 2.3]}
        text="ZONA 25C (E, D)"
        bgColor={isDark ? '#0C4A6E' : '#FDFDFD'}
        borderColor="#0284C7"
        textColor={isDark ? '#F8FAFC' : '#0C4A6E'}
        scale={[4.6, 0.85, 1]}
      />
      <SpriteLabel3D
        position={[3.2, 0.55, frontZEdge + 2.3]}
        text="ZONA 30C (C, B, A)"
        bgColor={isDark ? '#14532D' : '#FDFDFD'}
        borderColor="#6FA032"
        textColor={isDark ? '#F8FAFC' : '#2E4F12'}
        scale={[5.4, 0.85, 1]}
      />
      <SpriteLabel3D
        position={[0.4, 0.55, backZEdge - 2.3]}
        text="PINTU BELAKANG (DEEP 28): D, E | A, B, C"
        bgColor={isDark ? '#1E293B' : '#333333'}
        borderColor="#6FA032"
        textColor="#FDFDFD"
        scale={[8.2, 0.85, 1]}
      />

      {/* Animated 3D Radio Shuttle Carrier Robot */}
      {showShuttle && activeLanes.includes(shuttleLane) && activeLevels.includes(shuttleLevel) && (
        <RadioShuttle3D
          lane={shuttleLane}
          level={shuttleLevel}
          maxDeep={shuttleOccupancy?.maxDeep ?? 14}
          atmosphere={atmosphere}
          explodeProgressRef={explodeProgressRef}
        />
      )}

      {/* Real 3D Staging / Transit Area in Front Aisle */}
      <StagingArea3D
        stagingGroups={stagingGroups}
        atmosphere={atmosphere}
        highlightedBatch3D={highlightedBatch3D}
        selectedBatchId={selectedBatchId}
        onSelectStaging={onSelectStaging}
      />

      {/* Dekorasi 3D Musim Natal: Pohon Natal Hias + Salju 3D Ringan */}
      {christmasMode && (
        <>
          <ChristmasTree3D position={[-9.8, 0, frontZEdge + 4.8]} />
          <SnowParticles3D isDark={isDark} />
        </>
      )}
    </>
  );
}
