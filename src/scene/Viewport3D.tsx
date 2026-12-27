import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  computeControlSurfaces,
  createInitialFlightState,
  createWaypointCourse,
  stepFlightSimulation,
} from '../sim/flightPhysics';
import { FlightAudioEngine } from '../sim/audio';
import {
  AircraftConfig,
  AppScreenState,
  FlightCameraMode,
  FlightInput,
  FlightState,
  HangarCameraPreset,
  PackedBeamBuffers,
  RadarBand,
  RadarRayHit,
  SimLabTab,
  ThermalNodeState,
  ThreatSiteReport,
  WaypointRing,
} from '../sim/types';
import {
  REBOUNCE_BOX_HEIGHT_M,
  REBOUNCE_BOX_WIDTH_M,
  REBOUNCE_MAX_Y,
  REBOUNCE_MIN_Y,
  sampleRebounceTerrainY,
} from '../sim/radarSim';
import { createFlightWorld, createHangarStage } from './environment';
import { createKaanB2Model } from './kaanB2Model';

interface Viewport3DProps {
  screenState: AppScreenState;
  config: AircraftConfig;
  cameraPreset: HangarCameraPreset;
  flightCameraMode: FlightCameraMode;
  activeLab: SimLabTab | null;
  radarRays: RadarRayHit[];
  packedBeamBuffers: PackedBeamBuffers;
  threatSites: ThreatSiteReport[];
  radarAzimuthDeg: number;
  radarElevationDeg: number;
  thermalState: ThermalNodeState;
  fluidMach: number;
  silentGlideToggleSignal: number;
  resetFlightSignal: number;
  muted: boolean;
  onModelReady?: (root: THREE.Group) => void;
  onTelemetryUpdate: (flight: FlightState) => void;
  onFlightOutcome: (flight: FlightState) => void;
  onTogglePause: () => void;
  onToggleBay: () => void;
  onToggleSilentGlide: () => void;
  onCycleCamera: () => void;
  onToggleCarrierBooster: () => void;
  onJettisonCarrier: () => void;
}

const HANGAR_CAMERA_PRESETS: Record<
  HangarCameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  'three-quarter': { pos: [28.5, 13.0, -30], target: [0, 0.2, 2.2] },
  'top-planform': { pos: [0.5, 34, 2.5], target: [0, 0, 1.5] },
  'belly-inspect': { pos: [6.5, -8.5, -14.5], target: [0, -0.4, 0.5] },
  'nose-intake': { pos: [7.5, 2.4, -17.5], target: [0, 0.1, -2.5] },
  'rear-exhaust': { pos: [12, 5.2, 22.0], target: [0, 0.2, 2.5] },
  'rebounce-750m': { pos: [390, 195, -430], target: [0, -40, 0] },
};

const _vForward = new THREE.Vector3();
const _vUp = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vCamTargetPos = new THREE.Vector3();
const _vCamTargetLook = new THREE.Vector3();
const _vLeftTip = new THREE.Vector3();
const _vRightTip = new THREE.Vector3();
const _qFlight = new THREE.Quaternion();
const _dummy = new THREE.Object3D();

