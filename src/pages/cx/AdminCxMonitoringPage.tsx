import { useState } from 'react';
import { BarChart3, ClipboardList, Clock, Smartphone } from 'lucide-react';
import { CxAgentActivityLogsPanel } from '../../components/cx/CxAgentActivityLogsPanel';
import { CxOverviewPanel } from '../../components/cx/CxOverviewPanel';
import { CxMyIconVoipResultsPage } from './CxMyIconVoipResultsPage';
import { CxResultsPage } from './CxResultsPage';

export function AdminCxMonitoringPage() {
  const [activeTab, setActiveTab] = useState<
    'overview' | 'results' | 'rating_myicon' | 'activity_logs'
  >('overview');

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Tab monitoring Customer Experience"
        className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-white p-1.5 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          onClick={() => setActiveTab('overview')}
          className={`inline-flex min-h-9.5 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
            activeTab === 'overview'
              ? 'bg-primary text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
          }`}
        >
          <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Dashboard &amp; KPI CX</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'results'}
          onClick={() => setActiveTab('results')}
          className={`inline-flex min-h-9.5 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
            activeTab === 'results'
              ? 'bg-primary text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
          }`}
        >
          <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Hasil Pengisian &amp; Reassign</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rating_myicon'}
          onClick={() => setActiveTab('rating_myicon')}
          className={`inline-flex min-h-9.5 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
            activeTab === 'rating_myicon'
              ? 'bg-primary text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
          }`}
        >
          <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Rating MyICON+ &amp; VoIP</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'activity_logs'}
          onClick={() => setActiveTab('activity_logs')}
          className={`inline-flex min-h-9.5 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
            activeTab === 'activity_logs'
              ? 'bg-primary text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
          }`}
        >
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Log Login &amp; Shift Agent</span>
        </button>
      </div>

      {activeTab === 'overview' ? (
        <CxOverviewPanel allowToggleAgentDuty={true} />
      ) : activeTab === 'results' ? (
        <CxResultsPage />
      ) : activeTab === 'rating_myicon' ? (
        <CxMyIconVoipResultsPage />
      ) : (
        <CxAgentActivityLogsPanel />
      )}
    </div>
  );
}
