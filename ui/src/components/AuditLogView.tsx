import React, { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useTriageStore } from "../store";
import { formatISTDateTime } from "../priority";

export function AuditLogView() {
  const { audit } = useTriageStore();
  const [filterText, setFilterText] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    return audit.filter((row) => {
      if (kindFilter !== "all" && row.actor_kind !== kindFilter) return false;
      if (!filterText.trim()) return true;
      const q = filterText.toLowerCase();
      return (
        row.case_id.toLowerCase().includes(q) ||
        row.customer_name.toLowerCase().includes(q) ||
        row.action.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        (row.approval_token ?? "").toLowerCase().includes(q)
      );
    });
  }, [audit, filterText, kindFilter]);

  function exportJsonl() {
    const content = filtered.map((r) => JSON.stringify(r)).join("\n");
    const blob = new Blob([content], { type: "application/x-ndjson" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `triagedesk-audit-${new Date().toISOString().slice(0, 10)}.jsonl`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">Audit Log</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            PII-redacted append-only decision log with approval tokens and policy_version per action.
          </p>
        </div>

        <button
          type="button"
          onClick={exportJsonl}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0c615a]"
        >
          <Download className="h-3.5 w-3.5" />
          Export JSONL ({filtered.length})
        </button>
      </div>

      <div className="triage-card flex flex-wrap items-center gap-2 p-3">
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter by case ID, customer, actor, token, or action…"
          className="min-w-[240px] flex-1 rounded-xl border px-3 py-1.5 text-xs"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-warm)",
          }}
        />
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-warm)",
          }}
        >
          <option value="all">All actors</option>
          <option value="agent">Agent</option>
          <option value="human">Human</option>
          <option value="hook">Hook</option>
          <option value="schedule">Schedule</option>
        </select>
      </div>

      <div className="triage-card overflow-x-auto p-3">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            No audit events match the current filter.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b text-[11px] uppercase text-[var(--text-muted)]" style={{ borderColor: "var(--border-warm)" }}>
                <th className="px-3 py-2">Time (IST)</th>
                <th className="px-3 py-2">Case</th>
                <th className="px-3 py-2">Actor</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Approval Token</th>
                <th className="px-3 py-2">Policy</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id} className="border-b" style={{ borderColor: "var(--border-warm)" }}>
                  <td className="font-mono-code px-3 py-2 text-[11px] text-[var(--text-muted)]">
                    {formatISTDateTime(row.at)}
                  </td>
                  <td className="px-3 py-2 font-semibold">
                    <span className="font-mono-code">{row.case_id}</span> · {row.customer_name}
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-mono-code rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-bold">
                      {row.actor_kind}: {row.actor}
                    </span>
                  </td>
                  <td className="px-3 py-2">{row.action}</td>
                  <td className="font-mono-code px-3 py-2 text-[11px]">
                    {row.approval_token ? (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                        {row.approval_token}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td className="font-mono-code px-3 py-2 text-[11px]">{row.policy_version}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
