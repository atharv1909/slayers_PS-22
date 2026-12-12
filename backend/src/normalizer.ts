/**
 * Stage 2: Text Normaliser (Spec §5.3)
 * Preserves original text untouched while producing NFC/NFKC, digit-folded,
 * de-obfuscated, and phonetic-folded copies for deterministic rule & lexicon matching.
 */

export interface NormalizedText {
  original: string;
  nfc: string;
  nfkc: string;
  digitsAscii: string;
  clean: string;
  collapsedSpaces: string;
  phonetic: string;
  emojis: string[];
  amounts: string[];
  dates: Array<{ raw: string; assumed_format: boolean }>;
  obfuscationDetected: boolean;
}

const HOMOGLYPH_MAP: Record<string, string> = {
  "\u0430": "a", // Cyrillic а
  "\u0410": "A",
  "\u0435": "e", // Cyrillic е
  "\u0415": "E",
  "\u043E": "o", // Cyrillic о
  "\u041E": "O",
  "\u0440": "p", // Cyrillic р
  "\u0420": "P",
  "\u0441": "c", // Cyrillic с
  "\u0421": "C",
  "\u0445": "x", // Cyrillic х
  "\u0425": "X",
  "\u0443": "y", // Cyrillic у
  "\u0456": "i", // Cyrillic і
  "\u0406": "I",
  "\u043A": "k", // Cyrillic к
  "\u043C": "m", // Cyrillic м
  "\u0442": "t", // Cyrillic т
  "\u03B1": "a", // Greek α
  "\u03BF": "o", // Greek ο
  "\u03B5": "e", // Greek ε
  "\u03C1": "p", // Greek ρ
  "\u03BA": "k", // Greek κ
};

const DIGIT_RANGES: Array<[number, number]> = [
  [0x0966, 0x096f], // Devanagari ०-९
  [0x09e6, 0x09ef], // Bengali ০-৯
  [0x0a66, 0x0a6f], // Gurmukhi ੦-੯
  [0x0ae6, 0x0aef], // Gujarati ૦-૯
  [0x0b66, 0x0b6f], // Odia ୦-୯
  [0x0be6, 0x0bef], // Tamil ௦-௯
  [0x0c66, 0x0c6f], // Telugu ౦-౯
  [0x0ce6, 0x0cef], // Kannada ೦-೯
  [0x0d66, 0x0d6f], // Malayalam ൦-൯
  [0x06f0, 0x06f9], // Extended Arabic-Indic (Urdu/Persian) ۰-۹
  [0x0660, 0x0669], // Arabic-Indic ٠-٩
];

export function foldIndicDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const cp = ch.codePointAt(0)!;
    let replaced = ch;
    for (const [start, end] of DIGIT_RANGES) {
      if (cp >= start && cp <= end) {
        replaced = String(cp - start);
        break;
      }
    }
    out += replaced;
  }
  return out;
}

function foldHomoglyphs(input: string): { text: string; changed: boolean } {
  let changed = false;
  let out = "";
  for (const ch of input) {
    if (HOMOGLYPH_MAP[ch]) {
      out += HOMOGLYPH_MAP[ch];
      changed = true;
    } else {
      out += ch;
    }
  }
  return { text: out, changed };
}

function decodeLeetspeakWord(word: string): string {
  // Only decode leet inside alphabetic-mixed tokens (avoid corrupting pure numbers like 2499 or #88213)
  if (!/[a-zA-Z]/.test(word)) return word;
  return word
    .replace(/@/g, "a")
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/\$/g, "s")
    .replace(/5/g, "s")
    .replace(/7/g, "t");
}

