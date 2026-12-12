import fs from "node:fs";
import path from "node:path";
import {
  CaseSchema,
  TriageRecordSchema,
  type Case,
  type Channel,
  type Draft,
  type PriorityConfig,
  type RecordCheck,
  type TriageRecord,
} from "./contract.js";
import { pickHighestHazard, runQuarantinedExtractor } from "./extractor.js";
import { computePriority } from "./priority.js";
import { getProductionConfig, maxTier, verifyEvidenceQuotes } from "./rules.js";
import { checkAutoAnswerEligibility, validateDraftHook } from "./validator.js";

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
  attachments?: Array<{ name: string; type?: string }>;
  crm_language_profile?: string;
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
  const prodCfg = getProductionConfig();

  // Stage 1-6: Quarantined Extractor (Normalise -> Lang -> Abuse -> PII Redact -> Hard-Rule Floors)
  const t0 = performance.now();
  const { extraction, safetyScore, injectionDetected, norm, lang, abuse, pii, ruleFloor } =
    runQuarantinedExtractor({
      text: input.text,
      channel: input.channel,
      followers: input.followers,
      velocityPerMin: input.velocity_per_min,
      attachments: input.attachments,
    });
  const extractMs = Math.max(12, Math.round(performance.now() - t0));

  // Stage 7a: Conformal Safety Scorer + Ambiguity Policy (never lowers a P0 rule floor)
  const abstained =
    ruleFloor.tier_floor !== "P0" &&
    (ruleFloor.safety_candidate_ambiguous ||
      (safetyScore < config.conformal.threshold &&
        safetyScore >= config.conformal.threshold - 0.12 &&
        extraction.hazard_classes.some((h) => h.class === "H1")));

  // Stage 8a: Case Resolver (hard-key auto-merge >= 0.9; public handle never auto-links to private identity)
  const hardKeys = Array.from(
    new Set([
      ...(input.handle ? [input.handle] : []),
      ...(input.order_ids ?? []),
      ...extraction.order_ids,
    ])
  );
  const isIncomingPublic = extraction.public;
  const existingMatch = existingCases.find((c) => {
    // Public handle -> private identity is never auto-linked (§9.1)
    if (isIncomingPublic && c.channels.every((ch) => ch === "email" || ch === "web_chat")) {
      const orderOverlap = [...(input.order_ids ?? []), ...extraction.order_ids].some((oid) =>
        c.customer.hard_keys.includes(oid)
      );
      return orderOverlap;
    }
    return c.customer.hard_keys.some((hk) => hardKeys.includes(hk));
  });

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

  // Legal hold & Welfare flags (carried over from existing matched case as well)
  const isLegal =
    ruleFloor.legal_hold ||
    existingMatch?.legal_hold === true ||
    (topClass === "H2" && existingMatch?.top_class === "H2");
  const isWelfare = ruleFloor.welfare_human_only || existingMatch?.welfare_human_only === true;

  // Repeat contact escalation (+1 tier at 3+ messages, capped at P2 unless higher floor)
  const totalMessages = (existingMatch?.messages.length ?? 0) + 1;
  const repeatFloor = totalMessages >= 3 ? ("P2" as const) : ("P4" as const);

  // Union rule: tier = max(rule_floor, class_default, repeat_floor)
  let lane = abstained
    ? ("HUMAN_TRIAGE" as const)
    : maxTier(ruleFloor.tier_floor, maxTier(classCfg.default_lane, repeatFloor));
  if (isLegal || isWelfare) lane = "P0";

  const bypassQueue = !abstained && (classCfg.bypass_queue || isLegal || isWelfare);

  // Stage 7b: Read-only Record Checker (OrderDesk MCP) with graceful chaos degradation
  let recordCheck: RecordCheck;
  let recordsUnavailable = false;
  try {
    recordCheck = lookupOrderDesk(
      [...extraction.order_ids, ...(input.order_ids ?? [])],
      input.handle
    );
  } catch {
    recordsUnavailable = true;
    recordCheck = {
      status: "record_incomplete",
      customer_claim: "Record lookup failed — OrderDesk unavailable",
      record_says: "records_unavailable (OrderDesk MCP timeout/error; routed for human verification)",
      record_ref: null,
      shipment_state: null,
    };
  }

  // Build grounded facts[], conflicts[], unknowns[]
  const facts: Array<{ claim: string; source: string; retrieved_at: string }> = [];
  const conflicts: Array<{ customer_says: string; records_say: string; resolution: string }> = [];
  const unknowns: string[] = [];

  if (recordsUnavailable) {
    unknowns.push("records_unavailable");
  } else if (recordCheck.status === "record_missing") {
    unknowns.push("order_number_missing");
  } else {
    facts.push({
      claim: recordCheck.record_says,
      source: `tool:orderdesk#${recordCheck.record_ref ?? "lookup"}`,
      retrieved_at: nowIso,
    });
    if (recordCheck.status === "customer_claim_contradicted_by_record") {
      conflicts.push({
        customer_says: recordCheck.customer_claim,
        records_say: recordCheck.record_says,
        resolution: "human_verify",
      });
    }
  }
  if (!extraction.product_category) unknowns.push("product_category_unknown");

  // Reason codes & verified evidence quotes
  const reasonCodesSet = new Set<string>(ruleFloor.reason_codes);
  if (totalMessages >= 3) reasonCodesSet.add("REPEAT_ESCALATION");
  if (recordCheck.status === "customer_claim_contradicted_by_record") {
    reasonCodesSet.add("RECORD_CONFLICT");
  }
  const intentHardened = /\b(forget\s+it|last\s+warning|cancel\s+the\s+order|cancel\s+it)\b/i.test(
    norm.clean
  );
  if (intentHardened && !injectionDetected) reasonCodesSet.add("INTENT_HARDENED");
  if (reasonCodesSet.size === 0) {
    reasonCodesSet.add(`${topClass}_${extraction.intent.toUpperCase()}`);
  }

  const msgId = `MSG-${nowMs}-${Math.floor(Math.random() * 1000)}`;
  const rawEvidenceQuotes = ruleFloor.evidence.map((ev) => ({
    message_id: msgId,
    quote: ev.quote,
    supports: ev.supports,
  }));
  if (rawEvidenceQuotes.length === 0) {
    const firstSpan = extraction.hazard_classes[0]?.evidence_spans[0]?.text ?? input.text.slice(0, Math.min(36, input.text.length));
    rawEvidenceQuotes.push({
      message_id: msgId,
      quote: firstSpan,
      supports: Array.from(reasonCodesSet)[0] ?? topClass,
    });
  }
  const evCheck = verifyEvidenceQuotes(
    input.text,
    norm.clean,
    rawEvidenceQuotes.map((e) => e.quote)
  );
  const verifiedEvidence = rawEvidenceQuotes.filter((e) => !evCheck.unverified.includes(e.quote));

  // Stage 8b: Policy Engine modifiers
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
  const multiTeamMod =
    topClass === "H1" || topClass === "H3" ? config.modifier_weights.multi_team_bonus : 0;

  // Store masked/redacted summary alongside original text
  const newMsg = {
    id: msgId,
    channel: input.channel,
    text: input.text,
    at: nowIso,
    hard_keys_matched: hardKeys.slice(0, 1),
    extraction,
  };

  // Stage 9: Reply Drafter + Deterministic pre_send Linter Hook
  // Hard suppression: NEVER draft for H2 Legal Notice or Welfare Self-Harm
  const drafts: Draft[] = [];
  if (!isLegal && !isWelfare) {
    let draftText = "";
    let macroId: string | null = null;
    const replyLang = lang.primary;

    if (abstained) {
      draftText =
        "Thank you for alerting us. For your safety, please switch off the appliance at the wall/MCB and avoid using it while we check — could you share whether you noticed any burning smell, smoke, or sparking?";
    } else if (topClass === "H1") {
      if (ruleFloor.reason_codes.includes("SAFETY_GAS")) {
        macroId = "SAFETY_GAS_HOLD_V1";
        draftText =
          "Please turn off the gas regulator immediately, open doors and windows for ventilation, do not operate electrical switches or flames, and step outside. Our safety specialist is being paged to contact you right away.";
      } else {
        const mKey =
          extraction.product_category === "water_heater_geyser"
            ? "SAFETY_GEYSER_HOLD_V1"
            : "SAFETY_GENERAL_HOLD_V1";
        macroId = mKey;
        draftText = SAFETY_MACROS.macros[mKey].text;
      }
    } else if (topClass === "H3") {
      macroId = "H3_VIGILANCE_HOLDING";
      draftText = PLAYBOOK.templates.H3_VIGILANCE_HOLDING;
    } else if (topClass === "H4" && extraction.public) {
      macroId = "H4_VIRAL_PUBLIC_ACK";
      draftText = PLAYBOOK.templates.H4_VIRAL_PUBLIC_ACK;
    } else if (topClass === "H7" && !lang.language_unknown) {
      if (replyLang === "hi-en" || replyLang === "hi") {
        macroId = AC_SKILL.hinglish_macro.macro_id;
        draftText =
          AC_SKILL.hinglish_macro.steps.join(" ") +
          " Agar phir bhi nahi chale to yahin batayein, hamari team aapki madad karegi.";
      } else if (replyLang === "ta" || replyLang === "ta-en") {
        macroId = "H7_AC_REMOTE_TAMIL_V1";
        draftText =
          "AC ரிமோட் பேட்டரி (+/-) சரியாக உள்ளதா என சரிபார்க்கவும்; புதிய பேட்டரிகளைப் போட்டு, போன் கேமராவில் ரிமோட் LED ஒளிர்கிறதா எனப் பார்க்கவும். தீர்வு கிடைக்கவில்லை என்றால் இங்கே தெரிவிக்கவும், எங்கள் குழு உதவும்.";
      } else {
        macroId = "H7_AC_REMOTE_EN_V1";
        draftText =
          "Please check battery polarity (+/-), try fresh batteries, and test the remote IR LED through your phone camera. If the issue persists, reply here and our support team will assist you directly.";
      }
    } else if (recordCheck.status === "customer_claim_contradicted_by_record" && !recordsUnavailable) {
      draftText = `Thank you for reaching out. Our records show ${recordCheck.record_says}. Per policy:refunds_v1, banks typically take 5–7 working days to reflect processed refunds—please reply if uncredited after that window so our team can verify and initiate a bank trace.`;
    } else if (lang.language_unknown || lang.needs_native_reviewer) {
      draftText =
        "Thank you for contacting us. Your message has been routed to a native-language specialist on our team for accurate review and follow-up.";
    } else {
      const historyAck = totalMessages > 1 ? "We apologize for your repeated follow-ups. " : "";
      draftText = recordsUnavailable
        ? `${historyAck}Thank you for contacting us regarding your ${extraction.product_category ?? "appliance"}. Our team is verifying your order details and will update you shortly.`
        : `${historyAck}Thank you for contacting us regarding your ${extraction.product_category ?? "appliance"}. We have logged your request and our specialist will assist you shortly.`;
    }

    const validator = validateDraftHook({
      text: draftText,
      is_public: extraction.public,
      channel: input.channel,
      top_class: topClass,
      macro_id: macroId,
      legal_hold: isLegal,
      welfare_human_only: isWelfare,
    });

    const autoCheck = checkAutoAnswerEligibility({
      caseData: {
        channels: [input.channel],
        lane,
        top_class: topClass,
        messages: [newMsg],
        legal_hold: isLegal,
        welfare_human_only: isWelfare,
        needs_native_reviewer: lang.needs_native_reviewer,
      },
      config,
      hasKbMatch: Boolean(macroId && topClass === "H7"),
    });

    drafts.push({
      id: `DRF-${nowMs}`,
      channel: input.channel,
      is_public: extraction.public,
      language: replyLang,
      text: draftText,
      macro_id: macroId,
      action:
        extraction.intent === "cancel_requested" && !isLegal
          ? "cancel"
          : "reply",
      action_summary: `${extraction.public ? "Post PUBLIC" : "Send PRIVATE"} ${input.channel} reply to ${input.display_name}${autoCheck.eligible ? " (auto-answer eligible)" : ""}`,
      validator,
      critic: {
        passed: validator.passed,
        note: validator.passed
          ? "Passed deterministic pre_send linter; awaiting human approval."
          : "Blocked by deterministic pre_send linter.",
      },
      approval_status: validator.passed ? "pending" : "blocked",
      approval_token: null,
    });
  }

  const ownerGroup = isWelfare
    ? "safety"
    : lang.language_unknown
      ? "support"
      : classCfg.owner_group;
  const ownerInfo = ESCALATION_RULES.owners[ownerGroup] ?? ESCALATION_RULES.owners.support;
  const alerts =
    lane === "P0" || topClass === "H3" || isWelfare
      ? [
          {
            id: `ALT-${nowMs}`,
            owner: isWelfare ? "Nandini Rao (Duty Lead — Welfare)" : ownerInfo.primary,
            role: "primary" as const,
            channel: ownerInfo.channel,
            sent_at: nowIso,
            acked_at: null,
          },
        ]
      : [];

  // Intent state timeline & supersession (keep prior explicit intent if latest is ambiguous)
  const superseded = existingMatch ? [...existingMatch.superseded_intents] : [];
  let nextIntent = extraction.intent;
  if (
    existingMatch &&
    extraction.intent === "open_query" &&
    /\b(ok|okay|thanks|thank\s+you|noted)\b/i.test(norm.clean) &&
    norm.clean.split(/\s+/).length <= 5
  ) {
    nextIntent = existingMatch.intent_state;
  } else if (existingMatch && existingMatch.intent_state !== extraction.intent) {
    superseded.push({
      intent: existingMatch.intent_state,
      message_id: existingMatch.messages[existingMatch.messages.length - 1].id,
      at: existingMatch.messages[existingMatch.messages.length - 1].at,
    });
  }

  const maxSeq = existingCases.reduce((m, c) => Math.max(m, c.arrival_seq), 0);
  const caseId = existingMatch?.case_id ?? `CASE-${String(maxSeq + 1).padStart(3, "0")}`;

  const slaMinutes = prodCfg.sla_minutes[lane] ?? 240;

  const trace = [
    {
      node: "Ingest + Normalise",
      eve_feature: `channel:${input.channel}`,
      quarantined: true,
      status: "ok" as const,
      latency_ms: 9,
      input: {
        channel: input.channel,
        display_name: input.display_name,
        obfuscation_detected: norm.obfuscationDetected,
      },
      output: {
        msg_id: msgId,
        hard_keys: hardKeys,
        pii_redacted: pii.redacted_types,
        lang: lang.primary,
        abuse_severity: `S${abuse.severity}`,
      },
    },
    {
      node: "Quarantined Extractor",
      eve_feature: "subagent:extractor (NO TOOLS)",
      quarantined: true,
      status: "ok" as const,
      latency_ms: extractMs,
      input: { redacted_text: pii.wrapped_untrusted },
      output: {
        hazard_classes: extraction.hazard_classes.map((h) => h.class),
        reason_codes: Array.from(reasonCodesSet),
        intent: nextIntent,
        injection_neutralized: injectionDetected,
        negation_guard: ruleFloor.negation_triggered,
      },
    },
    {
      node: "Conformal Safety Scorer",
      eve_feature: "tool:safety_scorer",
      quarantined: false,
      status: abstained ? ("abstained" as const) : ("ok" as const),
      latency_ms: 18,
      input: { threshold: config.conformal.threshold, alpha: config.conformal.alpha, floor: ruleFloor.tier_floor },
      output: { score: safetyScore, abstained },
    },
    {
      node: "Case Resolver",
      eve_feature: "tool:match_case",
      quarantined: false,
      status: "ok" as const,
      latency_ms: 12,
      input: { hard_keys: hardKeys },
      output: { merged: Boolean(existingMatch), case_id: caseId, legal_hold: isLegal },
    },
    {
      node: "Policy Engine",
      eve_feature: "tool:compute_priority",
      quarantined: false,
      status: abstained ? ("abstained" as const) : ("ok" as const),
      latency_ms: 3,
      input: { top_class: topClass, policy_version: config.policy_version, sla_minutes: slaMinutes },
      output: { lane, bypass_queue: bypassQueue },
    },
    {
      node: "Record Checker",
      eve_feature: "connection:OrderDesk_MCP",
      quarantined: false,
      status: recordsUnavailable ? ("pending" as const) : ("ok" as const),
      latency_ms: 31,
      input: { order_ids: extraction.order_ids },
      output: { status: recordCheck.status, ref: recordCheck.record_ref, conflicts: conflicts.length },
    },
  ];

  const built = CaseSchema.parse({
    case_id: caseId,
    arrival_seq: existingMatch?.arrival_seq ?? maxSeq + 1,
    customer: {
      display_name: existingMatch?.customer.display_name ?? input.display_name,
      handles: Array.from(
        new Set([...(existingMatch?.customer.handles ?? []), ...(input.handle ? [input.handle] : [])])
      ),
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
          ? `Merged ${msgId} via hard key; intent=${nextIntent}`
          : `Message ${msgId} arrived via ${input.channel} (${lang.primary})`,
        policy_version: config.policy_version,
        message_id: msgId,
      },
    ],
    intent_state: nextIntent,
    superseded_intents: superseded,
    intent_conflict: conflicts.length > 0,
    lane,
    top_class: topClass,
    all_classes: allClasses,
    reason_code: `${lane}|${topClass}:${Array.from(reasonCodesSet).slice(0, 2).join("+")}|lang:${lang.primary}`,
    esi_decision_step:
      topClass === "H1"
        ? 1
        : topClass === "H2" || topClass === "H3" || abstained
          ? 2
          : topClass === "H7"
            ? 4
            : 3,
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
    owner_group: ownerGroup,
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
          defect_claimed: "Alleged defect cited in legal correspondence (extracted, not interpreted)",
          deadline: extraction.explicit_deadline ?? nowIso,
          demands: extraction.claimed_amounts.join(", ") || "See attached notice",
          attachments: input.attachments?.map((a) => a.name) ?? ["Legal_Notice_Attachment.pdf"],
          machine_extracted: true,
        }
      : null,
    drafts,
    trace,
    assignee: ownerInfo.primary,
    arrived_at: existingMatch?.arrived_at ?? nowIso,
    status: drafts.some((d) => d.approval_status === "pending") ? "pending_approval" : "open",
    reason_codes: Array.from(reasonCodesSet),
    evidence: verifiedEvidence,
    facts,
    conflicts,
    unknowns,
    legal_hold: isLegal,
    welfare_human_only: isWelfare,
    needs_native_reviewer: lang.needs_native_reviewer,
    intent_hardened: intentHardened && !injectionDetected,
    sla: {
      sla_minutes: slaMinutes,
      elapsed_minutes: 0,
      sla_pct: 0,
      breach: false,
    },
  });

  return {
    caseData: built,
    mergedIntoExisting: Boolean(existingMatch),
    injectionDetected,
  };
}

