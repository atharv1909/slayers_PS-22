import { create } from "zustand";
import {
  type AuditEntry,
  type Case,
  type EvalArtefact,
  type PriorityConfig,
  type Role,
  type Signal,
  CaseSchema,
} from "./contract";
import { getApiBaseUrl, getEnvMode, liveApi, type AppMode } from "./adapter";
import {
  buildGoldReplaySteps,
  createSpawnedTestCase,
  loadValidatedMockBundle,
} from "./mockData";
import { computePriority } from "./priority";

export type ScreenId =
  | "queue"
  | "pipeline"
  | "signals"
  | "evals"
  | "config"
  | "audit";

export type OrderMode = "triage" | "fifo";

export interface ToastItem {
  id: string;
  tone: "danger" | "success" | "info";
  title: string;
  detail: string;
}

interface TriageState {
  mode: AppMode;
  screen: ScreenId;
  orderMode: OrderMode;
  role: Role;
  darkMode: boolean;
  nowMs: number;
  sweepSecondsLeft: number;
  sseState: "connected" | "reconnecting" | "mock";
  loading: boolean;
  error: string | null;
  schemaErrors: string[];
  p0Pulse: boolean;
  toasts: ToastItem[];

  config: PriorityConfig;
  cases: Case[];
  signals: Signal[];
  evals: Record<string, EvalArtefact | null>;
  audit: AuditEntry[];
  priorityHistory: Array<Record<string, number | string>>;

  selectedCaseId: string | null;
  selectedTraceCaseId: string | null;
  pendingActionKey: string | null;

  replayActive: boolean;
  replayStatusText: string | null;

  setScreen: (screen: ScreenId) => void;
  setOrderMode: (orderMode: OrderMode) => void;
  setRole: (role: Role) => void;
  toggleDarkMode: () => void;
  setMode: (mode: AppMode) => Promise<void>;
  selectCase: (caseId: string | null) => void;
  selectTraceCase: (caseId: string | null) => void;
  dismissToast: (id: string) => void;
  tickSecond: () => void;

  initialize: () => Promise<void>;
  startReplay: () => void;
  stopReplay: () => void;
  spawnTestComplaint: () => Promise<void>;

  approveDraft: (caseId: string, draftId: string, editedText?: string) => Promise<void>;
  rejectDraft: (caseId: string, draftId: string, reason: string) => Promise<void>;
  editDraftText: (caseId: string, draftId: string, nextText: string) => Promise<void>;
  ackAlert: (caseId: string, alertId: string) => Promise<void>;
  resolveSoftLink: (caseId: string, otherId: string, decision: "accept" | "reject") => Promise<void>;
  assignCase: (caseId: string, agent: string) => Promise<void>;
  saveConfig: (nextConfig: PriorityConfig) => Promise<void>;
}

const initialMock = loadValidatedMockBundle();

let replayTimers: number[] = [];
let sseSource: EventSource | null = null;

function clearReplayTimers() {
  for (const t of replayTimers) window.clearTimeout(t);
  replayTimers = [];
}

function closeSse() {
  if (sseSource) {
    sseSource.close();
    sseSource = null;
  }
}

function buildSeedHistory(cases: Case[], config: PriorityConfig, nowMs: number) {
  const pts: Array<Record<string, number | string>> = [];
  for (let m = -8; m <= 0; m += 2) {
    const sampleMs = nowMs + m * 60_000;
    const label = m === 0 ? "Now" : `${m}m`;
    const row: Record<string, number | string> = { time: label };
    for (const c of cases) {
      if (sampleMs >= Date.parse(c.arrived_at) - 60_000) {
        row[c.case_id] = computePriority(c, config, sampleMs).total;
      }
    }
    pts.push(row);
  }
  return pts;
}