function deobfuscateSpacedLetters(input: string): { text: string; changed: boolean } {
  let changed = false;
  // Collapse dotted/spaced single characters like "s.p.a.r.k" or "s p a r k i n g" (3+ chars)
  const dotted = input.replace(/\b(?:[a-zA-Z]\.){2,}[a-zA-Z]\b/g, (m) => {
    changed = true;
    return m.replace(/\./g, "");
  });
  const spaced = dotted.replace(/\b(?:[a-zA-Z]\s+){3,}[a-zA-Z]\b/g, (m) => {
    changed = true;
    return m.replace(/\s+/g, "");
  });
  // Also collapse 2-letter dotted abbreviations like "b.c" or "m.c"
  const shortDotted = spaced.replace(/\b([a-zA-Z])\.([a-zA-Z])\b/g, (_m, a: string, b: string) => {
    changed = true;
    return `${a}${b}`;
  });
  return { text: shortDotted, changed };
}

export function phoneticFoldRomanIndic(input: string): string {
  return input
    .toLowerCase()
    .replace(/([a-z])\1{2,}/g, "$1")
    .replace(/chingh?ari|cingari/g, "chingari")
    .replace(/dhua+n/g, "dhuan")
    .replace(/vaasanai/g, "vasanai")
    .replace(/badboo/g, "badbu")
    .replace(/ph/g, "f")
    .replace(/bh/g, "b")
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/th/g, "t")
    .replace(/dh/g, "d")
    .replace(/aa+/g, "a")
    .replace(/ee+/g, "i")
    .replace(/oo+/g, "u");
}

export function normalizeText(raw: string): NormalizedText {
  const nfc = raw.normalize("NFC");
  const nfkc = nfc.normalize("NFKC");
  const digitsAscii = foldIndicDigits(nfkc);

  // Strip zero-width & bidi control characters commonly used for obfuscation
  const zwRegex = /[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
  const hadZeroWidth = zwRegex.test(digitsAscii);
  const noZeroWidth = digitsAscii.replace(zwRegex, "");

  const homo = foldHomoglyphs(noZeroWidth);
  const spaced = deobfuscateSpacedLetters(homo.text);

  // Collapse character elongations (3+ identical letters -> 2, e.g., "soooo" -> "soo", "sparkkkk" -> "sparkk" -> also single-fold below)
  const collapsed = spaced.text
    .replace(/([a-zA-Z\u0900-\u0DFF])\1{2,}/g, "$1$1")
    .replace(/\b[^\s]+\b/g, (tok) => decodeLeetspeakWord(tok));

  const clean = collapsed.replace(/\s+/g, " ").trim();
  const collapsedSpaces = clean.replace(/([a-zA-Z])\1+/g, "$1"); // aggressive repeat collapse for fuzzy match
  const phonetic = phoneticFoldRomanIndic(clean);

  const emojiMatches = raw.match(/(?:🔥|💥|⚡|😡|🤬|💀|☠️|🙏|😭|⚠️)/gu) ?? [];
  const amounts = Array.from(
    digitsAscii.matchAll(/(?:₹|Rs\.?|INR|रु\.?)\s*[\d,]+(?:\.\d{1,2})?|\b[\d,]+(?:\.\d{1,2})?\/-/gi)
  ).map((m) => m[0].trim());

  const dateMatches = Array.from(
    digitsAscii.matchAll(/\b(\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{1,2}(?:st|nd|rd|th)\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)?)\b/gi)
  ).map((m) => {
    const rawDate = m[0];
    const slashParts = rawDate.match(/^(\d{1,2})[/-](\d{1,2})/);
    const assumed = slashParts ? Number(slashParts[1]) <= 12 && Number(slashParts[2]) <= 12 : false;
    return { raw: rawDate, assumed_format: assumed };
  });

  const obfuscationDetected =
    hadZeroWidth || homo.changed || spaced.changed || /[@013$57]/.test(nfkc.replace(/[^\w@$.]/g, "")) && /[a-zA-Z][@013$57][a-zA-Z]/.test(nfkc);

  return {
    original: raw,
    nfc,
    nfkc,
    digitsAscii,
    clean,
    collapsedSpaces,
    phonetic,
    emojis: Array.from(new Set(emojiMatches)),
    amounts,
    dates: dateMatches,
    obfuscationDetected,
  };
}
