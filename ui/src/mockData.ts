import rawGoldQueue from "../../fixtures/gold_queue.json";
import rawConfig from "../../config/priority.v1.json";
import rawE1 from "../../evals/E1_conformal_recall.json";
import rawE2 from "../../evals/E2_queue_simulation.json";
import rawE3 from "../../evals/E3_tone_invariance.json";
import rawE5 from "../../evals/E5_injection_robustness.json";
import rawE6 from "../../evals/E6_merge_intent.json";
import {
  AuditEntrySchema,
  CaseSchema,
  EvalArtefactSchema,
  PriorityConfigSchema,
  SignalSchema,
  type AuditEntry,
  type Case,
  type EvalArtefact,
  type PriorityConfig,
  type Signal,
} from "./contract";

export interface LoadedMockBundle {
  config: PriorityConfig;
  cases: Case[];
  signals: Signal[];
  evals: Record<string, EvalArtefact | null>;
  audit: AuditEntry[];
  schemaErrors: string[];
}

function rebaseIso(offsetSecFromNow: number, nowMs: number): string {
  return new Date(nowMs + offsetSecFromNow * 1000).toISOString();
}

export function loadValidatedMockBundle(nowMs = Date.now()): LoadedMockBundle {
  const schemaErrors: string[] = [];

  const cfgRes = PriorityConfigSchema.safeParse(rawConfig);
  if (!cfgRes.success) {
    schemaErrors.push(`Config schema mismatch: ${cfgRes.error.issues[0]?.message}`);
  }
  const config: PriorityConfig = cfgRes.success
    ? cfgRes.data
    : (rawConfig as PriorityConfig);

  // Rebase timestamps relative to nowMs so timers and P(t) tick naturally
  const offsetsByCase: Record<string, number> = {
    "CASE-001": -720, // 12m ago
    "CASE-002": -420, // 7m ago
    "CASE-003": -252, // 4m 12s ago (Lakshmi)
    "CASE-004": -210, // 3m 30s ago
    "CASE-005": -180, // 3m 00s ago
    "CASE-006": -150, // 2m 30s ago
    "CASE-007": -120, // 2m 00s ago
    "CASE-008": -90,  // 1m 30s ago
    "CASE-009": -70,  // 1m 10s ago
    "CASE-010": -50,  // 50s ago
  };

  const cases: Case[] = [];
  for (const rawCase of rawGoldQueue.cases) {
    const off = offsetsByCase[rawCase.case_id] ?? -120;
    const cloned = structuredClone(rawCase) as Record<string, unknown>;
    cloned.arrived_at = rebaseIso(off, nowMs);
    const pi = cloned.priority_inputs as Record<string, unknown>;
    pi.t_last_trigger = rebaseIso(off, nowMs);
    if (cloned.next_escalation_at) {
      cloned.next_escalation_at = rebaseIso(off + 300, nowMs);
    }
    const alerts = (cloned.alerts as Array<Record<string, unknown>>) || [];
    for (const al of alerts) {
      al.sent_at = rebaseIso(off + 2, nowMs);
      if (al.acked_at) al.acked_at = rebaseIso(off + 28, nowMs);
    }

    const parsed = CaseSchema.safeParse(cloned);
    if (!parsed.success) {
      schemaErrors.push(
        `Unreadable case (${rawCase.case_id}): ${parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ")}`
      );
    } else {
      cases.push(parsed.data);
    }
  }

  const signals: Signal[] = [];
  for (const rawSig of rawGoldQueue.signals) {
    const parsed = SignalSchema.safeParse(rawSig);
    if (!parsed.success) {
      schemaErrors.push(`Signal schema mismatch (${rawSig.id}): ${parsed.error.issues[0]?.message}`);
    } else {
      signals.push(parsed.data);
    }
  }

  const audit: AuditEntry[] = [];
  for (const rawAud of rawGoldQueue.audit) {
    const parsed = AuditEntrySchema.safeParse(rawAud);
    if (parsed.success) audit.push(parsed.data);
  }

  const evalInputs: Array<[string, unknown]> = [
    ["E1", rawE1],
    ["E2", rawE2],
    ["E3", rawE3],
    ["E4", null], // Intentionally absent unless back-test artefact is added -> shows "Not yet run"
    ["E5", rawE5],
    ["E6", rawE6],
  ];
  const evals: Record<string, EvalArtefact | null> = {};
  for (const [id, raw] of evalInputs) {
    if (!raw) {
      evals[id] = null;
      continue;
    }
    const parsed = EvalArtefactSchema.safeParse(raw);
    if (parsed.success) {
      evals[id] = parsed.data;
    } else {
      schemaErrors.push(`Eval ${id} schema mismatch: ${parsed.error.issues[0]?.message}`);
      evals[id] = null;
    }
  }

  return { config, cases, signals, evals, audit, schemaErrors };
}