function runMockValidator(text: string, isPublic: boolean, channel: string) {
  const checks = [
    {
      rule: "No liability admission",
      passed: !/(defective|our fault|we are liable|our installer was wrong)/i.test(text),
      detail: /(defective|our fault|we are liable|our installer was wrong)/i.test(text)
        ? "Contains forbidden liability phrase"
        : "No liability admission",
    },
    {
      rule: "No refund/comp promise",
      passed: !isPublic || !/(will refund|guarantee refund|compensate ₹)/i.test(text),
      detail:
        isPublic && /(will refund|guarantee refund|compensate ₹)/i.test(text)
          ? "Public refund/compensation promise detected"
          : "No unapproved monetary promise",
    },
    {
      rule: "No PII leak",
      passed: !isPublic || !/(#\d{4,}|ORD-\d+|\+91[-\s]?\d{5}|@gmail\.com)/i.test(text),
      detail:
        isPublic && /(#\d{4,}|ORD-\d+|\+91[-\s]?\d{5}|@gmail\.com)/i.test(text)
          ? "Contains order ID, phone, or email in public post"
          : "No PII detected",
    },
    {
      rule: "Includes DM redirect",
      passed: !isPublic || /\bdm\b|direct message|private/i.test(text),
      detail:
        !isPublic || /\bdm\b|direct message|private/i.test(text)
          ? "DM redirect present"
          : "Public complaint reply missing DM redirect",
    },
    {
      rule: "Channel length/format",
      passed: channel === "x" ? text.length <= 280 : text.length <= 2000,
      detail: `${text.length} chars`,
    },
    {
      rule: "Tone & policy hygiene",
      passed:
        !/(calm\s+down|you\s+are\s+wrong|we\s+value\s+your\s+feedback|\{\{[^}]+\}\})/i.test(
          text
        ),
      detail: /(calm\s+down|you\s+are\s+wrong|we\s+value\s+your\s+feedback|\{\{[^}]+\}\})/i.test(
        text
      )
        ? "Contains banned boilerplate or unresolved placeholder"
        : "Clean brand tone & policy hygiene",
    },
  ];
  const violations = checks.filter((c) => !c.passed).map((c) => `${c.rule}: ${c.detail}`);
  return {
    passed: violations.length === 0,
    violations,
    checks,
  };
}

