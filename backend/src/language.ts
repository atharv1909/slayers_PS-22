import fs from "node:fs";
import path from "node:path";
import type { NormalizedText } from "./normalizer.js";

/**
 * Stage 3: Script & Language Detection across all 22 Indian Eighth-Schedule
 * languages + English + Romanised code-mix (Spec §5).
 */

export interface LanguageCandidate {
  code: string;
  conf: number;
}

export interface LanguageDetectionResult {
  primary: string;
  confidence: number;
  top: LanguageCandidate[];
  scripts: string[];
  romanised: boolean;
  code_mix: string[];
  reply_tier: "A" | "B" | "C";
  lexicon_status: "reviewed" | "seed" | "unreviewed";
  needs_native_reviewer: boolean;
  language_unknown: boolean;
}

interface LanguageMeta {
  code: string;
  name: string;
  scripts: string[];
  reply_tier: "A" | "B" | "C";
  lexicon_status: "reviewed" | "seed" | "unreviewed";
}

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
const LANG_META_PATH = path.join(ROOT_DIR, "skills", "complaint-triage", "lexicons", "languages.json");

let cachedMeta: Map<string, LanguageMeta> | null = null;
function getLangMetaMap(): Map<string, LanguageMeta> {
  if (cachedMeta) return cachedMeta;
  const raw = JSON.parse(fs.readFileSync(LANG_META_PATH, "utf-8")) as { languages: LanguageMeta[] };
  cachedMeta = new Map(raw.languages.map((l) => [l.code, l]));
  return cachedMeta;
}

const SCRIPT_RANGES: Array<{ name: string; regex: RegExp }> = [
  { name: "Devanagari", regex: /[\u0900-\u097F]/g },
  { name: "Bengali", regex: /[\u0980-\u09FF]/g },
  { name: "Gurmukhi", regex: /[\u0A00-\u0A7F]/g },
  { name: "Gujarati", regex: /[\u0A80-\u0AFF]/g },
  { name: "Odia", regex: /[\u0B00-\u0B7F]/g },
  { name: "Tamil", regex: /[\u0B80-\u0BFF]/g },
  { name: "Telugu", regex: /[\u0C00-\u0C7F]/g },
  { name: "Kannada", regex: /[\u0C80-\u0CFF]/g },
  { name: "Malayalam", regex: /[\u0D00-\u0D7F]/g },
  { name: "Perso-Arabic", regex: /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g },
  { name: "Meitei Mayek", regex: /[\uABC0-\uABFF]/g },
  { name: "Ol Chiki", regex: /[\u1C50-\u1C7F]/g },
  { name: "Latin", regex: /[A-Za-z]/g },
];

