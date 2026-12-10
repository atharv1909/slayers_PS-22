import React, { useEffect } from "react";
import { AlertCircle, X } from "lucide-react";
import { useTriageStore } from "./store";
import { Sidebar, TopBar } from "./components/TopBarAndSidebar";
import { QueueView } from "./components/QueueView";
import { CaseDrawer } from "./components/CaseDrawer";
import { PipelineTraceView } from "./components/PipelineTraceView";
import { SignalsView } from "./components/SignalsView";
import { EvalsView } from "./components/EvalsView";
import { PolicyConfigView } from "./components/PolicyConfigView";
import { AuditLogView } from "./components/AuditLogView";
import { sortCasesByFifo, sortCasesByTriage } from "./priority";

export function App() {
  const {
    screen,
    darkMode,
    p0Pulse,
    initialize,
    tickSecond,
    loading,
    error,
    schemaErrors,
    toasts,
    dismissToast,
    cases,
    config,
    nowMs,
    orderMode,
    selectedCaseId,
    selectCase,
  } = useTriageStore();

  useEffect(() => {
    initialize();
    const timer = window.setInterval(() => tickSecond(), 1000);
    return () => window.clearInterval(timer);
  }, [initialize, tickSecond]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  // Keyboard shortcuts: J / K move across sorted queue, Enter opens, Esc closes
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Escape" && selectedCaseId) {
        selectCase(null);
        return;
      }

      if (e.key.toLowerCase() === "j" || e.key.toLowerCase() === "k") {
        const list =
          orderMode === "triage"
            ? sortCasesByTriage(cases, config, nowMs)
            : sortCasesByFifo(cases);
        if (list.length === 0) return;
        const idx = list.findIndex((c) => c.case_id === selectedCaseId);
        const nextIdx =
          e.key.toLowerCase() === "j"
            ? Math.min(list.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        selectCase(list[nextIdx].case_id);
      } else if (e.key === "Enter" && !selectedCaseId && cases.length > 0) {
        const list =
          orderMode === "triage"
            ? sortCasesByTriage(cases, config, nowMs)
            : sortCasesByFifo(cases);
        if (list[0]) selectCase(list[0].case_id);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cases, config, nowMs, orderMode, selectCase, selectedCaseId]);

  return (
    <div className={`flex min-h-screen w-full ${p0Pulse ? "p0-screen-pulse" : ""}`}>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />

        {/* Schema mismatch / runtime error banners */}
        {(error || schemaErrors.length > 0) && (
          <div className="space-y-1 border-b border-[#E5484D]/40 bg-[#E5484D]/12 px-4 py-2 text-xs text-[#9B1C1C] dark:text-[#FF8589]">
            {error && (
              <div className="flex items-center gap-2 font-bold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {schemaErrors.map((se, i) => (
              <div key={i} className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{se}</span>
              </div>
            ))}
          </div>
        )}

        <main className="min-w-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="space-y-4 p-6">
              <div className="h-12 w-72 animate-pulse rounded-2xl bg-black/10 dark:bg-white/10" />
              <div className="h-36 w-full animate-pulse rounded-2xl bg-black/10 dark:bg-white/10" />
              <div className="grid grid-cols-4 gap-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-64 animate-pulse rounded-2xl bg-black/10 dark:bg-white/10" />
                ))}
              </div>
            </div>
          ) : (
            <>
              {screen === "queue" && <QueueView />}
              {screen === "pipeline" && <PipelineTraceView />}
              {screen === "signals" && <SignalsView />}
              {screen === "evals" && <EvalsView />}
              {screen === "config" && <PolicyConfigView />}
              {screen === "audit" && <AuditLogView />}
            </>
          )}
        </main>
      </div>

      {/* Case Drawer available from any screen */}
      <CaseDrawer />

      {/* Toasts */}
      <div className="fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`triage-card flex items-start justify-between gap-2 border-l-4 p-3 text-xs shadow-lg ${
              t.tone === "danger"
                ? "border-l-[#E5484D]"
                : t.tone === "success"
                  ? "border-l-[#30A46C]"
                  : "border-l-[#3E63DD]"
            }`}
          >
            <div>
              <div className="font-bold">{t.title}</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{t.detail}</div>
            </div>
            <button type="button" onClick={() => dismissToast(t.id)} aria-label="Dismiss notification">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
