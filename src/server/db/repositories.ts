import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  ActionCategory,
  AgentScanRun,
  AuditLogEntry,
  DeadlineCategory,
  DeadlineRecord,
  FindingEvidence,
  InvestigationReport,
  InvoiceRecord,
  OperationalTaskRecord,
  RiskDomain,
  RiskFinding,
  SeverityBand,
  SourceRecordType,
  TechEventRecord,
  WorkflowStatus,
} from '../../shared/types.js';

interface InvoiceRow {
  id: string;
  vendor_name: string;
  invoice_number: string;
  normalized_invoice_number: string;
  amount_cents: number;
  currency: string;
  issued_date: string;
  due_date: string;
  po_reference: string;
  status: string;
  created_at: string;
}

interface OperationalTaskRow {
  id: string;
  title: string;
  owner: string;
  workflow_stage: OperationalTaskRecord['workflowStage'];
  sla_due_at: string;
  requires_signoff: number;
  signed_off_by: string | null;
  blocked_reason: string | null;
  priority: OperationalTaskRecord['priority'];
  created_at: string;
}

interface TechEventRow {
  id: string;
  service_name: string;
  event_type: TechEventRecord['eventType'];
  error_rate_pct: number;
  latency_ms: number;
  http_status: number;
  last_config_sync_at: string;
  endpoint: string;
  summary: string;
  created_at: string;
}

interface DeadlineRow {
  id: string;
  title: string;
  domain_ref: string;
  category: DeadlineCategory;
  due_at: string;
  timezone_offset: string;
  reported_timezone: string;
  expected_amount: number | null;
  calculated_amount: number | null;
  unit_label: string | null;
  expected_unit: string | null;
  created_at: string;
}

interface RiskFindingRow {
  id: string;
  fingerprint: string;
  domain: RiskDomain;
  title: string;
  summary: string;
  base_score: number;
  score: number;
  severity: SeverityBand;
  status: WorkflowStatus;
  action_category: ActionCategory;
  action_label: string;
  action_payload_json: string;
  source_record_type: SourceRecordType;
  source_record_id: string;
  correlation_key: string;
  correlated_domains_json: string;
  correlation_escalation_points: number;
  detector_name: string;
  evidence_json: string;
  actor_decision_by: string | null;
  actor_decision_at: string | null;
  decision_reason: string | null;
  executed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface InvestigationRow {
  id: string;
  finding_id: string;
  generation_mode: InvestigationReport['generationMode'];
  root_cause: string;
  impact_assessment: string;
  correlation_narrative: string;
  recommended_actions_json: string;
  confidence_score: number;
  created_at: string;
  updated_at: string;
}

interface AuditLogRow {
  id: string;
  finding_id: string | null;
  event_type: string;
  actor: string;
  previous_status: string | null;
  new_status: string | null;
  details_json: string;
  created_at: string;
}

interface AgentRunRow {
  id: string;
  trigger_mode: AgentScanRun['triggerMode'];
  connector_mode: AgentScanRun['connectorMode'];
  items_scanned: number;
  findings_created: number;
  findings_updated: number;
  correlated_escalations: number;
  retry_count: number;
  error_detail: string | null;
  status: AgentScanRun['status'];
  summary: string;
  started_at: string;
  completed_at: string;
}

export interface OperatorAuthRow {
  id: string;
  operator_name: string;
  passcode_hash: string;
  passcode_salt: string;
  claimed_at: string;
}

export function normalizeInvoiceNumber(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^0+/, '');
}

