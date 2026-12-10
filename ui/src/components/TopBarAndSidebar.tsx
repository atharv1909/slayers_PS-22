import React from "react";
import {
  Activity,
  AlertTriangle,
  BellRing,
  Clock,
  FileCheck2,
  GitBranch,
  LayoutGrid,
  Moon,
  Radio,
  ShieldAlert,
  Sliders,
  Sun,
  UserCheck,
} from "lucide-react";
import { useTriageStore, type ScreenId } from "../store";
import type { Role } from "../contract";

const NAV_ITEMS: Array<{ id: ScreenId; label: string; icon: React.ReactNode }> = [
  { id: "queue", label: "Queue", icon: <LayoutGrid className="h-4 w-4" /> },
  { id: "pipeline", label: "Pipeline Trace", icon: <GitBranch className="h-4 w-4" /> },
  { id: "signals", label: "Signals", icon: <Activity className="h-4 w-4" /> },
  { id: "evals", label: "Evals", icon: <FileCheck2 className="h-4 w-4" /> },
  { id: "config", label: "Policy Config", icon: <Sliders className="h-4 w-4" /> },
  { id: "audit", label: "Audit Log", icon: <ShieldAlert className="h-4 w-4" /> },
];

const ROLES: Array<{ id: Role; label: string }> = [
  { id: "agent", label: "Support Agent" },
  { id: "lead", label: "Lead (Nandini)" },
  { id: "safety", label: "Safety Owner" },
  { id: "legal", label: "Legal Counsel" },
  { id: "vigilance", label: "Vigilance / Ops" },
];

export function Sidebar() {
  const { screen, setScreen, cases, signals, config } = useTriageStore();
  const activeSignals = signals.filter((s) => s.alert_active).length;

  return (
    <aside
      className="flex w-56 shrink-0 flex-col justify-between border-r px-3 py-4"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-warm)",
      }}
    >
      <div>
        <div className="mb-5 flex items-center gap-2.5 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D95D39] text-white shadow-sm">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <div className="font-display text-lg font-extrabold leading-none tracking-tight">
              TriageDesk
            </div>
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              Chennai Ops · {config.policy_version}
            </div>
          </div>
        </div>

        <nav className="space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const active = screen === item.id;
            const badge =
              item.id === "queue"
                ? cases.length
                : item.id === "signals" && activeSignals > 0
                  ? activeSignals
                  : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setScreen(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
                  active
                    ? "bg-[#D95D39] text-white shadow-sm"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {badge !== null && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active
                        ? "bg-white/25 text-white"
                        : item.id === "signals"
                          ? "bg-[#E5484D] text-white"
                          : "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div
        className="rounded-xl border p-3 text-[11px] text-[var(--text-muted)]"
        style={{
          backgroundColor: "var(--bg-card)",
          borderColor: "var(--border-warm)",
        }}
      >
        <div className="mb-1 font-semibold text-[var(--text-secondary)]">
          Keyboard Controls
        </div>
        <div className="flex justify-between">
          <span>Move selection</span>
          <kbd className="font-mono-code rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">J / K</kbd>
        </div>
        <div className="mt-1 flex justify-between">
          <span>Open case</span>
          <kbd className="font-mono-code rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">Enter</kbd>
        </div>
        <div className="mt-1 flex justify-between">
          <span>Close drawer</span>
          <kbd className="font-mono-code rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">Esc</kbd>
        </div>
      </div>
    </aside>
  );
}

