import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  TERRAIN_HALF_SIZE,
  WATER_LEVEL,
  getLandCoverZone,
  getRiverCenterX,
  getRiverHalfWidth,
  getTerrainHeight,
} from '../lib/terrainMath';
import type {
  GridAsset,
  GridConnection,
  TopologyReport,
  VoltageTier,
} from '../types/grid';
import {
  buildAssetMeshGroup,
  createAssetMaterialLibrary,
  getConductorAttachHeight,
  getVoltageColor,
} from './assetModels';

export type CameraPresetKey =
  | 'maseru_overview'
  | 'maseru_central'
  | 'mohokare_crossing'
  | 'ha_mapale'
  | 'top_down';

export type InteractionToolMode = 'inspect' | 'register_asset' | 'connect_line' | 'measure';

interface ScreenBadge {
  id: string;
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  tone: 'online' | 'inspected' | 'alert' | 'landmark';
  assetId?: string;
  isCriticalAlert?: boolean;
}

interface MaseruSceneProps {
  assets: GridAsset[];
  connections: GridConnection[];
  topology: TopologyReport | null;
  selectedAssetId: string | null;
  pendingConnectFromId: string | null;
  toolMode: InteractionToolMode;
  showLandCover: boolean;
  showLabels: boolean;
  voltageFilter: VoltageTier | 'all';
  showOnlyAlerts: boolean;
  cameraPreset: { key: CameraPresetKey; nonce: number };
  zoomDelta: { dir: 1 | -1; nonce: number };
  onSelectAsset: (assetId: string | null) => void;
  onPickTerrainPoint: (point: { x: number; z: number }) => void;
  onMeasureResult?: (meters: number | null) => void;
}

const CAMERA_PRESETS: Record<
  CameraPresetKey,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  maseru_overview: { pos: [-78, 56, 108], target: [-4, 4, 14] },
  maseru_central: { pos: [-84, 34, 62], target: [-38, 4, 18] },
  mohokare_crossing: { pos: [8, 36, 48], target: [42, 4, 4] },
  ha_mapale: { pos: [14, 32, 102], target: [46, 5, 58] },
  top_down: { pos: [-4, 165, 22], target: [-4, 4, 14] },
};

