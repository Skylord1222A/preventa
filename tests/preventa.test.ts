import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import Database from 'better-sqlite3';
import express from 'express';
import { closeDatabase, getDatabase, resolveDatabasePath } from '../src/server/db/connection.js';
import { runMigrations } from '../src/server/db/migrations.js';
import { PreventaRepository } from '../src/server/db/repositories.js';
import { seedInitialDataIfEmpty } from '../src/server/db/seed.js';
import { detectDeadlineAndHumanErrors } from '../src/server/detectors/deadlineHumanErrorDetector.js';
import {
  detectDuplicateInvoices,
  detectUnusualFinancialActivity,
} from '../src/server/detectors/duplicateInvoiceDetector.js';
import { runDetectionEngine } from '../src/server/detectors/engine.js';
import {
  detectOperationalRisks,
  detectSupplierPerformanceRisks,
} from '../src/server/detectors/operationalRiskDetector.js';
import {
  applyCrossDomainCorrelation,
  clampScore,
  scoreToSeverity,
} from '../src/server/detectors/scoring.js';
import { detectTechnologyRisks } from '../src/server/detectors/technologyRiskDetector.js';
import { createApiRouter } from '../src/server/routes/api.js';
import { ActionGuardError, executeProtectedAction } from '../src/server/services/actionGuard.js';

