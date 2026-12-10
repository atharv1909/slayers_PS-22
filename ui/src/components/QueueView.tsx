import React, { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Flame,
  Link2,
  Lock,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTriageStore } from "../store";
import {
  assertLakshmiRankOne,
  canSeeCaseDetails,
  computePriority,
  formatElapsedMMSS,
  getColumnForCase,
  sortCasesByFifo,
  sortCasesByTriage,
} from "../priority";
import type { BoardColumn, Case } from "../contract";
import { ChannelBadge, LANE_META, StationIllustration } from "./Illustrations";

const COLUMNS: BoardColumn[] = [
  "P0_SAFETY",
  "P0_LEGAL",
  "P1",
  "P2",
  "P3",
  "P4",
  "HUMAN_TRIAGE",
];

export function QueueView() {
  const {
    cases,
    config,
    nowMs,
    orderMode,
    setOrderMode,
    role,
    selectedCaseId,
    selectCase,
    signals,
    startReplay,
    replayActive,
    replayStatusText,
    spawnTestComplaint,
    priorityHistory,
    setScreen,
  } = useTriageStore();

  const prefersReduced = useReducedMotion();
  const [showAllRail, setShowAllRail] = useState(false);
  const [showRaceChart, setShowRaceChart] = useState(true);

  const triageSorted = useMemo(
    () => sortCasesByTriage(cases, config, nowMs),
    [cases, config, nowMs]
  );
  const fifoSorted = useMemo(() => sortCasesByFifo(cases), [cases]);

  const displayedQueue = orderMode === "triage" ? triageSorted : fifoSorted;
  const railLimit = showAllRail ? displayedQueue.length : 12;
  const railCases = displayedQueue.slice(0, railLimit);
  const overflowCount = Math.max(0, displayedQueue.length - 12);

  // Spec §12 regression invariant check (always evaluated on triage order)
  const lakshmiCheck = useMemo(
    () => assertLakshmiRankOne(triageSorted),
    [triageSorted]
  );

  const activeSignals = signals.filter((s) => s.alert_active);

  const groupedByColumn = useMemo(() => {
    const map: Record<BoardColumn, Case[]> = {
      P0_SAFETY: [],
      P0_LEGAL: [],
      P1: [],
      P2: [],
      P3: [],
      P4: [],
      HUMAN_TRIAGE: [],
    };
    for (const c of triageSorted) {
      map[getColumnForCase(c)].push(c);
    }
    return map;
  }, [triageSorted]);

  const lakshmiFifoRank = useMemo(() => {
    const idx = fifoSorted.findIndex((c) =>
      c.customer.display_name.toLowerCase().includes("lakshmi")
    );
    return idx >= 0 ? idx + 1 : null;
  }, [fifoSorted]);

  const lakshmiTriageRank = useMemo(() => {
    const idx = triageSorted.findIndex((c) =>
      c.customer.display_name.toLowerCase().includes("lakshmi")
    );
    return idx >= 0 ? idx + 1 : null;
  }, [triageSorted]);

  return (
    <div className="space-y-4 p-4">
      {/* Visible Dev Regression Assertion Banner */}
      <div
        role="status"
        className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs font-medium ${
          lakshmiCheck.ok
            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
            : "border-[#E5484D] bg-[#E5484D]/15 font-bold text-[#B91C1C] dark:text-[#FF8589]"
        }`}
      >
        <span className="flex items-center gap-2">
          {lakshmiCheck.ok ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 text-[#E5484D]" />
          )}
          <span>{lakshmiCheck.message}</span>
          {lakshmiFifoRank && lakshmiTriageRank && (
            <span className="font-mono-code rounded-full bg-black/5 px-2 py-0.5 text-[11px] dark:bg-white/10">
              FIFO Rank #{lakshmiFifoRank} → Triage Rank #{lakshmiTriageRank}
            </span>
          )}
        </span>
        <span className="text-[11px] opacity-80">
          Core Thesis: Urgency is cost-of-delay × hazard, NOT angry tone.
        </span>
      </div>

      {/* Active Signal Alert Banner */}
      {activeSignals.map((sig) => (
        <button
          key={sig.id}
          type="button"
          onClick={() => setScreen("signals")}
          className="flex w-full items-center justify-between rounded-2xl border border-teal-600/40 bg-teal-600/10 px-4 py-2.5 text-left transition hover:bg-teal-600/15"
        >
          <div className="flex items-center gap-2.5 text-xs">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-700 text-white">
              <Flame className="h-4 w-4" />
            </span>
            <div>
              <span className="font-bold text-teal-900 dark:text-teal-200">
                Product Signal Alert ({sig.method}):
              </span>{" "}
              <span className="font-mono-code font-semibold text-teal-800 dark:text-teal-100">
                {sig.model} · {sig.failure_mode} · {sig.count} in {sig.window} · baseline {sig.baseline} · PRR {sig.prr}
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 dark:text-teal-200">
            Inspect Signal <ChevronRight className="h-4 w-4" />
          </span>
        </button>
      ))}

      {/* Header Controls: Before/After Toggle + Replay + Spawn */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            Complaint Queue &amp; Priority Lanes
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {replayStatusText
              ? replayStatusText
              : "Unified 4-channel intake ordered by live accumulating priority P(t) = base_k + rate_k·(t − t₀) + modifiers"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl border p-1"
            style={{
              backgroundColor: "var(--bg-subtle)",
              borderColor: "var(--border-warm)",
            }}
            role="group"
            aria-label="Queue ordering mode"
          >
            <button
              type="button"
              onClick={() => setOrderMode("fifo")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                orderMode === "fifo"
                  ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Arrival order (FIFO)
            </button>
            <button
              type="button"
              onClick={() => setOrderMode("triage")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                orderMode === "triage"
                  ? "bg-[#0F766E] text-white shadow-sm"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Triage order P(t)
            </button>
          </div>

          <button
            type="button"
            onClick={startReplay}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition hover:bg-[var(--bg-subtle)]"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-warm)",
            }}
          >
            {replayActive ? <RotateCcw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 text-[#D95D39]" />}
            Replay (3–8s)
          </button>

          <button
            type="button"
            onClick={spawnTestComplaint}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D95D39] px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#c24d2b]"
          >
            <Plus className="h-3.5 w-3.5" />
            Spawn test complaint
          </button>

          <button
            type="button"
            onClick={() => setShowRaceChart((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition hover:bg-[var(--bg-subtle)]"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-warm)",
            }}
          >
            <TrendingUp className="h-3.5 w-3.5 text-[#0F766E]" />
            {showRaceChart ? "Hide Race Chart" : "Show Race Chart"}
          </button>
        </div>
      </div>

      {/* Empty State */}
      {cases.length === 0 ? (
        <div className="triage-card flex flex-col items-center justify-center py-14 text-center">
          <Sparkles className="mb-2 h-8 w-8 text-[#D95D39]" />
          <div className="font-display text-lg font-bold">
            {replayActive ? "Awaiting incoming complaints…" : "Queue is quiet – no open cases"}
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Replay is delivering the 8 morning complaints in original arrival order every 3–8 seconds.
          </p>
        </div>
      ) : (
        <>
          {/* Ticket Rail (Ref Image 2) */}
          <section aria-label="Priority Ticket Rail" className="triage-card p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                <span>Active Ticket Rail</span>
                <span className="font-mono-code rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px]">
                  {orderMode === "triage" ? "Sorted by live P(t)" : "Raw FIFO arrival order"}
                </span>
              </div>
              {overflowCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllRail((v) => !v)}
                  className="text-xs font-semibold text-[#D95D39] hover:underline"
                >
                  {showAllRail ? "Show top 12" : `+${overflowCount} more`}
                </button>
              )}
            </div>

            <div className="flex gap-2.5 overflow-x-auto pb-2">
              {railCases.map((c, idx) => {
                const col = getColumnForCase(c);
                const meta = LANE_META[col];
                const p = computePriority(c, config, nowMs);
                const visible = canSeeCaseDetails(c, role);
                const unacked = c.alerts.some((a) => !a.acked_at);
                const pendingDrafts = c.drafts.filter(
                  (d) => d.approval_status === "pending"
                ).length;
                const waitedMs = nowMs - Date.parse(c.arrived_at);
                const patiencePct = Math.min(100, Math.round((waitedMs / (15 * 60_000)) * 100));
                const isSelected = selectedCaseId === c.case_id;

                return (
                  <motion.button
                    key={c.case_id}
                    layout={!prefersReduced}
                    transition={{ type: "spring", stiffness: 320, damping: 28 }}
                    type="button"
                    onClick={() => selectCase(c.case_id)}
                    aria-label={`Rank ${idx + 1}: ${visible ? c.customer.display_name : "Restricted case"}, ${meta.title}, P(t) ${p.total}`}
                    className={`group relative flex w-56 shrink-0 flex-col justify-between rounded-xl border p-2.5 text-left transition hover:-translate-y-0.5 ${
                      isSelected ? "ring-2 ring-[#D95D39]" : ""
                    }`}
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-warm)",
                      borderLeftWidth: "5px",
                      borderLeftColor: meta.color,
                    }}
                  >
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeBg} ${meta.badgeText}`}
                        >
                          #{idx + 1} · {meta.title}
                        </span>
                        <span className="font-mono-code text-[11px] font-bold text-[var(--text-primary)]">
                          P={p.total.toFixed(0)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-sm font-bold">
                          {visible ? c.customer.display_name : "Restricted – Vigilance"}
                        </span>
                        {c.messages.length > 1 && (
                          <span className="rounded-full bg-[#D95D39]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#D95D39]">
                            ×{c.messages.length}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {c.channels.map((ch) => (
                          <ChannelBadge key={ch} channel={ch} compact />
                        ))}
                        {c.possible_links.some((l) => l.status === "pending") && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                            <Link2 className="h-2.5 w-2.5" /> Link?
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                        {visible
                          ? c.messages[c.messages.length - 1].text
                          : "Fraud / misconduct details restricted to Vigilance owner group."}
                      </p>
                    </div>

                    <div className="mt-2 pt-1.5">
                      <div className="font-mono-code truncate text-[10px] text-[var(--text-muted)]">
                        {visible ? c.reason_code : "P1|H3:restricted|owner_group"}
                      </div>

                      {/* Patience / Wait bar */}
                      <div className="mt-1.5 flex items-center justify-between text-[10px]">
                        <span className="font-mono-code font-semibold text-[var(--text-secondary)]">
                          Wait {formatElapsedMMSS(c.arrived_at, nowMs)}
                        </span>
                        <div className="flex items-center gap-1">
                          {unacked && (
                            <span className="rounded bg-[#E5484D] px-1.5 py-0.2 text-[9px] font-bold text-white">
                              UNACKED
                            </span>
                          )}
                          {pendingDrafts > 0 && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.2 text-[9px] font-bold text-amber-800 dark:text-amber-200">
                              {pendingDrafts} APRV
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(12, patiencePct)}%`,
                            backgroundColor: meta.color,
                          }}
                        />
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </section>

          {/* Main Split: Lanes Board + Priority Race Chart */}
          <div className={`grid gap-4 ${showRaceChart ? "xl:grid-cols-[1fr_340px]" : "grid-cols-1"}`}>
            <section aria-label="Priority Lanes Board" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
              {COLUMNS.map((col) => {
                const meta = LANE_META[col];
                const colCases = groupedByColumn[col];
                return (
                  <div
                    key={col}
                    className="triage-card flex flex-col p-2.5"
                    style={{ borderTopWidth: "4px", borderTopColor: meta.color }}
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <StationIllustration column={col} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <h2 className="font-display truncate text-sm font-extrabold">
                            {meta.title}
                          </h2>
                          <span className="font-mono-code rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-bold">
                            {colCases.length}
                          </span>
                        </div>
                        <div className="truncate text-[10px] font-medium text-[var(--text-muted)]">
                          {meta.stationName} · {meta.subtitle}
                        </div>
                      </div>
                    </div>

                    {meta.bypassNote && (
                      <div
                        className="mb-2 rounded-lg px-2 py-1 text-[10px] font-semibold"
                        style={{
                          backgroundColor: `${meta.color}18`,
                          color: meta.color,
                        }}
                      >
                        {meta.bypassNote}
                      </div>
                    )}

                    <div className="space-y-2">
                      {colCases.length === 0 ? (
                        <div className="rounded-xl border border-dashed py-6 text-center text-[11px] text-[var(--text-muted)]" style={{ borderColor: "var(--border-warm)" }}>
                          No open cases
                        </div>
                      ) : (
                        colCases.map((c) => {
                          const visible = canSeeCaseDetails(c, role);
                          const p = computePriority(c, config, nowMs);
                          const unacked = c.alerts.some((a) => !a.acked_at);
                          const pending = c.drafts.filter(
                            (d) => d.approval_status === "pending"
                          ).length;
                          const blocked = c.drafts.some(
                            (d) => d.approval_status === "blocked"
                          );
                          const isSelected = selectedCaseId === c.case_id;

                          return (
                            <motion.button
                              key={c.case_id}
                              layout={!prefersReduced}
                              type="button"
                              onClick={() => selectCase(c.case_id)}
                              className={`w-full rounded-xl border p-2.5 text-left transition hover:shadow-md ${
                                isSelected ? "ring-2 ring-[#D95D39]" : ""
                              }`}
                              style={{
                                backgroundColor: "var(--bg-canvas)",
                                borderColor: "var(--border-warm)",
                                borderLeftWidth: "4px",
                                borderLeftColor: meta.color,
                              }}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <span className="min-w-0 truncate text-xs font-bold leading-tight">
                                  {visible ? (
                                    c.customer.display_name
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[#C54D06]">
                                      <Lock className="h-3 w-3 shrink-0" /> Restricted
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono-code shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-bold">
                                  {p.total.toFixed(0)}
                                </span>
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {c.channels.map((ch) => (
                                  <ChannelBadge key={ch} channel={ch} compact />
                                ))}
                                {c.messages.length > 1 && (
                                  <span className="rounded-full bg-[#D95D39]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#D95D39]">
                                    ×{c.messages.length}
                                  </span>
                                )}
                                {blocked && (
                                  <span className="rounded-full bg-[#E5484D]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#C6282E]">
                                    BLOCKED DRAFT
                                  </span>
                                )}
                              </div>

                              <p className="mt-1.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                                {visible
                                  ? c.messages[c.messages.length - 1].text
                                  : "H3 staff misconduct report visible to Vigilance / Ops Head only."}
                              </p>

                              <div className="mt-2 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                                <span className="font-mono-code">
                                  {formatElapsedMMSS(c.arrived_at, nowMs)}
                                </span>
                                <span className="truncate pl-2">
                                  {unacked ? (
                                    <span className="font-bold text-[#E5484D]">Unacked</span>
                                  ) : c.alerts.length > 0 ? (
                                    <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                                      <ShieldCheck className="h-3 w-3" /> Acked
                                    </span>
                                  ) : pending > 0 ? (
                                    <span className="font-semibold text-amber-700 dark:text-amber-300">
                                      {pending} awaiting approval
                                    </span>
                                  ) : (
                                    c.assignee ?? "Unassigned"
                                  )}
                                </span>
                              </div>
                            </motion.button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Priority Race Chart */}
            {showRaceChart && (
              <aside className="triage-card flex flex-col justify-between p-3.5">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <h2 className="font-display text-base font-extrabold">
                      Priority Race P(t)
                    </h2>
                    <span className="font-mono-code rounded-full bg-[#0F766E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#0F766E] dark:text-teal-300">
                      Live 1s
                    </span>
                  </div>
                  <p className="mb-3 text-[11px] text-[var(--text-secondary)]">
                    Accumulating priority grows linearly with wait time (`rate_k`), preventing starvation of lower classes like Sunita (P4).
                  </p>

                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={priorityHistory} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-warm)" />
                        <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--bg-card)",
                            borderColor: "var(--border-warm)",
                            borderRadius: "12px",
                            fontSize: "11px",
                          }}
                        />
                        {triageSorted.slice(0, 7).map((c) => {
                          const col = getColumnForCase(c);
                          const meta = LANE_META[col];
                          const visible = canSeeCaseDetails(c, role);
                          return (
                            <Line
                              key={c.case_id}
                              type="monotone"
                              dataKey={c.case_id}
                              name={visible ? c.customer.display_name : "Restricted (H3)"}
                              stroke={meta.color}
                              strokeWidth={c.top_class === "H1" ? 3 : 2}
                              dot={false}
                              isAnimationActive={false}
                            />
                          );
                        })}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div
                  className="mt-3 rounded-xl border p-2.5 text-[11px]"
                  style={{
                    backgroundColor: "var(--bg-subtle)",
                    borderColor: "var(--border-warm)",
                  }}
                >
                  <div className="font-bold text-[var(--text-primary)]">
                    Formula (from {config.policy_version})
                  </div>
                  <div className="font-mono-code mt-1 text-[10px] text-[var(--text-secondary)]">
                    P(t) = base_k + rate_k · (t − t_last) + modifiers
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {triageSorted.slice(0, 4).map((c) => {
                      const p = computePriority(c, config, nowMs);
                      const visible = canSeeCaseDetails(c, role);
                      return (
                        <div key={c.case_id} className="flex justify-between">
                          <span className="truncate font-medium">
                            {visible ? c.customer.display_name : "Restricted (H3)"}
                          </span>
                          <span className="font-mono-code font-bold">
                            {p.base_k} + {p.rate_k}×{p.elapsed_min.toFixed(1)}m + {p.modifiers_sum} = {p.total.toFixed(0)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </aside>
            )}
          </div>
        </>
      )}
    </div>
  );
}
