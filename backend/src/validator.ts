import type { Channel, Draft, HazardClass } from "./contract.js";

/**
 * Deterministic Public-Reply Safety & Pre-Action Validator Hook (Spec §10 & §11).
 * Code-enforced, never prompt-only.
 */
export function validateDraftHook(params: {
  text: string;
  is_public: boolean;
  channel: Channel;
  top_class: HazardClass;
  macro_id?: string | null;
}): Draft["validator"] {
  const { text, is_public, channel, top_class, macro_id } = params;

  const hasLiability =
    /(our\s+product\s+is\s+defective|our\s+fault|we\s+are\s+liable|our\s+installer\s+was\s+wrong|admit\s+fault|manufacturing\s+defect)/i.test(
      text
    );
  const hasPublicRefundPromise =
    is_public &&
    /(will\s+refund|guarantee\s+(a\s+)?refund|compensat(e|ion)\s+₹|full\s+refund\s+now|send\s+replacement\s+immediately)/i.test(
      text
    );
  const hasPii =
    is_public &&
    /(#\d{4,}|ORD-\d+|\+91[-\s]?\d{5,}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b\d{10}\b)/i.test(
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
    /(open\s+the\s+cover|repair\s+it\s+yourself|safe\s+to\s+use)/i.test(text);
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
      passed: !hasPublicRefundPromise,
      detail: hasPublicRefundPromise
        ? "Contains refund or compensation promise in public"
        : "No unapproved monetary promise",
    },
    {
      rule: "No PII leak",
      passed: !hasPii,
      detail: hasPii
        ? "Contains order number, email, or phone number in public reply"
        : "No PII detected",
    },
    {
      rule: "Safety within approved macro",
      passed: !safetyBeyondMacro,
      detail: safetyBeyondMacro
        ? "Unsafe DIY/electrical advice outside approved safety macro"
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
 * Approval Gate Hook (Spec §11):
 * Blocks any side-effect execution unless validator passed and a non-empty approval_token exists.
 */
export function enforceApprovalGateHook(draft: Draft, token: string | null | undefined): {
  allowed: boolean;
  reason?: string;
} {
  if (!draft.validator.passed || draft.approval_status === "blocked") {
    return { allowed: false, reason: "Validator hook blocked this draft." };
  }
  if (!token || !token.startsWith("TOK-")) {
    return { allowed: false, reason: "Missing valid human approval_token." };
  }
  return { allowed: true };
}
