import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  HelpCircle,
  Lock,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTriageStore } from "../store";
import {
  canSeeCaseDetails,
  computePriority,
  formatElapsedMMSS,
  formatISTDateTime,
  getColumnForCase,
} from "../priority";
import { ChannelBadge, LANE_META } from "./Illustrations";
import type { Case, Draft } from "../contract";

const ESI_QUESTIONS = [
  { step: 1, label: "1. Immediate life/safety intervention? (H1 spark/smoke/shock)" },
  { step: 2, label: "2. High-risk / cannot wait? (H2 legal, H3 fraud, abstained)" },
  { step: 3, label: "3. Multi-team / escalating? (H4 velocity, H5/H6 records)" },
  { step: 4, label: "4. Routine waiting-room / H7 quick fix" },
];

const INTENT_STATES = [
  "open_query",
  "refund_requested",
  "cancel_requested",
  "replacement_requested",
  "safety_report",
  "legal",
  "resolved",
] as const;

function SectionHeader({ title, help }: { title: string; help: string }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="font-display text-sm font-extrabold uppercase tracking-wide text-[var(--text-secondary)]">
        {title}
      </h3>
      <span title={help} className="inline-flex cursor-help items-center gap-1 text-[11px] text-[var(--text-muted)]">
        <HelpCircle className="h-3.5 w-3.5" />
      </span>
    </div>
  );
}

/**
 * Escapes and splits original message text safely into React text nodes with highlighted spans.
 * Never uses dangerouslySetInnerHTML.
 */
function HighlightedMessageText({
  text,
  spans,
}: {
  text: string;
  spans: Array<{ text: string; start: number; end: number }>;
}) {
  if (!spans || spans.length === 0) return <span>{text}</span>;

  const resolved: Array<{ start: number; end: number }> = [];
  for (const sp of spans) {
    const slice = text.slice(sp.start, sp.end);
    if (slice.toLowerCase() === sp.text.toLowerCase()) {
      resolved.push({ start: sp.start, end: sp.end });
    } else {
      const idx = text.toLowerCase().indexOf(sp.text.toLowerCase());
      if (idx >= 0) resolved.push({ start: idx, end: idx + sp.text.length });
    }
  }
  resolved.sort((a, b) => a.start - b.start);

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  resolved.forEach((r, i) => {
    if (r.start > cursor) {
      parts.push(<span key={`t-${i}`}>{text.slice(cursor, r.start)}</span>);
    }
    if (r.start >= cursor) {
      parts.push(
        <mark
          key={`m-${i}`}
          className="rounded bg-[#E5484D]/20 px-1 font-semibold text-[#9B1C1C] dark:bg-[#E5484D]/35 dark:text-[#FFD4D6]"
        >
          {text.slice(r.start, r.end)}
        </mark>
      );
      cursor = r.end;
    }
  });
  if (cursor < text.length) {
    parts.push(<span key="tail">{text.slice(cursor)}</span>);
  }
  return <>{parts}</>;
}

