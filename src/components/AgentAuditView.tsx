import { Play } from 'lucide-react';
import type {
  AgentScanRun,
  AuditLogEntry,
  GitHubMonitorStatus,
  OperatorAuthStatus,
  SanitizedConnectorStatus,
} from '../shared/types';
import { formatDateTime } from './formatters';
import { OperatorSessionBar } from './OperatorSessionBar';

interface AgentAuditViewProps {
  runs: AgentScanRun[];
  connector: SanitizedConnectorStatus | null;
  githubMonitor: GitHubMonitorStatus | null;
  auditLogs: AuditLogEntry[];
  authStatus: OperatorAuthStatus | null;
  scanning: boolean;
  onAuthChange: (nextStatus: OperatorAuthStatus) => void;
  onTriggerScan: () => Promise<void>;
}

export function AgentAuditView({
  runs,
  connector,
  githubMonitor,
  auditLogs,
  authStatus,
  scanning,
  onAuthChange,
  onTriggerScan,
}: AgentAuditViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Autonomous Sprite Agent &amp; Audit Log
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Fly.io Sprite worker execution history, sanitized Sprites Connector
            configuration, repository monitoring, and immutable audit records.
          </p>
        </div>

        <button
          type="button"
          disabled={scanning || !authStatus?.authenticated}
          onClick={() => void onTriggerScan()}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          {scanning ? 'Running Scan...' : 'Trigger Agent Scan'}
        </button>
      </div>

      <OperatorSessionBar authStatus={authStatus} onAuthChange={onAuthChange} />

      {connector && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Sprites Connector &amp; Background Monitoring
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6 text-xs">
            <div>
              <span className="text-slate-500 block">Dispatch Mode</span>
              <span className="mt-1 font-mono font-semibold text-slate-900 block">
                {connector.mode}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Background Loop</span>
              <span className="mt-1 font-mono text-slate-900 block">
                {connector.backgroundMonitoringEnabled ? 'Active' : 'Disabled'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Sprite App</span>
              <span className="mt-1 font-mono text-slate-900 block">
                {connector.spriteAppName}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Sprite Machine ID</span>
              <span className="mt-1 font-mono text-slate-900 block">
                {connector.spriteId}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Gateway Host</span>
              <span className="mt-1 font-mono text-slate-900 block truncate">
                {connector.gatewayHost ?? 'Unset (local loopback)'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Gateway Auth</span>
              <span className="mt-1 font-mono text-slate-900 block">
                {connector.authMode === 'sprite_identity' ? 'Sprite identity' : 'Local loopback'}
              </span>
            </div>
          </div>

          {connector.configError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
              Connector URL configuration notice: {connector.configError}
            </div>
          )}

          {githubMonitor && (
            <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <span>
                GitHub Tech Guard:{' '}
                <strong className="text-slate-900 font-mono">
                  {githubMonitor.configured
                    ? `${githubMonitor.repo} (${githubMonitor.status}${githubMonitor.gatewayConfigured ? ', sprites gateway' : ''})`
                    : 'Not configured'}
                </strong>
              </span>
              <span className="text-slate-500">{githubMonitor.summary}</span>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span>
              One-shot CLI: <code className="text-slate-900">npm run agent:scan</code>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Continuous Sprite loop:{' '}
              <code className="text-slate-900">npm run agent:worker</code>
            </span>
          </div>
        </section>
      )}

      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Agent Scan Runs ({runs.length})
          </h2>
        </div>
        {runs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No agent scan runs recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-4">Run ID &amp; Trigger</th>
                  <th className="py-2.5 px-3">Summary</th>
                  <th className="py-2.5 px-3 text-right">Scanned</th>
                  <th className="py-2.5 px-3 text-right">Retries</th>
                  <th className="py-2.5 px-4 text-right">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {runs.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono text-slate-900 block">{run.id}</span>
                      <span className="text-slate-500">
                        {run.triggerMode} · {run.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-700 max-w-md">
                      <p>{run.summary}</p>
                      {run.errorDetail && (
                        <p className="text-red-700 mt-0.5">{run.errorDetail}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                      {run.itemsScanned}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                      {run.retryCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateTime(run.completedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Immutable Audit Log ({auditLogs.length})
          </h2>
        </div>
        {auditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No audit events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">Actor</th>
                  <th className="py-2.5 px-3">Transition</th>
                  <th className="py-2.5 px-4">Finding / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">
                      {log.eventType}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {log.actor}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                      {log.previousStatus || log.newStatus
                        ? `${log.previousStatus ?? '—'} → ${log.newStatus ?? '—'}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 truncate max-w-sm">
                      {log.findingId ? `${log.findingId} · ` : ''}
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
