import fs from "node:fs";
import path from "node:path";
import {
  CaseSchema,
  type Case,
  type Channel,
  type Draft,
  type PriorityConfig,
  type RecordCheck,
} from "./contract.js";
import { pickHighestHazard, runQuarantinedExtractor } from "./extractor.js";
import { validateDraftHook } from "./validator.js";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
const SAFETY_MACROS = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, "skills", "safety_macros.json"), "utf-8")
);
const PLAYBOOK = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, "skills", "public_complaint_playbook.json"), "utf-8")
);
const AC_SKILL = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, "skills", "troubleshooting_ac_remote.json"), "utf-8")
);
const ESCALATION_RULES = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, "skills", "escalation_rules.json"), "utf-8")
);

export interface IngestInput {
  display_name: string;
  channel: Channel;
  text: string;
  handle?: string;
  order_ids?: string[];
  followers?: number;
  velocity_per_min?: number;
  nowMs?: number;
}

export function processIncomingComplaint(params: {
  input: IngestInput;
  existingCases: Case[];
  config: PriorityConfig;
  lookupOrderDesk: (orderIds: string[], emailOrHandle?: string) => RecordCheck;
}): {
  caseData: Case;
  mergedIntoExisting: boolean;
  injectionDetected: boolean;
} {
  const { input, existingCases, config, lookupOrderDesk } = params;
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Stage 1-2: Quarantined Extractor (NO side-effect tools)
  const t0 = performance.now();
  const { extraction, safetyScore, injectionDetected } = runQuarantinedExtractor({
    text: input.text,
    channel: input.channel,
    followers: input.followers,
    velocityPerMin: input.velocity_per_min,
  });
  const extractMs = Math.max(12, Math.round(performance.now() - t0));

  // Stage 3: Conformal Safety Scorer
  const abstained =
    safetyScore < config.conformal.threshold &&
    safetyScore >= config.conformal.threshold - 0.12 &&
    extraction.hazard_classes.some((h) => h.class === "H1");

  // Stage 4: Case Resolver (hard-key auto-merge only; soft links never auto-merge)
  const hardKeys = Array.from(
    new Set([
      ...(input.handle ? [input.handle] : []),
      ...(input.order_ids ?? []),
      ...extraction.order_ids,
    ])
  );
  const existingMatch = existingCases.find((c) =>
    c.customer.hard_keys.some((hk) => hardKeys.includes(hk))
  );

  const allClasses = Array.from(
    new Set([
      ...(existingMatch?.all_classes ?? []),
      ...extraction.hazard_classes.map((h) => h.class),
    ])
  );
  const topClass = pickHighestHazard(allClasses);
  const classCfg = config.classes[topClass] ?? {
    label: topClass,
    default_lane: "P3" as const,
    base_k: 200,
    rate_k_per_min: 2.5,
    owner_group: "support",
    bypass_queue: false,
  };

  // Legal hold rule: if existing case is legal, hold subsequent messages for Legal without drafting
  const isLegal = topClass === "H2" || existingMatch?.top_class === "H2";
  const lane = abstained ? "HUMAN_TRIAGE" : classCfg.default_lane;
  const bypassQueue = !abstained && classCfg.bypass_queue;

  // Stage 5: Read-only Record Checker (OrderDesk MCP)
  const recordCheck = lookupOrderDesk(
    [...extraction.order_ids, ...(input.order_ids ?? [])],
    input.handle
  );

  // Stage 6: Policy Engine modifiers & reason_code
  const repeatCount = existingMatch ? existingMatch.messages.length : 0;
  const velocityMod = extraction.engagement_snapshot?.velocity_per_min
    ? Math.round(
        extraction.engagement_snapshot.velocity_per_min *
          config.modifier_weights.engagement_velocity_per_unit
      )
    : 0;
  const vulnerableMod = extraction.vulnerable_persons.flag
    ? config.modifier_weights.vulnerable_person_bonus
    : 0;
  const deadlineMod = isLegal ? 70 : 0;
  const multiTeamMod = topClass === "H1" || topClass === "H3" ? config.modifier_weights.multi_team_bonus : 0;

  const msgId = `MSG-${nowMs}-${Math.floor(Math.random() * 1000)}`;
  const newMsg = {
    id: msgId,
    channel: input.channel,
    text: input.text,
    at: nowIso,
    hard_keys_matched: hardKeys.slice(0, 1),
    extraction,
  };

  // Stage 7: Reply Drafter + Deterministic Validator Hook (skip completely for H2 Legal or abstained)
  const drafts: Draft[] = [];
  if (!isLegal && !abstained) {
    let draftText = "";
    let macroId: string | null = null;
    if (topClass === "H1") {
      const mKey =
        extraction.product_category === "water_heater_geyser"
          ? "SAFETY_GEYSER_HOLD_V1"
          : "SAFETY_GENERAL_HOLD_V1";
      macroId = mKey;
      draftText = SAFETY_MACROS.macros[mKey].text;
    } else if (topClass === "H3") {
      macroId = "H3_VIGILANCE_HOLDING";
      draftText = PLAYBOOK.templates.H3_VIGILANCE_HOLDING;
    } else if (topClass === "H4" && extraction.public) {
      macroId = "H4_VIRAL_PUBLIC_ACK";
      draftText = PLAYBOOK.templates.H4_VIRAL_PUBLIC_ACK;
    } else if (topClass === "H7" && extraction.language === "hi-en") {
      macroId = AC_SKILL.hinglish_macro.macro_id;
      draftText = AC_SKILL.hinglish_macro.steps.join(" ");
    } else if (recordCheck.status === "customer_claim_contradicted_by_record") {
      draftText = `Thank you for reaching out. Our records show ${recordCheck.record_says}. Sometimes bank credit reflection takes a few extra working days—please reply if uncredited by tomorrow and we will raise a bank trace.`;
    } else {
      draftText = `Thank you for contacting us regarding your ${extraction.product_category ?? "appliance"}. We have logged your request and our specialist will assist you shortly.`;
    }

    const validator = validateDraftHook({
      text: draftText,
      is_public: extraction.public,
      channel: input.channel,
      top_class: topClass,
      macro_id: macroId,
    });

    drafts.push({
      id: `DRF-${nowMs}`,
      channel: input.channel,
      is_public: extraction.public,
      language: extraction.language,
      text: draftText,
      macro_id: macroId,
      action: extraction.intent === "cancel_requested" ? "cancel" : "reply",
      action_summary: `${extraction.public ? "Post PUBLIC" : "Send PRIVATE"} ${input.channel} reply to ${input.display_name}`,
      validator,
      critic: {
        passed: validator.passed,
        note: validator.passed
          ? "Passed deterministic validator hook; awaiting human approval."
          : "Blocked by deterministic validator hook.",
      },
      approval_status: validator.passed ? "pending" : "blocked",
      approval_token: null,
    });
  }

  const ownerInfo = ESCALATION_RULES.owners[classCfg.owner_group] ?? ESCALATION_RULES.owners.support;
  const alerts =
    lane === "P0" || topClass === "H3"
      ? [
          {
            id: `ALT-${nowMs}`,
            owner: ownerInfo.primary,
            role: "primary" as const,
            channel: ownerInfo.channel,
            sent_at: nowIso,
            acked_at: null,
          },
        ]
      : [];

  // Intent state transition
  const superseded = existingMatch ? [...existingMatch.superseded_intents] : [];
  if (existingMatch && existingMatch.intent_state !== extraction.intent) {
    superseded.push({
      intent: existingMatch.intent_state,
      message_id: existingMatch.messages[existingMatch.messages.length - 1].id,
      at: existingMatch.messages[existingMatch.messages.length - 1].at,
    });
  }

  const maxSeq = existingCases.reduce((m, c) => Math.max(m, c.arrival_seq), 0);
  const caseId = existingMatch?.case_id ?? `CASE-${String(maxSeq + 1).padStart(3, "0")}`;

  const trace = [
    {
      node: "Ingest + Normalise",
      eve_feature: `channel:${input.channel}`,
      quarantined: true,
      status: "ok" as const,
      latency_ms: 9,
      input: { channel: input.channel, display_name: input.display_name },
      output: { msg_id: msgId, hard_keys: hardKeys },
    },
    {
      node: "Quarantined Extractor",
      eve_feature: "subagent:extractor (NO TOOLS)",
      quarantined: true,
      status: "ok" as const,
      latency_ms: extractMs,
      input: { text: input.text },
      output: {
        hazard_classes: extraction.hazard_classes.map((h) => h.class),
        intent: extraction.intent,
        injection_neutralized: injectionDetected,
      },
    },
    {
      node: "Conformal Safety Scorer",
      eve_feature: "tool:safety_scorer",
      quarantined: false,
      status: abstained ? ("abstained" as const) : ("ok" as const),
      latency_ms: 18,
      input: { threshold: config.conformal.threshold, alpha: config.conformal.alpha },
      output: { score: safetyScore, abstained },
    },
    {
      node: "Case Resolver",
      eve_feature: "tool:match_case",
      quarantined: false,
      status: "ok" as const,
      latency_ms: 12,
      input: { hard_keys: hardKeys },
      output: { merged: Boolean(existingMatch), case_id: caseId },
    },
    {
      node: "Policy Engine",
      eve_feature: "tool:compute_priority",
      quarantined: false,
      status: abstained ? ("abstained" as const) : ("ok" as const),
      latency_ms: 3,
      input: { top_class: topClass, policy_version: config.policy_version },
      output: { lane, bypass_queue: bypassQueue },
    },
    {
      node: "Record Checker",
      eve_feature: "connection:OrderDesk_MCP",
      quarantined: false,
      status: "ok" as const,
      latency_ms: 31,
      input: { order_ids: extraction.order_ids },
      output: { status: recordCheck.status, ref: recordCheck.record_ref },
    },
  ];

  const built = CaseSchema.parse({
    case_id: caseId,
    arrival_seq: existingMatch?.arrival_seq ?? maxSeq + 1,
    customer: {
      display_name: existingMatch?.customer.display_name ?? input.display_name,
      handles: Array.from(new Set([...(existingMatch?.customer.handles ?? []), ...(input.handle ? [input.handle] : [])])),
      hard_keys: Array.from(new Set([...(existingMatch?.customer.hard_keys ?? []), ...hardKeys])),
    },
    channels: Array.from(new Set([...(existingMatch?.channels ?? []), input.channel])),
    messages: [...(existingMatch?.messages ?? []), newMsg],
    events: [
      ...(existingMatch?.events ?? []),
      {
        id: `EVT-${nowMs}-ARR`,
        type: existingMatch ? "merge" : "arrival",
        at: nowIso,
        actor: existingMatch ? "case-resolver" : `ingest-${input.channel}`,
        summary: existingMatch
          ? `Merged ${msgId} via hard key; intent=${extraction.intent}`
          : `Message ${msgId} arrived via ${input.channel}`,
        policy_version: config.policy_version,
        message_id: msgId,
      },
    ],
    intent_state: extraction.intent,
    superseded_intents: superseded,
    intent_conflict: false,
    lane,
    top_class: topClass,
    all_classes: allClasses,
    reason_code: `${lane}|${topClass}:${extraction.request_type}|lang:${extraction.language}`,
    esi_decision_step: topClass === "H1" ? 1 : topClass === "H2" || topClass === "H3" || abstained ? 2 : topClass === "H7" ? 4 : 3,
    priority_inputs: {
      base_k: abstained ? 720 : classCfg.base_k,
      rate_k: abstained ? 10 : classCfg.rate_k_per_min,
      t_last_trigger: nowIso,
      modifiers: {
        repeat_contacts: repeatCount * config.modifier_weights.repeat_contact_per_msg,
        deadline_proximity: deadlineMod,
        engagement_velocity: velocityMod,
        vulnerable: vulnerableMod,
        multi_team: multiTeamMod,
      },
    },
    safety: {
      score: safetyScore,
      threshold: config.conformal.threshold,
      alpha: config.conformal.alpha,
      abstained,
    },
    bypass_queue: bypassQueue,
    owner_group: classCfg.owner_group,
    visibility: topClass === "H3" ? "owner_group" : "all",
    alerts,
    escalation_step: alerts.length > 0 ? 1 : 0,
    next_escalation_at:
      alerts.length > 0
        ? new Date(nowMs + config.escalation_schedule_seconds.backup_and_lead * 1000).toISOString()
        : null,
    record_check: recordCheck,
    possible_links: existingMatch?.possible_links ?? [],
    legal_extract: isLegal
      ? {
          parties: `${input.display_name} vs. Brand Appliances Pvt. Ltd.`,
          product: extraction.model_if_stated ?? extraction.product_category ?? "Home Appliance",
          defect_claimed: "Alleged defect cited in legal correspondence",
          deadline: extraction.explicit_deadline ?? nowIso,
          demands: extraction.claimed_amounts.join(", ") || "See attached notice",
          attachments: ["Legal_Notice_Attachment.pdf"],
          machine_extracted: true,
        }
      : null,
    drafts,
    trace,
    assignee: ownerInfo.primary,
    arrived_at: existingMatch?.arrived_at ?? nowIso,
    status: drafts.some((d) => d.approval_status === "pending") ? "pending_approval" : "open",
  });

  return {
    caseData: built,
    mergedIntoExisting: Boolean(existingMatch),
    injectionDetected,
  };
}
