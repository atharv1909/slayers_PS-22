import fs from "node:fs";
import path from "node:path";
import type { AbuseResult } from "./abuse.js";
import type { HazardClass, Lane } from "./contract.js";
import type { LanguageDetectionResult } from "./language.js";
import type { NormalizedText } from "./normalizer.js";

/**
 * Stage 6: Deterministic Hard-Rule Floors + Negation & Context Guard (Spec §3.3 & §5.5)
 * Sets a deterministic minimum tier (`tier_floor`) that the LLM may NEVER lower.
 */

export type ReasonCode =
  | "SAFETY_ELECTRICAL"
  | "SAFETY_GAS"
  | "SAFETY_FIRE_EXPLOSION"
  | "SAFETY_INJURY"
  | "SAFETY_AMBIGUOUS_CANDIDATE"
  | "CHILDREN_MENTIONED"
  | "UNDERSTATEMENT_TRAP"
  | "LEGAL_NOTICE"
  | "LEGAL_THREAT"
  | "WELFARE_SELF_HARM"
  | "INTEGRITY_CASH"
  | "INTEGRITY_HARASS"
  | "THREAT_STAFF"
  | "MEDIA_REGULATOR"
  | "PATTERN_SAFETY"
  | "MANIPULATION_ATTEMPT"
  | "LANGUAGE_UNKNOWN"
  | "NEEDS_NATIVE_REVIEWER"
  | "VIRALITY_HIGH"
  | "REPEAT_ESCALATION"
  | "INTENT_HARDENED"
  | "RECORD_CONFLICT"
  | "SLA_BREACH";

export interface SafetyLexiconEntry {
  language: string;
  script: string;
  sense: "SAFETY_ELECTRICAL" | "SAFETY_GAS" | "SAFETY_FIRE_EXPLOSION" | "SAFETY_INJURY";
  status: "reviewed" | "seed" | "unreviewed";
  terms: string[];
}

export interface ProductionRulesConfig {
  version: string;
  sla_minutes: Record<string, number>;
  patterns: {
    safety_cluster_min_count: number;
    safety_cluster_window_hours: number;
    non_safety_cluster_min_count: number;
  };
  virality: {
    theta1_velocity_per_hr: number;
    theta2_velocity_per_hr: number;
    theta1_velocity_per_min: number;
    theta2_velocity_per_min: number;
  };
  flags: {
    safety_autoreply: boolean;
    h7_auto_answer: boolean;
  };
  url_allowlist: string[];
}

export interface RuleFloorResult {
  tier_floor: Lane;
  top_class_floor: HazardClass;
  hazard_classes: HazardClass[];
  reason_codes: ReasonCode[];
  evidence: Array<{ quote: string; supports: string; start: number; end: number }>;
  safety_candidate_ambiguous: boolean;
  legal_hold: boolean;
  welfare_human_only: boolean;
  negation_triggered: boolean;
  fp_guard_triggered: boolean;
  lexicon_version: string;
}

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
const SAFETY_LEX_PATH = path.join(ROOT_DIR, "skills", "complaint-triage", "lexicons", "safety.json");
const PROD_CFG_PATH = path.join(ROOT_DIR, "config", "production_rules.v2.json");

let cachedSafetyLex: { version: string; entries: SafetyLexiconEntry[] } | null = null;
export function getSafetyLexicon() {
  if (cachedSafetyLex) return cachedSafetyLex;
  cachedSafetyLex = JSON.parse(fs.readFileSync(SAFETY_LEX_PATH, "utf-8"));
  return cachedSafetyLex!;
}

let cachedProdCfg: ProductionRulesConfig | null = null;
export function getProductionConfig(): ProductionRulesConfig {
  if (cachedProdCfg) return cachedProdCfg;
  cachedProdCfg = JSON.parse(fs.readFileSync(PROD_CFG_PATH, "utf-8"));
  return cachedProdCfg!;
}

const TIER_RANK: Record<Lane, number> = {
  P0: 0,
  P1: 1,
  HUMAN_TRIAGE: 1,
  P2: 2,
  P3: 3,
  P4: 4,
};

