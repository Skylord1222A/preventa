import type {
  ActionCategory,
  RiskDomain,
  SeverityBand,
  WorkflowStatus,
} from '../shared/types';

export function formatCurrencyCents(cents: number, currency = 'USD'): string {
  return (cents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency,
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatDomainLabel(domain: RiskDomain): string {
  switch (domain) {
    case 'financial':
      return 'Financial';
    case 'operational':
      return 'Operational';
    case 'technology':
      return 'Technology';
    case 'deadline':
      return 'Deadline & Human Error';
  }
}

export function formatSeverityLabel(severity: SeverityBand): string {
  switch (severity) {
    case 'critical':
      return 'Critical';
    case 'high':
      return 'High';
    case 'medium':
      return 'Medium';
    case 'low':
      return 'Low';
  }
}

export function severityTextClass(severity: SeverityBand): string {
  switch (severity) {
    case 'critical':
      return 'text-red-700 font-semibold';
    case 'high':
      return 'text-amber-700 font-semibold';
    case 'medium':
      return 'text-slate-700 font-medium';
    case 'low':
      return 'text-emerald-700 font-medium';
  }
}

export function statusTextClass(status: WorkflowStatus): string {
  switch (status) {
    case 'approved':
      return 'text-emerald-700 font-medium';
    case 'rejected':
      return 'text-red-700 font-medium';
    case 'pending':
      return 'text-amber-700 font-medium';
  }
}

export function formatActionCategory(category: ActionCategory): string {
  switch (category) {
    case 'financial_payout':
      return 'Financial Payout (Guarded)';
    case 'financial_payment':
      return 'Financial Payment (Guarded)';
    case 'financial_transfer':
      return 'Financial Transfer (Guarded)';
    case 'destructive_delete':
      return 'Destructive Delete (Guarded)';
    case 'destructive_revoke':
      return 'Credential Revocation (Guarded)';
    case 'destructive_state_change':
      return 'Irreversible State Change (Guarded)';
    case 'advisory_review':
      return 'Advisory Review';
  }
}

export function isGuardedActionCategory(category: ActionCategory): boolean {
  return category !== 'advisory_review';
}
