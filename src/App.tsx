import { useState } from 'react';
import { LecLogoMark, LesothoFlagMark } from './components/LecBranding';
import { CustomerPortal } from './components/CustomerPortal';
import { PersonnelWorkspace } from './components/PersonnelWorkspace';
import { PilotOverview } from './components/PilotOverview';

type ActiveView = 'personnel' | 'customer' | 'pilot';

interface PersonnelSessionInfo {
  token: string;
  inspectorName: string;
  inspectorId: string;
  role: 'field_engineer' | 'network_supervisor';
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('personnel');
  const [personnelSession, setPersonnelSession] = useState<PersonnelSessionInfo | null>(null);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-16 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0 z-40">
        {/* Zone 1: Brand Lockup (single-line) */}
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <LecLogoMark className="h-7" />
          <LesothoFlagMark className="h-4.5 w-7" />
          <span className="hidden sm:inline text-sm font-bold tracking-tight text-slate-900">
            Maseru 3D Grid Atlas
          </span>
        </div>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="flex items-center gap-5 sm:gap-7 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setActiveView('personnel')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeView === 'personnel'
                ? 'text-[#0A2E7A] border-[#0A2E7A] font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            3D Grid View
          </button>
          <button
            type="button"
            onClick={() => setActiveView('customer')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeView === 'customer'
                ? 'text-[#009A44] border-[#009A44] font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Customer Portal
          </button>
          <button
            type="button"
            onClick={() => setActiveView('pilot')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeView === 'pilot'
                ? 'text-[#0A2E7A] border-[#0A2E7A] font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Pilot Scope
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          {personnelSession ? (
            <button
              type="button"
              onClick={() => setPersonnelSession(null)}
              className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              Sign Out ({personnelSession.inspectorId})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveView('personnel')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0A2E7A] hover:bg-blue-900 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              Personnel Access
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0">
        {activeView === 'personnel' && (
          <PersonnelWorkspace
            session={personnelSession}
            onAuthenticated={(sess) => setPersonnelSession(sess)}
            onLogout={() => setPersonnelSession(null)}
          />
        )}
        {activeView === 'customer' && <CustomerPortal />}
        {activeView === 'pilot' && (
          <PilotOverview
            onOpenPersonnel={() => setActiveView('personnel')}
            onOpenCustomer={() => setActiveView('customer')}
          />
        )}
      </main>
    </div>
  );
}
