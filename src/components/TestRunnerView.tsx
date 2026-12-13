import { useMemo, useState } from 'react';
import { Check, Code2, Play, RotateCcw, Search, X } from 'lucide-react';
import type { TestCaseMeta, TestExecutionResult, TestSuiteCategory } from '../types';

interface TestRunnerViewProps {
  tests: TestCaseMeta[];
  results: Record<string, TestExecutionResult>;
  runningId: string | null;
  isRunningSuite: boolean;
  lastRunDurationMs: number | null;
  onRunSingle: (id: string) => void;
  onRunCategory: (category?: TestSuiteCategory) => void;
  onResetDb: () => void;
  onInspectJavaFile: (suiteClass: string) => void;
}

const CATEGORIES: Array<{ label: string; value: 'All' | TestSuiteCategory }> = [
  { label: 'All Suites', value: 'All' },
  { label: 'Invoices', value: 'Invoices' },
  { label: 'Usage', value: 'Usage' },
  { label: 'Payments', value: 'Payments' },
  { label: 'Security', value: 'Security' },
];

export function TestRunnerView({
  tests,
  results,
  runningId,
  isRunningSuite,
  lastRunDurationMs,
  onRunSingle,
  onRunCategory,
  onResetDb,
  onInspectJavaFile,
}: TestRunnerViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | TestSuiteCategory>('All');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('TC-INV-01');

  const filteredTests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tests.filter((t) => {
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.id.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.methodName.toLowerCase().includes(q) ||
        t.endpoint.toLowerCase().includes(q) ||
        t.type.toLowerCase().includes(q)
      );
    });
  }, [tests, categoryFilter, query]);

  const counts = useMemo(() => {
    const resultList = Object.values(results);
    const passed = resultList.filter((r) => r.passed).length;
    const failed = resultList.filter((r) => !r.passed).length;
    return {
      total: tests.length,
      executed: resultList.length,
      passed,
      failed,
    };
  }, [tests.length, results]);

  const selectedTest = tests.find((t) => t.id === selectedId) || filteredTests[0] || tests[0];
  const selectedResult = selectedTest ? results[selectedTest.id] : undefined;

  return (
    <div className="space-y-6">
      {/* Flat 4-column metric bar separated by hairline dividers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Total Automated Cases</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">{counts.total}</span>
            <span className="text-xs text-slate-500">4 TestNG classes</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Passed Assertions</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums">{counts.passed}</span>
            <span className="text-xs text-slate-500">
              {counts.executed > 0 ? `${Math.round((counts.passed / counts.executed) * 100)}% pass rate` : 'Ready to execute'}
            </span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Failed Cases</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-2xl font-semibold font-mono tabular-nums ${counts.failed > 0 ? 'text-red-600' : 'text-slate-900'}`}>
              {counts.failed}
            </span>
            <span className="text-xs text-slate-500">HTTP + JDBC checks</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Last Suite Duration</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {lastRunDurationMs !== null ? `${lastRunDurationMs}ms` : '—'}
            </span>
            <span className="text-xs text-slate-500">Live local Billing API</span>
          </div>
        </div>
      </div>

      {/* Filter & toolbar row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {CATEGORIES.map((cat) => {
            const catCount = cat.value === 'All' ? tests.length : tests.filter((t) => t.category === cat.value).length;
            const active = categoryFilter === cat.value;
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() => setCategoryFilter(cat.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat.label} <span className="font-mono tabular-nums text-slate-400 ml-1">{catCount}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 md:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by ID, endpoint, or method..."
              aria-label="Filter test cases"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
            />
          </div>
          {categoryFilter !== 'All' && (
            <button
              type="button"
              disabled={isRunningSuite}
              onClick={() => onRunCategory(categoryFilter)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run {categoryFilter}
            </button>
          )}
          <button
            type="button"
            disabled={isRunningSuite}
            onClick={onResetDb}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset DB
          </button>
        </div>
      </div>

      {/* Main split workspace: High-density 35-test grid + Live HTTP/JDBC Trace panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pl-4 pr-2 w-24">Test ID</th>
                  <th className="py-2.5 px-2">Scenario & TestNG Method</th>
                  <th className="py-2.5 px-2 w-24">Type</th>
                  <th className="py-2.5 px-2 w-16 text-right">HTTP</th>
                  <th className="py-2.5 px-2 w-24 text-right">Result</th>
                  <th className="py-2.5 pl-2 pr-4 w-14 text-right">Run</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredTests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No test cases match "{query}". Clear the search filter to view all 35 tests.
                    </td>
                  </tr>
                ) : (
                  filteredTests.map((tc) => {
                    const res = results[tc.id];
                    const isSelected = selectedTest?.id === tc.id;
                    const isRowRunning = runningId === tc.id;

                    return (
                      <tr
                        key={tc.id}
                        onClick={() => setSelectedId(tc.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-2 font-mono font-medium text-slate-800 whitespace-nowrap tabular-nums">
                          {tc.id}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-medium text-slate-900 leading-snug">{tc.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500 font-mono truncate max-w-md">
                            {tc.suiteClass}.{tc.methodName}()
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">{tc.type}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                          {res ? res.actualStatus : tc.expectedStatus}
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          {isRowRunning ? (
                            <span className="text-amber-700 font-medium">Running...</span>
                          ) : res ? (
                            res.passed ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <Check className="w-3.5 h-3.5" />
                                Pass <span className="font-mono text-slate-400 tabular-nums">{res.durationMs}ms</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-600 font-medium">
                                <X className="w-3.5 h-3.5" />
                                Fail
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">Pending</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-right">
                          <button
                            type="button"
                            disabled={isRunningSuite || isRowRunning}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(tc.id);
                              onRunSingle(tc.id);
                            }}
                            aria-label={`Run ${tc.id}`}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors disabled:opacity-40 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right-hand Live Execution & MySQL JDBC Trace Inspector */}
        {selectedTest && (
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 sticky top-6">
            <div className="p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-900">{selectedTest.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTest.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedTest.type}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onInspectJavaFile(selectedTest.suiteClass)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    Java Source
                  </button>
                  <button
                    type="button"
                    disabled={isRunningSuite || runningId === selectedTest.id}
                    onClick={() => onRunSingle(selectedTest.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    Run Case
                  </button>
                </div>
              </div>

              <h2 className="mt-2.5 text-base font-semibold text-slate-900 leading-snug">
                {selectedTest.title}
              </h2>
              <p className="mt-1 text-xs font-mono text-slate-500">
                {selectedTest.endpoint} · Expected HTTP {selectedTest.expectedStatus}
              </p>
            </div>

            {selectedResult ? (
              <>
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">Execution Verdict</span>
                    <span className={`font-medium font-mono tabular-nums ${selectedResult.passed ? 'text-emerald-700' : 'text-red-600'}`}>
                      {selectedResult.passed ? 'PASSED' : 'FAILED'} · HTTP {selectedResult.actualStatus} · {selectedResult.durationMs}ms
                    </span>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-slate-500 mb-1.5">REST Assured Request Trace</div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-md font-mono text-xs text-slate-800 break-all">
                      {selectedResult.requestSummary}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-slate-500 mb-1.5">API Response Payload</div>
                    <pre className="p-3 bg-slate-950 text-slate-100 rounded-md font-mono text-[11px] leading-relaxed overflow-x-auto max-h-48">
                      {JSON.stringify(selectedResult.responseBody, null, 2)}
                    </pre>
                  </div>
                </div>

                <div className="p-5 space-y-3">
                  <div className="text-xs font-medium text-slate-700">Post-API MySQL JDBC Verification</div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md font-mono text-[11px] text-slate-800 break-all">
                    {selectedResult.jdbcQuery}
                  </div>
                  <div className="text-xs text-slate-700">
                    <span className="font-medium text-slate-900">Result:</span> {selectedResult.jdbcVerification}
                  </div>

                  {selectedResult.assertions.length > 0 && (
                    <div className="pt-2">
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Verified Assertions</div>
                      <ul className="space-y-1 text-xs text-slate-700">
                        {selectedResult.assertions.map((a, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                            <span>{a}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selectedResult.errorMessage && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700 font-mono">
                      {selectedResult.errorMessage}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="p-5 space-y-3">
                <div className="text-xs font-medium text-slate-700">Planned JDBC State Check</div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md font-mono text-xs text-slate-700">
                  {selectedTest.jdbcCheck}
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Click <span className="font-medium text-slate-800">Run Case</span> or{' '}
                  <span className="font-medium text-slate-800">Run All 35 Tests</span> to execute a real HTTP request
                  against the live Billing REST API and inspect the persisted database verification trace.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
