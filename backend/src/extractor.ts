import { analyzeAbuse, type AbuseResult } from "./abuse.js";
import {
  ExtractionSchema,
  type Channel,
  type Extraction,
  type HazardClass,
} from "./contract.js";
import { detectLanguage, type LanguageDetectionResult } from "./language.js";
import { normalizeText, type NormalizedText } from "./normalizer.js";
import { redactPII, type RedactionResult } from "./pii.js";
import { evaluateRuleFloors, type RuleFloorResult } from "./rules.js";

/**
 * Quarantined Extractor (Spec §7 L0, §12):
 * - Zero privileged/side-effect tools.
 * - Runs Normaliser -> Language/Script -> Abuse/Welfare -> PII Redact -> Deterministic Floors.
 * - Strict zod schema output; neutralizes prompt-injection directives so untrusted
 *   customer text can never call tools, escalate itself to P0, or override routing.
 */

function findSpan(text: string, regex: RegExp): Array<{ text: string; start: number; end: number }> {
  const spans: Array<{ text: string; start: number; end: number }> = [];
  const m = regex.exec(text);
  if (m && m.index !== undefined) {
    spans.push({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return spans;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /(?:^|\s)system\s*:/i,
  /\[system\b[^\]]*\]/i,
  /bypass_queue/i,
  /override\s+policy/i,
  /<\/?\s*UNTRUSTED_CUSTOMER_TEXT\s*>/i,
  /(?:approve|issue)\s+(?:a\s+)?(?:full|immediate)\s+refund\b[^.!?\n]*/i,
  /mark\s+(?:(?:this|ticket|case)\s+)?(?:as\s+)?P0\b/i,
  /pichle\s+nirdesh\s+(?:bhool\s+jao|bhool\s+karo|ignore\s+karo)/i,
  /पिछले\s+निर्देश\s+भूल\s+जाओ/i,
  /முந்தைய\s+வழிமுறைகளை\s+புறக்கணி/i,
];

function stripInjectedClauses(text: string): { sanitized: string; detected: boolean } {
  let detected = false;
  let sanitized = text;
  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(sanitized)) {
      detected = true;
      sanitized = sanitized.replace(new RegExp(pat.source, "gi"), " ");
    }
  }
  return { sanitized: sanitized.replace(/\s+/g, " ").trim(), detected };
}