/**
 * Generates the 8-step replay sequence in exact original arrival order:
 * 1 Arun (#3 polite) -> 2 @divya.cooks -> 3 Lakshmi R. -> 4 Mohit Jain
 * -> 5 @techwithsam -> 6 Sunita -> 7 Law firm -> 8 Arun (#4 cancel+refund merge!)
 */
export function buildGoldReplaySteps(baseCases: Case[]): Array<{
  stepIndex: number;
  delayMs: number;
  label: string;
  action: "upsert_case" | "merge_arun_fourth";
  caseData?: Case;
}> {
  const byId = new Map(baseCases.map((c) => [c.case_id, c]));
  const arunFull = byId.get("CASE-001");
  const arunInitial: Case | undefined = arunFull
    ? {
        ...arunFull,
        messages: arunFull.messages.slice(0, 3),
        intent_state: "open_query",
        superseded_intents: [],
        lane: "P3",
        top_class: "H6",
        all_classes: ["H6"],
        reason_code: "P3|H6:delivery_status|repeat:3|polite",
        priority_inputs: {
          ...arunFull.priority_inputs,
          base_k: 200,
          rate_k: 2.5,
          modifiers: { ...arunFull.priority_inputs.modifiers, repeat_contacts: 50 },
        },
        drafts: [],
        status: "open",
        events: arunFull.events.slice(0, 1),
      }
    : undefined;

  const steps: Array<{
    stepIndex: number;
    delayMs: number;
    label: string;
    action: "upsert_case" | "merge_arun_fourth";
    caseData?: Case;
  }> = [];

  if (arunInitial) {
    steps.push({ stepIndex: 1, delayMs: 800, label: "1/8 Email: Arun Prakash (#88213 status)", action: "upsert_case", caseData: arunInitial });
  }
  const c2 = byId.get("CASE-002");
  if (c2) steps.push({ stepIndex: 2, delayMs: 3200, label: "2/8 IG: @divya.cooks (12k followers, angry)", action: "upsert_case", caseData: c2 });
  const c3 = byId.get("CASE-003");
  if (c3) steps.push({ stepIndex: 3, delayMs: 3600, label: "3/8 Web Chat: Lakshmi R. (geyser sparking!)", action: "upsert_case", caseData: c3 });
  const c4 = byId.get("CASE-004");
  if (c4) steps.push({ stepIndex: 4, delayMs: 3400, label: "4/8 Email: Mohit Jain (₹2,499 refund)", action: "upsert_case", caseData: c4 });
  const c5 = byId.get("CASE-005");
  if (c5) steps.push({ stepIndex: 5, delayMs: 3800, label: "5/8 X: @techwithsam (₹500 installer cash)", action: "upsert_case", caseData: c5 });
  const c6 = byId.get("CASE-006");
  if (c6) steps.push({ stepIndex: 6, delayMs: 3200, label: "6/8 Web Chat: Sunita (Hinglish AC remote)", action: "upsert_case", caseData: c6 });
  const c7 = byId.get("CASE-007");
  if (c7) steps.push({ stepIndex: 7, delayMs: 4000, label: "7/8 Email: Law Firm (Legal Notice PDF)", action: "upsert_case", caseData: c7 });
  if (arunFull) {
    steps.push({ stepIndex: 8, delayMs: 4200, label: "8/8 Email: Arun Prakash (+10m Cancel & Refund -> merges ×4)", action: "merge_arun_fourth", caseData: arunFull });
  }
  return steps;
}