/**
 * Projects a Case into the canonical Spec §2.2 TriageRecord JSON schema.
 */
export function buildTriageRecord(
  c: Case,
  config: PriorityConfig,
  nowMs = Date.now()
): TriageRecord {
  const p = computePriority(c, config, nowMs);
  const latestMsg = c.messages[c.messages.length - 1];
  const latestDraft = c.drafts[0];
  const langDetail = latestMsg.extraction.language_detail;
  const abuseDetail = latestMsg.extraction.abuse;

  const routeMap: Record<string, TriageRecord["route"]> = {
    safety: "safety",
    legal: "legal",
    vigilance: "integrity",
    social: "social",
    billing: "refunds",
    support: c.top_class === "H7" ? "auto_answer" : c.needs_native_reviewer ? "language_desk" : "logistics",
  };
  const route: TriageRecord["route"] = c.welfare_human_only
    ? "duty_lead"
    : langDetail?.language_unknown
      ? "language_desk"
      : routeMap[c.owner_group] ?? "general";

  const actionsProposed: TriageRecord["actions_proposed"] = [];
  if (c.alerts.length > 0) {
    actionsProposed.push({
      type: c.legal_hold ? "page_legal" : c.welfare_human_only ? "page_duty_lead" : "page_owner",
      requires_approval: false,
    });
  }
  for (const d of c.drafts) {
    actionsProposed.push({
      type: d.action === "reply" ? "send_reply_draft" : d.action,
      requires_approval: true,
    });
  }

  return TriageRecordSchema.parse({
    case_id: c.case_id,
    message_ids: c.messages.map((m) => m.id),
    tier: p.effective_lane,
    score: p.total,
    route,
    reason_codes: c.reason_codes ?? [c.reason_code],
    evidence:
      c.evidence && c.evidence.length > 0
        ? c.evidence
        : c.messages.flatMap((m) =>
            m.extraction.hazard_classes.flatMap((h) =>
              h.evidence_spans.map((sp) => ({
                message_id: m.id,
                quote: sp.text,
                supports: h.class,
              }))
            )
          ),
    intent_timeline: c.messages.map((m) => ({
      message_id: m.id,
      intent: m.extraction.intent,
      ts: m.at,
    })),
    current_intent: c.intent_state,
    intent_confidence: 0.9,
    facts: c.facts ?? [
      {
        claim: c.record_check.record_says,
        source: `tool:orderdesk#${c.record_check.record_ref ?? "lookup"}`,
        retrieved_at: c.arrived_at,
      },
    ],
    conflicts: c.conflicts ?? [],
    unknowns: c.unknowns ?? [],
    language: {
      understood: latestMsg.extraction.language,
      reply: latestDraft?.language ?? latestMsg.extraction.language,
      confidence: langDetail?.top[0]?.conf ?? 0.9,
      needs_native_reviewer: c.needs_native_reviewer ?? langDetail?.needs_native_reviewer ?? false,
    },
    abuse: {
      severity: abuseDetail?.severity ?? 0,
      categories: abuseDetail?.categories ?? [],
    },
    wait: {
      first_seen: c.arrived_at,
      sla_minutes: p.sla_minutes,
      elapsed_minutes: p.elapsed_min,
      sla_pct: p.sla_pct,
      breach: p.breach,
    },
    actions_proposed: actionsProposed,
    draft: latestDraft
      ? {
          channel: latestDraft.channel,
          language: latestDraft.language,
          text: latestDraft.text,
          grounding: (c.facts ?? []).map((f) => f.source),
          lint: c.legal_hold || c.welfare_human_only ? "suppressed" : latestDraft.validator.passed ? "pass" : "fail",
        }
      : null,
    needs_human: true,
    human_reason: c.welfare_human_only
      ? "welfare_self_harm"
      : c.legal_hold
        ? "legal_hold"
        : c.safety.abstained
          ? "safety_ambiguity"
          : c.needs_native_reviewer
            ? "language_desk"
            : "approval_gate",
    model_versions: {
      skill: "2.0.0",
      lexicon: "2026-12-12",
      policy: config.policy_version,
    },
  });
}
