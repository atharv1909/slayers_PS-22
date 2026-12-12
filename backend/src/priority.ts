import type { Case, Lane, PriorityConfig } from "./contract.js";
import { getProductionConfig } from "./rules.js";

export interface PriorityBreakdown {
  base_k: number;
  rate_k: number;
  elapsed_min: number;
  accrued: number;
  modifiers_sum: number;
  total: number;
  sla_minutes: number;
  sla_pct: number;
  breach: boolean;
  effective_lane: Lane;
}

const LANE_PROMOTION: Record<Lane, Lane> = {
  P0: "P0",
  P1: "P1",
  HUMAN_TRIAGE: "P1",
  P2: "P1",
  P3: "P2",
  P4: "P3",
};

export function computePriority(
  c: Case,
  config: PriorityConfig,
  nowMs: number
): PriorityBreakdown {
  const prodCfg = getProductionConfig();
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

  const sla_minutes = prodCfg.sla_minutes[c.lane] ?? 240;
  const sla_pct = Number((elapsed_min / Math.max(1, sla_minutes)).toFixed(3));
  const breach = c.status !== "resolved" && sla_pct >= 1.0;
  const effective_lane: Lane = breach ? LANE_PROMOTION[c.lane] : c.lane;

  return {
    base_k,
    rate_k,
    elapsed_min: Number(elapsed_min.toFixed(2)),
    accrued: Number(accrued.toFixed(2)),
    modifiers_sum: Number(modifiers_sum.toFixed(2)),
    total: Number((base_k + accrued + modifiers_sum).toFixed(2)),
    sla_minutes,
    sla_pct,
    breach,
    effective_lane,
  };
}
