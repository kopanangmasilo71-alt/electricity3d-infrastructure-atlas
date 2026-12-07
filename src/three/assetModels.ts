import * as THREE from 'three';
import type { GridAsset, VoltageTier } from '../types/grid';

export interface AssetMaterialLibrary {
  concrete: THREE.MeshStandardMaterial;
  galvanizedSteel: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  timberPole: THREE.MeshStandardMaterial;
  insulatorCeramic: THREE.MeshPhysicalMaterial;
  transformerBlue: THREE.MeshStandardMaterial;
  cabinetGrey: THREE.MeshStandardMaterial;
  copperAccent: THREE.MeshStandardMaterial;
  statusOnline: THREE.MeshStandardMaterial;
  statusWarning: THREE.MeshStandardMaterial;
  statusFault: THREE.MeshStandardMaterial;
  hitboxMaterial: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createAssetMaterialLibrary(): AssetMaterialLibrary {
  const concrete = new THREE.MeshStandardMaterial({
    color: 0xb8b5ad,
    roughness: 0.9,
    metalness: 0.05,
  });
  const galvanizedSteel = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.35,
    metalness: 0.85,
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.78,
  });
  const timberPole = new THREE.MeshStandardMaterial({
    color: 0x5c4033,
    roughness: 0.88,
    metalness: 0.04,
  });
  const insulatorCeramic = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    roughness: 0.18,
    metalness: 0.05,
    clearcoat: 0.8,
    clearcoatRoughness: 0.15,
  });
  const transformerBlue = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.48,
    metalness: 0.62,
  });
  const cabinetGrey = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.52,
    metalness: 0.45,
  });
  const copperAccent = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.28,
    metalness: 0.9,
  });
  const statusOnline = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    emissive: 0x15803d,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  const statusWarning = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.55,
    roughness: 0.3,
  });
  const statusFault = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.75,
    roughness: 0.25,
  });
  const hitboxMaterial = new THREE.MeshBasicMaterial({
    visible: false,
  });

  const all = [
    concrete,
    galvanizedSteel,
    darkSteel,
    timberPole,
    insulatorCeramic,
    transformerBlue,
    cabinetGrey,
    copperAccent,
    statusOnline,
    statusWarning,
    statusFault,
    hitboxMaterial,
  ];

  return {
    concrete,
    galvanizedSteel,
    darkSteel,
    timberPole,
    insulatorCeramic,
    transformerBlue,
    cabinetGrey,
    copperAccent,
    statusOnline,
    statusWarning,
    statusFault,
    hitboxMaterial,
    dispose: () => {
      for (const mat of all) mat.dispose();
    },
  };
}

export function getConductorAttachHeight(asset: GridAsset): number {
  switch (asset.type) {
    case 'substation':
      return 3.6;
    case 'pylon':
      return asset.voltageTier === '132kV' ? 7.2 : 5.4;
    case 'pole':
      return 3.9;
    case 'transformer':
      return 2.5;
    case 'cabinet':
      return 0.6;
    case 'meter':
    case 'service_connection':
      return 1.9;
  }
}

export function getVoltageColor(tier: VoltageTier, status: string): number {
  if (status === 'fault') return 0xef4444;
  if (status === 'verification_required') return 0xf97316;
  switch (tier) {
    case '132kV':
      return 0x60a5fa;
    case '33kV':
      return 0xf97316;
    case '11kV':
      return 0xfbbf24;
    case '400V':
      return 0xfde047;
  }
}

function getStatusMat(asset: GridAsset, lib: AssetMaterialLibrary): THREE.MeshStandardMaterial {
  if (asset.status === 'fault') return lib.statusFault;
  if (asset.status === 'maintenance_required' || asset.status === 'unverified') return lib.statusWarning;
  return lib.statusOnline;
}

/**
 * Builds a composite 3–12 part procedural THREE.Group for any LEC asset,
 * pivoted cleanly at bottom-center (y = 0) so it sits flush on terrainHeight(x, z).
 */
