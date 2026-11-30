import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import type {
  ActionExecutionResult,
  AuditLogEntry,
  InvestigationReport,
  OperatorAuthStatus,
  RiskDomain,
  RiskFinding,
  SeverityBand,
  WorkflowStatus,
} from '../shared/types';
import {
  formatActionCategory,
  formatDateTime,
  formatDomainLabel,
  formatSeverityLabel,
  isGuardedActionCategory,
  severityTextClass,
  statusTextClass,
} from './formatters';
import { OperatorSessionBar } from './OperatorSessionBar';

interface FindingsViewProps {
  findings: RiskFinding[];
  loading: boolean;
  selectedId: string | null;
  domainFilter: RiskDomain | 'all';
  severityFilter: SeverityBand | 'all';
  statusFilter: WorkflowStatus | 'all';
  searchQuery: string;
  authStatus: OperatorAuthStatus | null;
  onAuthChange: (nextStatus: OperatorAuthStatus) => void;
  onChangeDomainFilter: (domain: RiskDomain | 'all') => void;
  onChangeSeverityFilter: (severity: SeverityBand | 'all') => void;
  onChangeStatusFilter: (status: WorkflowStatus | 'all') => void;
  onChangeSearchQuery: (value: string) => void;
  onSelectId: (id: string) => void;
  onRefreshData: () => Promise<void>;
}