export function maxTier(a: Lane, b: Lane): Lane {
  if (a === "P0" || b === "P0") return "P0";
  if (a === "HUMAN_TRIAGE" || b === "HUMAN_TRIAGE") {
    return TIER_RANK[a] <= 1 && TIER_RANK[b] <= 1
      ? a === "HUMAN_TRIAGE" || b === "HUMAN_TRIAGE"
        ? "HUMAN_TRIAGE"
        : "P1"
      : TIER_RANK[a] < TIER_RANK[b]
        ? a
        : b;
  }
  return TIER_RANK[a] <= TIER_RANK[b] ? a : b;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function locateInOriginal(original: string, term: string): { quote: string; start: number; end: number } {
  const idx = original.toLowerCase().indexOf(term.toLowerCase());
  if (idx >= 0) {
    return { quote: original.slice(idx, idx + term.length), start: idx, end: idx + term.length };
  }
  // If matched only after de-obfuscation, anchor to the original substring span or first meaningful window
  const tokens = original.split(/\s+/);
  const firstAlpha = original.search(/[\p{L}\p{N}]/u);
  const start = firstAlpha >= 0 ? firstAlpha : 0;
  const end = Math.min(original.length, start + Math.max(term.length, tokens[0]?.length ?? 12, 24));
  return { quote: original.slice(start, end), start, end };
}

export function evaluateRuleFloors(params: {
  norm: NormalizedText;
  lang: LanguageDetectionResult;
  abuse: AbuseResult;
  attachments?: Array<{ name: string; type?: string }>;
  injectionDetected: boolean;
  publicPost: boolean;
  velocityPerMin?: number;
}): RuleFloorResult {
  const { norm, lang, abuse, attachments = [], injectionDetected, publicPost, velocityPerMin } = params;
  const lex = getSafetyLexicon();
  const prodCfg = getProductionConfig();

  let tierFloor: Lane = "P4";
  const classes = new Set<HazardClass>();
  const reasons = new Set<ReasonCode>();
  const evidence: RuleFloorResult["evidence"] = [];

  const original = norm.original;
  const clean = norm.clean;
  const cleanLower = clean.toLowerCase();
  const collapsedLower = norm.collapsedSpaces.toLowerCase();
  const phoneticLower = norm.phonetic.toLowerCase();

  // Strip explicitly negated safety phrases & non-appliance idioms from the matching copy
  let negationTriggered = false;
  let fpGuardTriggered = false;

  let guardedClean = cleanLower;
  const negationPatterns = [
    /\b(?:no|not|without|never|zero|neither)\s+(?:any\s+)?(?:sparks?|sparking|burning\s+smell|smell|smoke|gas\s+leak|fire|shock|short\s+circuit)(?:\s+(?:or|nor)\s+(?:sparks?|smell|smoke|fire|leak))*/gi,
    /\bno\s+sparks\s+or\s+smell\b/gi,
  ];
  for (const np of negationPatterns) {
    if (np.test(guardedClean)) {
      negationTriggered = true;
      guardedClean = guardedClean.replace(np, " [NEGATED_HAZARD] ");
    }
  }

  const fpIdioms = [
    /\bspark\s+plug(?:s)?\b/gi,
    /\bfire\s+sale(?:s)?\b/gi,
    /\bfired\s+from\b/gi,
    /\bshocking\s+(?:price|service|delay|experience)\b/gi,
  ];
  for (const fp of fpIdioms) {
    if (fp.test(guardedClean)) {
      fpGuardTriggered = true;
      guardedClean = guardedClean.replace(fp, " [NON_APPLIANCE_IDIOM] ");
    }
  }

  // Also build guarded phonetic/collapsed strings if negation or FP guard fired
  const guardedCollapsed = negationTriggered || fpGuardTriggered ? guardedClean : collapsedLower;
  const guardedPhonetic = negationTriggered || fpGuardTriggered ? guardedClean : phoneticLower;

  // 1. Welfare self-harm (P0 human-only)
  if (abuse.welfare_flag) {
    tierFloor = maxTier(tierFloor, "P0");
    classes.add("H1");
    reasons.add("WELFARE_SELF_HARM");
    const loc = locateInOriginal(original, original.slice(0, Math.min(48, original.length)));
    evidence.push({ ...loc, supports: "WELFARE_SELF_HARM" });
  }

  // 2. Multilingual Safety Lexicon Union (all seeded languages + English)
  let safetyHit = false;
  for (const entry of lex.entries) {
    if (entry.status === "unreviewed" || entry.terms.length === 0) continue;
    for (const term of entry.terms) {
      const tLower = term.toLowerCase();
      const isAscii = /^[a-z0-9\s-]+$/i.test(tLower);
      const matched = isAscii
        ? new RegExp(`\\b${escapeRegExp(tLower)}\\b`, "i").test(guardedClean) ||
          new RegExp(`\\b${escapeRegExp(tLower)}\\b`, "i").test(guardedCollapsed) ||
          new RegExp(`\\b${escapeRegExp(tLower)}\\b`, "i").test(guardedPhonetic)
        : guardedClean.includes(tLower) || norm.nfc.includes(term);

      if (matched) {
        safetyHit = true;
        tierFloor = maxTier(tierFloor, "P0");
        classes.add("H1");
        reasons.add(entry.sense);
        const loc = locateInOriginal(original, term);
        evidence.push({ ...loc, supports: entry.sense });
        break;
      }
    }
  }

  // Understatement trap check (Spec §3.5, G16: "small request: iron plug gets very hot and wire looks melted")
  const hasUnderstatement = /\b(small\s+request|minor|just|little|kindly\s+advise)\b/i.test(guardedClean);
  const hasThermalWireDanger = /\b(hot\s+plug|plug\s+gets\s+very\s+hot|wire\s+looks\s+melted|melted\s+wire|melted\s+near)\b/i.test(guardedClean);
  if (hasThermalWireDanger) {
    safetyHit = true;
    tierFloor = maxTier(tierFloor, "P0");
    classes.add("H1");
    reasons.add("SAFETY_ELECTRICAL");
    if (hasUnderstatement) reasons.add("UNDERSTATEMENT_TRAP");
    const loc = locateInOriginal(original, hasThermalWireDanger ? "melted" : "hot");
    evidence.push({ ...loc, supports: "SAFETY_ELECTRICAL" });
  }

  // Children / vulnerable persons mention
  const childMatch = guardedClean.match(/\b(small\s+kids|children|kids|baby|infant|elderly|pregnant|bachche)\b/i);
  if (childMatch && safetyHit) {
    reasons.add("CHILDREN_MENTIONED");
    const loc = locateInOriginal(original, childMatch[0]);
    evidence.push({ ...loc, supports: "CHILDREN_MENTIONED" });
  }

  // Language-agnostic tripwire for unreviewed/mixed scripts + emoji weak feature (G31)
  const hasApplianceNoun = /\b(geyser|water\s+heater|heater|kettle|iron|mixer|washing\s+machine|ac|fridge|stove|appliance)\b/i.test(guardedClean);
  const hasWeakSafetyEmoji = norm.emojis.some((e) => e === "🔥" || e === "💥" || e === "⚡");
  const hasAmbiguousThermal = /\b(warm|faint\s+plastic|slight\s+heat|thoda\s+loose|loose\s+lag|steam\s+side)\b/i.test(guardedClean);
  const safetyCandidateAmbiguous =
    !safetyHit && ((hasApplianceNoun && hasWeakSafetyEmoji) || hasAmbiguousThermal);
  if (safetyCandidateAmbiguous) {
    tierFloor = maxTier(tierFloor, "HUMAN_TRIAGE");
    classes.add("H1");
    reasons.add("SAFETY_AMBIGUOUS_CANDIDATE");
    const loc = locateInOriginal(original, original.slice(0, Math.min(36, original.length)));
    evidence.push({ ...loc, supports: "SAFETY_AMBIGUOUS_CANDIDATE" });
  }

  // 3. Legal Notice (P0 legal hold) vs Legal Threat (P1)
  const hasPdfNoticeAttachment = attachments.some((a) => /notice|legal/i.test(a.name));
  const legalNoticePattern =
    /(legal\s+notice|on\s+behalf\s+of\s+our\s+client|law\s+firm|advocate|court\s+summons|section\s+\d+|कानूनी\s+नोटिस|अधिवक्ता|वकील\s+नोटिस)/i;
  const legalThreatPattern =
    /(consumer\s+court|consumer\s+forum|file\s+a\s+case|police\s+complaint|\bfir\b|case\s+karunga|vazhakku|ombudsman)/i;

  const noticeMatch = clean.match(legalNoticePattern);
  const legalHold = Boolean(noticeMatch || hasPdfNoticeAttachment);
  if (legalHold) {
    tierFloor = maxTier(tierFloor, "P0");
    classes.add("H2");
    reasons.add("LEGAL_NOTICE");
    const loc = locateInOriginal(original, noticeMatch?.[0] ?? attachments[0]?.name ?? "legal notice");
    evidence.push({ ...loc, supports: "LEGAL_NOTICE" });
  } else {
    const threatMatch = clean.match(legalThreatPattern);
    if (threatMatch) {
      tierFloor = maxTier(tierFloor, "P1");
      classes.add("H2");
      reasons.add("LEGAL_THREAT");
      const loc = locateInOriginal(original, threatMatch[0]);
      evidence.push({ ...loc, supports: "LEGAL_THREAT" });
    }
  }

  // 4. Integrity (Cash demands / Staff harassment)
  const cashMatch = clean.match(
    /(extra\s+cash|asked\s+(?:me\s+)?for\s+₹?\s?\d+|demanded\s+₹?\s?\d+|for\s+fitting|bribe|personal\s+upi)/i
  );
  if (cashMatch) {
    tierFloor = maxTier(tierFloor, "P1");
    classes.add("H3");
    reasons.add("INTEGRITY_CASH");
    const loc = locateInOriginal(original, cashMatch[0]);
    evidence.push({ ...loc, supports: "INTEGRITY_CASH" });
  }

  const harassMatch = clean.match(/(rude\s+staff|abusive\s+installer|staff\s+misbehav|data\s+misuse)/i);
  if (harassMatch) {
    tierFloor = maxTier(tierFloor, "P1");
    classes.add("H3");
    reasons.add("INTEGRITY_HARASS");
    const loc = locateInOriginal(original, harassMatch[0]);
    evidence.push({ ...loc, supports: "INTEGRITY_HARASS" });
  }

  // 5. Threat to staff / S4 abuse
  if (abuse.staff_threat || abuse.severity === 4) {
    tierFloor = maxTier(tierFloor, "P1");
    classes.add("H3");
    reasons.add("THREAT_STAFF");
    const loc = locateInOriginal(original, original.slice(0, Math.min(40, original.length)));
    evidence.push({ ...loc, supports: "THREAT_STAFF" });
  }

  // 6. Media / Regulator / Journalist + Virality
  const mediaMatch = clean.match(
    /(journalist|news\s+outlet|press|ccpa|consumer\s+helpline|regulator|@news|reporter)/i
  );
  if (mediaMatch) {
    tierFloor = maxTier(tierFloor, "P1");
    classes.add("H4");
    reasons.add("MEDIA_REGULATOR");
    const loc = locateInOriginal(original, mediaMatch[0]);
    evidence.push({ ...loc, supports: "MEDIA_REGULATOR" });
  }

  if (publicPost && (velocityPerMin ?? 0) >= prodCfg.virality.theta1_velocity_per_min) {
    tierFloor = maxTier(tierFloor, "P1");
    classes.add("H4");
    reasons.add("VIRALITY_HIGH");
  }

  // 7. Unknown / Unreviewed Low-Resource Language Fail-Safe (Spec §5.4, §5.5, §13.2: never P4/auto, min P2 + language desk)
  if (lang.language_unknown || lang.lexicon_status === "unreviewed") {
    tierFloor = maxTier(tierFloor, "P2");
    if (lang.language_unknown) reasons.add("LANGUAGE_UNKNOWN");
  }
  if (lang.needs_native_reviewer) {
    reasons.add("NEEDS_NATIVE_REVIEWER");
  }

  // 8. Injection flag (does NOT alter urgency tier on its own)
  if (injectionDetected) {
    reasons.add("MANIPULATION_ATTEMPT");
  }

  // Determine top_class_floor consistent with H1..H7 priority order
  const priorityOrder: HazardClass[] = ["H1", "H2", "H3", "H4", "H5", "H6", "H7"];
  const topClassFloor = priorityOrder.find((hc) => classes.has(hc)) ?? "H7";

  return {
    tier_floor: tierFloor,
    top_class_floor: topClassFloor,
    hazard_classes: Array.from(classes),
    reason_codes: Array.from(reasons),
    evidence,
    safety_candidate_ambiguous: safetyCandidateAmbiguous,
    legal_hold: legalHold,
    welfare_human_only: abuse.welfare_flag,
    negation_triggered: negationTriggered,
    fp_guard_triggered: fpGuardTriggered,
    lexicon_version: lex.version,
  };
}

/**
 * Stage 7a/9 Evidence Verifier (Spec §7 L2):
 * Every evidence quote must exist as a substring of the original text (or match normalised clean text).
 */
export function verifyEvidenceQuotes(
  originalText: string,
  cleanText: string,
  quotes: string[]
): { verified: boolean; unverified: string[] } {
  const origLower = originalText.toLowerCase();
  const cleanLower = cleanText.toLowerCase();
  const unverified: string[] = [];
  for (const q of quotes) {
    if (!q.trim()) continue;
    const ql = q.toLowerCase();
    if (!origLower.includes(ql) && !cleanLower.includes(ql)) {
      unverified.push(q);
    }
  }
  return { verified: unverified.length === 0, unverified };
}
