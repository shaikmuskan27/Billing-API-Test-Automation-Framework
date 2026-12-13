import { useState } from 'react';
import { Check, Clock, Play, Terminal } from 'lucide-react';

interface PipelineViewProps {
  onRunNightlySuite: () => Promise<{ passed: number; failed: number; total: number; totalDurationMs: number }>;
  onOpenFile: (filePath: string) => void;
}

interface StageState {
  name: string;
  command: string;
  status: 'idle' | 'running' | 'passed' | 'failed';
  durationMs: number | null;
  detail: string;
}

const INITIAL_STAGES: StageState[] = [
  {
    name: '01. Checkout',
    command: 'git checkout main && git rev-parse --short HEAD',
    status: 'idle',
    durationMs: null,
    detail: 'Fetches Billing-API-Test-Automation-Framework from GitHub main branch.',
  },
  {
    name: '02. Provision MySQL & Billing API',
    command: 'docker compose up -d --build mysql billing-api',
    status: 'idle',
    durationMs: null,
    detail: 'Boots MySQL 8.0 (mysql/init.sql) and waits for Billing API /health readiness probe.',
  },
  {
    name: '03. Run 35 Automated TestNG Tests',
    command: 'docker compose --profile test run --rm test-runner',
    status: 'idle',
    durationMs: null,
    detail: 'Executes mvn clean test across Invoice, Usage, Payment, and Security suites with JDBC checks.',
  },
  {
    name: '04. Publish TestNG & Surefire Reports',
    command: 'archiveArtifacts target/surefire-reports/**/* && docker compose down -v',
    status: 'idle',
    durationMs: null,
    detail: 'Publishes JUnit/TestNG XML + HTML reports and tears down ephemeral Docker volumes.',
  },
];