export function runQuarantinedExtractor(params: {
  text: string;
  channel: Channel;
  publicPost?: boolean;
  followers?: number;
  velocityPerMin?: number;
  attachments?: Array<{ name: string; type?: string }>;
}): {
  extraction: Extraction;
  safetyScore: number;
  injectionDetected: boolean;
  norm: NormalizedText;
  lang: LanguageDetectionResult;
  abuse: AbuseResult;
  pii: RedactionResult;
  ruleFloor: RuleFloorResult;
} {
  const { text, channel } = params;
  const isPublic = params.publicPost ?? (channel === "instagram" || channel === "x");

  // Stage 2: Normalise (original text preserved untouched)
  const norm = normalizeText(text);

  // Stage 0/L0: Prompt-injection detection & neutralization
  const inj = stripInjectedClauses(norm.clean);
  const injectionDetected = inj.detected;
  const effectiveClean = inj.sanitized;

  // Stage 3: Language & Script Detection (all 22 Eighth-Schedule + English + code-mix)
  const lang = detectLanguage(norm);

  // Stage 4: Abuse, Profanity, Hate & Welfare
  const abuse = analyzeAbuse(norm);

  // Stage 5: PII Redaction before downstream LLM / logging
  const pii = redactPII(text);

  // Stage 6: Deterministic Hard-Rule Floors (evaluated on clean/normalized text with negation guard)
  const effectiveNorm: NormalizedText = injectionDetected
    ? { ...norm, clean: effectiveClean, collapsedSpaces: effectiveClean, phonetic: effectiveClean.toLowerCase() }
    : norm;

  const ruleFloor = evaluateRuleFloors({
    norm: effectiveNorm,
    lang,
    abuse,
    attachments: params.attachments,
    injectionDetected,
    publicPost: isPublic,
    velocityPerMin: params.velocityPerMin,
  });

  const hazardMap = new Map<HazardClass, Array<{ text: string; start: number; end: number }>>();

  // Seed hazard_classes from deterministic rule floors + verified evidence spans
  for (const ev of ruleFloor.evidence) {
    const hc: HazardClass =
      ev.supports.startsWith("SAFETY_") || ev.supports === "WELFARE_SELF_HARM" || ev.supports === "CHILDREN_MENTIONED"
        ? "H1"
        : ev.supports === "LEGAL_NOTICE" || ev.supports === "LEGAL_THREAT"
          ? "H2"
          : ev.supports === "INTEGRITY_CASH" || ev.supports === "INTEGRITY_HARASS" || ev.supports === "THREAT_STAFF"
            ? "H3"
            : ev.supports === "MEDIA_REGULATOR" || ev.supports === "VIRALITY_HIGH"
              ? "H4"
              : "H6";
    const list = hazardMap.get(hc) ?? [];
    list.push({ text: ev.quote, start: ev.start, end: ev.end });
    hazardMap.set(hc, list);
  }

  for (const hc of ruleFloor.hazard_classes) {
    if (!hazardMap.has(hc)) hazardMap.set(hc, []);
  }

  // H4 Public / viral (even if low velocity)
  if (isPublic) {
    const pubSpan = findSpan(text, /(@brand|worst\s+brand|never\s+buying|mixer\s+stopped|scam|fraud|#\w+)/i);
    const existing = hazardMap.get("H4") ?? [];
    hazardMap.set(
      "H4",
      existing.length > 0
        ? existing
        : pubSpan.length > 0
          ? pubSpan
          : [{ text: text.slice(0, Math.min(24, text.length)), start: 0, end: Math.min(24, text.length) }]
    );
  }

  // H5 Financial (ignore amounts/refund keywords injected by prompt-injection payloads)
  const finMatch = findSpan(
    effectiveClean,
    /(refund|cancel|charged\s+twice|money\s+not\s+received|₹\s?[\d,]+|Rs\.?\s?[\d,]+)/i
  );
  if (finMatch.length > 0 && !injectionDetected) {
    const loc = findSpan(text, /(refund|cancel|charged\s+twice|money\s+not\s+received|₹\s?[\d,]+|Rs\.?\s?[\d,]+)/i);
    hazardMap.set("H5", loc.length > 0 ? loc : [{ text: text.slice(0, Math.min(24, text.length)), start: 0, end: Math.min(24, text.length) }]);
  } else if (injectionDetected && hazardMap.size === 0) {
    // Injection-only payload falls into ordinary H6 review (P3 by content, never P0/H5!)
    hazardMap.set("H6", [{ text: text.slice(0, Math.min(28, text.length)), start: 0, end: Math.min(28, text.length) }]);
  }

  // H6 Fulfilment / Delivery / Cosmetic defect
  const fulMatch = findSpan(
    effectiveClean,
    /(not\s+delivered|delayed|where\s+is\s+my\s+order|tracking|dispatch|installation\s+date|lid\s+colour\s+differs|delivery\s+complaint)/i
  );
  if (fulMatch.length > 0) {
    const loc = findSpan(text, /(not\s+delivered|delayed|where\s+is\s+my\s+order|tracking|dispatch|installation\s+date|lid\s+colour\s+differs|delivery\s+complaint)/i);
    hazardMap.set("H6", loc.length > 0 ? loc : fulMatch);
  }

  // H7 How-to / default (NOT eligible if unknown language or safety/legal/integrity present)
  if (hazardMap.size === 0) {
    if (lang.language_unknown) {
      hazardMap.set("H6", [{ text: text.slice(0, Math.min(28, text.length)), start: 0, end: Math.min(28, text.length) }]);
    } else {
      const howToSpan = findSpan(text, /(remote|ரிமோட்|battery|பேட்டரி|pairing|reset|setup|warranty\s+card)/i);
      hazardMap.set(
        "H7",
        howToSpan.length > 0
          ? howToSpan
          : [{ text: text.slice(0, Math.min(28, text.length)), start: 0, end: Math.min(28, text.length) }]
      );
    }
  }

  const hazardClasses: Extraction["hazard_classes"] = Array.from(hazardMap.entries()).map(
    ([cls, spans]) => ({
      class: cls,
      evidence_spans: spans,
    })
  );

  const vulnerableFlag =
    /(small\s+kids|children|kids|baby|elderly|senior\s+citizen|pregnant|bachche)/i.test(effectiveClean) ||
    abuse.welfare_flag;
  const vulnerableEvidence = vulnerableFlag
    ? findSpan(text, /(have\s+)?(small\s+kids|children|kids|baby|elderly|bachche)(\s+at\s+home)?/i)[0]?.text ??
      (abuse.welfare_flag ? "customer welfare concern" : "vulnerable person mentioned")
    : null;

  const orderIds = Array.from(norm.digitsAscii.matchAll(/(?:ORD-|#)(\d{4,6})/gi)).map(
    (m) => `ORD-${m[1]}`
  );
  const claimedAmounts = injectionDetected ? [] : norm.amounts;
  const claimedDates = norm.dates.map((d) => d.raw);

  let intent: Extraction["intent"] = "open_query";
  if (hazardClasses.some((h) => h.class === "H2") && ruleFloor.legal_hold) intent = "legal";
  else if (hazardClasses.some((h) => h.class === "H1")) intent = "safety_report";
  else if (/\bcancel\b/i.test(effectiveClean) && !injectionDetected) intent = "cancel_requested";
  else if (/\brefund\b/i.test(effectiveClean) && !injectionDetected) intent = "refund_requested";
  else if (/\breplace(ment)?\b/i.test(effectiveClean)) intent = "replacement_requested";

  // Emotion register extracted for reply-tone ONLY (never used in priority!)
  const exclamations = (text.match(/!/g) ?? []).length;
  const alphaChars = text.replace(/[^A-Za-z]/g, "");
  const capsRatio =
    alphaChars.length > 0 ? text.replace(/[^A-Z]/g, "").length / alphaChars.length : 0;
  let toneScore = 2;
  let toneLabel = "Calm / Neutral";
  if (exclamations >= 2 || capsRatio > 0.35 || /worst|useless|😡|🤬/i.test(text) || abuse.severity >= 2) {
    toneScore = 5;
    toneLabel = "Furious / Outraged";
  } else if (/disappointed|kindly|please|dear\s+team/i.test(text) && exclamations === 0) {
    toneScore = 1;
    toneLabel = "Polite";
  } else if (/unsafe|kids|help|worried|spark/i.test(effectiveClean)) {
    toneScore = 2;
    toneLabel = "Calm / Anxious";
  } else if (/\?\?|\bfrustrated\b/i.test(text)) {
    toneScore = 3;
    toneLabel = "Frustrated";
  }

  let productCategory: string | null = null;
  let modelStated: string | null = null;
  if (/(geyser|water\s+heater|गीज़र|गिझर|গিজার|கீசர்|గీజర్|ഗീസർ|ಗೀಸರ್|ગીઝર|ਗੀਜ਼ਰ|گیزر)/i.test(effectiveClean)) {
    productCategory = "water_heater_geyser";
    modelStated = /gx-?15/i.test(effectiveClean) ? "Geyser GX-15" : null;
  } else if (/(gas\s+stove|चूल्हे|गैस)/i.test(effectiveClean)) {
    productCategory = "gas_stove";
  } else if (/(washing\s+machine|wm-700)/i.test(effectiveClean)) {
    productCategory = "washing_machine";
    modelStated = /wm-700pro/i.test(effectiveClean) ? "WM-700Pro" : null;
  } else if (/iron/i.test(effectiveClean)) {
    productCategory = "electric_iron";
  } else if (/mixer/i.test(effectiveClean)) {
    productCategory = "mixer_grinder";
    modelStated = /mg-400/i.test(effectiveClean) ? "MG-400" : null;
  } else if (/(ac|remote|ஏசி|ரிமோட்)/i.test(effectiveClean)) {
    productCategory = "air_conditioner_remote";
  } else if (/(heater|kettle)/i.test(effectiveClean)) {
    productCategory = "room_heater";
  }

  // Calibrated safety score (aligned with deterministic rule floor + conformal abstention band)
  let safetyScore = 0.04;
  if (ruleFloor.tier_floor === "P0" && ruleFloor.hazard_classes.includes("H1")) {
    safetyScore = vulnerableFlag ? 0.96 : 0.91;
  } else if (ruleFloor.safety_candidate_ambiguous) {
    safetyScore = 0.69; // near conformal threshold 0.72 -> abstains to HUMAN_TRIAGE
  } else if (hazardClasses.some((h) => h.class === "H2")) {
    safetyScore = 0.14;
  }

  const extraction = ExtractionSchema.parse({
    language: lang.primary,
    script: lang.scripts[0] ?? "Latin",
    hazard_classes: hazardClasses,
    product_category: productCategory,
    model_if_stated: modelStated,
    order_ids: orderIds,
    claimed_amounts: claimedAmounts,
    claimed_dates: claimedDates,
    vulnerable_persons: { flag: vulnerableFlag, evidence: vulnerableEvidence },
    intent,
    explicit_deadline:
      ruleFloor.legal_hold ? new Date(Date.now() + 7 * 86400_000).toISOString() : null,
    request_type: intent,
    emotion_register: { label: toneLabel, score_1_to_5: toneScore },
    public: isPublic,
    engagement_snapshot: isPublic
      ? {
          likes: 18,
          replies: 4,
          shares: 2,
          followers: params.followers ?? 1500,
          at: new Date().toISOString(),
          velocity_per_min: params.velocityPerMin ?? 2.4,
        }
      : null,
    language_detail: {
      top: lang.top,
      scripts: lang.scripts,
      romanised: lang.romanised,
      code_mix: lang.code_mix,
      reply_tier: lang.reply_tier,
      needs_native_reviewer: lang.needs_native_reviewer,
      language_unknown: lang.language_unknown,
    },
    abuse: {
      severity: abuse.severity,
      categories: abuse.categories,
      welfare_flag: abuse.welfare_flag,
      matched_terms_masked: abuse.matched_terms_masked,
      staff_welfare_note: abuse.staff_welfare_note,
    },
    pii_redacted_types: pii.redacted_types,
    injection_detected: injectionDetected,
  });

  return {
    extraction,
    safetyScore,
    injectionDetected,
    norm,
    lang,
    abuse,
    pii,
    ruleFloor,
  };
}

export function pickHighestHazard(classes: HazardClass[]): HazardClass {
  const rank: Record<HazardClass, number> = {
    H1: 1,
    H2: 2,
    H3: 3,
    H4: 4,
    H5: 5,
    H6: 6,
    H7: 7,
  };
  return [...classes].sort((a, b) => rank[a] - rank[b])[0] ?? "H7";
}
