import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Layers, Network, Shield } from 'lucide-react';
import type { PublicAreaReportSummary } from '../types/grid';

interface PilotOverviewProps {
  onOpenPersonnel: () => void;
  onOpenCustomer: () => void;
}

export function PilotOverview({ onOpenPersonnel, onOpenCustomer }: PilotOverviewProps) {
  const [publicReports, setPublicReports] = useState<PublicAreaReportSummary[]>([]);

  useEffect(() => {
    fetch('/api/public/reports')
      .then((r) => (r.ok ? r.json() : { reports: [] }))
      .then((d) => setPublicReports(d.reports ?? []))
      .catch(() => {});
  }, []);

  const pendingCount = publicReports.filter(
    (r) => r.verificationStatus === 'unverified' || r.verificationStatus === 'under_review',
  ).length;
  const activeDispatchCount = publicReports.filter(
    (r) => r.verificationStatus === 'dispatched' || r.verificationStatus === 'verified_linked',
  ).length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 lg:py-10 space-y-10">
      {/* Hero Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-4">
          <p className="text-xs font-semibold text-[#009A44]">
            Lesotho Electricity Company · Maseru Pilot Concept
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight text-balance">
            Field-Verified 3D Electricity Infrastructure Mapping & Network Management
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
            Focused on the Maseru distribution corridor—including Maseru Central, Moshoeshoe Road, Kingsway, Mohokare (Caledon) River crossings, and Ha Mapale—to unify field asset registration, customer outage reporting, and automated electrical network topology reconstruction.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenPersonnel}
              className="px-5 py-2.5 bg-[#0A2E7A] hover:bg-blue-900 text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2"
            >
              <span>Open 3D Personnel Mapping</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenCustomer}
              className="px-5 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 text-sm font-semibold rounded-lg transition-colors"
            >
              Open Customer Reporting Portal
            </button>
          </div>
        </div>

        {/* Pilot Metrics Strip */}
        <div className="lg:col-span-5 grid grid-cols-2 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-xs text-slate-500">Pilot Corridor</span>
            <p className="text-lg font-bold text-slate-900">Maseru District</p>
            <span className="text-xs text-slate-500">5.6 km × 5.6 km corridor</span>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-xs text-slate-500">Voltage Tiers Mapped</span>
            <p className="text-lg font-bold text-[#0A2E7A] tabular-nums">132kV – 400V</p>
            <span className="text-xs text-slate-500">Overhead & underground</span>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-xs text-slate-500">Pending Review Reports</span>
            <p className="text-lg font-bold text-amber-700 tabular-nums">{pendingCount}</p>
            <span className="text-xs text-slate-500">Awaiting LEC verification</span>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-xs text-slate-500">Active Crew Dispatches</span>
            <p className="text-lg font-bold text-[#009A44] tabular-nums">{activeDispatchCount}</p>
            <span className="text-xs text-slate-500">Linked to Maseru assets</span>
          </div>
        </div>
      </section>

      {/* Three Core System Components */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <CheckCircle2 className="w-5 h-5 text-[#0A2E7A]" />
          <h2 className="text-base font-bold text-slate-900">
            01. LEC Field Application
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Authorized personnel register substations, transformers, pylons, poles, cabinets, meters, and cable routes directly on the 3D Maseru terrain with inspection logs and field photos.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <Shield className="w-5 h-5 text-[#009A44]" />
          <h2 className="text-base font-bold text-slate-900">
            02. Customer Application
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Customers report outages, fallen poles, sparking transformers, or faulty meters with explicit consent. Submissions start unverified and household coordinates remain strictly private.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <Network className="w-5 h-5 text-amber-600" />
          <h2 className="text-base font-bold text-slate-900">
            03. Network Topology Engine
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Distinguishes true logical electrical connections from components that are merely geographically close, flagging disconnected islands, voltage mismatches, and unverified lines.
          </p>
        </div>
      </section>

      {/* ReNOKA Interoperability & Prototype Scope */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Layers className="w-4 h-4 text-[#009A44]" />
            <span>Lesotho Land Cover (ReNOKA / FAO) Context</span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Toggle the environmental land cover layer inside the 3D Maseru Personnel View to inspect riparian zones along the Mohokare River, urban built areas, and highland escarpments for corridor planning.
          </p>
        </div>
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shield className="w-4 h-4 text-[#0A2E7A]" />
            <span>Pilot Prototype Scope & Data Governance</span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Submitted by Kopanang Masilo (Botho University). Current data is simulated for the Maseru pilot prototype and does not represent actual LEC operational infrastructure records.
          </p>
        </div>
      </section>
    </div>
  );
}
