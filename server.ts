import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createBillingApiRouter } from './server/billingApiRouter.ts';
import { billingDb } from './server/billingDb.ts';
import { listTestCases, runAllTestCases, runSingleTestCase, type TestSuiteCategory } from './server/testSuite.ts';
import { buildDirectoryZip, listRepositoryFiles } from './server/zipBuilder.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const REPO_ROOT = path.resolve(__dirname, 'billing-api-test-framework');

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '256kb' }));

  // Malformed JSON handler so TC-INV-09 receives the exact Billing API error contract
  app.use((err: Error, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: 'MALFORMED_PAYLOAD',
        message: 'Request body contains invalid JSON syntax.',
      });
      return;
    }
    next(err);
  });

  // 1. Live Billing REST API (System Under Test)
  app.use('/billing/v1', createBillingApiRouter());

  // 2. Test Runner & MySQL State Inspection API
  const selfBillingBaseUrl = `http://127.0.0.1:${PORT}/billing/v1`;

  app.get('/api/tests/list', (_req, res) => {
    res.json({
      total: 35,
      tests: listTestCases(),
    });
  });

  app.post('/api/tests/run', async (req, res) => {
    const category = req.body?.category as TestSuiteCategory | undefined;
    const resetBeforeRun = Boolean(req.body?.resetBeforeRun);
    if (resetBeforeRun) {
      billingDb.reset();
    }
    const start = performance.now();
    const results = await runAllTestCases(selfBillingBaseUrl, category);
    const totalDurationMs = Math.max(1, Math.round(performance.now() - start));
    const passedCount = results.filter((r) => r.passed).length;
    res.json({
      total: results.length,
      passed: passedCount,
      failed: results.length - passedCount,
      totalDurationMs,
      executedAt: new Date().toISOString(),
      results,
      dbSnapshot: billingDb.snapshot(),
    });
  });

  app.post('/api/tests/run/:id', async (req, res) => {
    try {
      const result = await runSingleTestCase(String(req.params.id), selfBillingBaseUrl);
      res.json({
        result,
        dbSnapshot: billingDb.snapshot(),
      });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Test not found' });
    }
  });

  app.get('/api/db/state', (_req, res) => {
    res.json(billingDb.snapshot());
  });

  app.post('/api/db/reset', (_req, res) => {
    billingDb.reset();
    res.json({ status: 'reset', dbSnapshot: billingDb.snapshot() });
  });

  // 3. Java/TestNG/Docker/Jenkins Repository Browser & ZIP Exporter
  app.get('/api/repo/tree', (_req, res) => {
    if (!fs.existsSync(REPO_ROOT)) {
      res.status(404).json({ error: 'Repository directory not found' });
      return;
    }
    const files = listRepositoryFiles(REPO_ROOT);
    res.json({
      repositoryName: 'Billing-API-Test-Automation-Framework',
      targetRemote: 'https://github.com/shaikmuskan27/Billing-API-Test-Automation-Framework.git',
      totalFiles: files.length,
      files,
    });
  });

  app.get('/api/repo/file', (req, res) => {
    const relPath = String(req.query.path || '');
    if (!relPath || relPath.includes('..') || path.isAbsolute(relPath)) {
      res.status(400).json({ error: 'Invalid file path' });
      return;
    }
    const resolved = path.resolve(REPO_ROOT, relPath);
    if (!resolved.startsWith(REPO_ROOT + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const content = fs.readFileSync(resolved, 'utf8');
    res.json({
      path: relPath,
      content,
      lines: content.split('\n').length,
      size: Buffer.byteLength(content, 'utf8'),
    });
  });

  app.get('/api/repo/download.zip', (_req, res) => {
    if (!fs.existsSync(REPO_ROOT)) {
      res.status(404).json({ error: 'Repository directory not found' });
      return;
    }
    const zipBuffer = buildDirectoryZip(REPO_ROOT);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Billing-API-Test-Automation-Framework.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  });

  // Vite middleware for dev or static dist for production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Billing API Test Automation Workbench listening on http://localhost:${PORT}`);
  });
}

startServer();
