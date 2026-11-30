import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { PreventaRepository } from '../src/server/db/repositories.js';
import {
  getGitHubMonitorStatus,
  pollGitHubRepositoryMonitor,
} from '../src/server/agent/githubMonitor.js';
import {
  dispatchViaSpritesConnector,
  getSanitizedConnectorStatus,
  loadConnectorConfig,
} from '../src/server/agent/spritesConnector.js';

const ENV_KEYS = [
  'SPRITES_CONNECTOR_URL',
  'SPRITES_CONNECTOR_TOKEN',
  'GITHUB_REPO',
  'GITHUB_GATEWAY_URL',
  'GITHUB_TOKEN',
] as const;

const originalEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = globalThis.fetch;

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = originalEnv.get(key);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  globalThis.fetch = originalFetch;
});

describe('Sprites gateway integration', () => {
  it('accepts the official gateway without a connector token and rejects unsafe hosts', () => {
    process.env.SPRITES_CONNECTOR_URL =
      'https://api.sprites.dev/v1/gateway/custom_api/conn_test/events';
    delete process.env.SPRITES_CONNECTOR_TOKEN;

    const config = loadConnectorConfig();
    assert.equal(config.mode, 'sprites_gateway');
    assert.equal(config.authMode, 'sprite_identity');
    assert.equal(config.connectorToken, null);
    assert.equal(getSanitizedConnectorStatus().authMode, 'sprite_identity');

    process.env.SPRITES_CONNECTOR_URL = 'http://127.0.0.1:8080/v1/gateway/custom_api/conn_test/events';
    assert.throws(() => loadConnectorConfig(), /https/);

    process.env.SPRITES_CONNECTOR_URL = 'https://example.com/v1/gateway/custom_api/conn_test/events';
    assert.throws(() => loadConnectorConfig(), /not permitted/);
  });

  it('dispatches through the gateway without an Authorization header', async () => {
    process.env.SPRITES_CONNECTOR_URL =
      'https://api.sprites.dev/v1/gateway/custom_api/conn_test/events';
    process.env.SPRITES_CONNECTOR_TOKEN = 'must-not-be-sent';

    let capturedInit: RequestInit | undefined;
    globalThis.fetch = async (_input, init) => {
      capturedInit = init;
      return new Response(null, { status: 200 });
    };

    const result = await dispatchViaSpritesConnector({
      eventType: 'agent_scan_completed',
      payload: { itemsScanned: 1 },
    });

    assert.equal(result.delivered, true);
    assert.equal(result.mode, 'sprites_gateway');
    const headers = capturedInit?.headers as Record<string, string>;
    assert.equal(headers.Authorization, undefined);
  });

  it('routes GitHub monitoring through the gateway without a raw token', async () => {
    process.env.GITHUB_REPO = 'acme/widgets';
    process.env.GITHUB_GATEWAY_URL =
      'https://api.sprites.dev/v1/gateway/github/conn_github_test';
    delete process.env.GITHUB_TOKEN;

    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes('/actions/runs')) {
        return new Response(JSON.stringify({ workflow_runs: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const repoStore = {
      listTechEvents: () => [],
      insertTechEvent: () => undefined,
    } as unknown as PreventaRepository;

    const status = await pollGitHubRepositoryMonitor(repoStore);
    assert.equal(status.status, 'ok');
    assert.equal(status.gatewayConfigured, true);
    assert.equal(status.tokenConfigured, false);
    assert.equal(calls.length, 2);

    for (const call of calls) {
      assert.match(
        call.url,
        /^https:\/\/api\.sprites\.dev\/v1\/gateway\/github\/conn_github_test\/repos\/acme\/widgets\//
      );
      const headers = call.init?.headers as Record<string, string>;
      assert.equal(headers.Authorization, undefined);
    }
  });

  it('reports an invalid GitHub gateway provider as a configuration error', () => {
    process.env.GITHUB_REPO = 'acme/widgets';
    process.env.GITHUB_GATEWAY_URL =
      'https://api.sprites.dev/v1/gateway/custom_api/conn_test';

    const status = getGitHubMonitorStatus();
    assert.equal(status.status, 'error');
    assert.match(status.summary, /GitHub connector base URL/);
  });
});
