import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AgentAuditView } from './components/AgentAuditView';
import { FindingsView } from './components/FindingsView';
import { OperatorSessionBar } from './components/OperatorSessionBar';
import { OverviewView } from './components/OverviewView';
import { RecordsView } from './components/RecordsView';
import { api, ApiClientError } from './lib/api';
import type {
  AgentScanRun,
  AuditLogEntry,
  DashboardSummary,
  DeadlineRecord,
  GitHubMonitorStatus,
  InvoiceRecord,
  OperationalTaskRecord,
  OperatorAuthStatus,
  RiskDomain,
  RiskFinding,
  SanitizedConnectorStatus,
  SeverityBand,
  TechEventRecord,
  WorkflowStatus,
} from './shared/types';

type ActiveSection = 'overview' | 'findings' | 'records' | 'agent';

export default function App() {
  const [section, setSection] = useState<ActiveSection>('overview');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [findings, setFindings] = useState<RiskFinding[]>([]);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<OperatorAuthStatus | null>(null);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  const [domainFilter, setDomainFilter] = useState<RiskDomain | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<SeverityBand | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<WorkflowStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [tasks, setTasks] = useState<OperationalTaskRecord[]>([]);
  const [techEvents, setTechEvents] = useState<TechEventRecord[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineRecord[]>([]);

  const [agentRuns, setAgentRuns] = useState<AgentScanRun[]>([]);
  const [connector, setConnector] = useState<SanitizedConnectorStatus | null>(null);
  const [githubMonitor, setGithubMonitor] = useState<GitHubMonitorStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const loadFindings = useCallback(async () => {
    const res = await api.getFindings({
      domain: domainFilter,
      severity: severityFilter,
      status: statusFilter,
      search: searchQuery,
    });
    setFindings(res.findings);
  }, [domainFilter, severityFilter, statusFilter, searchQuery]);

  const loadAll = useCallback(async () => {
    setErrorBanner(null);
    try {
      const [auth, dash, findingRes, recordsRes, runsRes, logsRes] = await Promise.all([
        api.getAuthStatus(),
        api.getDashboard(),
        api.getFindings({
          domain: domainFilter,
          severity: severityFilter,
          status: statusFilter,
          search: searchQuery,
        }),
        api.getRecords(),
        api.getAgentRuns(),
        api.getAuditLogs(100),
      ]);

      setAuthStatus(auth);
      setSummary(dash);
      setFindings(findingRes.findings);
      setInvoices(recordsRes.invoices);
      setTasks(recordsRes.tasks);
      setTechEvents(recordsRes.techEvents);
      setDeadlines(recordsRes.deadlines);
      setAgentRuns(runsRes.runs);
      setConnector(runsRes.connector);
      setGithubMonitor(runsRes.githubMonitor);
      setAuditLogs(logsRes.logs);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to reach PREVENTA API'
      );
    } finally {
      setLoading(false);
    }
  }, [domainFilter, severityFilter, statusFilter, searchQuery]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadFindings().catch(() => undefined);
  }, [loadFindings]);

  async function handleRunScan() {
    setScanning(true);
    setScanNotice(null);
    setErrorBanner(null);
    try {
      const { run } = await api.triggerAgentScan();
      await loadAll();
      setScanNotice(run.summary);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setShowAuthPrompt(true);
        setErrorBanner(err.message);
      } else {
        setErrorBanner(err instanceof Error ? err.message : 'Agent scan failed');
      }
    } finally {
      setScanning(false);
    }
  }

  function handleSelectFindingFromOverview(finding: RiskFinding) {
    setSelectedFindingId(finding.id);
    setDomainFilter('all');
    setSeverityFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
    setSection('findings');
  }

  function handleFilterByDomain(domain: RiskDomain) {
    setDomainFilter(domain);
    setSeverityFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
    setSection('findings');
  }

  const navItems: Array<{ id: ActiveSection; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'findings', label: 'Findings' },
    { id: 'records', label: 'Records' },
    { id: 'agent', label: 'Agent & Audit' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => setSection('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            PREVENTA
          </button>

          <nav className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium text-slate-600 overflow-x-auto">
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-slate-900 text-slate-900'
                      : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleRunScan()}
              className="px-3 sm:px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`}
              />
              {scanning ? 'Scanning...' : 'Run Agent Scan'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {showAuthPrompt && !authStatus?.authenticated && (
          <OperatorSessionBar
            authStatus={authStatus}
            onAuthChange={(next) => {
              setAuthStatus(next);
              setErrorBanner(null);
              if (next.authenticated) {
                setShowAuthPrompt(false);
              }
            }}
          />
        )}

        {errorBanner && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-4">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="font-medium underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {scanNotice && (
          <div className="rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700 flex items-center justify-between gap-4">
            <span>{scanNotice}</span>
            <button
              type="button"
              onClick={() => setScanNotice(null)}
              className="font-medium text-slate-900 underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {section === 'overview' && (
          <OverviewView
            summary={summary}
            loading={loading}
            onSelectFinding={handleSelectFindingFromOverview}
            onFilterByDomain={handleFilterByDomain}
            onOpenFindings={() => setSection('findings')}
            onOpenRecords={() => setSection('records')}
          />
        )}

        {section === 'findings' && (
          <FindingsView
            findings={findings}
            loading={loading}
            selectedId={selectedFindingId}
            domainFilter={domainFilter}
            severityFilter={severityFilter}
            statusFilter={statusFilter}
            searchQuery={searchQuery}
            authStatus={authStatus}
            onAuthChange={setAuthStatus}
            onChangeDomainFilter={setDomainFilter}
            onChangeSeverityFilter={setSeverityFilter}
            onChangeStatusFilter={setStatusFilter}
            onChangeSearchQuery={setSearchQuery}
            onSelectId={setSelectedFindingId}
            onRefreshData={loadAll}
          />
        )}

        {section === 'records' && (
          <RecordsView
            invoices={invoices}
            tasks={tasks}
            techEvents={techEvents}
            deadlines={deadlines}
            loading={loading}
            authStatus={authStatus}
            onAuthChange={setAuthStatus}
            onRecordCreated={loadAll}
          />
        )}

        {section === 'agent' && (
          <AgentAuditView
            runs={agentRuns}
            connector={connector}
            githubMonitor={githubMonitor}
            auditLogs={auditLogs}
            authStatus={authStatus}
            scanning={scanning}
            onAuthChange={setAuthStatus}
            onTriggerScan={handleRunScan}
          />
        )}
      </main>
    </div>
  );
}
