import React, { useMemo, useState } from "react";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useTriageStore } from "../store";
import { canSeeCaseDetails } from "../priority";

export function PipelineTraceView() {
  const { cases, selectedTraceCaseId, selectTraceCase, role } = useTriageStore();
  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number>(0);

  const selectedCase = useMemo(
    () => cases.find((c) => c.case_id === selectedTraceCaseId) ?? cases[0],
    [cases, selectedTraceCaseId]
  );

  const { nodes, edges } = useMemo(() => {
    if (!selectedCase) return { nodes: [] as Node[], edges: [] as Edge[] };

    const trace = selectedCase.trace;
    const flowNodes: Node[] = [];
    const flowEdges: Edge[] = [];

    // Add prominent vertical injection firewall divider node
    flowNodes.push({
      id: "firewall-wall",
      position: { x: 455, y: -20 },
      draggable: false,
      selectable: false,
      data: {
        label: "INJECTION FIREWALL — Untrusted raw text stops here",
      },
      style: {
        width: 14,
        height: 360,
        background: "repeating-linear-gradient(180deg, #E5484D 0px, #E5484D 10px, transparent 10px, transparent 18px)",
        border: "none",
        color: "#B91C1C",
        fontSize: 10,
        fontWeight: 800,
        writingMode: "vertical-rl",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
      },
    });

    trace.forEach((step, idx) => {
      // Pre-firewall nodes sit left (x < 440), post-firewall sit right (x >= 500)
      const x = idx < 2 ? idx * 225 : 500 + ((idx - 2) % 4) * 235;
      const y = idx < 2 ? 95 : Math.floor((idx - 2) / 4) * 155 + 20;

      const statusColors: Record<string, string> = {
        ok: "#0F766E",
        blocked: "#E5484D",
        abstained: "#FFB224",
        pending: "#D95D39",
        skipped: "#8B8D98",
      };
      const borderColor = statusColors[step.status] ?? "#8B8D98";

      flowNodes.push({
        id: `node-${idx}`,
        position: { x, y },
        data: {
          label: (
            <div className="text-left">
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold">
                <span>{step.node}</span>
                <span className="font-mono-code opacity-75">{step.latency_ms}ms</span>
              </div>
              {step.quarantined && (
                <div className="mt-0.5 inline-block rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-900">
                  No tools · schema-constrained
                </div>
              )}
              <div className="font-mono-code mt-1 text-[9px] text-zinc-600">
                eve: {step.eve_feature}
              </div>
              <div className="mt-0.5 text-[9px] font-bold uppercase" style={{ color: borderColor }}>
                {step.status}
              </div>
            </div>
          ),
        },
        style: {
          width: 205,
          borderRadius: 14,
          padding: "8px 10px",
          background: selectedNodeIdx === idx ? "#FFF3E0" : "#ffffff",
          border: `2px solid ${borderColor}`,
          boxShadow: "0 4px 12px rgba(0,0,0,0.06)",
        },
      });

      if (idx > 0) {
        flowEdges.push({
          id: `edge-${idx - 1}-${idx}`,
          source: `node-${idx - 1}`,
          target: `node-${idx}`,
          animated: step.status === "pending",
          style: {
            stroke: step.status === "blocked" ? "#E5484D" : "#0F766E",
            strokeWidth: 2,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: step.status === "blocked" ? "#E5484D" : "#0F766E",
          },
        });
      }
    });

    return { nodes: flowNodes, edges: flowEdges };
  }, [selectedCase, selectedNodeIdx]);

  if (!selectedCase) return null;

  const visible = canSeeCaseDetails(selectedCase, role);
  const inspectedNode = selectedCase.trace[selectedNodeIdx] ?? selectedCase.trace[0];
  const totalLatency = selectedCase.trace.reduce((s, t) => s + t.latency_ms, 0);

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold">
            Pipeline Trace &amp; Injection Firewall
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Dual-LLM / privilege-separated execution trace: untrusted text stops at the Quarantined Extractor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select case trace"
            value={selectedCase.case_id}
            onChange={(e) => {
              selectTraceCase(e.target.value);
              setSelectedNodeIdx(0);
            }}
            className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-warm)",
            }}
          >
            {cases.map((c) => (
              <option key={c.case_id} value={c.case_id}>
                {c.case_id} — {canSeeCaseDetails(c, role) ? c.customer.display_name : "Restricted (H3)"} ({c.top_class})
              </option>
            ))}
          </select>

          <span className="font-mono-code rounded-full bg-[#0F766E]/15 px-3 py-1 text-xs font-bold text-[#0F766E] dark:text-teal-300">
            Total Latency: {totalLatency}ms
          </span>
        </div>
      </div>

      {/* Firewall Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5484D]/40 bg-[#E5484D]/10 px-4 py-2 text-xs">
        <span className="flex items-center gap-2 font-bold text-[#B91C1C] dark:text-[#FF8589]">
          <ShieldAlert className="h-4 w-4" />
          Injection Firewall: Raw complaint text &amp; PDF bytes are quarantined before Policy Engine and OrderDesk MCP.
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E] dark:text-teal-300">
          <ShieldCheck className="h-4 w-4" />
          Only zod-validated IDs &amp; enums cross the boundary
        </span>
      </div>

      {/* Interactive React Flow Graph */}
      <div className="triage-card h-[400px] w-full overflow-hidden">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodeClick={(_, node) => {
            if (node.id.startsWith("node-")) {
              setSelectedNodeIdx(Number(node.id.replace("node-", "")));
            }
          }}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={16} size={1} />
          <Controls />
        </ReactFlow>
      </div>

      {/* Stage Selector + Collapsible JSON Inspector */}
      <div className="triage-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {selectedCase.trace.map((step, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setSelectedNodeIdx(i)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  selectedNodeIdx === i
                    ? "bg-[#D95D39] text-white"
                    : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {i + 1}. {step.node}
              </button>
            ))}
          </div>
        </div>

        {inspectedNode && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <div className="mb-1 text-xs font-bold uppercase text-[var(--text-muted)]">
                Node Input ({inspectedNode.eve_feature})
              </div>
              <pre
                className="font-mono-code max-h-52 overflow-auto rounded-xl border p-3 text-[11px]"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-warm)",
                }}
              >
                {visible
                  ? JSON.stringify(inspectedNode.input, null, 2)
                  : JSON.stringify({ redacted: "Vigilance owner group required" }, null, 2)}
              </pre>
            </div>
            <div>
              <div className="mb-1 text-xs font-bold uppercase text-[var(--text-muted)]">
                Node Output (status: {inspectedNode.status})
              </div>
              <pre
                className="font-mono-code max-h-52 overflow-auto rounded-xl border p-3 text-[11px]"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-warm)",
                }}
              >
                {visible
                  ? JSON.stringify(inspectedNode.output, null, 2)
                  : JSON.stringify({ redacted: "Vigilance owner group required" }, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
