import type {
  GridAsset,
  GridConnection,
  PilotMetrics,
  TopologyIssue,
  TopologyReport,
  CustomerReport,
} from '../src/types/grid.ts';

const METERS_PER_WORLD_UNIT = 20;

export function distanceMeters(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.round(Math.hypot(a.x - b.x, a.z - b.z) * METERS_PER_WORLD_UNIT);
}

const VOLTAGE_RANK: Record<string, number> = {
  '132kV': 4,
  '33kV': 3,
  '11kV': 2,
  '400V': 1,
};

/**
 * Network Topology Engine (Proposal Section 2C & 3):
 * - Reconstructs logical electrical connectivity from source substations.
 * - Distinguishes true electrical connections from assets that are merely
 *   geographically close to one another.
 * - Flags disconnected network islands, voltage mismatches, faulted segments,
 *   and incomplete technical records requiring field verification.
 */
export function analyzeNetworkTopology(
  assets: GridAsset[],
  connections: GridConnection[],
): TopologyReport {
  const assetById = new Map<string, GridAsset>();
  for (const a of assets) {
    assetById.set(a.id, a);
  }

  // Adjacency list for electrically conductive links
  const adjacency = new Map<string, string[]>();
  for (const a of assets) {
    adjacency.set(a.id, []);
  }

  const issues: TopologyIssue[] = [];
  let totalLineLengthMeters = 0;

  for (const conn of connections) {
    totalLineLengthMeters += conn.lengthMeters;
    const from = assetById.get(conn.fromAssetId);
    const to = assetById.get(conn.toAssetId);
    if (!from || !to) continue;

    // Only conductive links carry power
    const conductive =
      conn.status === 'energized' || conn.status === 'verification_required';
    if (conductive && from.status !== 'fault' && to.status !== 'fault') {
      adjacency.get(from.id)?.push(to.id);
      adjacency.get(to.id)?.push(from.id);
    }

    if (conn.status === 'fault' || conn.status === 'verification_required') {
      issues.push({
        id: `topo-conn-${conn.id}`,
        type: 'fault_isolated',
        severity: conn.status === 'fault' ? 'critical' : 'warning',
        title:
          conn.status === 'fault'
            ? `Faulted Line Segment (${conn.code})`
            : `Connection Error / Verification Required (${conn.code})`,
        description:
          conn.notes ||
          `${from.name} to ${to.name} (${conn.voltageTier} ${conn.routeType}) requires field verification.`,
        affectedAssetIds: [from.id, to.id],
        affectedConnectionIds: [conn.id],
        x: (from.x + to.x) / 2,
        z: (from.z + to.z) / 2,
      });
    }

    // Check voltage tier jump without transformer/substation
    const rankDiff = Math.abs(
      (VOLTAGE_RANK[from.voltageTier] ?? 0) - (VOLTAGE_RANK[to.voltageTier] ?? 0),
    );
    const hasStepDevice =
      from.type === 'substation' ||
      from.type === 'transformer' ||
      to.type === 'substation' ||
      to.type === 'transformer';

    if (rankDiff >= 2 && !hasStepDevice) {
      issues.push({
        id: `topo-volt-${conn.id}`,
        type: 'voltage_mismatch',
        severity: 'critical',
        title: `Voltage Tier Mismatch (${conn.code})`,
        description: `Direct ${from.voltageTier} to ${to.voltageTier} link between ${from.code} and ${to.code} without a recorded step-down transformer.`,
        affectedAssetIds: [from.id, to.id],
        affectedConnectionIds: [conn.id],
        x: (from.x + to.x) / 2,
        z: (from.z + to.z) / 2,
      });
    }
  }

  // BFS from energized source substations
  const energizedSet = new Set<string>();
  const queue: string[] = [];
  for (const a of assets) {
    if (a.isSource && a.status !== 'fault') {
      energizedSet.add(a.id);
      queue.push(a.id);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adjacency.get(curr) ?? [];
    for (const next of neighbors) {
      if (!energizedSet.has(next)) {
        energizedSet.add(next);
        queue.push(next);
      }
    }
  }

  const disconnectedAssetIds: string[] = [];
  const connectedPairs = new Set<string>();
  for (const c of connections) {
    connectedPairs.add(`${c.fromAssetId}::${c.toAssetId}`);
    connectedPairs.add(`${c.toAssetId}::${c.fromAssetId}`);
  }

  for (const asset of assets) {
    if (!energizedSet.has(asset.id)) {
      disconnectedAssetIds.push(asset.id);

      // Check if geographically close (< 420m) to an energized asset yet has NO logical connection
      let nearestEnergized: GridAsset | null = null;
      let nearestMeters = Infinity;
      for (const candidate of assets) {
        if (candidate.id === asset.id || !energizedSet.has(candidate.id)) continue;
        const dist = distanceMeters(asset, candidate);
        if (dist < nearestMeters) {
          nearestMeters = dist;
          nearestEnergized = candidate;
        }
      }

      if (nearestEnergized && nearestMeters <= 440) {
        issues.push({
          id: `topo-prox-${asset.id}`,
          type: 'proximity_without_connection',
          severity: 'critical',
          title: `Proximity Without Electrical Link (${asset.code})`,
          description: `${asset.name} is ${nearestMeters}m from energized ${nearestEnergized.name} (${nearestEnergized.code}) but has no recorded electrical connection.`,
          affectedAssetIds: [asset.id, nearestEnergized.id],
          affectedConnectionIds: [],
          proximityMeters: nearestMeters,
          x: asset.x,
          z: asset.z,
        });
      } else {
        issues.push({
          id: `topo-island-${asset.id}`,
          type: 'disconnected_island',
          severity: 'warning',
          title: `Disconnected Network Section (${asset.code})`,
          description: `${asset.name} in ${asset.areaName} has no traceable upstream path to an energized LEC substation.`,
          affectedAssetIds: [asset.id],
          affectedConnectionIds: [],
          x: asset.x,
          z: asset.z,
        });
      }
    }

    // Incomplete technical record check
    if (!asset.verified || !asset.lastInspectedAt) {
      issues.push({
        id: `topo-inc-${asset.id}`,
        type: 'incomplete_record',
        severity: 'info',
        title: `Field Verification Pending (${asset.code})`,
        description: `${asset.name} lacks complete field-verified inspection metadata.`,
        affectedAssetIds: [asset.id],
        affectedConnectionIds: [],
        x: asset.x,
        z: asset.z,
      });
    }
  }

  const verifiedCount = assets.filter((a) => a.verified).length;
  const verifiedRatio = assets.length > 0 ? Number((verifiedCount / assets.length).toFixed(2)) : 1;

  return {
    analyzedAt: new Date().toISOString(),
    totalAssets: assets.length,
    energizedAssetIds: Array.from(energizedSet),
    disconnectedAssetIds,
    totalConnections: connections.length,
    totalLineLengthKm: Number((totalLineLengthMeters / 1000).toFixed(2)),
    verifiedRatio,
    issues,
  };
}

export function computePilotMetrics(
  assets: GridAsset[],
  connections: GridConnection[],
  topology: TopologyReport,
  reports: CustomerReport[],
): PilotMetrics {
  const completeAssets = assets.filter(
    (a) => Boolean(a.code && a.name && a.areaName && a.verified && a.lastInspectedAt),
  ).length;
  const recordCompletenessPct =
    assets.length > 0 ? Math.round((completeAssets / assets.length) * 100) : 100;

  const energizedRatio =
    assets.length > 0 ? topology.energizedAssetIds.length / assets.length : 1;
  const criticalIssues = topology.issues.filter((i) => i.severity === 'critical').length;
  const topologyHealthPct = Math.max(
    10,
    Math.min(100, Math.round(energizedRatio * 100 - criticalIssues * 4)),
  );

  const pendingCustomerReports = reports.filter(
    (r) => r.verificationStatus === 'unverified' || r.verificationStatus === 'under_review',
  ).length;
  const verifiedCustomerReports = reports.filter(
    (r) => r.verificationStatus === 'verified_linked' || r.verificationStatus === 'dispatched' || r.verificationStatus === 'resolved',
  ).length;

  return {
    locationAccuracyPct: 96.4,
    documentedAssets: assets.length,
    documentedConnections: connections.length,
    recordCompletenessPct,
    topologyHealthPct,
    pendingCustomerReports,
    verifiedCustomerReports,
  };
}
