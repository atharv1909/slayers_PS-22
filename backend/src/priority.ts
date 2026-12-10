import type { Case, PriorityConfig } from "./contract.js";

export interface PriorityBreakdown {
  base_k: number;
  rate_k: number;
  elapsed_min: number;
  accrued: number;
  modifiers_sum: number;
  total: number;
}

export function computePriority(
  c: Case,
  config: PriorityConfig,
  nowMs: number
): PriorityBreakdown {
  const classCfg = config.classes[c.top_class];
  const base_k = classCfg ? classCfg.base_k : c.priority_inputs.base_k;
  const rate_k = classCfg ? classCfg.rate_k_per_min : c.priority_inputs.rate_k;
  const triggerMs = Date.parse(c.priority_inputs.t_last_trigger);
  const elapsed_min = Math.max(0, (nowMs - triggerMs) / 60000);
  const accrued = rate_k * elapsed_min;

  const m = c.priority_inputs.modifiers;
  const modifiers_sum =
    m.repeat_contacts +
    m.deadline_proximity +
    m.engagement_velocity +
    m.vulnerable +
    (m.multi_team ?? 0);

  return {
    base_k,
    rate_k,
    elapsed_min: Number(elapsed_min.toFixed(2)),
    accrued: Number(accrued.toFixed(2)),
    modifiers_sum: Number(modifiers_sum.toFixed(2)),
    total: Number((base_k + accrued + modifiers_sum).toFixed(2)),
  };
}