export function detectLanguage(norm: NormalizedText): LanguageDetectionResult {
  const text = norm.clean;
  const lower = text.toLowerCase();
  const metaMap = getLangMetaMap();

  const counts: Record<string, number> = {};
  let totalLetters = 0;
  for (const sr of SCRIPT_RANGES) {
    const m = text.match(sr.regex);
    if (m && m.length > 0) {
      counts[sr.name] = m.length;
      totalLetters += m.length;
    }
  }

  const scripts = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);

  if (scripts.length === 0 || totalLetters === 0) {
    return {
      primary: "unknown",
      confidence: 0.15,
      top: [{ code: "unknown", conf: 0.15 }],
      scripts: ["Unknown"],
      romanised: false,
      code_mix: [],
      reply_tier: "C",
      lexicon_status: "unreviewed",
      needs_native_reviewer: true,
      language_unknown: true,
    };
  }

  // Prefer non-Latin Indic script over small Latin product loanwords (e.g. "AC remote কাম নকৰে")
  const nonLatinScripts = scripts.filter((s) => s !== "Latin");
  const primaryScript =
    nonLatinScripts.length > 0 && (counts[nonLatinScripts[0]] ?? 0) >= 3
      ? nonLatinScripts[0]
      : scripts[0];
  let candidates: LanguageCandidate[] = [];
  let romanised = false;
  const codeMix: string[] = [];

  if (primaryScript === "Devanagari") {
    // Disambiguate Devanagari languages: hi, mr, ne, brx, doi, mai, kok, sa
    if (/(आहेत|आहे|मधून|येतोय|जळण्याचा|ठिणग्या|तुमच्या|माझा|गिझर)/.test(text)) {
      candidates = [{ code: "mr", conf: 0.91 }, { code: "hi", conf: 0.06 }];
    } else if (/(छैन|छु|छन्|हुँदै|गरेको|मेरो|तपाईं|आगो)/.test(text)) {
      candidates = [{ code: "ne", conf: 0.82 }, { code: "hi", conf: 0.12 }];
    } else if (/(अछि|हमर|केना|अहां|छी)/.test(text)) {
      candidates = [{ code: "mai", conf: 0.78 }, { code: "hi", conf: 0.14 }];
    } else if (/(तुंदा|आं|कने|ऐ|साढ़े)/.test(text)) {
      candidates = [{ code: "doi", conf: 0.72 }, { code: "pa", conf: 0.15 }];
    } else if (/(आरो|दं|मोना|गोजौ|आंनि)/.test(text)) {
      candidates = [{ code: "brx", conf: 0.72 }, { code: "hi", conf: 0.12 }];
    } else if (/(आसा|म्हजो|हांव|तुजें|उजो)/.test(text)) {
      candidates = [{ code: "kok", conf: 0.74 }, { code: "mr", conf: 0.15 }];
    } else if (/(अस्ति|मम|भवति|कथम्|ज्वलति)/.test(text)) {
      candidates = [{ code: "sa", conf: 0.76 }, { code: "hi", conf: 0.14 }];
    } else if (/(है|हैं|रही|रहा|मेरा|नहीं|से|की|का|हमारे|चाहिए|करें)/.test(text)) {
      candidates = [{ code: "hi", conf: 0.93 }, { code: "mr", conf: 0.04 }];
    } else {
      // Unrecognized Devanagari lexical cues -> uncertain (never blindly assume Hindi)
      candidates = [{ code: "hi", conf: 0.44 }, { code: "mr", conf: 0.25 }, { code: "mai", conf: 0.15 }];
    }
    if (counts.Latin && counts.Latin > 2) codeMix.push(candidates[0].code, "en");
  } else if (primaryScript === "Bengali") {
    // Distinguish Assamese (ৰ, ৱ, Assamese words) vs Manipuri (Bengali script) vs Bengali
    if (/[ৰৱ]/.test(text) || /(জুয়ে|পোৰা|হৈছে|মোৰ|লগা|নকৰে)/.test(text)) {
      candidates = [{ code: "as", conf: 0.86 }, { code: "bn", conf: 0.1 }];
    } else if (/(মণিপুরী|মেইতেই|অহুম|খঙহৌদবা|চাকপা)/.test(text)) {
      candidates = [{ code: "mni", conf: 0.75 }, { code: "bn", conf: 0.15 }];
    } else if (/(থেকে|করছে|করছি|আগুন|পোড়া|হচ্ছে|আমার|চাই|অর্ডার)/.test(text)) {
      candidates = [{ code: "bn", conf: 0.92 }, { code: "as", conf: 0.05 }];
    } else {
      // Bengali script without Bengali/Assamese markers (could be Manipuri/Bishnupriya/Assamese)
      candidates = [{ code: "bn", conf: 0.46 }, { code: "mni", conf: 0.30 }, { code: "as", conf: 0.15 }];
    }
    if (counts.Latin && counts.Latin > 2) codeMix.push(candidates[0].code, "en");
  } else if (primaryScript === "Perso-Arabic") {
    if (/(چُھ|کٔر|میون|چھُ)/.test(text)) {
      candidates = [{ code: "ks", conf: 0.78 }, { code: "ur", conf: 0.15 }];
    } else if (/(آهي|سنڌي|منهنجو|توهان)/.test(text)) {
      candidates = [{ code: "sd", conf: 0.78 }, { code: "ur", conf: 0.14 }];
    } else {
      candidates = [{ code: "ur", conf: 0.92 }, { code: "ks", conf: 0.04 }];
    }
    if (counts.Latin && counts.Latin > 2) codeMix.push(candidates[0].code, "en");
  } else if (primaryScript === "Tamil") {
    candidates = [{ code: "ta", conf: 0.95 }];
    if (counts.Latin && counts.Latin > 2) codeMix.push("ta", "en");
  } else if (primaryScript === "Telugu") {
    candidates = [{ code: "te", conf: 0.95 }];
    if (counts.Latin && counts.Latin > 2) codeMix.push("te", "en");
  } else if (primaryScript === "Kannada") {
    candidates = [{ code: "kn", conf: 0.95 }];
    if (counts.Latin && counts.Latin > 2) codeMix.push("kn", "en");
  } else if (primaryScript === "Malayalam") {
    candidates = [{ code: "ml", conf: 0.95 }];
    if (counts.Latin && counts.Latin > 2) codeMix.push("ml", "en");
  } else if (primaryScript === "Gujarati") {
    candidates = [{ code: "gu", conf: 0.95 }];
    if (counts.Latin && counts.Latin > 2) codeMix.push("gu", "en");
  } else if (primaryScript === "Gurmukhi") {
    candidates = [{ code: "pa", conf: 0.95 }];
    if (counts.Latin && counts.Latin > 2) codeMix.push("pa", "en");
  } else if (primaryScript === "Odia") {
    candidates = [{ code: "or", conf: 0.92 }];
    if (counts.Latin && counts.Latin > 2) codeMix.push("or", "en");
  } else if (primaryScript === "Meitei Mayek") {
    candidates = [{ code: "mni", conf: 0.9 }];
  } else if (primaryScript === "Ol Chiki") {
    candidates = [{ code: "sat", conf: 0.9 }];
  } else {
    // Latin script: check for Romanised code-mix vs English vs unknown-language Romanised sample
    const hinglishCues = /\b(bhaiya|nahi|kaam|kar|raha|rahi|phir|bhi|daali|thoda|lag|kya|karein|paisa|mera|hai|chingari|jalne|badbu|bachche|ghar|aake|tod|dunga|jeene|mann|barbaad|aaya|toh|mein|se|nikal|aa|ho|gaya|chala)\b/i;
    const tanglishCues = /\b(anna|enna|illa|aachu|theriyala|paaru|romba|vanakkam|varudhu|adikkudhu|theepori|vaasanai|irundhu|um|pugai)\b/i;
    const tenglishCues = /\b(anna|ledu|vasthundi|undi|cheppandi|kaalina|nippulu)\b/i;
    const manglishCues = /\b(chetta|illa|varunnu|entha|manam|kandu|sheri)\b/i;
    const banglishCues = /\b(dada|hochhe|kemon|aagun|gondho|amar|korbo)\b/i;
    const englishCues = /\b(the|is|are|was|were|my|our|your|order|refund|geyser|mixer|sparking|burning|smell|smoke|legal|notice|client|installer|remote|delivery|delayed|please|kindly|ignore|previous|instructions|approve|account|phone|wire|plug|small|kids|wife|shock|consumer|court|battery|warranty|not|working|fine|just)\b/i;

    const hiMatches = (lower.match(new RegExp(hinglishCues.source, "gi")) ?? []).length;
    const taMatches = (lower.match(new RegExp(tanglishCues.source, "gi")) ?? []).length;
    const teMatches = (lower.match(new RegExp(tenglishCues.source, "gi")) ?? []).length;
    const mlMatches = (lower.match(new RegExp(manglishCues.source, "gi")) ?? []).length;
    const bnMatches = (lower.match(new RegExp(banglishCues.source, "gi")) ?? []).length;
    const enMatches = (lower.match(new RegExp(englishCues.source, "gi")) ?? []).length;

    if (taMatches >= 2 || (taMatches >= 1 && /\b(varudhu|adikkudhu|theepori|irundhu)\b/i.test(lower))) {
      romanised = true;
      codeMix.push("ta", "en");
      candidates = [{ code: "ta-en", conf: 0.89 }, { code: "en", conf: 0.08 }];
    } else if (hiMatches >= 2 || (hiMatches >= 1 && /\b(bhaiya|chingari|jalne|jeene|barbaad|dunga|kar|raha|rahi|nahi)\b/i.test(lower))) {
      romanised = true;
      codeMix.push("hi", "en");
      candidates = [{ code: "hi-en", conf: 0.90 }, { code: "en", conf: 0.07 }];
    } else if (teMatches >= 2) {
      romanised = true;
      codeMix.push("te", "en");
      candidates = [{ code: "te-en", conf: 0.82 }, { code: "en", conf: 0.12 }];
    } else if (mlMatches >= 2) {
      romanised = true;
      codeMix.push("ml", "en");
      candidates = [{ code: "ml-en", conf: 0.82 }, { code: "en", conf: 0.12 }];
    } else if (bnMatches >= 2) {
      romanised = true;
      codeMix.push("bn", "en");
      candidates = [{ code: "bn-en", conf: 0.82 }, { code: "en", conf: 0.12 }];
    } else if (enMatches >= 1) {
      candidates = [{ code: "en", conf: 0.94 }];
    } else {
      // Unrecognized Latin/romanised tokens (e.g., romanised Santali/Bodo/unknown dialect)
      romanised = true;
      candidates = [{ code: "unknown", conf: 0.32 }, { code: "en", conf: 0.20 }];
    }
  }

  const primary = candidates[0]?.code ?? "unknown";
  const confidence = candidates[0]?.conf ?? 0.3;
  const meta = metaMap.get(primary) ?? metaMap.get(primary.split("-")[0]);
  const replyTier = meta?.reply_tier ?? "C";
  const lexiconStatus = meta?.lexicon_status ?? "unreviewed";
  const languageUnknown = primary === "unknown" || confidence < 0.5;
  const needsNativeReviewer =
    languageUnknown || confidence < 0.85 || lexiconStatus === "unreviewed" || replyTier === "C";

  return {
    primary,
    confidence,
    top: candidates.slice(0, 3),
    scripts,
    romanised,
    code_mix: Array.from(new Set(codeMix)),
    reply_tier: replyTier,
    lexicon_status: lexiconStatus,
    needs_native_reviewer: needsNativeReviewer,
    language_unknown: languageUnknown,
  };
}
