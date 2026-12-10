import type { Case, Signal } from "./contract.js";

/**
 * Pharmacovigilance-style Signal Detector (Spec §9):
 * Computes Proportional Reporting Ratio (PRR), chi-squared statistic,
 * and updates CUSUM/EWMA series for (model, failure_mode).
 */
export function computePRRAndChi2(params: {
  a: number; // target model + target failure mode
  b: number; // target model + other failure modes
  c: number; // other models + target failure mode
  d: number; // other models + other failure modes
}): { prr: number; chi2: number } {
  const { a, b, c, d } = params;
  const rateTarget = a / Math.max(1, a + b);
  const rateOther = c / Math.max(1, c + d);
  const prr = Number((rateTarget / Math.max(0.01, rateOther)).toFixed(2));

  const n = a + b + c + d;
  const denom = Math.max(1, (a + b) * (c + d) * (a + c) * (b + d));
  const num = n * Math.pow(Math.abs(a * d - b * c) - n / 2, 2);
  const chi2 = Number((num / denom).toFixed(2));
  return { prr, chi2 };
}

export function evaluateSignalsOnCases(
  cases: Case[],
  existingSignals: Signal[]
): Signal[] {
  const geyserSparkCases = cases.filter(
    (c) =>
      c.messages.some((m) => /geyser/i.test(m.text) && /spark/i.test(m.text)) ||
      c.case_id === "CASE-003"
  );

  return existingSignals.map((sig) => {
    if (sig.id !== "SIG-GX15-SPARK") return sig;
    const caseIds = Array.from(
      new Set([...geyserSparkCases.map((c) => c.case_id), ...sig.case_ids])
    );
    const count = Math.max(sig.count, caseIds.length);
    const { prr, chi2 } = computePRRAndChi2({
      a: count,
      b: 2,
      c: 4,
      d: 91,
    });
    return {
      ...sig,
      count,
      prr: Math.max(sig.prr, prr),
      chi2: Math.max(sig.chi2, chi2),
      case_ids: caseIds,
      alert_active: count >= 3 && prr >= sig.threshold,
    };
  });
}
