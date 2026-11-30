import type { DeadlineRecord } from '../../shared/types.js';
import {
  clampScore,
  normalizeEntityKey,
  type DetectorCandidate,
} from './scoring.js';

export function detectDeadlineAndHumanErrors(
  deadlines: DeadlineRecord[],
  nowMs = Date.now()
): DetectorCandidate[] {
  const candidates: DetectorCandidate[] = [];

  for (const item of deadlines) {
    const dueMs = Date.parse(item.dueAt);
    const hoursRemaining = Number.isNaN(dueMs) ? 999 : (dueMs - nowMs) / 3_600_000;
    const daysRemaining = hoursRemaining / 24;

    const isContractExpiry = item.category === 'contract_expiry';
    const isCommitment = item.category === 'commitment';

    const isOverdue = hoursRemaining < 0;
    const isApproaching =
      (!isContractExpiry && hoursRemaining >= 0 && hoursRemaining <= 48) ||
      (isContractExpiry && daysRemaining >= 0 && daysRemaining <= 30);

    const timezoneMismatch =
      item.timezoneOffset.trim().toUpperCase() !==
      item.reportedTimezone.trim().toUpperCase();

    const hasCalculationAnomaly =
      item.expectedAmount !== null &&
      item.calculatedAmount !== null &&
      Math.abs(item.expectedAmount - item.calculatedAmount) > 0.01;

    const hasUnitMismatch =
      Boolean(item.unitLabel) &&
      Boolean(item.expectedUnit) &&
      item.unitLabel!.trim().toUpperCase() !== item.expectedUnit!.trim().toUpperCase();

    if (
      !isOverdue &&
      !isApproaching &&
      !timezoneMismatch &&
      !hasCalculationAnomaly &&
      !hasUnitMismatch
    ) {
      continue;
    }

    let score = 15;
    const issues: string[] = [];

    if (isOverdue) {
      score += isCommitment ? 40 : 34;
      issues.push(
        isCommitment
          ? `Missed commitment by ${Math.abs(Math.round(hoursRemaining))}h`
          : isContractExpiry
            ? `Contract expired ${Math.abs(Math.round(daysRemaining))} day(s) ago`
            : `Overdue by ${Math.abs(Math.round(hoursRemaining))}h`
      );
    } else if (isApproaching) {
      score += isContractExpiry ? 26 : 18;
      issues.push(
        isContractExpiry
          ? `Contract expires in ${Math.max(1, Math.round(daysRemaining))} day(s)`
          : `Due in ${Math.max(1, Math.round(hoursRemaining))}h`
      );
    }

    if (timezoneMismatch) {
      score += 20;
      issues.push(
        `Timezone mismatch (${item.reportedTimezone} reported vs ${item.timezoneOffset} canonical)`
      );
    }

    if (hasCalculationAnomaly) {
      const ratio =
        item.expectedAmount && item.expectedAmount > 0
          ? (item.calculatedAmount ?? 0) / item.expectedAmount
          : 0;
      score += ratio >= 5 || ratio <= 0.2 ? 32 : 22;
      issues.push(
        `Calculation discrepancy (expected ${item.expectedAmount}, entered ${item.calculatedAmount})`
      );
    }

    if (hasUnitMismatch) {
      score += 24;
      issues.push(
        `Unit mismatch (${item.unitLabel} vs expected ${item.expectedUnit})`
      );
    }

    const baseScore = clampScore(score);
    const involvesMoneyTransfer =
      hasCalculationAnomaly ||
      item.title.toLowerCase().includes('wire') ||
      item.title.toLowerCase().includes('settlement');

    const title = hasCalculationAnomaly
      ? `Human-error & deadline anomaly: ${item.title}`
      : isContractExpiry
        ? `Contract expiry warning: ${item.title}`
        : isCommitment && isOverdue
          ? `Missed commitment: ${item.title}`
          : isOverdue
            ? `Overdue deadline: ${item.title}`
            : `Unit / timezone discrepancy: ${item.title}`;

    candidates.push({
      fingerprint: `deadline_${item.id}`,
      domain: 'deadline',
      title,
      summary: `${issues.join(' · ')}. Reference: ${item.domainRef}.`,
      baseScore,
      actionCategory: involvesMoneyTransfer
        ? 'financial_transfer'
        : isContractExpiry
          ? 'advisory_review'
          : 'destructive_state_change',
      actionLabel: involvesMoneyTransfer
        ? 'Approve Corrected Wire Transfer'
        : isContractExpiry
          ? 'Confirm Contract Renewal Action'
          : 'Confirm Corrected Schedule & Commit',
      actionPayload: {
        deadlineId: item.id,
        category: item.category,
        domainRef: item.domainRef,
        expectedAmount: item.expectedAmount ?? 0,
        calculatedAmount: item.calculatedAmount ?? 0,
        unitLabel: item.unitLabel ?? '',
        expectedUnit: item.expectedUnit ?? '',
      },
      sourceRecordType: 'deadline',
      sourceRecordId: item.id,
      correlationKey: normalizeEntityKey(item.domainRef),
      detectorName: 'DeadlineHumanErrorDetector',
      evidence: {
        summary: issues.join(' · '),
        metrics: {
          category: item.category,
          hoursRemaining: Number(hoursRemaining.toFixed(1)),
          overdue: isOverdue,
          timezoneMismatch,
          calculationAnomaly: hasCalculationAnomaly,
          unitMismatch: hasUnitMismatch,
        },
        relatedRecordIds: [item.id],
        correlationReasons: [],
        recommendedActions: isContractExpiry
          ? [
              `Initiate renewal or termination notice for ${item.domainRef} before ${item.dueAt.slice(0, 10)}.`,
              `Confirm auto-renewal clauses and SLA pricing adjustments.`,
            ]
          : [
              `Verify canonical amount (${item.expectedAmount ?? 'N/A'}) and unit (${item.expectedUnit ?? 'N/A'}) before finalizing.`,
              `Align deadline timestamp to canonical timezone (${item.timezoneOffset}).`,
            ],
      },
    });
  }

  return candidates;
}