export function CaseDrawer() {
  const {
    cases,
    selectedCaseId,
    selectCase,
    config,
    nowMs,
    role,
    approveDraft,
    rejectDraft,
    editDraftText,
    ackAlert,
    resolveSoftLink,
    assignCase,
    pendingActionKey,
  } = useTriageStore();

  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editBuffer, setEditBuffer] = useState<string>("");
  const [confirmDraft, setConfirmDraft] = useState<Draft | null>(null);
  const [rejectDraftTarget, setRejectDraftTarget] = useState<Draft | null>(null);
  const [rejectReason, setRejectReason] = useState("Tone or factual adjustment needed");

  const activeCase: Case | undefined = useMemo(
    () => cases.find((c) => c.case_id === selectedCaseId),
    [cases, selectedCaseId]
  );

  // Case Resolution Graph (React Flow) — hard keys solid, soft links dotted
  const resolutionGraph = useMemo(() => {
    if (!activeCase) return { nodes: [] as Node[], edges: [] as Edge[] };
    const nodes: Node[] = [
      {
        id: "case-root",
        position: { x: 185, y: 12 },
        data: { label: `${activeCase.customer.display_name} (${activeCase.case_id})` },
        style: {
          borderRadius: 12,
          fontWeight: 700,
          fontSize: 11,
          padding: "6px 10px",
          background: "#FFF8EE",
          border: "2px solid #D95D39",
        },
      },
    ];
    const edges: Edge[] = [];
    activeCase.messages.forEach((m, idx) => {
      const nodeId = `msg-${m.id}`;
      nodes.push({
        id: nodeId,
        position: { x: idx * 145, y: 105 },
        data: { label: `${m.channel.toUpperCase()} · ${m.id}` },
        style: {
          borderRadius: 10,
          fontSize: 10,
          padding: "5px 8px",
          background: "#ffffff",
          border: "1px solid #cbd5e1",
        },
      });
      edges.push({
        id: `e-${nodeId}`,
        source: "case-root",
        target: nodeId,
        label: m.hard_keys_matched[0] ?? "hard_key",
        style: { stroke: "#0F766E", strokeWidth: 2 },
        labelStyle: { fontSize: 9, fill: "#0F766E" },
      });
    });

    activeCase.possible_links
      .filter((l) => l.status === "pending")
      .forEach((l, idx) => {
        const lid = `soft-${l.case_id}`;
        nodes.push({
          id: lid,
          position: { x: 350 + idx * 140, y: 12 },
          data: { label: `Possible: ${l.display_name} (${Math.round(l.confidence * 100)}%)` },
          style: {
            borderRadius: 10,
            fontSize: 10,
            padding: "5px 8px",
            background: "#EEF2FF",
            border: "1.5px dashed #4F46E5",
          },
        });
        edges.push({
          id: `e-soft-${l.case_id}`,
          source: "case-root",
          target: lid,
          label: `soft ${(l.confidence * 100).toFixed(0)}%`,
          animated: true,
          style: { stroke: "#4F46E5", strokeDasharray: "5 4", strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: "#4F46E5" },
        });
      });
    return { nodes, edges };
  }, [activeCase]);

  if (!activeCase) return null;

  const col = getColumnForCase(activeCase);
  const meta = LANE_META[col];
  const p = computePriority(activeCase, config, nowMs);
  const visible = canSeeCaseDetails(activeCase, role);
  const latestMsg = activeCase.messages[activeCase.messages.length - 1];
  const canAck = role === "lead" || role === "safety" || role === "legal" || role === "vigilance";

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/35 backdrop-blur-[1px]">
      <aside
        aria-label="Case inspection drawer"
        className="flex h-full w-full max-w-[560px] flex-col overflow-y-auto border-l shadow-2xl"
        style={{
          backgroundColor: "var(--bg-canvas)",
          borderColor: "var(--border-warm)",
        }}
      >
        {/* 1. HEADER */}
        <div
          className="sticky top-0 z-10 border-b px-5 py-4"
          style={{
            backgroundColor: "var(--bg-card)",
            borderColor: "var(--border-warm)",
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-extrabold">
                  {visible ? activeCase.customer.display_name : "Restricted – Vigilance"}
                </h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badgeBg} ${meta.badgeText}`}
                >
                  {meta.title}
                </span>
                {activeCase.channels.map((ch) => (
                  <ChannelBadge key={ch} channel={ch} />
                ))}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                <span className="font-mono-code rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  {visible ? activeCase.reason_code : "P1|H3:restricted|vigilance_only"}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Waited {formatElapsedMMSS(activeCase.arrived_at, nowMs)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => selectCase(null)}
              aria-label="Close case drawer"
              className="rounded-xl border p-1.5 hover:bg-[var(--bg-subtle)]"
              style={{ borderColor: "var(--border-warm)" }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-[var(--text-secondary)]">
              Handles:{" "}
              <span className="font-mono-code">
                {visible ? activeCase.customer.handles.join(", ") : "[redacted]"}
              </span>
            </div>
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--text-muted)]">Owner:</span>
              <select
                value={activeCase.assignee ?? ""}
                onChange={(e) => assignCase(activeCase.case_id, e.target.value)}
                className="rounded-lg border px-2 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-warm)",
                }}
              >
                <option value="">Unassigned</option>
                <option value="Ramesh Iyer (Safety Lead)">Ramesh Iyer (Safety Lead)</option>
                <option value="Adv. Meera Krishnan (Legal Counsel)">Adv. Meera Krishnan (Legal Counsel)</option>
                <option value="Suresh Menon (Vigilance / Ops Head)">Suresh Menon (Vigilance / Ops Head)</option>
                <option value="Priya Subramanian (Social Media Lead)">Priya Subramanian (Social Media Lead)</option>
                <option value="Karthik V. (Billing Desk)">Karthik V. (Billing Desk)</option>
                <option value="Support Pool">Support Pool</option>
              </select>
            </label>
          </div>
        </div>

        {/* Restricted Role Banner for H3 */}
        {!visible ? (
          <div className="m-5 rounded-2xl border border-[#F76B15] bg-[#F76B15]/10 p-5 text-sm">
            <div className="flex items-center gap-2 font-bold text-[#C54D06]">
              <Lock className="h-5 w-5" />
              Restricted — Vigilance / Ops Head Only
            </div>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              This H3 staff-misconduct complaint is hidden from general support and regional manager views to prevent tipping off the installer under investigation. Switch the top-bar Role to <strong>Vigilance / Ops</strong> or <strong>Lead (Nandini)</strong> to inspect evidence, installer cluster records, and the neutral public draft.
            </p>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            {/* 2. WHY THIS PRIORITY */}
            <section className="triage-card p-4">
              <SectionHeader
                title="2. Why This Priority"
                help="LLM extracts hazard facts only; P(t) is computed deterministically from config weights and wait time."
              />

              <div
                className="font-mono-code rounded-xl border p-2.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-warm)",
                }}
              >
                <div className="text-[11px] text-[var(--text-muted)]">
                  P(t) = base_k + rate_k × elapsed + modifiers
                </div>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 font-bold">
                  <span>
                    {p.base_k} + {p.rate_k}×{p.elapsed_min.toFixed(2)}m + {p.modifiers_sum}
                  </span>
                  <span className="text-base text-[#D95D39]">= {p.total.toFixed(1)}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                  <span className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    repeat: +{activeCase.priority_inputs.modifiers.repeat_contacts}
                  </span>
                  <span className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    deadline: +{activeCase.priority_inputs.modifiers.deadline_proximity}
                  </span>
                  <span className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    velocity: +{activeCase.priority_inputs.modifiers.engagement_velocity}
                  </span>
                  <span className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    vulnerable: +{activeCase.priority_inputs.modifiers.vulnerable}
                  </span>
                  <span className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    multi_team: +{activeCase.priority_inputs.modifiers.multi_team}
                  </span>
                </div>
              </div>

              {/* Hazard chips + Highlighted evidence spans */}
              <div className="mt-3 space-y-2">
                {activeCase.messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border p-2.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-warm)",
                    }}
                  >
                    <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span className="flex items-center gap-1.5">
                        <ChannelBadge channel={m.channel} compact />
                        <span className="font-mono-code">{m.id}</span>
                        <span>· {m.extraction.language}</span>
                      </span>
                      <span>{formatISTDateTime(m.at)}</span>
                    </div>
                    <p className="leading-relaxed text-[var(--text-primary)]">
                      <HighlightedMessageText
                        text={m.text}
                        spans={m.extraction.hazard_classes.flatMap((h) => h.evidence_spans)}
                      />
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.extraction.hazard_classes.map((h) => (
                        <span
                          key={h.class}
                          className="font-mono-code rounded-full bg-[#D95D39]/15 px-2 py-0.5 text-[10px] font-bold text-[#D95D39]"
                        >
                          {h.class}: {config.classes[h.class]?.label}
                        </span>
                      ))}
                      {m.extraction.abuse && m.extraction.abuse.severity > 0 && (
                        <span className="font-mono-code rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                          Abuse S{m.extraction.abuse.severity} ({m.extraction.abuse.categories.join(", ")})
                        </span>
                      )}
                      {m.extraction.language_detail?.needs_native_reviewer && (
                        <span className="font-mono-code rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                          Language Desk ({m.extraction.language})
                        </span>
                      )}
                      <span className="rounded-full border border-zinc-300 bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        Tone: {m.extraction.emotion_register.label} ({m.extraction.emotion_register.score_1_to_5}/5) — NOT used in priority
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              {activeCase.welfare_human_only && (
                <div className="mt-3 rounded-xl border border-[#E5484D] bg-[#E5484D]/12 p-2.5 text-xs text-[#9B1C1C] dark:text-[#FFD4D6]">
                  <strong>Welfare / Self-Harm Protocol (Human-Only):</strong> No bot reply or template allowed. Surface verified India helplines (Tele-MANAS 14416 / 112 per <code>policy:helplines_v1</code>) in Duty Lead outreach only.
                </div>
              )}

              {/* Engagement Velocity Sparkline (for @divya.cooks / H4) */}
              {latestMsg.extraction.engagement_snapshot?.history && (
                <div className="mt-3 rounded-xl border p-2.5" style={{ borderColor: "var(--border-warm)" }}>
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold">
                    <span>Engagement Velocity Sparkline</span>
                    <span className="font-mono-code text-[#F76B15]">
                      {latestMsg.extraction.engagement_snapshot.velocity_per_min}/min · {latestMsg.extraction.engagement_snapshot.followers.toLocaleString()} followers (weak prior)
                    </span>
                  </div>
                  <div className="h-24 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={latestMsg.extraction.engagement_snapshot.history}>
                        <XAxis dataKey="at" tick={{ fontSize: 9 }} />
                        <YAxis tick={{ fontSize: 9 }} width={28} />
                        <Tooltip />
                        <Line type="monotone" dataKey="likes" stroke="#F76B15" strokeWidth={2} dot />
                        <Line type="monotone" dataKey="shares" stroke="#E5484D" strokeWidth={2} dot />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* ESI Decision Path */}
              <div className="mt-3">
                <div className="mb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  ESI-Inspired Decision Path
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {ESI_QUESTIONS.map((q) => {
                    const fired = activeCase.esi_decision_step === q.step;
                    return (
                      <div
                        key={q.step}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                          fired
                            ? "border-[#0F766E] bg-[#0F766E]/12 font-bold text-[#0F766E] dark:text-teal-200"
                            : "opacity-55"
                        }`}
                        style={!fired ? { borderColor: "var(--border-warm)" } : undefined}
                      >
                        {q.label}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 3. CONFORMAL SAFETY SCORE */}
            <section className="triage-card p-4">
              <SectionHeader
                title="3. Conformal Safety Score"
                help="Calibrated threshold ensures P(miss | safety) <= alpha on calibration data."
              />
              <div className="flex items-center justify-between text-xs">
                <span>
                  Score: <strong className="font-mono-code">{activeCase.safety.score.toFixed(2)}</strong>
                </span>
                <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                  threshold {activeCase.safety.threshold.toFixed(2)} · α = {activeCase.safety.alpha} (P(miss|safety) ≤ {(activeCase.safety.alpha * 100).toFixed(0)}%)
                </span>
              </div>
              <div className="relative mt-3 h-4 rounded-full bg-black/10 dark:bg-white/10">
                {/* Threshold marker */}
                <div
                  className="absolute top-0 bottom-0 z-10 w-0.5 bg-zinc-900 dark:bg-white"
                  style={{ left: `${activeCase.safety.threshold * 100}%` }}
                  title={`Conformal threshold ${activeCase.safety.threshold}`}
                />
                {/* Score dot */}
                <div
                  className="absolute top-1/2 z-20 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
                  style={{
                    left: `${activeCase.safety.score * 100}%`,
                    backgroundColor: activeCase.safety.abstained
                      ? "#FFB224"
                      : activeCase.safety.score >= activeCase.safety.threshold
                        ? "#E5484D"
                        : "#0F766E",
                  }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-[var(--text-muted)]">
                <span>0.0</span>
                <span>Threshold {activeCase.safety.threshold}</span>
                <span>1.0</span>
              </div>

              {activeCase.safety.abstained && (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-500/50 bg-amber-500/15 p-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Uncertain safety score near threshold — routed to Human Triage, never silently down-ranked.
                </div>
              )}
            </section>

            {/* 4. CASE RESOLUTION GRAPH */}
            <section className="triage-card p-4">
              <SectionHeader
                title="4. Case Resolution"
                help="Hard keys (email, order ID, handle) auto-merge. Soft links never auto-merge and require human confirmation."
              />
              <div className="h-44 w-full overflow-hidden rounded-xl border" style={{ borderColor: "var(--border-warm)" }}>
                <ReactFlow
                  nodes={resolutionGraph.nodes}
                  edges={resolutionGraph.edges}
                  fitView
                  proOptions={{ hideAttribution: true }}
                >
                  <Background gap={14} size={1} />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </div>
              <div className="mt-2 text-[11px] text-[var(--text-muted)]">
                Solid edges = hard-key auto-merge · Dotted edges = soft candidates (never auto-merged).
              </div>

              {activeCase.possible_links.map((link) => (
                <div
                  key={link.case_id}
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-400/50 bg-indigo-500/10 p-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-indigo-900 dark:text-indigo-200">
                      Possibly same customer ({Math.round(link.confidence * 100)}%) → {link.display_name}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {link.evidence}
                    </div>
                  </div>
                  {link.status === "pending" ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={pendingActionKey === `link:${link.case_id}`}
                        onClick={() => resolveSoftLink(activeCase.case_id, link.case_id, "accept")}
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Accept Merge
                      </button>
                      <button
                        type="button"
                        disabled={pendingActionKey === `link:${link.case_id}`}
                        onClick={() => resolveSoftLink(activeCase.case_id, link.case_id, "reject")}
                        className="rounded-lg border px-2.5 py-1 font-semibold hover:bg-black/5"
                        style={{ borderColor: "var(--border-warm)" }}
                      >
                        Reject
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-full bg-black/10 px-2 py-0.5 text-[11px] font-bold uppercase">
                      {link.status}
                    </span>
                  )}
                </div>
              ))}
            </section>

            {/* 5. INTENT STATE MACHINE */}
            <section className="triage-card p-4">
              <SectionHeader
                title="5. Intent State Machine"
                help="Latest explicit intent supersedes earlier ones; full history is preserved."
              />
              <div className="flex flex-wrap gap-1.5">
                {INTENT_STATES.map((st) => {
                  const isCurrent = activeCase.intent_state === st;
                  const wasSuperseded = activeCase.superseded_intents.some((s) => s.intent === st);
                  return (
                    <span
                      key={st}
                      className={`font-mono-code rounded-full border px-2.5 py-1 text-[11px] ${
                        isCurrent
                          ? "border-[#0F766E] bg-[#0F766E] font-bold text-white"
                          : wasSuperseded
                            ? "border-amber-400/50 bg-amber-500/10 line-through opacity-75"
                            : "opacity-45"
                      }`}
                      style={!isCurrent && !wasSuperseded ? { borderColor: "var(--border-warm)" } : undefined}
                    >
                      {st}
                    </span>
                  );
                })}
              </div>
              {activeCase.superseded_intents.length > 0 && (
                <div className="mt-2 text-[11px] text-[var(--text-secondary)]">
                  Superseded:{" "}
                  {activeCase.superseded_intents.map((s, i) => (
                    <span key={i} className="mr-2 line-through">
                      {s.intent} ({s.message_id})
                    </span>
                  ))}
                  → Current: <strong>{activeCase.intent_state}</strong>
                </div>
              )}
              {activeCase.intent_conflict && (
                <div className="mt-2 rounded-xl border border-amber-500 bg-amber-500/15 p-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                  Intent conflict detected — human decides.
                </div>
              )}
            </section>

            {/* 6. RECORDS CHECK */}
            <section className="triage-card p-4">
              <SectionHeader
                title="6. Records Check (Read-Only OrderDesk MCP)"
                help="Cross-checks customer claims against order, refund, shipment, and field-service records."
              />
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-code rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-bold">
                  {activeCase.record_check.status}
                </span>
                {activeCase.record_check.record_ref && (
                  <span className="font-mono-code text-xs text-[var(--text-muted)]">
                    Ref: {activeCase.record_check.record_ref}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-xl border p-2.5 text-xs" style={{ borderColor: "var(--border-warm)" }}>
                  <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    Customer says
                  </div>
                  <div className="mt-1">{activeCase.record_check.customer_claim}</div>
                </div>
                <div className="rounded-xl border p-2.5 text-xs" style={{ borderColor: "var(--border-warm)" }}>
                  <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    Records say
                  </div>
                  <div className="mt-1">{activeCase.record_check.record_says}</div>
                </div>
              </div>

              {activeCase.record_check.shipment_state && (
                <div className="mt-2 text-xs text-[var(--text-secondary)]">
                  <strong>Shipment state:</strong> {activeCase.record_check.shipment_state}
                </div>
              )}
              {activeCase.record_check.note && (
                <div className="mt-2 rounded-xl bg-amber-500/12 p-2 text-xs text-amber-900 dark:text-amber-200">
                  {activeCase.record_check.note}
                </div>
              )}
              {activeCase.unknowns && activeCase.unknowns.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <span className="font-semibold">Unknowns (abstained):</span>
                  {activeCase.unknowns.map((u) => (
                    <span key={u} className="font-mono-code rounded bg-[var(--bg-subtle)] px-2 py-0.5">
                      {u}
                    </span>
                  ))}
                </div>
              )}
              {activeCase.record_check.owner_only_fields && (
                <div className="mt-2 rounded-xl border border-[#F76B15]/40 bg-[#F76B15]/10 p-2.5 text-xs">
                  <div className="font-bold text-[#C54D06] dark:text-[#FF9E64]">
                    Owner-Group Vigilance Lookup
                  </div>
                  <div className="font-mono-code mt-1 text-[11px]">
                    Installer ID: {activeCase.record_check.owner_only_fields.installer_id} · Pincode:{" "}
                    {activeCase.record_check.owner_only_fields.pincode} · Cluster flags:{" "}
                    {activeCase.record_check.owner_only_fields.cluster_count}
                  </div>
                </div>
              )}
            </section>

            {/* 7. ROUTING & ESCALATION LADDER */}
            <section className="triage-card p-4">
              <SectionHeader
                title="7. Routing & Escalation Ladder"
                help="T+0 pages primary owner; T+5m escalates to backup + lead if unacked; T+10m re-pages."
              />
              <div className="mb-2 flex items-center justify-between text-xs">
                <span>
                  Owner group: <strong className="uppercase">{activeCase.owner_group}</strong>
                </span>
                {activeCase.next_escalation_at && (
                  <span className="font-mono-code text-[11px] font-semibold text-[#E5484D]">
                    Next escalation: {formatISTDateTime(activeCase.next_escalation_at)}
                  </span>
                )}
              </div>

              {activeCase.alerts.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">
                  Standard lane routing — no out-of-band page required.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeCase.alerts.map((al) => (
                    <div
                      key={al.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-xs"
                      style={{ borderColor: "var(--border-warm)" }}
                    >
                      <div>
                        <div className="font-bold">
                          {al.owner} <span className="uppercase text-[10px] text-[var(--text-muted)]">({al.role} via {al.channel})</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Sent {formatISTDateTime(al.sent_at)}
                          {al.acked_at ? ` · Acked ${formatISTDateTime(al.acked_at)}` : " · UNACKED"}
                        </div>
                      </div>
                      {!al.acked_at ? (
                        canAck ? (
                          <button
                            type="button"
                            disabled={pendingActionKey === `ack:${al.id}`}
                            onClick={() => ackAlert(activeCase.case_id, al.id)}
                            className="rounded-xl bg-[#D95D39] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#c24d2b] disabled:opacity-50"
                          >
                            Acknowledge Alert
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                            Owner role required to ack
                          </span>
                        )
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="h-3.5 w-3.5" /> Acked
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 8. DRAFTS & APPROVAL GATE */}
            <section className="triage-card p-4">
              <SectionHeader
                title="8. Drafts & Approval Gate"
                help="No side effect executes without deterministic validator pass + human approval token."
              />

              {activeCase.top_class === "H2" && activeCase.legal_extract ? (
                <div className="space-y-2 rounded-xl border border-[#8E4EC6]/50 bg-[#8E4EC6]/10 p-3 text-xs">
                  <div className="flex items-center justify-between font-bold text-[#6E32A8] dark:text-[#D1A9FA]">
                    <span>Machine-Extracted Legal Summary (No Drafts Permitted)</span>
                    <span className="font-mono-code rounded bg-[#8E4EC6] px-2 py-0.5 text-[10px] text-white">
                      machine_extracted=true
                    </span>
                  </div>
                  <div><strong>Parties:</strong> {activeCase.legal_extract.parties}</div>
                  <div><strong>Product:</strong> {activeCase.legal_extract.product}</div>
                  <div><strong>Defect claimed:</strong> {activeCase.legal_extract.defect_claimed}</div>
                  <div><strong>Demands:</strong> {activeCase.legal_extract.demands}</div>
                  <div>
                    <strong>Deadline:</strong> {formatISTDateTime(activeCase.legal_extract.deadline)}
                  </div>
                  <div>
                    <strong>Attachments:</strong> {activeCase.legal_extract.attachments.join(", ")}
                  </div>
                  <div className="mt-2 rounded-lg bg-white/70 p-2 font-semibold text-[#4C1D95] dark:bg-black/30 dark:text-purple-200">
                    Agent does not reply, assess merit, or contact the customer on legal cases.
                  </div>
                </div>
              ) : activeCase.drafts.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">
                  No automated draft generated (routed for human review).
                </div>
              ) : (
                <div className="space-y-3">
                  {activeCase.drafts.map((d) => {
                    const isEditing = editingDraftId === d.id;
                    const isBlocked = !d.validator.passed || d.approval_status === "blocked";
                    const isExecuted = d.approval_status === "executed";
                    const isRejected = d.approval_status === "rejected";

                    return (
                      <div
                        key={d.id}
                        className="rounded-xl border p-3 text-xs"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: isBlocked ? "#E5484D" : "var(--border-warm)",
                        }}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono-code rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase">
                              {d.is_public ? "PUBLIC" : "PRIVATE"} · {d.action}
                            </span>
                            <span className="font-mono-code rounded bg-black/5 px-2 py-0.5 text-[10px] dark:bg-white/10">
                              lang:{d.language}
                            </span>
                            {d.macro_id && (
                              <span className="font-mono-code rounded bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-800 dark:text-teal-200">
                                {d.macro_id}
                              </span>
                            )}
                          </div>
                          {isBlocked && (
                            <span className="rounded-full bg-[#E5484D] px-2 py-0.5 text-[10px] font-bold text-white">
                              BLOCKED BY VALIDATOR
                            </span>
                          )}
                          {isExecuted && (
                            <span className="font-mono-code rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              SENT · {d.approval_token}
                            </span>
                          )}
                          {isRejected && (
                            <span className="rounded-full bg-zinc-500 px-2 py-0.5 text-[10px] font-bold text-white">
                              REJECTED
                            </span>
                          )}
                        </div>

                        {isEditing ? (
                          <div className="space-y-2">
                            <textarea
                              value={editBuffer}
                              onChange={(e) => setEditBuffer(e.target.value)}
                              rows={4}
                              className="w-full rounded-xl border p-2 text-xs"
                              style={{
                                backgroundColor: "var(--bg-card)",
                                borderColor: "var(--border-warm)",
                              }}
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await editDraftText(activeCase.case_id, d.id, editBuffer);
                                  setEditingDraftId(null);
                                }}
                                className="rounded-lg bg-[#0F766E] px-3 py-1 font-semibold text-white"
                              >
                                Save &amp; Re-validate
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingDraftId(null)}
                                className="rounded-lg border px-3 py-1"
                                style={{ borderColor: "var(--border-warm)" }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="rounded-lg bg-[var(--bg-card)] p-2.5 leading-relaxed">
                            {d.text}
                          </p>
                        )}

                        {/* Deterministic Validator Checklist */}
                        <div className="mt-2.5 space-y-1">
                          <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                            Deterministic Validator Hook
                          </div>
                          {d.validator.checks.map((chk, idx) => (
                            <div key={idx} className="flex items-start gap-1.5 text-[11px]">
                              {chk.passed ? (
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              ) : (
                                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E5484D]" />
                              )}
                              <span>
                                <strong>{chk.rule}:</strong>{" "}
                                <span className="text-[var(--text-secondary)]">{chk.detail}</span>
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="mt-2 text-[11px] text-[var(--text-muted)]">
                          <strong>Critic note:</strong> {d.critic.note}
                        </div>

                        {!isExecuted && !isRejected && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={isBlocked || pendingActionKey === `approve:${d.id}`}
                              onClick={() => setConfirmDraft(d)}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDraftId(d.id);
                                setEditBuffer(d.text);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-semibold hover:bg-[var(--bg-subtle)]"
                              style={{ borderColor: "var(--border-warm)" }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={pendingActionKey === `reject:${d.id}`}
                              onClick={() => setRejectDraftTarget(d)}
                              className="inline-flex items-center gap-1 rounded-xl border border-[#E5484D]/50 px-3 py-1.5 font-semibold text-[#C6282E] hover:bg-[#E5484D]/10 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 9. CASE TIMELINE */}
            <section className="triage-card p-4">
              <SectionHeader
                title="9. Audit & Case Timeline"
                help="Append-only event stream recording every arrival, merge, transition, validation, and approval token."
              />
              <div className="space-y-2">
                {activeCase.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 border-l-2 pl-2.5 text-xs"
                    style={{ borderColor: "var(--accent-terracotta)" }}
                  >
                    <div>
                      <div className="font-semibold">{ev.summary}</div>
                      <div className="font-mono-code text-[10px] text-[var(--text-muted)]">
                        {ev.type} · {ev.actor} · {ev.policy_version}
                        {ev.approval_token ? ` · token:${ev.approval_token}` : ""}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                      {formatISTDateTime(ev.at)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </aside>

      {/* Approval Confirmation Modal */}
      {confirmDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="triage-card w-full max-w-md p-5">
            <div className="flex items-center gap-2 text-base font-extrabold">
              <ShieldAlert className="h-5 w-5 text-[#D95D39]" />
              Confirm Human Approval
            </div>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              Approving requests an approval token and instructs the Action Executor to perform:
            </p>
            <div className="mt-2 rounded-xl border bg-amber-500/10 p-3 text-xs font-bold" style={{ borderColor: "var(--border-warm)" }}>
              {confirmDraft.action_summary ?? `Execute ${confirmDraft.action} via ${confirmDraft.channel}`}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDraft(null)}
                className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: "var(--border-warm)" }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmDraft;
                  setConfirmDraft(null);
                  await approveDraft(activeCase.case_id, target.id);
                }}
                className="rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Confirm &amp; Issue Token
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectDraftTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="triage-card w-full max-w-md p-5">
            <div className="text-base font-extrabold">Reject Draft</div>
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="mt-3 w-full rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-warm)",
              }}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectDraftTarget(null)}
                className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: "var(--border-warm)" }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = rejectDraftTarget;
                  setRejectDraftTarget(null);
                  await rejectDraft(activeCase.case_id, target.id, rejectReason);
                }}
                className="rounded-xl bg-[#E5484D] px-4 py-1.5 text-xs font-bold text-white"
              >
                Reject Draft
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
