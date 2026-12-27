import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { AircraftPartGroupId, AirframeProfile } from '../sim/types';

export interface PartGroupMeta {
  id: AircraftPartGroupId;
  label: string;
  groupName: string;
  defaultIncluded: boolean;
}

export const PART_GROUP_META: PartGroupMeta[] = [
  { id: 'fuselage', label: 'Centerbody / Fuselage', groupName: '01_Fuselage', defaultIncluded: true },
  { id: 'wings', label: 'Supercritical Wings', groupName: '02_Wings', defaultIncluded: true },
  { id: 'leading-edges', label: 'Leading-Edge Trim', groupName: '03_Leading_Edges', defaultIncluded: true },
  { id: 'winglets', label: 'Stealth Winglets', groupName: '04_Winglets', defaultIncluded: true },
  { id: 'control-surfaces', label: 'Flaps & Split Rudders', groupName: '05_Control_Surfaces', defaultIncluded: true },
  { id: 'tails', label: 'Vertical & Horiz Tails', groupName: '06_Tails', defaultIncluded: true },
  { id: 'intakes', label: 'Serpentine Intakes', groupName: '07_Intakes', defaultIncluded: true },
  { id: 'engines', label: 'Engines & Exhaust Shrouds', groupName: '08_Engines', defaultIncluded: true },
  { id: 'cockpit', label: 'Canopy & Cockpit', groupName: '09_Cockpit', defaultIncluded: true },
  { id: 'weapons-bay', label: 'Weapons Bay & Doors', groupName: '10_Weapons_Bay', defaultIncluded: true },
  { id: 'landing-gear', label: 'Tricycle Landing Gear', groupName: '11_Landing_Gear', defaultIncluded: true },
  { id: 'capture-hooks', label: 'Ventral Capture Hooks', groupName: '12_Capture_Hooks', defaultIncluded: true },
  { id: 'takeoff-carrier', label: 'Takeoff Fuel Carrier', groupName: '13_Takeoff_Carrier', defaultIncluded: true },
];

const GROUP_META_MAP = new Map<AircraftPartGroupId, PartGroupMeta>(
  PART_GROUP_META.map((m) => [m.id, m]),
);

export interface PartGroupStats {
  id: AircraftPartGroupId;
  label: string;
  groupName: string;
  meshCount: number;
  triangleCount: number;
  visibleCount: number;
}

export interface GlbExportOptions {
  /** Exact list of split part groups to include in the nested .glb hierarchy. */
  includeGroups?: AircraftPartGroupId[];
  /** Active airframe profile so inactive profile meshes aren't duplicated in Blender. */
  airframeProfile?: AirframeProfile;
  /** Backwards-compatible coarse filters if includeGroups is omitted. */
  includeAirframe?: boolean;
  includeHooks?: boolean;
  includeCarrier?: boolean;
  filename?: string;
}

export interface GlbExportSummary {
  meshCount: number;
  triangleCount: number;
  groupCount: number;
  byteSize: number;
}

function getTriangleCount(mesh: THREE.Mesh): number {
  const idx = mesh.geometry.index;
  const pos = mesh.geometry.attributes.position;
  if (idx) return idx.count / 3;
  if (pos) return pos.count / 3;
  return 0;
}

function resolvePartGroup(mesh: THREE.Mesh): AircraftPartGroupId {
  const pg = mesh.userData.partGroup as AircraftPartGroupId | undefined;
  if (pg && GROUP_META_MAP.has(pg)) return pg;
  const role = mesh.userData.exportRole as string | undefined;
  if (role === 'hooks') return 'capture-hooks';
  if (role === 'carrier') return 'takeoff-carrier';
  return 'fuselage';
}

function isMeshVisibleInHierarchy(obj: THREE.Object3D, stopAt: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === stopAt) break;
    cur = cur.parent;
  }
  return true;
}