export function FindingsView({
  findings,
  loading,
  selectedId,
  domainFilter,
  severityFilter,
  statusFilter,
  searchQuery,
  authStatus,
  onAuthChange,
  onChangeDomainFilter,
  onChangeSeverityFilter,
  onChangeStatusFilter,
  onChangeSearchQuery,
  onSelectId,
  onRefreshData,
}: FindingsViewProps) {
  const [reason, setReason] = useState('');
  const [investigation, setInvestigation] = useState<InvestigationReport | null>(null);
  const [detailLogs, setDetailLogs] = useState<AuditLogEntry[]>([]);
  const [correlatedFindings, setCorrelatedFindings] = useState<RiskFinding[]>([]);
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [executingAction, setExecutingAction] = useState(false);
  const [runningAiInvestigation, setRunningAiInvestigation] = useState(false);
  const [guardBanner, setGuardBanner] = useState<{
    kind: 'blocked' | 'executed' | 'error' | 'info';
    title: string;
    detail: string;
  } | null>(null);

  const selectedFinding =
    findings.find((item) => item.id === selectedId) ?? findings[0] ?? null;

  useEffect(() => {
    setGuardBanner(null);
    setReason('');
    if (!selectedFinding) {
      setInvestigation(null);
      setDetailLogs([]);
      setCorrelatedFindings([]);
      return;
    }

    let cancelled = false;
    void api
      .getFindingDetail(selectedFinding.id)
      .then((res) => {
        if (!cancelled) {
          setInvestigation(res.investigation);
          setDetailLogs(res.auditLogs);
          setCorrelatedFindings(res.correlatedFindings);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInvestigation(null);
          setDetailLogs([]);
          setCorrelatedFindings([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFinding?.id, selectedFinding?.status, selectedFinding?.executedAt]);

  async function handleDecision(decision: 'approved' | 'rejected') {
    if (!selectedFinding) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setGuardBanner({
        kind: 'error',
        title: 'Decision reason required',
        detail: 'Enter a brief justification (at least 3 characters) for the audit log.',
      });
      return;
    }

    setSubmittingDecision(true);
    setGuardBanner(null);
    try {
      await api.decideFinding(selectedFinding.id, {
        decision,
        reason: trimmedReason,
      });
      setReason('');
      await onRefreshData();
      setGuardBanner({
        kind: 'info',
        title:
          decision === 'approved'
            ? 'Finding approved — protected action unlocked'
            : 'Finding rejected — action remains blocked',
        detail: `Recorded ${decision} decision by ${authStatus?.operatorName ?? 'verified operator'}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save decision';
      setGuardBanner({
        kind: 'error',
        title: 'Decision update failed',
        detail: msg,
      });
    } finally {
      setSubmittingDecision(false);
    }
  }

  async function handleExecuteProtectedAction() {
    if (!selectedFinding) return;
    setExecutingAction(true);
    setGuardBanner(null);
    try {
      const result: ActionExecutionResult = await api.executeFindingAction(
        selectedFinding.id,
        {
          justification: reason.trim() || 'Manual execution from PREVENTA console',
        }
      );
      await onRefreshData();
      setGuardBanner({
        kind: 'executed',
        title: `Action executed (${result.dispatchReference})`,
        detail: result.message,
      });
    } catch (err) {
      await onRefreshData();
      if (err instanceof ApiClientError && err.status === 403) {
        setGuardBanner({
          kind: 'blocked',
          title: `Blocked by Server Action Guard (HTTP 403 · ${err.code})`,
          detail: err.message,
        });
      } else {
        const msg = err instanceof Error ? err.message : 'Execution failed';
        setGuardBanner({
          kind: 'error',
          title: 'Execution error',
          detail: msg,
        });
      }
    } finally {
      setExecutingAction(false);
    }
  }

  async function handleRunAiInvestigation() {
    if (!selectedFinding) return;
    setRunningAiInvestigation(true);
    setGuardBanner(null);
    try {
      const res = await api.investigateWithAi(selectedFinding.id);
      setInvestigation(res.investigation);
      await onRefreshData();
      setGuardBanner({
        kind: 'info',
        title: 'AI Investigation Report Saved',
        detail: `Persisted Gemini investigation report (${res.investigation.id}) with confidence ${res.investigation.confidenceScore}%.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'AI investigation enrichment failed';
      setGuardBanner({
        kind: 'error',
        title: 'AI Investigation Unavailable',
        detail: msg,
      });
    } finally {
      setRunningAiInvestigation(false);
    }
  }

  const statusTabs: Array<{ value: WorkflowStatus | 'all'; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'pending', label: 'Pending' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
  ];

  const domainTabs: Array<{ value: RiskDomain | 'all'; label: string }> = [
    { value: 'all', label: 'All Domains' },
    { value: 'financial', label: 'Financial' },
    { value: 'operational', label: 'Operational' },
    { value: 'technology', label: 'Technology' },
    { value: 'deadline', label: 'Deadline' },
  ];

  const isAuthenticated = Boolean(authStatus?.authenticated);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {statusTabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => onChangeStatusFilter(tab.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {domainTabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => onChangeDomainFilter(tab.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  domainFilter === tab.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) =>
              onChangeSeverityFilter(e.target.value as SeverityBand | 'all')
            }
            className="h-9 px-3 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical (85–100)</option>
            <option value="high">High (60–84)</option>
            <option value="medium">Medium (30–59)</option>
            <option value="low">Low (0–29)</option>
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder="Search findings or vendor..."
              className="h-9 w-60 pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Risk Findings ({findings.length})
            </h2>
            <span className="text-xs text-slate-500">
              Sorted by deterministic score
            </span>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-12 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : findings.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                No findings match the current filters
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Adjust your domain, severity, or status filter, or trigger a new agent scan.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-4">Finding &amp; Domain</th>
                    <th className="py-2.5 px-3">Severity</th>
                    <th className="py-2.5 px-3">Gate Status</th>
                    <th className="py-2.5 px-4 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {findings.map((item) => {
                    const isSelected = selectedFinding?.id === item.id;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => onSelectId(item.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4 max-w-xs">
                          <p className="font-medium text-slate-900 truncate">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 truncate">
                            {formatDomainLabel(item.domain)} · {item.detectorName}
                            {item.correlationEscalationPoints > 0
                              ? ` · Cross-domain +${item.correlationEscalationPoints}`
                              : ''}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          <span className={severityTextClass(item.severity)}>
                            {formatSeverityLabel(item.severity)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          <span className={statusTextClass(item.status)}>
                            {item.executedAt
                              ? 'Executed'
                              : item.status.charAt(0).toUpperCase() +
                                item.status.slice(1)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {item.score}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white">
          {!selectedFinding ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">
                Select a risk finding to inspect evidence, investigation report, and
                manage its approval gate.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              <div className="p-5">
                <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                  <span>
                    {formatDomainLabel(selectedFinding.domain)} ·{' '}
                    <span className="font-mono">{selectedFinding.id}</span>
                  </span>
                  <span className={severityTextClass(selectedFinding.severity)}>
                    {formatSeverityLabel(selectedFinding.severity)} · Score{' '}
                    <span className="font-mono tabular-nums">
                      {selectedFinding.score}
                    </span>
                  </span>
                </div>
                <h3 className="mt-2 text-base font-semibold text-slate-900">
                  {selectedFinding.title}
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {selectedFinding.summary}
                </p>

                <div className="mt-4 grid grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <span className="text-slate-500 block">Base Score</span>
                    <span className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 block">
                      {selectedFinding.baseScore}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Correlation Boost</span>
                    <span className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 block">
                      +{selectedFinding.correlationEscalationPoints}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Final Score</span>
                    <span className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 block">
                      {selectedFinding.score} / 100
                    </span>
                  </div>
                </div>
              </div>

              {investigation && (
                <div className="p-5 space-y-3 bg-slate-50/50">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <FileSearch className="w-4 h-4 text-slate-700" />
                      <h4 className="text-xs font-semibold text-slate-900">
                        Persisted Investigation Report
                      </h4>
                    </div>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {investigation.generationMode === 'gemini_ai'
                        ? 'Gemini AI'
                        : 'Deterministic'}{' '}
                      · {investigation.confidenceScore}% conf
                    </span>
                  </div>

                  <div className="space-y-2 text-xs text-slate-700">
                    <p>
                      <strong className="text-slate-900">Root Cause:</strong>{' '}
                      {investigation.rootCause}
                    </p>
                    <p>
                      <strong className="text-slate-900">Impact:</strong>{' '}
                      {investigation.impactAssessment}
                    </p>
                    <p>
                      <strong className="text-slate-900">Correlation:</strong>{' '}
                      {investigation.correlationNarrative}
                    </p>
                  </div>

                  {investigation.recommendedActions.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-900 mb-1">
                        Recommended Preventive Actions
                      </p>
                      <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                        {investigation.recommendedActions.map((act, idx) => (
                          <li key={idx}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={runningAiInvestigation || !isAuthenticated}
                      onClick={() => void handleRunAiInvestigation()}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {runningAiInvestigation
                        ? 'Generating Gemini Report...'
                        : 'Enrich Investigation with Gemini AI'}
                    </button>
                  </div>
                </div>
              )}

              <div className="p-5 space-y-3">
                <h4 className="text-xs font-semibold text-slate-900">
                  Detector Evidence &amp; Correlation
                </h4>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs pt-1">
                  {Object.entries(selectedFinding.evidence.metrics).map(([key, val]) => (
                    <div
                      key={key}
                      className="flex justify-between gap-2 border-b border-slate-100 pb-1"
                    >
                      <dt className="text-slate-500 truncate">{key}</dt>
                      <dd className="font-mono tabular-nums text-slate-900 shrink-0">
                        {String(val)}
                      </dd>
                    </div>
                  ))}
                </dl>

                {selectedFinding.evidence.correlationReasons.length > 0 && (
                  <div className="pt-2 space-y-1">
                    <p className="text-xs font-medium text-slate-800">
                      Cross-Domain Signals (
                      {selectedFinding.correlatedDomains.join(' + ')})
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {selectedFinding.evidence.correlationReasons.map((line, idx) => (
                        <li key={idx}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {correlatedFindings.length > 0 && (
                  <div className="pt-2">
                    <p className="text-xs font-medium text-slate-700 mb-1.5">
                      Linked Findings ({correlatedFindings.length})
                    </p>
                    <div className="space-y-1">
                      {correlatedFindings.map((linked) => (
                        <button
                          key={linked.id}
                          type="button"
                          onClick={() => onSelectId(linked.id)}
                          className="w-full text-left text-xs px-2.5 py-1.5 rounded border border-slate-200 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate text-slate-800">
                            {formatDomainLabel(linked.domain)} · {linked.title}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 shrink-0">
                            {linked.score}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Approval Gate &amp; Action Guard
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatActionCategory(selectedFinding.actionCategory)}
                    </p>
                  </div>
                  <span className={`text-xs ${statusTextClass(selectedFinding.status)}`}>
                    {selectedFinding.status.toUpperCase()}
                  </span>
                </div>

                <OperatorSessionBar
                  authStatus={authStatus}
                  onAuthChange={onAuthChange}
                  compact
                />

                {guardBanner && (
                  <div
                    className={`rounded-md border p-3 text-xs ${
                      guardBanner.kind === 'blocked' || guardBanner.kind === 'error'
                        ? 'border-red-200 bg-red-50 text-red-900'
                        : guardBanner.kind === 'executed'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {guardBanner.kind === 'blocked' || guardBanner.kind === 'error' ? (
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                      ) : guardBanner.kind === 'executed' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-slate-700" />
                      )}
                      <div>
                        <p className="font-semibold">{guardBanner.title}</p>
                        <p className="mt-0.5 leading-relaxed">{guardBanner.detail}</p>
                      </div>
                    </div>
                  </div>
                )}

                {selectedFinding.actorDecisionBy && (
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-3">
                    <span className="font-medium text-slate-900">
                      {selectedFinding.status === 'approved' ? 'Approved' : 'Rejected'} by{' '}
                      {selectedFinding.actorDecisionBy}
                    </span>{' '}
                    on {formatDateTime(selectedFinding.actorDecisionAt)}
                    {selectedFinding.decisionReason && (
                      <p className="mt-1 text-slate-700">
                        Reason: {selectedFinding.decisionReason}
                      </p>
                    )}
                  </div>
                )}

                {!selectedFinding.executedAt && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Audit Justification
                      </label>
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Verified PO & vendor ledger..."
                        className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={submittingDecision || !isAuthenticated}
                        onClick={() => void handleDecision('approved')}
                        className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={submittingDecision || !isAuthenticated}
                        onClick={() => void handleDecision('rejected')}
                        className="px-4 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                  <div className="text-xs text-slate-500">
                    {selectedFinding.executedAt ? (
                      <span>
                        Executed at {formatDateTime(selectedFinding.executedAt)}
                      </span>
                    ) : isGuardedActionCategory(selectedFinding.actionCategory) ? (
                      <span>
                        {selectedFinding.status === 'approved'
                          ? 'Guard satisfied: ready for Sprites Connector dispatch.'
                          : 'Guard active: server rejects execution until approved.'}
                      </span>
                    ) : (
                      <span>Advisory review action</span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={
                      executingAction ||
                      Boolean(selectedFinding.executedAt) ||
                      !isAuthenticated
                    }
                    onClick={() => void handleExecuteProtectedAction()}
                    className={`px-4 py-2 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                      selectedFinding.status === 'approved'
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'bg-slate-100 text-slate-800 border border-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {selectedFinding.executedAt
                      ? 'Already Executed'
                      : selectedFinding.actionLabel}
                  </button>
                </div>
              </div>

              {detailLogs.length > 0 && (
                <div className="p-5">
                  <h4 className="text-xs font-semibold text-slate-900 mb-2">
                    Finding Audit Trail
                  </h4>
                  <div className="space-y-2">
                    {detailLogs.slice(0, 6).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-2 text-xs text-slate-600"
                      >
                        <span className="truncate">
                          <span className="font-mono text-slate-800">{log.eventType}</span>{' '}
                          by {log.actor}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