describe('PREVENTA Core Domain, Persistence, Security & API Suite', () => {
  let tempDir: string;
  let testDbPath: string;

  before(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preventa-test-'));
    testDbPath = path.join(tempDir, 'preventa.test.db');
  });

  after(() => {
    closeDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects :memory: database path and enforces disk persistence', () => {
    const prev = process.env.DATABASE_PATH;
    process.env.DATABASE_PATH = ':memory:';
    assert.throws(() => resolveDatabasePath(), /persistent disk storage/i);
    process.env.DATABASE_PATH = testDbPath;
    const resolved = resolveDatabasePath();
    assert.equal(resolved, path.resolve(process.cwd(), testDbPath));
    process.env.DATABASE_PATH = prev;
  });

  it('computes deterministic risk scores and severity bands', () => {
    assert.equal(clampScore(-10), 0);
    assert.equal(clampScore(140), 100);
    assert.equal(scoreToSeverity(0), 'low');
    assert.equal(scoreToSeverity(29), 'low');
    assert.equal(scoreToSeverity(30), 'medium');
    assert.equal(scoreToSeverity(59), 'medium');
    assert.equal(scoreToSeverity(60), 'high');
    assert.equal(scoreToSeverity(84), 'high');
    assert.equal(scoreToSeverity(85), 'critical');
    assert.equal(scoreToSeverity(100), 'critical');
  });

  it('escalates severity via cross-domain correlation', () => {
    const correlated = applyCrossDomainCorrelation([
      {
        fingerprint: 'f1',
        domain: 'financial',
        title: 'Duplicate payout',
        summary: 'Test',
        baseScore: 76,
        actionCategory: 'financial_payout',
        actionLabel: 'Pay',
        actionPayload: {},
        sourceRecordType: 'invoice',
        sourceRecordId: 'inv_1',
        correlationKey: 'nordic freight logistics',
        detectorName: 'DuplicateInvoiceDetector',
        evidence: {
          summary: 'Exact match',
          metrics: {},
          relatedRecordIds: ['inv_1'],
          correlationReasons: [],
        },
      },
      {
        fingerprint: 'f2',
        domain: 'operational',
        title: 'SLA breach',
        summary: 'Test',
        baseScore: 70,
        actionCategory: 'destructive_state_change',
        actionLabel: 'Override',
        actionPayload: {},
        sourceRecordType: 'operational_task',
        sourceRecordId: 'tsk_1',
        correlationKey: 'nordic freight logistics',
        detectorName: 'OperationalRiskDetector',
        evidence: {
          summary: 'Blocked',
          metrics: {},
          relatedRecordIds: ['tsk_1'],
          correlationReasons: [],
        },
      },
    ]);

    assert.equal(correlated[0].correlationEscalationPoints, 10);
    assert.equal(correlated[0].score, 86);
    assert.equal(correlated[0].severity, 'critical');
    assert.deepEqual(correlated[0].correlatedDomains.sort(), ['financial', 'operational']);
  });

  it('detects duplicate & near-duplicate invoices without flagging legitimate recurring ones', () => {
    const baseInvoices = [
      {
        id: 'i1',
        vendorName: 'Nordic Freight Logistics',
        invoiceNumber: 'INV-2026-100',
        normalizedInvoiceNumber: 'INV2026100',
        amountCents: 500_000,
        currency: 'USD',
        issuedDate: '2026-11-10',
        dueDate: '2026-11-25',
        poReference: 'PO-1',
        status: 'pending_review',
        createdAt: '2026-11-10T00:00:00Z',
      },
      {
        id: 'i2',
        vendorName: 'Nordic Freight Logistics LLC',
        invoiceNumber: 'INV 2026 100',
        normalizedInvoiceNumber: 'INV2026100',
        amountCents: 500_000,
        currency: 'USD',
        issuedDate: '2026-11-11',
        dueDate: '2026-11-26',
        poReference: 'PO-1',
        status: 'pending_review',
        createdAt: '2026-11-11T00:00:00Z',
      },
      {
        id: 'i3',
        vendorName: 'Meridian Fiber Corp',
        invoiceNumber: 'MF-2026-10',
        normalizedInvoiceNumber: 'MF202610',
        amountCents: 400_000,
        currency: 'USD',
        issuedDate: '2026-10-01',
        dueDate: '2026-10-30',
        poReference: 'PO-10',
        status: 'paid',
        createdAt: '2026-10-01T00:00:00Z',
      },
      {
        id: 'i4',
        vendorName: 'Meridian Fiber Corp',
        invoiceNumber: 'MF-2026-11',
        normalizedInvoiceNumber: 'MF202611',
        amountCents: 430_000,
        currency: 'USD',
        issuedDate: '2026-11-05',
        dueDate: '2026-12-05',
        poReference: 'PO-11',
        status: 'pending_review',
        createdAt: '2026-11-05T00:00:00Z',
      },
    ];

    const dupCandidates = detectDuplicateInvoices(baseInvoices);
    assert.equal(dupCandidates.length, 1);
    assert.equal(dupCandidates[0].evidence.metrics.matchType, 'exact_duplicate');

    const unusual = detectUnusualFinancialActivity([
      ...baseInvoices,
      {
        id: 'i5',
        vendorName: 'Meridian Fiber Corp',
        invoiceNumber: 'MF-2026-12',
        normalizedInvoiceNumber: 'MF202612',
        amountCents: 3_200_000,
        currency: 'USD',
        issuedDate: '2026-11-28',
        dueDate: '2026-12-28',
        poReference: 'PO-12',
        status: 'pending_review',
        createdAt: '2026-11-28T00:00:00Z',
      },
    ]);
    assert.equal(unusual.length, 1);
    assert.equal(unusual[0].detectorName, 'UnusualFinancialActivityDetector');
  });

  it('detects operational bottlenecks, supplier degradation, tech build failures, and contract expiry', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    const tasks = [
      {
        id: 't1',
        title: 'Acme Supply customs clearance',
        owner: 'Ops',
        workflowStage: 'blocked' as const,
        slaDueAt: '2026-11-28T10:00:00Z',
        requiresSignoff: true,
        signedOffBy: null,
        blockedReason: 'Waiting customs bond',
        priority: 'urgent' as const,
        createdAt: '2026-11-27T00:00:00Z',
      },
      {
        id: 't2',
        title: 'Acme Supply dock inspection',
        owner: 'Ops',
        workflowStage: 'review' as const,
        slaDueAt: '2026-11-28T11:00:00Z',
        requiresSignoff: true,
        signedOffBy: null,
        blockedReason: null,
        priority: 'high' as const,
        createdAt: '2026-11-27T00:00:00Z',
      },
    ];
    const invoices = [
      {
        id: 'ia',
        vendorName: 'Acme Supply',
        invoiceNumber: 'A-1',
        normalizedInvoiceNumber: 'A1',
        amountCents: 10000,
        currency: 'USD',
        issuedDate: '2026-11-20',
        dueDate: '2026-12-20',
        poReference: 'PO-A',
        status: 'pending_review',
        createdAt: '2026-11-20T00:00:00Z',
      },
    ];

    assert.equal(detectOperationalRisks(tasks, ['acme supply'], now).length, 2);
    assert.equal(detectSupplierPerformanceRisks(tasks, invoices, now).length, 1);

    const tech = detectTechnologyRisks(
      [
        {
          id: 'e1',
          serviceName: 'preventa-ci',
          eventType: 'build_failure',
          errorRatePct: 100,
          latencyMs: 0,
          httpStatus: 500,
          lastConfigSyncAt: '2026-11-29T11:00:00Z',
          endpoint: 'github:org/repo/actions/runs/1',
          summary: 'CI failed',
          createdAt: '2026-11-29T11:00:00Z',
        },
      ],
      now
    );
    assert.equal(tech.length, 1);
    assert.match(tech[0].title, /Build pipeline failure/);

    const ddl = detectDeadlineAndHumanErrors(
      [
        {
          id: 'd1',
          title: 'Vendor SLA Renewal',
          domainRef: 'Acme Supply',
          category: 'contract_expiry',
          dueAt: '2026-12-10T00:00:00Z',
          timezoneOffset: 'UTC+00:00',
          reportedTimezone: 'UTC+00:00',
          expectedAmount: null,
          calculatedAmount: null,
          unitLabel: null,
          expectedUnit: null,
          createdAt: '2026-11-01T00:00:00Z',
        },
      ],
      now
    );
    assert.equal(ddl.length, 1);
    assert.match(ddl[0].title, /Contract expiry warning/);
  });

  it('persists data across restarts, generates investigations, and enforces approval guard + operator auth', async () => {
    const db1 = new Database(testDbPath);
    db1.pragma('journal_mode = WAL');
    db1.pragma('foreign_keys = ON');
    runMigrations(db1);
    // Run migrations a second time to verify idempotency
    const secondPass = runMigrations(db1);
    assert.deepEqual(secondPass, []);

    const repo1 = new PreventaRepository(db1);
    assert.equal(seedInitialDataIfEmpty(repo1), true);
    const engineSummary = runDetectionEngine(repo1);
    assert.ok(engineSummary.findingsCreated >= 8);
    assert.ok(engineSummary.investigationsPersisted >= 8);

    const pendingFin = repo1
      .listFindings({ domain: 'financial', status: 'pending' })[0];
    assert.ok(pendingFin);

    // Action guard MUST block pending financial actions
    await assert.rejects(
      () => executeProtectedAction(repo1, { findingId: pendingFin.id, actor: 'tester' }),
      (err: unknown) => err instanceof ActionGuardError && err.statusCode === 403
    );

    // Approve and execute
    repo1.updateFindingDecision({
      findingId: pendingFin.id,
      decision: 'approved',
      actor: 'Chief Ops',
      reason: 'Confirmed valid settlement',
    });

    const execResult = await executeProtectedAction(repo1, {
      findingId: pendingFin.id,
      actor: 'Chief Ops',
    });
    assert.equal(execResult.executed, true);

    // Duplicate execution MUST return 409
    await assert.rejects(
      () => executeProtectedAction(repo1, { findingId: pendingFin.id, actor: 'Chief Ops' }),
      (err: unknown) => err instanceof ActionGuardError && err.statusCode === 409
    );

    db1.close();

    // Reopen DB from disk to verify persistence across restart
    const db2 = new Database(testDbPath);
    const repo2 = new PreventaRepository(db2);
    const persisted = repo2.getFindingById(pendingFin.id);
    assert.ok(persisted);
    assert.equal(persisted.status, 'approved');
    assert.ok(persisted.executedAt);
    assert.ok(repo2.getInvestigationByFindingId(pendingFin.id));

    // HTTP API integration test: auth enforcement & input validation
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter(repo2));

    const server = app.listen(0);
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}/api`;

    try {
      // Unauthenticated POST to protected decision route -> 401
      const unauthRes = await fetch(`${baseUrl}/findings/${pendingFin.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'rejected', reason: 'bypass attempt' }),
      });
      assert.equal(unauthRes.status, 401);

      // Claim operator access -> 201 + Bearer token
      const claimRes = await fetch(`${baseUrl}/auth/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operatorName: 'Test Operator',
          passcode: 'secure-pass-123',
        }),
      });
      assert.equal(claimRes.status, 201);
      const claimData = (await claimRes.json()) as { token: string };
      assert.ok(claimData.token);

      // Second claim attempt must fail -> 409
      const reclaimRes = await fetch(`${baseUrl}/auth/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operatorName: 'Attacker',
          passcode: 'attacker-pass-123',
        }),
      });
      assert.equal(reclaimRes.status, 409);

      // Invalid invoice payload -> 400 validation error
      const invalidInvRes = await fetch(`${baseUrl}/invoices`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${claimData.token}`,
        },
        body: JSON.stringify({ vendorName: 'X', amountCents: -5 }),
      });
      assert.equal(invalidInvRes.status, 400);

      // Valid invoice submission -> 201
      const validInvRes = await fetch(`${baseUrl}/invoices`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${claimData.token}`,
        },
        body: JSON.stringify({
          vendorName: 'Test Vendor Inc',
          invoiceNumber: 'TV-2026-01',
          amountCents: 125000,
          currency: 'USD',
          issuedDate: '2026-11-29',
          dueDate: '2026-12-15',
          poReference: 'PO-777',
        }),
      });
      assert.equal(validInvRes.status, 201);
    } finally {
      server.close();
      db2.close();
    }
  });
});
