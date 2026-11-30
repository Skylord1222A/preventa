import type { InvoiceRecord } from '../../shared/types.js';
import {
  clampScore,
  normalizeEntityKey,
  type DetectorCandidate,
} from './scoring.js';

function daysBetween(dateA: string, dateB: string): number {
  const msA = Date.parse(dateA);
  const msB = Date.parse(dateB);
  if (Number.isNaN(msA) || Number.isNaN(msB)) {
    return 999;
  }
  return Math.abs(msA - msB) / 86_400_000;
}

function stripRevisionSuffix(normalized: string): string {
  return normalized.replace(/(REV|R\d+|COPY|DUP|V\d+)$/i, '');
}

function bigrams(input: string): Set<string> {
  const result = new Set<string>();
  for (let i = 0; i < input.length - 1; i += 1) {
    result.add(input.slice(i, i + 2));
  }
  return result;
}

function diceSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const setA = bigrams(a);
  const setB = bigrams(b);
  let overlap = 0;
  for (const gram of setA) {
    if (setB.has(gram)) overlap += 1;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

export function detectDuplicateInvoices(invoices: InvoiceRecord[]): DetectorCandidate[] {
  const candidates: DetectorCandidate[] = [];
  const sorted = [...invoices].sort((a, b) => a.issuedDate.localeCompare(b.issuedDate));

  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const older = sorted[i];
      const newer = sorted[j];

      const vendorA = normalizeEntityKey(older.vendorName);
      const vendorB = normalizeEntityKey(newer.vendorName);
      if (vendorA !== vendorB) {
        continue;
      }

      const normA = older.normalizedInvoiceNumber;
      const normB = newer.normalizedInvoiceNumber;
      const baseA = stripRevisionSuffix(normA);
      const baseB = stripRevisionSuffix(normB);

      const dayDiff = daysBetween(older.issuedDate, newer.issuedDate);
      const maxAmount = Math.max(older.amountCents, newer.amountCents);
      const amountDiffPct =
        maxAmount > 0
          ? (Math.abs(older.amountCents - newer.amountCents) / maxAmount) * 100
          : 100;
      const numberSimilarity = diceSimilarity(baseA, baseB);
      const samePo =
        older.poReference.trim().toUpperCase() === newer.poReference.trim().toUpperCase();

      const isExactMatch =
        normA === normB &&
        older.amountCents === newer.amountCents &&
        older.currency === newer.currency;

      const isNearDuplicate =
        !isExactMatch &&
        (baseA === baseB || (numberSimilarity >= 0.78 && dayDiff <= 14)) &&
        amountDiffPct <= 5 &&
        dayDiff <= 21;

      if (!isExactMatch && !isNearDuplicate) {
        continue;
      }
      if (!samePo && dayDiff >= 20 && baseA !== baseB) {
        continue;
      }

      const baseScore = isExactMatch
        ? clampScore(88 + (samePo ? 6 : 0))
        : clampScore(
            64 +
              (samePo ? 8 : 0) +
              (baseA === baseB ? 8 : 0) +
              (amountDiffPct <= 1 ? 4 : 0)
          );

      const pairKey = [older.id, newer.id].sort().join('__');
      const formattedAmount = (newer.amountCents / 100).toLocaleString('en-US', {
        style: 'currency',
        currency: newer.currency,
      });

      candidates.push({
        fingerprint: `dup_invoice_${pairKey}`,
        domain: 'financial',
        title: isExactMatch
          ? `Exact duplicate invoice ${newer.invoiceNumber} for ${newer.vendorName}`
          : `Near-duplicate invoice ${newer.invoiceNumber} vs ${older.invoiceNumber} (${newer.vendorName})`,
        summary: isExactMatch
          ? `Normalized invoice number "${normB}" matches ${older.invoiceNumber} for ${formattedAmount} under ${newer.poReference}. Payout release is blocked pending review.`
          : `Vendor ${newer.vendorName} submitted ${newer.invoiceNumber} within ${Math.round(dayDiff)} day(s) of ${older.invoiceNumber} with ${amountDiffPct.toFixed(2)}% amount variance on ${newer.poReference}.`,
        baseScore,
        actionCategory: 'financial_payout',
        actionLabel: 'Release Duplicate-Held Payout',
        actionPayload: {
          olderInvoiceId: older.id,
          newerInvoiceId: newer.id,
          vendor: newer.vendorName,
          amountCents: newer.amountCents,
          currency: newer.currency,
          poReference: newer.poReference,
        },
        sourceRecordType: 'invoice',
        sourceRecordId: newer.id,
        correlationKey: vendorA,
        detectorName: 'DuplicateInvoiceDetector',
        evidence: {
          summary: isExactMatch
            ? 'Exact normalized invoice identifier, vendor, and amount collision'
            : 'High structural invoice similarity within tight temporal and amount window',
          metrics: {
            matchType: isExactMatch ? 'exact_duplicate' : 'near_duplicate',
            normalizedOlder: normA,
            normalizedNewer: normB,
            amountVariancePct: Number(amountDiffPct.toFixed(2)),
            dayDelta: Math.round(dayDiff),
            samePoReference: samePo,
            numberSimilarity: Number(numberSimilarity.toFixed(2)),
          },
          relatedRecordIds: [older.id, newer.id],
          correlationReasons: [],
          recommendedActions: [
            `Hold payout for ${newer.invoiceNumber} and confirm against ${older.invoiceNumber} in accounts payable.`,
            `Verify goods receipt under ${newer.poReference} with vendor ${newer.vendorName} before releasing funds.`,
          ],
        },
      });
    }
  }

  return candidates;
}

