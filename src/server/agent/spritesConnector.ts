import crypto from 'node:crypto';
import type { SanitizedConnectorStatus } from '../../shared/types.js';

export interface OutboundConnectorConfig {
  mode: 'sprites_gateway' | 'local_loopback';
  connectorUrl: string | null;
  connectorToken: string | null;
  authMode: 'sprite_identity' | 'none';
  spriteAppName: string;
  spriteId: string;
  timeoutMs: number;
}

export interface ConnectorDispatchRequest {
  eventType: 'agent_scan_completed' | 'approved_action_dispatch';
  findingId?: string;
  actionCategory?: string;
  payload: Record<string, string | number | boolean>;
}

export interface ConnectorDispatchResponse {
  mode: 'sprites_gateway' | 'local_loopback';
  delivered: boolean;
  dispatchReference: string;
  retryCount: number;
  message: string;
}

const ALLOWED_GATEWAY_HOSTS = new Set(['api.sprites.dev']);

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^169\.254\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^fc00:/i,
  /^fe80:/i,
];

export function validateSpritesGatewayUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Sprites gateway URL must use https://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Sprites gateway URL must not contain credentials');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Sprites gateway URL must not use a custom port');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !ALLOWED_GATEWAY_HOSTS.has(hostname) ||
    BLOCKED_HOST_PATTERNS.some((pattern) => pattern.test(hostname))
  ) {
    throw new Error(
      `Sprites gateway hostname "${hostname}" is not permitted for outbound dispatch`
    );
  }

  const pathSegments = parsed.pathname.split('/').filter(Boolean);
  if (
    pathSegments.length < 4 ||
    pathSegments[0] !== 'v1' ||
    pathSegments[1] !== 'gateway'
  ) {
    throw new Error('Sprites gateway URL must target /v1/gateway/<provider>/<connection_id>/<path>');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Sprites gateway URL must not contain a query string or fragment');
  }

  return parsed;
}

export function isBackgroundMonitoringEnabled(): boolean {
  const val = process.env.ENABLE_BACKGROUND_AGENT?.trim().toLowerCase();
  if (val === 'false' || val === '0') return false;
  return true;
}

export function loadConnectorConfig(): OutboundConnectorConfig {
  const rawUrl = process.env.SPRITES_CONNECTOR_URL?.trim() ?? '';
  const rawToken = process.env.SPRITES_CONNECTOR_TOKEN?.trim() ?? '';
  const spriteAppName = process.env.SPRITE_APP_NAME?.trim() || 'preventa-sprite';
  const spriteId = process.env.SPRITE_ID?.trim() || 'sprite-ops-01';
  const timeoutParsed = Number.parseInt(
    process.env.OUTBOUND_GATEWAY_TIMEOUT_MS?.trim() || '8000',
    10
  );
  const timeoutMs =
    Number.isFinite(timeoutParsed) && timeoutParsed >= 500 && timeoutParsed <= 30_000
      ? timeoutParsed
      : 8000;

  if (rawUrl.length > 0) {
    const validated = validateSpritesGatewayUrl(rawUrl);
    return {
      mode: 'sprites_gateway',
      connectorUrl: validated.toString(),
      connectorToken: rawToken.length > 0 ? rawToken : null,
      authMode: 'sprite_identity',
      spriteAppName,
      spriteId,
      timeoutMs,
    };
  }

  return {
    mode: 'local_loopback',
    connectorUrl: null,
    connectorToken: null,
    authMode: 'none',
    spriteAppName,
    spriteId,
    timeoutMs,
  };
}

export function getSanitizedConnectorStatus(): SanitizedConnectorStatus {
  const backgroundMonitoringEnabled = isBackgroundMonitoringEnabled();
  try {
    const cfg = loadConnectorConfig();
    const host = cfg.connectorUrl ? new URL(cfg.connectorUrl).host : null;
    return {
      mode: cfg.mode,
      gatewayHost: host,
      tokenConfigured: Boolean(cfg.connectorToken),
      authMode: cfg.authMode,
      spriteAppName: cfg.spriteAppName,
      spriteId: cfg.spriteId,
      timeoutMs: cfg.timeoutMs,
      configError: null,
      backgroundMonitoringEnabled,
    };
  } catch (err) {
    return {
      mode: 'local_loopback',
      gatewayHost: null,
      tokenConfigured: false,
      authMode: 'none',
      spriteAppName: process.env.SPRITE_APP_NAME?.trim() || 'preventa-sprite',
      spriteId: process.env.SPRITE_ID?.trim() || 'sprite-ops-01',
      timeoutMs: 8000,
      configError:
        err instanceof Error ? err.message : 'Invalid SPRITES_CONNECTOR_URL',
      backgroundMonitoringEnabled,
    };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dispatchViaSpritesConnector(
  request: ConnectorDispatchRequest
): Promise<ConnectorDispatchResponse> {
  const cfg = loadConnectorConfig();
  const dispatchReference = `spr_${crypto.randomUUID().slice(0, 12)}`;

  if (cfg.mode === 'local_loopback' || !cfg.connectorUrl) {
    return {
      mode: 'local_loopback',
      delivered: true,
      dispatchReference,
      retryCount: 0,
      message: `Recorded in local Sprite loopback mode (${cfg.spriteAppName}/${cfg.spriteId}); set SPRITES_CONNECTOR_URL to enable live outbound gateway dispatch.`,
    };
  }

  const maxRetries = 2;
  let attempt = 0;
  let lastError: Error | null = null;

  while (attempt <= maxRetries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Sprite-App': cfg.spriteAppName,
        'X-Sprite-Id': cfg.spriteId,
        'X-Dispatch-Ref': dispatchReference,
      };

      const response = await fetch(cfg.connectorUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          source: 'preventa',
          spriteAppName: cfg.spriteAppName,
          spriteId: cfg.spriteId,
          dispatchReference,
          attempt: attempt + 1,
          timestamp: new Date().toISOString(),
          ...request,
        }),
        signal: controller.signal,
        redirect: 'error',
      });

      if (response.ok) {
        return {
          mode: 'sprites_gateway',
          delivered: true,
          dispatchReference,
          retryCount: attempt,
          message: `Dispatched via Fly.io Sprites Connector (${new URL(cfg.connectorUrl).host}).`,
        };
      }

      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        throw new Error(`Sprites Connector rejected request with HTTP ${response.status}`);
      }

      lastError = new Error(`Sprites Connector returned transient HTTP ${response.status}`);
    } catch (err) {
      lastError =
        err instanceof Error ? err : new Error('Outbound Sprites Connector request failed');
      if (
        lastError.message.includes('rejected request with HTTP 4') &&
        !lastError.message.includes('429')
      ) {
        clearTimeout(timer);
        throw lastError;
      }
    } finally {
      clearTimeout(timer);
    }

    if (attempt < maxRetries) {
      await sleep(400 * (attempt + 1));
    }
    attempt += 1;
  }

  throw lastError ?? new Error('Sprites Connector dispatch failed after retries');
}