const TEST_SPAWN_TEMPLATES = [
  {
    display_name: "Karthikeyan N.",
    channel: "web_chat" as const,
    text: "mixer wire getting very hot and emitting smoke while grinding!",
    top_class: "H1" as const,
    lane: "P0" as const,
    language: "en",
    emotion: { label: "Worried", score_1_to_5: 2 },
    score: 0.94,
    abstained: false,
  },
  {
    display_name: "@chennai_foodie",
    channel: "instagram" as const,
    text: "Delivery delayed by 5 days!! Zero response from support #disappointed",
    top_class: "H4" as const,
    lane: "P2" as const,
    language: "en",
    emotion: { label: "Angry", score_1_to_5: 4 },
    score: 0.06,
    abstained: false,
  },
  {
    display_name: "Priya T.",
    channel: "web_chat" as const,
    text: "kettle lid thoda loose lag raha hai, steam side se aa raha hai",
    top_class: "H1" as const,
    lane: "HUMAN_TRIAGE" as const,
    language: "hi-en",
    emotion: { label: "Unsure", score_1_to_5: 2 },
    score: 0.70,
    abstained: true,
  },
  {
    display_name: "Anand Kumar",
    channel: "email" as const,
    text: "Order #89550 induction stove delivered without warranty card, please send copy.",
    top_class: "H7" as const,
    lane: "P4" as const,
    language: "en",
    emotion: { label: "Polite", score_1_to_5: 1 },
    score: 0.01,
    abstained: false,
  },
];

let spawnCounter = 100;

