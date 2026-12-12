import fs from "node:fs";
import path from "node:path";
import type { NormalizedText } from "./normalizer.js";

/**
 * Stage 4: Abuse, Profanity, Hate & Welfare Module (Spec §6)
 * - Classifies S0..S4 + W (Welfare orthogonal)
 * - Masks slurs for UI/logs and abstracts spans for drafting
 * - Never promotes/demotes safety urgency (except S4 staff threat -> P1, W -> P0)
 */

export type AbuseCategory =
  | "profanity"
  | "insult"
  | "hate_caste"
  | "hate_religion"
  | "hate_gender"
  | "hate_region"
  | "sexual"
  | "threat_violence"
  | "threat_legal"
  | "threat_reputational"
  | "doxxing"
  | "self_harm";

export interface AbuseResult {
  severity: 0 | 1 | 2 | 3 | 4;
  categories: AbuseCategory[];
  welfare_flag: boolean;
  staff_threat: boolean;
  target: "none" | "brand" | "agent" | "self";
  matched_terms_masked: string[];
  masked_text: string;
  abstracted_for_draft: string;
  staff_welfare_note: string | null;
}

interface AbuseLexicon {
  entries: Array<{
    term: string;
    language: string;
    severity_default: number;
    category: AbuseCategory;
    target_required: boolean;
    mild_in_context: boolean;
  }>;
  welfare_patterns: string[];
  staff_violence_patterns: string[];
  sexual_harassment_patterns: string[];
  hate_slur_markers: Record<string, string[]>;
}

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
const ABUSE_LEX_PATH = path.join(ROOT_DIR, "skills", "complaint-triage", "lexicons", "abuse.json");

let cachedLexicon: AbuseLexicon | null = null;
function getAbuseLexicon(): AbuseLexicon {
  if (cachedLexicon) return cachedLexicon;
  cachedLexicon = JSON.parse(fs.readFileSync(ABUSE_LEX_PATH, "utf-8")) as AbuseLexicon;
  return cachedLexicon;
}

function maskTerm(term: string): string {
  if (term.length <= 2) return "*".repeat(term.length);
  return `${term.slice(0, 2)}${"*".repeat(Math.max(2, term.length - 2))}`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function analyzeAbuse(norm: NormalizedText): AbuseResult {
  const lex = getAbuseLexicon();
  const cleanLower = norm.clean.toLowerCase();
  const phoneticLower = norm.phonetic.toLowerCase();

  let severity: 0 | 1 | 2 | 3 | 4 = 0;
  const categories = new Set<AbuseCategory>();
  const matchedRaw: string[] = [];
  let welfareFlag = false;
  let staffThreat = false;

  // 1. Welfare (Self-harm — orthogonal P0 human-only)
  for (const pat of lex.welfare_patterns) {
    if (cleanLower.includes(pat.toLowerCase()) || phoneticLower.includes(pat.toLowerCase())) {
      welfareFlag = true;
      categories.add("self_harm");
    }
  }

  // 2. S4 Staff Violence Threat
  for (const pat of lex.staff_violence_patterns) {
    if (cleanLower.includes(pat.toLowerCase())) {
      staffThreat = true;
      severity = 4;
      categories.add("threat_violence");
      matchedRaw.push(pat);
    }
  }

  // 3. S4 Sexual Harassment
  for (const pat of lex.sexual_harassment_patterns) {
    if (cleanLower.includes(pat.toLowerCase())) {
      severity = 4;
      categories.add("sexual");
      matchedRaw.push(pat);
    }
  }

  // 4. S3 Hate / Discriminatory Slurs
  for (const [cat, markers] of Object.entries(lex.hate_slur_markers)) {
    for (const mk of markers) {
      const re = new RegExp(`\\b${escapeRegExp(mk)}\\b`, "i");
      if (re.test(cleanLower)) {
        severity = Math.max(severity, 3) as 0 | 1 | 2 | 3 | 4;
        categories.add(cat as AbuseCategory);
        matchedRaw.push(mk);
      }
    }
  }

  // 5. Profanity & Insult Lexicon with target/mild context judgement
  const targetedAgent = /\b(you|your\s+staff|your\s+agent|your\s+team|technician|support)\b/i.test(cleanLower);
  const quoted = /("he called me|she said|they called)/i.test(cleanLower);

  for (const entry of lex.entries) {
    const re = new RegExp(`\\b${escapeRegExp(entry.term)}\\b`, "i");
    if (re.test(cleanLower) || (entry.term.length > 3 && re.test(phoneticLower))) {
      if (quoted) continue;
      if (entry.mild_in_context && entry.target_required && !targetedAgent) continue;
      const effSeverity =
        entry.target_required && !targetedAgent && entry.severity_default > 1
          ? 1
          : entry.severity_default;
      severity = Math.max(severity, effSeverity) as 0 | 1 | 2 | 3 | 4;
      if (effSeverity > 0) {
        categories.add(entry.category);
        matchedRaw.push(entry.term);
      }
    }
  }

  let maskedText = norm.original;
  let abstractedForDraft = norm.clean;
  for (const term of matchedRaw) {
    const re = new RegExp(escapeRegExp(term), "gi");
    maskedText = maskedText.replace(re, (m) => maskTerm(m));
    abstractedForDraft = abstractedForDraft.replace(re, "[ABUSIVE_SPAN]");
  }

  const target: AbuseResult["target"] = welfareFlag
    ? "self"
    : targetedAgent && severity >= 2
      ? "agent"
      : severity >= 1
        ? "brand"
        : "none";

  let staffWelfareNote: string | null = null;
  if (welfareFlag) {
    staffWelfareNote = "WELFARE_SELF_HARM: Human duty lead only; no template/bot reply. Surface policy:helplines_v1 internally.";
  } else if (severity >= 3) {
    staffWelfareNote = `S${severity} severe abuse/threat detected — masked by default; agent rotation/lead review enabled.`;
  } else if (severity === 2) {
    staffWelfareNote = "S2 targeted insult — reply remains calm & professional; agent may rotate case.";
  }

  return {
    severity,
    categories: Array.from(categories),
    welfare_flag: welfareFlag,
    staff_threat: staffThreat,
    target,
    matched_terms_masked: matchedRaw.map(maskTerm),
    masked_text: maskedText,
    abstracted_for_draft: abstractedForDraft,
    staff_welfare_note: staffWelfareNote,
  };
}
