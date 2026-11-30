import type { PreventaRepository } from './repositories.js';

function isoOffset(daysOffset: number, hoursOffset = 0): string {
  const ms = Date.now() + daysOffset * 86_400_000 + hoursOffset * 3_600_000;
  return new Date(ms).toISOString();
}

function dateOffset(daysOffset: number): string {
  return isoOffset(daysOffset).slice(0, 10);
}

export function seedInitialDataIfEmpty(repo: PreventaRepository): boolean {
  const counts = repo.countRecords();
  if (
    counts.invoices > 0 ||
    counts.tasks > 0 ||
    counts.techEvents > 0 ||
    counts.deadlines > 0
  ) {
    return false;
  }

  // 1. Seed Invoices:
  // - Exact duplicate pair (Nordic Freight Logistics, INV-2026-8841)
  // - Near-duplicate pair (Apex Cloud Systems, AC-4410 vs AC-4410-R1)
  // - Legitimate distinct monthly invoices (Meridian Fiber, distinct dates & POs)
  repo.insertInvoice({
    id: 'inv_seed_01',
    vendorName: 'Nordic Freight Logistics',
    invoiceNumber: 'INV-2026-8841',
    amountCents: 1845000,
    currency: 'USD',
    issuedDate: dateOffset(-6),
    dueDate: dateOffset(14),
    poReference: 'PO-90214',
    status: 'scheduled_payout',
  });

  repo.insertInvoice({
    id: 'inv_seed_02',
    vendorName: 'Nordic Freight Logistics LLC',
    invoiceNumber: 'INV 2026 8841',
    amountCents: 1845000,
    currency: 'USD',
    issuedDate: dateOffset(-5),
    dueDate: dateOffset(15),
    poReference: 'PO-90214',
    status: 'pending_review',
  });

  repo.insertInvoice({
    id: 'inv_seed_03',
    vendorName: 'Apex Cloud Systems',
    invoiceNumber: 'AC-4410',
    amountCents: 620000,
    currency: 'USD',
    issuedDate: dateOffset(-9),
    dueDate: dateOffset(21),
    poReference: 'PO-90301',
    status: 'approved_ledger',
  });

  repo.insertInvoice({
    id: 'inv_seed_04',
    vendorName: 'Apex Cloud Systems',
    invoiceNumber: 'AC-4410-R1',
    amountCents: 624500,
    currency: 'USD',
    issuedDate: dateOffset(-7),
    dueDate: dateOffset(23),
    poReference: 'PO-90301',
    status: 'pending_review',
  });

  repo.insertInvoice({
    id: 'inv_seed_05',
    vendorName: 'Meridian Fiber Corp',
    invoiceNumber: 'MF-2026-10',
    amountCents: 410000,
    currency: 'USD',
    issuedDate: dateOffset(-34),
    dueDate: dateOffset(-4),
    poReference: 'PO-88400',
    status: 'paid',
  });

  repo.insertInvoice({
    id: 'inv_seed_06',
    vendorName: 'Meridian Fiber Corp',
    invoiceNumber: 'MF-2026-11',
    amountCents: 435000,
    currency: 'USD',
    issuedDate: dateOffset(-2),
    dueDate: dateOffset(28),
    poReference: 'PO-89112',
    status: 'pending_review',
  });

  // 2. Seed Operational Tasks (correlated with Nordic Freight & Apex Cloud)
  repo.insertOperationalTask({
    id: 'tsk_seed_01',
    title: 'Nordic Freight Logistics customs bond release sign-off',
    owner: 'E. Lindqvist',
    workflowStage: 'blocked',
    slaDueAt: isoOffset(-1, -4),
    requiresSignoff: true,
    signedOffBy: null,
    blockedReason: 'Missing dual treasury sign-off while duplicate invoice hold is active',
    priority: 'urgent',
  });

  repo.insertOperationalTask({
    id: 'tsk_seed_02',
    title: 'Production webhook credential rotation for Apex Cloud Systems',
    owner: 'M. Okafor',
    workflowStage: 'review',
    slaDueAt: isoOffset(0, 14),
    requiresSignoff: true,
    signedOffBy: null,
    blockedReason: 'Awaiting security lead sign-off before token revocation',
    priority: 'high',
  });

  repo.insertOperationalTask({
    id: 'tsk_seed_03',
    title: 'Quarterly SOC2 access review export',
    owner: 'R. Patel',
    workflowStage: 'in_progress',
    slaDueAt: isoOffset(5, 0),
    requiresSignoff: true,
    signedOffBy: 'C. Vance',
    blockedReason: null,
    priority: 'normal',
  });

  // 3. Seed Technology Events (webhook failure, stale config, build/dependency drift, healthy)
  repo.insertTechEvent({
    id: 'evt_seed_01',
    serviceName: 'Apex Cloud Systems',
    eventType: 'webhook_failure',
    errorRatePct: 18.4,
    latencyMs: 4280,
    httpStatus: 502,
    lastConfigSyncAt: isoOffset(-4, 0),
    endpoint: 'https://connector.internal/webhooks/billing-sync',
    summary: '502 Bad Gateway on billing settlement webhook; config sync stale by 96 hours',
  });

  repo.insertTechEvent({
    id: 'evt_seed_02',
    serviceName: 'Treasury ACH Gateway',
    eventType: 'config_sync',
    errorRatePct: 0.4,
    latencyMs: 310,
    httpStatus: 200,
    lastConfigSyncAt: isoOffset(-3, -6),
    endpoint: 'https://connector.internal/ach/dispatch',
    summary: 'Connector routing table stale (>72h since last verified checksum)',
  });

  repo.insertTechEvent({
    id: 'evt_seed_03',
    serviceName: 'Ledger Audit Stream',
    eventType: 'heartbeat',
    errorRatePct: 0.1,
    latencyMs: 92,
    httpStatus: 200,
    lastConfigSyncAt: isoOffset(0, -1),
    endpoint: 'https://connector.internal/audit/stream',
    summary: 'Nominal delivery health across primary workers',
  });

  repo.insertTechEvent({
    id: 'evt_seed_04',
    serviceName: 'Settlement Worker Pipeline',
    eventType: 'dependency_change',
    errorRatePct: 0.0,
    latencyMs: 180,
    httpStatus: 200,
    lastConfigSyncAt: isoOffset(0, -2),
    endpoint: 'repo:package-lock.json',
    summary: 'Unreviewed major dependency upgrade detected in settlement-sdk (v2.4 -> v4.0)',
  });

  // 4. Seed Deadlines, Commitments & Contract Expiry Checks
  repo.insertDeadline({
    id: 'ddl_seed_01',
    title: 'Nordic Freight Logistics wire settlement cutoff',
    domainRef: 'Nordic Freight Logistics',
    category: 'deadline',
    dueAt: isoOffset(0, -6),
    timezoneOffset: 'UTC+01:00',
    reportedTimezone: 'UTC-08:00',
    expectedAmount: 18450.0,
    calculatedAmount: 184500.0,
    unitLabel: 'USD',
    expectedUnit: 'USD',
  });

  repo.insertDeadline({
    id: 'ddl_seed_02',
    title: 'EU VAT reverse-charge ledger reconciliation',
    domainRef: 'Meridian Fiber Corp',
    category: 'commitment',
    dueAt: isoOffset(0, 20),
    timezoneOffset: 'UTC+00:00',
    reportedTimezone: 'UTC+00:00',
    expectedAmount: 4350.0,
    calculatedAmount: 4350.0,
    unitLabel: 'EUR',
    expectedUnit: 'USD',
  });

  repo.insertDeadline({
    id: 'ddl_seed_03',
    title: 'Apex Cloud Systems master SLA contract renewal',
    domainRef: 'Apex Cloud Systems',
    category: 'contract_expiry',
    dueAt: isoOffset(14, 0),
    timezoneOffset: 'UTC-08:00',
    reportedTimezone: 'UTC-08:00',
    expectedAmount: null,
    calculatedAmount: null,
    unitLabel: null,
    expectedUnit: null,
  });

  return true;
}
