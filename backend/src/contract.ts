import { z } from "zod";

export const HazardClassSchema = z.enum(["H1", "H2", "H3", "H4", "H5", "H6", "H7"]);
export type HazardClass = z.infer<typeof HazardClassSchema>;

export const ChannelSchema = z.enum(["email", "web_chat", "instagram", "x"]);
export type Channel = z.infer<typeof ChannelSchema>;

export const LaneSchema = z.enum(["P0", "P1", "P2", "P3", "P4", "HUMAN_TRIAGE"]);
export type Lane = z.infer<typeof LaneSchema>;

export const BoardColumnSchema = z.enum([
  "P0_SAFETY",
  "P0_LEGAL",
  "P1",
  "P2",
  "P3",
  "P4",
  "HUMAN_TRIAGE",
]);
export type BoardColumn = z.infer<typeof BoardColumnSchema>;

export const IntentStateSchema = z.enum([
  "open_query",
  "refund_requested",
  "cancel_requested",
  "replacement_requested",
  "safety_report",
  "legal",
  "resolved",
]);
export type IntentState = z.infer<typeof IntentStateSchema>;

export const RoleSchema = z.enum(["agent", "lead", "safety", "legal", "vigilance"]);
export type Role = z.infer<typeof RoleSchema>;

export const EvidenceSpanSchema = z.object({
  text: z.string(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
});

export const HazardMatchSchema = z.object({
  class: HazardClassSchema,
  evidence_spans: z.array(EvidenceSpanSchema),
});

export const EngagementPointSchema = z.object({
  at: z.string(),
  likes: z.number().int().nonnegative(),
  replies: z.number().int().nonnegative(),
  shares: z.number().int().nonnegative(),
});

export const EngagementSnapshotSchema = z.object({
  likes: z.number().int().nonnegative(),
  replies: z.number().int().nonnegative(),
  shares: z.number().int().nonnegative(),
  followers: z.number().int().nonnegative(),
  at: z.string(),
  velocity_per_min: z.number().nonnegative().optional(),
  history: z.array(EngagementPointSchema).optional(),
});

export const ExtractionSchema = z.object({
  language: z.string(),
  script: z.string(),
  hazard_classes: z.array(HazardMatchSchema),
  product_category: z.string().nullable(),
  model_if_stated: z.string().nullable(),
  order_ids: z.array(z.string()),
  claimed_amounts: z.array(z.string()),
  claimed_dates: z.array(z.string()),
  vulnerable_persons: z.object({
    flag: z.boolean(),
    evidence: z.string().nullable(),
  }),
  intent: IntentStateSchema,
  explicit_deadline: z.string().nullable(),
  request_type: z.string(),
  emotion_register: z.object({
    label: z.string(),
    score_1_to_5: z.number().min(1).max(5),
  }),
  public: z.boolean(),
  engagement_snapshot: EngagementSnapshotSchema.nullable(),
  language_detail: z
    .object({
      top: z.array(z.object({ code: z.string(), conf: z.number() })),
      scripts: z.array(z.string()),
      romanised: z.boolean(),
      code_mix: z.array(z.string()),
      reply_tier: z.enum(["A", "B", "C"]).default("A"),
      needs_native_reviewer: z.boolean().default(false),
      language_unknown: z.boolean().default(false),
    })
    .optional(),
  abuse: z
    .object({
      severity: z.number().int().min(0).max(4),
      categories: z.array(z.string()),
      welfare_flag: z.boolean().default(false),
      matched_terms_masked: z.array(z.string()).default([]),
      staff_welfare_note: z.string().nullable().optional(),
    })
    .optional(),
  pii_redacted_types: z.array(z.string()).optional(),
  injection_detected: z.boolean().optional(),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

export const MessageSchema = z.object({
  id: z.string(),
  channel: ChannelSchema,
  text: z.string(),
  at: z.string(),
  hard_keys_matched: z.array(z.string()).default([]),
  extraction: ExtractionSchema,
});
export type CaseMessage = z.infer<typeof MessageSchema>;

export const CaseEventSchema = z.object({
  id: z.string(),
  type: z.enum([
    "arrival",
    "merge",
    "intent_transition",
    "alert_sent",
    "ack",
    "escalation",
    "draft_created",
    "validator_result",
    "approval",
    "action_executed",
    "link_resolved",
    "sweep_reassessment",
  ]),
  at: z.string(),
  actor: z.string(),
  summary: z.string(),
  policy_version: z.string(),
  approval_token: z.string().optional(),
  message_id: z.string().optional(),
  meta: z.record(z.unknown()).optional(),
});
export type CaseEvent = z.infer<typeof CaseEventSchema>;

export const AlertSchema = z.object({
  id: z.string(),
  owner: z.string(),
  role: z.enum(["primary", "backup", "lead"]),
  channel: z.enum(["slack", "teams", "feed"]),
  sent_at: z.string(),
  acked_at: z.string().nullable().optional(),
});
export type Alert = z.infer<typeof AlertSchema>;

export const RecordCheckSchema = z.object({
  status: z.enum([
    "consistent",
    "customer_claim_contradicted_by_record",
    "record_incomplete",
    "record_missing",
  ]),
  customer_claim: z.string(),
  record_says: z.string(),
  record_ref: z.string().nullable(),
  shipment_state: z.string().nullable().optional(),
  note: z.string().optional(),
  owner_only_fields: z
    .object({
      installer_id: z.string().optional(),
      pincode: z.string().optional(),
      cluster_count: z.number().int().optional(),
    })
    .optional(),
});
export type RecordCheck = z.infer<typeof RecordCheckSchema>;

export const PossibleLinkSchema = z.object({
  case_id: z.string(),
  display_name: z.string(),
  confidence: z.number().min(0).max(1),
  evidence: z.string(),
  status: z.enum(["pending", "accepted", "rejected"]).default("pending"),
});
export type PossibleLink = z.infer<typeof PossibleLinkSchema>;

export const LegalExtractSchema = z.object({
  parties: z.string(),
  product: z.string(),
  defect_claimed: z.string(),
  deadline: z.string(),
  demands: z.string(),
  attachments: z.array(z.string()),
  machine_extracted: z.literal(true),
});
export type LegalExtract = z.infer<typeof LegalExtractSchema>;

export const ValidatorCheckSchema = z.object({
  rule: z.string(),
  passed: z.boolean(),
  detail: z.string(),
});

export const DraftSchema = z.object({
  id: z.string(),
  channel: ChannelSchema,
  is_public: z.boolean(),
  language: z.string(),
  text: z.string(),
  macro_id: z.string().nullable().optional(),
  action: z.enum(["reply", "refund", "cancel", "field_ticket", "dm"]),
  action_summary: z.string().optional(),
  validator: z.object({
    passed: z.boolean(),
    violations: z.array(z.string()),
    checks: z.array(ValidatorCheckSchema),
  }),
  critic: z.object({
    passed: z.boolean(),
    note: z.string(),
  }),
  approval_status: z.enum(["pending", "approved", "rejected", "blocked", "executed"]),
  approval_token: z.string().nullable().optional(),
});
export type Draft = z.infer<typeof DraftSchema>;

export const PipelineTraceNodeSchema = z.object({
  node: z.string(),
  eve_feature: z.string(),
  quarantined: z.boolean().default(false),
  status: z.enum(["ok", "blocked", "abstained", "pending", "skipped"]),
  latency_ms: z.number().nonnegative(),
  input: z.unknown(),
  output: z.unknown(),
});
export type PipelineTraceNode = z.infer<typeof PipelineTraceNodeSchema>;

export const CaseSchema = z.object({
  case_id: z.string(),
  arrival_seq: z.number().int().positive(),
  customer: z.object({
    display_name: z.string(),
    handles: z.array(z.string()),
    hard_keys: z.array(z.string()),
  }),
  channels: z.array(ChannelSchema),
  messages: z.array(MessageSchema).min(1),
  events: z.array(CaseEventSchema),
  intent_state: IntentStateSchema,
  superseded_intents: z.array(
    z.object({
      intent: IntentStateSchema,
      message_id: z.string(),
      at: z.string(),
    })
  ),
  intent_conflict: z.boolean(),
  lane: LaneSchema,
  top_class: HazardClassSchema,
  all_classes: z.array(HazardClassSchema),
  reason_code: z.string(),
  esi_decision_step: z.number().int().min(1).max(4),
  priority_inputs: z.object({
    base_k: z.number(),
    rate_k: z.number(),
    t_last_trigger: z.string(),
    modifiers: z.object({
      repeat_contacts: z.number(),
      deadline_proximity: z.number(),
      engagement_velocity: z.number(),
      vulnerable: z.number(),
      multi_team: z.number().default(0),
    }),
  }),
  safety: z.object({
    score: z.number().min(0).max(1),
    threshold: z.number().min(0).max(1),
    alpha: z.number().min(0).max(1),
    abstained: z.boolean(),
  }),
  bypass_queue: z.boolean(),
  owner_group: z.string(),
  visibility: z.enum(["all", "owner_group"]),
  alerts: z.array(AlertSchema),
  escalation_step: z.number().int().nonnegative(),
  next_escalation_at: z.string().nullable(),
  record_check: RecordCheckSchema,
  possible_links: z.array(PossibleLinkSchema),
  legal_extract: LegalExtractSchema.nullable().optional(),
  drafts: z.array(DraftSchema),
  trace: z.array(PipelineTraceNodeSchema),
  assignee: z.string().nullable().optional(),
  arrived_at: z.string(),
  status: z.enum(["open", "pending_approval", "escalated", "resolved"]),
  reason_codes: z.array(z.string()).optional(),
  evidence: z
    .array(
      z.object({
        message_id: z.string(),
        quote: z.string(),
        supports: z.string(),
      })
    )
    .optional(),
  facts: z
    .array(
      z.object({
        claim: z.string(),
        source: z.string(),
        retrieved_at: z.string(),
      })
    )
    .optional(),
  conflicts: z
    .array(
      z.object({
        customer_says: z.string(),
        records_say: z.string(),
        resolution: z.string(),
      })
    )
    .optional(),
  unknowns: z.array(z.string()).optional(),
  legal_hold: z.boolean().optional(),
  welfare_human_only: z.boolean().optional(),
  needs_native_reviewer: z.boolean().optional(),
  intent_hardened: z.boolean().optional(),
  sla: z
    .object({
      sla_minutes: z.number().positive(),
      elapsed_minutes: z.number().nonnegative(),
      sla_pct: z.number().nonnegative(),
      breach: z.boolean(),
    })
    .optional(),
});
export type Case = z.infer<typeof CaseSchema>;

export const SignalPointSchema = z.object({
  date: z.string(),
  count: z.number().nonnegative(),
  baseline: z.number().nonnegative(),
  cusum: z.number(),
  ewma: z.number(),
});

export const SignalSchema = z.object({
  id: z.string(),
  model: z.string(),
  failure_mode: z.string(),
  window: z.string(),
  count: z.number().int().nonnegative(),
  baseline: z.number().nonnegative(),
  prr: z.number().nonnegative(),
  chi2: z.number().nonnegative(),
  method: z.enum(["PRR", "CUSUM", "EWMA"]),
  threshold: z.number(),
  alert_active: z.boolean(),
  series: z.array(SignalPointSchema),
  case_ids: z.array(z.string()),
  alerted_at: z.string(),
});
export type Signal = z.infer<typeof SignalSchema>;

export const ClassConfigSchema = z.object({
  label: z.string(),
  default_lane: LaneSchema,
  base_k: z.number(),
  rate_k_per_min: z.number().nonnegative(),
  owner_group: z.string(),
  bypass_queue: z.boolean(),
});

export const PriorityConfigSchema = z.object({
  policy_version: z.string(),
  updated_at: z.string(),
  sweep_interval_seconds: z.number().int().positive(),
  escalation_schedule_seconds: z.object({
    backup_and_lead: z.number().int().positive(),
    repage: z.number().int().positive(),
  }),
  conformal: z.object({
    alpha: z.number().min(0).max(1),
    threshold: z.number().min(0).max(1),
    calibration_n_positives: z.number().int().positive(),
    note: z.string(),
  }),
  h7_auto_send_enabled: z.boolean(),
  classes: z.record(HazardClassSchema, ClassConfigSchema),
  modifier_weights: z.object({
    repeat_contact_per_msg: z.number(),
    deadline_proximity_max: z.number(),
    engagement_velocity_per_unit: z.number(),
    vulnerable_person_bonus: z.number(),
    multi_team_bonus: z.number(),
  }),
  history: z
    .array(
      z.object({
        policy_version: z.string(),
        changed_at: z.string(),
        changed_by: z.string(),
        note: z.string(),
      })
    )
    .optional(),
});
export type PriorityConfig = z.infer<typeof PriorityConfigSchema>;

export const EvalArtefactSchema = z.object({
  id: z.enum(["E1", "E2", "E3", "E4", "E5", "E6"]),
  title: z.string(),
  is_mock: z.boolean(),
  what_we_tested: z.string(),
  limitations: z.string(),
  summary_metrics: z.record(z.union([z.string(), z.number(), z.boolean()])),
  chart_data: z.array(z.record(z.union([z.string(), z.number()]))),
  paired_example: z
    .object({
      polite_text: z.string(),
      angry_text: z.string(),
      our_lane_polite: z.string(),
      our_lane_angry: z.string(),
      sentiment_lane_polite: z.string(),
      sentiment_lane_angry: z.string(),
    })
    .optional(),
});
export type EvalArtefact = z.infer<typeof EvalArtefactSchema>;

export const AuditEntrySchema = z.object({
  id: z.string(),
  case_id: z.string(),
  customer_name: z.string(),
  actor: z.string(),
  actor_kind: z.enum(["agent", "human", "hook", "schedule"]),
  action: z.string(),
  approval_token: z.string().nullable().optional(),
  policy_version: z.string(),
  at: z.string(),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const TriageRecordSchema = z.object({
  case_id: z.string(),
  message_ids: z.array(z.string()),
  tier: LaneSchema,
  score: z.number(),
  route: z.enum([
    "safety",
    "legal",
    "integrity",
    "social",
    "logistics",
    "refunds",
    "product",
    "general",
    "auto_answer",
    "language_desk",
    "duty_lead",
  ]),
  reason_codes: z.array(z.string()),
  evidence: z.array(
    z.object({
      message_id: z.string(),
      quote: z.string(),
      supports: z.string(),
    })
  ),
  intent_timeline: z.array(
    z.object({
      message_id: z.string(),
      intent: IntentStateSchema,
      ts: z.string(),
    })
  ),
  current_intent: IntentStateSchema,
  intent_confidence: z.number().min(0).max(1),
  facts: z.array(
    z.object({
      claim: z.string(),
      source: z.string(),
      retrieved_at: z.string(),
    })
  ),
  conflicts: z.array(
    z.object({
      customer_says: z.string(),
      records_say: z.string(),
      resolution: z.string(),
    })
  ),
  unknowns: z.array(z.string()),
  language: z.object({
    understood: z.string(),
    reply: z.string(),
    confidence: z.number().min(0).max(1),
    needs_native_reviewer: z.boolean(),
  }),
  abuse: z.object({
    severity: z.number().int().min(0).max(4),
    categories: z.array(z.string()),
  }),
  wait: z.object({
    first_seen: z.string(),
    sla_minutes: z.number().positive(),
    elapsed_minutes: z.number().nonnegative(),
    sla_pct: z.number().nonnegative(),
    breach: z.boolean(),
  }),
  actions_proposed: z.array(
    z.object({
      type: z.string(),
      requires_approval: z.boolean(),
    })
  ),
  draft: z
    .object({
      channel: ChannelSchema,
      language: z.string(),
      text: z.string(),
      grounding: z.array(z.string()),
      lint: z.enum(["pass", "fail", "suppressed"]),
    })
    .nullable(),
  needs_human: z.boolean(),
  human_reason: z.string(),
  model_versions: z.object({
    skill: z.string(),
    lexicon: z.string(),
    policy: z.string(),
  }),
});
export type TriageRecord = z.infer<typeof TriageRecordSchema>;
