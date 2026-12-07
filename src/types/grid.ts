export type AssetType =
  | 'substation'
  | 'transformer'
  | 'pylon'
  | 'pole'
  | 'cabinet'
  | 'meter'
  | 'service_connection';

export type VoltageTier = '132kV' | '33kV' | '11kV' | '400V';

export type AssetStatus =
  | 'online'
  | 'inspected'
  | 'maintenance_required'
  | 'fault'
  | 'unverified';

export type LineRouteType = 'overhead' | 'underground';

export type LineStatus =
  | 'energized'
  | 'de_energized'
  | 'fault'
  | 'verification_required';

export type ReportCategory =
  | 'outage'
  | 'fallen_pole'
  | 'sparking_transformer'
  | 'loose_wire'
  | 'faulty_meter'
  | 'illegal_connection'
  | 'damaged_asset';

export type ReportVerificationStatus =
  | 'unverified'
  | 'under_review'
  | 'dispatched'
  | 'verified_linked'
  | 'resolved';

export interface InspectionLog {
  id: string;
  timestamp: string;
  inspectorName: string;
  inspectorId: string;
  condition: 'good' | 'fair' | 'critical';
  notes: string;
  photoDataUrl?: string;
}

export interface GridAsset {
  id: string;
  code: string;
  name: string;
  type: AssetType;
  voltageTier: VoltageTier;
  status: AssetStatus;
  x: number; // 3D scene world X (-140..140)
  z: number; // 3D scene world Z (-140..140)
  lat: number;
  lng: number;
  areaName: string;
  capacityKva?: number;
  manufacturer?: string;
  installedYear?: number;
  isSource?: boolean;
  verified: boolean;
  lastInspectedAt?: string;
  notes: string;
  photoDataUrl?: string;
  inspections: InspectionLog[];
}

export interface GridConnection {
  id: string;
  code: string;
  fromAssetId: string;
  toAssetId: string;
  voltageTier: VoltageTier;
  routeType: LineRouteType;
  status: LineStatus;
  conductorSpec: string;
  lengthMeters: number;
  verified: boolean;
  notes?: string;
}

export type TopologyIssueType =
  | 'disconnected_island'
  | 'proximity_without_connection'
  | 'voltage_mismatch'
  | 'incomplete_record'
  | 'fault_isolated';

export interface TopologyIssue {
  id: string;
  type: TopologyIssueType;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
  affectedAssetIds: string[];
  affectedConnectionIds: string[];
  proximityMeters?: number;
  x: number;
  z: number;
}

export interface TopologyReport {
  analyzedAt: string;
  totalAssets: number;
  energizedAssetIds: string[];
  disconnectedAssetIds: string[];
  totalConnections: number;
  totalLineLengthKm: number;
  verifiedRatio: number;
  issues: TopologyIssue[];
}

export interface CustomerReport {
  id: string;
  referenceCode: string;
  category: ReportCategory;
  categoryLabel: string;
  areaName: string;
  streetLandmark: string;
  /** Stored securely on server; stripped from public API responses */
  exactX: number;
  exactZ: number;
  exactLat: number;
  exactLng: number;
  /** Generalized public display coordinates (area centroid jittered/snapped) */
  publicX: number;
  publicZ: number;
  supplyWorking: boolean;
  description: string;
  reporterContact?: string;
  consentGranted: boolean;
  photoDataUrl?: string;
  verificationStatus: ReportVerificationStatus;
  publicStatusMessage: string;
  linkedAssetId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicAreaReportSummary {
  id: string;
  referenceCode: string;
  category: ReportCategory;
  categoryLabel: string;
  areaName: string;
  streetLandmark: string;
  publicX: number;
  publicZ: number;
  supplyWorking: boolean;
  verificationStatus: ReportVerificationStatus;
  publicStatusMessage: string;
  createdAt: string;
}

export interface PilotMetrics {
  locationAccuracyPct: number;
  documentedAssets: number;
  documentedConnections: number;
  recordCompletenessPct: number;
  topologyHealthPct: number;
  pendingCustomerReports: number;
  verifiedCustomerReports: number;
}

export interface GridDatabaseSnapshot {
  assets: GridAsset[];
  connections: GridConnection[];
  reports: CustomerReport[];
}
