import { useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import type { DbSnapshot } from '../types';

interface DatabaseViewProps {
  snapshot: DbSnapshot | null;
  onRefresh: () => void;
  onReset: () => void;
}

type TableKey = 'invoices' | 'usage_records' | 'payments' | 'accounts' | 'jdbcLog';

export function DatabaseView({ snapshot, onRefresh, onReset }: DatabaseViewProps) {
  const [activeTable, setActiveTable] = useState<TableKey>('invoices');

  if (!snapshot) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
        Loading database state...
      </div>
    );
  }

  const tabs: Array<{ key: TableKey; label: string; count: number }> = [
    { key: 'invoices', label: 'invoices', count: snapshot.invoices.length },
    { key: 'usage_records', label: 'usage_records', count: snapshot.usage_records.length },
    { key: 'payments', label: 'payments', count: snapshot.payments.length },
    { key: 'accounts', label: 'accounts', count: snapshot.accounts.length },
    { key: 'jdbcLog', label: 'JDBC Verification Log', count: snapshot.jdbcLog.length },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">MySQL Schema & Live JDBC Verification State</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time rows persisted by the live Billing API mirror matching mysql/init.sql and DatabaseHelper.java queries.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Seed Data
          </button>
        </div>
      </div>

      {/* Table selector segmented bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit max-w-full">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTable(tab.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTable === tab.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className={tab.key !== 'jdbcLog' ? 'font-mono' : ''}>{tab.label}</span>
            <span className="ml-1.5 font-mono tabular-nums text-slate-400">{tab.count}</span>
          </button>
        ))}
      </div>

      {/* Active table content */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          {activeTable === 'invoices' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">id</th>
                  <th className="py-2.5 px-3">account_id</th>
                  <th className="py-2.5 px-3 text-right">amount_due</th>
                  <th className="py-2.5 px-3 text-right">amount_paid</th>
                  <th className="py-2.5 px-3">currency</th>
                  <th className="py-2.5 px-3">status</th>
                  <th className="py-2.5 px-4">description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No rows in invoices yet. Run tests to observe live invoice inserts and status updates.
                    </td>
                  </tr>
                ) : (
                  snapshot.invoices.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-900">{row.id}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{row.account_id}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">
                        {row.amount_due.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                        {row.amount_paid.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{row.currency}</td>
                      <td className="py-2.5 px-3 font-mono font-medium text-slate-800">{row.status}</td>
                      <td className="py-2.5 px-4 text-slate-600">{row.description}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeTable === 'usage_records' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">id</th>
                  <th className="py-2.5 px-3">account_id</th>
                  <th className="py-2.5 px-3">metric_name</th>
                  <th className="py-2.5 px-3 text-right">quantity</th>
                  <th className="py-2.5 px-3 text-right">unit_price</th>
                  <th className="py-2.5 px-3">billing_period</th>
                  <th className="py-2.5 px-4">event_id</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.usage_records.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No metered usage records yet. Execute Usage suite tests to populate usage_records.
                    </td>
                  </tr>
                ) : (
                  snapshot.usage_records.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-900">{row.id}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{row.account_id}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-800">{row.metric_name}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">{row.quantity}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                        {row.unit_price.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{row.billing_period}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-500">{row.event_id}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeTable === 'payments' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">id</th>
                  <th className="py-2.5 px-3">invoice_id</th>
                  <th className="py-2.5 px-3 text-right">amount</th>
                  <th className="py-2.5 px-3">currency</th>
                  <th className="py-2.5 px-3">status</th>
                  <th className="py-2.5 px-3">idempotency_key</th>
                  <th className="py-2.5 px-4">reference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.payments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No payment ledger rows yet. Run Payment tests to verify captures, idempotency, and refunds.
                    </td>
                  </tr>
                ) : (
                  snapshot.payments.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-900">{row.id}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{row.invoice_id}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">
                        {row.amount.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{row.currency}</td>
                      <td className="py-2.5 px-3 font-mono font-medium text-slate-800">{row.status}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-500">{row.idempotency_key || '—'}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{row.reference}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeTable === 'accounts' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">id</th>
                  <th className="py-2.5 px-3">name</th>
                  <th className="py-2.5 px-3">email</th>
                  <th className="py-2.5 px-4">plan_tier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.accounts.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-slate-900">{row.id}</td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{row.name}</td>
                    <td className="py-2.5 px-3 text-slate-600">{row.email}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-700">{row.plan_tier}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTable === 'jdbcLog' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 px-4 w-28">Timestamp</th>
                  <th className="py-2.5 px-3">Parameterized SQL Verification Query</th>
                  <th className="py-2.5 px-3 w-48">Bind Params</th>
                  <th className="py-2.5 px-4 w-56">JDBC Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.jdbcLog.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-500">
                      No JDBC verification queries logged yet. Run tests to inspect parameterized SQL checks.
                    </td>
                  </tr>
                ) : (
                  snapshot.jdbcLog.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-900">{entry.sql}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">
                        {entry.params.length > 0 ? JSON.stringify(entry.params) : '[]'}
                      </td>
                      <td className="py-2.5 px-4 text-emerald-700 font-medium">{entry.resultSummary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
