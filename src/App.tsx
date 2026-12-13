import { useCallback, useEffect, useState } from 'react';
import { Database, FolderGit2, ListChecks, Play, Workflow } from 'lucide-react';
import { DatabaseView } from './components/DatabaseView';
import { PipelineView } from './components/PipelineView';
import { RepositoryView } from './components/RepositoryView';
import { TestRunnerView } from './components/TestRunnerView';
import type { DbSnapshot, RepoFileEntry, TestCaseMeta, TestExecutionResult, TestSuiteCategory } from './types';

type ActiveSection = 'tests' | 'database' | 'pipeline' | 'repository';

const NAV_ITEMS: Array<{ id: ActiveSection; label: string; icon: typeof ListChecks }> = [
  { id: 'tests', label: 'Test Suite', icon: ListChecks },
  { id: 'database', label: 'MySQL JDBC State', icon: Database },
  { id: 'pipeline', label: 'Jenkins & Docker CI', icon: Workflow },
  { id: 'repository', label: 'Repository & Push', icon: FolderGit2 },
];

export default function App() {
  const [section, setSection] = useState<ActiveSection>('tests');
  const [tests, setTests] = useState<TestCaseMeta[]>([]);
  const [results, setResults] = useState<Record<string, TestExecutionResult>>({});
  const [dbSnapshot, setDbSnapshot] = useState<DbSnapshot | null>(null);
  const [repoFiles, setRepoFiles] = useState<RepoFileEntry[]>([]);
  const [targetRemote, setTargetRemote] = useState(
    'https://github.com/shaikmuskan27/Billing-API-Test-Automation-Framework.git'
  );
  const [selectedRepoFile, setSelectedRepoFile] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [isRunningSuite, setIsRunningSuite] = useState(false);
  const [lastRunDurationMs, setLastRunDurationMs] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchDbState = useCallback(async () => {
    const res = await fetch('/api/db/state');
    if (res.ok) {
      setDbSnapshot(await res.json());
    }
  }, []);

  useEffect(() => {
    Promise.all([
      fetch('/api/tests/list').then((r) => r.json()),
      fetch('/api/db/state').then((r) => r.json()),
      fetch('/api/repo/tree').then((r) => r.json()),
    ])
      .then(([testData, dbData, repoData]) => {
        setTests(testData.tests || []);
        setDbSnapshot(dbData);
        setRepoFiles(repoData.files || []);
        if (repoData.targetRemote) {
          setTargetRemote(repoData.targetRemote);
        }
      })
      .catch(() => {
        setLoadError('Unable to reach the local Billing API workbench server.');
      });
  }, []);

  const runSuite = useCallback(async (category?: TestSuiteCategory) => {
    setIsRunningSuite(true);
    try {
      const res = await fetch('/api/tests/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          resetBeforeRun: !category,
        }),
      });
      const data = await res.json();
      setResults((prev) => {
        const next = category ? { ...prev } : {};
        for (const item of data.results as TestExecutionResult[]) {
          next[item.id] = item;
        }
        return next;
      });
      setLastRunDurationMs(data.totalDurationMs);
      if (data.dbSnapshot) {
        setDbSnapshot(data.dbSnapshot);
      }
      return {
        passed: data.passed as number,
        failed: data.failed as number,
        total: data.total as number,
        totalDurationMs: data.totalDurationMs as number,
      };
    } finally {
      setIsRunningSuite(false);
    }
  }, []);

  const runSingle = useCallback(async (id: string) => {
    setRunningId(id);
    try {
      const res = await fetch(`/api/tests/run/${encodeURIComponent(id)}`, { method: 'POST' });
      const data = await res.json();
      if (data.result) {
        setResults((prev) => ({ ...prev, [id]: data.result }));
      }
      if (data.dbSnapshot) {
        setDbSnapshot(data.dbSnapshot);
      }
    } finally {
      setRunningId(null);
    }
  }, []);

  const resetDb = useCallback(async () => {
    const res = await fetch('/api/db/reset', { method: 'POST' });
    const data = await res.json();
    if (data.dbSnapshot) {
      setDbSnapshot(data.dbSnapshot);
    }
    setResults({});
    setLastRunDurationMs(null);
  }, []);

  const openRepoFile = useCallback((filePath: string) => {
    setSelectedRepoFile(filePath);
    setSection('repository');
  }, []);

  const openJavaTestClass = useCallback(
    (suiteClass: string) => {
      openRepoFile(`src/test/java/com/billing/automation/tests/${suiteClass}.java`);
    },
    [openRepoFile]
  );

  const sectionLabel = NAV_ITEMS.find((n) => n.id === section)?.label || 'Test Suite';

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Left Sidebar Navigation */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-r border-slate-200">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <span className="text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Billing API Automation
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary Workspace Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.id === 'tests' && (
                  <span className={`font-mono tabular-nums text-[11px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                    {tests.length || 35}
                  </span>
                )}
                {item.id === 'repository' && (
                  <span className={`font-mono tabular-nums text-[11px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                    {repoFiles.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-[11px] text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">Framework Stack</div>
          <div>Java 17 · TestNG · REST Assured</div>
          <div>MySQL JDBC · Docker · Jenkins</div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left — Primary Action Right */}
        <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
            <span className="font-semibold text-slate-900 whitespace-nowrap shrink-0">
              Billing API Framework
            </span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-700 font-medium truncate">{sectionLabel}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={isRunningSuite}
              onClick={() => {
                setSection('tests');
                runSuite();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {isRunningSuite ? 'Running 35 Tests...' : 'Run All 35 Tests'}
            </button>
          </div>
        </header>

        {/* Mobile Nav Bar */}
        <div className="lg:hidden px-4 py-2 bg-white border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {loadError ? (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700">{loadError}</div>
          ) : (
            <>
              {section === 'tests' && (
                <TestRunnerView
                  tests={tests}
                  results={results}
                  runningId={runningId}
                  isRunningSuite={isRunningSuite}
                  lastRunDurationMs={lastRunDurationMs}
                  onRunSingle={runSingle}
                  onRunCategory={(cat) => runSuite(cat)}
                  onResetDb={resetDb}
                  onInspectJavaFile={openJavaTestClass}
                />
              )}
              {section === 'database' && (
                <DatabaseView snapshot={dbSnapshot} onRefresh={fetchDbState} onReset={resetDb} />
              )}
              {section === 'pipeline' && (
                <PipelineView onRunNightlySuite={() => runSuite()} onOpenFile={openRepoFile} />
              )}
              {section === 'repository' && (
                <RepositoryView
                  files={repoFiles}
                  targetRemote={targetRemote}
                  initialFilePath={selectedRepoFile}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
