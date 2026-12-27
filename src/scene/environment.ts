import * as THREE from 'three';
import { terrainHeightAt } from '../sim/flightPhysics';
import { WaypointRing } from '../sim/types';
import { createContactShadowTexture, createHangarFloorTexture } from './textures';

export interface HangarStage {
  group: THREE.Group;
  dispose: () => void;
}

export interface FlightWorld {
  group: THREE.Group;
  updateTerrainCenter: (x: number, z: number) => void;
  syncWaypoints: (waypoints: WaypointRing[], elapsed: number) => void;
  emitContrail: (
    leftPos: THREE.Vector3,
    rightPos: THREE.Vector3,
    active: boolean,
  ) => void;
  updateContrails: (dt: number) => void;
  dispose: () => void;
}

/**
 * Builds the grounded stealth hangar turntable showcase stage.
 */
export function createHangarStage(maxAnisotropy: number): HangarStage {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const floorTex = createHangarFloorTexture(maxAnisotropy);
  const shadowTex = createContactShadowTexture();
  texs.push(floorTex, shadowTex);

  // Hangar deck floor at y = -1.85 (matches landing gear tire contact!)
  const floorGeo = new THREE.CircleGeometry(42, 64);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: floorTex,
    roughness: 0.42,
    metalness: 0.25,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -1.88;
  floor.receiveShadow = true;
  group.add(floor);

  // Turntable outer chamfer ring (offset +0.02 to prevent Z-fighting)
  const ringGeo = new THREE.RingGeometry(15.2, 15.65, 72);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.35,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = -1.86;
  group.add(ring);

  // Soft radial contact shadow directly beneath the KAAN-B2
  const shadowGeo = new THREE.PlaneGeometry(34, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, -1.865, 1.2);
  group.add(contactShadow);

  // Architectural hangar light pylons around perimeter for spatial grounding
  const pylonGeo = new THREE.BoxGeometry(0.45, 7.5, 0.45);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.65,
  });
  const stripGeo = new THREE.BoxGeometry(0.14, 5.2, 0.14);
  const stripMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  const pylonAngles = [0.45, 1.35, 2.25, 3.85, 4.75, 5.65];
  const pylonInstances = new THREE.InstancedMesh(pylonGeo, pylonMat, pylonAngles.length);
  const stripInstances = new THREE.InstancedMesh(stripGeo, stripMat, pylonAngles.length);
  const dummy = new THREE.Object3D();

  pylonAngles.forEach((ang, i) => {
    const r = 28;
    const px = Math.cos(ang) * r;
    const pz = Math.sin(ang) * r;
    dummy.position.set(px, 1.85, pz);
    dummy.rotation.set(0, -ang, 0);
    dummy.updateMatrix();
    pylonInstances.setMatrixAt(i, dummy.matrix);

    dummy.position.set(px * 0.985, 2.2, pz * 0.985);
    dummy.updateMatrix();
    stripInstances.setMatrixAt(i, dummy.matrix);
  });
  pylonInstances.computeBoundingSphere();
  stripInstances.computeBoundingSphere();
  group.add(pylonInstances, stripInstances);

  geos.push(floorGeo, ringGeo, shadowGeo, pylonGeo, stripGeo);
  mats.push(floorMat, ringMat, shadowMat, pylonMat, stripMat);

  return {
    group,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}

/**
 * Builds the procedural canyon/alpine flight world, instanced clouds, waypoint rings,
 * and a zero-GC pooled wingtip contrail InstancedMesh.
 */
