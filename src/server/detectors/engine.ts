import type { RiskFinding } from '../../shared/types.js';
import type { PreventaRepository } from '../db/repositories.js';
import { persistDeterministicInvestigation } from '../services/investigationService.js';
import { detectDeadlineAndHumanErrors } from './deadlineHumanErrorDetector.js';
import {
  detectDuplicateInvoices,
  detectUnusualFinancialActivity,
} from './duplicateInvoiceDetector.js';
import {
  detectOperationalRisks,
  detectSupplierPerformanceRisks,
} from './operationalRiskDetector.js';
import {
  applyCrossDomainCorrelation,
  normalizeEntityKey,
  type DetectorCandidate,
} from './scoring.js';
import { detectTechnologyRisks } from './technologyRiskDetector.js';

export interface DetectionEngineResult {
  itemsScanned: number;
  findingsCreated: number;
  findingsUpdated: number;
  correlatedEscalations: number;
  totalActiveFindings: number;
  investigationsPersisted: number;
}

export function runDetectionEngine(
  repo: PreventaRepository,
  nowMs = Date.now()
): DetectionEngineResult {
  const invoices = repo.listInvoices();
  const tasks = repo.listOperationalTasks();
  const techEvents = repo.listTechEvents();
  const deadlines = repo.listDeadlines();

  const knownEntityKeys = Array.from(
    new Set([
      ...invoices.map((inv) => normalizeEntityKey(inv.vendorName)),
      ...techEvents.map((evt) => normalizeEntityKey(evt.serviceName)),
      ...deadlines.map((ddl) => normalizeEntityKey(ddl.domainRef)),
    ])
  ).filter((key) => key.length > 0);

  const rawCandidates: DetectorCandidate[] = [
    ...detectDuplicateInvoices(invoices),
    ...detectUnusualFinancialActivity(invoices, nowMs),
    ...detectOperationalRisks(tasks, knownEntityKeys, nowMs),
    ...detectSupplierPerformanceRisks(tasks, invoices, nowMs),
    ...detectTechnologyRisks(techEvents, nowMs),
    ...detectDeadlineAndHumanErrors(deadlines, nowMs),
  ];

  const correlated = applyCrossDomainCorrelation(rawCandidates);

  let findingsCreated = 0;
  let findingsUpdated = 0;
  let correlatedEscalations = 0;
  const savedFindings: RiskFinding[] = [];

  for (const item of correlated) {
    if (item.correlationEscalationPoints > 0) {
      correlatedEscalations += 1;
    }

    const result = repo.upsertFinding({
      fingerprint: item.fingerprint,
      domain: item.domain,
      title: item.title,
      summary: item.summary,
      baseScore: item.baseScore,
      score: item.score,
      severity: item.severity,
      actionCategory: item.actionCategory,
      actionLabel: item.actionLabel,
      actionPayload: item.actionPayload,
      sourceRecordType: item.sourceRecordType,
      sourceRecordId: item.sourceRecordId,
      correlationKey: item.correlationKey,
      correlatedDomains: item.correlatedDomains,
      correlationEscalationPoints: item.correlationEscalationPoints,
      detectorName: item.detectorName,
      evidence: item.evidence,
    });

    if (result.operation === 'created') {
      findingsCreated += 1;
    } else {
      findingsUpdated += 1;
    }
    savedFindings.push(result.finding);
  }

  let investigationsPersisted = 0;
  for (const finding of savedFindings) {
    const siblings = savedFindings.filter(
      (candidate) =>
        candidate.id !== finding.id &&
        candidate.correlationKey.length > 0 &&
        candidate.correlationKey === finding.correlationKey
    );
    persistDeterministicInvestigation(repo, finding, siblings);
    investigationsPersisted += 1;
  }

  return {
    itemsScanned:
      invoices.length + tasks.length + techEvents.length + deadlines.length,
    findingsCreated,
    findingsUpdated,
    correlatedEscalations,
    totalActiveFindings: correlated.length,
    investigationsPersisted,
  };
}
