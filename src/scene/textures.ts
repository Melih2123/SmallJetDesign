import * as THREE from 'three';
import { LiveryId } from '../sim/types';

export interface AircraftTextures {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  hangarFloorMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
}

const LIVERY_PALETTES: Record<
  LiveryId,
  { base: string; panelAlt: string; tape: string; seam: string; stencil: string }
> = {
  'obsidian-ram': {
    base: '#222832',
    panelAlt: '#2a313d',
    tape: '#374151',
    seam: '#11161d',
    stencil: '#64748b',
  },
  'kaan-slate': {
    base: '#4b5563',
    panelAlt: '#5b6675',
    tape: '#6b7280',
    seam: '#2b333f',
    stencil: '#cbd5e1',
  },
  'arctic-ghost': {
    base: '#7a8696',
    panelAlt: '#687485',
    tape: '#94a3b8',
    seam: '#334155',
    stencil: '#1e293b',
  },
};

/**
 * Generates procedural RAM stealth coating textures (albedo, bump, roughness)
 * with sawtooth access panels, edge dielectric tape, and subtle stencil markings.
 */
export function createRamTextures(
  livery: LiveryId,
  maxAnisotropy: number,
): { albedoMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 1024;
  const pal = LIVERY_PALETTES[livery];

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  // Base fill
  actx.fillStyle = pal.base;
  actx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#b0b0b0'; // ~0.69 matte RAM base roughness
  rctx.fillRect(0, 0, size, size);

  // Subtle composite weave / RAM grain
  for (let i = 0; i < 4500; i++) {
    const x = (i * 197) % size;
    const y = (i * 313) % size;
    const alpha = (i % 7) * 0.008 + 0.01;
    actx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    actx.fillRect(x, y, 3, 2);
  }

  // Alternating tonal stealth RAM panels
  const panelRects = [
    [64, 80, 220, 140],
    [320, 80, 260, 180],
    [620, 100, 320, 150],
    [80, 280, 280, 190],
    [400, 300, 240, 210],
    [680, 290, 260, 220],
    [90, 540, 340, 180],
    [470, 560, 210, 200],
    [720, 550, 220, 240],
    [140, 770, 300, 170],
    [490, 790, 390, 160],
  ];

  for (const [x, y, w, h] of panelRects) {
    actx.fillStyle = pal.panelAlt;
    actx.fillRect(x, y, w, h);

    rctx.fillStyle = '#9c9c9c';
    rctx.fillRect(x, y, w, h);

    // Sawtooth edge border tape (stealth signature)
    actx.strokeStyle = pal.tape;
    actx.lineWidth = 4;
    actx.strokeRect(x, y, w, h);

    // Sawtooth teeth along top & bottom edges of panels
    actx.fillStyle = pal.tape;
    bctx.fillStyle = '#a8a8a8';
    for (let sx = x + 12; sx < x + w - 16; sx += 24) {
      actx.beginPath();
      actx.moveTo(sx, y);
      actx.lineTo(sx + 10, y - 8);
      actx.lineTo(sx + 20, y);
      actx.closePath();
      actx.fill();

      bctx.beginPath();
      bctx.moveTo(sx, y);
      bctx.lineTo(sx + 10, y - 8);
      bctx.lineTo(sx + 20, y);
      bctx.closePath();
      bctx.fill();
    }

    // Recessed hairline panel seam
    actx.strokeStyle = pal.seam;
    actx.lineWidth = 1.5;
    actx.strokeRect(x + 2, y + 2, w - 4, h - 4);

    bctx.strokeStyle = '#383838';
    bctx.lineWidth = 2;
    bctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
  }

  // Diagonal radar-absorbent leading-edge tape bands
  actx.strokeStyle = pal.tape;
  actx.lineWidth = 12;
  actx.beginPath();
  actx.moveTo(0, 48);
  actx.lineTo(size, 48);
  actx.moveTo(0, 512);
  actx.lineTo(size, 512);
  actx.stroke();

  // Low-visibility geometric airframe stencil lines
  actx.strokeStyle = pal.stencil;
  actx.globalAlpha = 0.25;
  actx.lineWidth = 2;
  actx.setLineDash([16, 10]);
  actx.strokeRect(48, 250, size - 96, 520);
  actx.setLineDash([]);
  actx.globalAlpha = 1;

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(2, 2);
  albedoMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  roughnessMap.anisotropy = maxAnisotropy;

  return { albedoMap, bumpMap, roughnessMap };
}

/**
 * Generates an aerospace hangar floor deck texture with turntable ring & taxi markings.
 */
export function createHangarFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f1520';
  ctx.fillRect(0, 0, size, size);

  // Expansion joint grid
  ctx.strokeStyle = '#1b2433';
  ctx.lineWidth = 2;
  const step = 128;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Subtle radial calibration rings around turntable center
  const cx = size / 2;
  const cy = size / 2;
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 340, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 2;
  ctx.setLineDash([14, 14]);
  ctx.beginPath();
  ctx.arc(cx, cy, 420, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Centerline nose-gear guide stripe
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, 60);
  ctx.lineTo(cx, size - 60);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates soft radial contact shadow disc texture.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 16, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
