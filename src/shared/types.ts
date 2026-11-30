export type RiskDomain = 'financial' | 'operational' | 'technology' | 'deadline';

export type SeverityBand = 'low' | 'medium' | 'high' | 'critical';

export type WorkflowStatus = 'pending' | 'approved' | 'rejected';

export type ActionCategory =
  | 'advisory_review'
  | 'financial_payment'
  | 'financial_transfer'
  | 'financial_payout'
  | 'destructive_delete'
  | 'destructive_revoke'
  | 'destructive_state_change';

export type SourceRecordType =
  | 'invoice'
  | 'operational_task'
  | 'tech_event'
  | 'deadline';

export type DeadlineCategory = 'deadline' | 'commitment' | 'contract_expiry';

export interface InvoiceRecord {
  id: string;
  vendorName: string;
  invoiceNumber: string;
  normalizedInvoiceNumber: string;
  amountCents: number;
  currency: string;
  issuedDate: string;
  dueDate: string;
  poReference: string;
  status: string;
  createdAt: string;
}

export interface OperationalTaskRecord {
  id: string;
  title: string;
  owner: string;
  workflowStage: 'queued' | 'in_progress' | 'review' | 'blocked' | 'completed';
  slaDueAt: string;
  requiresSignoff: boolean;
  signedOffBy: string | null;
  blockedReason: string | null;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  createdAt: string;
}

export interface TechEventRecord {
  id: string;
  serviceName: string;
  eventType:
    | 'webhook_failure'
    | 'api_error'
    | 'latency_spike'
    | 'config_sync'
    | 'build_failure'
    | 'dependency_change'
    | 'heartbeat';
  errorRatePct: number;
  latencyMs: number;
  httpStatus: number;
  lastConfigSyncAt: string;
  endpoint: string;
  summary: string;
  createdAt: string;
}

export interface DeadlineRecord {
  id: string;
  title: string;
  domainRef: string;
  category: DeadlineCategory;
  dueAt: string;
  timezoneOffset: string;
  reportedTimezone: string;
  expectedAmount: number | null;
  calculatedAmount: number | null;
  unitLabel: string | null;
  expectedUnit: string | null;
  createdAt: string;
}

export interface FindingEvidence {
  summary: string;
  metrics: Record<string, string | number | boolean>;
  relatedRecordIds: string[];
  correlationReasons: string[];
  recommendedActions?: string[];
}

export interface RiskFinding {
  id: string;
  fingerprint: string;
  domain: RiskDomain;
  title: string;
  summary: string;
  baseScore: number;
  score: number;
  severity: SeverityBand;
  status: WorkflowStatus;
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
  actorDecisionBy: string | null;
  actorDecisionAt: string | null;
  decisionReason: string | null;
  executedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvestigationReport {
  id: string;
  findingId: string;
  generationMode: 'deterministic_engine' | 'gemini_ai';
  rootCause: string;
  impactAssessment: string;
  correlationNarrative: string;
  recommendedActions: string[];
  confidenceScore: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  findingId: string | null;
  eventType: string;
  actor: string;
  previousStatus: string | null;
  newStatus: string | null;
  details: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface AgentScanRun {
  id: string;
  triggerMode: 'manual_ui' | 'api' | 'sprite_worker' | 'scheduled_loop';
  connectorMode: 'sprites_gateway' | 'local_loopback';
  itemsScanned: number;
  findingsCreated: number;
  findingsUpdated: number;
  correlatedEscalations: number;
  retryCount: number;
  errorDetail: string | null;
  status: 'completed' | 'failed';
  summary: string;
  startedAt: string;
  completedAt: string;
}

export interface SanitizedConnectorStatus {
  mode: 'sprites_gateway' | 'local_loopback';
  gatewayHost: string | null;
  tokenConfigured: boolean;
  authMode: 'sprite_identity' | 'none';
  spriteAppName: string;
  spriteId: string;
  timeoutMs: number;
  configError: string | null;
  backgroundMonitoringEnabled: boolean;
}

export interface GitHubMonitorStatus {
  configured: boolean;
  repo: string | null;
  tokenConfigured: boolean;
  gatewayConfigured: boolean;
  lastCheckedAt: string | null;
  status: 'unconfigured' | 'ok' | 'error';
  summary: string;
}

export interface OperatorAuthStatus {
  configured: boolean;
  claimed: boolean;
  envManaged: boolean;
  authenticated: boolean;
  operatorName: string | null;
}

export interface DashboardSummary {
  totals: {
    allFindings: number;
    pending: number;
    approved: number;
    rejected: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    guardedActionsBlocked: number;
    executedActions: number;
    investigationsCount: number;
  };
  domainBreakdown: Record<
    RiskDomain,
    {
      count: number;
      maxScore: number;
      pendingCount: number;
    }
  >;
  recentFindings: RiskFinding[];
  recentRuns: AgentScanRun[];
  connector: SanitizedConnectorStatus;
  githubMonitor: GitHubMonitorStatus;
}

export interface ActionExecutionResult {
  executed: boolean;
  findingId: string;
  actionCategory: ActionCategory;
  statusAtCheck: WorkflowStatus;
  connectorMode: 'sprites_gateway' | 'local_loopback';
  dispatchReference: string;
  executedAt: string;
  message: string;
}
