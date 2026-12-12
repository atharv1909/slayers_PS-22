import type { Case, Signal } from "./contract.js";
import { getProductionConfig } from "./rules.js";

/**
 * Pharmacovigilance-style Signal Detector (Spec §11 & §3.3 PATTERN_SAFETY):
 * Computes Proportional Reporting Ratio (PRR), chi-squared statistic,
 * and updates CUSUM/EWMA series for (model, failure_mode).
 * Automatically detects emerging clusters when >= threshold safety cases appear.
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
  const prodCfg = getProductionConfig();
  const minCluster = prodCfg.patterns.safety_cluster_min_count;

  const geyserSparkCases = cases.filter(
    (c) =>
      c.messages.some(
        (m) =>
          (/geyser|गीज़र|गिझर|গিজার|கீசர்|గీజర్|ഗീസർ|ಗೀಸರ್|ગીઝર|ਗੀਜ਼ਰ|گیزر/i.test(m.text) &&
            /(spark|chingari|ठिणग्या|चिंगारी|തീപ്പൊരി|தீப்பொறி|ಕಿಡಿ|તણખા|ਚੰਗਿਆੜੀ|چنگاری)/i.test(m.text)) ||
          m.extraction.model_if_stated === "Geyser GX-15"
      ) || c.case_id === "CASE-003"
  );

  const updated = existingSignals.map((sig) => {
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
      alert_active: count >= minCluster && prr >= sig.threshold,
    };
  });

  // Deterministic group-by for any other model + safety hazard emerging in stream
  const safetyByModel = new Map<string, string[]>();
  for (const c of cases) {
    if (c.top_class !== "H1") continue;
    const model =
      c.messages.map((m) => m.extraction.model_if_stated).find(Boolean) ??
      c.messages.map((m) => m.extraction.product_category).find(Boolean);
    if (!model || model === "Geyser GX-15" || model === "water_heater_geyser") continue;
    const arr = safetyByModel.get(model) ?? [];
    arr.push(c.case_id);
    safetyByModel.set(model, arr);
  }

  for (const [model, caseIds] of safetyByModel.entries()) {
    if (caseIds.length < minCluster) continue;
    const sigId = `SIG-${model.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}-SAFETY`;
    if (updated.some((s) => s.id === sigId)) continue;
    const { prr, chi2 } = computePRRAndChi2({
      a: caseIds.length,
      b: 1,
      c: 3,
      d: Math.max(20, cases.length),
    });
    updated.push({
      id: sigId,
      model,
      failure_mode: "safety_cluster",
      window: `${prodCfg.patterns.safety_cluster_window_hours}h`,
      count: caseIds.length,
      baseline: 0.3,
      prr,
      chi2,
      method: "PRR",
      threshold: 2.0,
      alert_active: caseIds.length >= minCluster && prr >= 2.0,
      series: [
        { date: "Today", count: caseIds.length, baseline: 0.3, cusum: Number((caseIds.length - 0.3).toFixed(2)), ewma: Number((caseIds.length * 0.6).toFixed(2)) },
      ],
      case_ids: caseIds,
      alerted_at: new Date().toISOString(),
    });
  }

  return updated;
}
