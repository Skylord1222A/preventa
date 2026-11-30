import type { GitHubMonitorStatus } from '../../shared/types.js';
import type { PreventaRepository } from '../db/repositories.js';

const REPO_SLUG_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

let lastMonitorState: GitHubMonitorStatus = {
  configured: false,
  repo: null,
  tokenConfigured: false,
  lastCheckedAt: null,
  status: 'unconfigured',
  summary: 'Set GITHUB_REPO (owner/repo) to enable live CI build & dependency monitoring.',
};

interface GitHubWorkflowRun {
  id: number;
  name: string;
  conclusion: string | null;
  status: string;
  html_url: string;
  updated_at: string;
}

interface GitHubCommitItem {
  sha: string;
  commit: {
    message: string;
    author: { date: string };
  };
}

export function getGitHubMonitorStatus(): GitHubMonitorStatus {
  const repo = process.env.GITHUB_REPO?.trim() ?? '';
  const tokenConfigured = Boolean(process.env.GITHUB_TOKEN?.trim());

  if (!repo) {
    return {
      configured: false,
      repo: null,
      tokenConfigured,
      lastCheckedAt: lastMonitorState.lastCheckedAt,
      status: 'unconfigured',
      summary:
        'Set GITHUB_REPO (owner/repo) in server environment to poll live GitHub Actions builds and dependency changes.',
    };
  }

  return {
    ...lastMonitorState,
    configured: true,
    repo,
    tokenConfigured,
  };
}

export async function pollGitHubRepositoryMonitor(
  repoStore: PreventaRepository
): Promise<GitHubMonitorStatus> {
  const repoSlug = process.env.GITHUB_REPO?.trim() ?? '';
  const token = process.env.GITHUB_TOKEN?.trim() ?? '';

  if (!repoSlug) {
    lastMonitorState = getGitHubMonitorStatus();
    return lastMonitorState;
  }

  if (!REPO_SLUG_PATTERN.test(repoSlug)) {
    lastMonitorState = {
      configured: true,
      repo: repoSlug,
      tokenConfigured: Boolean(token),
      lastCheckedAt: new Date().toISOString(),
      status: 'error',
      summary: 'Invalid GITHUB_REPO format; expected owner/repo.',
    };
    return lastMonitorState;
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'PREVENTA-TechGuard',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const existingEvents = repoStore.listTechEvents();
    const existingSignatures = new Set(
      existingEvents.map((evt) => `${evt.endpoint}::${evt.summary}`)
    );

    const [runsRes, commitsRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repoSlug}/actions/runs?per_page=5`, {
        headers,
        signal: controller.signal,
      }),
      fetch(
        `https://api.github.com/repos/${repoSlug}/commits?path=package.json&per_page=3`,
        {
          headers,
          signal: controller.signal,
        }
      ),
    ]);

    if (!runsRes.ok) {
      throw new Error(`GitHub Actions API returned HTTP ${runsRes.status}`);
    }

    const runsData = (await runsRes.json()) as {
      workflow_runs?: GitHubWorkflowRun[];
    };
    const runs = runsData.workflow_runs ?? [];

    let ingestedCount = 0;

    for (const run of runs) {
      if (run.conclusion === 'failure' || run.conclusion === 'timed_out') {
        const endpoint = `github:${repoSlug}/actions/runs/${run.id}`;
        const summary = `Workflow "${run.name}" ended with ${run.conclusion} at ${run.updated_at}`;
        if (!existingSignatures.has(`${endpoint}::${summary}`)) {
          repoStore.insertTechEvent({
            serviceName: repoSlug,
            eventType: 'build_failure',
            errorRatePct: 100,
            latencyMs: 0,
            httpStatus: 500,
            lastConfigSyncAt: run.updated_at,
            endpoint,
            summary,
          });
          ingestedCount += 1;
        }
      }
    }

    if (commitsRes.ok) {
      const commits = (await commitsRes.json()) as GitHubCommitItem[];
      for (const item of commits.slice(0, 1)) {
        const shortSha = item.sha.slice(0, 7);
        const endpoint = `github:${repoSlug}/commit/${shortSha}`;
        const firstLine = item.commit.message.split('\n')[0].slice(0, 140);
        const summary = `package.json updated in ${shortSha}: ${firstLine}`;
        if (!existingSignatures.has(`${endpoint}::${summary}`)) {
          repoStore.insertTechEvent({
            serviceName: repoSlug,
            eventType: 'dependency_change',
            errorRatePct: 0,
            latencyMs: 0,
            httpStatus: 200,
            lastConfigSyncAt: item.commit.author.date,
            endpoint,
            summary,
          });
          ingestedCount += 1;
        }
      }
    }

    lastMonitorState = {
      configured: true,
      repo: repoSlug,
      tokenConfigured: Boolean(token),
      lastCheckedAt: new Date().toISOString(),
      status: 'ok',
      summary: `Polled ${runs.length} workflow run(s) on ${repoSlug}; ingested ${ingestedCount} new event(s).`,
    };
    return lastMonitorState;
  } catch (err) {
    lastMonitorState = {
      configured: true,
      repo: repoSlug,
      tokenConfigured: Boolean(token),
      lastCheckedAt: new Date().toISOString(),
      status: 'error',
      summary: err instanceof Error ? err.message : 'GitHub monitor request failed',
    };
    return lastMonitorState;
  } finally {
    clearTimeout(timer);
  }
}
