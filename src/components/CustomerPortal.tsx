import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Gauge,
  Lightbulb,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { MASERU_AREAS, latLngToWorld } from '../lib/terrainMath';
import type { PublicAreaReportSummary, ReportCategory } from '../types/grid';

interface CategoryOption {
  id: ReportCategory;
  label: string;
  helper: string;
  accent: 'navy' | 'green';
  icon: typeof Zap;
}

const CATEGORIES: CategoryOption[] = [
  {
    id: 'outage',
    label: 'Outage / No Power',
    helper: 'Report loss of electricity supply at your premises or street.',
    accent: 'navy',
    icon: Zap,
  },
  {
    id: 'fallen_pole',
    label: 'Fallen Pole',
    helper: 'Leaning, cracked, or downed electricity pole creating a hazard.',
    accent: 'green',
    icon: AlertTriangle,
  },
  {
    id: 'sparking_transformer',
    label: 'Sparking / Damaged Transformer',
    helper: 'Arcing, smoke, oil leak, or unusual noise from a transformer.',
    accent: 'navy',
    icon: Zap,
  },
  {
    id: 'loose_wire',
    label: 'Loose / Low-Hanging Wire',
    helper: 'Sagging overhead conductor or detached service drop cable.',
    accent: 'green',
    icon: Cable,
  },
  {
    id: 'faulty_meter',
    label: 'Faulty Meter',
    helper: 'Prepaid keypad error, blank display, or meter enclosure damage.',
    accent: 'navy',
    icon: Gauge,
  },
  {
    id: 'illegal_connection',
    label: 'Report Power Theft / Illegal Connection',
    helper: 'Confidential tip regarding unauthorized grid tapping or bypass.',
    accent: 'navy',
    icon: ShieldAlert,
  },
  {
    id: 'damaged_asset',
    label: 'Damaged Streetlight / Asset',
    helper: 'Open distribution cabinet door, broken streetlight, or vandalized box.',
    accent: 'green',
    icon: Lightbulb,
  },
];

// Map Maseru world coordinates (-105..105) to SVG viewBox (0..600 x 0..460)
function worldToMapSvg(x: number, z: number): { sx: number; sy: number } {
  const sx = ((x + 115) / 230) * 600;
  const sy = ((z + 95) / 195) * 460;
  return {
    sx: Math.max(24, Math.min(576, sx)),
    sy: Math.max(24, Math.min(436, sy)),
  };
}

function mapSvgToWorld(sx: number, sy: number): { x: number; z: number } {
  const x = (sx / 600) * 230 - 115;
  const z = (sy / 460) * 195 - 95;
  return {
    x: Number(x.toFixed(1)),
    z: Number(z.toFixed(1)),
  };
}