// Reusable math objects at module scope (zero GC in render loop)
const _projVec = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function MaseruScene({
  assets,
  connections,
  topology,
  selectedAssetId,
  pendingConnectFromId,
  toolMode,
  showLandCover,
  showLabels,
  voltageFilter,
  showOnlyAlerts,
  cameraPreset,
  zoomDelta,
  onSelectAsset,
  onPickTerrainPoint,
  onMeasureResult,
}: MaseruSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [badges, setBadges] = useState<ScreenBadge[]>([]);
  const [measurePoints, setMeasurePoints] = useState<Array<{ x: number; z: number }>>([]);

  // Mutable refs so scene stays mounted across React UI changes
  const propsRef = useRef({
    assets,
    connections,
    topology,
    selectedAssetId,
    pendingConnectFromId,
    toolMode,
    showLandCover,
    showLabels,
    voltageFilter,
    showOnlyAlerts,
    onSelectAsset,
    onPickTerrainPoint,
    onMeasureResult,
  });
  propsRef.current = {
    assets,
    connections,
    topology,
    selectedAssetId,
    pendingConnectFromId,
    toolMode,
    showLandCover,
    showLabels,
    voltageFilter,
    showOnlyAlerts,
    onSelectAsset,
    onPickTerrainPoint,
    onMeasureResult,
  };

  const sceneApiRef = useRef<{
    rebuildInfrastructure: () => void;
    recolorTerrain: (landCover: boolean) => void;
    flyToPreset: (preset: CameraPresetKey) => void;
    zoomCamera: (dir: 1 | -1) => void;
    updateMeasureVisual: (pts: Array<{ x: number; z: number }>) => void;
    requestRender: () => void;
  } | null>(null);

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL rendering is unavailable on this browser context.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = mount.clientWidth || 1280;
    const height = mount.clientHeight || 720;
    renderer.setSize(width, height);
    mount.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D graphics context paused. Reload or switch view to restore.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const skyColor = new THREE.Color(0xcbd9ea);
    scene.background = skyColor;
    scene.fog = new THREE.FogExp2(0xcbd9ea, 0.0024);

    // Studio environment reflection for metallic pylons & transformer housings
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.5, 600);
    const initial = CAMERA_PRESETS.maseru_overview;
    camera.position.set(...initial.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initial.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.07;
    controls.minDistance = 18;
    controls.maxDistance = 240;
    controls.update();

    // Three-point warm/cool outdoor highland lighting rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x6b5b3e, 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff4dc, 1.85);
    sunLight.position.set(85, 110, 60);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.left = -130;
    sunLight.shadow.camera.right = 130;
    sunLight.shadow.camera.top = 130;
    sunLight.shadow.camera.bottom = -130;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 320;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.03;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0xbfdbfe, 0.45);
    rimLight.position.set(-90, 45, -80);
    scene.add(rimLight);

    // ── 1. Maseru Terrain Mesh ──
    const segs = 136;
    const terrainGeo = new THREE.PlaneGeometry(
      TERRAIN_HALF_SIZE * 2,
      TERRAIN_HALF_SIZE * 2,
      segs,
      segs,
    );
    terrainGeo.rotateX(-Math.PI / 2);

    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colorArray = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const vy = getTerrainHeight(vx, vz);
      posAttr.setY(i, vy);
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
    terrainGeo.computeVertexNormals();

    function applyTerrainColors(useLandCover: boolean) {
      const colAttr = terrainGeo.attributes.color as THREE.BufferAttribute;
      const c = new THREE.Color();
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);

        if (useLandCover) {
          // ReNOKA / FAO Lesotho Land Cover Dashboard Palette
          const zone = getLandCoverZone(vx, vz);
          switch (zone) {
            case 'water':
              c.setHex(0x2563eb);
              break;
            case 'riparian':
              c.setHex(0x16a34a);
              break;
            case 'urban_built':
              c.setHex(0x94a3b8);
              break;
            case 'cropland_basin':
              c.setHex(0xeab308);
              break;
            case 'highland_grassland':
              c.setHex(0x65a30d);
              break;
            case 'rocky_escarpment':
              c.setHex(0x78716c);
              break;
          }
        } else {
          // Natural Maloti Highland / Maseru Sandstone & Grass
          const zone = getLandCoverZone(vx, vz);
          const micro = (Math.sin(vx * 0.21 + vz * 0.18) + 1) * 0.5;
          if (zone === 'water') {
            c.setHex(0x4a5d52);
          } else if (zone === 'riparian') {
            c.setRGB(0.32 + micro * 0.05, 0.44 + micro * 0.06, 0.25);
          } else if (zone === 'urban_built') {
            c.setRGB(0.49 + micro * 0.04, 0.47 + micro * 0.04, 0.41);
          } else if (vy > 16) {
            c.setRGB(0.48 + micro * 0.06, 0.43 + micro * 0.05, 0.34);
          } else {
            c.setRGB(0.38 + micro * 0.08, 0.45 + micro * 0.06, 0.27);
          }
        }
        colAttr.setXYZ(i, c.r, c.g, c.b);
      }
      colAttr.needsUpdate = true;
    }
    applyTerrainColors(propsRef.current.showLandCover);

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: false,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.layers.enable(2); // Layer 2 for terrain placement raycasting
    scene.add(terrainMesh);

    // ── 2. Mohokare (Caledon) River Water Surface ──
    const riverGeo = new THREE.PlaneGeometry(
      TERRAIN_HALF_SIZE * 2,
      TERRAIN_HALF_SIZE * 2,
      64,
      64,
    );
    riverGeo.rotateX(-Math.PI / 2);
    const riverMat = new THREE.MeshPhysicalMaterial({
      color: 0x2b6cb0,
      roughness: 0.14,
      metalness: 0.15,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      transparent: true,
      opacity: 0.88,
    });
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.position.y = WATER_LEVEL;
    scene.add(riverMesh);

    // ── 3. Maseru Road Network Ribbons (Moshoeshoe Rd, Kingsway, Orpen Rd, Ha Mapale Rd) ──
    const roadGroup = new THREE.Group();
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x3b3e45,
      roughness: 0.85,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const roadPaths: Array<Array<[number, number]>> = [
      // Moshoeshoe Road corridor
      [
        [-82, 34],
        [-58, 28],
        [-34, 18],
        [-18, 24],
        [-4, 34],
      ],
      // Kingsway & Orpen Rd
      [
        [-34, 18],
        [-16, 32],
        [4, 46],
        [28, 54],
        [58, 70],
      ],
      // Northern Bypass toward Mohokare crossing
      [
        [-64, 12],
        [-28, -4],
        [10, -18],
        [42, -10],
        [68, 8],
        [88, 36],
      ],
    ];
    const roadGeos: THREE.BufferGeometry[] = [];
    for (const pts of roadPaths) {
      const vecs = pts.map(([rx, rz]) => new THREE.Vector3(rx, getTerrainHeight(rx, rz) + 0.14, rz));
      const curve = new THREE.CatmullRomCurve3(vecs);
      const sampled = curve.getPoints(48).map((p) => {
        p.y = getTerrainHeight(p.x, p.z) + 0.14;
        return p;
      });
      const smoothCurve = new THREE.CatmullRomCurve3(sampled);
      const tube = new THREE.TubeGeometry(smoothCurve, 48, 0.72, 6, false);
      tube.scale(1, 0.15, 1);
      // Re-ground flattened tube vertices accurately
      const tPos = tube.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < tPos.count; i++) {
        const px = tPos.getX(i);
        const pz = tPos.getZ(i);
        tPos.setY(i, getTerrainHeight(px, pz) + 0.14);
      }
      tube.computeVertexNormals();
      roadGeos.push(tube);
      const roadMesh = new THREE.Mesh(tube, roadMat);
      roadMesh.receiveShadow = true;
      roadGroup.add(roadMesh);
    }
    scene.add(roadGroup);

    // ── 4. Instanced Maseru Urban & Peri-Urban Structures (InstancedMesh) ──
    const houseGeo = new THREE.BoxGeometry(1.7, 1.15, 1.4);
    houseGeo.translate(0, 0.575, 0);
    const houseMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.05,
    });
    const buildingClusters: Array<{ cx: number; cz: number; count: number; spread: number }> = [
      { cx: -32, cz: 22, count: 28, spread: 24 },
      { cx: -52, cz: 34, count: 22, spread: 20 },
      { cx: 4, cz: 46, count: 24, spread: 20 },
      { cx: 46, cz: 58, count: 32, spread: 26 },
      { cx: 68, cz: 4, count: 16, spread: 16 },
      { cx: -22, cz: -20, count: 14, spread: 18 },
    ];
    const buildingTransforms: Array<{ x: number; z: number; rot: number; sx: number; sy: number; sz: number; tint: number }> = [];
    let seedVal = 42;
    const nextRand = () => {
      seedVal = (seedVal * 1664525 + 1013904223) % 4294967296;
      return seedVal / 4294967296;
    };
    const tintOptions = [0xd6d3d1, 0xcbd5e1, 0xbfa98e, 0xa8a29e, 0xe2e8f0];
    for (const cluster of buildingClusters) {
      for (let i = 0; i < cluster.count; i++) {
        const bx = cluster.cx + (nextRand() - 0.5) * cluster.spread * 2;
        const bz = cluster.cz + (nextRand() - 0.5) * cluster.spread * 2;
        const riverDist = Math.abs(bx - getRiverCenterX(bz));
        if (riverDist < getRiverHalfWidth(bz) + 5) continue;
        buildingTransforms.push({
          x: bx,
          z: bz,
          rot: nextRand() * Math.PI * 2,
          sx: 0.85 + nextRand() * 0.9,
          sy: 0.8 + nextRand() * 0.9,
          sz: 0.85 + nextRand() * 0.8,
          tint: tintOptions[Math.floor(nextRand() * tintOptions.length)],
        });
      }
    }
    const instancedBuildings = new THREE.InstancedMesh(
      houseGeo,
      houseMat,
      buildingTransforms.length,
    );
    instancedBuildings.castShadow = !isSoftwareGl;
    instancedBuildings.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    buildingTransforms.forEach((b, idx) => {
      const y = getTerrainHeight(b.x, b.z);
      dummy.position.set(b.x, y - 0.05, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      instancedBuildings.setMatrixAt(idx, dummy.matrix);
      instancedBuildings.setColorAt(idx, tmpColor.setHex(b.tint));
    });
    instancedBuildings.instanceMatrix.needsUpdate = true;
    if (instancedBuildings.instanceColor) instancedBuildings.instanceColor.needsUpdate = true;
    instancedBuildings.computeBoundingSphere();
    scene.add(instancedBuildings);

    // ── 5. Dynamic Infrastructure Group (Assets + Catenary/Underground Lines) ──
    const matLib = createAssetMaterialLibrary();
    const infraGroup = new THREE.Group();
    scene.add(infraGroup);
    const dynamicDisposables: Array<{ dispose: () => void }> = [];
    const clickableMeshes: THREE.Object3D[] = [];

    // Measurement overlay group
    const measureGroup = new THREE.Group();
    scene.add(measureGroup);
    const measureDisposables: Array<{ dispose: () => void }> = [];

    function updateMeasureVisual(pts: Array<{ x: number; z: number }>) {
      while (measureGroup.children.length > 0) {
        measureGroup.remove(measureGroup.children[0]);
      }
      while (measureDisposables.length > 0) {
        measureDisposables.pop()?.dispose();
      }
      if (pts.length === 0) return;

      const markerGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.4, 12);
      const markerMat = new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.5,
      });
      measureDisposables.push(markerGeo, markerMat);

      for (const p of pts) {
        const m = new THREE.Mesh(markerGeo, markerMat);
        m.position.set(p.x, getTerrainHeight(p.x, p.z) + 0.7, p.z);
        measureGroup.add(m);
      }

      if (pts.length === 2) {
        const p0 = new THREE.Vector3(pts[0].x, getTerrainHeight(pts[0].x, pts[0].z) + 0.5, pts[0].z);
        const p1 = new THREE.Vector3(pts[1].x, getTerrainHeight(pts[1].x, pts[1].z) + 0.5, pts[1].z);
        const lineGeo = new THREE.BufferGeometry().setFromPoints([p0, p1]);
        const lineMat = new THREE.LineBasicMaterial({ color: 0x2563eb });
        measureDisposables.push(lineGeo, lineMat);
        measureGroup.add(new THREE.Line(lineGeo, lineMat));
      }
      requestRender();
    }

    function rebuildInfrastructure() {
      const {
        assets: currAssets,
        connections: currConns,
        topology: currTopo,
        selectedAssetId: selId,
        pendingConnectFromId: pendId,
        voltageFilter: vFilter,
        showOnlyAlerts: onlyAlerts,
      } = propsRef.current;

      while (infraGroup.children.length > 0) {
        infraGroup.remove(infraGroup.children[0]);
      }
      while (dynamicDisposables.length > 0) {
        dynamicDisposables.pop()?.dispose();
      }
      clickableMeshes.length = 0;

      const alertAssetIds = new Set<string>();
      if (currTopo) {
        for (const issue of currTopo.issues) {
          if (issue.severity === 'critical' || issue.severity === 'warning') {
            for (const aid of issue.affectedAssetIds) alertAssetIds.add(aid);
          }
        }
      }

      const visibleAssets = currAssets.filter((a) => {
        if (vFilter !== 'all' && a.voltageTier !== vFilter) return false;
        if (onlyAlerts && !alertAssetIds.has(a.id) && a.status !== 'fault') return false;
        return true;
      });
      const visibleMap = new Map<string, GridAsset>();
      for (const a of visibleAssets) visibleMap.set(a.id, a);

      for (const asset of visibleAssets) {
        const y = getTerrainHeight(asset.x, asset.z);
        const isSelected = asset.id === selId || asset.id === pendId;
        const hasAlert = alertAssetIds.has(asset.id);
        const meshGroup = buildAssetMeshGroup(asset, matLib, isSelected, hasAlert);
        meshGroup.position.set(asset.x, y, asset.z);
        infraGroup.add(meshGroup);

        meshGroup.traverse((child) => {
          if (child.layers.isEnabled(1)) {
            clickableMeshes.push(child);
          }
          const m = child as THREE.Mesh;
          if (m.isMesh && m.geometry && !dynamicDisposables.includes(m.geometry)) {
            dynamicDisposables.push(m.geometry);
          }
        });
      }

      // Render connections (overhead catenary tubes & underground dashed conduits)
      for (const conn of currConns) {
        const from = visibleMap.get(conn.fromAssetId);
        const to = visibleMap.get(conn.toAssetId);
        if (!from || !to) continue;
        if (vFilter !== 'all' && conn.voltageTier !== vFilter) continue;

        const colorHex = getVoltageColor(conn.voltageTier, conn.status);

        if (conn.routeType === 'underground') {
          const pts: THREE.Vector3[] = [];
          const steps = 16;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const lx = THREE.MathUtils.lerp(from.x, to.x, t);
            const lz = THREE.MathUtils.lerp(from.z, to.z, t);
            pts.push(new THREE.Vector3(lx, getTerrainHeight(lx, lz) + 0.28, lz));
          }
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          const mat = new THREE.LineDashedMaterial({
            color: conn.status === 'fault' ? 0xef4444 : 0x38bdf8,
            dashSize: 1.4,
            gapSize: 0.7,
          });
          const line = new THREE.Line(geo, mat);
          line.computeLineDistances();
          infraGroup.add(line);
          dynamicDisposables.push(geo, mat);
        } else {
          const y1 = getTerrainHeight(from.x, from.z) + getConductorAttachHeight(from);
          const y2 = getTerrainHeight(to.x, to.z) + getConductorAttachHeight(to);
          const spanDist = Math.hypot(from.x - to.x, from.z - to.z);
          const sag = Math.min(2.6, spanDist * 0.045);

          const pStart = new THREE.Vector3(from.x, y1, from.z);
          const pMid = new THREE.Vector3(
            (from.x + to.x) / 2,
            (y1 + y2) / 2 - sag,
            (from.z + to.z) / 2,
          );
          const pEnd = new THREE.Vector3(to.x, y2, to.z);

          const curve = new THREE.CatmullRomCurve3([pStart, pMid, pEnd]);
          const radius = conn.voltageTier === '132kV' ? 0.16 : conn.voltageTier === '33kV' ? 0.13 : 0.095;
          const tubeGeo = new THREE.TubeGeometry(curve, 18, radius, 6, false);
          const lineMat = new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: conn.status === 'fault' ? 0.9 : 0.65,
            roughness: 0.3,
          });
          const tubeMesh = new THREE.Mesh(tubeGeo, lineMat);
          infraGroup.add(tubeMesh);
          dynamicDisposables.push(tubeGeo, lineMat);
        }
      }

      requestRender();
    }

    // ── 6. World-to-Screen Semantic Labels Projection ──
    function computeScreenBadges() {
      if (!propsRef.current.showLabels) {
        setBadges([]);
        return;
      }
      const w = renderer.domElement.clientWidth;
      const h = renderer.domElement.clientHeight;
      if (w === 0 || h === 0) return;

      const nextBadges: ScreenBadge[] = [];
      const currTopo = propsRef.current.topology;
      const criticalIds = new Set<string>();
      if (currTopo) {
        for (const issue of currTopo.issues) {
          if (issue.severity === 'critical' || issue.type === 'proximity_without_connection') {
            for (const id of issue.affectedAssetIds) criticalIds.add(id);
          }
        }
      }

      for (const asset of propsRef.current.assets) {
        if (propsRef.current.voltageFilter !== 'all' && asset.voltageTier !== propsRef.current.voltageFilter) {
          continue;
        }
        const isHero =
          asset.type === 'substation' ||
          asset.id === propsRef.current.selectedAssetId ||
          asset.status === 'fault' ||
          asset.status === 'maintenance_required' ||
          asset.code === 'LEC-PYL-L405' ||
          asset.code === 'LEC-PYL-045';

        if (!isHero) continue;

        const worldY = getTerrainHeight(asset.x, asset.z) + getConductorAttachHeight(asset) + 2.2;
        _projVec.set(asset.x, worldY, asset.z);
        _projVec.project(camera);

        if (_projVec.z > 1 || _projVec.z < -1) continue;
        const sx = ((_projVec.x + 1) / 2) * w;
        const sy = (-(_projVec.y - 1) / 2) * h;
        if (sx < 60 || sx > w - 60 || sy < 50 || sy > h - 90) continue;

        const isFaultOrAlert =
          asset.status === 'fault' ||
          asset.status === 'maintenance_required' ||
          criticalIds.has(asset.id);

        let sublabel = 'Online';
        let tone: ScreenBadge['tone'] = 'online';
        if (asset.status === 'fault') {
          sublabel = 'Fault Alert';
          tone = 'alert';
        } else if (asset.status === 'maintenance_required' || !asset.verified) {
          sublabel = 'Verification Required';
          tone = 'alert';
        } else if (asset.type === 'pylon') {
          sublabel = 'Inspected';
          tone = 'inspected';
        }

        nextBadges.push({
          id: `badge-${asset.id}`,
          x: Math.round(sx),
          y: Math.round(sy),
          label: asset.name,
          sublabel,
          tone,
          assetId: asset.id,
          isCriticalAlert: isFaultOrAlert,
        });
      }

      // Add Mohokare (Caledon) River geographic landmark
      _projVec.set(38, WATER_LEVEL + 1.5, -2);
      _projVec.project(camera);
      if (_projVec.z <= 1 && _projVec.z >= -1) {
        const rx = ((_projVec.x + 1) / 2) * w;
        const ry = (-(_projVec.y - 1) / 2) * h;
        if (rx > 80 && rx < w - 80 && ry > 60 && ry < h - 90) {
          nextBadges.push({
            id: 'badge-mohokare-river',
            x: Math.round(rx),
            y: Math.round(ry),
            label: 'Mohokare (Caledon) River',
            tone: 'landmark',
          });
        }
      }

      setBadges(nextBadges);
    }

    // ── 7. Smooth Camera Transition & Coalesced On-Demand Render Loop ──
    let transitionActive = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function flyToPreset(preset: CameraPresetKey) {
      const cfg = CAMERA_PRESETS[preset];
      _targetPos.set(...cfg.pos);
      _targetLook.set(...cfg.target);
      transitionActive = true;
      requestRender();
    }

    function zoomCamera(dir: 1 | -1) {
      transitionActive = false;
      const offset = camera.position.clone().sub(controls.target);
      const factor = dir > 0 ? 0.8 : 1.25;
      offset.multiplyScalar(factor);
      const dist = offset.length();
      if (dist >= controls.minDistance && dist <= controls.maxDistance) {
        camera.position.copy(controls.target).add(offset);
        controls.update();
        requestRender();
      }
    }

    controls.addEventListener('start', () => {
      transitionActive = false;
    });
    controls.addEventListener('change', () => {
      requestRender();
    });

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const delta = Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;

        if (transitionActive) {
          const lambda = 6.5;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, lambda, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, lambda, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, lambda, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, lambda, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, lambda, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, lambda, delta);

          const remaining =
            camera.position.distanceTo(_targetPos) + controls.target.distanceTo(_targetLook);
          if (remaining < 0.25) {
            camera.position.copy(_targetPos);
            controls.target.copy(_targetLook);
            transitionActive = false;
          } else {
            renderDirty = true;
          }
        }

        const needsDamping = controls.update();
        if (needsDamping) renderDirty = true;

        renderer.render(scene, camera);
        computeScreenBadges();

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    // ── 8. Raycasting Click Handler ──
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 6) return; // Ignore orbit drags

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const mode = propsRef.current.toolMode;

      if (mode === 'register_asset' || mode === 'measure') {
        raycaster.layers.set(2);
        const hits = raycaster.intersectObject(terrainMesh, false);
        if (hits.length > 0) {
          const pt = hits[0].point;
          const clamped = {
            x: Number(Math.max(-132, Math.min(132, pt.x)).toFixed(2)),
            z: Number(Math.max(-132, Math.min(132, pt.z)).toFixed(2)),
          };
          if (mode === 'register_asset') {
            propsRef.current.onPickTerrainPoint(clamped);
          } else {
            setMeasurePoints((prev) => {
              const next = prev.length >= 2 ? [clamped] : [...prev, clamped];
              if (next.length === 2) {
                const distM = Math.round(
                  Math.hypot(next[1].x - next[0].x, next[1].z - next[0].z) * 20,
                );
                propsRef.current.onMeasureResult?.(distM);
              } else {
                propsRef.current.onMeasureResult?.(null);
              }
              updateMeasureVisual(next);
              return next;
            });
          }
        }
        return;
      }

      // Inspect or connect_line mode: raycast infrastructure hitboxes on layer 1
      raycaster.layers.set(1);
      const assetHits = raycaster.intersectObjects(clickableMeshes, false);
      if (assetHits.length > 0) {
        const hitId = assetHits[0].object.userData.assetId as string | undefined;
        if (hitId) {
          propsRef.current.onSelectAsset(hitId);
          return;
        }
      }
      if (mode === 'inspect') {
        propsRef.current.onSelectAsset(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ── 9. Resize Observer ──
    const handleResize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(mount);

    sceneApiRef.current = {
      rebuildInfrastructure,
      recolorTerrain: (landCover: boolean) => {
        applyTerrainColors(landCover);
        requestRender();
      },
      flyToPreset,
      zoomCamera,
      updateMeasureVisual,
      requestRender,
    };

    // Initial infrastructure build & shader pre-warm
    rebuildInfrastructure();
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();

      terrainGeo.dispose();
      terrainMat.dispose();
      riverGeo.dispose();
      riverMat.dispose();
      roadMat.dispose();
      for (const g of roadGeos) g.dispose();
      houseGeo.dispose();
      houseMat.dispose();
      matLib.dispose();
      envTarget.dispose();
      for (const d of dynamicDisposables) d.dispose();
      for (const d of measureDisposables) d.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      sceneApiRef.current = null;
    };
  }, []);

  // Sync dynamic props without tearing down WebGL context
  useEffect(() => {
    sceneApiRef.current?.rebuildInfrastructure();
  }, [assets, connections, topology, selectedAssetId, pendingConnectFromId, voltageFilter, showOnlyAlerts]);

  useEffect(() => {
    sceneApiRef.current?.recolorTerrain(showLandCover);
  }, [showLandCover]);

  useEffect(() => {
    sceneApiRef.current?.requestRender();
  }, [showLabels]);

  useEffect(() => {
    if (cameraPreset.nonce > 0) {
      sceneApiRef.current?.flyToPreset(cameraPreset.key);
    }
  }, [cameraPreset]);

  useEffect(() => {
    if (zoomDelta.nonce > 0) {
      sceneApiRef.current?.zoomCamera(zoomDelta.dir);
    }
  }, [zoomDelta]);

  useEffect(() => {
    if (toolMode !== 'measure' && measurePoints.length > 0) {
      setMeasurePoints([]);
      sceneApiRef.current?.updateMeasureVisual([]);
      onMeasureResult?.(null);
    }
  }, [toolMode, measurePoints.length, onMeasureResult]);

  if (webglError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-900 text-slate-200 p-8 text-center">
        <div className="max-w-md space-y-2">
          <p className="font-semibold text-base">3D Viewport Unavailable</p>
          <p className="text-sm text-slate-400">{webglError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-200">
      <div
        ref={containerRef}
        className={`w-full h-full ${
          toolMode === 'register_asset' || toolMode === 'measure'
            ? 'cursor-crosshair'
            : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Semantic World-to-Screen DOM Callout Layer */}
      {showLabels && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {badges.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => b.assetId && onSelectAsset(b.assetId)}
              style={{
                transform: `translate(${b.x}px, ${b.y}px) translate(-50%, -100%)`,
              }}
              className={`absolute top-0 left-0 pointer-events-auto text-left transition-opacity duration-150 ${
                b.tone === 'landmark'
                  ? 'bg-slate-900/80 text-white px-2.5 py-1 rounded text-[11px] font-medium border border-white/15 cursor-default'
                  : b.tone === 'alert'
                    ? 'bg-white/95 text-slate-900 px-2.5 py-1 rounded-md shadow-md border border-red-300 hover:border-red-500 flex items-center gap-1.5'
                    : 'bg-white/92 text-slate-900 px-2.5 py-1 rounded-md shadow-sm border border-slate-200 hover:border-blue-600'
              }`}
            >
              {b.isCriticalAlert && b.tone === 'alert' && (
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold shrink-0">
                  !
                </span>
              )}
              <span className="block leading-tight">
                <span className="text-[11px] font-semibold whitespace-nowrap block">
                  {b.label}
                </span>
                {b.sublabel && (
                  <span
                    className={`text-[10px] font-medium whitespace-nowrap block ${
                      b.tone === 'online'
                        ? 'text-emerald-700'
                        : b.tone === 'inspected'
                          ? 'text-blue-700'
                          : 'text-red-600'
                    }`}
                  >
                    {b.sublabel}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