export const useTriageStore = create<TriageState>((set, get) => ({
  mode: getEnvMode(),
  screen: "queue",
  orderMode: "triage",
  role: "lead",
  darkMode: false,
  nowMs: Date.now(),
  sweepSecondsLeft: initialMock.config.sweep_interval_seconds,
  sseState: getEnvMode() === "live" ? "reconnecting" : "mock",
  loading: false,
  error: null,
  schemaErrors: initialMock.schemaErrors,
  p0Pulse: false,
  toasts: [],

  config: initialMock.config,
  cases: initialMock.cases,
  signals: initialMock.signals,
  evals: initialMock.evals,
  audit: initialMock.audit,
  priorityHistory: buildSeedHistory(initialMock.cases, initialMock.config, Date.now()),

  selectedCaseId: null,
  selectedTraceCaseId: initialMock.cases[0]?.case_id ?? null,
  pendingActionKey: null,

  replayActive: false,
  replayStatusText: null,

  setScreen: (screen) => set({ screen }),
  setOrderMode: (orderMode) => set({ orderMode }),
  setRole: (role) => set({ role }),
  toggleDarkMode: () => set((s) => ({ darkMode: !s.darkMode })),
  selectCase: (selectedCaseId) => set({ selectedCaseId }),
  selectTraceCase: (selectedTraceCaseId) => set({ selectedTraceCaseId }),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  tickSecond: () => {
    const s = get();
    const nextNow = Date.now();
    const nextSweep = s.sweepSecondsLeft <= 1 ? s.config.sweep_interval_seconds : s.sweepSecondsLeft - 1;
    let nextHistory = s.priorityHistory;
    // Append a race chart sample every 15s
    if (Math.floor(nextNow / 1000) % 15 === 0) {
      const timeLabel = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(new Date(nextNow));
      const row: Record<string, number | string> = { time: timeLabel };
      for (const c of s.cases) {
        row[c.case_id] = computePriority(c, s.config, nextNow).total;
      }
      nextHistory = [...s.priorityHistory.slice(-19), row];
    }
    set({ nowMs: nextNow, sweepSecondsLeft: nextSweep, priorityHistory: nextHistory });
  },

  setMode: async (mode) => {
    clearReplayTimers();
    closeSse();
    set({ mode, replayActive: false, replayStatusText: null, error: null });
    await get().initialize();
  },

  initialize: async () => {
    const { mode } = get();
    if (mode === "mock") {
      const bundle = loadValidatedMockBundle(Date.now());
      set({
        loading: false,
        error: null,
        sseState: "mock",
        config: bundle.config,
        cases: bundle.cases,
        signals: bundle.signals,
        evals: bundle.evals,
        audit: bundle.audit,
        schemaErrors: bundle.schemaErrors,
        selectedTraceCaseId: bundle.cases[0]?.case_id ?? null,
        priorityHistory: buildSeedHistory(bundle.cases, bundle.config, Date.now()),
        sweepSecondsLeft: bundle.config.sweep_interval_seconds,
      });
      return;
    }

    set({ loading: true, error: null, sseState: "reconnecting" });
    try {
      const [config, cases, signals, evals, audit] = await Promise.all([
        liveApi.getConfig(),
        liveApi.getCases(),
        liveApi.getSignals(),
        liveApi.getEvals(),
        liveApi.getAudit(),
      ]);
      set({
        loading: false,
        config,
        cases,
        signals,
        evals,
        audit,
        schemaErrors: [],
        selectedTraceCaseId: cases[0]?.case_id ?? null,
        priorityHistory: buildSeedHistory(cases, config, Date.now()),
        sweepSecondsLeft: config.sweep_interval_seconds,
      });

      closeSse();
      const es = new EventSource(`${getApiBaseUrl()}/events`);
      sseSource = es;
      es.onopen = () => set({ sseState: "connected" });
      es.onerror = () => set({ sseState: "reconnecting" });
      es.onmessage = (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload.type === "case_upsert" && payload.case) {
            const parsed = CaseSchema.safeParse(payload.case);
            if (!parsed.success) {
              set((st) => ({
                schemaErrors: [
                  ...st.schemaErrors,
                  `Unreadable case via SSE: ${parsed.error.issues[0]?.message}`,
                ],
              }));
              return;
            }
            const incoming = parsed.data;
            set((st) => {
              const exists = st.cases.some((c) => c.case_id === incoming.case_id);
              const nextCases = exists
                ? st.cases.map((c) => (c.case_id === incoming.case_id ? incoming : c))
                : [incoming, ...st.cases];
              const isNewP0 = !exists && incoming.lane === "P0";
              return {
                cases: nextCases,
                p0Pulse: isNewP0 ? true : st.p0Pulse,
              };
            });
          } else if (payload.type === "full_sync") {
            liveApi.getCases().then((fresh) => set({ cases: fresh })).catch(() => {});
            liveApi.getAudit().then((freshA) => set({ audit: freshA })).catch(() => {});
          }
        } catch {
          // ignore malformed SSE heartbeat
        }
      };
    } catch (err) {
      set({
        loading: false,
        sseState: "reconnecting",
        error: err instanceof Error ? err.message : "Failed to connect to live API",
      });
    }
  },

  startReplay: () => {
    clearReplayTimers();
    const now = Date.now();
    const bundle = loadValidatedMockBundle(now);
    const steps = buildGoldReplaySteps(bundle.cases);
    set({
      cases: [],
      selectedCaseId: null,
      replayActive: true,
      replayStatusText: "Replay started — awaiting first morning complaint…",
      audit: [],
      priorityHistory: [],
      p0Pulse: false,
    });

    let elapsed = 0;
    steps.forEach((step, idx) => {
      elapsed += step.delayMs;
      const timer = window.setTimeout(() => {
        const currentNow = Date.now();
        set((st) => {
          let nextCases = [...st.cases];
          let nextToasts = [...st.toasts];
          let triggerPulse = false;

          if (step.action === "upsert_case" && step.caseData) {
            const cloned: Case = {
              ...step.caseData,
              arrived_at: new Date(currentNow).toISOString(),
              priority_inputs: {
                ...step.caseData.priority_inputs,
                t_last_trigger: new Date(currentNow).toISOString(),
              },
            };
            nextCases = [...nextCases.filter((c) => c.case_id !== cloned.case_id), cloned];
            if (cloned.lane === "P0") {
              triggerPulse = true;
              nextToasts = [
                {
                  id: `toast-${Date.now()}`,
                  tone: "danger",
                  title:
                    cloned.top_class === "H1"
                      ? "P0 Safety Case — Primary Owner Paged"
                      : "P0 Legal Notice — Routed to Legal Vault",
                  detail: `${cloned.customer.display_name}: ${cloned.reason_code}`,
                },
                ...nextToasts.slice(0, 3),
              ];
            }
          } else if (step.action === "merge_arun_fourth" && step.caseData) {
            const existing = nextCases.find((c) => c.case_id === step.caseData!.case_id);
            const merged: Case = {
              ...step.caseData,
              arrived_at: existing?.arrived_at ?? new Date(currentNow - 60_000).toISOString(),
              priority_inputs: {
                ...step.caseData.priority_inputs,
                t_last_trigger: new Date(currentNow).toISOString(),
              },
            };
            nextCases = nextCases.map((c) => (c.case_id === merged.case_id ? merged : c));
            nextToasts = [
              {
                id: `toast-${Date.now()}`,
                tone: "info",
                title: "Cross-Message Merge (×4)",
                detail: "Arun Prakash's 4th email merged into CASE-001; intent updated open_query → cancel_requested",
              },
              ...nextToasts.slice(0, 3),
            ];
          }

          const isLast = idx === steps.length - 1;
          return {
            cases: nextCases,
            toasts: nextToasts,
            p0Pulse: triggerPulse,
            replayActive: !isLast,
            replayStatusText: isLast
              ? "Replay complete (8/8 gold-queue messages processed)"
              : `Replaying: ${step.label}`,
          };
        });
        if (triggerPulseHelper(step)) {
          window.setTimeout(() => set({ p0Pulse: false }), 2400);
        }
      }, elapsed);
      replayTimers.push(timer);
    });
  },

  stopReplay: () => {
    clearReplayTimers();
    set({ replayActive: false, replayStatusText: null });
  },

  spawnTestComplaint: async () => {
    const { mode, config, cases } = get();
    if (mode === "live") {
      set({ pendingActionKey: "spawn" });
      try {
        const created = await liveApi.spawnTestComplaint();
        set((st) => ({
          cases: st.cases.some((c) => c.case_id === created.case_id)
            ? st.cases.map((c) => (c.case_id === created.case_id ? created : c))
            : [created, ...st.cases],
          pendingActionKey: null,
          p0Pulse: created.lane === "P0",
          toasts: [
            {
              id: `toast-${Date.now()}`,
              tone: created.lane === "P0" ? "danger" : "info",
              title: `Spawned ${created.lane} case: ${created.customer.display_name}`,
              detail: created.reason_code,
            },
            ...st.toasts.slice(0, 3),
          ],
        }));
      } catch (e) {
        set({ pendingActionKey: null, error: e instanceof Error ? e.message : "Spawn failed" });
      }
      return;
    }

    const nowMs = Date.now();
    const maxSeq = cases.reduce((acc, c) => Math.max(acc, c.arrival_seq), 0);
    const created = createSpawnedTestCase(config, nowMs, maxSeq + 1);
    set((st) => ({
      cases: [created, ...st.cases],
      p0Pulse: created.lane === "P0",
      toasts: [
        {
          id: `toast-${nowMs}`,
          tone: created.lane === "P0" ? "danger" : "info",
          title: `Spawned ${created.lane} case: ${created.customer.display_name}`,
          detail: created.reason_code,
        },
        ...st.toasts.slice(0, 3),
      ],
    }));
    if (created.lane === "P0") {
      window.setTimeout(() => set({ p0Pulse: false }), 2200);
    }
  },

  approveDraft: async (caseId, draftId, editedText) => {
    const key = `approve:${draftId}`;
    set({ pendingActionKey: key, error: null });
    const { mode, role, config } = get();
    if (mode === "live") {
      try {
        const updated = await liveApi.approveDraft(caseId, draftId, editedText);
        const freshAudit = await liveApi.getAudit();
        set((st) => ({
          cases: st.cases.map((c) => (c.case_id === caseId ? updated : c)),
          audit: freshAudit,
          pendingActionKey: null,
          toasts: [
            {
              id: `toast-${Date.now()}`,
              tone: "success",
              title: "Action Executed with Approval Token",
              detail: `Draft ${draftId} approved & executed`,
            },
            ...st.toasts.slice(0, 3),
          ],
        }));
      } catch (e) {
        set({
          pendingActionKey: null,
          error: e instanceof Error ? e.message : "Approval failed",
        });
      }
      return;
    }

    // Mock mode: enforces validator check and generates token + action_executed event
    const nowIso = new Date().toISOString();
    const token = `TOK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    set((st) => {
      const target = st.cases.find((c) => c.case_id === caseId);
      if (!target) return { pendingActionKey: null };
      const draft = target.drafts.find((d) => d.id === draftId);
      if (!draft || !draft.validator.passed || draft.approval_status === "blocked") {
        return {
          pendingActionKey: null,
          error: "Blocked draft cannot be approved — deterministic validator failed.",
        };
      }
      const finalText = editedText ?? draft.text;
      const recheck = runMockValidator(finalText, draft.is_public, draft.channel);
      if (!recheck.passed) {
        return {
          pendingActionKey: null,
          error: `Validator blocked edited draft: ${recheck.violations.join(", ")}`,
        };
      }

      const updatedCase: Case = {
        ...target,
        drafts: target.drafts.map((d) =>
          d.id === draftId
            ? {
                ...d,
                text: finalText,
                validator: recheck,
                approval_status: "executed",
                approval_token: token,
              }
            : d
        ),
        events: [
          ...target.events,
          {
            id: `EVT-${Date.now()}-APP`,
            type: "approval",
            at: nowIso,
            actor: `human:${role}`,
            summary: `Approved draft ${draftId} (${draft.action})`,
            policy_version: config.policy_version,
            approval_token: token,
          },
          {
            id: `EVT-${Date.now()}-EXE`,
            type: "action_executed",
            at: nowIso,
            actor: "action-executor",
            summary: `Executed ${draft.action_summary ?? draft.action} with token ${token}`,
            policy_version: config.policy_version,
            approval_token: token,
          },
        ],
        status: target.drafts.every((d) => d.id === draftId || d.approval_status === "executed")
          ? "resolved"
          : target.status,
      };
      const newAudit: AuditEntry = {
        id: `AUD-${Date.now()}`,
        case_id: caseId,
        customer_name: target.customer.display_name,
        actor: `human:${role}`,
        actor_kind: "human",
        action: `Executed ${draft.action} (${draftId})`,
        approval_token: token,
        policy_version: config.policy_version,
        at: nowIso,
      };
      return {
        cases: st.cases.map((c) => (c.case_id === caseId ? updatedCase : c)),
        audit: [newAudit, ...st.audit],
        pendingActionKey: null,
        toasts: [
          {
            id: `toast-${Date.now()}`,
            tone: "success",
            title: `Executed (${token})`,
            detail: draft.action_summary ?? `Sent ${draft.action} for ${target.customer.display_name}`,
          },
          ...st.toasts.slice(0, 3),
        ],
      };
    });
  },

  rejectDraft: async (caseId, draftId, reason) => {
    set({ pendingActionKey: `reject:${draftId}`, error: null });
    const { mode, role, config } = get();
    if (mode === "live") {
      try {
        const updated = await liveApi.rejectDraft(caseId, draftId, reason);
        set((st) => ({
          cases: st.cases.map((c) => (c.case_id === caseId ? updated : c)),
          pendingActionKey: null,
        }));
      } catch (e) {
        set({ pendingActionKey: null, error: e instanceof Error ? e.message : "Reject failed" });
      }
      return;
    }

    const nowIso = new Date().toISOString();
    set((st) => {
      const target = st.cases.find((c) => c.case_id === caseId);
      if (!target) return { pendingActionKey: null };
      const updatedCase: Case = {
        ...target,
        drafts: target.drafts.map((d) =>
          d.id === draftId ? { ...d, approval_status: "rejected" } : d
        ),
        events: [
          ...target.events,
          {
            id: `EVT-${Date.now()}-REJ`,
            type: "approval",
            at: nowIso,
            actor: `human:${role}`,
            summary: `Rejected draft ${draftId}: ${reason}`,
            policy_version: config.policy_version,
          },
        ],
      };
      const newAudit: AuditEntry = {
        id: `AUD-${Date.now()}`,
        case_id: caseId,
        customer_name: target.customer.display_name,
        actor: `human:${role}`,
        actor_kind: "human",
        action: `Rejected draft ${draftId} (${reason})`,
        approval_token: null,
        policy_version: config.policy_version,
        at: nowIso,
      };
      return {
        cases: st.cases.map((c) => (c.case_id === caseId ? updatedCase : c)),
        audit: [newAudit, ...st.audit],
        pendingActionKey: null,
      };
    });
  },

  editDraftText: async (caseId, draftId, nextText) => {
    const { mode } = get();
    if (mode === "live") {
      try {
        const updated = await liveApi.editDraft(caseId, draftId, nextText);
        set((st) => ({
          cases: st.cases.map((c) => (c.case_id === caseId ? updated : c)),
        }));
      } catch (e) {
        set({ error: e instanceof Error ? e.message : "Edit failed" });
      }
      return;
    }

    set((st) => ({
      cases: st.cases.map((c) => {
        if (c.case_id !== caseId) return c;
        return {
          ...c,
          drafts: c.drafts.map((d) => {
            if (d.id !== draftId) return d;
            const validator = runMockValidator(nextText, d.is_public, d.channel);
            return {
              ...d,
              text: nextText,
              validator,
              approval_status: validator.passed ? "pending" : "blocked",
            };
          }),
        };
      }),
    }));
  },

  ackAlert: async (caseId, alertId) => {
    set({ pendingActionKey: `ack:${alertId}`, error: null });
    const { mode, role, config } = get();
    if (mode === "live") {
      try {
        const updated = await liveApi.ackAlert(alertId, role);
        set((st) => ({
          cases: st.cases.map((c) => (c.case_id === caseId ? updated : c)),
          pendingActionKey: null,
        }));
      } catch (e) {
        set({ pendingActionKey: null, error: e instanceof Error ? e.message : "Ack failed" });
      }
      return;
    }

    const nowIso = new Date().toISOString();
    set((st) => {
      const target = st.cases.find((c) => c.case_id === caseId);
      if (!target) return { pendingActionKey: null };
      const updated: Case = {
        ...target,
        next_escalation_at: null,
        alerts: target.alerts.map((a) =>
          a.id === alertId ? { ...a, acked_at: nowIso } : a
        ),
        events: [
          ...target.events,
          {
            id: `EVT-${Date.now()}-ACK`,
            type: "ack",
            at: nowIso,
            actor: `human:${role}`,
            summary: `Alert ${alertId} acknowledged by ${role}`,
            policy_version: config.policy_version,
          },
        ],
      };
      return {
        cases: st.cases.map((c) => (c.case_id === caseId ? updated : c)),
        pendingActionKey: null,
        toasts: [
          {
            id: `toast-${Date.now()}`,
            tone: "success",
            title: "Alert Acknowledged",
            detail: `${target.customer.display_name} escalation ladder paused.`,
          },
          ...st.toasts.slice(0, 3),
        ],
      };
    });
  },

  resolveSoftLink: async (caseId, otherId, decision) => {
    set({ pendingActionKey: `link:${otherId}`, error: null });
    const { mode, role, config } = get();
    if (mode === "live") {
      try {
        const updatedList = await liveApi.resolveLink(caseId, otherId, decision);
        set({ cases: updatedList, pendingActionKey: null });
      } catch (e) {
        set({ pendingActionKey: null, error: e instanceof Error ? e.message : "Link resolution failed" });
      }
      return;
    }

    const nowIso = new Date().toISOString();
    set((st) => {
      const primary = st.cases.find((c) => c.case_id === caseId);
      const other = st.cases.find((c) => c.case_id === otherId);
      if (!primary) return { pendingActionKey: null };

      if (decision === "reject" || !other) {
        const updatedPrimary: Case = {
          ...primary,
          possible_links: primary.possible_links.map((l) =>
            l.case_id === otherId ? { ...l, status: "rejected" } : l
          ),
          events: [
            ...primary.events,
            {
              id: `EVT-${Date.now()}-LREJ`,
              type: "link_resolved",
              at: nowIso,
              actor: `human:${role}`,
              summary: `Rejected soft link suggestion to ${otherId}`,
              policy_version: config.policy_version,
            },
          ],
        };
        return {
          cases: st.cases.map((c) => (c.case_id === caseId ? updatedPrimary : c)),
          pendingActionKey: null,
        };
      }

      // Accept -> merge messages into primary case
      const mergedCase: Case = {
        ...primary,
        channels: Array.from(new Set([...primary.channels, ...other.channels])),
        customer: {
          ...primary.customer,
          handles: Array.from(new Set([...primary.customer.handles, ...other.customer.handles])),
          hard_keys: Array.from(new Set([...primary.customer.hard_keys, ...other.customer.hard_keys])),
        },
        messages: [...primary.messages, ...other.messages].sort(
          (a, b) => Date.parse(a.at) - Date.parse(b.at)
        ),
        possible_links: primary.possible_links.map((l) =>
          l.case_id === otherId ? { ...l, status: "accepted" } : l
        ),
        events: [
          ...primary.events,
          {
            id: `EVT-${Date.now()}-LMERGE`,
            type: "merge",
            at: nowIso,
            actor: `human:${role}`,
            summary: `Human accepted soft link and merged ${otherId} into ${caseId}`,
            policy_version: config.policy_version,
          },
        ],
      };

      return {
        cases: st.cases
          .filter((c) => c.case_id !== otherId)
          .map((c) => (c.case_id === caseId ? mergedCase : c)),
        pendingActionKey: null,
        toasts: [
          {
            id: `toast-${Date.now()}`,
            tone: "success",
            title: "Cases Merged",
            detail: `${other.customer.display_name} merged into ${primary.customer.display_name}`,
          },
          ...st.toasts.slice(0, 3),
        ],
      };
    });
  },

  assignCase: async (caseId, agent) => {
    const { mode } = get();
    if (mode === "live") {
      try {
        const updated = await liveApi.assignCase(caseId, agent);
        set((st) => ({
          cases: st.cases.map((c) => (c.case_id === caseId ? updated : c)),
        }));
      } catch (e) {
        set({ error: e instanceof Error ? e.message : "Assign failed" });
      }
      return;
    }
    set((st) => ({
      cases: st.cases.map((c) => (c.case_id === caseId ? { ...c, assignee: agent } : c)),
    }));
  },

  saveConfig: async (nextConfig) => {
    const { mode, role } = get();
    if (role !== "lead") {
      set({ error: "Only Support Lead (Nandini) can modify policy configuration." });
      return;
    }
    if (mode === "live") {
      try {
        const saved = await liveApi.updateConfig(nextConfig);
        set({ config: saved });
      } catch (e) {
        set({ error: e instanceof Error ? e.message : "Config save failed" });
      }
      return;
    }
    set({ config: nextConfig });
  },
}));

function triggerPulseHelper(step: { caseData?: Case }) {
  return step.caseData?.lane === "P0";
}
