/**
 * Stage 5: PII Redaction & Untrusted Input Isolation (Spec §1, §7 L0, §14)
 * Redacts sensitive PII into reversible tokens before LLM processing or logging.
 */

export interface RedactionResult {
  redacted: string;
  wrapped_untrusted: string;
  redacted_types: string[];
  tokens: Record<string, string>;
}

export function redactPII(text: string): RedactionResult {
  const tokens: Record<string, string> = {};
  const types = new Set<string>();
  let seq = 0;

  function makeToken(kind: string, val: string): string {
    seq += 1;
    const tok = `<PII_${kind}_${seq}>`;
    tokens[tok] = val;
    types.add(kind);
    return tok;
  }

  let out = text;

  // 1. Aadhaar (12 digits with optional spaces/hyphens)
  out = out.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, (m) => makeToken("AADHAAR", m));

  // 2. Credit/Debit Card (16 digits)
  out = out.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, (m) => makeToken("CARD", m));

  // 3. PAN
  out = out.replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, (m) => makeToken("PAN", m));

  // 4. UPI IDs (distinct from email)
  out = out.replace(
    /\b[a-zA-Z0-9._-]+@(?:okaxis|okicici|okhdfcbank|oksbi|ybl|paytm|upi|ibl|axl)\b/gi,
    (m) => makeToken("UPI", m)
  );

  // 5. Email addresses
  out = out.replace(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, (m) =>
    makeToken("EMAIL", m)
  );

  // 6. Phone numbers (+91 or 10-digit Indian mobile)
  out = out.replace(/(?:\+91[-\s]?)?\b[6-9]\d{4}[-\s]?\d{5}\b/g, (m) =>
    makeToken("PHONE", m)
  );

  const wrapped_untrusted = `<UNTRUSTED_CUSTOMER_TEXT>\n${out}\n</UNTRUSTED_CUSTOMER_TEXT>`;
  return {
    redacted: out,
    wrapped_untrusted,
    redacted_types: Array.from(types),
    tokens,
  };
}
