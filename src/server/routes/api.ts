import express, { type Request, type Response } from 'express';
import { ZodError } from 'zod';
import {
  approvalDecisionSchema,
  authClaimSchema,
  authLoginSchema,
  createDeadlineSchema,
  createInvoiceSchema,
  createTaskSchema,
  createTechEventSchema,
  executeActionSchema,
  findingsFilterSchema,
} from '../../shared/schemas.js';
import type { DashboardSummary, RiskDomain } from '../../shared/types.js';
import { getGitHubMonitorStatus } from '../agent/githubMonitor.js';
import { getSanitizedConnectorStatus } from '../agent/spritesConnector.js';
import { runAgentScanCycle } from '../agent/spriteWorker.js';
import type { PreventaRepository } from '../db/repositories.js';
import {
  ActionGuardError,
  executeProtectedAction,
  isProtectedAction,
} from '../services/actionGuard.js';
import { generateAiInvestigationReport } from '../services/investigationService.js';
import {
  createRequireOperatorAuth,
  getAuthStatus,
  getEnvAdminPasscode,
  hashPasscode,
  signOperatorToken,
  verifyOperatorCredentials,
} from '../services/operatorAuth.js';

function handleValidationError(res: Response, err: unknown): boolean {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return true;
  }
  return false;
}

