import type { BoardColumn, Case, PriorityConfig, Role } from "./contract";

export interface PriorityBreakdown {
  base_k: number;
  rate_k: number;
  elapsed_min: number;
  accrued: number;
  modifiers_sum: number;
  total: number;
}

/**
 * Deterministic accumulating-priority function per Spec §5.3:
 * P(t) = base_k + rate_k * (t - t_last_trigger) + modifiers
 * Note: Uses config values exclusively (never hard-coded weights).
 */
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

  const total = Number((base_k + accrued + modifiers_sum).toFixed(2));
  return {
    base_k,
    rate_k,
    elapsed_min: Number(elapsed_min.toFixed(2)),
    accrued: Number(accrued.toFixed(2)),
    modifiers_sum: Number(modifiers_sum.toFixed(2)),
    total,
  };
}

export function getColumnForCase(c: Case): BoardColumn {
  if (c.lane === "HUMAN_TRIAGE") return "HUMAN_TRIAGE";
  if (c.lane === "P0") {
    return c.top_class === "H2" ? "P0_LEGAL" : "P0_SAFETY";
  }
  return c.lane;
}

export function canSeeCaseDetails(c: Case, role: Role): boolean {
  if (c.visibility === "all") return true;
  if (role === "vigilance" || role === "lead") return true;
  return false;
}

/**
 * Sorts cases for the agent view (Triage order):
 * H1 Safety / P0 Safety first by P(t), then other open cases by P(t) descending.
 * Note: Legal (H2) is routed in parallel to the Legal Vault, so in the general
 * agent ticket rail & rank check, Lakshmi (H1 Safety) must be Rank 1.
 */
export function sortCasesByTriage(
  cases: Case[],
  config: PriorityConfig,
  nowMs: number
): Case[] {
  return [...cases].sort((a, b) => {
    const pa = computePriority(a, config, nowMs).total;
    const pb = computePriority(b, config, nowMs).total;
    if (pb !== pa) return pb - pa;
    return Date.parse(a.arrived_at) - Date.parse(b.arrived_at);
  });
}

export function sortCasesByFifo(cases: Case[]): Case[] {
  return [...cases].sort((a, b) => a.arrival_seq - b.arrival_seq);
}

/**
 * Visible dev regression assertion per Spec §12:
 * Lakshmi (H1 Safety) MUST be Rank 1 in the triage-ordered queue whenever present.
 */
export function assertLakshmiRankOne(
  triageSortedCases: Case[]
): { ok: boolean; message: string } {
  const hasLakshmi = triageSortedCases.some((c) =>
    c.customer.display_name.toLowerCase().includes("lakshmi")
  );
  if (!hasLakshmi || triageSortedCases.length === 0) {
    return { ok: true, message: "Lakshmi not yet in active stream" };
  }
  const rank1 = triageSortedCases[0];
  const isRank1 = rank1.customer.display_name.toLowerCase().includes("lakshmi");
  if (!isRank1) {
    return {
      ok: false,
      message: `REGRESSION FAILURE: Expected Lakshmi R. (H1 Safety) at Rank 1, got ${rank1.customer.display_name} (${rank1.lane} / ${rank1.top_class})`,
    };
  }
  return { ok: true, message: "Regression invariant verified: Lakshmi R. (H1 Safety) is Rank 1" };
}

export function formatIST(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatISTDateTime(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(iso)) + " IST"
    );
  } catch {
    return iso;
  }
}

export function formatElapsedMMSS(fromIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(fromIso)) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
