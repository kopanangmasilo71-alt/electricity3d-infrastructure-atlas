/**
 * Deterministic Maseru / Mohokare (Caledon) River terrain height & coordinate mapping.
 * Pure TypeScript math shared between the Central Backend and the Three.js 3D terrain engine.
 * World span: X in [-140, 140], Z in [-140, 140] (1 unit = ~20 meters => 5.6 km x 5.6 km Maseru Pilot).
 */

export const TERRAIN_HALF_SIZE = 140;
export const WATER_LEVEL = 0.72;

// Maseru Central Reference: -29.3145 S, 27.4840 E
const ORIGIN_LAT = -29.3145;
const ORIGIN_LNG = 27.484;
// 1 world unit = 20m. Approx 0.00018 deg lat per 20m, 0.000205 deg lng per 20m
const DEG_PER_UNIT_LAT = -0.00018;
const DEG_PER_UNIT_LNG = 0.000205;

export function worldToLatLng(x: number, z: number): { lat: number; lng: number } {
  return {
    lat: Number((ORIGIN_LAT + z * DEG_PER_UNIT_LAT).toFixed(6)),
    lng: Number((ORIGIN_LNG + x * DEG_PER_UNIT_LNG).toFixed(6)),
  };
}

export function latLngToWorld(lat: number, lng: number): { x: number; z: number } {
  return {
    x: Number(((lng - ORIGIN_LNG) / DEG_PER_UNIT_LNG).toFixed(2)),
    z: Number(((lat - ORIGIN_LAT) / DEG_PER_UNIT_LAT).toFixed(2)),
  };
}

/**
 * River centerline X(z) simulating the winding Mohokare (Caledon) River
 * along the northwestern-to-eastern bend of Maseru.
 */
export function getRiverCenterX(z: number): number {
  return 42 * Math.sin(z * 0.022 + 0.5) + 18 * Math.cos(z * 0.045) + 34;
}

export function getRiverHalfWidth(z: number): number {
  return 7.5 + 1.8 * Math.sin(z * 0.05);
}

/**
 * Smooth pseudo-noise for organic Maloti foothills & Maseru ridges.
 */
function ridgeNoise(x: number, z: number): number {
  const n1 = Math.sin(x * 0.032 + 0.4) * Math.cos(z * 0.028 - 0.3);
  const n2 = Math.sin((x + z) * 0.055) * 0.55;
  const n3 = Math.cos(x * 0.09 - z * 0.075) * 0.25;
  const n4 = Math.sin(x * 0.17 + z * 0.15) * 0.1;
  return n1 + n2 + n3 + n4;
}

/**
 * Exact elevation Y at world coordinates (x, z).
 */
export function getTerrainHeight(x: number, z: number): number {
  // Base foothills rising toward the distant northern/western & eastern Maloti ridges
  const distFromCenter = Math.sqrt(x * x + z * z);
  const hillMask = Math.max(0, (distFromCenter - 32) * 0.14);

  // Specific Maseru plateau & hill features
  const northRidge = Math.exp(-Math.pow((z + 108) / 36, 2)) * (16 + 6 * Math.sin(x * 0.04));
  const westEscarpment = Math.exp(-Math.pow((x + 112) / 34, 2)) * 12;
  const southEastRise =
    Math.exp(-Math.pow((x - 75) / 55, 2) - Math.pow((z - 80) / 50, 2)) * 10;

  let h =
    3.6 +
    hillMask * 0.65 +
    northRidge +
    westEscarpment +
    southEastRise +
    ridgeNoise(x, z) * 3.4;

  // Gently flatten Maseru Central / Moshoeshoe Road / Ha Mapale built-up basin
  const basinDist = Math.hypot(x + 12, z - 6);
  const basinFlatten = Math.exp(-Math.pow(basinDist / 48, 2));
  h = h * (1 - basinFlatten * 0.42) + 4.4 * (basinFlatten * 0.42);

  // Carve the Mohokare (Caledon) River valley smoothly
  const riverX = getRiverCenterX(z);
  const riverDist = Math.abs(x - riverX);
  const halfW = getRiverHalfWidth(z);
  const valleyWidth = halfW + 17;

  if (riverDist < valleyWidth) {
    const t = riverDist / valleyWidth;
    // Smoothstep bank profile
    const smooth = t * t * (3 - 2 * t);
    const channelFloor = riverDist < halfW ? -1.4 : 0.35;
    h = channelFloor * (1 - smooth) + h * smooth;
  }

  return Number(h.toFixed(3));
}

export type LandCoverZone =
  | 'water'
  | 'riparian'
  | 'urban_built'
  | 'cropland_basin'
  | 'highland_grassland'
  | 'rocky_escarpment';

/**
 * Simulates ReNOKA / FAO Lesotho Land Cover Dashboard classification
 * for environmental planning context (Proposal Section 3).
 */
export function getLandCoverZone(x: number, z: number): LandCoverZone {
  const h = getTerrainHeight(x, z);
  const riverDist = Math.abs(x - getRiverCenterX(z));
  const halfW = getRiverHalfWidth(z);

  if (riverDist < halfW + 0.5 && h < WATER_LEVEL + 0.35) {
    return 'water';
  }
  if (riverDist < halfW + 11) {
    return 'riparian';
  }
  const inCentralMaseru = Math.hypot(x + 28, z - 12) < 42;
  const inHaMapale = Math.hypot(x - 42, z - 62) < 28;
  const inMaseruNorth = Math.hypot(x - 5, z + 38) < 25;
  if (inCentralMaseru || inHaMapale || inMaseruNorth) {
    return 'urban_built';
  }
  if (h > 18) {
    return 'rocky_escarpment';
  }
  if (h < 7.5 && Math.sin(x * 0.04 + z * 0.03) > -0.2) {
    return 'cropland_basin';
  }
  return 'highland_grassland';
}

export const MASERU_AREAS = [
  { name: 'Moshoeshoe Road', x: -34, z: 14, description: 'Commercial & industrial feeder corridor' },
  { name: 'Maseru Central', x: -58, z: 22, description: 'Central CBD & main 132/33kV substation' },
  { name: 'Kingsway', x: -18, z: 28, description: 'Primary civic avenue & underground LV network' },
  { name: 'Orpen Road', x: -10, z: 44, description: 'Residential & diplomatic quarter' },
  { name: 'Ha Mapale', x: 46, z: 62, description: 'Southeastern residential substation zone' },
  { name: 'Mohokare Valley', x: 38, z: -12, description: 'River crossing & eastern feeder corridor' },
  { name: 'Maseru West', x: -72, z: -18, description: 'Western residential & light industry' },
  { name: 'Khubetsoana Ridge', x: 12, z: -64, description: 'Northern highland transmission corridor' },
] as const;

export function findNearestAreaName(x: number, z: number): string {
  let best: string = MASERU_AREAS[0].name;
  let bestDist = Infinity;
  for (const area of MASERU_AREAS) {
    const d = Math.hypot(x - area.x, z - area.z);
    if (d < bestDist) {
      bestDist = d;
      best = area.name;
    }
  }
  return best;
}
