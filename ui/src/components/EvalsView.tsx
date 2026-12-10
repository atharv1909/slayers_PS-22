import React from "react";
import { AlertCircle, CheckCircle2, FlaskConical } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTriageStore } from "../store";

const EVAL_ORDER = ["E1", "E2", "E3", "E4", "E5", "E6"] as const;

export function EvalsView() {
  const { evals } = useTriageStore();

  return (
    <div className="space-y-4 p-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold">
          Experimental Evaluation Suite (E1–E6)
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Artefacts read directly from committed `evals/*.json` (or `GET /evals`). Missing files display &quot;Not yet run&quot;; synthetic mock artefacts are flagged clearly.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {EVAL_ORDER.map((id) => {
          const item = evals[id];
          if (!item) {
            return (
              <div key={id} className="triage-card flex flex-col justify-between p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-extrabold">{id}: Signal Back-Test</h2>
                  <span className="rounded-full bg-zinc-200 px-3 py-1 text-xs font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    Not yet run
                  </span>
                </div>
                <p className="mt-3 text-xs text-[var(--text-muted)]">
                  No committed artefact found for {id}. Run the evaluation pipeline to populate this panel (no placeholder numbers shown).
                </p>
              </div>
            );
          }

          const chartKeys =
            item.chart_data.length > 0
              ? Object.keys(item.chart_data[0]).filter(
                  (k) => typeof item.chart_data[0][k] === "number"
                )
              : [];
          const xKey =
            item.chart_data.length > 0
              ? Object.keys(item.chart_data[0]).find(
                  (k) => typeof item.chart_data[0][k] === "string"
                ) ?? "name"
              : "name";
          const colors = ["#0F766E", "#D95D39", "#3E63DD", "#E5484D"];

          return (
            <div key={id} className="triage-card flex flex-col justify-between p-4">
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="font-display text-lg font-extrabold">{item.title}</h2>
                  {item.is_mock ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      <FlaskConical className="h-3 w-3" /> MOCK DATA
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
                      <CheckCircle2 className="h-3 w-3" /> VERIFIED RUN
                    </span>
                  )}
                </div>

                <div className="mt-2 text-xs">
                  <strong className="text-[var(--text-secondary)]">What we tested: </strong>
                  {item.what_we_tested}
                </div>

                {/* Summary metrics */}
                <div className="mt-3 flex flex-wrap gap-2">
                  {Object.entries(item.summary_metrics).map(([k, v]) => (
                    <div
                      key={k}
                      className="rounded-xl border px-2.5 py-1.5 text-xs"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        borderColor: "var(--border-warm)",
                      }}
                    >
                      <div className="text-[10px] uppercase text-[var(--text-muted)]">
                        {k.replace(/_/g, " ")}
                      </div>
                      <div className="font-mono-code font-bold">{String(v)}</div>
                    </div>
                  ))}
                </div>

                {/* Chart */}
                {chartKeys.length > 0 && (
                  <div className="mt-3 h-52 w-full min-w-0">
                    <ResponsiveContainer width="100%" height={208} minWidth={0}>
                      <BarChart data={item.chart_data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-warm)" />
                        <XAxis dataKey={xKey} tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: "10px" }} />
                        {chartKeys.map((ck, i) => (
                          <Bar
                            key={ck}
                            dataKey={ck}
                            fill={colors[i % colors.length]}
                            radius={[4, 4, 0, 0]}
                            isAnimationActive={false}
                          />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {/* Paired example for E3 */}
                {item.paired_example && (
                  <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border p-2.5 text-xs sm:grid-cols-2" style={{ borderColor: "var(--border-warm)" }}>
                    <div>
                      <div className="font-bold text-[#0F766E]">Calm Hazard ({item.paired_example.our_lane_polite})</div>
                      <p className="mt-1 italic">&ldquo;{item.paired_example.polite_text}&rdquo;</p>
                      <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                        Sentiment baseline: {item.paired_example.sentiment_lane_polite}
                      </div>
                    </div>
                    <div>
                      <div className="font-bold text-[#F76B15]">Angry Non-Safety ({item.paired_example.our_lane_angry})</div>
                      <p className="mt-1 italic">&ldquo;{item.paired_example.angry_text}&rdquo;</p>
                      <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                        Sentiment baseline: {item.paired_example.sentiment_lane_angry}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-start gap-1.5 rounded-xl bg-black/5 p-2.5 text-[11px] text-[var(--text-secondary)] dark:bg-white/5">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D95D39]" />
                <span>
                  <strong>Limitations:</strong> {item.limitations}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
