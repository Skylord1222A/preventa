import type {
  ActionCategory,
  ActionExecutionResult,
  RiskFinding,
} from '../../shared/types.js';
import { dispatchViaSpritesConnector } from '../agent/spritesConnector.js';
import type { PreventaRepository } from '../db/repositories.js';

const PROTECTED_ACTION_CATEGORIES: ReadonlySet<ActionCategory> = new Set([
  'financial_payment',
  'financial_transfer',
  'financial_payout',
  'destructive_delete',
  'destructive_revoke',
  'destructive_state_change',
]);

export function isProtectedAction(category: ActionCategory): boolean {
  return PROTECTED_ACTION_CATEGORIES.has(category);
}

export class ActionGuardError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly errorCode:
      | 'NOT_FOUND'
      | 'APPROVAL_REQUIRED'
      | 'ACTION_REJECTED'
      | 'ALREADY_EXECUTED'
      | 'CONNECTOR_ERROR',
    message: string,
    public readonly finding?: RiskFinding
  ) {
    super(message);
    this.name = 'ActionGuardError';
  }
}

export async function executeProtectedAction(
  repo: PreventaRepository,
  input: {
    findingId: string;
    actor: string;
    justification?: string;
  }
): Promise<ActionExecutionResult> {
  const finding = repo.getFindingById(input.findingId);
  if (!finding) {
    throw new ActionGuardError(404, 'NOT_FOUND', `Finding ${input.findingId} not found.`);
  }

  if (finding.executedAt) {
    throw new ActionGuardError(
      409,
      'ALREADY_EXECUTED',
      `Protected action for ${finding.id} was already executed at ${finding.executedAt}.`,
      finding
    );
  }

  const protectedCategory = isProtectedAction(finding.actionCategory);

  if (protectedCategory && finding.status === 'rejected') {
    repo.insertAuditLog({
      findingId: finding.id,
      eventType: 'protected_action_blocked',
      actor: input.actor,
      previousStatus: finding.status,
      newStatus: finding.status,
      details: {
        reason: 'ACTION_REJECTED',
        actionCategory: finding.actionCategory,
        score: finding.score,
      },
    });

    throw new ActionGuardError(
      403,
      'ACTION_REJECTED',
      `Execution blocked by PREVENTA Action Guard: finding ${finding.id} (${finding.actionCategory}) was explicitly rejected by ${finding.actorDecisionBy ?? 'reviewer'}.`,
      finding
    );
  }

  if (protectedCategory && finding.status !== 'approved') {
    repo.insertAuditLog({
      findingId: finding.id,
      eventType: 'protected_action_blocked',
      actor: input.actor,
      previousStatus: finding.status,
      newStatus: finding.status,
      details: {
        reason: 'APPROVAL_REQUIRED',
        actionCategory: finding.actionCategory,
        score: finding.score,
      },
    });

    throw new ActionGuardError(
      403,
      'APPROVAL_REQUIRED',
      `Execution blocked by PREVENTA Action Guard: "${finding.actionCategory}" requires explicit approval before execution (current status: "${finding.status}").`,
      finding
    );
  }

  // Advisory reviews also require explicit acknowledgement if still pending
  if (!protectedCategory && finding.status === 'rejected') {
    throw new ActionGuardError(
      403,
      'ACTION_REJECTED',
      `Action blocked: finding ${finding.id} was rejected.`,
      finding
    );
  }

  let connectorResponse;
  try {
    connectorResponse = await dispatchViaSpritesConnector({
      eventType: 'approved_action_dispatch',
      findingId: finding.id,
      actionCategory: finding.actionCategory,
      payload: {
        ...finding.actionPayload,
        approvedBy: finding.actorDecisionBy ?? input.actor,
        score: finding.score,
        severity: finding.severity,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Outbound Sprites Connector dispatch failed';
    throw new ActionGuardError(502, 'CONNECTOR_ERROR', message, finding);
  }

  const updated = repo.markFindingExecuted({
    findingId: finding.id,
    actor: input.actor,
    dispatchReference: connectorResponse.dispatchReference,
    connectorMode: connectorResponse.mode,
    justification: input.justification,
  });

  return {
    executed: true,
    findingId: updated.id,
    actionCategory: updated.actionCategory,
    statusAtCheck: updated.status,
    connectorMode: connectorResponse.mode,
    dispatchReference: connectorResponse.dispatchReference,
    executedAt: updated.executedAt ?? new Date().toISOString(),
    message: connectorResponse.message,
  };
}