function matchesActiveProfile(mesh: THREE.Mesh, profile?: AirframeProfile): boolean {
  if (!profile) return true;
  const n = mesh.name || '';
  if (profile === 'phantom-vlo') {
    if (n.startsWith('KAAN_')) return false;
    if (n.startsWith('Tail_')) return false;
    if (n.startsWith('Cockpit_')) return false;
    if (n === 'Nose_IRST_Diamond_Sensor' || n === 'Chin_EOTS_Sensor_Pod') return false;
    if (n.startsWith('Engine_Nacelle_') || n.startsWith('Engine_HeatDeck_') || n.startsWith('Engine_Nozzle_') || n.startsWith('Engine_Turbine_')) {
      return false;
    }
    return true;
  }
  // kaan-b2-hybrid
  if (n.startsWith('PhantomVLO_')) return false;
  return true;
}

/**
 * Inspects every modular named part group inside the live 3D hierarchy,
 * returning mesh/triangle counts filtered to the active airframe profile.
 */
export function inspectPartGroups(
  root: THREE.Group,
  airframeProfile?: AirframeProfile,
): PartGroupStats[] {
  const accum = new Map<AircraftPartGroupId, { meshCount: number; triSum: number; visibleCount: number }>();
  for (const meta of PART_GROUP_META) {
    accum.set(meta.id, { meshCount: 0, triSum: 0, visibleCount: 0 });
  }

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData.exportRole === 'overlay') return;
    if (!matchesActiveProfile(obj, airframeProfile)) return;

    const groupId = resolvePartGroup(obj);
    const entry = accum.get(groupId)!;
    entry.meshCount += 1;
    entry.triSum += getTriangleCount(obj);
    if (isMeshVisibleInHierarchy(obj, root)) entry.visibleCount += 1;
  });

  return PART_GROUP_META.map((meta) => {
    const entry = accum.get(meta.id)!;
    return {
      id: meta.id,
      label: meta.label,
      groupName: meta.groupName,
      meshCount: entry.meshCount,
      triangleCount: Math.round(entry.triSum),
      visibleCount: entry.visibleCount,
    };
  });
}

function buildAllowedGroupSet(options: GlbExportOptions): Set<AircraftPartGroupId> {
  if (options.includeGroups) {
    return new Set(options.includeGroups);
  }
  const set = new Set<AircraftPartGroupId>();
  const incAir = options.includeAirframe ?? true;
  const incHooks = options.includeHooks ?? true;
  const incCarrier = options.includeCarrier ?? true;
  for (const meta of PART_GROUP_META) {
    if (meta.id === 'capture-hooks') {
      if (incHooks) set.add(meta.id);
    } else if (meta.id === 'takeoff-carrier') {
      if (incCarrier) set.add(meta.id);
    } else if (incAir) {
      set.add(meta.id);
    }
  }
  return set;
}

/**
 * Computes geometry statistics for the selected split part groups.
 */
export function inspectExportSelection(
  root: THREE.Group,
  options: GlbExportOptions,
): { meshCount: number; triangleCount: number; groupCount: number } {
  const allowed = buildAllowedGroupSet(options);
  let meshCount = 0;
  let triangleCount = 0;
  const seenGroups = new Set<AircraftPartGroupId>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData.exportRole === 'overlay') return;
    if (!matchesActiveProfile(obj, options.airframeProfile)) return;

    const groupId = resolvePartGroup(obj);
    if (!allowed.has(groupId)) return;

    meshCount++;
    seenGroups.add(groupId);
    triangleCount += getTriangleCount(obj);
  });

  return { meshCount, triangleCount: Math.round(triangleCount), groupCount: seenGroups.size };
}

/**
 * Exports a binary .glb preserving the full nested, named part-group hierarchy
 * so every sub-assembly opens cleanly split and independently editable in Blender/CAD/Unity/Unreal.
 */
