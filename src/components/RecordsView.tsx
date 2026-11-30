import { useState, type FormEvent } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { api } from '../lib/api';
import type {
  DeadlineCategory,
  DeadlineRecord,
  InvoiceRecord,
  OperationalTaskRecord,
  OperatorAuthStatus,
  TechEventRecord,
} from '../shared/types';
import { formatCurrencyCents, formatDateTime } from './formatters';
import { OperatorSessionBar } from './OperatorSessionBar';

type RecordTab = 'invoices' | 'tasks' | 'techEvents' | 'deadlines';

interface RecordsViewProps {
  invoices: InvoiceRecord[];
  tasks: OperationalTaskRecord[];
  techEvents: TechEventRecord[];
  deadlines: DeadlineRecord[];
  loading: boolean;
  authStatus: OperatorAuthStatus | null;
  onAuthChange: (nextStatus: OperatorAuthStatus) => void;
  onRecordCreated: () => Promise<void>;
}

export function RecordsView({
  invoices,
  tasks,
  techEvents,
  deadlines,
  loading,
  authStatus,
  onAuthChange,
  onRecordCreated,
}: RecordsViewProps) {
  const [tab, setTab] = useState<RecordTab>('invoices');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const [vendorName, setVendorName] = useState('Nordic Freight Logistics');
  const [invoiceNumber, setInvoiceNumber] = useState('INV-2026-8841-DUP');
  const [amountDollars, setAmountDollars] = useState('18450.00');
  const [currency, setCurrency] = useState('USD');
  const [issuedDate, setIssuedDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(
    new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
  );
  const [poReference, setPoReference] = useState('PO-90214');

  const [taskTitle, setTaskTitle] = useState('');
  const [taskOwner, setTaskOwner] = useState('E. Lindqvist');
  const [workflowStage, setWorkflowStage] =
    useState<OperationalTaskRecord['workflowStage']>('blocked');
  const [slaDueAt, setSlaDueAt] = useState(
    new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 16)
  );
  const [requiresSignoff, setRequiresSignoff] = useState(true);
  const [signedOffBy, setSignedOffBy] = useState('');
  const [blockedReason, setBlockedReason] = useState('');
  const [taskPriority, setTaskPriority] =
    useState<OperationalTaskRecord['priority']>('high');

  const [serviceName, setServiceName] = useState('Apex Cloud Systems');
  const [eventType, setEventType] =
    useState<TechEventRecord['eventType']>('webhook_failure');
  const [errorRatePct, setErrorRatePct] = useState('14.2');
  const [latencyMs, setLatencyMs] = useState('2950');
  const [httpStatus, setHttpStatus] = useState('503');
  const [endpoint, setEndpoint] = useState(
    'https://connector.internal/webhooks/settlement'
  );
  const [techSummary, setTechSummary] = useState(
    'Upstream webhook gateway timeout on settlement callback'
  );

  const [deadlineTitle, setDeadlineTitle] = useState('');
  const [domainRef, setDomainRef] = useState('Nordic Freight Logistics');
  const [deadlineCategory, setDeadlineCategory] =
    useState<DeadlineCategory>('deadline');
  const [deadlineDueAt, setDeadlineDueAt] = useState(
    new Date(Date.now() + 12 * 3_600_000).toISOString().slice(0, 16)
  );
  const [timezoneOffset, setTimezoneOffset] = useState('UTC+00:00');
  const [reportedTimezone, setReportedTimezone] = useState('UTC-08:00');
  const [expectedAmount, setExpectedAmount] = useState('9200');
  const [calculatedAmount, setCalculatedAmount] = useState('92000');
  const [unitLabel, setUnitLabel] = useState('USD');
  const [expectedUnit, setExpectedUnit] = useState('USD');

  const isAuthenticated = Boolean(authStatus?.authenticated);

  function applyDuplicateInvoicePreset() {
    setVendorName('Nordic Freight Logistics');
    setInvoiceNumber('INV-2026-8841');
    setAmountDollars('18450.00');
    setCurrency('USD');
    setPoReference('PO-90214');
    setIssuedDate(new Date().toISOString().slice(0, 10));
    setFeedback(null);
  }

  function applyLegitimateInvoicePreset() {
    setVendorName('Meridian Fiber Corp');
    setInvoiceNumber(`MF-2026-${Math.floor(100 + Math.random() * 899)}`);
    setAmountDollars('4625.00');
    setCurrency('USD');
    setPoReference(`PO-${Math.floor(91000 + Math.random() * 899)}`);
    setIssuedDate(new Date().toISOString().slice(0, 10));
    setFeedback(null);
  }

  async function handleSubmitInvoice(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const parsedAmount = Number.parseFloat(amountDollars);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        throw new Error('Amount must be a positive number');
      }
      const res = await api.createInvoice({
        vendorName,
        invoiceNumber,
        amountCents: Math.round(parsedAmount * 100),
        currency,
        issuedDate,
        dueDate,
        poReference,
      });
      await onRecordCreated();
      setFeedback({
        kind: 'success',
        text: `Saved invoice ${res.invoice.invoiceNumber}. Detector scan: ${res.scanRun.summary}`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create invoice',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitTask(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.createTask({
        title: taskTitle,
        owner: taskOwner,
        workflowStage,
        slaDueAt: new Date(slaDueAt).toISOString(),
        requiresSignoff,
        signedOffBy: signedOffBy.trim() || null,
        blockedReason: blockedReason.trim() || null,
        priority: taskPriority,
      });
      setTaskTitle('');
      setBlockedReason('');
      await onRecordCreated();
      setFeedback({
        kind: 'success',
        text: `Saved task "${res.task.title}". Detector scan: ${res.scanRun.summary}`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create task',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitTechEvent(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.createTechEvent({
        serviceName,
        eventType,
        errorRatePct: Number.parseFloat(errorRatePct) || 0,
        latencyMs: Number.parseInt(latencyMs, 10) || 0,
        httpStatus: Number.parseInt(httpStatus, 10) || 200,
        lastConfigSyncAt: new Date(Date.now() - 74 * 3_600_000).toISOString(),
        endpoint,
        summary: techSummary,
      });
      await onRecordCreated();
      setFeedback({
        kind: 'success',
        text: `Recorded tech event for ${res.techEvent.serviceName}. Detector scan: ${res.scanRun.summary}`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create tech event',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitDeadline(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.createDeadline({
        title: deadlineTitle,
        domainRef,
        category: deadlineCategory,
        dueAt: new Date(deadlineDueAt).toISOString(),
        timezoneOffset,
        reportedTimezone,
        expectedAmount: expectedAmount.trim() ? Number.parseFloat(expectedAmount) : null,
        calculatedAmount: calculatedAmount.trim()
          ? Number.parseFloat(calculatedAmount)
          : null,
        unitLabel: unitLabel.trim() || null,
        expectedUnit: expectedUnit.trim() || null,
      });
      setDeadlineTitle('');
      await onRecordCreated();
      setFeedback({
        kind: 'success',
        text: `Saved ${res.deadline.category} "${res.deadline.title}". Detector scan: ${res.scanRun.summary}`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create deadline',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const tabs: Array<{ id: RecordTab; label: string; count: number }> = [
    { id: 'invoices', label: 'Invoices', count: invoices.length },
    { id: 'tasks', label: 'Operational Tasks', count: tasks.length },
    { id: 'techEvents', label: 'Tech Events', count: techEvents.length },
    { id: 'deadlines', label: 'Deadlines & Contracts', count: deadlines.length },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Operational Records &amp; Submissions
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Submit new financial, operational, technology, or deadline/contract records to
            persist in SQLite and immediately run deterministic risk detection.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setFeedback(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>
      </div>

      <OperatorSessionBar
        authStatus={authStatus}
        onAuthChange={onAuthChange}
      />

      {feedback && (
        <div
          className={`rounded-md border px-4 py-3 text-xs flex items-center gap-2 ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Persisted {tabs.find((t) => t.id === tab)?.label}
            </h2>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : tab === 'invoices' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-4">Vendor &amp; PO</th>
                    <th className="py-2.5 px-3">Invoice #</th>
                    <th className="py-2.5 px-3">Issued</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{inv.vendorName}</p>
                        <p className="text-slate-500 font-mono">{inv.poReference}</p>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-800">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-600">
                        {inv.issuedDate}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrencyCents(inv.amountCents, inv.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : tab === 'tasks' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-4">Task</th>
                    <th className="py-2.5 px-3">Stage</th>
                    <th className="py-2.5 px-3">Sign-off</th>
                    <th className="py-2.5 px-4 text-right">SLA Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {tasks.map((task) => (
                    <tr key={task.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{task.title}</p>
                        <p className="text-slate-500">{task.owner}</p>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700">
                        {task.workflowStage}
                      </td>
                      <td className="py-3 px-3 text-slate-700">
                        {task.requiresSignoff
                          ? task.signedOffBy ?? 'Missing'
                          : 'Not required'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatDateTime(task.slaDueAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : tab === 'techEvents' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-4">Service &amp; Type</th>
                    <th className="py-2.5 px-3 text-right">HTTP</th>
                    <th className="py-2.5 px-3 text-right">Err %</th>
                    <th className="py-2.5 px-4 text-right">Last Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {techEvents.map((evt) => (
                    <tr key={evt.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">
                          {evt.serviceName} ·{' '}
                          <span className="font-mono text-slate-600">{evt.eventType}</span>
                        </p>
                        <p className="text-slate-500 truncate max-w-xs">{evt.endpoint}</p>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                        {evt.httpStatus}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                        {evt.errorRatePct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatDateTime(evt.lastConfigSyncAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-4">Title &amp; Category</th>
                    <th className="py-2.5 px-3">Timezones</th>
                    <th className="py-2.5 px-3 text-right">Calc Check</th>
                    <th className="py-2.5 px-4 text-right">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {deadlines.map((ddl) => (
                    <tr key={ddl.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{ddl.title}</p>
                        <p className="text-slate-500">
                          {ddl.domainRef} ·{' '}
                          <span className="font-mono">{ddl.category}</span>
                        </p>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700">
                        {ddl.reportedTimezone} / {ddl.timezoneOffset}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                        {ddl.expectedAmount !== null && ddl.calculatedAmount !== null
                          ? `${ddl.expectedAmount} vs ${ddl.calculatedAmount}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatDateTime(ddl.dueAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5">
          {tab === 'invoices' && (
            <form onSubmit={(e) => void handleSubmitInvoice(e)} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Submit Invoice
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={applyDuplicateInvoicePreset}
                    className="text-xs text-blue-700 hover:underline cursor-pointer"
                  >
                    Preset: Duplicate
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={applyLegitimateInvoicePreset}
                    className="text-xs text-slate-600 hover:underline cursor-pointer"
                  >
                    Preset: Distinct
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vendor Name
                </label>
                <input
                  required
                  type="text"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Invoice Number
                  </label>
                  <input
                    required
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PO Reference
                  </label>
                  <input
                    required
                    type="text"
                    value={poReference}
                    onChange={(e) => setPoReference(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Amount
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={amountDollars}
                    onChange={(e) => setAmountDollars(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Currency
                  </label>
                  <input
                    required
                    type="text"
                    maxLength={3}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Issued Date
                  </label>
                  <input
                    required
                    type="date"
                    value={issuedDate}
                    onChange={(e) => setIssuedDate(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Due Date
                  </label>
                  <input
                    required
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !isAuthenticated}
                className="w-full h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {submitting ? 'Submitting & Scanning...' : 'Submit Invoice & Scan'}
              </button>
            </form>
          )}

          {tab === 'tasks' && (
            <form onSubmit={(e) => void handleSubmitTask(e)} className="space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Submit Operational Task
              </h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Task Title
                </label>
                <input
                  required
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Nordic Freight treasury hold clearance"
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Owner
                  </label>
                  <input
                    required
                    type="text"
                    value={taskOwner}
                    onChange={(e) => setTaskOwner(e.target.value)}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Workflow Stage
                  </label>
                  <select
                    value={workflowStage}
                    onChange={(e) =>
                      setWorkflowStage(
                        e.target.value as OperationalTaskRecord['workflowStage']
                      )
                    }
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="queued">Queued</option>
                    <option value="in_progress">In Progress</option>
                    <option value="review">Review</option>
                    <option value="blocked">Blocked</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    SLA Due
                  </label>
                  <input
                    required
                    type="datetime-local"
                    value={slaDueAt}
                    onChange={(e) => setSlaDueAt(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Priority
                  </label>
                  <select
                    value={taskPriority}
                    onChange={(e) =>
                      setTaskPriority(
                        e.target.value as OperationalTaskRecord['priority']
                      )
                    }
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <label className="flex items-center gap-2 text-xs text-slate-700 h-9">
                  <input
                    type="checkbox"
                    checked={requiresSignoff}
                    onChange={(e) => setRequiresSignoff(e.target.checked)}
                  />
                  Requires Sign-off
                </label>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Signed Off By (optional)
                  </label>
                  <input
                    type="text"
                    value={signedOffBy}
                    onChange={(e) => setSignedOffBy(e.target.value)}
                    placeholder="Leave empty if missing"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Blocked Reason (optional)
                </label>
                <input
                  type="text"
                  value={blockedReason}
                  onChange={(e) => setBlockedReason(e.target.value)}
                  placeholder="Missing controller approval"
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || !isAuthenticated}
                className="w-full h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {submitting ? 'Submitting & Scanning...' : 'Submit Task & Scan'}
              </button>
            </form>
          )}

          {tab === 'techEvents' && (
            <form onSubmit={(e) => void handleSubmitTechEvent(e)} className="space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Submit Technology Event
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Service Name
                  </label>
                  <input
                    required
                    type="text"
                    value={serviceName}
                    onChange={(e) => setServiceName(e.target.value)}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Event Type
                  </label>
                  <select
                    value={eventType}
                    onChange={(e) =>
                      setEventType(e.target.value as TechEventRecord['eventType'])
                    }
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="webhook_failure">Webhook Failure</option>
                    <option value="api_error">API Error</option>
                    <option value="latency_spike">Latency Spike</option>
                    <option value="config_sync">Config Sync</option>
                    <option value="build_failure">Build Failure</option>
                    <option value="dependency_change">Dependency Change</option>
                    <option value="heartbeat">Heartbeat</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    HTTP Status
                  </label>
                  <input
                    required
                    type="number"
                    value={httpStatus}
                    onChange={(e) => setHttpStatus(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Error Rate (%)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    value={errorRatePct}
                    onChange={(e) => setErrorRatePct(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Latency (ms)
                  </label>
                  <input
                    required
                    type="number"
                    value={latencyMs}
                    onChange={(e) => setLatencyMs(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Endpoint
                </label>
                <input
                  required
                  type="text"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Summary
                </label>
                <input
                  required
                  type="text"
                  value={techSummary}
                  onChange={(e) => setTechSummary(e.target.value)}
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || !isAuthenticated}
                className="w-full h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {submitting ? 'Submitting & Scanning...' : 'Submit Tech Event & Scan'}
              </button>
            </form>
          )}

          {tab === 'deadlines' && (
            <form onSubmit={(e) => void handleSubmitDeadline(e)} className="space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Submit Deadline, Commitment, or Contract Expiry
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Title
                  </label>
                  <input
                    required
                    type="text"
                    value={deadlineTitle}
                    onChange={(e) => setDeadlineTitle(e.target.value)}
                    placeholder="FX settlement batch cutoff check"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={deadlineCategory}
                    onChange={(e) =>
                      setDeadlineCategory(e.target.value as DeadlineCategory)
                    }
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="deadline">Deadline</option>
                    <option value="commitment">Commitment</option>
                    <option value="contract_expiry">Contract Expiry</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Linked Entity / Domain Ref
                  </label>
                  <input
                    required
                    type="text"
                    value={domainRef}
                    onChange={(e) => setDomainRef(e.target.value)}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Due At
                  </label>
                  <input
                    required
                    type="datetime-local"
                    value={deadlineDueAt}
                    onChange={(e) => setDeadlineDueAt(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Canonical Timezone
                  </label>
                  <input
                    required
                    type="text"
                    value={timezoneOffset}
                    onChange={(e) => setTimezoneOffset(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Reported Timezone
                  </label>
                  <input
                    required
                    type="text"
                    value={reportedTimezone}
                    onChange={(e) => setReportedTimezone(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expected Amount
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={expectedAmount}
                    onChange={(e) => setExpectedAmount(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Entered / Calculated Amount
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={calculatedAmount}
                    onChange={(e) => setCalculatedAmount(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Entered Unit
                  </label>
                  <input
                    type="text"
                    value={unitLabel}
                    onChange={(e) => setUnitLabel(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expected Unit
                  </label>
                  <input
                    type="text"
                    value={expectedUnit}
                    onChange={(e) => setExpectedUnit(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting || !isAuthenticated}
                className="w-full h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {submitting ? 'Submitting & Scanning...' : 'Submit Record & Scan'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