export function CustomerPortal() {
  const [reports, setReports] = useState<PublicAreaReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('Moshoeshoe Road');
  const [appliedQuery, setAppliedQuery] = useState('Moshoeshoe Road');
  const [drawerExpanded, setDrawerExpanded] = useState(true);

  // Submission state
  const [selectedCategory, setSelectedCategory] = useState<ReportCategory | null>(null);
  const [areaName, setAreaName] = useState<string>('Moshoeshoe Road');
  const [streetLandmark, setStreetLandmark] = useState('');
  const [pinCoord, setPinCoord] = useState<{ x: number; z: number }>({ x: -24, z: 22 });
  const [pinningMap, setPinningMap] = useState(false);
  const [supplyWorking, setSupplyWorking] = useState(false);
  const [description, setDescription] = useState('');
  const [reporterContact, setReporterContact] = useState('');
  const [consentGranted, setConsentGranted] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadReports = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const url = q
        ? `/api/public/reports?q=${encodeURIComponent(q)}`
        : '/api/public/reports';
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setReports(data.reports ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports(appliedQuery);
  }, [appliedQuery, loadReports]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAppliedQuery(searchText.trim());
    setDrawerExpanded(true);
  }

  function handleUseDeviceLocation() {
    if (!navigator.geolocation) {
      setSubmitError('Geolocation is unavailable in this browser. Click the Maseru map to set location.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { x, z } = latLngToWorld(pos.coords.latitude, pos.coords.longitude);
        // If user is testing outside Maseru, keep pin within Maseru pilot bounds cleanly
        const inMaseru = Math.abs(x) <= 130 && Math.abs(z) <= 130;
        if (inMaseru) {
          setPinCoord({ x, z });
          setSubmitMessage('Device coordinates captured inside Maseru pilot boundary.');
        } else {
          const area = MASERU_AREAS.find((a) => a.name === areaName) ?? MASERU_AREAS[0];
          setPinCoord({ x: area.x, z: area.z });
          setSubmitMessage(`Device location detected outside Maseru pilot zone; snapped to ${area.name}, Maseru.`);
        }
        setSubmitError(null);
      },
      () => {
        setSubmitError('Location permission denied. Select your Maseru area or pin on the map.');
      },
    );
  }

  function handleMapClick(e: React.MouseEvent<SVGSVGElement>) {
    if (!pinningMap && !selectedCategory) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * 600;
    const sy = ((e.clientY - rect.top) / rect.height) * 460;
    const world = mapSvgToWorld(sx, sy);
    setPinCoord(world);
    setPinningMap(false);
    // Find nearest Maseru area
    let nearest: string = MASERU_AREAS[0].name;
    let minD = Infinity;
    for (const a of MASERU_AREAS) {
      const d = Math.hypot(world.x - a.x, world.z - a.z);
      if (d < minD) {
        minD = d;
        nearest = a.name;
      }
    }
    setAreaName(nearest);
    if (!streetLandmark) setStreetLandmark(`${nearest}, Maseru`);
  }

  function handlePhotoFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCategory) return;
    setSubmitError(null);
    setSubmitMessage(null);

    if (!consentGranted) {
      setSubmitError('Please confirm consent to share your service location for LEC review.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: selectedCategory,
          areaName,
          streetLandmark: streetLandmark.trim() || `${areaName}, Maseru`,
          x: pinCoord.x,
          z: pinCoord.z,
          supplyWorking,
          description,
          reporterContact,
          consentGranted,
          photoDataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');

      setSubmitMessage(
        `Report ${data.report.referenceCode} submitted as Unverified for LEC technical review.`,
      );
      setSelectedCategory(null);
      setDescription('');
      setStreetLandmark('');
      setPhotoDataUrl(undefined);
      setConsentGranted(false);
      setSearchText(areaName);
      setAppliedQuery(areaName);
      setDrawerExpanded(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit report');
    } finally {
      setSubmitting(false);
    }
  }

  const activePinSvg = useMemo(() => worldToMapSvg(pinCoord.x, pinCoord.z), [pinCoord]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 lg:py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* LEFT COLUMN: "What would you report to LEC?" & Consent-Based Submission */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs p-5 sm:p-6 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#009A44]">
                Maseru Pilot · Public Service Portal
              </p>
              <h1 className="text-2xl font-bold text-[#0A2E7A] tracking-tight">
                What would you report to LEC?
              </h1>
              <p className="text-sm text-slate-600">
                Select an electricity service issue in Maseru to register a location or view current area updates.
              </p>
            </div>

            {submitMessage && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{submitMessage}</span>
              </div>
            )}

            {!selectedCategory ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat.id);
                        setSubmitMessage(null);
                        setSubmitError(null);
                      }}
                      className="w-full text-left px-4 py-3.5 bg-white hover:bg-slate-50 transition-colors flex items-center gap-3.5 group"
                    >
                      <span
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white ${
                          cat.accent === 'navy' ? 'bg-[#0A2E7A]' : 'bg-[#009A44]'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-900 group-hover:text-[#0A2E7A]">
                          {cat.label}
                        </span>
                        <span className="block text-xs text-slate-500 truncate">
                          {cat.helper}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <form onSubmit={handleSubmitReport} className="space-y-3.5 border border-slate-200 rounded-xl p-4 bg-slate-50/70">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                  <span className="text-sm font-bold text-[#0A2E7A]">
                    {CATEGORIES.find((c) => c.id === selectedCategory)?.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory(null);
                      setPinningMap(false);
                    }}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
                  >
                    Change type
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Maseru Area
                    </label>
                    <select
                      value={areaName}
                      onChange={(e) => {
                        const next = e.target.value;
                        setAreaName(next);
                        const match = MASERU_AREAS.find((a) => a.name === next);
                        if (match) setPinCoord({ x: match.x, z: match.z });
                      }}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {MASERU_AREAS.map((a) => (
                        <option key={a.name} value={a.name}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Street / Landmark
                    </label>
                    <input
                      type="text"
                      required
                      value={streetLandmark}
                      onChange={(e) => setStreetLandmark(e.target.value)}
                      placeholder="e.g. Moshoeshoe Road"
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleUseDeviceLocation}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-100 flex items-center gap-1.5 text-slate-800"
                  >
                    <Crosshair className="w-3.5 h-3.5 text-[#0A2E7A]" />
                    <span>Use Device GPS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinningMap((v) => !v)}
                    className={`px-3 py-1.5 text-xs font-medium border rounded-lg flex items-center gap-1.5 ${
                      pinningMap
                        ? 'bg-[#009A44] text-white border-[#009A44]'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{pinningMap ? 'Click Maseru Map Now' : 'Pin on Maseru Map'}</span>
                  </button>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700 mb-1">
                    Current Electricity Supply at Location
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSupplyWorking(false)}
                      className={`py-2 text-xs font-semibold rounded-lg border ${
                        !supplyWorking
                          ? 'bg-[#0A2E7A] text-white border-[#0A2E7A]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      No Power / Faulty
                    </button>
                    <button
                      type="button"
                      onClick={() => setSupplyWorking(true)}
                      className={`py-2 text-xs font-semibold rounded-lg border ${
                        supplyWorking
                          ? 'bg-[#009A44] text-white border-[#009A44]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Supply Still Working
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Description of Issue
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe pole damage, outage extent, or safety hazard..."
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <input
                    type="text"
                    value={reporterContact}
                    onChange={(e) => setReporterContact(e.target.value)}
                    placeholder="Optional meter # or phone (private)"
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer px-2.5 py-2 border border-slate-300 rounded-lg bg-white hover:bg-slate-50">
                    <Camera className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="truncate">
                      {photoDataUrl ? 'Photo attached' : 'Attach photo (optional)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handlePhotoFile(e.target.files?.[0])}
                    />
                  </label>
                </div>

                <label className="flex items-start gap-2 text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentGranted}
                    onChange={(e) => setConsentGranted(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0A2E7A]"
                  />
                  <span>
                    I consent to share my service location with LEC for review. Submitted reports remain <strong>Unverified</strong> until reviewed, and household coordinates are never publicly displayed.
                  </span>
                </label>

                {submitError && (
                  <p className="text-xs font-medium text-red-600">{submitError}</p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 bg-[#009A44] hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60"
                >
                  {submitting ? 'Submitting to LEC...' : 'Submit Report to LEC'}
                </button>
              </form>
            )}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#009A44] shrink-0" />
            <span>
              Privacy Protected: Household locations & customer contacts are hidden from public view.
            </span>
          </div>
        </section>

        {/* RIGHT COLUMN: Interactive Maseru Service Map & Public Report Status Drawer */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden flex flex-col">
          {/* Search Bar matching Customer View illustration */}
          <div className="p-3.5 bg-[#0A2E7A] flex items-center gap-2">
            <form onSubmit={handleSearchSubmit} className="flex-1 flex items-center bg-white rounded-lg overflow-hidden shadow-xs">
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Find address or place in Maseru (e.g., Moshoeshoe Road)"
                className="flex-1 px-3.5 py-2 text-sm text-slate-900 focus:outline-none"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    setAppliedQuery('');
                  }}
                  className="px-2 text-xs text-slate-500 hover:text-slate-800"
                >
                  All
                </button>
              )}
              <button
                type="submit"
                aria-label="Search Maseru reports"
                className="px-4 py-2.5 bg-[#009A44] hover:bg-emerald-700 text-white transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>
          </div>

          {/* Interactive Maseru Topographic SVG Map */}
          <div className="relative bg-[#E6EBD8] border-b border-slate-200 min-h-[300px] sm:min-h-[340px]">
            <svg
              viewBox="0 0 600 460"
              onClick={handleMapClick}
              className={`w-full h-[320px] sm:h-[360px] block ${
                pinningMap || selectedCategory ? 'cursor-crosshair' : 'cursor-default'
              }`}
              role="img"
              aria-label="Maseru Topographic Service Map"
            >
              {/* Topographic highland relief bands */}
              <rect width="600" height="460" fill="#E9EEDB" />
              <path
                d="M0 95 Q160 55 310 110 T600 85 L600 0 L0 0 Z"
                fill="#DCE4CB"
              />
              <path
                d="M360 460 Q450 320 600 280 L600 460 Z"
                fill="#D4DFC1"
              />
              <ellipse cx="230" cy="260" rx="170" ry="125" fill="#EFF3E5" opacity="0.7" />

              {/* Mohokare (Caledon) River */}
              <path
                d="M 415 0 C 375 95, 455 170, 390 250 C 345 305, 445 385, 480 460"
                fill="none"
                stroke="#60A5FA"
                strokeWidth="16"
                strokeLinecap="round"
                opacity="0.75"
              />
              <path
                d="M 415 0 C 375 95, 455 170, 390 250 C 345 305, 445 385, 480 460"
                fill="none"
                stroke="#1D4ED8"
                strokeWidth="2"
                strokeDasharray="6 4"
                opacity="0.6"
              />
              <text x="415" y="135" fill="#1E3A8A" fontSize="11" fontWeight="600">
                Mohokare (Caledon) River
              </text>

              {/* Maseru Primary Roads */}
              <path
                d="M 75 295 Q 195 265 260 255 T 355 305"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M 75 295 Q 195 265 260 255 T 355 305"
                fill="none"
                stroke="#D97706"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="M 230 260 Q 290 315 360 350 T 465 395"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M 230 260 Q 290 315 360 350 T 465 395"
                fill="none"
                stroke="#F59E0B"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M 120 220 Q 250 185 380 205 T 520 295"
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="4"
              />

              {/* Road & District Labels */}
              <text x="195" y="246" fill="#334155" fontSize="11" fontWeight="600">
                Moshoeshoe Road
              </text>
              <text x="275" y="330" fill="#334155" fontSize="11" fontWeight="600">
                Kingsway
              </text>
              <text x="335" y="370" fill="#475569" fontSize="10">
                Orpen Road
              </text>
              <text x="210" y="285" fill="#0F172A" fontSize="15" fontWeight="700">
                Maseru
              </text>

              {/* Maseru Area Quick-Filter Nodes */}
              {MASERU_AREAS.map((area) => {
                const { sx, sy } = worldToMapSvg(area.x, area.z);
                return (
                  <g
                    key={area.name}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      if (selectedCategory) {
                        setAreaName(area.name);
                        setPinCoord({ x: area.x, z: area.z });
                      } else {
                        setSearchText(area.name);
                        setAppliedQuery(area.name);
                        setDrawerExpanded(true);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    <circle cx={sx} cy={sy} r="4" fill="#475569" opacity="0.65" />
                    <text
                      x={sx + 7}
                      y={sy + 3}
                      fill="#334155"
                      fontSize="10"
                      fontWeight="500"
                    >
                      {area.name}
                    </text>
                  </g>
                );
              })}

              {/* Generalized Public Report Pins (privacy-safe area coordinates) */}
              {reports.map((rep) => {
                const { sx, sy } = worldToMapSvg(rep.publicX, rep.publicZ);
                const isActive = rep.verificationStatus !== 'resolved';
                return (
                  <g
                    key={rep.id}
                    transform={`translate(${sx}, ${sy})`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setDrawerExpanded(true);
                    }}
                    className="cursor-pointer"
                  >
                    <path
                      d="M0 0 C-7 -9 -11 -15 -11 -21 A11 11 0 1 1 11 -21 C11 -15 7 -9 0 0 Z"
                      fill={isActive ? '#009A44' : '#64748B'}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <circle cx="0" cy="-21" r="4.5" fill="#0A2E7A" />
                  </g>
                );
              })}

              {/* Draft Pin when customer is submitting a new report */}
              {selectedCategory && (
                <g transform={`translate(${activePinSvg.sx}, ${activePinSvg.sy})`}>
                  <circle
                    cx="0"
                    cy="0"
                    r="11"
                    fill="#0A2E7A"
                    opacity="0.22"
                  />
                  <circle cx="0" cy="0" r="5" fill="#DC2626" stroke="#FFFFFF" strokeWidth="2" />
                </g>
              )}
            </svg>

            <div className="absolute bottom-2.5 left-3 bg-white/95 border border-slate-200 rounded-md px-2.5 py-1 text-[11px] text-slate-700 shadow-xs">
              Maseru Pilot Area · Generalized area pins only
            </div>
          </div>

          {/* Expandable Status Drawer matching Customer View screenshot */}
          <div className="flex-1 flex flex-col bg-white">
            <button
              type="button"
              onClick={() => setDrawerExpanded((v) => !v)}
              className="w-full px-5 py-3 border-b border-slate-100 flex items-center justify-between hover:bg-slate-50 transition-colors"
            >
              <span className="text-sm font-bold text-slate-900 tabular-nums">
                {loading
                  ? 'Checking Maseru reports...'
                  : `${reports.length} report${reports.length === 1 ? '' : 's'} found${
                      appliedQuery ? ` · ${appliedQuery}` : ''
                    }`}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0A2E7A]">
                <span>{drawerExpanded ? 'Less info' : 'More info'}</span>
                {drawerExpanded ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </span>
            </button>

            {drawerExpanded && (
              <div className="p-4 sm:p-5 space-y-3 max-h-[280px] overflow-y-auto lec-scroll">
                {reports.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No active public reports match "{appliedQuery}". Clear the search or select an area on the Maseru map.
                  </p>
                ) : (
                  reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-3.5 rounded-xl border border-slate-200 space-y-1.5 bg-slate-50/50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <MapPin className="w-4 h-4 text-[#009A44] shrink-0" />
                          <div>
                            <h3 className="text-sm font-bold text-slate-900">
                              {rep.categoryLabel}
                            </h3>
                            <p className="text-xs text-slate-600">{rep.streetLandmark}</p>
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-slate-600 capitalize shrink-0">
                          {rep.verificationStatus.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="pt-1 text-xs text-slate-700 leading-relaxed">
                        <span className="font-semibold text-slate-900 block">
                          Current activity status:
                        </span>
                        {rep.publicStatusMessage}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {rep.referenceCode} · {new Date(rep.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
