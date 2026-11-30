import type {
  ActionExecutionResult,
  AgentScanRun,
  AuditLogEntry,
  DashboardSummary,
  DeadlineCategory,
  DeadlineRecord,
  GitHubMonitorStatus,
  InvestigationReport,
  InvoiceRecord,
  OperationalTaskRecord,
  OperatorAuthStatus,
  RiskDomain,
  RiskFinding,
  SanitizedConnectorStatus,
  SeverityBand,
  TechEventRecord,
  WorkflowStatus,
} from '../shared/types';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

// Held strictly in JS memory (never localStorage/sessionStorage)
let sessionToken: string | null = null;

export function setOperatorToken(token: string | null): void {
  sessionToken = token;
}

export function hasOperatorToken(): boolean {
  return Boolean(sessionToken);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  }

  const response = await fetch(url, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  };

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      payload.code ?? 'REQUEST_FAILED',
      payload.error ?? `Request failed with HTTP ${response.status}`
    );
  }

  return payload as T;
}

export const api = {
  getAuthStatus(): Promise<OperatorAuthStatus> {
    return requestJson<OperatorAuthStatus>('/api/auth/status');
  },

  async claimOperatorAccess(input: {
    operatorName: string;
    passcode: string;
  }): Promise<{
    token: string;
    operatorName: string;
    authStatus: OperatorAuthStatus;
  }> {
    const res = await requestJson<{
      token: string;
      operatorName: string;
      authStatus: OperatorAuthStatus;
    }>('/api/auth/claim', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setOperatorToken(res.token);
    return res;
  },

  async loginOperator(input: {
    operatorName?: string;
    passcode: string;
  }): Promise<{
    token: string;
    operatorName: string;
    authStatus: OperatorAuthStatus;
  }> {
    const res = await requestJson<{
      token: string;
      operatorName: string;
      authStatus: OperatorAuthStatus;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setOperatorToken(res.token);
    return res;
  },

  logoutOperator(): void {
    setOperatorToken(null);
  },

  getDashboard(): Promise<DashboardSummary> {
    return requestJson<DashboardSummary>('/api/dashboard');
  },

  getFindings(filters: {
    domain?: RiskDomain | 'all';
    severity?: SeverityBand | 'all';
    status?: WorkflowStatus | 'all';
    search?: string;
  }): Promise<{ findings: RiskFinding[] }> {
    const params = new URLSearchParams();
    if (filters.domain && filters.domain !== 'all') params.set('domain', filters.domain);
    if (filters.severity && filters.severity !== 'all') {
      params.set('severity', filters.severity);
    }
    if (filters.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters.search && filters.search.trim().length > 0) {
      params.set('search', filters.search.trim());
    }
    const qs = params.toString();
    return requestJson<{ findings: RiskFinding[] }>(
      qs ? `/api/findings?${qs}` : '/api/findings'
    );
  },

  getFindingDetail(id: string): Promise<{
    finding: RiskFinding;
    investigation: InvestigationReport | null;
    auditLogs: AuditLogEntry[];
    correlatedFindings: RiskFinding[];
    protectedByActionGuard: boolean;
  }> {
    return requestJson(`/api/findings/${encodeURIComponent(id)}`);
  },

  decideFinding(
    id: string,
    body: { decision: 'approved' | 'rejected'; reason: string }
  ): Promise<{ finding: RiskFinding }> {
    return requestJson(`/api/findings/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  executeFindingAction(
    id: string,
    body: { justification?: string }
  ): Promise<ActionExecutionResult> {
    return requestJson(`/api/findings/${encodeURIComponent(id)}/execute`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  investigateWithAi(id: string): Promise<{ investigation: InvestigationReport }> {
    return requestJson(`/api/findings/${encodeURIComponent(id)}/investigate-ai`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  getRecords(): Promise<{
    invoices: InvoiceRecord[];
    tasks: OperationalTaskRecord[];
    techEvents: TechEventRecord[];
    deadlines: DeadlineRecord[];
  }> {
    return requestJson('/api/records');
  },

  createInvoice(input: {
    vendorName: string;
    invoiceNumber: string;
    amountCents: number;
    currency: string;
    issuedDate: string;
    dueDate: string;
    poReference: string;
  }): Promise<{ invoice: InvoiceRecord; scanRun: AgentScanRun }> {
    return requestJson('/api/invoices', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createTask(input: {
    title: string;
    owner: string;
    workflowStage: OperationalTaskRecord['workflowStage'];
    slaDueAt: string;
    requiresSignoff: boolean;
    signedOffBy: string | null;
    blockedReason: string | null;
    priority: OperationalTaskRecord['priority'];
  }): Promise<{ task: OperationalTaskRecord; scanRun: AgentScanRun }> {
    return requestJson('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createTechEvent(input: {
    serviceName: string;
    eventType: TechEventRecord['eventType'];
    errorRatePct: number;
    latencyMs: number;
    httpStatus: number;
    lastConfigSyncAt: string;
    endpoint: string;
    summary: string;
  }): Promise<{ techEvent: TechEventRecord; scanRun: AgentScanRun }> {
    return requestJson('/api/tech-events', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createDeadline(input: {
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
  }): Promise<{ deadline: DeadlineRecord; scanRun: AgentScanRun }> {
    return requestJson('/api/deadlines', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  triggerAgentScan(): Promise<{ run: AgentScanRun }> {
    return requestJson('/api/agent/scan', { method: 'POST' });
  },

  getAgentRuns(): Promise<{
    runs: AgentScanRun[];
    connector: SanitizedConnectorStatus;
    githubMonitor: GitHubMonitorStatus;
  }> {
    return requestJson('/api/agent/runs');
  },

  getAuditLogs(limit = 100): Promise<{ logs: AuditLogEntry[] }> {
    return requestJson(`/api/audit-logs?limit=${limit}`);
  },
};
