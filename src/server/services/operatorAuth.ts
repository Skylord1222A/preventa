import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { OperatorAuthStatus } from '../../shared/types.js';
import type { PreventaRepository } from '../db/repositories.js';

export interface OperatorSession {
  operatorName: string;
  issuedAt: number;
  expiresAt: number;
}

declare global {
  namespace Express {
    interface Request {
      operatorSession?: OperatorSession;
    }
  }
}

const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32);
const TOKEN_TTL_MS = 12 * 3_600_000;

function getSigningKey(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return EPHEMERAL_SIGNING_KEY;
}

export function hashPasscode(passcode: string, saltHex?: string): {
  hashHex: string;
  saltHex: string;
} {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64);
  return { hashHex: derived.toString('hex'), saltHex: salt };
}

export function verifyPasscodeHash(
  passcode: string,
  expectedHashHex: string,
  saltHex: string
): boolean {
  const { hashHex } = hashPasscode(passcode, saltHex);
  const actualBuf = Buffer.from(hashHex, 'hex');
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function constantTimeStringMatch(a: string, b: string): boolean {
  const bufA = crypto.createHash('sha256').update(a).digest();
  const bufB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signOperatorToken(operatorName: string): string {
  const now = Date.now();
  const payload: OperatorSession = {
    operatorName,
    issuedAt: now,
    expiresAt: now + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifyOperatorToken(token: string): OperatorSession | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as OperatorSession;
    if (
      typeof parsed.operatorName !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export function getEnvAdminPasscode(): string | null {
  const val = process.env.PREVENTA_ADMIN_PASSCODE?.trim();
  return val && val.length > 0 ? val : null;
}

export function getAuthStatus(
  repo: PreventaRepository,
  req: Request
): OperatorAuthStatus {
  const envPasscode = getEnvAdminPasscode();
  const claimedRow = repo.getOperatorAuth();
  const token = extractBearerToken(req);
  const session = token ? verifyOperatorToken(token) : null;

  return {
    configured: Boolean(envPasscode || claimedRow),
    claimed: Boolean(claimedRow),
    envManaged: Boolean(envPasscode),
    authenticated: Boolean(session),
    operatorName: session?.operatorName ?? claimedRow?.operator_name ?? null,
  };
}

export function verifyOperatorCredentials(
  repo: PreventaRepository,
  passcode: string,
  requestedOperatorName?: string
): { valid: boolean; operatorName: string } {
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    const valid = constantTimeStringMatch(passcode, envPasscode);
    return {
      valid,
      operatorName: requestedOperatorName?.trim() || 'Primary Operator',
    };
  }

  const claimedRow = repo.getOperatorAuth();
  if (!claimedRow) {
    return { valid: false, operatorName: '' };
  }

  const valid = verifyPasscodeHash(
    passcode,
    claimedRow.passcode_hash,
    claimedRow.passcode_salt
  );
  return {
    valid,
    operatorName: requestedOperatorName?.trim() || claimedRow.operator_name,
  };
}

export function createRequireOperatorAuth(repo: PreventaRepository) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      const envPasscode = getEnvAdminPasscode();
      const claimed = Boolean(repo.getOperatorAuth());
      res.status(401).json({
        error:
          !envPasscode && !claimed
            ? 'Operator access has not been claimed yet. Claim operator credentials to unlock write and approval actions.'
            : 'Operator authentication required. Unlock your operator session first.',
        code: !envPasscode && !claimed ? 'OPERATOR_CLAIM_REQUIRED' : 'AUTH_REQUIRED',
      });
      return;
    }

    const session = verifyOperatorToken(token);
    if (!session) {
      res.status(401).json({
        error: 'Operator session token is invalid or expired. Please unlock again.',
        code: 'INVALID_SESSION',
      });
      return;
    }

    req.operatorSession = session;
    next();
  };
}