export function detectUnusualFinancialActivity(
  invoices: InvoiceRecord[],
  nowMs = Date.now()
): DetectorCandidate[] {
  const candidates: DetectorCandidate[] = [];
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);

  const byVendor = new Map<string, InvoiceRecord[]>();
  for (const inv of invoices) {
    const key = normalizeEntityKey(inv.vendorName);
    const list = byVendor.get(key) ?? [];
    list.push(inv);
    byVendor.set(key, list);
  }

  for (const inv of invoices) {
    if (inv.status === 'paid') continue;

    const vendorKey = normalizeEntityKey(inv.vendorName);
    const peers = (byVendor.get(vendorKey) ?? []).filter((p) => p.id !== inv.id);
    const peerAvg =
      peers.length > 0
        ? peers.reduce((sum, p) => sum + p.amountCents, 0) / peers.length
        : null;

    const isOutlier =
      peerAvg !== null && peerAvg > 0 && inv.amountCents >= peerAvg * 2.5;
    const isHighValueThreshold = inv.amountCents >= 2_500_000; // >= $25,000
    const isPastDueScheduled =
      inv.status === 'scheduled_payout' && inv.dueDate < todayStr;

    if (!isOutlier && !isHighValueThreshold && !isPastDueScheduled) {
      continue;
    }

    let score = 28;
    const reasons: string[] = [];

    if (isOutlier && peerAvg !== null) {
      score += 36;
      const ratio = (inv.amountCents / peerAvg).toFixed(2);
      reasons.push(`Amount is ${ratio}x vendor peer average`);
    }
    if (isHighValueThreshold) {
      score += 24;
      reasons.push('Single invoice exceeds $25,000 dual-control threshold');
    }
    if (isPastDueScheduled) {
      score += 22;
      reasons.push(`Scheduled payout past due date (${inv.dueDate})`);
    }

    const formattedAmount = (inv.amountCents / 100).toLocaleString('en-US', {
      style: 'currency',
      currency: inv.currency,
    });

    candidates.push({
      fingerprint: `fin_anomaly_${inv.id}`,
      domain: 'financial',
      title: `Unusual financial activity: ${inv.invoiceNumber} (${formattedAmount})`,
      summary: `${reasons.join(' · ')} for ${inv.vendorName} on ${inv.poReference}.`,
      baseScore: clampScore(score),
      actionCategory: 'financial_payment',
      actionLabel: 'Authorize High-Risk Payment',
      actionPayload: {
        invoiceId: inv.id,
        vendor: inv.vendorName,
        amountCents: inv.amountCents,
        currency: inv.currency,
        poReference: inv.poReference,
      },
      sourceRecordType: 'invoice',
      sourceRecordId: inv.id,
      correlationKey: vendorKey,
      detectorName: 'UnusualFinancialActivityDetector',
      evidence: {
        summary: reasons.join(' · '),
        metrics: {
          amountCents: inv.amountCents,
          peerCount: peers.length,
          peerAverageCents: peerAvg ? Math.round(peerAvg) : 0,
          isHighValueThreshold,
          isPastDueScheduled,
        },
        relatedRecordIds: [inv.id],
        correlationReasons: [],
        recommendedActions: [
          `Require treasury officer sign-off for ${inv.invoiceNumber} (${formattedAmount}).`,
          `Reconcile ${inv.poReference} line items against contracted unit pricing before disbursement.`,
        ],
      },
    });
  }

  return candidates;
}
