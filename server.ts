import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  MASERU_AREAS,
  findNearestAreaName,
  worldToLatLng,
} from './src/lib/terrainMath.ts';
import type {
  AssetType,
  CustomerReport,
  GridAsset,
  GridConnection,
  GridDatabaseSnapshot,
  PublicAreaReportSummary,
  ReportCategory,
  ReportVerificationStatus,
  VoltageTier,
} from './src/types/grid.ts';
import { createSeedDatabase } from './server/seed.ts';
import {
  analyzeNetworkTopology,
  computePilotMetrics,
  distanceMeters,
} from './server/topology.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'lec-grid-db.json');

const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  outage: 'Outage / No Power',
  fallen_pole: 'Fallen Pole',
  sparking_transformer: 'Sparking / Damaged Transformer',
  loose_wire: 'Loose / Low-Hanging Wire',
  faulty_meter: 'Faulty Meter',
  illegal_connection: 'Report Power Theft / Illegal Connection',
  damaged_asset: 'Damaged Streetlight / Asset',
};

const ASSET_CODE_PREFIX: Record<AssetType, string> = {
  substation: 'SUB',
  transformer: 'TX',
  pylon: 'PYL',
  pole: 'POL',
  cabinet: 'CAB',
  meter: 'MTR',
  service_connection: 'SVC',
};

function ensureDatabase(): GridDatabaseSnapshot {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as GridDatabaseSnapshot;
    if (!Array.isArray(parsed.assets) || !Array.isArray(parsed.connections)) {
      throw new Error('Invalid DB structure');
    }
    return parsed;
  } catch {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

let db: GridDatabaseSnapshot = ensureDatabase();

function saveDatabase() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

// Active personnel sessions (in-memory token store for RBAC)
interface PersonnelSession {
  token: string;
  inspectorName: string;
  inspectorId: string;
  role: 'field_engineer' | 'network_supervisor';
  createdAt: string;
}
const activeSessions = new Map<string, PersonnelSession>();

function requirePersonnelAuth(req: Request, res: Response, next: NextFunction) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authorized LEC personnel session required. Household & infrastructure controls are restricted.',
    });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  const session = activeSessions.get(token);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired LEC personnel session.' });
    return;
  }
  (req as Request & { personnel?: PersonnelSession }).personnel = session;
  next();
}

function toPublicSummary(report: CustomerReport): PublicAreaReportSummary {
  return {
    id: report.id,
    referenceCode: report.referenceCode,
    category: report.category,
    categoryLabel: report.categoryLabel,
    areaName: report.areaName,
    streetLandmark: report.streetLandmark,
    publicX: report.publicX,
    publicZ: report.publicZ,
    supplyWorking: report.supplyWorking,
    verificationStatus: report.verificationStatus,
    publicStatusMessage: report.publicStatusMessage,
    createdAt: report.createdAt,
  };
}

function generalizeCoordinates(x: number, z: number): { publicX: number; publicZ: number } {
  // Snap to ~120m (6-unit) grid to protect exact household-level privacy (Proposal Section 2B & 6)
  return {
    publicX: Math.round(x / 6) * 6,
    publicZ: Math.round(z / 6) * 6,
  };
}