export function createFlightWorld(waypoints: WaypointRing[]): FlightWorld {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // 1. Dynamic Terrain Mesh (re-centered around aircraft chunks smoothly)
  const TERRAIN_SIZE = 7200;
  const SEGMENTS = 96;
  const terrainGeo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, SEGMENTS, SEGMENTS);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const vertCount = posAttr.count;
  const colors = new Float32Array(vertCount * 3);
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.06,
    flatShading: true,
  });

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  geos.push(terrainGeo);
  mats.push(terrainMat);

  const lowColor = new THREE.Color(0x1f2b38);
  const midColor = new THREE.Color(0x6b5344);
  const ridgeColor = new THREE.Color(0x8d6e53);
  const snowColor = new THREE.Color(0xe2e8f0);
  const scratchColor = new THREE.Color();

  let lastChunkX = Number.NaN;
  let lastChunkZ = Number.NaN;

  function updateTerrainCenter(ax: number, az: number) {
    // Snap terrain origin to grid step so vertices never shimmer
    const gridStep = TERRAIN_SIZE / SEGMENTS;
    const snapX = Math.round(ax / gridStep) * gridStep;
    const snapZ = Math.round(az / gridStep) * gridStep;
    if (snapX === lastChunkX && snapZ === lastChunkZ) return;
    lastChunkX = snapX;
    lastChunkZ = snapZ;

    terrainMesh.position.set(snapX, 0, snapZ);

    for (let i = 0; i < vertCount; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const wx = lx + snapX;
      const wz = lz + snapZ;
      const h = terrainHeightAt(wx, wz);
      posAttr.setY(i, h);

      if (h < 45) {
        scratchColor.copy(lowColor).lerp(midColor, h / 45);
      } else if (h < 220) {
        scratchColor.copy(midColor).lerp(ridgeColor, (h - 45) / 175);
      } else {
        scratchColor.copy(ridgeColor).lerp(snowColor, Math.min(1, (h - 220) / 170));
      }
      colors[i * 3] = scratchColor.r;
      colors[i * 3 + 1] = scratchColor.g;
      colors[i * 3 + 2] = scratchColor.b;
    }

    posAttr.needsUpdate = true;
    (terrainGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    terrainGeo.computeVertexNormals();
  }

  updateTerrainCenter(0, -1500);

  // 2. Instanced Multi-Puff Atmospheric Cloud Bank
  const cloudGeo = new THREE.DodecahedronGeometry(1, 1);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.96,
    metalness: 0.0,
    transparent: true,
    opacity: 0.65,
  });
  const CLOUD_COUNT = 84;
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_COUNT);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < CLOUD_COUNT; i++) {
    const clusterIdx = Math.floor(i / 3);
    const puffIdx = i % 3;
    const baseCx = Math.sin(clusterIdx * 73.1) * 3200;
    const baseCz = -400 - (clusterIdx / (CLOUD_COUNT / 3)) * 6800 + Math.cos(clusterIdx * 19.7) * 400;
    const baseCy = 980 + (clusterIdx % 6) * 75;

    const offsetX = (puffIdx - 1) * 62;
    const offsetY = puffIdx === 1 ? 14 : -4;
    const offsetZ = (puffIdx - 1) * 28;
    dummy.position.set(baseCx + offsetX, baseCy + offsetY, baseCz + offsetZ);
    const scaleBias = puffIdx === 1 ? 1.25 : 0.85;
    dummy.scale.set((85 + (clusterIdx % 4) * 26) * scaleBias, (22 + (clusterIdx % 3) * 8) * scaleBias, (60 + (clusterIdx % 4) * 22) * scaleBias);
    dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  clouds.computeBoundingSphere();
  group.add(clouds);
  geos.push(cloudGeo);
  mats.push(cloudMat);

  // 3. 8 Aerial Stealth-Recon Waypoint Rings
  const ringGeo = new THREE.TorusGeometry(75, 2.8, 12, 40);
  const activeRingMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.85,
  });
  const nextRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.52,
  });
  const clearedRingMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.18,
  });

  const ringMeshes: THREE.Mesh[] = [];
  for (const wp of waypoints) {
    const m = new THREE.Mesh(ringGeo, nextRingMat);
    m.position.set(wp.x, wp.y, wp.z);
    m.rotation.y = wp.yaw;
    group.add(m);
    ringMeshes.push(m);
  }
  geos.push(ringGeo);
  mats.push(activeRingMat, nextRingMat, clearedRingMat);

  function syncWaypoints(wps: WaypointRing[], elapsed: number) {
    let foundNext = false;
    for (let i = 0; i < wps.length; i++) {
      const wp = wps[i];
      const mesh = ringMeshes[i];
      if (!mesh) continue;
      if (wp.cleared) {
        mesh.material = clearedRingMat;
        mesh.scale.setScalar(1.0);
      } else if (!foundNext) {
        foundNext = true;
        mesh.material = activeRingMat;
        const pulse = 1 + Math.sin(elapsed * 4.5) * 0.035;
        mesh.scale.setScalar(pulse);
      } else {
        mesh.material = nextRingMat;
        mesh.scale.setScalar(1.0);
      }
    }
  }

  // 4. Pooled Wingtip Contrail Particle Ring Buffer (Zero GC)
  const TRAIL_POOL = 180;
  const trailGeo = new THREE.SphereGeometry(0.42, 6, 6);
  const trailMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const trailMesh = new THREE.InstancedMesh(trailGeo, trailMat, TRAIL_POOL);
  trailMesh.frustumCulled = false;

  const trailPos = new Float32Array(TRAIL_POOL * 3);
  const trailLife = new Float32Array(TRAIL_POOL);
  let trailHead = 0;
  let emitAccum = 0;

  for (let i = 0; i < TRAIL_POOL; i++) {
    trailLife[i] = 0;
    dummy.position.set(0, -5000, 0);
    dummy.scale.setScalar(0.001);
    dummy.updateMatrix();
    trailMesh.setMatrixAt(i, dummy.matrix);
  }
  trailMesh.instanceMatrix.needsUpdate = true;
  group.add(trailMesh);
  geos.push(trailGeo);
  mats.push(trailMat);

  function spawnTrailDot(p: THREE.Vector3) {
    const idx = trailHead;
    trailHead = (trailHead + 1) % TRAIL_POOL;
    trailPos[idx * 3] = p.x;
    trailPos[idx * 3 + 1] = p.y;
    trailPos[idx * 3 + 2] = p.z;
    trailLife[idx] = 1.0;
  }

  function emitContrail(leftPos: THREE.Vector3, rightPos: THREE.Vector3, active: boolean) {
    if (!active) return;
    emitAccum += 1;
    if (emitAccum % 2 !== 0) return;
    spawnTrailDot(leftPos);
    spawnTrailDot(rightPos);
  }

  function updateContrails(dt: number) {
    let anyActive = false;
    for (let i = 0; i < TRAIL_POOL; i++) {
      if (trailLife[i] > 0) {
        anyActive = true;
        trailLife[i] = Math.max(0, trailLife[i] - dt * 0.85);
        const s = trailLife[i] > 0 ? 0.35 + (1 - trailLife[i]) * 2.2 : 0.001;
        dummy.position.set(trailPos[i * 3], trailPos[i * 3 + 1], trailPos[i * 3 + 2]);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        trailMesh.setMatrixAt(i, dummy.matrix);
      }
    }
    if (anyActive) {
      trailMesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    group,
    updateTerrainCenter,
    syncWaypoints,
    emitContrail,
    updateContrails,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
