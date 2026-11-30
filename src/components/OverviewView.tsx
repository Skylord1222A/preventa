import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import type { DashboardSummary, RiskDomain, RiskFinding } from '../shared/types';
import {
  formatActionCategory,
  formatDateTime,
  formatDomainLabel,
  formatSeverityLabel,
  severityTextClass,
  statusTextClass,
} from './formatters';

interface OverviewViewProps {
  summary: DashboardSummary | null;
  loading: boolean;
  onSelectFinding: (finding: RiskFinding) => void;
  onFilterByDomain: (domain: RiskDomain) => void;
  onOpenFindings: () => void;
  onOpenRecords: () => void;
}

export function OverviewView({
  summary,
  loading,
  onSelectFinding,
  onFilterByDomain,
  onOpenFindings,
  onOpenRecords,
}: OverviewViewProps) {
  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="h-24 rounded-lg border border-slate-200 bg-white p-5 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-lg border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
        <h2 className="text-lg font-semibold text-slate-900">
          Operations summary unavailable
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Unable to load risk metrics from the persistent SQLite store.
        </p>
      </div>
    );
  }

  const latestRun = summary.recentRuns[0] ?? null;
  const domains: RiskDomain[] = ['financial', 'operational', 'technology', 'deadline'];
  const totalSeverityCount = Math.max(1, summary.totals.allFindings);
  const severityBars = [
    {
      label: 'Critical',
      count: summary.totals.critical,
      colorClass: 'bg-red-600',
      textClass: 'text-red-700',
    },
    {
      label: 'High',
      count: summary.totals.high,
      colorClass: 'bg-amber-500',
      textClass: 'text-amber-700',
    },
    {
      label: 'Medium',
      count: summary.totals.medium,
      colorClass: 'bg-slate-500',
      textClass: 'text-slate-700',
    },
    {
      label: 'Low',
      count: summary.totals.low,
      colorClass: 'bg-emerald-600',
      textClass: 'text-emerald-700',
    },
  ];

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Risk Prevention &amp; Approval Gate
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Deterministic multi-domain risk scoring with cross-domain correlation,
            persisted investigations, and server-enforced approval gating.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenRecords}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Submit Record
          </button>
          <button
            type="button"
            onClick={onOpenFindings}
            className="px-4 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
          >
            Review Queue
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Pending Approvals</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {summary.totals.pending}
          </p>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {summary.totals.approved} approved · {summary.totals.rejected} rejected
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Critical &amp; High Risks</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-red-700 font-mono tabular-nums">
            {summary.totals.critical + summary.totals.high}
          </p>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {summary.totals.investigationsCount} investigations saved
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Guarded Actions Blocked</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {summary.totals.guardedActionsBlocked}
          </p>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {summary.totals.executedActions} executed after sign-off
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Sprite Agent &amp; Connector</p>
          <p className="mt-2 text-base font-semibold text-slate-900 truncate">
            {summary.connector.mode === 'sprites_gateway'
              ? summary.connector.gatewayHost ?? 'Sprites Gateway'
              : 'Local Loopback Mode'}
          </p>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {latestRun
              ? `Last scan ${formatDateTime(latestRun.completedAt)} · ${latestRun.itemsScanned} items`
              : 'No scans recorded yet'}
          </p>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Severity Distribution &amp; Monitoring Coverage
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Background loop:{' '}
              {summary.connector.backgroundMonitoringEnabled ? 'Active' : 'Disabled'} ·
              GitHub monitor:{' '}
              {summary.githubMonitor.configured
                ? `${summary.githubMonitor.repo} (${summary.githubMonitor.status})`
                : 'Not configured'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            {severityBars.map((item) => (
              <span key={item.label} className={`${item.textClass} tabular-nums`}>
                {item.label}: <strong className="font-mono">{item.count}</strong>
              </span>
            ))}
          </div>
        </div>

        <div
          className="mt-4 h-3 w-full rounded-sm bg-slate-100 overflow-hidden flex"
          role="img"
          aria-label={`Severity breakdown: ${summary.totals.critical} critical, ${summary.totals.high} high, ${summary.totals.medium} medium, ${summary.totals.low} low`}
        >
          {severityBars.map((item) => {
            const widthPct = (item.count / totalSeverityCount) * 100;
            if (widthPct <= 0) return null;
            return (
              <div
                key={item.label}
                style={{ width: `${widthPct}%` }}
                className={`${item.colorClass} h-full transition-all`}
                title={`${item.label}: ${item.count}`}
              />
            );
          })}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Domain Risk Exposure
            </h2>
            <span className="text-xs text-slate-500">Click row to filter</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-5">Domain</th>
                  <th className="py-2.5 px-3 text-right">Findings</th>
                  <th className="py-2.5 px-3 text-right">Pending</th>
                  <th className="py-2.5 px-5 text-right">Peak Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {domains.map((domain) => {
                  const stats = summary.domainBreakdown[domain];
                  return (
                    <tr
                      key={domain}
                      onClick={() => onFilterByDomain(domain)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-5">
                        <span className="font-medium text-slate-900 block">
                          {formatDomainLabel(domain)}
                        </span>
                        <div className="mt-1.5 h-1.5 w-28 bg-slate-100 rounded-sm overflow-hidden">
                          <div
                            className={`h-full ${
                              stats.maxScore >= 85
                                ? 'bg-red-600'
                                : stats.maxScore >= 60
                                  ? 'bg-amber-500'
                                  : 'bg-slate-600'
                            }`}
                            style={{ width: `${stats.maxScore}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {stats.count}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700">
                        {stats.pendingCount}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {stats.maxScore}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Priority Risk Queue
            </h2>
            <button
              type="button"
              onClick={onOpenFindings}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
            >
              View all {summary.totals.allFindings} findings
            </button>
          </div>
          {summary.recentFindings.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">
                No active risk findings detected across monitored records.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {summary.recentFindings.map((finding) => (
                <button
                  key={finding.id}
                  type="button"
                  onClick={() => onSelectFinding(finding)}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-50 transition-colors flex items-start justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{formatDomainLabel(finding.domain)}</span>
                      <span aria-hidden="true">·</span>
                      <span className={severityTextClass(finding.severity)}>
                        {formatSeverityLabel(finding.severity)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={statusTextClass(finding.status)}>
                        {finding.status.charAt(0).toUpperCase() + finding.status.slice(1)}
                      </span>
                      {finding.correlationEscalationPoints > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-700 font-medium">
                            Cross-domain +{finding.correlationEscalationPoints}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900 truncate">
                      {finding.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 truncate">
                      {formatActionCategory(finding.actionCategory)} · {finding.detectorName}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="text-base font-semibold font-mono tabular-nums text-slate-900">
                      {finding.score}
                    </span>
                    <div className="mt-1 flex items-center justify-end gap-1 text-xs text-slate-500">
                      {finding.status === 'approved' ? (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-amber-700" />
                      )}
                      <span>{finding.executedAt ? 'Executed' : finding.status}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
