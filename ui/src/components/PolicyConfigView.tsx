import React, { useMemo, useState } from "react";
import { Lock, Save, Sliders } from "lucide-react";
import { useTriageStore } from "../store";
import type { HazardClass, PriorityConfig } from "../contract";
import { computePriority, formatISTDateTime } from "../priority";

const HAZARD_ORDER: HazardClass[] = ["H1", "H2", "H3", "H4", "H5", "H6", "H7"];

export function PolicyConfigView() {
  const { config, saveConfig, role, cases, nowMs } = useTriageStore();
  const [draftConfig, setDraftConfig] = useState<PriorityConfig>(() => structuredClone(config));
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const isLead = role === "lead";

  const previewOrder = useMemo(() => {
    return [...cases]
      .map((c) => ({
        case_id: c.case_id,
        name: c.customer.display_name,
        top_class: c.top_class,
        currentScore: computePriority(c, config, nowMs).total,
        previewScore: computePriority(c, draftConfig, nowMs).total,
      }))
      .sort((a, b) => b.previewScore - a.previewScore);
  }, [cases, config, draftConfig, nowMs]);

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">
            Policy Config ({config.policy_version})
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Versioned parameters for P(t) = base_k + rate_k·(t − t_last) + modifiers. Editable by Support Lead (Nandini) only.
          </p>
        </div>

        {!isLead ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-200 px-3 py-1 text-xs font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            <Lock className="h-3.5 w-3.5" /> Read-only ({role})
          </span>
        ) : (
          <button
            type="button"
            onClick={async () => {
              await saveConfig(draftConfig);
              setSavedMsg("Saved policy config & updated live priority sorting.");
              window.setTimeout(() => setSavedMsg(null), 3000);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0c615a]"
          >
            <Save className="h-3.5 w-3.5" /> Save Config
          </button>
        )}
      </div>

      {savedMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          {savedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[2fr_1fr]">
        {/* Hazard Class Parameters Table */}
        <div className="space-y-4">
          <div className="triage-card overflow-x-auto p-4">
            <h2 className="font-display mb-2 text-base font-extrabold">
              Hazard Class Weights (base_k &amp; rate_k)
            </h2>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-[11px] uppercase text-[var(--text-muted)]" style={{ borderColor: "var(--border-warm)" }}>
                  <th className="py-2 pr-3">Class</th>
                  <th className="py-2 pr-3">Lane</th>
                  <th className="py-2 pr-3">Owner Group</th>
                  <th className="py-2 pr-3">base_k</th>
                  <th className="py-2 pr-3">rate_k / min</th>
                  <th className="py-2">Bypass</th>
                </tr>
              </thead>
              <tbody>
                {HAZARD_ORDER.map((hc) => {
                  const row = draftConfig.classes[hc];
                  if (!row) return null;
                  return (
                    <tr key={hc} className="border-b" style={{ borderColor: "var(--border-warm)" }}>
                      <td className="py-2 pr-3 font-bold">
                        <span className="font-mono-code mr-1">{hc}</span> {row.label}
                      </td>
                      <td className="font-mono-code py-2 pr-3">{row.default_lane}</td>
                      <td className="py-2 pr-3 uppercase text-[11px]">{row.owner_group}</td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          disabled={!isLead}
                          value={row.base_k}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              classes: {
                                ...draftConfig.classes,
                                [hc]: { ...row, base_k: Number(e.target.value) || 0 },
                              },
                            })
                          }
                          className="font-mono-code w-20 rounded-lg border px-2 py-1 disabled:opacity-60"
                          style={{ borderColor: "var(--border-warm)", backgroundColor: "var(--bg-canvas)" }}
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          step="0.5"
                          disabled={!isLead}
                          value={row.rate_k_per_min}
                          onChange={(e) =>
                            setDraftConfig({
                              ...draftConfig,
                              classes: {
                                ...draftConfig.classes,
                                [hc]: { ...row, rate_k_per_min: Number(e.target.value) || 0 },
                              },
                            })
                          }
                          className="font-mono-code w-20 rounded-lg border px-2 py-1 disabled:opacity-60"
                          style={{ borderColor: "var(--border-warm)", backgroundColor: "var(--bg-canvas)" }}
                        />
                      </td>
                      <td className="font-mono-code py-2">{row.bypass_queue ? "YES" : "No"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* H7 Low-risk Auto-send Toggle (DEFAULT OFF, Lead-only) */}
          <div className="triage-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="flex items-center gap-2 font-display text-base font-extrabold">
                <Sliders className="h-4 w-4 text-[#30A46C]" />
                Low-risk Auto-Send for H7 (How-To Only)
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Default OFF. Only Lead (Nandini) may enable automated sending for verified H7 troubleshooting replies (never H1–H6).
              </p>
            </div>
            <button
              type="button"
              disabled={!isLead}
              onClick={() =>
                setDraftConfig({
                  ...draftConfig,
                  h7_auto_send_enabled: !draftConfig.h7_auto_send_enabled,
                })
              }
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                draftConfig.h7_auto_send_enabled
                  ? "bg-[#30A46C] text-white"
                  : "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
              }`}
            >
              {draftConfig.h7_auto_send_enabled ? "ON (H7 Only)" : "OFF (Default)"}
            </button>
          </div>
        </div>

        {/* Live Queue Reorder Preview + History */}
        <div className="space-y-4">
          <div className="triage-card p-4">
            <h2 className="font-display text-base font-extrabold">
              Preview Queue Reorder
            </h2>
            <p className="mb-2 text-xs text-[var(--text-muted)]">
              Live simulation of how current open cases rank under your draft parameters before saving:
            </p>
            <div className="space-y-1.5">
              {previewOrder.map((row, idx) => (
                <div
                  key={row.case_id}
                  className="flex items-center justify-between rounded-xl border px-3 py-1.5 text-xs"
                  style={{ borderColor: "var(--border-warm)" }}
                >
                  <span>
                    <strong className="font-mono-code mr-1.5">#{idx + 1}</strong>
                    {row.name} ({row.top_class})
                  </span>
                  <span className="font-mono-code font-bold text-[#0F766E] dark:text-teal-300">
                    {row.previewScore.toFixed(0)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="triage-card p-4">
            <h2 className="font-display mb-2 text-base font-extrabold">Change History</h2>
            <div className="space-y-2 text-xs">
              {(config.history ?? []).map((h, i) => (
                <div key={i} className="rounded-xl border p-2.5" style={{ borderColor: "var(--border-warm)" }}>
                  <div className="flex justify-between font-bold">
                    <span className="font-mono-code">{h.policy_version}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">{formatISTDateTime(h.changed_at)}</span>
                  </div>
                  <div className="mt-1 text-[var(--text-secondary)]">{h.note}</div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">By {h.changed_by}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