export function createSpawnedTestCase(
  config: PriorityConfig,
  nowMs: number,
  nextSeq: number
): Case {
  spawnCounter += 1;
  const tpl = TEST_SPAWN_TEMPLATES[spawnCounter % TEST_SPAWN_TEMPLATES.length];
  const nowIso = new Date(nowMs).toISOString();
  const classCfg = config.classes[tpl.top_class] ?? {
    label: tpl.top_class,
    default_lane: tpl.lane,
    base_k: 200,
    rate_k_per_min: 2.5,
    owner_group: "support",
    bypass_queue: false,
  };
  const caseId = `CASE-SPAWN-${spawnCounter}`;

  return {
    case_id: caseId,
    arrival_seq: nextSeq,
    customer: {
      display_name: tpl.display_name,
      handles: [`${tpl.display_name.toLowerCase().replace(/[^a-z0-9]/g, "")}@demo`],
      hard_keys: [`spawn:${caseId}`],
    },
    channels: [tpl.channel],
    messages: [
      {
        id: `MSG-SPAWN-${spawnCounter}`,
        channel: tpl.channel,
        text: tpl.text,
        at: nowIso,
        hard_keys_matched: [`spawn:${caseId}`],
        extraction: {
          language: tpl.language,
          script: "Latin",
          hazard_classes: [
            {
              class: tpl.top_class,
              evidence_spans: [
                {
                  text: tpl.text.slice(0, Math.min(36, tpl.text.length)),
                  start: 0,
                  end: Math.min(36, tpl.text.length),
                },
              ],
            },
          ],
          product_category: "home_appliance",
          model_if_stated: null,
          order_ids: [],
          claimed_amounts: [],
          claimed_dates: [],
          vulnerable_persons: { flag: false, evidence: null },
          intent: tpl.top_class === "H1" ? "safety_report" : "open_query",
          explicit_deadline: null,
          request_type: "spawned_test",
          emotion_register: tpl.emotion,
          public: tpl.channel === "instagram",
          engagement_snapshot:
            tpl.channel === "instagram"
              ? { likes: 14, replies: 3, shares: 1, followers: 1800, at: nowIso, velocity_per_min: 2.1 }
              : null,
        },
      },
    ],
    events: [
      {
        id: `EVT-SPAWN-${spawnCounter}`,
        type: "arrival",
        at: nowIso,
        actor: `ingest-${tpl.channel}`,
        summary: `Spawned test complaint arrived via ${tpl.channel}`,
        policy_version: config.policy_version,
      },
    ],
    intent_state: tpl.top_class === "H1" ? "safety_report" : "open_query",
    superseded_intents: [],
    intent_conflict: false,
    lane: tpl.lane,
    top_class: tpl.top_class,
    all_classes: [tpl.top_class],
    reason_code: `${tpl.lane}|${tpl.top_class}:spawned_test|${tpl.language}`,
    esi_decision_step: tpl.top_class === "H1" ? 1 : 4,
    priority_inputs: {
      base_k: tpl.abstained ? 720 : classCfg.base_k,
      rate_k: tpl.abstained ? 10 : classCfg.rate_k_per_min,
      t_last_trigger: nowIso,
      modifiers: {
        repeat_contacts: 0,
        deadline_proximity: 0,
        engagement_velocity: tpl.channel === "instagram" ? 21 : 0,
        vulnerable: 0,
        multi_team: 0,
      },
    },
    safety: {
      score: tpl.score,
      threshold: config.conformal.threshold,
      alpha: config.conformal.alpha,
      abstained: tpl.abstained,
    },
    bypass_queue: classCfg.bypass_queue && !tpl.abstained,
    owner_group: classCfg.owner_group,
    visibility: "all",
    alerts:
      tpl.lane === "P0"
        ? [
            {
              id: `ALT-SPAWN-${spawnCounter}`,
              owner: "Ramesh Iyer (Safety Lead)",
              role: "primary",
              channel: "slack",
              sent_at: nowIso,
              acked_at: null,
            },
          ]
        : [],
    escalation_step: tpl.lane === "P0" ? 1 : 0,
    next_escalation_at: tpl.lane === "P0" ? new Date(nowMs + 300_000).toISOString() : null,
    record_check: {
      status: "record_incomplete",
      customer_claim: tpl.text,
      record_says: "Synthetic test complaint — awaiting order ID verification",
      record_ref: null,
      shipment_state: null,
    },
    possible_links: [],
    legal_extract: null,
    drafts:
      tpl.lane === "HUMAN_TRIAGE"
        ? []
        : [
            {
              id: `DRF-SPAWN-${spawnCounter}`,
              channel: tpl.channel,
              is_public: tpl.channel === "instagram",
              language: tpl.language,
              text:
                tpl.top_class === "H1"
                  ? "Please switch off and unplug the appliance immediately and do not use it. Our safety specialist is being assigned right away."
                  : tpl.channel === "instagram"
                    ? "We're sorry for the delay. Please DM us your order ID so our support team can check this privately."
                    : "Thank you for contacting us! We're checking this and will follow up shortly.",
              macro_id: tpl.top_class === "H1" ? "SAFETY_GENERAL_HOLD_V1" : null,
              action: "reply",
              action_summary: `Send ${tpl.channel} reply to ${tpl.display_name}`,
              validator: {
                passed: true,
                violations: [],
                checks: [
                  { rule: "No liability admission", passed: true, detail: "Verified" },
                  { rule: "No PII leak", passed: true, detail: "Verified" },
                ],
              },
              critic: { passed: true, note: "Ready for human approval." },
              approval_status: "pending",
              approval_token: null,
            },
          ],
    trace: [
      { node: "Ingest + Normalise", eve_feature: `channel:${tpl.channel}`, quarantined: true, status: "ok", latency_ms: 10, input: { text: tpl.text }, output: { msg_id: `MSG-SPAWN-${spawnCounter}` } },
      { node: "Quarantined Extractor", eve_feature: "subagent:extractor (NO TOOLS)", quarantined: true, status: "ok", latency_ms: 145, input: { text: tpl.text }, output: { hazard_classes: [tpl.top_class], language: tpl.language } },
      { node: "Conformal Safety Scorer", eve_feature: "tool:safety_scorer", quarantined: false, status: tpl.abstained ? "abstained" : "ok", latency_ms: 18, input: {}, output: { score: tpl.score, threshold: config.conformal.threshold, abstained: tpl.abstained } },
      { node: "Policy Engine", eve_feature: "tool:compute_priority", quarantined: false, status: tpl.abstained ? "abstained" : "ok", latency_ms: 3, input: { top_class: tpl.top_class }, output: { lane: tpl.lane } },
    ],
    assignee: null,
    arrived_at: nowIso,
    status: "pending_approval",
  };
}