export function TopBar() {
  const {
    cases,
    signals,
    sweepSecondsLeft,
    config,
    mode,
    setMode,
    sseState,
    role,
    setRole,
    darkMode,
    toggleDarkMode,
    setScreen,
    selectCase,
  } = useTriageStore();

  const laneCounts = {
    P0: cases.filter((c) => c.lane === "P0").length,
    P1: cases.filter((c) => c.lane === "P1").length,
    P2: cases.filter((c) => c.lane === "P2").length,
    P3: cases.filter((c) => c.lane === "P3").length,
    P4: cases.filter((c) => c.lane === "P4").length,
    H: cases.filter((c) => c.lane === "HUMAN_TRIAGE").length,
  };

  const pendingApprovals = cases.reduce(
    (sum, c) =>
      sum + c.drafts.filter((d) => d.approval_status === "pending").length,
    0
  );

  const unackedP0Cases = cases.filter(
    (c) =>
      c.lane === "P0" &&
      c.alerts.some((a) => !a.acked_at)
  );

  const activeSignals = signals.filter((s) => s.alert_active).length;

  const sweepMin = Math.floor(sweepSecondsLeft / 60);
  const sweepSec = sweepSecondsLeft % 60;

  return (
    <header
      className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
      style={{
        backgroundColor: "var(--bg-card)",
        borderColor: "var(--border-warm)",
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
        <span className="rounded-full bg-[#E5484D]/15 px-2.5 py-1 text-[#C6282E] dark:text-[#FF8589]">
          P0: {laneCounts.P0}
        </span>
        <span className="rounded-full bg-[#F76B15]/15 px-2.5 py-1 text-[#C54D06] dark:text-[#FF9E64]">
          P1: {laneCounts.P1}
        </span>
        <span className="rounded-full bg-[#FFB224]/20 px-2.5 py-1 text-[#9A6200] dark:text-[#FFD27D]">
          P2: {laneCounts.P2}
        </span>
        <span className="rounded-full bg-[#3E63DD]/15 px-2.5 py-1 text-[#2949B8] dark:text-[#84A1FF]">
          P3: {laneCounts.P3}
        </span>
        <span className="rounded-full bg-[#30A46C]/15 px-2.5 py-1 text-[#1E7A4E] dark:text-[#65D09D]">
          P4: {laneCounts.P4}
        </span>
        {laneCounts.H > 0 && (
          <span className="rounded-full bg-[#8B8D98]/20 px-2.5 py-1 text-[#52545E] dark:text-[#C5C7D0]">
            Human: {laneCounts.H}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-100/80 px-2.5 py-1 font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          <UserCheck className="h-3.5 w-3.5" />
          {pendingApprovals} Pending Approvals
        </span>

        {unackedP0Cases.length > 0 && (
          <button
            type="button"
            onClick={() => selectCase(unackedP0Cases[0].case_id)}
            className="inline-flex animate-pulse items-center gap-1 rounded-full bg-[#E5484D] px-2.5 py-1 font-bold text-white shadow-sm"
            title="Click to inspect unacknowledged P0 alert"
          >
            <BellRing className="h-3.5 w-3.5" />
            {unackedP0Cases.length} Unacked P0 Alert
          </button>
        )}

        <button
          type="button"
          onClick={() => setScreen("signals")}
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold ${
            activeSignals > 0
              ? "border-teal-600/40 bg-teal-600/15 text-teal-800 dark:text-teal-200"
              : "border-[var(--border-warm)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          {activeSignals} Active Signal{activeSignals === 1 ? "" : "s"}
        </button>

        <span
          className="font-mono-code inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px]"
          style={{ borderColor: "var(--border-warm)", backgroundColor: "var(--bg-subtle)" }}
          title="Scheduled waiting-room sweep interval"
        >
          <Clock className="h-3 w-3 text-[var(--accent-terracotta)]" />
          Sweep {String(sweepMin).padStart(2, "0")}:{String(sweepSec).padStart(2, "0")}
        </span>

        <span
          className="font-mono-code rounded-full border px-2 py-1 text-[11px] font-medium"
          style={{ borderColor: "var(--border-warm)" }}
        >
          {config.policy_version}
        </span>

        <button
          type="button"
          onClick={() => setMode(mode === "mock" ? "live" : "mock")}
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-bold uppercase tracking-wide ${
            mode === "live"
              ? sseState === "connected"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300"
              : "border-[var(--border-warm)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
          }`}
          title="Toggle Mock Fixture vs Live Agent Backend"
        >
          <Radio className="h-3 w-3" />
          {mode === "live"
            ? sseState === "connected"
              ? "LIVE"
              : "Reconnecting…"
            : "MOCK"}
        </button>

        <label className="inline-flex items-center gap-1.5 rounded-xl border px-2 py-1 text-xs font-medium" style={{ borderColor: "var(--border-warm)", backgroundColor: "var(--bg-subtle)" }}>
          <span className="text-[var(--text-muted)]">Role:</span>
          <select
            aria-label="Active demo role"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            className="bg-transparent font-semibold text-[var(--text-primary)] focus:outline-none"
          >
            {ROLES.map((r) => (
              <option key={r.id} value={r.id} className="bg-[var(--bg-card)] text-[var(--text-primary)]">
                {r.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={toggleDarkMode}
          aria-label="Toggle light/dark theme"
          className="rounded-xl border p-1.5 hover:bg-[var(--bg-subtle)]"
          style={{ borderColor: "var(--border-warm)" }}
        >
          {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-[var(--text-secondary)]" />}
        </button>
      </div>
    </header>
  );
}
