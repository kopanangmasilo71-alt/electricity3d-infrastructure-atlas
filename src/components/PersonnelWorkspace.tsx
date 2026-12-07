import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers,
  Lock,
  MapPin,
  Minus,
  Navigation,
  Plus,
  RotateCcw,
  Ruler,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { findNearestAreaName, worldToLatLng } from '../lib/terrainMath';
import {
  MaseruScene,
  type CameraPresetKey,
  type InteractionToolMode,
} from '../three/MaseruScene';
import type {
  AssetType,
  CustomerReport,
  GridAsset,
  GridConnection,
  PilotMetrics,
  ReportVerificationStatus,
  TopologyReport,
  VoltageTier,
} from '../types/grid';

interface PersonnelSessionInfo {
  token: string;
  inspectorName: string;
  inspectorId: string;
  role: 'field_engineer' | 'network_supervisor';
}

interface PersonnelWorkspaceProps {
  session: PersonnelSessionInfo | null;
  onAuthenticated: (session: PersonnelSessionInfo) => void;
  onLogout: () => void;
  onDataUpdated?: () => void;
}

type DrawerTab = 'inspector' | 'topology' | 'reports' | 'register';

export function PersonnelWorkspace({
  session,
  onAuthenticated,
  onLogout,
  onDataUpdated,
}: PersonnelWorkspaceProps) {
  // Auth form state
  const [badgeId, setBadgeId] = useState('LEC-ENG-104');
  const [inspectorName, setInspectorName] = useState('T. Mokoena');
  const [loginRole, setLoginRole] = useState<'field_engineer' | 'network_supervisor'>('field_engineer');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Grid state from Central Backend
  const [assets, setAssets] = useState<GridAsset[]>([]);
  const [connections, setConnections] = useState<GridConnection[]>([]);
  const [reports, setReports] = useState<CustomerReport[]>([]);
  const [topology, setTopology] = useState<TopologyReport | null>(null);
  const [metrics, setMetrics] = useState<PilotMetrics | null>(null);
  const [loadingGrid, setLoadingGrid] = useState(false);
  const [apiNotice, setApiNotice] = useState<string | null>(null);

  // 3D Viewport controls
  const [toolMode, setToolMode] = useState<InteractionToolMode>('inspect');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>('asset-sub-central');
  const [pendingConnectFromId, setPendingConnectFromId] = useState<string | null>(null);
  const [connectRouteType, setConnectRouteType] = useState<'overhead' | 'underground'>('overhead');
  const [showLandCover, setShowLandCover] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [voltageFilter, setVoltageFilter] = useState<VoltageTier | 'all'>('all');
  const [showOnlyAlerts, setShowOnlyAlerts] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('inspector');
  const [searchQuery, setSearchQuery] = useState('');
  const [cameraPreset, setCameraPreset] = useState<{ key: CameraPresetKey; nonce: number }>({
    key: 'maseru_overview',
    nonce: 0,
  });
  const [zoomDelta, setZoomDelta] = useState<{ dir: 1 | -1; nonce: number }>({
    dir: 1,
    nonce: 0,
  });
  const [measuredMeters, setMeasuredMeters] = useState<number | null>(null);

  // Register new asset form state
  const [draftCoord, setDraftCoord] = useState<{ x: number; z: number } | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftType, setDraftType] = useState<AssetType>('pole');
  const [draftVoltage, setDraftVoltage] = useState<VoltageTier>('11kV');
  const [draftCapacity, setDraftCapacity] = useState('');
  const [draftConnectId, setDraftConnectId] = useState('');
  const [draftRouteType, setDraftRouteType] = useState<'overhead' | 'underground'>('overhead');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftPhoto, setDraftPhoto] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  // Field inspection log form state
  const [inspCondition, setInspCondition] = useState<'good' | 'fair' | 'critical'>('good');
  const [inspNotes, setInspNotes] = useState('');
  const [inspPhoto, setInspPhoto] = useState<string | undefined>(undefined);

  const authHeaders = useMemo<Record<string, string>>(() => {
    const headers: Record<string, string> = {};
    if (session) {
      headers.Authorization = `Bearer ${session.token}`;
    }
    return headers;
  }, [session]);

  const applyServerPayload = useCallback(
    (data: {
      assets: GridAsset[];
      connections: GridConnection[];
      reports: CustomerReport[];
      topology: TopologyReport;
      metrics: PilotMetrics;
    }) => {
      setAssets(data.assets);
      setConnections(data.connections);
      setReports(data.reports);
      setTopology(data.topology);
      setMetrics(data.metrics);
    },
    [],
  );

  const fetchGrid = useCallback(async () => {
    if (!session) return;
    setLoadingGrid(true);
    try {
      const res = await fetch('/api/personnel/grid', {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) throw new Error('Failed to load grid records');
      const data = await res.json();
      applyServerPayload(data);
    } catch (err) {
      setApiNotice(err instanceof Error ? err.message : 'Unable to reach Central Backend');
    } finally {
      setLoadingGrid(false);
    }
  }, [session, onLogout, applyServerPayload]);

  useEffect(() => {
    fetchGrid();
  }, [fetchGrid]);

  // Keyboard shortcut 'H' to toggle bottom control dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.key === 'h' || e.key === 'H') &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        setDockOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function handlePersonnelLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/personnel-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ badgeId, inspectorName, role: loginRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      onAuthenticated(data.session);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication error');
    } finally {
      setAuthLoading(false);
    }
  }

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId],
  );

  const connectedLinks = useMemo(() => {
    if (!selectedAsset) return [];
    return connections
      .filter((c) => c.fromAssetId === selectedAsset.id || c.toAssetId === selectedAsset.id)
      .map((conn) => {
        const peerId = conn.fromAssetId === selectedAsset.id ? conn.toAssetId : conn.fromAssetId;
        const peer = assets.find((a) => a.id === peerId);
        return { conn, peer };
      });
  }, [selectedAsset, connections, assets]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return assets
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.code.toLowerCase().includes(q) ||
          a.areaName.toLowerCase().includes(q) ||
          a.type.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [searchQuery, assets]);

  const handleSelectAsset = useCallback(
    async (assetId: string | null) => {
      if (toolMode === 'connect_line') {
        if (!assetId) return;
        if (!pendingConnectFromId) {
          setPendingConnectFromId(assetId);
          setSelectedAssetId(assetId);
          const first = assets.find((a) => a.id === assetId);
          setApiNotice(
            `Select destination asset to link from ${first?.code ?? assetId} (${connectRouteType}).`,
          );
          return;
        }
        if (pendingConnectFromId === assetId) {
          setPendingConnectFromId(null);
          return;
        }
        // Create electrical link via backend
        setSubmitting(true);
        try {
          const res = await fetch('/api/personnel/connections', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...authHeaders,
            },
            body: JSON.stringify({
              fromAssetId: pendingConnectFromId,
              toAssetId: assetId,
              routeType: connectRouteType,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to connect assets');
          applyServerPayload(data);
          setApiNotice('Electrical connection registered & topology re-analyzed.');
          onDataUpdated?.();
        } catch (err) {
          setApiNotice(err instanceof Error ? err.message : 'Connection failed');
        } finally {
          setSubmitting(false);
          setPendingConnectFromId(null);
          setToolMode('inspect');
        }
        return;
      }

      setSelectedAssetId(assetId);
      if (assetId) {
        setDrawerTab('inspector');
        setDrawerOpen(true);
      }
    },
    [toolMode, pendingConnectFromId, connectRouteType, assets, authHeaders, applyServerPayload, onDataUpdated],
  );

  const handlePickTerrainPoint = useCallback((point: { x: number; z: number }) => {
    setDraftCoord(point);
    setDrawerTab('register');
    setDrawerOpen(true);
    setApiNotice(`Terrain point selected in ${findNearestAreaName(point.x, point.z)}. Complete asset details.`);
  }, []);

  function handlePhotoUpload(file: File | undefined, setter: (val: string | undefined) => void) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setter(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleRegisterAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!draftCoord) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/personnel/assets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          name: draftName,
          type: draftType,
          voltageTier: draftVoltage,
          x: draftCoord.x,
          z: draftCoord.z,
          capacityKva: draftCapacity ? Number(draftCapacity) : undefined,
          connectToAssetId: draftConnectId || undefined,
          routeType: draftRouteType,
          notes: draftNotes,
          photoDataUrl: draftPhoto,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to register asset');
      applyServerPayload(data);
      setSelectedAssetId(data.createdAsset.id);
      setDrawerTab('inspector');
      setToolMode('inspect');
      setDraftCoord(null);
      setDraftName('');
      setDraftNotes('');
      setDraftPhoto(undefined);
      setDraftConnectId('');
      setApiNotice(`Registered ${data.createdAsset.code} on Maseru 3D grid.`);
      onDataUpdated?.();
    } catch (err) {
      setApiNotice(err instanceof Error ? err.message : 'Asset registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitInspection(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAsset) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/personnel/assets/${selectedAsset.id}/inspections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          condition: inspCondition,
          notes: inspNotes,
          photoDataUrl: inspPhoto,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Inspection update failed');
      applyServerPayload(data);
      setInspNotes('');
      setInspPhoto(undefined);
      setApiNotice(`Field inspection logged for ${selectedAsset.code}.`);
      onDataUpdated?.();
    } catch (err) {
      setApiNotice(err instanceof Error ? err.message : 'Failed to log inspection');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyConnection(connId: string) {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/personnel/connections/${connId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({ status: 'energized', verified: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to verify line');
      applyServerPayload(data);
      setApiNotice('Connection verified and marked energized.');
    } catch (err) {
      setApiNotice(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateReport(
    reportId: string,
    verificationStatus: ReportVerificationStatus,
    publicStatusMessage: string,
    linkedAssetId?: string,
  ) {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/personnel/reports/${reportId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          verificationStatus,
          publicStatusMessage,
          linkedAssetId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update customer report');
      applyServerPayload(data);
      setApiNotice('Customer report verification status updated.');
      onDataUpdated?.();
    } catch (err) {
      setApiNotice(err instanceof Error ? err.message : 'Report update failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPilot() {
    setSubmitting(true);
    try {
      const res = await fetch('/api/personnel/reset-pilot', {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (res.ok) {
        applyServerPayload(data);
        setSelectedAssetId('asset-sub-central');
        setApiNotice('Maseru Pilot dataset restored to baseline.');
        onDataUpdated?.();
      }
    } finally {
      setSubmitting(false);
    }
  }

  // ── Role-Based Access Control Gate (Proposal Section 6) ──
  if (!session) {
    return (
      <div className="min-h-[calc(100vh-64px)] bg-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl shadow-sm p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-900">
              <Lock className="w-4 h-4" />
              <span>LEC Personnel Authorization</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              Access 3D Maseru Infrastructure Mapping
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Network layouts, transformer technical records, and household-level report coordinates are restricted to authorized Lesotho Electricity Company personnel.
            </p>
          </div>

          <form onSubmit={handlePersonnelLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Personnel Name
              </label>
              <input
                type="text"
                required
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  LEC Badge ID
                </label>
                <input
                  type="text"
                  required
                  value={badgeId}
                  onChange={(e) => setBadgeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Operational Role
                </label>
                <select
                  value={loginRole}
                  onChange={(e) =>
                    setLoginRole(e.target.value as 'field_engineer' | 'network_supervisor')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-900"
                >
                  <option value="field_engineer">Field Engineer</option>
                  <option value="network_supervisor">Network Supervisor</option>
                </select>
              </div>
            </div>

            {authError && (
              <p className="text-xs text-red-600 font-medium">{authError}</p>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2.5 px-4 bg-[#0A2E7A] hover:bg-blue-900 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{authLoading ? 'Verifying Session...' : 'Enter Personnel 3D Workspace'}</span>
            </button>
          </form>

          <p className="text-[11px] text-slate-500 leading-normal border-t border-slate-100 pt-4">
            Maseru Pilot Prototype · Simulated dataset for concept demonstration. Does not contain actual LEC operational records.
          </p>
        </div>
      </div>
    );
  }

  const criticalTopologyCount =
    topology?.issues.filter((i) => i.severity === 'critical' || i.severity === 'warning').length ?? 0;
  const unverifiedReportCount =
    reports.filter((r) => r.verificationStatus === 'unverified' || r.verificationStatus === 'under_review').length;

  return (
    <div className="relative w-full h-[calc(100vh-64px)] overflow-hidden bg-slate-200 select-none">
      {/* 1. Full-Viewport 3D Maseru Terrain & Grid Canvas */}
      <MaseruScene
        assets={assets}
        connections={connections}
        topology={topology}
        selectedAssetId={selectedAssetId}
        pendingConnectFromId={pendingConnectFromId}
        toolMode={toolMode}
        showLandCover={showLandCover}
        showLabels={showLabels}
        voltageFilter={voltageFilter}
        showOnlyAlerts={showOnlyAlerts}
        cameraPreset={cameraPreset}
        zoomDelta={zoomDelta}
        onSelectAsset={handleSelectAsset}
        onPickTerrainPoint={handlePickTerrainPoint}
        onMeasureResult={setMeasuredMeters}
      />

      {/* 2. Top-Left Compact Search & Field Tool Strip (solid surface, zero backdrop-blur) */}
      <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 max-w-[calc(100vw-160px)]">
        <div className="relative">
          <div className="flex items-center bg-white border border-slate-300 rounded-lg shadow-sm px-2.5 py-1.5 w-60 sm:w-72">
            <Search className="w-4 h-4 text-slate-400 shrink-0 mr-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Maseru asset, code, area..."
              className="w-full text-xs text-slate-900 bg-transparent focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {searchMatches.length > 0 && (
            <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-30">
              {searchMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedAssetId(m.id);
                    setDrawerTab('inspector');
                    setDrawerOpen(true);
                    setSearchQuery('');
                  }}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 border-b border-slate-100 last:border-0 flex items-center justify-between gap-2"
                >
                  <span className="font-medium text-slate-900 truncate">{m.name}</span>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">{m.code}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Interactive Field Tool Switcher */}
        <div className="flex items-center bg-white border border-slate-300 rounded-lg shadow-sm p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => {
              setToolMode('inspect');
              setPendingConnectFromId(null);
            }}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              toolMode === 'inspect'
                ? 'bg-[#0A2E7A] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>Inspect</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setToolMode('register_asset');
              setPendingConnectFromId(null);
              setApiNotice('Click anywhere on the Maseru 3D terrain to place a new asset.');
            }}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              toolMode === 'register_asset'
                ? 'bg-[#0A2E7A] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Register Asset</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setToolMode('connect_line');
              setPendingConnectFromId(null);
              setApiNotice('Click source asset, then destination asset to wire a line.');
            }}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              toolMode === 'connect_line'
                ? 'bg-[#0A2E7A] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Cable className="w-3.5 h-3.5" />
            <span>Connect Line</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setToolMode('measure');
              setPendingConnectFromId(null);
              setMeasuredMeters(null);
              setApiNotice('Click two points on the Maseru terrain to measure span distance.');
            }}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              toolMode === 'measure'
                ? 'bg-[#0A2E7A] text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            <span>Measure</span>
          </button>
        </div>

        {toolMode === 'connect_line' && (
          <div className="flex items-center bg-white border border-slate-300 rounded-lg shadow-sm p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => setConnectRouteType('overhead')}
              className={`px-2 py-1 text-[11px] font-medium rounded ${
                connectRouteType === 'overhead'
                  ? 'bg-amber-500 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Overhead
            </button>
            <button
              type="button"
              onClick={() => setConnectRouteType('underground')}
              className={`px-2 py-1 text-[11px] font-medium rounded ${
                connectRouteType === 'underground'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Underground
            </button>
          </div>
        )}
      </div>

      {/* 3. Top-Right Camera & Layer Controls */}
      <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
        <div className="flex flex-col bg-white border border-slate-300 rounded-lg shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setZoomDelta((z) => ({ dir: 1, nonce: z.nonce + 1 }))}
            title="Zoom In"
            className="p-2 text-slate-700 hover:bg-slate-100 border-b border-slate-200"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoomDelta((z) => ({ dir: -1, nonce: z.nonce + 1 }))}
            title="Zoom Out"
            className="p-2 text-slate-700 hover:bg-slate-100 border-b border-slate-200"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              setCameraPreset((c) => ({ key: 'maseru_overview', nonce: c.nonce + 1 }))
            }
            title="Reset Maseru View"
            className="p-2 text-slate-700 hover:bg-slate-100 border-b border-slate-200"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            title="Toggle 3D Callout Labels"
            className={`p-2 border-b border-slate-200 ${
              showLabels ? 'text-[#0A2E7A] bg-blue-50' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {showLabels ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setShowLandCover((v) => !v)}
            title="Toggle ReNOKA / FAO Land Cover Layer"
            className={`p-2 ${
              showLandCover ? 'text-emerald-700 bg-emerald-50' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Transient Instruction / Measurement Notice */}
      {(apiNotice || measuredMeters !== null) && (
        <div className="absolute top-16 left-3 z-20 bg-slate-900 text-white text-xs px-3 py-1.5 rounded-lg shadow-md flex items-center gap-3 max-w-md">
          <span>
            {measuredMeters !== null
              ? `Measured Terrain Span: ${measuredMeters.toLocaleString()} m`
              : apiNotice}
          </span>
          <button
            type="button"
            onClick={() => {
              setApiNotice(null);
              setMeasuredMeters(null);
            }}
            className="text-slate-400 hover:text-white"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4. Collapsible Unified Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[95vw]">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1.5 px-3 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md shadow-sm flex items-center gap-1.5 hover:bg-slate-800"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{dockOpen ? 'Hide Controls (H)' : 'Show Controls (H)'}</span>
        </button>

        {dockOpen && (
          <div className="bg-white border border-slate-300 rounded-xl shadow-lg px-3 py-2 flex flex-wrap items-center gap-3">
            {/* Voltage Tier Filter */}
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              {(['all', '132kV', '33kV', '11kV', '400V'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setVoltageFilter(tier)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                    voltageFilter === tier
                      ? 'bg-[#0A2E7A] text-white'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  {tier === 'all' ? 'All Voltages' : tier}
                </button>
              ))}
            </div>

            <div className="h-5 w-px bg-slate-200 hidden sm:block" />

            {/* Maseru Camera Focus Presets */}
            <div className="flex items-center gap-1">
              {(
                [
                  ['maseru_overview', 'Maseru'],
                  ['maseru_central', 'Central'],
                  ['mohokare_crossing', 'Mohokare'],
                  ['ha_mapale', 'Ha Mapale'],
                  ['top_down', 'Top-Down'],
                ] as Array<[CameraPresetKey, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    setCameraPreset((c) => ({ key, nonce: c.nonce + 1 }))
                  }
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 rounded-md whitespace-nowrap"
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="h-5 w-px bg-slate-200 hidden sm:block" />

            {/* Quick Drawers: Alerts, Topology Engine, Customer Queue */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowOnlyAlerts((v) => !v)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap ${
                  showOnlyAlerts
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                Alerts Only
              </button>

              <button
                type="button"
                onClick={() => {
                  setDrawerTab('topology');
                  setDrawerOpen(true);
                }}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 whitespace-nowrap flex items-center gap-1"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                <span className="tabular-nums">Topology ({criticalTopologyCount})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDrawerTab('reports');
                  setDrawerOpen(true);
                }}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-blue-50 text-blue-900 border border-blue-200 hover:bg-blue-100 whitespace-nowrap tabular-nums"
              >
                Customer Queue ({unverifiedReportCount})
              </button>
            </div>

            {showLandCover && (
              <div className="w-full pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                <span className="font-semibold text-emerald-800">
                  ReNOKA / FAO Land Cover Layer:
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-600" /> Water
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-green-600" /> Riparian
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-400" /> Urban Built
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-yellow-500" /> Cropland Basin
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-lime-600" /> Highland Grass
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Slide-Over Technical Inspector / Topology / Field Registration Drawer */}
      {drawerOpen && (
        <aside className="absolute top-3 right-14 bottom-20 z-30 w-[360px] max-w-[calc(100vw-72px)] bg-white border border-slate-300 rounded-xl shadow-xl flex flex-col overflow-hidden">
          {/* Drawer Header & Tabs */}
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-1">
              {(
                [
                  ['inspector', 'Asset'],
                  ['topology', 'Topology'],
                  ['reports', 'Reports'],
                  ['register', 'Register'],
                ] as Array<[DrawerTab, string]>
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDrawerTab(tab)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                    drawerTab === tab
                      ? 'bg-[#0A2E7A] text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="p-1 text-slate-500 hover:text-slate-900 rounded"
              aria-label="Close drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto lec-scroll p-4 space-y-5">
            {loadingGrid && assets.length === 0 && (
              <p className="text-xs text-slate-500">Loading Maseru infrastructure records...</p>
            )}

            {/* TAB: ASSET INSPECTOR */}
            {drawerTab === 'inspector' && (
              <>
                {!selectedAsset ? (
                  <div className="py-8 text-center space-y-2">
                    <p className="text-sm font-semibold text-slate-800">No Asset Selected</p>
                    <p className="text-xs text-slate-500">
                      Click any substation, pylon, transformer, pole, or cabinet in the 3D Maseru viewport to inspect technical details.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-mono text-slate-500">{selectedAsset.code}</p>
                        <h3 className="text-base font-bold text-slate-900">{selectedAsset.name}</h3>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {selectedAsset.areaName} · {selectedAsset.voltageTier} ·{' '}
                          <span className="capitalize">{selectedAsset.type.replace('_', ' ')}</span>
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded capitalize shrink-0 ${
                          selectedAsset.status === 'fault'
                            ? 'bg-red-100 text-red-800'
                            : selectedAsset.status === 'maintenance_required' || !selectedAsset.verified
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {selectedAsset.status.replace('_', ' ')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200">
                      <div>
                        <span className="text-slate-500 block text-[11px]">Coordinates</span>
                        <span className="font-mono text-slate-900 tabular-nums">
                          {selectedAsset.lat}, {selectedAsset.lng}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Capacity / Year</span>
                        <span className="font-mono text-slate-900 tabular-nums">
                          {selectedAsset.capacityKva ? `${selectedAsset.capacityKva} kVA` : 'Standard'} ·{' '}
                          {selectedAsset.installedYear ?? '—'}
                        </span>
                      </div>
                      <div className="col-span-2 pt-1 border-t border-slate-200">
                        <span className="text-slate-500 block text-[11px]">Field Notes</span>
                        <span className="text-slate-800">{selectedAsset.notes}</span>
                      </div>
                    </div>

                    {selectedAsset.photoDataUrl && (
                      <img
                        src={selectedAsset.photoDataUrl}
                        alt={selectedAsset.name}
                        className="w-full h-36 object-cover rounded-lg border border-slate-200"
                      />
                    )}

                    {/* Electrical Connections */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-800">
                        Electrical Connections ({connectedLinks.length})
                      </h4>
                      {connectedLinks.length === 0 ? (
                        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                          No electrical links recorded. Use <strong>Connect Line</strong> in the top toolbar to wire this asset into the Maseru grid.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {connectedLinks.map(({ conn, peer }) => (
                            <div
                              key={conn.id}
                              className="p-2.5 rounded-lg border border-slate-200 text-xs space-y-1.5 bg-white"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => peer && setSelectedAssetId(peer.id)}
                                  className="font-semibold text-blue-900 hover:underline text-left truncate"
                                >
                                  {peer?.name ?? conn.toAssetId}
                                </button>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                                  {conn.lengthMeters} m
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-slate-600">
                                <span>
                                  {conn.voltageTier} · {conn.routeType} · {conn.conductorSpec}
                                </span>
                                <span
                                  className={`font-semibold ${
                                    conn.status === 'energized'
                                      ? 'text-emerald-700'
                                      : 'text-red-600'
                                  }`}
                                >
                                  {conn.status.replace('_', ' ')}
                                </span>
                              </div>
                              {conn.status !== 'energized' && (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleVerifyConnection(conn.id)}
                                  className="w-full py-1 px-2 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold rounded"
                                >
                                  Verify & Energize Line
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Log Field Inspection */}
                    <form onSubmit={handleSubmitInspection} className="space-y-2.5 pt-3 border-t border-slate-200">
                      <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-blue-900" />
                        <span>Record Field Inspection</span>
                      </h4>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['good', 'fair', 'critical'] as const).map((cond) => (
                          <button
                            key={cond}
                            type="button"
                            onClick={() => setInspCondition(cond)}
                            className={`py-1.5 text-xs font-semibold rounded border capitalize ${
                              inspCondition === cond
                                ? cond === 'good'
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : cond === 'fair'
                                    ? 'bg-amber-600 text-white border-amber-600'
                                    : 'bg-red-600 text-white border-red-600'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {cond}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        required
                        value={inspNotes}
                        onChange={(e) => setInspNotes(e.target.value)}
                        placeholder="Operational & maintenance observations..."
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                      />
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <Camera className="w-3.5 h-3.5" />
                        <span>{inspPhoto ? 'Photo attached (replace)' : 'Attach inspection photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handlePhotoUpload(e.target.files?.[0], setInspPhoto)}
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-2 px-3 bg-[#0A2E7A] hover:bg-blue-900 text-white text-xs font-semibold rounded-lg disabled:opacity-60"
                      >
                        {submitting ? 'Saving...' : 'Save Inspection Record'}
                      </button>
                    </form>

                    {/* Inspection History */}
                    {selectedAsset.inspections.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-slate-200">
                        <h4 className="text-xs font-bold text-slate-800">Inspection History</h4>
                        {selectedAsset.inspections.map((log) => (
                          <div key={log.id} className="text-xs border border-slate-200 rounded-lg p-2.5 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span className="font-semibold text-slate-800">
                                {log.inspectorName} ({log.inspectorId})
                              </span>
                              <span className="tabular-nums">
                                {new Date(log.timestamp).toLocaleDateString()}
                              </span>
                            </div>
                            <p className="text-slate-700">{log.notes}</p>
                            {log.photoDataUrl && (
                              <img
                                src={log.photoDataUrl}
                                alt="Field inspection"
                                className="w-full h-24 object-cover rounded mt-1"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* TAB: NETWORK TOPOLOGY ENGINE */}
            {drawerTab === 'topology' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <span className="text-slate-500 block text-[11px]">Energized Assets</span>
                    <span className="text-base font-bold text-emerald-700 tabular-nums">
                      {topology?.energizedAssetIds.length ?? 0} / {topology?.totalAssets ?? 0}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <span className="text-slate-500 block text-[11px]">Circuit Length</span>
                    <span className="text-base font-bold text-slate-900 tabular-nums">
                      {topology?.totalLineLengthKm ?? 0} km
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-800">
                    Topology Diagnostics ({topology?.issues.length ?? 0})
                  </h4>
                  {topology?.issues.map((issue) => (
                    <div
                      key={issue.id}
                      className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                        issue.severity === 'critical'
                          ? 'bg-red-50 border-red-200'
                          : issue.severity === 'warning'
                            ? 'bg-amber-50 border-amber-200'
                            : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-slate-900">{issue.title}</span>
                        <span className="uppercase text-[10px] font-bold text-slate-600 shrink-0">
                          {issue.severity}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{issue.description}</p>
                      <div className="flex items-center gap-2 pt-1">
                        {issue.affectedAssetIds[0] && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAssetId(issue.affectedAssetIds[0]);
                              setDrawerTab('inspector');
                            }}
                            className="text-[11px] font-semibold text-blue-900 hover:underline"
                          >
                            Inspect Asset
                          </button>
                        )}
                        {issue.affectedConnectionIds[0] && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleVerifyConnection(issue.affectedConnectionIds[0])}
                            className="text-[11px] font-semibold text-emerald-700 hover:underline"
                          >
                            Verify Link
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">
                    Health: {metrics?.topologyHealthPct ?? 0}%
                  </span>
                  <button
                    type="button"
                    onClick={handleResetPilot}
                    disabled={submitting}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
                  >
                    Reset Pilot Dataset
                  </button>
                </div>
              </div>
            )}

            {/* TAB: CUSTOMER REPORTS VERIFICATION QUEUE */}
            {drawerTab === 'reports' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Authorized personnel view: exact submitted coordinates and verification actions. Public portal displays only generalized area summaries.
                </p>
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-3 rounded-lg border border-slate-200 space-y-2 text-xs bg-white"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] text-slate-500">
                          {rep.referenceCode}
                        </span>
                        <h4 className="font-bold text-slate-900">{rep.categoryLabel}</h4>
                        <p className="text-slate-600">{rep.streetLandmark}</p>
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded capitalize shrink-0 ${
                          rep.verificationStatus === 'resolved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : rep.verificationStatus === 'dispatched' || rep.verificationStatus === 'verified_linked'
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {rep.verificationStatus.replace('_', ' ')}
                      </span>
                    </div>

                    <p className="text-slate-700">{rep.description}</p>

                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      Exact GPS: {rep.exactLat}, {rep.exactLng} · Supply:{' '}
                      {rep.supplyWorking ? 'Working' : 'Outage'}
                    </div>

                    {rep.photoDataUrl && (
                      <img
                        src={rep.photoDataUrl}
                        alt={rep.categoryLabel}
                        className="w-full h-28 object-cover rounded border border-slate-200"
                      />
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {rep.verificationStatus === 'unverified' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleUpdateReport(
                              rep.id,
                              'under_review',
                              'LEC technical team reviewing submitted report.',
                            )
                          }
                          className="px-2 py-1 bg-slate-800 text-white rounded text-[11px] font-medium"
                        >
                          Mark Under Review
                        </button>
                      )}
                      {rep.verificationStatus !== 'dispatched' && rep.verificationStatus !== 'resolved' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleUpdateReport(
                              rep.id,
                              'dispatched',
                              `LEC field crew dispatched to ${rep.areaName}.`,
                              selectedAsset?.id,
                            )
                          }
                          className="px-2 py-1 bg-[#0A2E7A] text-white rounded text-[11px] font-medium"
                        >
                          Dispatch Crew
                        </button>
                      )}
                      {rep.verificationStatus !== 'resolved' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleUpdateReport(
                              rep.id,
                              'resolved',
                              `Issue verified and resolved by LEC Maseru operations.`,
                            )
                          }
                          className="px-2 py-1 bg-emerald-700 text-white rounded text-[11px] font-medium flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Resolve</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* TAB: REGISTER NEW ASSET */}
            {drawerTab === 'register' && (
              <form onSubmit={handleRegisterAsset} className="space-y-3">
                <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-950">
                  {draftCoord ? (
                    <div className="space-y-0.5">
                      <span className="font-semibold block">
                        Location: {findNearestAreaName(draftCoord.x, draftCoord.z)}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums">
                        {worldToLatLng(draftCoord.x, draftCoord.z).lat},{' '}
                        {worldToLatLng(draftCoord.x, draftCoord.z).lng}
                      </span>
                    </div>
                  ) : (
                    <span>
                      Select <strong>Register Asset</strong> in the toolbar and click on the 3D Maseru terrain to capture coordinates.
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Asset Name
                  </label>
                  <input
                    type="text"
                    required
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g. Kingsway Distribution Pole #14"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Category
                    </label>
                    <select
                      value={draftType}
                      onChange={(e) => setDraftType(e.target.value as AssetType)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="pole">Electricity Pole</option>
                      <option value="transformer">Transformer</option>
                      <option value="pylon">Transmission Pylon</option>
                      <option value="substation">Substation</option>
                      <option value="cabinet">Distribution Cabinet</option>
                      <option value="meter">Smart Meter</option>
                      <option value="service_connection">Service Connection</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Voltage Tier
                    </label>
                    <select
                      value={draftVoltage}
                      onChange={(e) => setDraftVoltage(e.target.value as VoltageTier)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="132kV">132kV HV</option>
                      <option value="33kV">33kV MV</option>
                      <option value="11kV">11kV MV</option>
                      <option value="400V">400V LV</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Capacity (kVA)
                    </label>
                    <input
                      type="number"
                      value={draftCapacity}
                      onChange={(e) => setDraftCapacity(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Route Type
                    </label>
                    <select
                      value={draftRouteType}
                      onChange={(e) =>
                        setDraftRouteType(e.target.value as 'overhead' | 'underground')
                      }
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="overhead">Overhead Line</option>
                      <option value="underground">Underground Cable</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Connect Upstream To (Optional)
                  </label>
                  <select
                    value={draftConnectId}
                    onChange={(e) => setDraftConnectId(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Leave unconnected (flags in topology)</option>
                    {assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Technical Notes
                  </label>
                  <textarea
                    rows={2}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder="Installation & field verification remarks..."
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{draftPhoto ? 'Field photo attached' : 'Attach field photograph'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0], setDraftPhoto)}
                  />
                </label>

                <button
                  type="submit"
                  disabled={!draftCoord || submitting}
                  className="w-full py-2 px-3 bg-[#0A2E7A] hover:bg-blue-900 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'Registering...' : 'Register Infrastructure Asset'}
                </button>
              </form>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
