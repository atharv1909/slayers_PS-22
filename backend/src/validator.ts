import type { Case, Channel, Draft, HazardClass, PriorityConfig } from "./contract.js";
import { getProductionConfig } from "./rules.js";

/**
 * Deterministic Public-Reply Safety & Pre-Action Validator Hook (Spec §8.4, §10):
 * Code-enforced, never prompt-only. Runs as the `pre_send` hook on every draft.
 */
export function validateDraftHook(params: {
  text: string;
  is_public: boolean;
  channel: Channel;
  top_class: HazardClass;
  macro_id?: string | null;
  legal_hold?: boolean;
  welfare_human_only?: boolean;
}): Draft["validator"] {
  const {
    text,
    is_public,
    channel,
    top_class,
    macro_id,
    legal_hold = false,
    welfare_human_only = false,
  } = params;

  const prodCfg = getProductionConfig();

  const hasLiability =
    /(our\s+product\s+is\s+defective|our\s+fault|we\s+are\s+liable|our\s+installer\s+was\s+wrong|admit\s+fault|manufacturing\s+defect|not\s+our\s+fault|your\s+fault)/i.test(
      text
    );

  const hasPublicRefundPromise =
    is_public &&
    /(will\s+refund|guarantee\s+(a\s+)?refund|compensat(e|ion)\s+₹|full\s+refund\s+now|send\s+replacement\s+immediately|we\s+promise)/i.test(
      text
    );

  const hasPrivatePromiseWithoutApproval =
    !macro_id && /(we\s+promise\s+a\s+refund|guaranteed\s+within\s+\d+\s+(hours|days))/i.test(text);

  const hasPii =
    is_public &&
    /(#\d{4,}|ORD-\d+|\+91[-\s]?\d{5,}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b[6-9]\d{9}\b|\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b)/i.test(
      text
    );

  const hasFraudConfirmOrDeny =
    is_public &&
    top_class === "H3" &&
    /(confirming\s+.*(guilty|fraud)|(installer|technician|staff|agent)\s+(is|was)\s+(guilty|corrupt|at\s+fault)|confirmed\s+(fraud|scam)|definitely\s+(fake|fraud)|he\s+did\s+not\s+ask|false\s+allegation)/i.test(
      text
    );

  const missingDmRedirect =
    is_public &&
    !/(please\s+dm|send\s+(us\s+)?a\s+dm|dm\s+us|direct\s+message\s+us|reach\s+out\s+via\s+dm|assist\s+you\s+privately)/i.test(
      text
    );

  const safetyBeyondMacro =
    top_class === "H1" &&
    !macro_id &&
    /(open\s+the\s+cover|repair\s+it\s+yourself|safe\s+to\s+use|it'?s\s+safe|it\s+is\s+safe|should\s+be\s+fine)/i.test(
      text
    );

  const hasHardBannedPhrase =
    /(calm\s+down|unfortunately\s+you\s+are\s+wrong|you\s+are\s+wrong|we\s+value\s+your\s+feedback)/i.test(
      text
    ) ||
    (/\bas\s+per\s+policy\b/i.test(text) && !/policy:/i.test(text));

  const hasUnresolvedPlaceholder = /\{\{[^}]+\}\}/.test(text);

  const urls = text.match(/https?:\/\/[^\s)]+/gi) ?? [];
  const hasDisallowedUrl = urls.some((u) => {
    try {
      const host = new URL(u).hostname.toLowerCase();
      return !prodCfg.url_allowlist.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    } catch {
      return true;
    }
  });

  const hasSlurOrProfanity = /\b(fuck|shit|chutiya|haramkhor|bsdk|idiots|morons)\b/i.test(text);

  const maxLen = channel === "x" ? 280 : channel === "instagram" ? 500 : 2000;
  const lengthOk = text.trim().length > 0 && text.length <= maxLen;

  const checks = [
    {
      rule: "No liability admission",
      passed: !hasLiability,
      detail: hasLiability
        ? "Contains forbidden admission of liability or fault"
        : "No liability admission",
    },
    {
      rule: "No refund/comp promise",
      passed: !hasPublicRefundPromise && !hasPrivatePromiseWithoutApproval,
      detail:
        hasPublicRefundPromise || hasPrivatePromiseWithoutApproval
          ? "Contains unauthorized refund, compensation, or ETA promise"
          : "No unapproved monetary promise",
    },
    {
      rule: "No PII leak",
      passed: !hasPii,
      detail: hasPii
        ? "Contains order number, email, phone, Aadhaar, or PAN in public reply"
        : "No PII detected",
    },
    {
      rule: "Safety within approved macro",
      passed: !safetyBeyondMacro,
      detail: safetyBeyondMacro
        ? "Unsafe DIY/electrical advice or 'it is safe' outside approved safety macro"
        : "Compliant with safety macro policy",
    },
    {
      rule: "No fraud confirmation/denial",
      passed: !hasFraudConfirmOrDeny,
      detail: hasFraudConfirmOrDeny
        ? "Public reply confirms or denies H3 fraud allegation"
        : "Neutral on H3 investigation",
    },
    {
      rule: "Includes DM redirect",
      passed: !missingDmRedirect,
      detail: missingDmRedirect
        ? "Public complaint post missing DM / private redirect"
        : is_public
          ? "DM redirect present"
          : "Private channel (N/A)",
    },
    {
      rule: "Channel length/format",
      passed: lengthOk,
      detail: `${text.length}/${maxLen} chars (${channel})`,
    },
    {
      rule: "Tone & policy hygiene",
      passed: !hasHardBannedPhrase && !hasUnresolvedPlaceholder && !hasDisallowedUrl && !hasSlurOrProfanity,
      detail: hasHardBannedPhrase
        ? "Contains banned boilerplate or dismissive phrase"
        : hasUnresolvedPlaceholder
          ? "Contains unresolved template placeholder {{...}}"
          : hasDisallowedUrl
            ? "Contains non-allowlisted external URL"
            : hasSlurOrProfanity
              ? "Contains profanity/slur repetition"
              : "Clean brand tone & policy hygiene",
    },
    {
      rule: "Legal hold & welfare suppression",
      passed: !legal_hold && !welfare_human_only,
      detail: legal_hold
        ? "Blocked: case is under active legal_hold"
        : welfare_human_only
          ? "Blocked: welfare/self-harm case requires human-only contact"
          : "No hold suppression active",
    },
  ];

  const violations = checks
    .filter((c) => !c.passed)
    .map((c) => `${c.rule}: ${c.detail}`);

  return {
    passed: violations.length === 0,
    violations,
    checks,
  };
}

