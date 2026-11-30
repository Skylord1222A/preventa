import type { TechEventRecord } from '../../shared/types.js';
import {
  clampScore,
  normalizeEntityKey,
  type DetectorCandidate,
} from './scoring.js';

export function detectTechnologyRisks(
  events: TechEventRecord[],
  nowMs = Date.now()
): DetectorCandidate[] {
  const candidates: DetectorCandidate[] = [];

  for (const event of events) {
    const lastSyncMs = Date.parse(event.lastConfigSyncAt);
    const hoursSinceSync = Number.isNaN(lastSyncMs)
      ? 999
      : (nowMs - lastSyncMs) / 3_600_000;

    const isBuildFailure = event.eventType === 'build_failure';
    const isDependencyChange = event.eventType === 'dependency_change';
    const hasHttpFailure = event.httpStatus >= 500 || event.httpStatus === 429;
    const hasHighErrorRate = event.errorRatePct >= 5;
    const hasLatencySpike = event.latencyMs >= 1500;
    const hasStaleConfig = hoursSinceSync >= 48;

    if (
      !isBuildFailure &&
      !isDependencyChange &&
      !hasHttpFailure &&
      !hasHighErrorRate &&
      !hasLatencySpike &&
      !hasStaleConfig
    ) {
      continue;
    }

    let score = 15;
    const issues: string[] = [];

    if (isBuildFailure) {
      score += 50;
      issues.push('CI/CD build failure detected');
    }
    if (isDependencyChange) {
      score += 38;
      issues.push('Unreviewed dependency manifest change');
    }
    if (hasHttpFailure) {
      score += 34;
      issues.push(`HTTP ${event.httpStatus} failure`);
    }
    if (hasHighErrorRate) {
      score += event.errorRatePct >= 15 ? 26 : 16;
      issues.push(`${event.errorRatePct.toFixed(1)}% error rate`);
    }
    if (hasLatencySpike) {
      score += event.latencyMs >= 3500 ? 18 : 10;
      issues.push(`${event.latencyMs}ms latency`);
    }
    if (hasStaleConfig) {
      score += hoursSinceSync >= 72 ? 22 : 14;
      issues.push(`Config sync stale (${Math.round(hoursSinceSync)}h)`);
    }

    const baseScore = clampScore(score);
    const isDestructiveReset =
      (hasHttpFailure && hasStaleConfig) || isBuildFailure;

    const title = isBuildFailure
      ? `Build pipeline failure on ${event.serviceName}`
      : isDependencyChange
        ? `Dependency change risk on ${event.serviceName}`
        : hasHttpFailure
          ? `Integration failure on ${event.serviceName} (HTTP ${event.httpStatus})`
          : `Stale configuration & health drift on ${event.serviceName}`;

    candidates.push({
      fingerprint: `tech_evt_${event.id}`,
      domain: 'technology',
      title,
      summary: `${issues.join(' · ')} at ${event.endpoint}. ${event.summary}`,
      baseScore,
      actionCategory: isDestructiveReset
        ? 'destructive_state_change'
        : 'advisory_review',
      actionLabel: isBuildFailure
        ? 'Rollback Failing Deployment'
        : isDependencyChange
          ? 'Lock & Audit Dependency Tree'
          : isDestructiveReset
            ? 'Reset Connector & Flush Webhook Queue'
            : 'Acknowledge & Re-sync Configuration',
      actionPayload: {
        techEventId: event.id,
        serviceName: event.serviceName,
        eventType: event.eventType,
        endpoint: event.endpoint,
        httpStatus: event.httpStatus,
        errorRatePct: event.errorRatePct,
      },
      sourceRecordType: 'tech_event',
      sourceRecordId: event.id,
      correlationKey: normalizeEntityKey(event.serviceName),
      detectorName: 'TechnologyRiskDetector',
      evidence: {
        summary: issues.join(' · '),
        metrics: {
          eventType: event.eventType,
          httpStatus: event.httpStatus,
          errorRatePct: event.errorRatePct,
          latencyMs: event.latencyMs,
          hoursSinceConfigSync: Math.round(hoursSinceSync),
          endpoint: event.endpoint,
        },
        relatedRecordIds: [event.id],
        correlationReasons: [],
        recommendedActions: isBuildFailure
          ? [
              `Inspect failing CI/CD logs for ${event.serviceName} and block release promotion.`,
              `Verify rollback readiness before retrying deployment.`,
            ]
          : isDependencyChange
            ? [
                `Audit dependency lockfile diff and run security audit on ${event.serviceName}.`,
                `Pin major package versions before deploying to Fly.io Sprite.`,
              ]
            : [
                `Verify upstream webhook health and TLS/auth configuration for ${event.endpoint}.`,
                `Trigger configuration checksum resynchronization on ${event.serviceName}.`,
              ],
      },
    });
  }

  return candidates;
}