function mapInvoice(row: InvoiceRow): InvoiceRecord {
  return {
    id: row.id,
    vendorName: row.vendor_name,
    invoiceNumber: row.invoice_number,
    normalizedInvoiceNumber: row.normalized_invoice_number,
    amountCents: row.amount_cents,
    currency: row.currency,
    issuedDate: row.issued_date,
    dueDate: row.due_date,
    poReference: row.po_reference,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapTask(row: OperationalTaskRow): OperationalTaskRecord {
  return {
    id: row.id,
    title: row.title,
    owner: row.owner,
    workflowStage: row.workflow_stage,
    slaDueAt: row.sla_due_at,
    requiresSignoff: row.requires_signoff === 1,
    signedOffBy: row.signed_off_by,
    blockedReason: row.blocked_reason,
    priority: row.priority,
    createdAt: row.created_at,
  };
}

function mapTechEvent(row: TechEventRow): TechEventRecord {
  return {
    id: row.id,
    serviceName: row.service_name,
    eventType: row.event_type,
    errorRatePct: row.error_rate_pct,
    latencyMs: row.latency_ms,
    httpStatus: row.http_status,
    lastConfigSyncAt: row.last_config_sync_at,
    endpoint: row.endpoint,
    summary: row.summary,
    createdAt: row.created_at,
  };
}

function mapDeadline(row: DeadlineRow): DeadlineRecord {
  return {
    id: row.id,
    title: row.title,
    domainRef: row.domain_ref,
    category: row.category ?? 'deadline',
    dueAt: row.due_at,
    timezoneOffset: row.timezone_offset,
    reportedTimezone: row.reported_timezone,
    expectedAmount: row.expected_amount,
    calculatedAmount: row.calculated_amount,
    unitLabel: row.unit_label,
    expectedUnit: row.expected_unit,
    createdAt: row.created_at,
  };
}

function parseJsonRecord<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapFinding(row: RiskFindingRow): RiskFinding {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    domain: row.domain,
    title: row.title,
    summary: row.summary,
    baseScore: row.base_score,
    score: row.score,
    severity: row.severity,
    status: row.status,
    actionCategory: row.action_category,
    actionLabel: row.action_label,
    actionPayload: parseJsonRecord<Record<string, string | number | boolean>>(
      row.action_payload_json,
      {}
    ),
    sourceRecordType: row.source_record_type,
    sourceRecordId: row.source_record_id,
    correlationKey: row.correlation_key,
    correlatedDomains: parseJsonRecord<RiskDomain[]>(row.correlated_domains_json, []),
    correlationEscalationPoints: row.correlation_escalation_points,
    detectorName: row.detector_name,
    evidence: parseJsonRecord<FindingEvidence>(row.evidence_json, {
      summary: '',
      metrics: {},
      relatedRecordIds: [],
      correlationReasons: [],
    }),
    actorDecisionBy: row.actor_decision_by,
    actorDecisionAt: row.actor_decision_at,
    decisionReason: row.decision_reason,
    executedAt: row.executed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInvestigation(row: InvestigationRow): InvestigationReport {
  return {
    id: row.id,
    findingId: row.finding_id,
    generationMode: row.generation_mode,
    rootCause: row.root_cause,
    impactAssessment: row.impact_assessment,
    correlationNarrative: row.correlation_narrative,
    recommendedActions: parseJsonRecord<string[]>(row.recommended_actions_json, []),
    confidenceScore: row.confidence_score,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAuditLog(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    findingId: row.finding_id,
    eventType: row.event_type,
    actor: row.actor,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    details: parseJsonRecord<Record<string, string | number | boolean | null>>(
      row.details_json,
      {}
    ),
    createdAt: row.created_at,
  };
}

function mapAgentRun(row: AgentRunRow): AgentScanRun {
  return {
    id: row.id,
    triggerMode: row.trigger_mode,
    connectorMode: row.connector_mode,
    itemsScanned: row.items_scanned,
    findingsCreated: row.findings_created,
    findingsUpdated: row.findings_updated,
    correlatedEscalations: row.correlated_escalations,
    retryCount: row.retry_count ?? 0,
    errorDetail: row.error_detail ?? null,
    status: row.status,
    summary: row.summary,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

export class PreventaRepository {
  constructor(private readonly db: Database.Database) {}

  listInvoices(): InvoiceRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM invoices ORDER BY issued_date DESC, created_at DESC')
      .all() as InvoiceRow[];
    return rows.map(mapInvoice);
  }

  insertInvoice(input: {
    id?: string;
    vendorName: string;
    invoiceNumber: string;
    amountCents: number;
    currency: string;
    issuedDate: string;
    dueDate: string;
    poReference: string;
    status?: string;
  }): InvoiceRecord {
    const id = input.id ?? `inv_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const normalized = normalizeInvoiceNumber(input.invoiceNumber);
    this.db
      .prepare(
        `INSERT INTO invoices (
          id, vendor_name, invoice_number, normalized_invoice_number,
          amount_cents, currency, issued_date, due_date, po_reference, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.vendorName,
        input.invoiceNumber,
        normalized,
        input.amountCents,
        input.currency,
        input.issuedDate,
        input.dueDate,
        input.poReference,
        input.status ?? 'pending_review',
        now
      );
    const created = this.db
      .prepare('SELECT * FROM invoices WHERE id = ?')
      .get(id) as InvoiceRow;
    return mapInvoice(created);
  }

  listOperationalTasks(): OperationalTaskRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM operational_tasks ORDER BY sla_due_at ASC, created_at DESC')
      .all() as OperationalTaskRow[];
    return rows.map(mapTask);
  }

  insertOperationalTask(input: {
    id?: string;
    title: string;
    owner: string;
    workflowStage: OperationalTaskRecord['workflowStage'];
    slaDueAt: string;
    requiresSignoff: boolean;
    signedOffBy?: string | null;
    blockedReason?: string | null;
    priority: OperationalTaskRecord['priority'];
  }): OperationalTaskRecord {
    const id = input.id ?? `tsk_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO operational_tasks (
          id, title, owner, workflow_stage, sla_due_at,
          requires_signoff, signed_off_by, blocked_reason, priority, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.title,
        input.owner,
        input.workflowStage,
        input.slaDueAt,
        input.requiresSignoff ? 1 : 0,
        input.signedOffBy ?? null,
        input.blockedReason ?? null,
        input.priority,
        now
      );
    const created = this.db
      .prepare('SELECT * FROM operational_tasks WHERE id = ?')
      .get(id) as OperationalTaskRow;
    return mapTask(created);
  }

  listTechEvents(): TechEventRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM tech_events ORDER BY created_at DESC')
      .all() as TechEventRow[];
    return rows.map(mapTechEvent);
  }

  insertTechEvent(input: {
    id?: string;
    serviceName: string;
    eventType: TechEventRecord['eventType'];
    errorRatePct: number;
    latencyMs: number;
    httpStatus: number;
    lastConfigSyncAt: string;
    endpoint: string;
    summary: string;
  }): TechEventRecord {
    const id = input.id ?? `evt_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO tech_events (
          id, service_name, event_type, error_rate_pct, latency_ms,
          http_status, last_config_sync_at, endpoint, summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.serviceName,
        input.eventType,
        input.errorRatePct,
        input.latencyMs,
        input.httpStatus,
        input.lastConfigSyncAt,
        input.endpoint,
        input.summary,
        now
      );
    const created = this.db
      .prepare('SELECT * FROM tech_events WHERE id = ?')
      .get(id) as TechEventRow;
    return mapTechEvent(created);
  }

  listDeadlines(): DeadlineRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM deadlines ORDER BY due_at ASC, created_at DESC')
      .all() as DeadlineRow[];
    return rows.map(mapDeadline);
  }

  insertDeadline(input: {
    id?: string;
    title: string;
    domainRef: string;
    category?: DeadlineCategory;
    dueAt: string;
    timezoneOffset: string;
    reportedTimezone: string;
    expectedAmount?: number | null;
    calculatedAmount?: number | null;
    unitLabel?: string | null;
    expectedUnit?: string | null;
  }): DeadlineRecord {
    const id = input.id ?? `ddl_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO deadlines (
          id, title, domain_ref, category, due_at, timezone_offset, reported_timezone,
          expected_amount, calculated_amount, unit_label, expected_unit, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.title,
        input.domainRef,
        input.category ?? 'deadline',
        input.dueAt,
        input.timezoneOffset,
        input.reportedTimezone,
        input.expectedAmount ?? null,
        input.calculatedAmount ?? null,
        input.unitLabel ?? null,
        input.expectedUnit ?? null,
        now
      );
    const created = this.db
      .prepare('SELECT * FROM deadlines WHERE id = ?')
      .get(id) as DeadlineRow;
    return mapDeadline(created);
  }

  listFindings(filters?: {
    domain?: RiskDomain;
    severity?: SeverityBand;
    status?: WorkflowStatus;
    search?: string;
  }): RiskFinding[] {
    const clauses: string[] = [];
    const params: Array<string> = [];

    if (filters?.domain) {
      clauses.push('domain = ?');
      params.push(filters.domain);
    }
    if (filters?.severity) {
      clauses.push('severity = ?');
      params.push(filters.severity);
    }
    if (filters?.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters?.search && filters.search.trim().length > 0) {
      clauses.push(
        '(title LIKE ? OR summary LIKE ? OR correlation_key LIKE ? OR detector_name LIKE ?)'
      );
      const pattern = `%${filters.search.trim()}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `SELECT * FROM risk_findings ${where} ORDER BY score DESC, updated_at DESC`;
    const rows = this.db.prepare(sql).all(...params) as RiskFindingRow[];
    return rows.map(mapFinding);
  }

  getFindingById(id: string): RiskFinding | null {
    const row = this.db
      .prepare('SELECT * FROM risk_findings WHERE id = ?')
      .get(id) as RiskFindingRow | undefined;
    return row ? mapFinding(row) : null;
  }

  getFindingByFingerprint(fingerprint: string): RiskFinding | null {
    const row = this.db
      .prepare('SELECT * FROM risk_findings WHERE fingerprint = ?')
      .get(fingerprint) as RiskFindingRow | undefined;
    return row ? mapFinding(row) : null;
  }

  upsertFinding(input: {
    fingerprint: string;
    domain: RiskDomain;
    title: string;
    summary: string;
    baseScore: number;
    score: number;
    severity: SeverityBand;
    actionCategory: ActionCategory;
    actionLabel: string;
    actionPayload: Record<string, string | number | boolean>;
    sourceRecordType: SourceRecordType;
    sourceRecordId: string;
    correlationKey: string;
    correlatedDomains: RiskDomain[];
    correlationEscalationPoints: number;
    detectorName: string;
    evidence: FindingEvidence;
  }): { finding: RiskFinding; operation: 'created' | 'updated' } {
    const existing = this.getFindingByFingerprint(input.fingerprint);
    const now = new Date().toISOString();

    if (!existing) {
      const id = `fnd_${crypto.randomUUID().slice(0, 8)}`;
      this.db
        .prepare(
          `INSERT INTO risk_findings (
            id, fingerprint, domain, title, summary, base_score, score, severity, status,
            action_category, action_label, action_payload_json, source_record_type, source_record_id,
            correlation_key, correlated_domains_json, correlation_escalation_points,
            detector_name, evidence_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.fingerprint,
          input.domain,
          input.title,
          input.summary,
          input.baseScore,
          input.score,
          input.severity,
          input.actionCategory,
          input.actionLabel,
          JSON.stringify(input.actionPayload),
          input.sourceRecordType,
          input.sourceRecordId,
          input.correlationKey,
          JSON.stringify(input.correlatedDomains),
          input.correlationEscalationPoints,
          input.detectorName,
          JSON.stringify(input.evidence),
          now,
          now
        );

      this.insertAuditLog({
        findingId: id,
        eventType: 'finding_created',
        actor: 'preventa-detector-engine',
        previousStatus: null,
        newStatus: 'pending',
        details: {
          domain: input.domain,
          score: input.score,
          severity: input.severity,
          detector: input.detectorName,
          actionCategory: input.actionCategory,
        },
      });

      const created = this.getFindingById(id);
      if (!created) {
        throw new Error(`Failed to retrieve newly created finding ${id}`);
      }
      return { finding: created, operation: 'created' };
    }

    this.db
      .prepare(
        `UPDATE risk_findings SET
          title = ?, summary = ?, base_score = ?, score = ?, severity = ?,
          action_category = ?, action_label = ?, action_payload_json = ?,
          correlation_key = ?, correlated_domains_json = ?, correlation_escalation_points = ?,
          evidence_json = ?, updated_at = ?
        WHERE id = ?`
      )
      .run(
        input.title,
        input.summary,
        input.baseScore,
        input.score,
        input.severity,
        input.actionCategory,
        input.actionLabel,
        JSON.stringify(input.actionPayload),
        input.correlationKey,
        JSON.stringify(input.correlatedDomains),
        input.correlationEscalationPoints,
        JSON.stringify(input.evidence),
        now,
        existing.id
      );

    const updated = this.getFindingById(existing.id);
    if (!updated) {
      throw new Error(`Failed to retrieve updated finding ${existing.id}`);
    }
    return { finding: updated, operation: 'updated' };
  }

  updateFindingDecision(input: {
    findingId: string;
    decision: 'approved' | 'rejected';
    actor: string;
    reason: string;
  }): RiskFinding {
    const existing = this.getFindingById(input.findingId);
    if (!existing) {
      throw new Error(`Finding ${input.findingId} not found`);
    }

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE risk_findings
           SET status = ?, actor_decision_by = ?, actor_decision_at = ?, decision_reason = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(input.decision, input.actor, now, input.reason, now, input.findingId);

      this.insertAuditLog({
        findingId: input.findingId,
        eventType:
          input.decision === 'approved' ? 'finding_approved' : 'finding_rejected',
        actor: input.actor,
        previousStatus: existing.status,
        newStatus: input.decision,
        details: {
          reason: input.reason,
          actionCategory: existing.actionCategory,
          score: existing.score,
        },
      });
    });

    tx();
    const updated = this.getFindingById(input.findingId);
    if (!updated) {
      throw new Error(`Finding ${input.findingId} disappeared after update`);
    }
    return updated;
  }

  markFindingExecuted(input: {
    findingId: string;
    actor: string;
    dispatchReference: string;
    connectorMode: string;
    justification?: string;
  }): RiskFinding {
    const now = new Date().toISOString();
    const existing = this.getFindingById(input.findingId);
    if (!existing) {
      throw new Error(`Finding ${input.findingId} not found`);
    }

    const tx = this.db.transaction(() => {
      this.db
        .prepare('UPDATE risk_findings SET executed_at = ?, updated_at = ? WHERE id = ?')
        .run(now, now, input.findingId);

      this.insertAuditLog({
        findingId: input.findingId,
        eventType: 'protected_action_executed',
        actor: input.actor,
        previousStatus: existing.status,
        newStatus: existing.status,
        details: {
          actionCategory: existing.actionCategory,
          dispatchReference: input.dispatchReference,
          connectorMode: input.connectorMode,
          justification: input.justification ?? null,
        },
      });
    });

    tx();
    const updated = this.getFindingById(input.findingId);
    if (!updated) {
      throw new Error(`Finding ${input.findingId} not found after execution update`);
    }
    return updated;
  }

  getInvestigationByFindingId(findingId: string): InvestigationReport | null {
    const row = this.db
      .prepare('SELECT * FROM investigations WHERE finding_id = ?')
      .get(findingId) as InvestigationRow | undefined;
    return row ? mapInvestigation(row) : null;
  }

  listInvestigations(limit = 50): InvestigationReport[] {
    const rows = this.db
      .prepare('SELECT * FROM investigations ORDER BY updated_at DESC LIMIT ?')
      .all(limit) as InvestigationRow[];
    return rows.map(mapInvestigation);
  }

  upsertInvestigation(input: {
    findingId: string;
    generationMode: InvestigationReport['generationMode'];
    rootCause: string;
    impactAssessment: string;
    correlationNarrative: string;
    recommendedActions: string[];
    confidenceScore: number;
    preserveAiIfPresent?: boolean;
  }): InvestigationReport {
    const existing = this.getInvestigationByFindingId(input.findingId);
    if (
      existing &&
      input.preserveAiIfPresent &&
      existing.generationMode === 'gemini_ai' &&
      input.generationMode === 'deterministic_engine'
    ) {
      return existing;
    }

    const now = new Date().toISOString();
    if (!existing) {
      const id = `invg_${crypto.randomUUID().slice(0, 8)}`;
      this.db
        .prepare(
          `INSERT INTO investigations (
            id, finding_id, generation_mode, root_cause, impact_assessment,
            correlation_narrative, recommended_actions_json, confidence_score, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.findingId,
          input.generationMode,
          input.rootCause,
          input.impactAssessment,
          input.correlationNarrative,
          JSON.stringify(input.recommendedActions),
          input.confidenceScore,
          now,
          now
        );
      const created = this.getInvestigationByFindingId(input.findingId);
      if (!created) {
        throw new Error(`Failed to read saved investigation for ${input.findingId}`);
      }
      return created;
    }

    this.db
      .prepare(
        `UPDATE investigations SET
          generation_mode = ?, root_cause = ?, impact_assessment = ?,
          correlation_narrative = ?, recommended_actions_json = ?,
          confidence_score = ?, updated_at = ?
         WHERE finding_id = ?`
      )
      .run(
        input.generationMode,
        input.rootCause,
        input.impactAssessment,
        input.correlationNarrative,
        JSON.stringify(input.recommendedActions),
        input.confidenceScore,
        now,
        input.findingId
      );

    const updated = this.getInvestigationByFindingId(input.findingId);
    if (!updated) {
      throw new Error(`Failed to read updated investigation for ${input.findingId}`);
    }
    return updated;
  }

  getOperatorAuth(): OperatorAuthRow | null {
    const row = this.db
      .prepare('SELECT * FROM operator_auth WHERE id = ?')
      .get('primary') as OperatorAuthRow | undefined;
    return row ?? null;
  }

  claimOperatorAuth(input: {
    operatorName: string;
    passcodeHash: string;
    passcodeSalt: string;
  }): OperatorAuthRow {
    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      const existing = this.getOperatorAuth();
      if (existing) {
        throw new Error('Operator credentials have already been claimed.');
      }
      this.db
        .prepare(
          `INSERT INTO operator_auth (id, operator_name, passcode_hash, passcode_salt, claimed_at)
           VALUES ('primary', ?, ?, ?, ?)`
        )
        .run(input.operatorName, input.passcodeHash, input.passcodeSalt, now);

      this.insertAuditLog({
        findingId: null,
        eventType: 'operator_access_claimed',
        actor: input.operatorName,
        previousStatus: null,
        newStatus: 'claimed',
        details: { claimedAt: now },
      });
    });
    tx();
    const created = this.getOperatorAuth();
    if (!created) {
      throw new Error('Failed to persist operator credentials');
    }
    return created;
  }

  insertAuditLog(input: {
    findingId: string | null;
    eventType: string;
    actor: string;
    previousStatus: string | null;
    newStatus: string | null;
    details: Record<string, string | number | boolean | null>;
  }): AuditLogEntry {
    const id = `aud_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO audit_logs (
          id, finding_id, event_type, actor, previous_status, new_status, details_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.findingId,
        input.eventType,
        input.actor,
        input.previousStatus,
        input.newStatus,
        JSON.stringify(input.details),
        now
      );

    const row = this.db
      .prepare('SELECT * FROM audit_logs WHERE id = ?')
      .get(id) as AuditLogRow;
    return mapAuditLog(row);
  }

  listAuditLogs(limit = 100, findingId?: string): AuditLogEntry[] {
    if (findingId) {
      const rows = this.db
        .prepare(
          'SELECT * FROM audit_logs WHERE finding_id = ? ORDER BY created_at DESC LIMIT ?'
        )
        .all(findingId, limit) as AuditLogRow[];
      return rows.map(mapAuditLog);
    }
    const rows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as AuditLogRow[];
    return rows.map(mapAuditLog);
  }

  insertAgentRun(run: Omit<AgentScanRun, 'id'>): AgentScanRun {
    const id = `run_${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO agent_runs (
          id, trigger_mode, connector_mode, items_scanned, findings_created,
          findings_updated, correlated_escalations, retry_count, error_detail,
          status, summary, started_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        run.triggerMode,
        run.connectorMode,
        run.itemsScanned,
        run.findingsCreated,
        run.findingsUpdated,
        run.correlatedEscalations,
        run.retryCount,
        run.errorDetail,
        run.status,
        run.summary,
        run.startedAt,
        run.completedAt
      );
    const row = this.db
      .prepare('SELECT * FROM agent_runs WHERE id = ?')
      .get(id) as AgentRunRow;
    return mapAgentRun(row);
  }

  listAgentRuns(limit = 20): AgentScanRun[] {
    const rows = this.db
      .prepare('SELECT * FROM agent_runs ORDER BY started_at DESC LIMIT ?')
      .all(limit) as AgentRunRow[];
    return rows.map(mapAgentRun);
  }

  countInvestigations(): number {
    return (
      this.db.prepare('SELECT COUNT(*) AS count FROM investigations').get() as {
        count: number;
      }
    ).count;
  }

  countRecords(): {
    invoices: number;
    tasks: number;
    techEvents: number;
    deadlines: number;
  } {
    const invoices = (
      this.db.prepare('SELECT COUNT(*) AS count FROM invoices').get() as { count: number }
    ).count;
    const tasks = (
      this.db.prepare('SELECT COUNT(*) AS count FROM operational_tasks').get() as {
        count: number;
      }
    ).count;
    const techEvents = (
      this.db.prepare('SELECT COUNT(*) AS count FROM tech_events').get() as {
        count: number;
      }
    ).count;
    const deadlines = (
      this.db.prepare('SELECT COUNT(*) AS count FROM deadlines').get() as { count: number }
    ).count;
    return { invoices, tasks, techEvents, deadlines };
  }
}