export function Viewport3D({
  screenState,
  config,
  cameraPreset,
  flightCameraMode,
  activeLab,
  radarRays,
  packedBeamBuffers,
  threatSites,
  radarAzimuthDeg,
  radarElevationDeg,
  thermalState,
  fluidMach,
  silentGlideToggleSignal,
  resetFlightSignal,
  muted,
  onModelReady,
  onTelemetryUpdate,
  onFlightOutcome,
  onTogglePause,
  onToggleBay,
  onToggleSilentGlide,
  onCycleCamera,
  onToggleCarrierBooster,
  onJettisonCarrier,
}: Viewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const screenRef = useRef<AppScreenState>(screenState);
  const configRef = useRef<AircraftConfig>(config);
  const presetRef = useRef<HangarCameraPreset>(cameraPreset);
  const flightCamRef = useRef<FlightCameraMode>(flightCameraMode);
  const activeLabRef = useRef<SimLabTab | null>(activeLab);
  const radarRaysRef = useRef<RadarRayHit[]>(radarRays);
  const packedBeamsRef = useRef<PackedBeamBuffers>(packedBeamBuffers);
  const threatSitesRef = useRef<ThreatSiteReport[]>(threatSites);
  const radarAnglesRef = useRef({ az: radarAzimuthDeg, el: radarElevationDeg });
  const thermalRef = useRef<ThermalNodeState>(thermalState);
  const fluidMachRef = useRef<number>(fluidMach);
  const callbacksRef = useRef({
    onModelReady,
    onTelemetryUpdate,
    onFlightOutcome,
    onTogglePause,
    onToggleBay,
    onToggleSilentGlide,
    onCycleCamera,
    onToggleCarrierBooster,
    onJettisonCarrier,
  });

  screenRef.current = screenState;
  configRef.current = config;
  presetRef.current = cameraPreset;
  flightCamRef.current = flightCameraMode;
  activeLabRef.current = activeLab;
  radarRaysRef.current = radarRays;
  packedBeamsRef.current = packedBeamBuffers;
  threatSitesRef.current = threatSites;
  radarAnglesRef.current = { az: radarAzimuthDeg, el: radarElevationDeg };
  thermalRef.current = thermalState;
  fluidMachRef.current = fluidMach;
  callbacksRef.current = {
    onModelReady,
    onTelemetryUpdate,
    onFlightOutcome,
    onTogglePause,
    onToggleBay,
    onToggleSilentGlide,
    onCycleCamera,
    onToggleCarrierBooster,
    onJettisonCarrier,
  };

  const audioRef = useRef<FlightAudioEngine | null>(null);
  const flightStateRef = useRef<FlightState>(createInitialFlightState());
  const waypointsRef = useRef<WaypointRing[]>(createWaypointCourse());
  const presetTransitionRef = useRef<{ active: boolean; pos: THREE.Vector3; target: THREE.Vector3 }>({
    active: false,
    pos: new THREE.Vector3(...HANGAR_CAMERA_PRESETS['three-quarter'].pos),
    target: new THREE.Vector3(...HANGAR_CAMERA_PRESETS['three-quarter'].target),
  });
  const liverySyncRef = useRef(config.livery);
  const modelRigRef = useRef<ReturnType<typeof createKaanB2Model> | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const rebuildRadarMeshRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const p = HANGAR_CAMERA_PRESETS[cameraPreset];
    presetTransitionRef.current.pos.set(...p.pos);
    presetTransitionRef.current.target.set(...p.target);
    presetTransitionRef.current.active = true;
    requestRenderRef.current?.();
  }, [cameraPreset]);

  useEffect(() => {
    if (liverySyncRef.current !== config.livery && modelRigRef.current) {
      liverySyncRef.current = config.livery;
      modelRigRef.current.setLivery(config.livery);
      requestRenderRef.current?.();
    }
  }, [config.livery]);

  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    if (silentGlideToggleSignal === 0) return;
    flightStateRef.current.silentGlide = !flightStateRef.current.silentGlide;
    audioRef.current?.playChime('toggle');
    callbacksRef.current.onTelemetryUpdate({ ...flightStateRef.current });
  }, [silentGlideToggleSignal]);

  useEffect(() => {
    if (resetFlightSignal === 0) return;
    flightStateRef.current = createInitialFlightState();
    waypointsRef.current = createWaypointCourse();
    callbacksRef.current.onTelemetryUpdate({ ...flightStateRef.current });
  }, [resetFlightSignal]);

  useEffect(() => {
    rebuildRadarMeshRef.current?.();
    requestRenderRef.current?.();
  }, [radarRays, packedBeamBuffers, threatSites, radarAzimuthDeg, radarElevationDeg, activeLab, config, screenState, thermalState]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    const hangarBg = new THREE.Color(0x0b1019);
    const flightBg = new THREE.Color(0x7ca2c4);
    scene.background = hangarBg.clone();
    scene.fog = new THREE.FogExp2(0x0b1019, 0.0085);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.4, 9500);
    camera.position.set(...HANGAR_CAMERA_PRESETS['three-quarter'].pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 8;
    controls.maxDistance = 52;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.target.set(...HANGAR_CAMERA_PRESETS['three-quarter'].target);
    controls.update();

    controls.addEventListener('start', () => {
      presetTransitionRef.current.active = false;
    });

    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    keyLight.position.set(22, 34, -18);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 90;
    const d = 24;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rimLight.position.set(-20, 12, 26);
    scene.add(rimLight);

    let softbox1: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      softbox1 = new THREE.RectAreaLight(0xffffff, 2.4, 24, 6);
      softbox1.position.set(0, 13, 0);
      softbox1.lookAt(0, 0, 0);
      scene.add(softbox1);
    }

    const aircraftRig = createKaanB2Model(isSoftwareGl, maxAnisotropy, configRef.current.livery);
    modelRigRef.current = aircraftRig;
    scene.add(aircraftRig.root);
    callbacksRef.current.onModelReady?.(aircraftRig.root);

    const hangarStage = createHangarStage(maxAnisotropy);
    scene.add(hangarStage.group);

    const flightWorld = createFlightWorld(waypointsRef.current);
    flightWorld.group.visible = false;
    scene.add(flightWorld.group);

    // Mid-air deep altitude reference grid (shown when Hangar floor drops for belly inspection)
    const midAirGrid = new THREE.GridHelper(64, 16, 0x38bdf8, 0x1e293b);
    midAirGrid.position.y = -11.5;
    midAirGrid.visible = false;
    scene.add(midAirGrid);

    // =========================================================================
    // 3D Radar Emitter, Multi-Site Threat Lines (incl. Bottom!) & 16K Binary Beams
    // =========================================================================
    const radarGroup = new THREE.Group();
    const MAX_PACKED_BEAMS = 16384;
    const MAX_ENV_HOPS = 8192;
    const MAX_HOPS = 640;
    const inPos = new Float32Array(MAX_PACKED_BEAMS * 6);
    const bouncePos = new Float32Array(MAX_ENV_HOPS * 6);
    const bounceNodePos = new Float32Array(MAX_HOPS * 3);
    const outLowPos = new Float32Array(MAX_PACKED_BEAMS * 6);
    const outHighPos = new Float32Array(MAX_PACKED_BEAMS * 6);

    const inGeo = new THREE.BufferGeometry();
    inGeo.setAttribute('position', new THREE.BufferAttribute(inPos, 3));
    const bounceGeo = new THREE.BufferGeometry();
    bounceGeo.setAttribute('position', new THREE.BufferAttribute(bouncePos, 3));
    const bounceNodeGeo = new THREE.BufferGeometry();
    bounceNodeGeo.setAttribute('position', new THREE.BufferAttribute(bounceNodePos, 3));
    const outLowGeo = new THREE.BufferGeometry();
    outLowGeo.setAttribute('position', new THREE.BufferAttribute(outLowPos, 3));
    const outHighGeo = new THREE.BufferGeometry();
    outHighGeo.setAttribute('position', new THREE.BufferAttribute(outHighPos, 3));

    const inMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24 });
    const bounceMat = new THREE.LineBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.68 });
    const bounceNodeMat = new THREE.PointsMaterial({ color: 0xfbbf24, size: 0.22, sizeAttenuation: true });
    const outLowMat = new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.34 });
    const outHighMat = new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.62 });

    const inLines = new THREE.LineSegments(inGeo, inMat);
    const bounceLines = new THREE.LineSegments(bounceGeo, bounceMat);
    const bouncePoints = new THREE.Points(bounceNodeGeo, bounceNodeMat);
    const outLowLines = new THREE.LineSegments(outLowGeo, outLowMat);
    const outHighLines = new THREE.LineSegments(outHighGeo, outHighMat);

    // User Interactive Probe Beacon
    const emitterGeo = new THREE.OctahedronGeometry(0.55, 0);
    const emitterMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true });
    const emitterMesh = new THREE.Mesh(emitterGeo, emitterMat);

    // Multi-Frequency Threat Site Beacons & Sightlines (up to 12 configurable slots)
    const MAX_SITES = 12;
    const siteNodeGeo = new THREE.OctahedronGeometry(0.42, 0);
    const siteMeshes: THREE.Mesh[] = [];
    const siteMats: THREE.MeshBasicMaterial[] = [];
    const siteLines: THREE.Line[] = [];
    const siteLineGeos: THREE.BufferGeometry[] = [];
    const siteLineMats: THREE.LineBasicMaterial[] = [];

    for (let s = 0; s < MAX_SITES; s++) {
      const m = new THREE.MeshBasicMaterial({ color: 0x10b981 });
      const mesh = new THREE.Mesh(siteNodeGeo, m);
      siteMats.push(m);
      siteMeshes.push(mesh);

      const lg = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const lm = new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.65 });
      const line = new THREE.Line(lg, lm);
      siteLineGeos.push(lg);
      siteLineMats.push(lm);
      siteLines.push(line);

      radarGroup.add(mesh, line);
    }

    // 750m (2,460ft) wide x 150m (492ft) tall varied-height terrain rebounce hitbox
    const rebounceBoxGeo = new THREE.BoxGeometry(
      REBOUNCE_BOX_WIDTH_M,
      REBOUNCE_BOX_HEIGHT_M,
      REBOUNCE_BOX_WIDTH_M,
    );
    const rebounceEdges = new THREE.EdgesGeometry(rebounceBoxGeo);
    const rebounceBoxMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.32,
    });
    const rebounceWireBox = new THREE.LineSegments(rebounceEdges, rebounceBoxMat);
    rebounceWireBox.position.y = (REBOUNCE_MIN_Y + REBOUNCE_MAX_Y) * 0.5;
    rebounceBoxGeo.dispose();

    const terrainSegs = 42;
    const terrainGeo = new THREE.PlaneGeometry(
      REBOUNCE_BOX_WIDTH_M,
      REBOUNCE_BOX_WIDTH_M,
      terrainSegs,
      terrainSegs,
    );
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
    const tColors = new Float32Array(tPos.count * 3);
    const tmpColor = new THREE.Color();
    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const vy = sampleRebounceTerrainY(vx, vz);
      tPos.setY(i, vy);
      const hNorm = Math.max(0, Math.min(1, (vy - REBOUNCE_MIN_Y) / REBOUNCE_BOX_HEIGHT_M));
      if (hNorm < 0.45) {
        tmpColor.setRGB(0.06, 0.14 + hNorm * 0.35, 0.28 + hNorm * 0.3);
      } else if (hNorm < 0.78) {
        const k = (hNorm - 0.45) / 0.33;
        tmpColor.setRGB(0.08 + k * 0.14, 0.3 + k * 0.25, 0.42 - k * 0.1);
      } else {
        const k = (hNorm - 0.78) / 0.22;
        tmpColor.setRGB(0.24 + k * 0.65, 0.48 + k * 0.12, 0.25 - k * 0.15);
      }
      tColors[i * 3] = tmpColor.r;
      tColors[i * 3 + 1] = tmpColor.g;
      tColors[i * 3 + 2] = tmpColor.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    const terrainWireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    });
    const terrainWireMesh = new THREE.Mesh(terrainGeo, terrainWireMat);

    radarGroup.add(
      inLines,
      bounceLines,
      bouncePoints,
      outLowLines,
      outHighLines,
      emitterMesh,
      rebounceWireBox,
      terrainMesh,
      terrainWireMesh,
    );
    radarGroup.visible = false;
    scene.add(radarGroup);

    const rebuildRadarVisuals = () => {
      const show =
        screenRef.current === 'hangar' &&
        activeLabRef.current === 'radar' &&
        configRef.current.radarRaysVisible;
      radarGroup.visible = show;
      if (!show) return;

      const az = (radarAnglesRef.current.az * Math.PI) / 180;
      const el = (radarAnglesRef.current.el * Math.PI) / 180;
      emitterMesh.position.set(
        Math.sin(az) * Math.cos(el) * 16.5,
        Math.sin(el) * 16.5,
        -Math.cos(az) * Math.cos(el) * 16.5,
      );

      // Update multi-frequency threat beacons (top, horizon, and below-belly!)
      const sites = threatSitesRef.current;
      for (let s = 0; s < MAX_SITES; s++) {
        const site = sites[s];
        if (!site) {
          siteMeshes[s].visible = false;
          siteLines[s].visible = false;
          continue;
        }
        siteMeshes[s].visible = true;
        siteLines[s].visible = true;
        const [ex, ey, ez] = site.emitterPos3D;
        siteMeshes[s].position.set(ex * 0.88, ey * 0.88, ez * 0.88);
        const colHex =
          site.status === 'SPOTTED'
            ? 0xef4444
            : site.status === 'TRACKING'
            ? 0xf59e0b
            : 0x10b981;
        siteMats[s].color.setHex(colHex);
        siteLineMats[s].color.setHex(colHex);
        siteLineMats[s].opacity = site.status === 'UNDETECTED' ? 0.28 : 0.85;

        const attr = siteLineGeos[s].attributes.position as THREE.BufferAttribute;
        attr.setXYZ(0, ex * 0.88, ey * 0.88, ez * 0.88);
        attr.setXYZ(1, 0, site.hemisphere === 'Bottom / Belly' ? -0.5 : 0.2, 0);
        attr.needsUpdate = true;
      }

      const packed = packedBeamsRef.current;
      const inCount = Math.min(MAX_PACKED_BEAMS, packed.inCount);
      const lowCount = Math.min(MAX_PACKED_BEAMS, packed.outLowCount);
      const highCount = Math.min(MAX_PACKED_BEAMS, packed.outHighCount);
      const envCount = Math.min(MAX_ENV_HOPS, packed.envBounceCount);

      // Zero-GC direct typed-array copy from physics solver into WebGL vertex buffers
      inPos.set(packed.inPos.subarray(0, inCount * 6));
      outLowPos.set(packed.outLowPos.subarray(0, lowCount * 6));
      outHighPos.set(packed.outHighPos.subarray(0, highCount * 6));
      bouncePos.set(packed.envBouncePos.subarray(0, envCount * 6));

      // Scale line opacity inversely with beam density so 2 beams pop brightly and 16,384 beams stay translucent & crisp
      const densityFactor = Math.max(0.085, Math.min(1.0, Math.pow(32 / Math.max(2, inCount), 0.36)));
      inMat.opacity = Math.min(0.75, 0.52 * densityFactor);
      outLowMat.opacity = Math.min(0.85, 0.62 * densityFactor);
      outHighMat.opacity = Math.min(0.95, 0.8 * Math.max(0.18, densityFactor));
      bounceMat.opacity = Math.min(0.78, 0.36 + (1 - densityFactor) * 0.18);

      // Populate multi-bounce junction highlight nodes from sampled diagnostic rays
      const rays = radarRaysRef.current;
      let nodeCount = 0;
      for (let i = 0; i < rays.length && nodeCount < MAX_HOPS; i++) {
        const path = rays[i].path;
        if (!path || path.length < 3) continue;
        for (let k = 1; k < path.length - 1 && nodeCount < MAX_HOPS; k++) {
          const nb = nodeCount * 3;
          bounceNodePos[nb] = path[k][0];
          bounceNodePos[nb + 1] = path[k][1];
          bounceNodePos[nb + 2] = path[k][2];
          nodeCount++;
        }
      }

      inGeo.attributes.position.needsUpdate = true;
      inGeo.setDrawRange(0, inCount * 2);
      bounceGeo.attributes.position.needsUpdate = true;
      bounceGeo.setDrawRange(0, envCount * 2);
      bounceNodeGeo.attributes.position.needsUpdate = true;
      bounceNodeGeo.setDrawRange(0, nodeCount);
      outLowGeo.attributes.position.needsUpdate = true;
      outLowGeo.setDrawRange(0, lowCount * 2);
      outHighGeo.attributes.position.needsUpdate = true;
      outHighGeo.setDrawRange(0, highCount * 2);
    };
    rebuildRadarMeshRef.current = rebuildRadarVisuals;

    // =========================================================================
    // 3D CFD Advected Flow Particles (Zero-GC InstancedMesh around HAN-B2)
    // =========================================================================
    const CFD_COUNT = 140;
    const cfdGeo = new THREE.BoxGeometry(0.08, 0.08, 1.1);
    const cfdMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
    });
    const cfdMesh = new THREE.InstancedMesh(cfdGeo, cfdMat, CFD_COUNT);
    cfdMesh.frustumCulled = false;
    cfdMesh.visible = false;
    scene.add(cfdMesh);

    const cfdParticles = Array.from({ length: CFD_COUNT }, (_, i) => ({
      x: ((i % 14) - 6.5) * 2.4,
      y: (((Math.floor(i / 14) % 5) - 2) * 0.85) + 0.1,
      z: -14 + ((i * 7.3) % 28),
    }));

    const updateCfdParticles = (dt: number) => {
      const showCfd =
        screenRef.current === 'hangar' &&
        (activeLabRef.current === 'fluid' || configRef.current.showAirflow);
      cfdMesh.visible = showCfd;
      if (!showCfd) return;

      const speed = 14 + fluidMachRef.current * 22;
      const flapDef = configRef.current.testElevon;
      for (let i = 0; i < CFD_COUNT; i++) {
        const p = cfdParticles[i];
        p.z += speed * dt;
        if (p.z > 15) p.z = -14;

        // Wing upwash/downwash deflection around airframe chord
        const nearWing = p.z > -4 && p.z < 10 && Math.abs(p.x) < 17;
        const downwash = nearWing ? (p.z > 5 ? flapDef * 1.4 : -0.15) : 0;
        const spanBoost = Math.abs(p.x) > 13 && p.z > 7 ? Math.sin(p.z * 0.8) * 0.45 : 0;

        _dummy.position.set(p.x, p.y + downwash + spanBoost, p.z);
        _dummy.rotation.set(-downwash * 0.28, 0, 0);
        _dummy.scale.set(1, 1, 0.7 + fluidMachRef.current * 0.9);
        _dummy.updateMatrix();
        cfdMesh.setMatrixAt(i, _dummy.matrix);
      }
      cfdMesh.instanceMatrix.needsUpdate = true;
    };

    const audio = new FlightAudioEngine();
    audio.setMuted(muted);
    audioRef.current = audio;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const keysDown = new Set<string>();
    const input: FlightInput = {
      pitchUp: false,
      pitchDown: false,
      rollLeft: false,
      rollRight: false,
      yawLeft: false,
      yawRight: false,
      throttleUp: false,
      throttleDown: false,
      airbrake: false,
    };

    const syncInputFlags = () => {
      input.pitchUp = keysDown.has('KeyS') || keysDown.has('ArrowDown');
      input.pitchDown = keysDown.has('KeyW') || keysDown.has('ArrowUp');
      input.rollLeft = keysDown.has('KeyA') || keysDown.has('ArrowLeft');
      input.rollRight = keysDown.has('KeyD') || keysDown.has('ArrowRight');
      input.yawLeft = keysDown.has('KeyQ');
      input.yawRight = keysDown.has('KeyE');
      input.throttleUp = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
      input.throttleDown = keysDown.has('ControlLeft') || keysDown.has('ControlRight');
      input.airbrake = keysDown.has('KeyF');
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      audio.unlock();

      if (e.repeat) return;
      keysDown.add(e.code);
      syncInputFlags();

      const st = screenRef.current;
      if (st === 'playing') {
        if (e.code === 'KeyP' || e.code === 'Escape') {
          callbacksRef.current.onTogglePause();
        } else if (e.code === 'KeyG') {
          callbacksRef.current.onToggleSilentGlide();
        } else if (e.code === 'KeyB') {
          callbacksRef.current.onToggleBay();
        } else if (e.code === 'KeyC') {
          callbacksRef.current.onCycleCamera();
        } else if (e.code === 'KeyJ') {
          callbacksRef.current.onToggleCarrierBooster();
        } else if (e.code === 'KeyK') {
          callbacksRef.current.onJettisonCarrier();
        }
      } else if (st === 'paused' && (e.code === 'KeyP' || e.code === 'Escape')) {
        callbacksRef.current.onTogglePause();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
      syncInputFlags();
    };

    const clearAllKeys = () => {
      keysDown.clear();
      syncInputFlags();
    };

    const handlePointerUnlock = () => {
      audio.unlock();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearAllKeys);
    renderer.domElement.addEventListener('pointerdown', handlePointerUnlock);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastHudSync = 0;
    let prevScreen: AppScreenState = screenRef.current;
    let prevRingsCleared = 0;
    let outcomeEmitted = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 24);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepFrame(now: number) {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      elapsed += dt;

      const curScreen = screenRef.current;
      const cfg = configRef.current;
      const isFlightMode = curScreen === 'playing' || curScreen === 'paused' || curScreen === 'gameover';

      if (curScreen !== prevScreen) {
        if (isFlightMode) {
          hangarStage.group.visible = false;
          midAirGrid.visible = false;
          flightWorld.group.visible = true;
          radarGroup.visible = false;
          cfdMesh.visible = false;
          controls.enabled = false;
          scene.background = flightBg;
          (scene.fog as THREE.FogExp2).color.copy(flightBg);
          (scene.fog as THREE.FogExp2).density = 0.00022;
          camera.fov = 58;
          camera.updateProjectionMatrix();
          hemiLight.color.setHex(0xdbeafe);
          hemiLight.groundColor.setHex(0x475569);
          hemiLight.intensity = 1.05;
          keyLight.intensity = 2.4;
          if (softbox1) softbox1.visible = false;
          outcomeEmitted = false;
          prevRingsCleared = flightStateRef.current.ringsCleared;

          const fs = flightStateRef.current;
          camera.position.set(fs.x, fs.y + 8, fs.z + 28);
          camera.lookAt(fs.x, fs.y + 1, fs.z - 20);
        } else {
          flightWorld.group.visible = false;
          controls.enabled = true;
          scene.background = hangarBg;
          (scene.fog as THREE.FogExp2).color.copy(hangarBg);
          (scene.fog as THREE.FogExp2).density = 0.0085;
          camera.fov = 44;
          camera.updateProjectionMatrix();
          hemiLight.color.setHex(0x93c5fd);
          hemiLight.groundColor.setHex(0x1e293b);
          hemiLight.intensity = 0.85;
          keyLight.position.set(22, 34, -18);
          keyLight.target.position.set(0, 0, 0);
          keyLight.intensity = 2.2;
          if (softbox1) softbox1.visible = true;

          const p = HANGAR_CAMERA_PRESETS[presetRef.current];
          camera.position.set(...p.pos);
          controls.target.set(...p.target);
          controls.update();
        }
        prevScreen = curScreen;
      }

      if (!isFlightMode) {
        const isRadarWide =
          curScreen === 'hangar' &&
          (activeLabRef.current === 'radar' || presetRef.current === 'rebounce-750m');
        const isMidAirBellyView =
          curScreen === 'hangar' &&
          (cfg.midAirRig || activeLabRef.current === 'radar' || presetRef.current === 'belly-inspect' || presetRef.current === 'rebounce-750m');
        hangarStage.group.visible = !isMidAirBellyView;
        midAirGrid.visible = isMidAirBellyView && !isRadarWide;
        controls.maxPolarAngle = isMidAirBellyView ? Math.PI * 0.96 : Math.PI * 0.56;
        controls.maxDistance = isRadarWide ? 1150 : 62;
        (scene.fog as THREE.FogExp2).density = isRadarWide ? 0.00032 : 0.0085;

        aircraftRig.root.position.set(0, 0, 0);
        aircraftRig.root.rotation.set(0, 0, 0);

        if (curScreen === 'title') {
          aircraftRig.root.rotation.y = Math.sin(elapsed * 0.35) * 0.28 + 0.38;
        } else if (cfg.turntableSpin && activeLabRef.current !== 'radar') {
          aircraftRig.root.rotation.y = elapsed * 0.25;
        }

        const hangarSurfaces = computeControlSurfaces({
          pitch: cfg.testElevon,
          roll: 0,
          yaw: 0,
          airbrake: cfg.testSplitRudder,
          weaponsBayOpen: cfg.weaponsBayOpen,
          landingGearDown: cfg.landingGearDown,
          hooksDeployed: cfg.hooksDeployed,
        });
        aircraftRig.updateVisuals(
          cfg,
          hangarSurfaces,
          cfg.afterburnerGlow,
          false,
          elapsed,
          dt,
          thermalRef.current,
        );

        rebuildRadarVisuals();
        updateCfdParticles(dt);

        if (presetTransitionRef.current.active) {
          if (isSoftwareGl) {
            camera.position.copy(presetTransitionRef.current.pos);
            controls.target.copy(presetTransitionRef.current.target);
            presetTransitionRef.current.active = false;
          } else {
            const alpha = 1 - Math.exp(-8 * dt);
            camera.position.lerp(presetTransitionRef.current.pos, alpha);
            controls.target.lerp(presetTransitionRef.current.target, alpha);
            if (camera.position.distanceTo(presetTransitionRef.current.pos) < 0.08) {
              presetTransitionRef.current.active = false;
            }
          }
        }
        controls.update();
        audio.updateFlightLoop(false, 0, false, 0);
      } else {
        let fs = flightStateRef.current;
        if (curScreen === 'playing') {
          const prevJettison = fs.carrierJettisoned;
          fs = stepFlightSimulation(
            fs,
            input,
            {
              gliderMorph: cfg.gliderMorph,
              weaponsBayOpen: cfg.weaponsBayOpen,
              landingGearDown: false,
              carrierAttached: cfg.carrierAttached,
              carrierBoosterOn: cfg.carrierEnginePower > 0.1,
            },
            waypointsRef.current,
            dt,
          );
          flightStateRef.current = fs;

          if (!prevJettison && fs.carrierJettisoned && cfg.carrierAttached) {
            callbacksRef.current.onJettisonCarrier();
          }

          if (fs.ringsCleared > prevRingsCleared) {
            prevRingsCleared = fs.ringsCleared;
            audio.playChime(fs.outcome === 'mission-complete' ? 'complete' : 'ring');
          }

          if (fs.outcome !== 'none' && !outcomeEmitted) {
            outcomeEmitted = true;
            audio.updateFlightLoop(false, 0, false, 0);
            callbacksRef.current.onFlightOutcome({ ...fs });
          } else {
            audio.updateFlightLoop(true, fs.throttle, fs.silentGlide, fs.speed);
          }
        } else {
          audio.updateFlightLoop(false, 0, false, 0);
        }

        _qFlight.set(fs.qx, fs.qy, fs.qz, fs.qw);
        aircraftRig.root.position.set(fs.x, fs.y, fs.z);
        aircraftRig.root.quaternion.copy(_qFlight);

        const flightCfg = fs.carrierJettisoned
          ? { ...cfg, carrierAttached: false, hooksDeployed: false, carrierEnginePower: 0 }
          : cfg;

        const flightSurfaces = computeControlSurfaces({
          pitch: fs.pitchInput,
          roll: fs.rollInput,
          yaw: fs.yawInput,
          airbrake: fs.airbrakeAmount,
          weaponsBayOpen: cfg.weaponsBayOpen,
          landingGearDown: false,
          hooksDeployed: flightCfg.hooksDeployed,
        });
        aircraftRig.updateVisuals(flightCfg, flightSurfaces, fs.throttle, fs.silentGlide, elapsed, dt);

        flightWorld.updateTerrainCenter(fs.x, fs.z);
        flightWorld.syncWaypoints(waypointsRef.current, elapsed);

        const spanHalf = (0.44 + cfg.gliderMorph * 0.56) * 18.4;
        _vLeftTip.set(-spanHalf, 0.22, 10.2).applyQuaternion(_qFlight).add(aircraftRig.root.position);
        _vRightTip.set(spanHalf, 0.22, 10.2).applyQuaternion(_qFlight).add(aircraftRig.root.position);
        flightWorld.emitContrail(_vLeftTip, _vRightTip, curScreen === 'playing' && fs.speed > 125);
        flightWorld.updateContrails(dt);

        keyLight.position.set(fs.x + 120, fs.y + 180, fs.z - 90);
        keyLight.target.position.set(fs.x, fs.y, fs.z);

        _vForward.set(0, 0, -1).applyQuaternion(_qFlight);
        _vUp.set(0, 1, 0).applyQuaternion(_qFlight);
        _vRight.set(1, 0, 0).applyQuaternion(_qFlight);

        const camMode = flightCamRef.current;
        if (camMode === 'chase') {
          _vCamTargetPos
            .copy(aircraftRig.root.position)
            .addScaledVector(_vForward, -29)
            .addScaledVector(_vUp, 7.5);
          _vCamTargetLook.copy(aircraftRig.root.position).addScaledVector(_vForward, 40);
          const camDamp = 1 - Math.exp(-9.5 * dt);
          camera.position.lerp(_vCamTargetPos, camDamp);
          camera.lookAt(_vCamTargetLook);
          const targetFov = 54 + Math.max(0, fs.mach - 0.65) * 16;
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 5, dt);
          camera.updateProjectionMatrix();
        } else if (camMode === 'wingtip') {
          _vCamTargetPos
            .copy(aircraftRig.root.position)
            .addScaledVector(_vRight, 19.5)
            .addScaledVector(_vUp, 3.8)
            .addScaledVector(_vForward, -9);
          _vCamTargetLook.copy(aircraftRig.root.position).addScaledVector(_vForward, 22);
          camera.position.lerp(_vCamTargetPos, 1 - Math.exp(-14 * dt));
          camera.lookAt(_vCamTargetLook);
        } else {
          _vCamTargetPos
            .copy(aircraftRig.root.position)
            .addScaledVector(_vForward, 11.2)
            .addScaledVector(_vUp, 1.3);
          _vCamTargetLook.copy(aircraftRig.root.position).addScaledVector(_vForward, 180);
          camera.position.copy(_vCamTargetPos);
          camera.lookAt(_vCamTargetLook);
        }

        if (now - lastHudSync > 100 && curScreen === 'playing') {
          lastHudSync = now;
          callbacksRef.current.onTelemetryUpdate({ ...fs });
        }
      }

      renderer.render(scene, camera);
    }

    function needsContinuousLoop(): boolean {
      const s = screenRef.current;
      if (s === 'playing') return true;
      if (s === 'title') return !isSoftwareGl;
      if (s === 'hangar') {
        return (
          configRef.current.turntableSpin ||
          configRef.current.afterburnerGlow > 0.05 ||
          configRef.current.carrierEnginePower > 0.05 ||
          activeLabRef.current === 'fluid' ||
          configRef.current.showAirflow ||
          presetTransitionRef.current.active
        );
      }
      return false;
    }

    let loopRunning = false;
    function tick() {
      if (disposed) return;
      if (!needsContinuousLoop() && !renderDirty) {
        loopRunning = false;
        return;
      }
      renderDirty = false;
      stepFrame(performance.now());
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    function requestRender() {
      if (disposed) return;
      renderDirty = true;
      if (needsContinuousLoop()) {
        if (!loopRunning) {
          loopRunning = true;
          lastTime = performance.now();
          tick();
        }
        return;
      }
      if (loopRunning || renderBusy) {
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        stepFrame(performance.now());
        const done = () => {
          renderBusy = false;
          if (renderDirty || needsContinuousLoop()) {
            requestRender();
          }
        };
        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', () => {
      if (screenRef.current === 'title' || screenRef.current === 'hangar') {
        requestRender();
      }
    });

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearAllKeys);
      renderer.domElement.removeEventListener('pointerdown', handlePointerUnlock);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      inGeo.dispose();
      bounceGeo.dispose();
      bounceNodeGeo.dispose();
      outLowGeo.dispose();
      outHighGeo.dispose();
      emitterGeo.dispose();
      siteNodeGeo.dispose();
      siteLineGeos.forEach((g) => g.dispose());
      siteLineMats.forEach((m) => m.dispose());
      siteMats.forEach((m) => m.dispose());
      inMat.dispose();
      bounceMat.dispose();
      bounceNodeMat.dispose();
      outLowMat.dispose();
      outHighMat.dispose();
      emitterMat.dispose();
      cfdGeo.dispose();
      cfdMat.dispose();
      controls.dispose();
      aircraftRig.dispose();
      hangarStage.dispose();
      flightWorld.dispose();
      audio.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="viewport-3d"
      className="fixed inset-0 w-full h-full overflow-hidden bg-[#090d14]"
    />
  );
}