export function buildAssetMeshGroup(
  asset: GridAsset,
  lib: AssetMaterialLibrary,
  isSelected: boolean,
  hasTopologyAlert: boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.userData.assetId = asset.id;

  const statusMat = getStatusMat(asset, lib);

  if (asset.type === 'substation') {
    // 1. Concrete foundation pad
    const pad = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.35, 7.6), lib.concrete);
    pad.position.y = 0.175;
    pad.castShadow = true;
    pad.receiveShadow = true;
    group.add(pad);

    // 2. Perimeter fence rails (low-profile security enclosure)
    const fenceOffsets: Array<[number, number, number, number]> = [
      [0, 3.65, 9.0, 0.14],
      [0, -3.65, 9.0, 0.14],
      [-4.45, 0, 0.14, 7.3],
      [4.45, 0, 0.14, 7.3],
    ];
    for (const [fx, fz, fw, fd] of fenceOffsets) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(fw, 1.0, fd), lib.galvanizedSteel);
      wall.position.set(fx, 0.85, fz);
      wall.castShadow = true;
      group.add(wall);
    }

    // 3. Switchgear control building
    const building = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 2.2), lib.cabinetGrey);
    building.position.set(-2.4, 1.25, -1.5);
    building.castShadow = true;
    group.add(building);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.22, 2.45), lib.darkSteel);
    roof.position.set(-2.4, 2.25, -1.5);
    group.add(roof);

    // 4. Twin power transformers with cooling radiator banks & bushings
    for (const txX of [1.1, 2.7]) {
      const tank = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.65, 1.5), lib.transformerBlue);
      tank.position.set(txX, 1.18, 0.6);
      tank.castShadow = true;
      group.add(tank);

      const radiator = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.1), lib.darkSteel);
      radiator.position.set(txX, 1.15, 0.6);
      group.add(radiator);

      const conservator = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 1.1, 12),
        lib.galvanizedSteel,
      );
      conservator.rotation.z = Math.PI / 2;
      conservator.position.set(txX, 2.28, 0.35);
      group.add(conservator);

      for (const bOff of [-0.3, 0, 0.3]) {
        const bushing = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.11, 0.65, 8),
          lib.insulatorCeramic,
        );
        bushing.position.set(txX + bOff, 2.32, 0.9);
        group.add(bushing);
      }
    }

    // 5. High-voltage steel gantry portal
    for (const gx of [-1.2, 3.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.8, 0.24), lib.galvanizedSteel);
      post.position.set(gx, 2.2, -1.8);
      post.castShadow = true;
      group.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.24, 0.28), lib.galvanizedSteel);
    beam.position.set(1.0, 3.9, -1.8);
    group.add(beam);

    // 6. Status beacon on switchgear roof
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), statusMat);
    beacon.position.set(-2.4, 2.65, -1.5);
    group.add(beacon);

    const hitbox = new THREE.Mesh(new THREE.BoxGeometry(9.6, 4.6, 8.0), lib.hitboxMaterial);
    hitbox.position.y = 2.3;
    hitbox.layers.set(1);
    hitbox.userData.assetId = asset.id;
    group.add(hitbox);
  } else if (asset.type === 'pylon') {
    const scale = asset.voltageTier === '132kV' ? 1.0 : 0.76;

    // 1. Concrete foundation plinth
    const footing = new THREE.Mesh(
      new THREE.BoxGeometry(2.2 * scale, 0.35, 2.2 * scale),
      lib.concrete,
    );
    footing.position.y = 0.175;
    footing.receiveShadow = true;
    group.add(footing);

    // 2. Four corner steel legs tapering upward
    const towerH = 7.6 * scale;
    const legGeo = new THREE.CylinderGeometry(0.08, 0.12, towerH, 6);
    const legOffsets: Array<[number, number, number, number]> = [
      [-0.68 * scale, -0.68 * scale, 0.06, -0.06],
      [0.68 * scale, -0.68 * scale, 0.06, 0.06],
      [-0.68 * scale, 0.68 * scale, -0.06, -0.06],
      [0.68 * scale, 0.68 * scale, -0.06, 0.06],
    ];
    for (const [lx, lz, rx, rz] of legOffsets) {
      const leg = new THREE.Mesh(legGeo, lib.galvanizedSteel);
      leg.position.set(lx * 0.65, towerH / 2 + 0.3, lz * 0.65);
      leg.rotation.set(rx, 0, rz);
      leg.castShadow = true;
      group.add(leg);
    }

    // 3. Cross-bracing collars & peak spire
    for (const frac of [0.35, 0.68, 0.92]) {
      const w = (1.6 - frac * 0.8) * scale;
      const brace = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.14, w),
        lib.darkSteel,
      );
      brace.position.y = 0.3 + towerH * frac;
      group.add(brace);
    }

    // 4. Dual cross-arms + porcelain suspension insulators
    for (const armFrac of [0.72, 0.9]) {
      const armW = (armFrac > 0.8 ? 3.2 : 3.9) * scale;
      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(armW, 0.16, 0.2),
        lib.galvanizedSteel,
      );
      arm.position.y = 0.3 + towerH * armFrac;
      arm.castShadow = true;
      group.add(arm);

      for (const side of [-1, 1]) {
        const ins = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.1, 0.55 * scale, 8),
          lib.insulatorCeramic,
        );
        ins.position.set(side * (armW * 0.44), 0.3 + towerH * armFrac - 0.32 * scale, 0);
        group.add(ins);
      }
    }

    // 5. Beacon cap
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 10), statusMat);
    beacon.position.y = towerH + 0.55;
    group.add(beacon);

    const hitbox = new THREE.Mesh(
      new THREE.CylinderGeometry(1.8 * scale, 1.8 * scale, towerH + 1.2, 8),
      lib.hitboxMaterial,
    );
    hitbox.position.y = (towerH + 1.2) / 2;
    hitbox.layers.set(1);
    hitbox.userData.assetId = asset.id;
    group.add(hitbox);
  } else if (asset.type === 'pole') {
    // 1. Concrete collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 0.35, 10), lib.concrete);
    collar.position.y = 0.175;
    group.add(collar);

    // 2. Tapered creosote timber / spun concrete pole
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 4.2, 10), lib.timberPole);
    mast.position.y = 2.2;
    mast.castShadow = true;
    group.add(mast);

    // 3. Steel cross-arm + 3 pin insulators
    const crossArm = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 0.14), lib.galvanizedSteel);
    crossArm.position.y = 3.9;
    crossArm.castShadow = true;
    group.add(crossArm);

    for (const px of [-0.75, 0, 0.75]) {
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.08, 0.22, 8),
        lib.insulatorCeramic,
      );
      pin.position.set(px, 4.06, 0);
      group.add(pin);
    }

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), statusMat);
    beacon.position.y = 4.42;
    group.add(beacon);

    const hitbox = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 4.8, 8), lib.hitboxMaterial);
    hitbox.position.y = 2.4;
    hitbox.layers.set(1);
    hitbox.userData.assetId = asset.id;
    group.add(hitbox);
  } else if (asset.type === 'transformer') {
    // 1. Concrete pad
    const pad = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 2.2), lib.concrete);
    pad.position.y = 0.15;
    pad.receiveShadow = true;
    group.add(pad);

    // 2. Main steel oil tank
    const tank = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.5, 1.3), lib.transformerBlue);
    tank.position.y = 1.05;
    tank.castShadow = true;
    group.add(tank);

    // 3. Radiator cooling fins
    const fins = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.1, 0.9), lib.darkSteel);
    fins.position.y = 1.0;
    group.add(fins);

    // 4. Conservator cylinder + HV/LV bushings
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 1.1, 10),
      lib.galvanizedSteel,
    );
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, 2.02, -0.25);
    group.add(drum);

    for (const bx of [-0.4, 0, 0.4]) {
      const bush = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.09, 0.45, 8),
        lib.insulatorCeramic,
      );
      bush.position.set(bx, 2.0, 0.35);
      group.add(bush);
    }

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), statusMat);
    beacon.position.set(0.65, 2.15, 0);
    group.add(beacon);

    const hitbox = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.6, 2.4), lib.hitboxMaterial);
    hitbox.position.y = 1.3;
    hitbox.layers.set(1);
    hitbox.userData.assetId = asset.id;
    group.add(hitbox);
  } else if (asset.type === 'cabinet') {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 1.1), lib.concrete);
    plinth.position.y = 0.12;
    group.add(plinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.35, 0.85), lib.cabinetGrey);
    body.position.y = 0.92;
    body.castShadow = true;
    group.add(body);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 0.96), lib.darkSteel);
    canopy.position.y = 1.66;
    group.add(canopy);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), statusMat);
    beacon.position.set(0, 1.9, 0);
    group.add(beacon);

    const hitbox = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.2, 1.5), lib.hitboxMaterial);
    hitbox.position.y = 1.1;
    hitbox.layers.set(1);
    hitbox.userData.assetId = asset.id;
    group.add(hitbox);
  } else {
    // Meter or Service Connection pedestal & service masthead
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.2, 0.9), lib.concrete);
    plinth.position.y = 0.1;
    group.add(plinth);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.0, 8), lib.galvanizedSteel);
    post.position.y = 1.1;
    post.castShadow = true;
    group.add(post);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.8, 0.45), lib.cabinetGrey);
    box.position.set(0, 1.25, 0.14);
    box.castShadow = true;
    group.add(box);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.25, 0.08), lib.copperAccent);
    visor.position.set(0, 1.35, 0.36);
    group.add(visor);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), statusMat);
    beacon.position.y = 2.25;
    group.add(beacon);

    const hitbox = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.5, 8), lib.hitboxMaterial);
    hitbox.position.y = 1.25;
    hitbox.layers.set(1);
    hitbox.userData.assetId = asset.id;
    group.add(hitbox);
  }

  // Ground selection / topology alert ring
  if (isSelected || hasTopologyAlert) {
    const ringGeo = new THREE.RingGeometry(
      asset.type === 'substation' ? 5.3 : 1.7,
      asset.type === 'substation' ? 5.9 : 2.15,
      28,
    );
    const ringMat = new THREE.MeshBasicMaterial({
      color: isSelected ? 0x2563eb : 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.18;
    group.add(ring);
  }

  return group;
}
