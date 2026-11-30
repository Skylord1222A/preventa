import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import type { AgentScanRun } from '../../shared/types.js';
import { closeDatabase, getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { PreventaRepository } from '../db/repositories.js';
import { seedInitialDataIfEmpty } from '../db/seed.js';
import { runDetectionEngine } from '../detectors/engine.js';
import { pollGitHubRepositoryMonitor } from './githubMonitor.js';
import {
  dispatchViaSpritesConnector,
  getSanitizedConnectorStatus,
} from './spritesConnector.js';

export async function runAgentScanCycle(
  repo: PreventaRepository,
  triggerMode: AgentScanRun['triggerMode']
): Promise<AgentScanRun> {
  const startedAt = new Date().toISOString();
  const connector = getSanitizedConnectorStatus();

  let retryCount = 0;
  try {
    if (triggerMode !== 'api') {
      await pollGitHubRepositoryMonitor(repo);
    }

    const engineResult = runDetectionEngine(repo);

    const dispatchRes = await dispatchViaSpritesConnector({
      eventType: 'agent_scan_completed',
      payload: {
        triggerMode,
        itemsScanned: engineResult.itemsScanned,
        findingsCreated: engineResult.findingsCreated,
        findingsUpdated: engineResult.findingsUpdated,
        correlatedEscalations: engineResult.correlatedEscalations,
      },
    });
    retryCount = dispatchRes.retryCount;

    const completedAt = new Date().toISOString();
    const summary = `Scanned ${engineResult.itemsScanned} records across 4 domains; ${engineResult.findingsCreated} created, ${engineResult.findingsUpdated} refreshed, ${engineResult.correlatedEscalations} cross-domain escalations, ${engineResult.investigationsPersisted} investigations saved.`;

    const run = repo.insertAgentRun({
      triggerMode,
      connectorMode: connector.mode,
      itemsScanned: engineResult.itemsScanned,
      findingsCreated: engineResult.findingsCreated,
      findingsUpdated: engineResult.findingsUpdated,
      correlatedEscalations: engineResult.correlatedEscalations,
      retryCount,
      errorDetail: null,
      status: 'completed',
      summary,
      startedAt,
      completedAt,
    });

    repo.insertAuditLog({
      findingId: null,
      eventType: 'agent_scan_completed',
      actor: `sprite-worker:${connector.spriteId}`,
      previousStatus: null,
      newStatus: null,
      details: {
        runId: run.id,
        triggerMode,
        connectorMode: connector.mode,
        itemsScanned: engineResult.itemsScanned,
        findingsCreated: engineResult.findingsCreated,
        correlatedEscalations: engineResult.correlatedEscalations,
        retryCount,
      },
    });

    return run;
  } catch (err) {
    const completedAt = new Date().toISOString();
    const message = err instanceof Error ? err.message : 'Unknown worker failure';
    const failedRun = repo.insertAgentRun({
      triggerMode,
      connectorMode: connector.mode,
      itemsScanned: 0,
      findingsCreated: 0,
      findingsUpdated: 0,
      correlatedEscalations: 0,
      retryCount,
      errorDetail: message,
      status: 'failed',
      summary: `Scan cycle error: ${message}`,
      startedAt,
      completedAt,
    });

    repo.insertAuditLog({
      findingId: null,
      eventType: 'agent_scan_failed',
      actor: `sprite-worker:${connector.spriteId}`,
      previousStatus: null,
      newStatus: null,
      details: {
        runId: failedRun.id,
        triggerMode,
        error: message,
      },
    });

    return failedRun;
  }
}

export async function startSpriteWorkerLoop(): Promise<void> {
  dotenv.config();
  const db = getDatabase();
  runMigrations(db);
  const repo = new PreventaRepository(db);
  seedInitialDataIfEmpty(repo);

  const runOnce = process.argv.includes('--once');
  const intervalParsed = Number.parseInt(
    process.env.SPRITE_AGENT_INTERVAL_MS?.trim() || '60000',
    10
  );
  const intervalMs =
    Number.isFinite(intervalParsed) && intervalParsed >= 5000 ? intervalParsed : 60_000;

  const firstRun = await runAgentScanCycle(repo, 'sprite_worker');
  console.log(`[PREVENTA Sprite Worker] ${firstRun.status}: ${firstRun.summary}`);

  if (runOnce) {
    closeDatabase();
    return;
  }

  console.log(
    `[PREVENTA Sprite Worker] Autonomous loop active (interval ${intervalMs}ms)`
  );
  const timer = setInterval(() => {
    void runAgentScanCycle(repo, 'sprite_worker').then((run) => {
      console.log(`[PREVENTA Sprite Worker] ${run.status}: ${run.summary}`);
    });
  }, intervalMs);

  const shutdown = (): void => {
    clearInterval(timer);
    closeDatabase();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  void startSpriteWorkerLoop();
}
