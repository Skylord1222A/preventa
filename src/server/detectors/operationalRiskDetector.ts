import type { InvoiceRecord, OperationalTaskRecord } from '../../shared/types.js';
import {
  clampScore,
  normalizeEntityKey,
  type DetectorCandidate,
} from './scoring.js';

function inferEntityKeyFromTask(
  task: OperationalTaskRecord,
  knownEntityKeys: string[]
): string {
  const normalizedTitle = normalizeEntityKey(task.title);
  for (const key of knownEntityKeys) {
    if (key.length >= 4 && normalizedTitle.includes(key)) {
      return key;
    }
  }
  return normalizeEntityKey(task.title.split(' ').slice(0, 3).join(' '));
}

export function detectOperationalRisks(
  tasks: OperationalTaskRecord[],
  knownEntityKeys: string[],
  nowMs = Date.now()
): DetectorCandidate[] {
  const candidates: DetectorCandidate[] = [];

  for (const task of tasks) {
    if (task.workflowStage === 'completed') {
      continue;
    }

    const slaMs = Date.parse(task.slaDueAt);
    const hoursUntilSla = Number.isNaN(slaMs) ? 999 : (slaMs - nowMs) / 3_600_000;
    const isSlaBreached = hoursUntilSla < 0;
    const isSlaApproaching = hoursUntilSla >= 0 && hoursUntilSla <= 24;
    const missingSignoff = task.requiresSignoff && !task.signedOffBy;
    const isBlocked = task.workflowStage === 'blocked' || Boolean(task.blockedReason);

    if (!isSlaBreached && !isSlaApproaching && !missingSignoff && !isBlocked) {
      continue;
    }

    let score = 20;
    const issues: string[] = [];

    if (isSlaBreached) {
      score += 36;
      issues.push(`SLA breached by ${Math.abs(Math.round(hoursUntilSla))}h`);
    } else if (isSlaApproaching) {
      score += 20;
      issues.push(`SLA due within ${Math.max(1, Math.round(hoursUntilSla))}h`);
    }

    if (missingSignoff) {
      score += 24;
      issues.push('Required sign-off missing');
    }

    if (isBlocked) {
      score += 18;
      issues.push(
        task.blockedReason
          ? `Workflow blocked: ${task.blockedReason}`
          : 'Workflow stage marked blocked'
      );
    }

    if (task.priority === 'urgent') {
      score += 10;
    } else if (task.priority === 'high') {
      score += 5;
    }

    const baseScore = clampScore(score);
    const isTokenRevocation = task.title.toLowerCase().includes('revocation');
    const actionCategory = isTokenRevocation
      ? 'destructive_revoke'
      : 'destructive_state_change';

    candidates.push({
      fingerprint: `ops_task_${task.id}`,
      domain: 'operational',
      title: isSlaBreached
        ? `SLA breach & bottleneck: ${task.title}`
        : `Missing sign-off gate: ${task.title}`,
      summary: `${issues.join('; ')}. Owner: ${task.owner} (${task.workflowStage}).`,
      baseScore,
      actionCategory,
      actionLabel: isTokenRevocation
        ? 'Execute Credential Revocation'
        : 'Override Hold & Advance Stage',
      actionPayload: {
        taskId: task.id,
        owner: task.owner,
        workflowStage: task.workflowStage,
        requiresSignoff: task.requiresSignoff,
        slaDueAt: task.slaDueAt,
      },
      sourceRecordType: 'operational_task',
      sourceRecordId: task.id,
      correlationKey: inferEntityKeyFromTask(task, knownEntityKeys),
      detectorName: 'OperationalRiskDetector',
      evidence: {
        summary: issues.join(' · '),
        metrics: {
          workflowStage: task.workflowStage,
          hoursToSla: Number(hoursUntilSla.toFixed(1)),
          slaBreached: isSlaBreached,
          missingSignoff,
          priority: task.priority,
        },
        relatedRecordIds: [task.id],
        correlationReasons: [],
        recommendedActions: [
          missingSignoff
            ? `Obtain formal sign-off from an authorized lead before advancing "${task.title}".`
            : `Escalate workflow bottleneck to ${task.owner} to clear SLA block.`,
          `Review downstream supplier/delivery dependencies tied to ${task.id}.`,
        ],
      },
    });
  }

  return candidates;
}

export function detectSupplierPerformanceRisks(
  tasks: OperationalTaskRecord[],
  invoices: InvoiceRecord[],
  nowMs = Date.now()
): DetectorCandidate[] {
  const knownVendors = Array.from(
    new Set(invoices.map((inv) => normalizeEntityKey(inv.vendorName)))
  ).filter((v) => v.length >= 4);

  const candidates: DetectorCandidate[] = [];

  for (const vendorKey of knownVendors) {
    const vendorTasks = tasks.filter(
      (t) =>
        t.workflowStage !== 'completed' &&
        normalizeEntityKey(t.title).includes(vendorKey)
    );
    const vendorInvoices = invoices.filter(
      (inv) => normalizeEntityKey(inv.vendorName) === vendorKey
    );

    const breachedOrBlockedTasks = vendorTasks.filter((t) => {
      const slaMs = Date.parse(t.slaDueAt);
      const breached = !Number.isNaN(slaMs) && slaMs < nowMs;
      return breached || t.workflowStage === 'blocked' || (t.requiresSignoff && !t.signedOffBy);
    });

    if (breachedOrBlockedTasks.length < 2) {
      continue;
    }

    const displayName = vendorInvoices[0]?.vendorName ?? vendorKey;
    const score = clampScore(52 + breachedOrBlockedTasks.length * 14);

    candidates.push({
      fingerprint: `supplier_perf_${vendorKey}`,
      domain: 'operational',
      title: `Supplier performance degradation: ${displayName}`,
      summary: `${breachedOrBlockedTasks.length} active blocked or SLA-impacted operational tasks linked to ${displayName}.`,
      baseScore: score,
      actionCategory: 'destructive_state_change',
      actionLabel: 'Place Supplier on Operational Review Hold',
      actionPayload: {
        vendorKey,
        supplierName: displayName,
        impactedTaskCount: breachedOrBlockedTasks.length,
      },
      sourceRecordType: 'operational_task',
      sourceRecordId: breachedOrBlockedTasks[0].id,
      correlationKey: vendorKey,
      detectorName: 'SupplierPerformanceDetector',
      evidence: {
        summary: `Aggregated ${breachedOrBlockedTasks.length} supplier workflow bottlenecks`,
        metrics: {
          impactedTasks: breachedOrBlockedTasks.length,
          linkedInvoices: vendorInvoices.length,
        },
        relatedRecordIds: breachedOrBlockedTasks.map((t) => t.id),
        correlationReasons: [],
        recommendedActions: [
          `Conduct supplier performance review for ${displayName} across pending deliverables.`,
          `Pause new purchase order commitments until blocked tasks are resolved.`,
        ],
      },
    });
  }

  return candidates;
}
