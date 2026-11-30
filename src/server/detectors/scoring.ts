import type {
  ActionCategory,
  FindingEvidence,
  RiskDomain,
  SeverityBand,
  SourceRecordType,
} from '../../shared/types.js';

export interface DetectorCandidate {
  fingerprint: string;
  domain: RiskDomain;
  title: string;
  summary: string;
  baseScore: number;
  actionCategory: ActionCategory;
  actionLabel: string;
  actionPayload: Record<string, string | number | boolean>;
  sourceRecordType: SourceRecordType;
  sourceRecordId: string;
  correlationKey: string;
  detectorName: string;
  evidence: FindingEvidence;
}

export interface CorrelatedCandidate extends DetectorCandidate {
  score: number;
  severity: SeverityBand;
  correlatedDomains: RiskDomain[];
  correlationEscalationPoints: number;
}

export function clampScore(raw: number): number {
  if (!Number.isFinite(raw)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function scoreToSeverity(score: number): SeverityBand {
  const clamped = clampScore(score);
  if (clamped >= 85) return 'critical';
  if (clamped >= 60) return 'high';
  if (clamped >= 30) return 'medium';
  return 'low';
}

export function normalizeEntityKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(llc|inc|incorporated|corp|corporation|ltd|limited|gmbh|co)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function applyCrossDomainCorrelation(
  candidates: DetectorCandidate[]
): CorrelatedCandidate[] {
  const domainsByEntity = new Map<string, Set<RiskDomain>>();
  const titlesByEntity = new Map<string, string[]>();

  for (const candidate of candidates) {
    if (!candidate.correlationKey) continue;
    const domainSet = domainsByEntity.get(candidate.correlationKey) ?? new Set<RiskDomain>();
    domainSet.add(candidate.domain);
    domainsByEntity.set(candidate.correlationKey, domainSet);

    const titles = titlesByEntity.get(candidate.correlationKey) ?? [];
    titles.push(`[${candidate.domain}] ${candidate.title}`);
    titlesByEntity.set(candidate.correlationKey, titles);
  }

  return candidates.map((candidate) => {
    const domainSet = domainsByEntity.get(candidate.correlationKey);
    const allDomains = domainSet ? Array.from(domainSet) : [candidate.domain];
    const siblingDomains = allDomains.filter((d) => d !== candidate.domain);

    // Escalate score when independent signals across multiple domains share an entity/vendor/service
    const escalationPoints =
      siblingDomains.length > 0 ? Math.min(24, siblingDomains.length * 10) : 0;

    const finalScore = clampScore(candidate.baseScore + escalationPoints);
    const severity = scoreToSeverity(finalScore);

    const relatedSummaries = (titlesByEntity.get(candidate.correlationKey) ?? []).filter(
      (item) => !item.startsWith(`[${candidate.domain}] ${candidate.title}`)
    );

    const correlationReasons =
      siblingDomains.length > 0
        ? [
            `Cross-domain correlation across ${allDomains.join(', ')} (+${escalationPoints} pts) for "${candidate.correlationKey}"`,
            ...relatedSummaries.map((s) => `Correlated signal: ${s}`),
          ]
        : candidate.evidence.correlationReasons;

    return {
      ...candidate,
      score: finalScore,
      severity,
      correlatedDomains: allDomains,
      correlationEscalationPoints: escalationPoints,
      evidence: {
        ...candidate.evidence,
        correlationReasons,
      },
    };
  });
}