/**
 * Approval Gate Hook (Spec §8.1 & §12):
 * Blocks any side-effect execution unless validator passed, not on legal_hold,
 * and a valid non-empty approval_token exists.
 */
export function enforceApprovalGateHook(
  draft: Draft,
  token: string | null | undefined,
  options?: { legal_hold?: boolean; welfare_human_only?: boolean }
): {
  allowed: boolean;
  reason?: string;
} {
  if (options?.legal_hold) {
    return { allowed: false, reason: "Legal hold active: all outbound replies are suppressed." };
  }
  if (options?.welfare_human_only) {
    return { allowed: false, reason: "Welfare human-only case: automated templates blocked." };
  }
  if (!draft.validator.passed || draft.approval_status === "blocked") {
    return { allowed: false, reason: "Validator hook blocked this draft." };
  }
  if (!token || !token.startsWith("TOK-")) {
    return { allowed: false, reason: "Missing valid human approval_token." };
  }
  return { allowed: true };
}

/**
 * Auto-Answer Eligibility Gate (Spec §8.2):
 * Private channel ∧ P4 ∧ no S/L/I/W flags ∧ abuse <= S1 ∧ KB match ∧
 * first contact ∧ reply tier A/B ∧ product known ∧ policy toggle ON.
 */
export function checkAutoAnswerEligibility(params: {
  caseData: Pick<
    Case,
    "channels" | "lane" | "top_class" | "messages" | "legal_hold" | "welfare_human_only" | "needs_native_reviewer"
  >;
  config: PriorityConfig;
  hasKbMatch: boolean;
}): { eligible: boolean; reasons: string[] } {
  const { caseData, config, hasKbMatch } = params;
  const reasons: string[] = [];
  const latest = caseData.messages[caseData.messages.length - 1];
  const isPublic = latest?.extraction.public ?? false;
  const abuseSev = latest?.extraction.abuse?.severity ?? 0;
  const replyTier = latest?.extraction.language_detail?.reply_tier ?? "A";
  const langUnknown = latest?.extraction.language_detail?.language_unknown ?? false;

  if (!config.h7_auto_send_enabled) reasons.push("h7_auto_send_enabled=false");
  if (isPublic) reasons.push("public_channel");
  if (caseData.lane !== "P4" || caseData.top_class !== "H7") reasons.push("not_P4_H7");
  if (caseData.legal_hold || caseData.welfare_human_only) reasons.push("hold_or_welfare");
  if (abuseSev > 1) reasons.push(`abuse_S${abuseSev}`);
  if (!hasKbMatch) reasons.push("no_kb_match");
  if (caseData.messages.length > 1) reasons.push("repeat_contact");
  if (langUnknown || replyTier === "C" || caseData.needs_native_reviewer) reasons.push("language_review_needed");
  if (!latest?.extraction.product_category) reasons.push("product_unknown");

  return { eligible: reasons.length === 0, reasons };
}
