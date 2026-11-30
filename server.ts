import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { isBackgroundMonitoringEnabled } from './src/server/agent/spritesConnector.js';
import { runAgentScanCycle } from './src/server/agent/spriteWorker.js';
import { closeDatabase, getDatabase } from './src/server/db/connection.js';
import { runMigrations } from './src/server/db/migrations.js';
import { PreventaRepository } from './src/server/db/repositories.js';
import { seedInitialDataIfEmpty } from './src/server/db/seed.js';
import { createApiRouter } from './src/server/routes/api.js';

dotenv.config();

async function startServer(): Promise<void> {
  const db = getDatabase();
  runMigrations(db);
  const repo = new PreventaRepository(db);
  const seeded = seedInitialDataIfEmpty(repo);

  if (seeded || repo.listFindings().length === 0 || repo.countInvestigations() === 0) {
    await runAgentScanCycle(repo, 'sprite_worker');
  }

  const app = express();
  app.disable('x-powered-by');

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({
        error: 'Malformed JSON request body.',
        code: 'INVALID_JSON',
      });
      return;
    }
    next(err);
  });

  app.use('/api', createApiRouter(repo));

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'API endpoint not found.',
      code: 'API_ROUTE_NOT_FOUND',
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const defaultPort = isProd ? 8080 : 3000;
  const port =
    Number.parseInt(process.env.PORT?.trim() || String(defaultPort), 10) || defaultPort;

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  let backgroundTimer: NodeJS.Timeout | null = null;
  if (isBackgroundMonitoringEnabled()) {
    const parsedInterval = Number.parseInt(
      process.env.SPRITE_AGENT_INTERVAL_MS?.trim() || '60000',
      10
    );
    const intervalMs =
      Number.isFinite(parsedInterval) && parsedInterval >= 10_000
        ? parsedInterval
        : 60_000;

    backgroundTimer = setInterval(() => {
      void runAgentScanCycle(repo, 'scheduled_loop').catch((err) => {
        console.error('[PREVENTA Background Agent] Cycle error:', err);
      });
    }, intervalMs);
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`[PREVENTA] Server listening on http://0.0.0.0:${port}`);
  });

  const shutdown = (): void => {
    if (backgroundTimer) {
      clearInterval(backgroundTimer);
    }
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[PREVENTA] Fatal startup error:', err);
  process.exit(1);
});
