import React, { useState } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTriageStore } from "../store";
import { formatISTDateTime } from "../priority";

export function SignalsView() {
  const { signals, cases, selectCase, setScreen } = useTriageStore();
  const [selectedSigId, setSelectedSigId] = useState<string>(signals[0]?.id ?? "");

  const activeSignal = signals.find((s) => s.id === selectedSigId) ?? signals[0];

  return (
    <div className="space-y-4 p-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold">
          Product Signal Detection (Pharmacovigilance)
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Detects model-level failure clusters via Proportional Reporting Ratio (PRR), χ², and CUSUM/EWMA before individual agents notice.
        </p>
      </div>

      {/* Signals Table */}
      <div className="triage-card overflow-x-auto p-3">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b text-[11px] uppercase text-[var(--text-muted)]" style={{ borderColor: "var(--border-warm)" }}>
              <th className="px-3 py-2">Model</th>
              <th className="px-3 py-2">Failure Mode</th>
              <th className="px-3 py-2">Window</th>
              <th className="px-3 py-2">Count</th>
              <th className="px-3 py-2">Baseline</th>
              <th className="px-3 py-2">PRR</th>
              <th className="px-3 py-2">χ²</th>
              <th className="px-3 py-2">Method</th>
              <th className="px-3 py-2">State</th>
            </tr>
          </thead>
          <tbody>
            {signals.map((sig) => (
              <tr
                key={sig.id}
                onClick={() => setSelectedSigId(sig.id)}
                className={`cursor-pointer border-b transition hover:bg-[var(--bg-subtle)] ${
                  activeSignal?.id === sig.id ? "bg-[var(--bg-subtle)] font-semibold" : ""
                }`}
                style={{ borderColor: "var(--border-warm)" }}
              >
                <td className="px-3 py-2.5 font-bold">{sig.model}</td>
                <td className="font-mono-code px-3 py-2.5">{sig.failure_mode}</td>
                <td className="font-mono-code px-3 py-2.5">{sig.window}</td>
                <td className="font-mono-code px-3 py-2.5 font-bold text-[#E5484D]">{sig.count}</td>
                <td className="font-mono-code px-3 py-2.5">{sig.baseline}</td>
                <td className="font-mono-code px-3 py-2.5 font-bold">{sig.prr}</td>
                <td className="font-mono-code px-3 py-2.5">{sig.chi2}</td>
                <td className="font-mono-code px-3 py-2.5">{sig.method}</td>
                <td className="px-3 py-2.5">
                  {sig.alert_active ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E5484D] px-2.5 py-0.5 text-[10px] font-bold text-white">
                      <AlertTriangle className="h-3 w-3" /> ALERT ACTIVE
                    </span>
                  ) : (
                    <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                      Monitoring
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Signal Detail View */}
      {activeSignal && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="triage-card p-4">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-extrabold">
                  {activeSignal.model} · {activeSignal.failure_mode}
                </h2>
                <div className="text-xs text-[var(--text-muted)]">
                  Daily Count vs CUSUM &amp; EWMA Control Chart · Alerted {formatISTDateTime(activeSignal.alerted_at)}
                </div>
              </div>
              <span className="font-mono-code rounded-full bg-[#0F766E]/15 px-2.5 py-1 text-xs font-bold text-[#0F766E] dark:text-teal-300">
                PRR {activeSignal.prr} (threshold {activeSignal.threshold})
              </span>
            </div>

            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height={288} minWidth={0}>
                <ComposedChart data={activeSignal.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-warm)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <ReferenceLine y={activeSignal.threshold} stroke="#E5484D" strokeDasharray="4 4" label="CUSUM Threshold" />
                  <Bar dataKey="count" name="Daily Reports" fill="#D95D39" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                  <Line type="monotone" dataKey="cusum" name="CUSUM" stroke="#E5484D" strokeWidth={2.5} dot isAnimationActive={false} />
                  <Line type="monotone" dataKey="ewma" name="EWMA" stroke="#0F766E" strokeWidth={2} dot isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="triage-card p-4">
            <h2 className="font-display text-lg font-extrabold">Linked Cases</h2>
            <p className="mb-3 text-xs text-[var(--text-secondary)]">
              Cases contributing to this {activeSignal.window} window spike:
            </p>
            <div className="space-y-2">
              {activeSignal.case_ids.map((cid) => {
                const found = cases.find((c) => c.case_id === cid);
                return (
                  <div
                    key={cid}
                    className="flex items-center justify-between rounded-xl border p-2.5 text-xs"
                    style={{ borderColor: "var(--border-warm)" }}
                  >
                    <div>
                      <div className="font-mono-code font-bold">{cid}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {found ? found.customer.display_name : "Historical window case"}
                      </div>
                    </div>
                    {found && (
                      <button
                        type="button"
                        onClick={() => {
                          setScreen("queue");
                          selectCase(found.case_id);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#D95D39] px-2.5 py-1 font-semibold text-white"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