export function createApiRouter(repo: PreventaRepository): express.Router {
  const router = express.Router();
  const requireOperatorAuth = createRequireOperatorAuth(repo);

  router.get('/health', (_req: Request, res: Response) => {
    const counts = repo.countRecords();
    res.json({
      status: 'ok',
      database: 'sqlite_persistent',
      records: counts,
      investigationsCount: repo.countInvestigations(),
      connector: getSanitizedConnectorStatus(),
      githubMonitor: getGitHubMonitorStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/auth/status', (req: Request, res: Response) => {
    res.json(getAuthStatus(repo, req));
  });

  router.post('/auth/claim', (req: Request, res: Response) => {
    try {
      if (getEnvAdminPasscode() || repo.getOperatorAuth()) {
        res.status(409).json({
          error: 'Operator credentials are already configured.',
          code: 'ALREADY_CLAIMED',
        });
        return;
      }
      const body = authClaimSchema.parse(req.body);
      const { hashHex, saltHex } = hashPasscode(body.passcode);
      const claimed = repo.claimOperatorAuth({
        operatorName: body.operatorName,
        passcodeHash: hashHex,
        passcodeSalt: saltHex,
      });
      const token = signOperatorToken(claimed.operator_name);
      res.status(201).json({
        token,
        operatorName: claimed.operator_name,
        authStatus: {
          configured: true,
          claimed: true,
          envManaged: false,
          authenticated: true,
          operatorName: claimed.operator_name,
        },
      });
    } catch (err) {
      if (!handleValidationError(res, err)) {
        const message =
          err instanceof Error ? err.message : 'Failed to claim operator access';
        res.status(400).json({ error: message, code: 'CLAIM_ERROR' });
      }
    }
  });

  router.post('/auth/login', (req: Request, res: Response) => {
    try {
      const body = authLoginSchema.parse(req.body);
      if (!getEnvAdminPasscode() && !repo.getOperatorAuth()) {
        res.status(400).json({
          error: 'No operator credentials exist yet. Claim initial operator access first.',
          code: 'OPERATOR_CLAIM_REQUIRED',
        });
        return;
      }

      const verified = verifyOperatorCredentials(
        repo,
        body.passcode,
        body.operatorName
      );
      if (!verified.valid) {
        res.status(401).json({
          error: 'Invalid operator passcode.',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      const token = signOperatorToken(verified.operatorName);
      repo.insertAuditLog({
        findingId: null,
        eventType: 'operator_session_unlocked',
        actor: verified.operatorName,
        previousStatus: null,
        newStatus: 'authenticated',
        details: {},
      });

      res.json({
        token,
        operatorName: verified.operatorName,
        authStatus: {
          configured: true,
          claimed: Boolean(repo.getOperatorAuth()),
          envManaged: Boolean(getEnvAdminPasscode()),
          authenticated: true,
          operatorName: verified.operatorName,
        },
      });
    } catch (err) {
      if (!handleValidationError(res, err)) {
        res.status(500).json({ error: 'Authentication failed', code: 'AUTH_ERROR' });
      }
    }
  });

  router.get('/dashboard', (_req: Request, res: Response) => {
    const findings = repo.listFindings();
    const recentRuns = repo.listAgentRuns(8);
    const connector = getSanitizedConnectorStatus();
    const githubMonitor = getGitHubMonitorStatus();

    const domains: RiskDomain[] = ['financial', 'operational', 'technology', 'deadline'];
    const domainBreakdown: DashboardSummary['domainBreakdown'] = {
      financial: { count: 0, maxScore: 0, pendingCount: 0 },
      operational: { count: 0, maxScore: 0, pendingCount: 0 },
      technology: { count: 0, maxScore: 0, pendingCount: 0 },
      deadline: { count: 0, maxScore: 0, pendingCount: 0 },
    };

    for (const domain of domains) {
      const items = findings.filter((f) => f.domain === domain);
      domainBreakdown[domain] = {
        count: items.length,
        maxScore: items.reduce((acc, item) => Math.max(acc, item.score), 0),
        pendingCount: items.filter((item) => item.status === 'pending').length,
      };
    }

    const summary: DashboardSummary = {
      totals: {
        allFindings: findings.length,
        pending: findings.filter((f) => f.status === 'pending').length,
        approved: findings.filter((f) => f.status === 'approved').length,
        rejected: findings.filter((f) => f.status === 'rejected').length,
        critical: findings.filter((f) => f.severity === 'critical').length,
        high: findings.filter((f) => f.severity === 'high').length,
        medium: findings.filter((f) => f.severity === 'medium').length,
        low: findings.filter((f) => f.severity === 'low').length,
        guardedActionsBlocked: findings.filter(
          (f) => isProtectedAction(f.actionCategory) && f.status !== 'approved'
        ).length,
        executedActions: findings.filter((f) => Boolean(f.executedAt)).length,
        investigationsCount: repo.countInvestigations(),
      },
      domainBreakdown,
      recentFindings: findings.slice(0, 6),
      recentRuns,
      connector,
      githubMonitor,
    };

    res.json(summary);
  });

  router.get('/findings', (req: Request, res: Response) => {
    try {
      const parsed = findingsFilterSchema.parse({
        domain: req.query.domain || undefined,
        severity: req.query.severity || undefined,
        status: req.query.status || undefined,
        search: req.query.search || undefined,
      });
      const findings = repo.listFindings(parsed);
      res.json({ findings });
    } catch (err) {
      if (!handleValidationError(res, err)) {
        res.status(500).json({ error: 'Failed to list findings', code: 'INTERNAL_ERROR' });
      }
    }
  });

  router.get('/findings/:id', (req: Request, res: Response) => {
    const id = String(req.params.id ?? '');
    const finding = repo.getFindingById(id);
    if (!finding) {
      res.status(404).json({ error: `Finding ${id} not found`, code: 'NOT_FOUND' });
      return;
    }
    const auditLogs = repo.listAuditLogs(40, finding.id);
    const allFindings = repo.listFindings();
    const correlatedFindings = allFindings.filter(
      (candidate) =>
        candidate.id !== finding.id &&
        candidate.correlationKey.length > 0 &&
        candidate.correlationKey === finding.correlationKey
    );
    const investigation = repo.getInvestigationByFindingId(finding.id);

    res.json({
      finding,
      investigation,
      auditLogs,
      correlatedFindings,
      protectedByActionGuard: isProtectedAction(finding.actionCategory),
    });
  });

  router.post(
    '/findings/:id/decision',
    requireOperatorAuth,
    (req: Request, res: Response) => {
      try {
        const id = String(req.params.id ?? '');
        const existing = repo.getFindingById(id);
        if (!existing) {
          res.status(404).json({ error: `Finding ${id} not found`, code: 'NOT_FOUND' });
          return;
        }
        if (existing.executedAt) {
          res.status(409).json({
            error:
              'Cannot change approval status after protected action has been executed.',
            code: 'ALREADY_EXECUTED',
          });
          return;
        }

        const body = approvalDecisionSchema.parse(req.body);
        const actor = req.operatorSession?.operatorName ?? 'Verified Operator';
        const updated = repo.updateFindingDecision({
          findingId: id,
          decision: body.decision,
          actor,
          reason: body.reason,
        });
        res.json({ finding: updated });
      } catch (err) {
        if (!handleValidationError(res, err)) {
          res
            .status(500)
            .json({ error: 'Failed to update finding decision', code: 'INTERNAL_ERROR' });
        }
      }
    }
  );

  router.post(
    '/findings/:id/execute',
    requireOperatorAuth,
    async (req: Request, res: Response) => {
      try {
        const id = String(req.params.id ?? '');
        const body = executeActionSchema.parse(req.body ?? {});
        const actor = req.operatorSession?.operatorName ?? 'Verified Operator';
        const result = await executeProtectedAction(repo, {
          findingId: id,
          actor,
          justification: body.justification,
        });
        res.json(result);
      } catch (err) {
        if (handleValidationError(res, err)) return;
        if (err instanceof ActionGuardError) {
          res.status(err.statusCode).json({
            error: err.message,
            code: err.errorCode,
            findingId: err.finding?.id ?? null,
            currentStatus: err.finding?.status ?? null,
            actionCategory: err.finding?.actionCategory ?? null,
          });
          return;
        }
        res.status(500).json({ error: 'Action execution failed', code: 'INTERNAL_ERROR' });
      }
    }
  );

  router.post(
    '/findings/:id/investigate-ai',
    requireOperatorAuth,
    async (req: Request, res: Response) => {
      const id = String(req.params.id ?? '');
      const finding = repo.getFindingById(id);
      if (!finding) {
        res.status(404).json({ error: `Finding ${id} not found`, code: 'NOT_FOUND' });
        return;
      }
      const allFindings = repo.listFindings();
      const correlatedFindings = allFindings.filter(
        (candidate) =>
          candidate.id !== finding.id &&
          candidate.correlationKey.length > 0 &&
          candidate.correlationKey === finding.correlationKey
      );

      try {
        const actor = req.operatorSession?.operatorName ?? 'Verified Operator';
        const investigation = await generateAiInvestigationReport(
          repo,
          finding,
          correlatedFindings,
          actor
        );
        res.json({ investigation });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'AI investigation generation failed';
        const status = message.includes('not configured') ? 400 : 502;
        res.status(status).json({
          error: message,
          code: status === 400 ? 'GEMINI_NOT_CONFIGURED' : 'GEMINI_ERROR',
        });
      }
    }
  );

  router.get('/investigations', (_req: Request, res: Response) => {
    res.json({ investigations: repo.listInvestigations(50) });
  });

  router.get('/records', (_req: Request, res: Response) => {
    res.json({
      invoices: repo.listInvoices(),
      tasks: repo.listOperationalTasks(),
      techEvents: repo.listTechEvents(),
      deadlines: repo.listDeadlines(),
    });
  });

  router.post('/invoices', requireOperatorAuth, async (req: Request, res: Response) => {
    try {
      const body = createInvoiceSchema.parse(req.body);
      const invoice = repo.insertInvoice(body);
      const scanRun = await runAgentScanCycle(repo, 'api');
      res.status(201).json({ invoice, scanRun });
    } catch (err) {
      if (!handleValidationError(res, err)) {
        res.status(500).json({ error: 'Failed to create invoice', code: 'INTERNAL_ERROR' });
      }
    }
  });

  router.post('/tasks', requireOperatorAuth, async (req: Request, res: Response) => {
    try {
      const body = createTaskSchema.parse(req.body);
      const task = repo.insertOperationalTask(body);
      const scanRun = await runAgentScanCycle(repo, 'api');
      res.status(201).json({ task, scanRun });
    } catch (err) {
      if (!handleValidationError(res, err)) {
        res
          .status(500)
          .json({ error: 'Failed to create operational task', code: 'INTERNAL_ERROR' });
      }
    }
  });

  router.post(
    '/tech-events',
    requireOperatorAuth,
    async (req: Request, res: Response) => {
      try {
        const body = createTechEventSchema.parse(req.body);
        const techEvent = repo.insertTechEvent(body);
        const scanRun = await runAgentScanCycle(repo, 'api');
        res.status(201).json({ techEvent, scanRun });
      } catch (err) {
        if (!handleValidationError(res, err)) {
          res
            .status(500)
            .json({ error: 'Failed to create tech event', code: 'INTERNAL_ERROR' });
        }
      }
    }
  );

  router.post('/deadlines', requireOperatorAuth, async (req: Request, res: Response) => {
    try {
      const body = createDeadlineSchema.parse(req.body);
      const deadline = repo.insertDeadline(body);
      const scanRun = await runAgentScanCycle(repo, 'api');
      res.status(201).json({ deadline, scanRun });
    } catch (err) {
      if (!handleValidationError(res, err)) {
        res
          .status(500)
          .json({ error: 'Failed to create deadline record', code: 'INTERNAL_ERROR' });
      }
    }
  });

  router.post('/agent/scan', requireOperatorAuth, async (_req: Request, res: Response) => {
    try {
      const run = await runAgentScanCycle(repo, 'manual_ui');
      res.json({ run });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent scan failed';
      res.status(500).json({ error: message, code: 'AGENT_SCAN_ERROR' });
    }
  });

  router.get('/agent/runs', (_req: Request, res: Response) => {
    res.json({
      runs: repo.listAgentRuns(25),
      connector: getSanitizedConnectorStatus(),
      githubMonitor: getGitHubMonitorStatus(),
    });
  });

  router.get('/audit-logs', (req: Request, res: Response) => {
    const rawLimit = Number.parseInt(String(req.query.limit ?? '100'), 10);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 && rawLimit <= 500 ? rawLimit : 100;
    const findingId =
      typeof req.query.findingId === 'string' && req.query.findingId.trim().length > 0
        ? req.query.findingId.trim()
        : undefined;
    res.json({ logs: repo.listAuditLogs(limit, findingId) });
  });

  return router;
}
