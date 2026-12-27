import * as THREE from 'three';
import {
  AircraftConfig,
  AircraftPartGroupId,
  ControlSurfacesState,
  LiveryId,
  ThermalNodeState,
} from '../sim/types';
import { createRamTextures } from './textures';

/** Assigns a unique Blender-ready node name and modular part group tag to a mesh. */
function tagPart(
  mesh: THREE.Mesh,
  name: string,
  partGroup: AircraftPartGroupId,
  exportRole: 'airframe' | 'hooks' | 'carrier' | 'overlay' = 'airframe',
): THREE.Mesh {
  mesh.name = name;
  mesh.userData.partGroup = partGroup;
  mesh.userData.exportRole = exportRole;
  return mesh;
}

export interface KaanB2Rig {
  root: THREE.Group;
  updateVisuals: (
    config: AircraftConfig,
    surfaces: ControlSurfacesState,
    throttle: number,
    silentGlide: boolean,
    elapsed: number,
    dt: number,
    thermal?: ThermalNodeState,
  ) => void;
  setLivery: (livery: LiveryId) => void;
  dispose: () => void;
}

/**
 * Helper to create a closed lofted BufferGeometry from cross-section stations.
 * Each station is a ring of 3D points with the same vertex count.
 */
function buildLoftedGeometry(rings: THREE.Vector3[][]): THREE.BufferGeometry {
  const numRings = rings.length;
  const ptsPerRing = rings[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < numRings; r++) {
    const v = r / (numRings - 1);
    for (let p = 0; p < ptsPerRing; p++) {
      const pt = rings[r][p];
      positions.push(pt.x, pt.y, pt.z);
      uvs.push(p / (ptsPerRing - 1), v);
    }
  }

  for (let r = 0; r < numRings - 1; r++) {
    for (let p = 0; p < ptsPerRing - 1; p++) {
      const a = r * ptsPerRing + p;
      const b = (r + 1) * ptsPerRing + p;
      const c = (r + 1) * ptsPerRing + (p + 1);
      const d = r * ptsPerRing + (p + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a realistic 23-point closed supercritical flying-wing airfoil cross-section
 * with cosine-bunched rounded leading edge, cambered upper suction deck, reflex aft
 * pressure recovery (for flying-wing pitch stability), and spanwise washout twist.
 */
function makeWingSection(
  x: number,
  zLead: number,
  zTrail: number,
  yCenter: number,
  halfThick: number,
  camber = 0.045,
  reflex = 0.022,
  twistDeg = 0,
): THREE.Vector3[] {
  const chord = Math.max(0.4, zTrail - zLead);
  const steps = 11; // 11 upper + 11 lower + closure = 23 vertices per station
  const twistRad = (twistDeg * Math.PI) / 180;
  const cosT = Math.cos(twistRad);
  const sinT = Math.sin(twistRad);
  const pivotZ = chord * 0.3;

  const thicknessAt = (xc: number): number => {
    // Supercritical NASA-style thickness envelope (full rounded LE, max @ 35% chord, tapered aft)
    const sq = Math.sqrt(Math.max(0, xc));
    return (
      halfThick *
      2.15 *
      (0.32 * sq - 0.14 * xc - 0.24 * xc * xc + 0.16 * xc * xc * xc - 0.095 * xc * xc * xc * xc)
    );
  };

  const camberAt = (xc: number): number => {
    // Forward lift camber + mild aft reflex for tailless B-2 trim stability
    const liftArch = camber * chord * Math.sin(Math.PI * Math.pow(xc, 0.78));
    const aftReflex = -reflex * chord * Math.pow(Math.max(0, xc - 0.58) / 0.42, 2.0);
    return liftArch + aftReflex;
  };

  const pushPt = (xc: number, yLocal: number, out: THREE.Vector3[]) => {
    const zLocal = xc * chord - pivotZ;
    const zRot = zLocal * cosT - yLocal * sinT;
    const yRot = zLocal * sinT + yLocal * cosT;
    out.push(new THREE.Vector3(x, yCenter + yRot, zLead + pivotZ + zRot));
  };

  const ring: THREE.Vector3[] = [];
  // Upper surface: trailing edge -> leading edge (cosine-spaced for smooth LE curvature)
  for (let i = steps; i >= 0; i--) {
    const beta = (i / steps) * Math.PI;
    const xc = 0.5 * (1 - Math.cos(beta));
    const yt = thicknessAt(xc);
    const yc = camberAt(xc);
    pushPt(xc, yc + yt, ring);
  }
  // Lower surface: leading edge -> trailing edge
  for (let i = 1; i <= steps; i++) {
    const beta = (i / steps) * Math.PI;
    const xc = 0.5 * (1 - Math.cos(beta));
    const yt = thicknessAt(xc);
    const yc = camberAt(xc);
    pushPt(xc, yc - yt * 0.86, ring);
  }
  return ring;
}

interface WingStationDef {
  x: number;
  zLead: number;
  zTrail: number;
  y: number;
  thick: number;
  camber: number;
  reflex: number;
  twistDeg: number;
}

function getWingStations(side: 1 | -1, gliderMorph: number): WingStationDef[] {
  const m = THREE.MathUtils.clamp(gliderMorph, 0, 1);
  // Span stretches from sleek 8.6m (KAAN supersonic fighter) out to 19.2m half-span (38.4m B-2 glider)
  const spanScale = 0.44 + m * 0.56;
  const lerxPull = (1 - m) * -1.85; // Aggressive swept LERX root strake in fighter mode
  const s = (raw: number) => raw * spanScale + (1 - spanScale) * 2.35;

  return [
    { x: 1.18 * side, zLead: -4.1 + lerxPull, zTrail: 6.75, y: 0.04, thick: 0.62, camber: 0.04, reflex: 0.015, twistDeg: 2.0 },
    { x: 2.85 * side, zLead: -2.0 + lerxPull * 0.55, zTrail: 7.45 - (1 - m) * 0.45, y: 0.03, thick: 0.5, camber: 0.046, reflex: 0.02, twistDeg: 1.6 },
    { x: s(5.65) * side, zLead: 0.05, zTrail: 5.15, y: 0.04, thick: 0.39, camber: 0.05, reflex: 0.024, twistDeg: 0.9 },
    { x: s(9.15) * side, zLead: 2.32, zTrail: 7.65, y: 0.07, thick: 0.29, camber: 0.048, reflex: 0.024, twistDeg: 0.0 },
    { x: s(13.6) * side, zLead: 5.18, zTrail: 8.62, y: 0.14, thick: 0.2, camber: 0.042, reflex: 0.02, twistDeg: -1.1 },
    { x: s(17.9) * side, zLead: 7.95, zTrail: 10.55, y: 0.26, thick: 0.125, camber: 0.032, reflex: 0.016, twistDeg: -2.0 },
    { x: s(19.2) * side, zLead: 9.05, zTrail: 10.95, y: 0.36, thick: 0.065, camber: 0.02, reflex: 0.01, twistDeg: -2.6 },
  ];
}

/**
 * Creates a real supercritical blended-wing geometry for one side (side = +1 starboard, -1 port)
 * with cranked 33-deg swept leading edge, W-shaped sawtooth trailing edge, and washout twist.
 */
function computeWingVertices(side: 1 | -1, gliderMorph: number): THREE.Vector3[][] {
  const stations = getWingStations(side, gliderMorph);
  const rings = stations.map((s) =>
    makeWingSection(s.x, s.zLead, s.zTrail, s.y, s.thick, s.camber, s.reflex, s.twistDeg),
  );
  // Ensure consistent outward face winding on port vs starboard
  return side === -1 ? rings : rings.map((ring) => [...ring].reverse());
}

/**
 * Builds the complete articulated KAAN-B2 Stealth Glider 3D Group.
 */
export function createKaanB2Model(
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  initialLivery: LiveryId,
): KaanB2Rig {
  const root = new THREE.Group();
  root.name = 'KAAN-B2-Airframe';

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  // 1. Procedural RAM Materials
  let currentTextures = createRamTextures(initialLivery, maxAnisotropy);
  disposableTexs.push(currentTextures.albedoMap, currentTextures.bumpMap, currentTextures.roughnessMap);

  const ramPrimaryMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: currentTextures.albedoMap,
    bumpMap: currentTextures.bumpMap,
    bumpScale: 0.025,
    roughnessMap: currentTextures.roughnessMap,
    roughness: 0.72,
    metalness: 0.22,
  });

  const ramEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x1a202c,
    roughness: 0.52,
    metalness: 0.35,
  });

  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.28,
    metalness: 0.88,
  });

  const darkIntakeMat = new THREE.MeshStandardMaterial({
    color: 0x090c12,
    roughness: 0.9,
    metalness: 0.1,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0xd99b26,
    metalness: 0.32,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    ior: 1.58,
    transmission: isSoftwareGl ? 0 : 0.68,
    thickness: 0.4,
    transparent: true,
    opacity: isSoftwareGl ? 0.58 : 0.92,
    depthWrite: false,
  });

  const bayInteriorMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.48,
    metalness: 0.32,
  });

  const missileBodyMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.35,
    metalness: 0.45,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.88,
    metalness: 0.05,
  });

  const burnerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const burnerCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  disposableMats.push(
    ramPrimaryMat,
    ramEdgeMat,
    titaniumMat,
    darkIntakeMat,
    canopyMat,
    bayInteriorMat,
    missileBodyMat,
    tireMat,
    burnerMat,
    burnerCoreMat,
  );

  // =========================================================================
  // PART 1: KAAN Razor-Chined Supersonic Fuselage & Blended Dorsal Spine
  // =========================================================================
  const fuselageStations: THREE.Vector3[][] = [];
  const fuseSpec = [
    // [z, halfWidth, topY, chineY, bellyY]
    [-11.8, 0.015, -0.02, -0.02, -0.02],
    [-10.6, 0.28, 0.14, 0.0, -0.14],
    [-9.2, 0.62, 0.34, 0.03, -0.28],
    [-7.6, 0.96, 0.56, 0.06, -0.4],
    [-5.8, 1.32, 0.78, 0.08, -0.52],
    [-3.8, 1.68, 0.96, 0.08, -0.6],
    [-1.6, 1.82, 1.0, 0.06, -0.62],
    [1.2, 1.78, 0.95, 0.05, -0.6],
    [4.2, 1.66, 0.84, 0.04, -0.5],
    [6.6, 1.42, 0.6, 0.02, -0.32],
    [7.9, 0.82, 0.28, 0.01, -0.12],
    [9.1, 0.1, 0.05, 0.0, -0.02],
  ];

  for (const [z, hw, topY, chineY, bellyY] of fuseSpec) {
    fuselageStations.push([
      new THREE.Vector3(0, topY, z),
      new THREE.Vector3(hw * 0.52, topY * 0.78, z),
      new THREE.Vector3(hw, chineY, z), // sharp supersonic stealth chine edge!
      new THREE.Vector3(hw * 0.66, bellyY * 0.88, z),
      new THREE.Vector3(0, bellyY, z),
      new THREE.Vector3(-hw * 0.66, bellyY * 0.88, z),
      new THREE.Vector3(-hw, chineY, z),
      new THREE.Vector3(-hw * 0.52, topY * 0.78, z),
      new THREE.Vector3(0, topY, z),
    ]);
  }
  const fuselageGeo = buildLoftedGeometry(fuselageStations);
  disposableGeos.push(fuselageGeo);
  const fuselageMesh = new THREE.Mesh(fuselageGeo, ramPrimaryMat);
  fuselageMesh.castShadow = true;
  fuselageMesh.receiveShadow = true;
  tagPart(fuselageMesh, 'KAAN_Fuselage_Chine_Shell', 'fuselage');
  root.add(fuselageMesh);

  // =========================================================================
  // PART 1B: PHANTOM VLO Ultra-Stealth Airframe Overrides (Tailless Cranked-Kite)
  // =========================================================================
  // 1) Low-profile blended ultra-stealth centerbody shell with razor-flat belly pan
  const vloFuseStations: THREE.Vector3[][] = [];
  const vloSpec = [
    [-11.4, 0.015, 0.01, 0.0, -0.02],
    [-9.6, 0.85, 0.24, 0.04, -0.14],
    [-7.2, 1.95, 0.54, 0.06, -0.26],
    [-4.2, 3.05, 0.82, 0.06, -0.34],
    [-1.0, 3.65, 0.9, 0.05, -0.36],
    [2.4, 3.4, 0.78, 0.04, -0.32],
    [5.6, 2.35, 0.44, 0.02, -0.2],
    [7.8, 0.85, 0.14, 0.01, -0.06],
    [9.0, 0.08, 0.02, 0.0, -0.02],
  ];
  for (const [z, hw, topY, chineY, bellyY] of vloSpec) {
    vloFuseStations.push([
      new THREE.Vector3(0, topY, z),
      new THREE.Vector3(hw * 0.48, topY * 0.82, z),
      new THREE.Vector3(hw, chineY, z),
      new THREE.Vector3(hw * 0.78, bellyY * 0.96, z), // wide flat stealth belly plate
      new THREE.Vector3(0, bellyY, z),
      new THREE.Vector3(-hw * 0.78, bellyY * 0.96, z),
      new THREE.Vector3(-hw, chineY, z),
      new THREE.Vector3(-hw * 0.48, topY * 0.82, z),
      new THREE.Vector3(0, topY, z),
    ]);
  }
  const vloFuselageGeo = buildLoftedGeometry(vloFuseStations);
  const vloFuselageMesh = new THREE.Mesh(vloFuselageGeo, ramPrimaryMat);
  vloFuselageMesh.castShadow = true;
  vloFuselageMesh.receiveShadow = true;
  tagPart(vloFuselageMesh, 'PhantomVLO_Blended_Centerbody', 'fuselage');
  root.add(vloFuselageMesh);

  // 2) Flush Faceted Diamond Stealth Canopy (low specular glint, blended dorsal spine)
  const vloCanopyGroup = new THREE.Group();
  vloCanopyGroup.name = 'PhantomVLO_Flush_Canopy';
  vloCanopyGroup.position.set(0, 0.62, -5.0);
  const vloCanopyGeo = new THREE.CylinderGeometry(0.18, 0.72, 3.8, 6);
  vloCanopyGeo.rotateX(Math.PI / 2);
  vloCanopyGeo.scale(1.02, 0.46, 1.0);
  const vloCanopyMesh = new THREE.Mesh(vloCanopyGeo, canopyMat);
  vloCanopyMesh.renderOrder = 5;
  tagPart(vloCanopyMesh, 'PhantomVLO_Canopy_Glazing', 'cockpit');
  const vloCanopyFrameGeo = new THREE.CylinderGeometry(0.21, 0.78, 3.92, 6, 1, true);
  vloCanopyFrameGeo.rotateX(Math.PI / 2);
  vloCanopyFrameGeo.scale(1.04, 0.42, 1.0);
  const vloCanopyFrame = new THREE.Mesh(vloCanopyFrameGeo, ramEdgeMat);
  vloCanopyFrame.position.y = -0.05;
  tagPart(vloCanopyFrame, 'PhantomVLO_Canopy_Sawtooth_Frame', 'cockpit');
  vloCanopyGroup.add(vloCanopyMesh, vloCanopyFrame);
  root.add(vloCanopyGroup);

  // 3) Dorsal Overwing Shielded Serpentine Intakes (invisible to ground belly SAMs!)
  const vloIntakeMeshes: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const tag = side > 0 ? 'Right' : 'Left';
    const ig = new THREE.Group();
    ig.name = `PhantomVLO_Dorsal_Intake_${tag}`;
    const lipShape = new THREE.Shape();
    lipShape.moveTo(0, 0);
    lipShape.lineTo(1.28, 0);
    lipShape.lineTo(1.02, 0.22);
    lipShape.lineTo(0.24, 0.25);
    lipShape.closePath();
    const lipGeo = new THREE.ExtrudeGeometry(lipShape, {
      depth: 4.3,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    const cowl = new THREE.Mesh(lipGeo, ramPrimaryMat);
    if (side < 0) cowl.scale.x = -1;
    cowl.position.set(side * 0.88, 0.31, -2.55);
    cowl.rotation.y = side * -0.22;
    cowl.castShadow = true;
    tagPart(cowl, `PhantomVLO_Intake_Cowl_${tag}`, 'intakes');

    const slotGeo = new THREE.BoxGeometry(0.88, 0.13, 0.45);
    const slot = new THREE.Mesh(slotGeo, darkIntakeMat);
    slot.position.set(side * 1.4, 0.42, -2.48);
    slot.rotation.y = side * -0.22;
    tagPart(slot, `PhantomVLO_Intake_Throat_${tag}`, 'intakes');

    disposableGeos.push(lipGeo, slotGeo);
    ig.add(cowl, slot);
    vloIntakeMeshes.push(ig);
    root.add(ig);
  }

  // 4) Buried Overwing Rectangular IR-Shielded Trough Exhaust Slots (zero round pipe reflection!)
  const vloEngineMeshes: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const tag = side > 0 ? 'Right' : 'Left';
    const eg = new THREE.Group();
    eg.name = `PhantomVLO_Buried_Exhaust_${tag}`;
    eg.position.set(side * 1.15, 0.38, 4.15);

    const shroudGeo = new THREE.BoxGeometry(1.42, 0.24, 3.2);
    const shroud = new THREE.Mesh(shroudGeo, ramPrimaryMat);
    shroud.position.set(0, 0.1, -0.6);
    shroud.castShadow = true;
    tagPart(shroud, `PhantomVLO_Exhaust_Shroud_${tag}`, 'engines');

    const troughGeo = new THREE.BoxGeometry(1.16, 0.12, 2.25);
    const trough = new THREE.Mesh(troughGeo, ramEdgeMat);
    trough.position.set(0, -0.02, 0.85);
    tagPart(trough, `PhantomVLO_Exhaust_IR_Trough_${tag}`, 'engines');

    const slotExitGeo = new THREE.BoxGeometry(1.06, 0.13, 0.22);
    const slotExit = new THREE.Mesh(slotExitGeo, darkIntakeMat);
    slotExit.position.set(0, 0.06, 0.92);
    tagPart(slotExit, `PhantomVLO_Exhaust_Slot_${tag}`, 'engines');

    disposableGeos.push(shroudGeo, troughGeo, slotExitGeo);
    eg.add(shroud, trough, slotExit);
    vloEngineMeshes.push(eg);
    root.add(eg);
  }

  disposableGeos.push(vloFuselageGeo, vloCanopyGeo, vloCanopyFrameGeo);

  // =========================================================================
  // PART 2: KAAN Gold-Tinted Supersonic Fighter Canopy & Cockpit Interior
  // =========================================================================
  const cockpitGroup = new THREE.Group();
  cockpitGroup.position.set(0, 0.72, -5.2);

  const tubGeo = new THREE.BoxGeometry(0.84, 0.34, 2.9);
  const seatGeo = new THREE.BoxGeometry(0.44, 0.76, 0.4);
  const hudFrameGeo = new THREE.BoxGeometry(0.36, 0.25, 0.03);
  const hudGlassMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  });
  disposableGeos.push(tubGeo, seatGeo, hudFrameGeo);
  disposableMats.push(hudGlassMat);

  const tubMesh = new THREE.Mesh(tubGeo, darkIntakeMat);
  tagPart(tubMesh, 'Cockpit_Interior_Tub', 'cockpit');
  const seatMesh = new THREE.Mesh(seatGeo, ramEdgeMat);
  seatMesh.position.set(0, 0.22, 0.44);
  seatMesh.rotation.x = 0.24;
  tagPart(seatMesh, 'Cockpit_Ejection_Seat', 'cockpit');
  const hudGlass = new THREE.Mesh(hudFrameGeo, hudGlassMat);
  hudGlass.position.set(0, 0.34, -0.84);
  hudGlass.rotation.x = -0.58;
  tagPart(hudGlass, 'Cockpit_HUD_Glass', 'cockpit');
  cockpitGroup.add(tubMesh, seatMesh, hudGlass);

  // Stretched teardrop 5th-gen supersonic canopy
  const canopyGeo = new THREE.SphereGeometry(0.64, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  canopyGeo.scale(0.76, 0.88, 3.1);
  disposableGeos.push(canopyGeo);
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.position.set(0, 0.14, 0.12);
  canopyMesh.renderOrder = 5;
  tagPart(canopyMesh, 'KAAN_Canopy_Glazing', 'cockpit');
  cockpitGroup.add(canopyMesh);

  // Canopy sawtooth RAM bow frame
  const bowGeo = new THREE.TorusGeometry(0.58, 0.042, 8, 24, Math.PI);
  bowGeo.scale(0.84, 0.9, 1);
  disposableGeos.push(bowGeo);
  const bowMesh = new THREE.Mesh(bowGeo, ramEdgeMat);
  bowMesh.position.set(0, 0.16, 0.26);
  tagPart(bowMesh, 'KAAN_Canopy_Bow_Frame', 'cockpit');
  cockpitGroup.add(bowMesh);

  // KAAN IRST forward diamond sensor & Chin EOTS pod
  const irstGeo = new THREE.OctahedronGeometry(0.11, 0);
  irstGeo.scale(0.75, 0.62, 1.45);
  const eotsGeo = new THREE.OctahedronGeometry(0.14, 0);
  eotsGeo.scale(0.85, 0.72, 1.65);
  disposableGeos.push(irstGeo, eotsGeo);

  const irstMesh = new THREE.Mesh(irstGeo, canopyMat);
  irstMesh.position.set(0, 0.8, -7.25);
  tagPart(irstMesh, 'Nose_IRST_Diamond_Sensor', 'cockpit');
  const eotsMesh = new THREE.Mesh(eotsGeo, canopyMat);
  eotsMesh.position.set(0, -0.5, -7.3);
  tagPart(eotsMesh, 'Chin_EOTS_Sensor_Pod', 'cockpit');
  root.add(cockpitGroup, irstMesh, eotsMesh);

  // =========================================================================
  // PART 3: KAAN Twin Blended S-Duct / DSI Intakes
  // =========================================================================
  const kaanIntakeGroups: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const tag = side > 0 ? 'Right' : 'Left';
    const intakeGroup = new THREE.Group();
    intakeGroup.name = `KAAN_DSI_Intake_${tag}`;
    const cowlingShape = new THREE.Shape();
    cowlingShape.moveTo(0, -0.32);
    cowlingShape.lineTo(0.85, -0.26);
    cowlingShape.lineTo(0.95, 0.22);
    cowlingShape.lineTo(0.15, 0.38);
    cowlingShape.lineTo(0, 0.26);
    cowlingShape.closePath();

    const cowlingGeo = new THREE.ExtrudeGeometry(cowlingShape, {
      depth: 3.4,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    disposableGeos.push(cowlingGeo);

    const cowling = new THREE.Mesh(cowlingGeo, ramPrimaryMat);
    cowling.position.set(side > 0 ? 1.1 : -1.1, 0.08, -3.5);
    if (side < 0) cowling.scale.x = -1;
    cowling.rotation.y = side * -0.14;
    cowling.castShadow = true;
    tagPart(cowling, `KAAN_Intake_Cowling_${tag}`, 'intakes');
    intakeGroup.add(cowling);

    // Dark recessed S-duct throat
    const throatGeo = new THREE.BoxGeometry(0.68, 0.44, 0.5);
    disposableGeos.push(throatGeo);
    const throat = new THREE.Mesh(throatGeo, darkIntakeMat);
    throat.position.set(side * 1.52, 0.08, -3.45);
    throat.rotation.y = side * -0.14;
    tagPart(throat, `KAAN_Intake_Throat_${tag}`, 'intakes');
    intakeGroup.add(throat);

    // DSI compression bump
    const dsiGeo = new THREE.SphereGeometry(0.24, 14, 12);
    dsiGeo.scale(0.6, 1.1, 2.2);
    disposableGeos.push(dsiGeo);
    const dsi = new THREE.Mesh(dsiGeo, ramEdgeMat);
    dsi.position.set(side * 1.24, 0.1, -3.55);
    tagPart(dsi, `KAAN_Intake_DSI_Bump_${tag}`, 'intakes');
    intakeGroup.add(dsi);

    kaanIntakeGroups.push(intakeGroup);
    root.add(intakeGroup);
  }

  // =========================================================================
  // PART 4: Morphable KAAN Fighter Delta <-> B-2 Flying-Wing Glider
  // =========================================================================
  let currentMorph = 0.42;
  const rightWingGeo = buildLoftedGeometry(computeWingVertices(1, currentMorph));
  const leftWingGeo = buildLoftedGeometry(computeWingVertices(-1, currentMorph));
  disposableGeos.push(rightWingGeo, leftWingGeo);

  const rightWingMesh = new THREE.Mesh(rightWingGeo, ramPrimaryMat);
  rightWingMesh.castShadow = true;
  rightWingMesh.receiveShadow = true;
  tagPart(rightWingMesh, 'Wing_Supercritical_Right', 'wings');

  const leftWingMesh = new THREE.Mesh(leftWingGeo, ramPrimaryMat);
  leftWingMesh.castShadow = true;
  leftWingMesh.receiveShadow = true;
  tagPart(leftWingMesh, 'Wing_Supercritical_Left', 'wings');

  root.add(rightWingMesh, leftWingMesh);

  // 33° Swept RAM Leading-Edge Nose Cap Trim Strips (conforms along full morphed airfoil LE)
  const buildLeadEdgeStripRings = (side: 1 | -1, morph: number): THREE.Vector3[][] => {
    const stations = getWingStations(side, morph);
    const rings = stations.map((st) => {
      const capD = Math.max(0.18, (st.zTrail - st.zLead) * 0.065);
      const t = Math.max(0.05, st.thick * 0.44);
      const z0 = st.zLead - 0.03;
      return [
        new THREE.Vector3(st.x, st.y, z0),
        new THREE.Vector3(st.x, st.y + t, z0 + capD),
        new THREE.Vector3(st.x, st.y - t * 0.85, z0 + capD),
        new THREE.Vector3(st.x, st.y, z0),
      ];
    });
    return side === -1 ? rings : rings.map((r) => [...r].reverse());
  };
  const rightLeGeo = buildLoftedGeometry(buildLeadEdgeStripRings(1, currentMorph));
  const leftLeGeo = buildLoftedGeometry(buildLeadEdgeStripRings(-1, currentMorph));
  const rightLeMesh = new THREE.Mesh(rightLeGeo, ramEdgeMat);
  tagPart(rightLeMesh, 'LeadingEdge_RAM_Trim_Right', 'leading-edges');
  const leftLeMesh = new THREE.Mesh(leftLeGeo, ramEdgeMat);
  tagPart(leftLeMesh, 'LeadingEdge_RAM_Trim_Left', 'leading-edges');

  // Raked Stealth Wingtip Aero Fences / Winglets (blended canted low-RCS tips)
  const wingletShape = new THREE.Shape();
  wingletShape.moveTo(0, 0);
  wingletShape.lineTo(1.75, 0);
  wingletShape.lineTo(2.15, 0.72);
  wingletShape.lineTo(1.18, 0.72);
  wingletShape.closePath();
  const wingletGeo = new THREE.ExtrudeGeometry(wingletShape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  wingletGeo.rotateY(Math.PI / 2);
  const rightWinglet = new THREE.Mesh(wingletGeo, ramEdgeMat);
  rightWinglet.rotation.z = -0.58;
  rightWinglet.castShadow = true;
  tagPart(rightWinglet, 'Winglet_Stealth_Right', 'winglets');
  const leftWinglet = new THREE.Mesh(wingletGeo, ramEdgeMat);
  leftWinglet.rotation.z = 0.58;
  leftWinglet.castShadow = true;
  tagPart(leftWinglet, 'Winglet_Stealth_Left', 'winglets');

  // Blended wing-root upper aerodynamic LERX fairing seams
  const createRootSeamRib = (side: 1 | -1) => {
    const ribGeo = new THREE.BoxGeometry(0.11, 0.14, 5.4);
    disposableGeos.push(ribGeo);
    const rib = new THREE.Mesh(ribGeo, ramEdgeMat);
    rib.position.set(side * 2.15, 0.34, 1.3);
    rib.rotation.y = side * -0.18;
    tagPart(rib, `WingRoot_LERX_Rib_${side > 0 ? 'Right' : 'Left'}`, 'wings');
    return rib;
  };
  const rightSeamRib = createRootSeamRib(1);
  const leftSeamRib = createRootSeamRib(-1);

  disposableGeos.push(rightLeGeo, leftLeGeo, wingletGeo);
  root.add(rightLeMesh, leftLeMesh, rightWinglet, leftWinglet, rightSeamRib, leftSeamRib);

  // =========================================================================
  // PART 5: Articulated Airfoil-Wedge Elevons, Beaver Tail & Split Drag Rudders
  // =========================================================================
  // Helper builds a real tapered airfoil-wedge flap (thick hinge edge -> sharp trailing edge)
  const createFlapPivot = (
    name: string,
    width: number,
    chord: number,
    mat: THREE.Material,
  ) => {
    const pivot = new THREE.Group();
    const wedgeProfile = new THREE.Shape();
    wedgeProfile.moveTo(0, 0.052);
    wedgeProfile.lineTo(chord, 0.008);
    wedgeProfile.lineTo(chord, -0.008);
    wedgeProfile.lineTo(0, -0.044);
    wedgeProfile.closePath();

    const flapGeo = new THREE.ExtrudeGeometry(wedgeProfile, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 1,
    });
    flapGeo.rotateY(Math.PI / 2);
    flapGeo.translate(-width * 0.5, 0, 0);
    disposableGeos.push(flapGeo);
    const mesh = new THREE.Mesh(flapGeo, mat);
    mesh.castShadow = true;
    tagPart(mesh, name, 'control-surfaces');
    pivot.add(mesh);
    return pivot;
  };

  // Diamond-shaped center beaver tail gusset
  const beaverShape = new THREE.Shape();
  beaverShape.moveTo(-0.85, 0);
  beaverShape.lineTo(0.85, 0);
  beaverShape.lineTo(0, 1.35);
  beaverShape.closePath();
  const beaverGeo = new THREE.ExtrudeGeometry(beaverShape, {
    depth: 0.08,
    bevelEnabled: false,
  });
  beaverGeo.rotateX(Math.PI / 2);
  disposableGeos.push(beaverGeo);
  const centerBeavertail = new THREE.Group();
  centerBeavertail.position.set(0, 0.05, 7.2);
  const beaverMesh = new THREE.Mesh(beaverGeo, ramEdgeMat);
  tagPart(beaverMesh, 'Control_Beavertail_PitchTrim', 'control-surfaces');
  centerBeavertail.add(beaverMesh);

  const rightInboardElevon = createFlapPivot('Control_Elevon_Inboard_Right', 2.6, 0.78, ramEdgeMat);
  const leftInboardElevon = createFlapPivot('Control_Elevon_Inboard_Left', 2.6, 0.78, ramEdgeMat);
  const rightOutboardElevon = createFlapPivot('Control_Elevon_Outboard_Right', 3.3, 0.7, ramEdgeMat);
  const leftOutboardElevon = createFlapPivot('Control_Elevon_Outboard_Left', 3.3, 0.7, ramEdgeMat);

  // Signature B-2 Split Drag Rudders (Upper + Lower airfoil-wedge clamshell petals)
  const createSplitDragRudder = (tag: string) => {
    const anchor = new THREE.Group();
    const petalProfile = (ySign: 1 | -1) => {
      const sh = new THREE.Shape();
      sh.moveTo(0, ySign * 0.036);
      sh.lineTo(0.66, ySign * 0.008);
      sh.lineTo(0.66, 0);
      sh.lineTo(0, 0);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 2.8, bevelEnabled: false });
      g.rotateY(Math.PI / 2);
      g.translate(-1.4, 0, 0);
      disposableGeos.push(g);
      return g;
    };

    const upper = new THREE.Mesh(petalProfile(1), titaniumMat);
    tagPart(upper, `Control_SplitRudder_Upper_${tag}`, 'control-surfaces');
    const lower = new THREE.Mesh(petalProfile(-1), titaniumMat);
    tagPart(lower, `Control_SplitRudder_Lower_${tag}`, 'control-surfaces');
    anchor.add(upper, lower);
    return { anchor, upper, lower };
  };

  const rightSplitRudder = createSplitDragRudder('Right');
  const leftSplitRudder = createSplitDragRudder('Left');

  root.add(
    centerBeavertail,
    rightInboardElevon,
    leftInboardElevon,
    rightOutboardElevon,
    leftOutboardElevon,
    rightSplitRudder.anchor,
    leftSplitRudder.anchor,
  );

  // Helper to place a trailing-edge surface flush along segment (x1,z1)->(x2,z2)
  const alignFlapToSegment = (
    obj: THREE.Object3D,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    y: number,
    baseWidth: number,
    recessZ = -0.36,
  ) => {
    const mx = (x1 + x2) * 0.5;
    const mz = (z1 + z2) * 0.5 + recessZ;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const segLen = Math.hypot(dx, dz);
    obj.position.set(mx, y, mz);
    // Rotate around Y so local +X aligns with (dx, dz)
    obj.rotation.y = -Math.atan2(dz, dx);
    obj.scale.x = Math.max(0.35, (segLen * 0.78) / baseWidth);
  };

  // =========================================================================
  // PART 6: KAAN Retractable Twin Canted Vertical Stabilizers + Aft Horizontal Stabs
  // =========================================================================
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(2.75, 0);
  tailShape.lineTo(3.45, 2.25);
  tailShape.lineTo(2.05, 2.25);
  tailShape.closePath();

  const tailGeo = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.085,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
  });
  tailGeo.rotateY(Math.PI / 2);
  disposableGeos.push(tailGeo);

  const leftTailPivot = new THREE.Group();
  leftTailPivot.position.set(-1.38, 0.46, 3.6);
  const leftTailMesh = new THREE.Mesh(tailGeo, ramPrimaryMat);
  leftTailMesh.castShadow = true;
  tagPart(leftTailMesh, 'Tail_Vertical_Left', 'tails');
  leftTailPivot.add(leftTailMesh);

  const rightTailPivot = new THREE.Group();
  rightTailPivot.position.set(1.38, 0.46, 3.6);
  const rightTailMesh = new THREE.Mesh(tailGeo, ramPrimaryMat);
  rightTailMesh.castShadow = true;
  tagPart(rightTailMesh, 'Tail_Vertical_Right', 'tails');
  rightTailPivot.add(rightTailMesh);

  // Swept diamond horizontal tailplanes (extend in fighter mode, retract flush into B-2 wing)
  const hStabShape = new THREE.Shape();
  hStabShape.moveTo(0, -0.95);
  hStabShape.lineTo(2.45, 0.45);
  hStabShape.lineTo(2.35, 1.45);
  hStabShape.lineTo(0, 0.9);
  hStabShape.closePath();
  const hStabGeo = new THREE.ExtrudeGeometry(hStabShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 1,
  });
  hStabGeo.rotateX(Math.PI / 2);
  disposableGeos.push(hStabGeo);

  const leftHStabPivot = new THREE.Group();
  leftHStabPivot.position.set(-1.35, 0.14, 6.45);
  const leftHStabMesh = new THREE.Mesh(hStabGeo, ramPrimaryMat);
  leftHStabMesh.scale.x = -1;
  leftHStabMesh.castShadow = true;
  tagPart(leftHStabMesh, 'Tail_Horizontal_Left', 'tails');
  leftHStabPivot.add(leftHStabMesh);

  const rightHStabPivot = new THREE.Group();
  rightHStabPivot.position.set(1.35, 0.14, 6.45);
  const rightHStabMesh = new THREE.Mesh(hStabGeo, ramPrimaryMat);
  rightHStabMesh.castShadow = true;
  tagPart(rightHStabMesh, 'Tail_Horizontal_Right', 'tails');
  rightHStabPivot.add(rightHStabMesh);

  root.add(leftTailPivot, rightTailPivot, leftHStabPivot, rightHStabPivot);

  // =========================================================================
  // PART 7: Twin KAAN Sculpted Engine Nacelles, Petalled Nozzles & Afterburners
  // =========================================================================
  const afterburnerCones: THREE.Mesh[] = [];
  const afterburnerCores: THREE.Mesh[] = [];
  const kaanEngineGroups: THREE.Group[] = [];

  for (const side of [-1, 1] as const) {
    const tag = side > 0 ? 'Right' : 'Left';
    const engineGroup = new THREE.Group();
    engineGroup.name = `KAAN_Engine_${tag}`;
    engineGroup.position.set(side * 0.96, 0.24, 5.2);

    // Sculpted twin fighter engine nacelle cowl running forward into centerbody
    const nacelleGeo = new THREE.CylinderGeometry(0.46, 0.56, 5.6, 12);
    nacelleGeo.rotateX(Math.PI / 2);
    nacelleGeo.scale(1.06, 0.72, 1.0);
    disposableGeos.push(nacelleGeo);
    const nacelle = new THREE.Mesh(nacelleGeo, ramPrimaryMat);
    nacelle.position.set(0, 0.14, -1.9);
    nacelle.castShadow = true;
    tagPart(nacelle, `Engine_Nacelle_${tag}`, 'engines');
    engineGroup.add(nacelle);

    // Titanium recessed exhaust heat-shield deck
    const deckGeo = new THREE.BoxGeometry(0.94, 0.14, 2.35);
    disposableGeos.push(deckGeo);
    const deck = new THREE.Mesh(deckGeo, titaniumMat);
    deck.position.set(0, -0.14, 0.95);
    tagPart(deck, `Engine_HeatDeck_${tag}`, 'engines');
    engineGroup.add(deck);

    // Outer metallic nozzle shroud + inner petalled variable exhaust ring
    const shroudGeo = new THREE.CylinderGeometry(0.44, 0.49, 0.85, 14, 1, true);
    shroudGeo.rotateX(Math.PI / 2);
    const nozzleGeo = new THREE.CylinderGeometry(0.36, 0.42, 0.95, 10, 1, true);
    nozzleGeo.rotateX(Math.PI / 2);
    disposableGeos.push(shroudGeo, nozzleGeo);
    const shroud = new THREE.Mesh(shroudGeo, ramEdgeMat);
    shroud.position.set(0, 0.06, 0.3);
    tagPart(shroud, `Engine_Nozzle_Shroud_${tag}`, 'engines');
    const nozzle = new THREE.Mesh(nozzleGeo, titaniumMat);
    nozzle.position.set(0, 0.06, 0.62);
    tagPart(nozzle, `Engine_Nozzle_Petals_${tag}`, 'engines');
    engineGroup.add(shroud, nozzle);

    // Dark turbine core blocker
    const coreCapGeo = new THREE.CircleGeometry(0.35, 12);
    disposableGeos.push(coreCapGeo);
    const coreCap = new THREE.Mesh(coreCapGeo, darkIntakeMat);
    coreCap.position.set(0, 0.06, 0.78);
    tagPart(coreCap, `Engine_Turbine_Blocker_${tag}`, 'engines');
    engineGroup.add(coreCap);
    kaanEngineGroups.push(engineGroup);

    // Outer blue-cyan afterburner plume
    const plumeGeo = new THREE.ConeGeometry(0.34, 3.8, 16, 1, true);
    plumeGeo.rotateX(-Math.PI / 2);
    plumeGeo.translate(0, 0, 1.9);
    const innerCoreGeo = new THREE.ConeGeometry(0.18, 2.2, 12, 1, true);
    innerCoreGeo.rotateX(-Math.PI / 2);
    innerCoreGeo.translate(0, 0, 1.1);
    disposableGeos.push(plumeGeo, innerCoreGeo);

    const plume = new THREE.Mesh(plumeGeo, burnerMat);
    plume.position.set(0, 0.06, 0.92);
    const core = new THREE.Mesh(innerCoreGeo, burnerCoreMat);
    core.position.set(0, 0.06, 0.92);
    engineGroup.add(plume, core);

    afterburnerCones.push(plume);
    afterburnerCores.push(core);
    root.add(engineGroup);
  }

  // =========================================================================
  // PART 8: Internal Ventral Weapons Bay & 4 Stealth Missiles
  // =========================================================================
  const bayGroup = new THREE.Group();
  bayGroup.position.set(0, -0.58, 0.8);

  const bayBoxGeo = new THREE.BoxGeometry(1.55, 0.32, 4.4);
  disposableGeos.push(bayBoxGeo);
  const bayCavity = new THREE.Mesh(bayBoxGeo, bayInteriorMat);
  bayCavity.position.set(0, 0.16, 0);
  tagPart(bayCavity, 'WeaponsBay_Internal_Cavity', 'weapons-bay');
  bayGroup.add(bayCavity);

  // 4 internal stealth missiles inside the bay
  const missileGeo = new THREE.CylinderGeometry(0.085, 0.085, 3.1, 10);
  missileGeo.rotateX(Math.PI / 2);
  const seekerGeo = new THREE.ConeGeometry(0.085, 0.42, 10);
  seekerGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(missileGeo, seekerGeo);

  const missileOffsets = [-0.48, -0.16, 0.16, 0.48];
  missileOffsets.forEach((mx, mIdx) => {
    const mGroup = new THREE.Group();
    mGroup.position.set(mx, 0.06, 0);
    const body = new THREE.Mesh(missileGeo, missileBodyMat);
    tagPart(body, `WeaponsBay_Missile_${mIdx + 1}_Body`, 'weapons-bay');
    const tip = new THREE.Mesh(seekerGeo, ramEdgeMat);
    tip.position.set(0, 0, -1.75);
    tagPart(tip, `WeaponsBay_Missile_${mIdx + 1}_Seeker`, 'weapons-bay');
    mGroup.add(body, tip);
    bayGroup.add(mGroup);
  });

  // Articulated sawtooth bay doors
  const doorGeo = new THREE.BoxGeometry(0.8, 0.05, 4.5);
  disposableGeos.push(doorGeo);

  const leftBayDoorPivot = new THREE.Group();
  leftBayDoorPivot.position.set(-0.8, -0.02, 0);
  const leftDoor = new THREE.Mesh(doorGeo, ramPrimaryMat);
  leftDoor.position.set(0.4, 0, 0);
  tagPart(leftDoor, 'WeaponsBay_Door_Left', 'weapons-bay');
  leftBayDoorPivot.add(leftDoor);

  const rightBayDoorPivot = new THREE.Group();
  rightBayDoorPivot.position.set(0.8, -0.02, 0);
  const rightDoor = new THREE.Mesh(doorGeo, ramPrimaryMat);
  rightDoor.position.set(-0.4, 0, 0);
  tagPart(rightDoor, 'WeaponsBay_Door_Right', 'weapons-bay');
  rightBayDoorPivot.add(rightDoor);

  bayGroup.add(leftBayDoorPivot, rightBayDoorPivot);
  root.add(bayGroup);

  // =========================================================================
  // PART 9: Retractable Tricycle Landing Gear
  // =========================================================================
  const gearGroup = new THREE.Group();
  const strutGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.35, 10);
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.18, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const mainWheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.22, 16);
  mainWheelGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(strutGeo, wheelGeo, mainWheelGeo);

  const createGearLeg = (x: number, z: number, isNose: boolean, label: string) => {
    const leg = new THREE.Group();
    leg.position.set(x, -0.45, z);
    const strut = new THREE.Mesh(strutGeo, titaniumMat);
    strut.position.set(0, -0.65, 0);
    tagPart(strut, `LandingGear_${label}_Strut`, 'landing-gear');
    leg.add(strut);

    if (isNose) {
      const w1 = new THREE.Mesh(wheelGeo, tireMat);
      w1.position.set(-0.14, -1.32, 0);
      tagPart(w1, `LandingGear_${label}_Wheel_L`, 'landing-gear');
      const w2 = new THREE.Mesh(wheelGeo, tireMat);
      w2.position.set(0.14, -1.32, 0);
      tagPart(w2, `LandingGear_${label}_Wheel_R`, 'landing-gear');
      leg.add(w1, w2);
    } else {
      const w1 = new THREE.Mesh(mainWheelGeo, tireMat);
      w1.position.set(-0.18, -1.32, 0);
      tagPart(w1, `LandingGear_${label}_Wheel_L`, 'landing-gear');
      const w2 = new THREE.Mesh(mainWheelGeo, tireMat);
      w2.position.set(0.18, -1.32, 0);
      tagPart(w2, `LandingGear_${label}_Wheel_R`, 'landing-gear');
      leg.add(w1, w2);
    }
    return leg;
  };

  const noseGear = createGearLeg(0, -5.8, true, 'Nose');
  const leftMainGear = createGearLeg(-2.35, 1.4, false, 'Main_Left');
  const rightMainGear = createGearLeg(2.35, 1.4, false, 'Main_Right');
  gearGroup.add(noseGear, leftMainGear, rightMainGear);
  root.add(gearGroup);

  // =========================================================================
  // PART 10: Airflow Vortex Streamlines & RCS Stealth Envelope Overlays
  // =========================================================================
  const airflowGroup = new THREE.Group();
  airflowGroup.visible = false;
  const streamMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
  });
  const vortexMat = new THREE.LineBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.65,
  });
  disposableMats.push(streamMat, vortexMat);

  const streamOffsets = [-16.5, -11.5, -6.5, -2.5, 2.5, 6.5, 11.5, 16.5];
  for (const sx of streamOffsets) {
    const pts: THREE.Vector3[] = [];
    const absX = Math.abs(sx);
    const zStart = -4.5 + absX * 0.72;
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const z = zStart + t * 13.5;
      const y = 0.25 + Math.sin(t * Math.PI) * (absX < 3 ? 0.95 : 0.45);
      pts.push(new THREE.Vector3(sx, y, z));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    disposableGeos.push(geo);
    airflowGroup.add(new THREE.Line(geo, absX > 15 ? vortexMat : streamMat));
  }
  airflowGroup.traverse((o) => {
    o.userData.exportRole = 'overlay';
  });
  root.add(airflowGroup);

  // RCS Radar Deflection Lattice
  const rcsGeo = new THREE.IcosahedronGeometry(12.5, 1);
  rcsGeo.scale(1.55, 0.36, 0.95);
  const rcsWire = new THREE.WireframeGeometry(rcsGeo);
  disposableGeos.push(rcsGeo, rcsWire);
  const rcsMat = new THREE.LineBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.36,
  });
  disposableMats.push(rcsMat);
  const rcsLattice = new THREE.LineSegments(rcsWire, rcsMat);
  rcsLattice.position.set(0, 0.3, 1.5);
  rcsLattice.visible = false;
  rcsLattice.userData.exportRole = 'overlay';
  root.add(rcsLattice);

  // =========================================================================
  // PART 11: Articulated Ventral Capture Hooks (for HAN Secondary Carrier)
  // =========================================================================
  const hooksGroup = new THREE.Group();
  hooksGroup.name = 'HAN_Capture_Hooks';
  const hookArmGeo = new THREE.BoxGeometry(0.11, 0.48, 0.24);
  const hookJawGeo = new THREE.BoxGeometry(0.32, 0.14, 0.34);
  const hookPinGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.38, 10);
  hookPinGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(hookArmGeo, hookJawGeo, hookPinGeo);

  const hookPivots: THREE.Group[] = [];
  [-1.25, 1.85].forEach((hz, hIdx) => {
    const hookAnchor = new THREE.Group();
    hookAnchor.position.set(0, -0.62, hz);
    const pairTag = hIdx === 0 ? 'Fwd' : 'Aft';

    for (const side of [-1, 1] as const) {
      const sideTag = side > 0 ? 'Right' : 'Left';
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.26, 0, 0);
      const arm = new THREE.Mesh(hookArmGeo, titaniumMat);
      arm.position.set(0, -0.22, 0);
      arm.rotation.z = side * 0.18;
      tagPart(arm, `CaptureHook_${pairTag}_Arm_${sideTag}`, 'capture-hooks', 'hooks');

      const jaw = new THREE.Mesh(hookJawGeo, ramEdgeMat);
      jaw.position.set(-side * 0.06, -0.44, 0);
      tagPart(jaw, `CaptureHook_${pairTag}_Jaw_${sideTag}`, 'capture-hooks', 'hooks');

      armPivot.add(arm, jaw);
      hookAnchor.add(armPivot);
      hookPivots.push(armPivot);
    }

    const pin = new THREE.Mesh(hookPinGeo, titaniumMat);
    pin.position.set(0, -0.05, 0);
    tagPart(pin, `CaptureHook_${pairTag}_LockPin`, 'capture-hooks', 'hooks');
    hookAnchor.add(pin);
    hooksGroup.add(hookAnchor);
  });
  root.add(hooksGroup);

  // =========================================================================
  // PART 12: Secondary HAN Carrier Capsule (Pure Fuel Tank + One Single Engine)
  // =========================================================================
  const carrierGroup = new THREE.Group();
  carrierGroup.name = 'HAN_PureFuel_SingleEngine_Carrier';
  carrierGroup.position.set(0, -1.32, 0.35);

  const fuelCoreMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x059669,
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.15,
  });
  const capsuleGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.36,
    clearcoat: 1.0,
    depthWrite: false,
  });
  const carrierFlameMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposableMats.push(fuelCoreMat, capsuleGlassMat, carrierFlameMat);

  // Aerodynamic nose ogive of carrier capsule
  const capNoseGeo = new THREE.ConeGeometry(0.42, 1.35, 18);
  capNoseGeo.rotateX(-Math.PI / 2);
  // Outer pressure capsule shell (sight-glass window into pure fuel core)
  const capShellGeo = new THREE.CylinderGeometry(0.42, 0.42, 3.3, 18, 1, true);
  capShellGeo.rotateX(Math.PI / 2);
  // Inner PURE FUEL core tank
  const capCoreGeo = new THREE.CylinderGeometry(0.31, 0.31, 2.95, 16);
  capCoreGeo.rotateX(Math.PI / 2);
  // Structural titanium frame ribs + dorsal hook catch lugs
  const capRingGeo = new THREE.TorusGeometry(0.43, 0.035, 8, 24);
  const lugGeo = new THREE.BoxGeometry(0.24, 0.28, 0.32);
  // ONE SINGLE AFT ENGINE (shroud + bell nozzle + single flame plume)
  const capEngHousingGeo = new THREE.CylinderGeometry(0.42, 0.35, 0.95, 16);
  capEngHousingGeo.rotateX(Math.PI / 2);
  const capNozzleGeo = new THREE.CylinderGeometry(0.22, 0.32, 0.55, 16, 1, true);
  capNozzleGeo.rotateX(Math.PI / 2);
  const capFlameGeo = new THREE.ConeGeometry(0.26, 2.8, 14, 1, true);
  capFlameGeo.rotateX(-Math.PI / 2);
  capFlameGeo.translate(0, 0, 1.4);

  disposableGeos.push(
    capNoseGeo,
    capShellGeo,
    capCoreGeo,
    capRingGeo,
    lugGeo,
    capEngHousingGeo,
    capNozzleGeo,
    capFlameGeo,
  );

  const capNose = new THREE.Mesh(capNoseGeo, ramPrimaryMat);
  capNose.position.set(0, 0, -2.32);
  tagPart(capNose, 'Carrier_Nose_Ogive', 'takeoff-carrier', 'carrier');

  const capShell = new THREE.Mesh(capShellGeo, capsuleGlassMat);
  capShell.position.set(0, 0, 0);
  capShell.renderOrder = 6;
  tagPart(capShell, 'Carrier_Capsule_Shell', 'takeoff-carrier', 'carrier');

  const capFuelCore = new THREE.Mesh(capCoreGeo, fuelCoreMat);
  capFuelCore.position.set(0, 0, 0);
  tagPart(capFuelCore, 'Carrier_PureFuel_Core_Tank', 'takeoff-carrier', 'carrier');

  const ringPositions = [-1.5, -0.5, 0.5, 1.5];
  ringPositions.forEach((rz, idx) => {
    const rib = new THREE.Mesh(capRingGeo, titaniumMat);
    rib.position.set(0, 0, rz);
    tagPart(rib, `Carrier_Frame_Rib_${idx + 1}`, 'takeoff-carrier', 'carrier');
    carrierGroup.add(rib);
  });

  // Two dorsal hook shackles mating into HAN ventral hooks
  [-1.6, 1.5].forEach((lz, idx) => {
    const lug = new THREE.Mesh(lugGeo, titaniumMat);
    lug.position.set(0, 0.44, lz);
    tagPart(lug, `Carrier_Hook_Lug_${idx === 0 ? 'Fwd' : 'Aft'}`, 'takeoff-carrier', 'carrier');
    carrierGroup.add(lug);
  });

  const capEngineHousing = new THREE.Mesh(capEngHousingGeo, ramEdgeMat);
  capEngineHousing.position.set(0, 0, 2.12);
  tagPart(capEngineHousing, 'Carrier_SingleEngine_Housing', 'takeoff-carrier', 'carrier');

  const capNozzle = new THREE.Mesh(capNozzleGeo, titaniumMat);
  capNozzle.position.set(0, 0, 2.75);
  tagPart(capNozzle, 'Carrier_SingleEngine_Nozzle', 'takeoff-carrier', 'carrier');

  const capFlame = new THREE.Mesh(capFlameGeo, carrierFlameMat);
  capFlame.position.set(0, 0, 2.95);
  tagPart(capFlame, 'Carrier_Exhaust_Plume', 'takeoff-carrier', 'overlay');

  carrierGroup.add(capNose, capShell, capFuelCore, capEngineHousing, capNozzle, capFlame);
  root.add(carrierGroup);

  // Conventional gapped flap actuator fairings (hidden when zero-RF compliant sawtooth flaps active!)
  const gapPodGeo = new THREE.BoxGeometry(0.18, 0.16, 0.52);
  disposableGeos.push(gapPodGeo);
  const gapActuatorPods: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const pod = new THREE.Mesh(gapPodGeo, titaniumMat);
    pod.position.set(side * 7.8, -0.06, 6.4);
    pod.visible = false;
    tagPart(pod, `Flap_Actuator_Fairing_${side > 0 ? 'Right' : 'Left'}`, 'control-surfaces');
    gapActuatorPods.push(pod);
    root.add(pod);
  }

  // Mark afterburner cones/cores as overlay so GLB export stays pure geometry
  afterburnerCones.forEach((c) => {
    c.userData.exportRole = 'overlay';
  });
  afterburnerCores.forEach((c) => {
    c.userData.exportRole = 'overlay';
  });

  // =========================================================================
  // Dynamic Update Logic (Morph, Control Surfaces, Hooks, Carrier, Thermal, Exploded)
  // =========================================================================
  let animBay = 0;
  let animGear = 1;
  let animLeftRudder = 0;
  let animRightRudder = 0;
  let animExplode = 0;
  let animHooks = 0;

  // Dedicated thermal FLIR materials when Thermal View is active
  const flirSkinMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.45, metalness: 0.15 });
  const flirHotMat = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0x9a3412, emissiveIntensity: 0.35, roughness: 0.4 });
  const flirColdTankMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.35 });
  const flirCarrierEngMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.55, roughness: 0.3 });
  disposableMats.push(flirSkinMat, flirHotMat, flirColdTankMat, flirCarrierEngMat);

  function tempToFlirColor(tempC: number, target: THREE.Color) {
    const t = THREE.MathUtils.clamp((tempC + 40) / 700, 0, 1);
    if (t < 0.25) {
      target.setRGB(0.08 + t * 1.2, 0.12, 0.45 + t * 1.4);
    } else if (t < 0.55) {
      const k = (t - 0.25) / 0.3;
      target.setRGB(0.38 + k * 0.58, 0.12 + k * 0.22, 0.8 - k * 0.65);
    } else {
      const k = (t - 0.55) / 0.45;
      target.setRGB(0.96, 0.34 + k * 0.62, 0.15 + k * 0.72);
    }
  }

  function applyMorphGeometry(targetGeo: THREE.BufferGeometry, side: 1 | -1, morph: number) {
    const rings = computeWingVertices(side, morph);
    const pos = targetGeo.attributes.position as THREE.BufferAttribute;
    let idx = 0;
    for (let r = 0; r < rings.length; r++) {
      for (let p = 0; p < rings[r].length; p++) {
        const pt = rings[r][p];
        pos.setXYZ(idx, pt.x, pt.y, pt.z);
        idx++;
      }
    }
    pos.needsUpdate = true;
    targetGeo.computeVertexNormals();
  }

  function updateVisuals(
    config: AircraftConfig,
    surfaces: ControlSurfacesState,
    throttle: number,
    silentGlide: boolean,
    elapsed: number,
    dt: number,
    thermal?: ThermalNodeState,
  ) {
    const animDt = isSoftwareGl ? 0.25 : Math.max(dt, 0.016);

    // 1. Wing Morph update when slider moves
    if (Math.abs(config.gliderMorph - currentMorph) > 0.004) {
      currentMorph = THREE.MathUtils.damp(currentMorph, config.gliderMorph, 10, animDt);
      applyMorphGeometry(rightWingGeo, 1, currentMorph);
      applyMorphGeometry(leftWingGeo, -1, currentMorph);

      const updateLe = (geo: THREE.BufferGeometry, side: 1 | -1) => {
        const rings = buildLeadEdgeStripRings(side, currentMorph);
        const attr = geo.attributes.position as THREE.BufferAttribute;
        let idx = 0;
        for (let r = 0; r < rings.length; r++) {
          for (let p = 0; p < rings[r].length; p++) {
            const pt = rings[r][p];
            attr.setXYZ(idx++, pt.x, pt.y, pt.z);
          }
        }
        attr.needsUpdate = true;
        geo.computeVertexNormals();
      };
      updateLe(rightLeGeo, 1);
      updateLe(leftLeGeo, -1);
    }

    // 0. Switch Active Airframe Profile (Ultra-Stealth Phantom VLO vs KAAN-B2 Hybrid)
    const isPhantom = config.airframeProfile === 'phantom-vlo';
    fuselageMesh.visible = !isPhantom;
    cockpitGroup.visible = !isPhantom;
    kaanIntakeGroups.forEach((g) => {
      g.visible = !isPhantom;
    });
    kaanEngineGroups.forEach((g) => {
      g.visible = !isPhantom;
    });

    vloFuselageMesh.visible = isPhantom;
    vloCanopyGroup.visible = isPhantom;
    vloIntakeMeshes.forEach((g) => {
      g.visible = isPhantom;
    });
    vloEngineMeshes.forEach((g) => {
      g.visible = isPhantom;
    });

    // Exploded assembly view offsets: SEPARATE EVERY SINGLE PART GROUP CLEANLY
    animExplode = THREE.MathUtils.damp(animExplode, config.explodedView, 8, animDt);
    const e = animExplode;

    // Wings out wide
    rightWingMesh.position.x = e * 3.0;
    leftWingMesh.position.x = -e * 3.0;
    // Leading edges forward + outboard
    rightLeMesh.position.set(e * 3.6, e * 0.25, -e * 1.45);
    leftLeMesh.position.set(-e * 3.6, e * 0.25, -e * 1.45);
    // Cockpit / canopy & forward sensors lifted up & forward
    cockpitGroup.position.set(0, 0.72 + e * 2.1, -5.2 - e * 0.6);
    vloCanopyGroup.position.set(0, 0.62 + e * 2.1, -5.0 - e * 0.6);
    irstMesh.position.set(0, 0.8 + e * 1.4, -7.25 - e * 1.6);
    eotsMesh.position.set(0, -0.5 - e * 1.2, -7.3 - e * 1.6);
    // Intakes out & forward
    kaanIntakeGroups.forEach((g, idx) => {
      const s = idx === 0 ? -1 : 1;
      g.position.set(s * e * 2.4, e * 0.35, -e * 1.0);
    });
    vloIntakeMeshes.forEach((g, idx) => {
      const s = idx === 0 ? -1 : 1;
      g.position.set(s * e * 2.1, e * 1.5, -e * 0.8);
    });
    // Engines & exhaust decks straight aft
    kaanEngineGroups.forEach((g, idx) => {
      const s = idx === 0 ? -1 : 1;
      g.position.set(s * (0.96 + e * 1.3), 0.24 + e * 0.4, 5.2 + e * 2.8);
    });
    vloEngineMeshes.forEach((g, idx) => {
      const s = idx === 0 ? -1 : 1;
      g.position.set(s * (1.15 + e * 1.3), 0.38 + e * 1.2, 4.15 + e * 2.8);
    });
    // Weapons bay & landing gear separated downward in tiers
    bayGroup.position.set(0, -0.58 - e * 1.75, 0.8);
    gearGroup.position.set(0, -e * 2.35, 0);
    // Capture hooks & takeoff pure-fuel carrier separated cleanly below
    hooksGroup.position.y = -e * 3.0;
    carrierGroup.position.y = -1.32 - e * 4.25;

    // Position raked stealth wingtip winglets flush on current tip station (+ extra outboard split!)
    const tipR = getWingStations(1, currentMorph)[6];
    const tipL = getWingStations(-1, currentMorph)[6];
    rightWinglet.position.set(tipR.x - 0.14 + e * 4.8, tipR.y - 0.02 + e * 0.65, tipR.zLead + 0.08 + e * 0.4);
    leftWinglet.position.set(tipL.x + 0.14 - e * 4.8, tipL.y - 0.02 + e * 0.65, tipL.zLead + 0.08 + e * 0.4);
    rightSeamRib.position.set(2.15 + e * 1.6, 0.34 + e * 0.8, 1.3);
    leftSeamRib.position.set(-2.15 - e * 1.6, 0.34 + e * 0.8, 1.3);

    // Align all trailing-edge surfaces flush to the current morphed sawtooth trailing edge!
    // When conventional-gap is selected, push flaps slightly aft to expose a mechanical gap slot.
    const isConventional = config.flapDesign === 'conventional-gap';
    const gapOffset = isConventional ? 0.16 : 0;
    const rSt = getWingStations(1, currentMorph);
    alignFlapToSegment(rightInboardElevon, rSt[1].x, rSt[1].zTrail, rSt[2].x, rSt[2].zTrail, 0.05, 2.6, -0.42 + gapOffset);
    alignFlapToSegment(leftInboardElevon, -rSt[2].x, rSt[2].zTrail, -rSt[1].x, rSt[1].zTrail, 0.05, 2.6, -0.42 + gapOffset);
    alignFlapToSegment(rightOutboardElevon, rSt[3].x, rSt[3].zTrail, rSt[4].x, rSt[4].zTrail, 0.09, 3.3, -0.36 + gapOffset);
    alignFlapToSegment(leftOutboardElevon, -rSt[4].x, rSt[4].zTrail, -rSt[3].x, rSt[3].zTrail, 0.09, 3.3, -0.36 + gapOffset);
    alignFlapToSegment(rightSplitRudder.anchor, rSt[4].x, rSt[4].zTrail, rSt[5].x, rSt[5].zTrail, 0.18, 2.8, -0.32 + gapOffset);
    alignFlapToSegment(leftSplitRudder.anchor, -rSt[5].x, rSt[5].zTrail, -rSt[4].x, rSt[4].zTrail, 0.18, 2.8, -0.32 + gapOffset);

    rightInboardElevon.position.x += e * 3.0;
    rightOutboardElevon.position.x += e * 3.0;
    rightSplitRudder.anchor.position.x += e * 3.2;
    leftInboardElevon.position.x -= e * 3.0;
    leftOutboardElevon.position.x -= e * 3.0;
    leftSplitRudder.anchor.position.x -= e * 3.2;
    // Slide ALL control surfaces cleanly aft when exploded
    rightInboardElevon.position.z += e * 1.9;
    rightOutboardElevon.position.z += e * 2.1;
    rightSplitRudder.anchor.position.z += e * 2.3;
    leftInboardElevon.position.z += e * 1.9;
    leftOutboardElevon.position.z += e * 2.1;
    leftSplitRudder.anchor.position.z += e * 2.3;
    centerBeavertail.position.z = 7.2 + e * 2.6;

    const spanScale = 0.44 + currentMorph * 0.56;
    gapActuatorPods.forEach((pod, idx) => {
      pod.visible = isConventional;
      pod.position.x = (idx === 0 ? -1 : 1) * (6.8 * spanScale + 1.2) + (idx === 0 ? -1 : 1) * e * 3.0;
      pod.position.z = 6.4 + e * 1.9;
    });

    // 2. Fold KAAN canted twin vertical tails + horizontal stabs (COMPLETELY hidden on Phantom VLO!)
    const tailRetract = THREE.MathUtils.clamp((currentMorph - 0.15) / 0.7, 0, 1);
    leftTailPivot.position.set(-1.38 - e * 2.2, 0.46 + e * 1.9, 3.6 + e * 1.5);
    rightTailPivot.position.set(1.38 + e * 2.2, 0.46 + e * 1.9, 3.6 + e * 1.5);
    leftHStabPivot.position.set(-1.35 - e * 2.4, 0.14 + e * 0.5, 6.45 + e * 2.2);
    rightHStabPivot.position.set(1.35 + e * 2.4, 0.14 + e * 0.5, 6.45 + e * 2.2);
    leftTailPivot.rotation.z = 0.36 + tailRetract * 1.18;
    rightTailPivot.rotation.z = -(0.36 + tailRetract * 1.18);
    leftTailPivot.scale.y = 1 - tailRetract * 0.88;
    rightTailPivot.scale.y = 1 - tailRetract * 0.88;
    leftTailPivot.visible = !isPhantom && tailRetract < 0.96;
    rightTailPivot.visible = !isPhantom && tailRetract < 0.96;

    const hStabSweep = tailRetract * 0.78;
    leftHStabPivot.rotation.y = -hStabSweep;
    rightHStabPivot.rotation.y = hStabSweep;
    leftHStabPivot.scale.x = 1 - tailRetract * 0.65;
    rightHStabPivot.scale.x = 1 - tailRetract * 0.65;
    leftHStabPivot.visible = !isPhantom && tailRetract < 0.94;
    rightHStabPivot.visible = !isPhantom && tailRetract < 0.94;

    // 3. Elevons, Horizontal Stabs & Beaver tail
    centerBeavertail.rotation.x = surfaces.centerBeavertail;
    rightInboardElevon.rotation.x = surfaces.rightElevonIn;
    leftInboardElevon.rotation.x = surfaces.leftElevonIn;
    rightOutboardElevon.rotation.x = surfaces.rightElevonOut;
    leftOutboardElevon.rotation.x = surfaces.leftElevonOut;
    leftHStabPivot.rotation.x = (surfaces.leftElevonIn - surfaces.centerBeavertail) * 0.45;
    rightHStabPivot.rotation.x = (surfaces.rightElevonIn - surfaces.centerBeavertail) * 0.45;

    // 4. B-2 Split Drag Rudders
    animLeftRudder = THREE.MathUtils.damp(animLeftRudder, surfaces.leftSplitRudder, 12, dt || 0.016);
    animRightRudder = THREE.MathUtils.damp(animRightRudder, surfaces.rightSplitRudder, 12, dt || 0.016);
    leftSplitRudder.upper.rotation.x = -animLeftRudder * 0.72;
    leftSplitRudder.lower.rotation.x = animLeftRudder * 0.72;
    rightSplitRudder.upper.rotation.x = -animRightRudder * 0.72;
    rightSplitRudder.lower.rotation.x = animRightRudder * 0.72;

    // 5. Weapons Bay Doors
    animBay = THREE.MathUtils.damp(animBay, surfaces.bayDoorAngle, 7, animDt);
    leftBayDoorPivot.rotation.z = -animBay * 1.55;
    rightBayDoorPivot.rotation.z = animBay * 1.55;

    // 6. Landing Gear Retraction
    animGear = THREE.MathUtils.damp(animGear, surfaces.gearExtension, 22, animDt);
    noseGear.rotation.x = -(1 - animGear) * 1.45;
    leftMainGear.rotation.z = -(1 - animGear) * 1.48;
    rightMainGear.rotation.z = (1 - animGear) * 1.48;
    gearGroup.visible = animGear > 0.04;

    // 7. Capture Hooks & Secondary Pure-Fuel Single-Engine Carrier Capsule
    const hooksShown = config.hooksDeployed || config.carrierAttached;
    animHooks = THREE.MathUtils.damp(animHooks, hooksShown ? 1 : 0, 22, animDt);
    hooksGroup.visible = animHooks > 0.03;
    hooksGroup.scale.y = Math.max(0.05, animHooks);
    hookPivots.forEach((p, i) => {
      const s = i % 2 === 0 ? -1 : 1;
      p.rotation.z = config.carrierAttached ? 0 : s * 0.25;
    });

    carrierGroup.visible = config.carrierAttached;
    const carrierPower = config.carrierAttached ? config.carrierEnginePower : 0;
    const flicker = 0.88 + Math.sin(elapsed * 38) * 0.12;
    carrierFlameMat.opacity = carrierPower * 0.85 * flicker;
    capFlame.visible = carrierPower > 0.03;
    capFlame.scale.set(0.75 + carrierPower * 0.3, 0.75 + carrierPower * 0.3, 0.3 + carrierPower * 1.15 * flicker);

    // 8. Main Twin Turbofan Afterburner Plumes
    const activeBurn = silentGlide ? 0 : THREE.MathUtils.clamp((throttle - 0.15) / 0.85, 0, 1);
    burnerMat.opacity = activeBurn * 0.72 * flicker;
    burnerCoreMat.opacity = activeBurn * 0.88 * flicker;
    const plumeScaleZ = 0.25 + activeBurn * 1.35 * flicker;
    for (const cone of afterburnerCones) {
      cone.visible = activeBurn > 0.02;
      cone.scale.set(0.8 + activeBurn * 0.35, 0.8 + activeBurn * 0.35, plumeScaleZ);
    }
    for (const core of afterburnerCores) {
      core.visible = activeBurn > 0.02;
      core.scale.set(0.75 + activeBurn * 0.3, 0.75 + activeBurn * 0.3, plumeScaleZ * 0.9);
    }

    // 9. Thermal FLIR Shading vs Standard Stealth RAM Shading
    if (config.thermalView && thermal) {
      tempToFlirColor(thermal.leadingEdgeC, flirSkinMat.color);
      tempToFlirColor(thermal.exhaustDeckC, flirHotMat.color);
      tempToFlirColor(thermal.fuelCapsuleC, flirColdTankMat.color);
      tempToFlirColor(thermal.carrierEngineC, flirCarrierEngMat.color);
      fuselageMesh.material = flirSkinMat;
      vloFuselageMesh.material = flirSkinMat;
      rightWingMesh.material = flirSkinMat;
      leftWingMesh.material = flirSkinMat;
      capNose.material = flirColdTankMat;
      capFuelCore.material = flirColdTankMat;
      capEngineHousing.material = flirCarrierEngMat;
      capNozzle.material = flirCarrierEngMat;
    } else {
      fuselageMesh.material = ramPrimaryMat;
      vloFuselageMesh.material = ramPrimaryMat;
      rightWingMesh.material = ramPrimaryMat;
      leftWingMesh.material = ramPrimaryMat;
      capNose.material = ramPrimaryMat;
      capFuelCore.material = fuelCoreMat;
      capEngineHousing.material = ramEdgeMat;
      capNozzle.material = titaniumMat;
    }

    // 10. Overlays
    airflowGroup.visible = config.showAirflow;
    if (airflowGroup.visible) {
      airflowGroup.position.z = Math.sin(elapsed * 2.5) * 0.3;
    }
    rcsLattice.visible = config.showRcsEnvelope;
    if (rcsLattice.visible) {
      rcsMat.color.setHex(
        config.weaponsBayOpen || config.flapDesign === 'conventional-gap' ? 0xf59e0b : 0x10b981,
      );
    }
  }

  function setLivery(livery: LiveryId) {
    const nextTex = createRamTextures(livery, maxAnisotropy);
    const old = currentTextures;
    currentTextures = nextTex;
    ramPrimaryMat.map = nextTex.albedoMap;
    ramPrimaryMat.bumpMap = nextTex.bumpMap;
    ramPrimaryMat.roughnessMap = nextTex.roughnessMap;
    ramPrimaryMat.needsUpdate = true;
    old.albedoMap.dispose();
    old.bumpMap.dispose();
    old.roughnessMap.dispose();
  }

  function dispose() {
    for (const g of disposableGeos) g.dispose();
    for (const m of disposableMats) m.dispose();
    for (const t of disposableTexs) t.dispose();
    currentTextures.albedoMap.dispose();
    currentTextures.bumpMap.dispose();
    currentTextures.roughnessMap.dispose();
  }

  return {
    root,
    updateVisuals,
    setLivery,
    dispose,
  };
}