export function exportKaanB2Glb(
  root: THREE.Group,
  options: GlbExportOptions,
): Promise<GlbExportSummary> {
  return new Promise((resolve, reject) => {
    const allowed = buildAllowedGroupSet(options);
    const rootName =
      options.airframeProfile === 'phantom-vlo'
        ? 'Phantom_VLO_Split_Assembly'
        : 'HAN_KAAN_B2_Split_Assembly';

    const exportClone = new THREE.Group();
    exportClone.name = rootName;

    // Create dedicated named parent groups for each populated part group
    const groupNodes = new Map<AircraftPartGroupId, THREE.Group>();
    const getOrCreateGroup = (id: AircraftPartGroupId): THREE.Group => {
      let g = groupNodes.get(id);
      if (!g) {
        g = new THREE.Group();
        g.name = GROUP_META_MAP.get(id)?.groupName ?? id;
        groupNodes.set(id, g);
        exportClone.add(g);
      }
      return g;
    };

    root.updateWorldMatrix(true, true);
    const invRootMat = new THREE.Matrix4().copy(root.matrixWorld).invert();

    let meshCount = 0;
    let triangleCount = 0;
    const seenNames = new Map<string, number>();

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.userData.exportRole === 'overlay') return;
      if (!matchesActiveProfile(obj, options.airframeProfile)) return;

      const groupId = resolvePartGroup(obj);
      if (!allowed.has(groupId)) return;

      // Bake world transform relative to root so exploded/morphed positions stay exact in CAD
      const relMat = new THREE.Matrix4().multiplyMatrices(invRootMat, obj.matrixWorld);
      const cloneMesh = new THREE.Mesh(
        obj.geometry.clone(),
        Array.isArray(obj.material)
          ? obj.material.map((m) => m.clone())
          : obj.material.clone(),
      );

      const baseName = obj.name || `${groupId}_part`;
      const prevCount = seenNames.get(baseName) ?? 0;
      seenNames.set(baseName, prevCount + 1);
      cloneMesh.name = prevCount === 0 ? baseName : `${baseName}_${prevCount + 1}`;
      cloneMesh.applyMatrix4(relMat);

      getOrCreateGroup(groupId).add(cloneMesh);
      meshCount++;
      triangleCount += getTriangleCount(obj);
    });

    if (meshCount === 0) {
      reject(new Error('No meshes matched the selected part groups.'));
      return;
    }

    const exporter = new GLTFExporter();
    const defaultName =
      options.airframeProfile === 'phantom-vlo'
        ? 'phantom-vlo-split-editable.glb'
        : 'han-kaan-b2-split-editable.glb';

    exporter.parse(
      exportClone,
      (result) => {
        if (!(result instanceof ArrayBuffer)) {
          reject(new Error('Expected binary GLB ArrayBuffer output.'));
          return;
        }
        const blob = new Blob([result], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = options.filename || defaultName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);

        exportClone.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            c.geometry.dispose();
            if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
            else c.material.dispose();
          }
        });

        resolve({
          meshCount,
          triangleCount: Math.round(triangleCount),
          groupCount: groupNodes.size,
          byteSize: result.byteLength,
        });
      },
      (err) => reject(err),
      { binary: true },
    );
  });
}

/**
 * Convenience helper to export a single modular part group as its own standalone editable .glb file.
 */
export function exportSinglePartGroupGlb(
  root: THREE.Group,
  groupId: AircraftPartGroupId,
  airframeProfile: AirframeProfile,
): Promise<GlbExportSummary> {
  const prefix = airframeProfile === 'phantom-vlo' ? 'phantom-vlo' : 'han-kaan-b2';
  const groupTag = GROUP_META_MAP.get(groupId)?.groupName.toLowerCase() ?? groupId;
  return exportKaanB2Glb(root, {
    includeGroups: [groupId],
    airframeProfile,
    filename: `${prefix}-${groupTag}.glb`,
  });
}