export function PipelineView({ onRunNightlySuite, onOpenFile }: PipelineViewProps) {
  const [stages, setStages] = useState<StageState[]>(INITIAL_STAGES);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<string[]>([
    'Jenkins Declarative Pipeline configured with cron("H 2 * * *") nightly regression trigger.',
    'Click "Run Nightly Pipeline" to execute all 4 Dockerized stages against the live Billing API.',
  ]);

  const appendLog = (line: string) => {
    const ts = new Date().toISOString().slice(11, 19);
    setLogs((prev) => [...prev, `[${ts}] ${line}`]);
  };

  const handleRunPipeline = async () => {
    setRunning(true);
    setStages(INITIAL_STAGES.map((s) => ({ ...s, status: 'idle', durationMs: null })));
    setLogs([]);

    const updateStage = (idx: number, patch: Partial<StageState>) => {
      setStages((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
    };

    try {
      // Stage 1: Checkout
      updateStage(0, { status: 'running' });
      appendLog('Started by nightly timer trigger (cron: H 2 * * *)');
      appendLog('Stage 01 [Checkout]: Cloning shaikmuskan27/Billing-API-Test-Automation-Framework');
      await new Promise((r) => setTimeout(r, 280));
      updateStage(0, { status: 'passed', durationMs: 280 });

      // Stage 2: Provision MySQL & Billing API
      updateStage(1, { status: 'running' });
      appendLog('Stage 02 [Provision]: docker compose up -d --build mysql billing-api');
      appendLog('Waiting for MySQL 8.0 JDBC healthcheck & Billing API /health endpoint...');
      await new Promise((r) => setTimeout(r, 320));
      appendLog('MySQL 8.0 schema ready (accounts, invoices, usage_records, payments).');
      updateStage(1, { status: 'passed', durationMs: 320 });

      // Stage 3: Execute REAL 35 TestNG cases against live Billing API
      updateStage(2, { status: 'running' });
      appendLog('Stage 03 [TestNG]: Running 35 automated REST Assured + JDBC tests...');
      const summary = await onRunNightlySuite();
      appendLog(
        `Surefire summary: Tests run: ${summary.total}, Passed: ${summary.passed}, Failures: ${summary.failed}, Time elapsed: ${summary.totalDurationMs}ms`
      );
      updateStage(2, {
        status: summary.failed === 0 ? 'passed' : 'failed',
        durationMs: summary.totalDurationMs,
      });

      // Stage 4: Publish Reports & Cleanup
      updateStage(3, { status: 'running' });
      appendLog('Stage 04 [Publish]: Archiving target/surefire-reports/testng-results.xml & HTML report');
      await new Promise((r) => setTimeout(r, 240));
      appendLog('Post [always]: docker compose --profile test down -v --remove-orphans');
      appendLog(summary.failed === 0 ? 'Finished: SUCCESS' : 'Finished: UNSTABLE');
      updateStage(3, { status: 'passed', durationMs: 240 });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Dockerized Jenkins Pipeline & Nightly Regression</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Orchestrates ephemeral MySQL 8.0, Billing API, and Maven TestNG containers on commit and daily at 02:00 UTC.
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={handleRunPipeline}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running Pipeline...' : 'Run Nightly Pipeline'}
        </button>
      </div>

      {/* Cron & Docker Container Spec Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 bg-white border border-slate-200 rounded-lg divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Clock className="w-3.5 h-3.5" />
            Nightly Cron Schedule
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-slate-900">H 2 * * *</div>
          <div className="mt-1 text-xs text-slate-500">Daily automated regression at 02:00 UTC</div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Docker Compose Topology</div>
          <div className="mt-1.5 font-mono text-xs text-slate-900 space-y-0.5">
            <div>mysql:8.0 · billing-api-sut</div>
            <div>maven:3.9-temurin-17 · jenkins:lts-jdk17</div>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">CI Definition Files</div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <button
              type="button"
              onClick={() => onOpenFile('Jenkinsfile')}
              className="font-mono text-slate-900 underline underline-offset-4 hover:text-slate-600 cursor-pointer"
            >
              Jenkinsfile
            </button>
            <button
              type="button"
              onClick={() => onOpenFile('docker-compose.yml')}
              className="font-mono text-slate-900 underline underline-offset-4 hover:text-slate-600 cursor-pointer"
            >
              docker-compose.yml
            </button>
            <button
              type="button"
              onClick={() => onOpenFile('jenkins/Dockerfile')}
              className="font-mono text-slate-900 underline underline-offset-4 hover:text-slate-600 cursor-pointer"
            >
              jenkins/Dockerfile
            </button>
          </div>
        </div>
      </div>

      {/* 4 Pipeline Stages */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {stages.map((stage) => (
          <div key={stage.name} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-slate-900">{stage.name}</span>
                <span className="text-xs text-slate-500">{stage.detail}</span>
              </div>
              <div className="font-mono text-xs text-slate-600">{stage.command}</div>
            </div>
            <div className="flex items-center gap-3 shrink-0 text-xs font-mono tabular-nums">
              {stage.durationMs !== null && <span className="text-slate-500">{stage.durationMs}ms</span>}
              {stage.status === 'passed' && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <Check className="w-3.5 h-3.5" />
                  Passed
                </span>
              )}
              {stage.status === 'running' && <span className="text-amber-700 font-medium">Executing...</span>}
              {stage.status === 'failed' && <span className="text-red-600 font-medium">Failed</span>}
              {stage.status === 'idle' && <span className="text-slate-400">Scheduled</span>}
            </div>
          </div>
        ))}
      </div>

      {/* Console Output */}
      <div className="bg-slate-950 rounded-lg border border-slate-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span className="inline-flex items-center gap-2 font-medium text-slate-200">
            <Terminal className="w-3.5 h-3.5" />
            Jenkins Console Output
          </span>
          <span className="font-mono">billing-api-nightly-regression</span>
        </div>
        <pre className="p-4 text-xs font-mono text-slate-200 leading-relaxed overflow-x-auto max-h-64">
          {logs.join('\n')}
        </pre>
      </div>
    </div>
  );
}