function buildPersonnelPayload() {
  const topology = analyzeNetworkTopology(db.assets, db.connections);
  const metrics = computePilotMetrics(db.assets, db.connections, topology, db.reports);
  return {
    assets: db.assets,
    connections: db.connections,
    reports: db.reports,
    topology,
    metrics,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', pilotArea: 'Maseru Pilot (Simulated Dataset)' });
  });

  // ── PUBLIC / CUSTOMER API (Privacy-hardened, no infrastructure blueprints exposed) ──
  app.get('/api/public/areas', (_req, res) => {
    const areaStats = MASERU_AREAS.map((area) => {
      const areaReports = db.reports.filter(
        (r) => r.areaName.toLowerCase() === area.name.toLowerCase(),
      );
      const activeCount = areaReports.filter((r) => r.verificationStatus !== 'resolved').length;
      return {
        name: area.name,
        x: area.x,
        z: area.z,
        description: area.description,
        activeReportCount: activeCount,
      };
    });
    res.json({ areas: areaStats });
  });

  app.get('/api/public/reports', (req, res) => {
    const query = String(req.query.q ?? '').trim().toLowerCase();
    let list = db.reports;
    if (query) {
      list = list.filter(
        (r) =>
          r.areaName.toLowerCase().includes(query) ||
          r.streetLandmark.toLowerCase().includes(query) ||
          r.categoryLabel.toLowerCase().includes(query) ||
          r.referenceCode.toLowerCase().includes(query),
      );
    }
    res.json({
      reports: list.map(toPublicSummary),
      totalCount: list.length,
    });
  });

  app.post('/api/public/reports', (req, res) => {
    const body = req.body as {
      category?: ReportCategory;
      areaName?: string;
      streetLandmark?: string;
      x?: number;
      z?: number;
      supplyWorking?: boolean;
      description?: string;
      reporterContact?: string;
      consentGranted?: boolean;
      photoDataUrl?: string;
    };

    if (!body.consentGranted) {
      res.status(400).json({
        error: 'Explicit location & data processing consent is required before submitting a report.',
      });
      return;
    }

    const category: ReportCategory =
      body.category && body.category in REPORT_CATEGORY_LABELS ? body.category : 'outage';
    const rawX = typeof body.x === 'number' && Number.isFinite(body.x) ? body.x : -20;
    const rawZ = typeof body.z === 'number' && Number.isFinite(body.z) ? body.z : 22;
    const clampedX = Math.max(-135, Math.min(135, rawX));
    const clampedZ = Math.max(-135, Math.min(135, rawZ));
    const { lat, lng } = worldToLatLng(clampedX, clampedZ);
    const { publicX, publicZ } = generalizeCoordinates(clampedX, clampedZ);
    const areaName =
      body.areaName?.trim() || findNearestAreaName(clampedX, clampedZ);
    const streetLandmark =
      body.streetLandmark?.trim() || `${areaName}, Maseru`;
    const description = body.description?.trim() || REPORT_CATEGORY_LABELS[category];

    const now = new Date().toISOString();
    const seq = db.reports.length + 1;
    const newReport: CustomerReport = {
      id: `rep-${Date.now()}`,
      referenceCode: `LEC-CR-2612-${String(seq).padStart(2, '0')}`,
      category,
      categoryLabel: REPORT_CATEGORY_LABELS[category],
      areaName,
      streetLandmark,
      exactX: clampedX,
      exactZ: clampedZ,
      exactLat: lat,
      exactLng: lng,
      publicX,
      publicZ,
      supplyWorking: Boolean(body.supplyWorking),
      description,
      reporterContact: body.reporterContact?.trim() || undefined,
      consentGranted: true,
      photoDataUrl:
        typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')
          ? body.photoDataUrl
          : undefined,
      verificationStatus: 'unverified',
      publicStatusMessage:
        'Submitted to LEC Central Backend as unverified. Household-level coordinates are kept private during technical review.',
      createdAt: now,
      updatedAt: now,
    };

    db.reports.unshift(newReport);
    saveDatabase();

    res.status(201).json({
      report: toPublicSummary(newReport),
      message: 'Report received for LEC technical review.',
    });
  });

  // ── AUTHENTICATION (Role-Based Access Control) ──
  app.post('/api/auth/personnel-login', (req, res) => {
    const body = req.body as { badgeId?: string; inspectorName?: string; role?: 'field_engineer' | 'network_supervisor' };
    const inspectorName = body.inspectorName?.trim() || 'T. Mokoena';
    const inspectorId = body.badgeId?.trim() || 'LEC-ENG-104';
    const role = body.role === 'network_supervisor' ? 'network_supervisor' : 'field_engineer';
    const token = crypto.randomBytes(24).toString('hex');
    const session: PersonnelSession = {
      token,
      inspectorName,
      inspectorId,
      role,
      createdAt: new Date().toISOString(),
    };
    activeSessions.set(token, session);
    res.json({ session });
  });

  // ── AUTHORIZED LEC PERSONNEL API ──
  app.get('/api/personnel/grid', requirePersonnelAuth, (_req, res) => {
    res.json(buildPersonnelPayload());
  });

  app.post('/api/personnel/assets', requirePersonnelAuth, (req, res) => {
    const body = req.body as {
      name?: string;
      type?: AssetType;
      voltageTier?: VoltageTier;
      x?: number;
      z?: number;
      areaName?: string;
      capacityKva?: number;
      manufacturer?: string;
      notes?: string;
      photoDataUrl?: string;
      connectToAssetId?: string;
      routeType?: 'overhead' | 'underground';
    };

    const type: AssetType = body.type && body.type in ASSET_CODE_PREFIX ? body.type : 'pole';
    const voltageTier: VoltageTier = body.voltageTier ?? (type === 'substation' ? '33kV' : type === 'pylon' ? '132kV' : type === 'meter' || type === 'cabinet' || type === 'service_connection' ? '400V' : '11kV');
    const x = Math.max(-135, Math.min(135, Number(body.x ?? 0)));
    const z = Math.max(-135, Math.min(135, Number(body.z ?? 0)));
    const { lat, lng } = worldToLatLng(x, z);
    const areaName = body.areaName?.trim() || findNearestAreaName(x, z);

    const sameTypeCount = db.assets.filter((a) => a.type === type).length + 1;
    const code = `LEC-${ASSET_CODE_PREFIX[type]}-${String(100 + sameTypeCount)}`;
    const personnel = (req as Request & { personnel?: PersonnelSession }).personnel!;
    const now = new Date().toISOString();

    const newAsset: GridAsset = {
      id: `asset-${Date.now()}`,
      code,
      name: body.name?.trim() || `${type.replace('_', ' ')} ${code}`,
      type,
      voltageTier,
      status: 'inspected',
      x: Number(x.toFixed(2)),
      z: Number(z.toFixed(2)),
      lat,
      lng,
      areaName,
      capacityKva: body.capacityKva ? Number(body.capacityKva) : undefined,
      manufacturer: body.manufacturer?.trim() || undefined,
      installedYear: 2026,
      isSource: type === 'substation' && voltageTier === '132kV',
      verified: true,
      lastInspectedAt: now,
      notes: body.notes?.trim() || `Field-registered by ${personnel.inspectorName} (${personnel.inspectorId}).`,
      photoDataUrl:
        typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')
          ? body.photoDataUrl
          : undefined,
      inspections: [
        {
          id: `insp-${Date.now()}`,
          timestamp: now,
          inspectorName: personnel.inspectorName,
          inspectorId: personnel.inspectorId,
          condition: 'good',
          notes: 'Initial field registration & coordinate verification.',
          photoDataUrl:
            typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')
              ? body.photoDataUrl
              : undefined,
        },
      ],
    };

    db.assets.push(newAsset);

    if (body.connectToAssetId) {
      const target = db.assets.find((a) => a.id === body.connectToAssetId);
      if (target) {
        const connSeq = db.connections.length + 1;
        const conn: GridConnection = {
          id: `conn-${Date.now()}`,
          code: `LEC-LN-${String(connSeq).padStart(3, '0')}`,
          fromAssetId: target.id,
          toAssetId: newAsset.id,
          voltageTier,
          routeType: body.routeType === 'underground' ? 'underground' : 'overhead',
          status: 'energized',
          conductorSpec:
            body.routeType === 'underground' ? 'XLPE 4-Core 185mm²' : 'ACSR Hare 100mm²',
          lengthMeters: distanceMeters(target, newAsset),
          verified: true,
          notes: `Registered concurrently with ${newAsset.code}.`,
        };
        db.connections.push(conn);
      }
    }

    saveDatabase();
    res.status(201).json({
      createdAsset: newAsset,
      ...buildPersonnelPayload(),
    });
  });

  app.patch('/api/personnel/assets/:id', requirePersonnelAuth, (req, res) => {
    const asset = db.assets.find((a) => a.id === req.params.id);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    const body = req.body as Partial<GridAsset>;
    if (body.status) asset.status = body.status;
    if (typeof body.verified === 'boolean') asset.verified = body.verified;
    if (body.notes !== undefined) asset.notes = body.notes;
    if (body.name) asset.name = body.name;
    saveDatabase();
    res.json(buildPersonnelPayload());
  });

  app.post('/api/personnel/assets/:id/inspections', requirePersonnelAuth, (req, res) => {
    const asset = db.assets.find((a) => a.id === req.params.id);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    const personnel = (req as Request & { personnel?: PersonnelSession }).personnel!;
    const body = req.body as {
      condition?: 'good' | 'fair' | 'critical';
      notes?: string;
      photoDataUrl?: string;
      updateStatus?: GridAsset['status'];
    };
    const now = new Date().toISOString();
    const condition = body.condition ?? 'good';

    asset.inspections.unshift({
      id: `insp-${Date.now()}`,
      timestamp: now,
      inspectorName: personnel.inspectorName,
      inspectorId: personnel.inspectorId,
      condition,
      notes: body.notes?.trim() || 'Field inspection completed.',
      photoDataUrl:
        typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')
          ? body.photoDataUrl
          : undefined,
    });
    asset.verified = true;
    asset.lastInspectedAt = now;
    if (body.updateStatus) {
      asset.status = body.updateStatus;
    } else if (condition === 'critical') {
      asset.status = 'fault';
    } else if (condition === 'fair') {
      asset.status = 'maintenance_required';
    } else {
      asset.status = 'inspected';
    }

    saveDatabase();
    res.json(buildPersonnelPayload());
  });

  app.post('/api/personnel/connections', requirePersonnelAuth, (req, res) => {
    const body = req.body as {
      fromAssetId?: string;
      toAssetId?: string;
      voltageTier?: VoltageTier;
      routeType?: 'overhead' | 'underground';
      conductorSpec?: string;
      notes?: string;
    };

    const from = db.assets.find((a) => a.id === body.fromAssetId);
    const to = db.assets.find((a) => a.id === body.toAssetId);
    if (!from || !to || from.id === to.id) {
      res.status(400).json({ error: 'Two distinct valid infrastructure assets are required.' });
      return;
    }

    const exists = db.connections.some(
      (c) =>
        (c.fromAssetId === from.id && c.toAssetId === to.id) ||
        (c.fromAssetId === to.id && c.toAssetId === from.id),
    );
    if (exists) {
      res.status(409).json({ error: 'An electrical connection between these assets already exists.' });
      return;
    }

    const seq = db.connections.length + 1;
    const voltageTier = body.voltageTier ?? to.voltageTier;
    const routeType = body.routeType === 'underground' ? 'underground' : 'overhead';

    const conn: GridConnection = {
      id: `conn-${Date.now()}`,
      code: `LEC-LN-${String(seq).padStart(3, '0')}`,
      fromAssetId: from.id,
      toAssetId: to.id,
      voltageTier,
      routeType,
      status: 'energized',
      conductorSpec:
        body.conductorSpec?.trim() ||
        (routeType === 'underground' ? 'XLPE 4-Core 185mm²' : 'ACSR Hare 100mm²'),
      lengthMeters: distanceMeters(from, to),
      verified: true,
      notes: body.notes?.trim() || `Field-verified electrical link between ${from.code} and ${to.code}.`,
    };

    db.connections.push(conn);
    saveDatabase();
    res.status(201).json(buildPersonnelPayload());
  });

  app.patch('/api/personnel/connections/:id', requirePersonnelAuth, (req, res) => {
    const conn = db.connections.find((c) => c.id === req.params.id);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found.' });
      return;
    }
    const body = req.body as Partial<GridConnection>;
    if (body.status) conn.status = body.status;
    if (typeof body.verified === 'boolean') conn.verified = body.verified;
    if (body.notes !== undefined) conn.notes = body.notes;
    saveDatabase();
    res.json(buildPersonnelPayload());
  });

  app.patch('/api/personnel/reports/:id', requirePersonnelAuth, (req, res) => {
    const report = db.reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const body = req.body as {
      verificationStatus?: ReportVerificationStatus;
      publicStatusMessage?: string;
      linkedAssetId?: string;
    };
    if (body.verificationStatus) {
      report.verificationStatus = body.verificationStatus;
    }
    if (body.publicStatusMessage !== undefined) {
      report.publicStatusMessage = body.publicStatusMessage;
    }
    if (body.linkedAssetId !== undefined) {
      report.linkedAssetId = body.linkedAssetId || undefined;
    }
    report.updatedAt = new Date().toISOString();
    saveDatabase();
    res.json(buildPersonnelPayload());
  });

  app.post('/api/personnel/reset-pilot', requirePersonnelAuth, (_req, res) => {
    db = createSeedDatabase();
    saveDatabase();
    res.json(buildPersonnelPayload());
  });

  // ── Vite Middleware (Dev) or Static Dist (Prod) ──
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LEC 3D Infrastructure Atlas running at http://localhost:${PORT}`);
  });
}

startServer();
