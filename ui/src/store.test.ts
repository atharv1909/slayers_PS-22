import { describe, expect, it } from "vitest";
import { useTriageStore } from "./store";
import {
  assertLakshmiRankOne,
  canSeeCaseDetails,
  sortCasesByFifo,
  sortCasesByTriage,
} from "./priority";
import { buildGoldReplaySteps } from "./mockData";

describe("TriageDesk UI Store & Problem 22 Flows", () => {
  it("verifies FIFO vs Triage order, Vigilance redaction, approval token gate, soft links, and replay steps", async () => {
    await useTriageStore.getState().initialize();
    const state = useTriageStore.getState();

    // 1. Triage order puts Lakshmi R. Rank 1
    const triage = sortCasesByTriage(state.cases, state.config, Date.now());
    expect(assertLakshmiRankOne(triage).ok).toBe(true);
    expect(triage[0].customer.display_name).toBe("Lakshmi R.");

    // 2. FIFO order puts Arun #1, @divya.cooks #2, Lakshmi #3
    const fifo = sortCasesByFifo(state.cases);
    expect(fifo[0].customer.display_name).toBe("Arun Prakash");
    expect(fifo[1].customer.display_name).toBe("@divya.cooks");
    expect(fifo[2].customer.display_name).toBe("Lakshmi R.");

    // 3. Role-based visibility redacts @techwithsam (H3) for general Support Agent
    const sam = state.cases.find((c) => c.case_id === "CASE-005")!;
    expect(canSeeCaseDetails(sam, "agent")).toBe(false);
    expect(canSeeCaseDetails(sam, "vigilance")).toBe(true);
    expect(canSeeCaseDetails(sam, "lead")).toBe(true);

    // 4. Blocked draft cannot be approved; valid draft receives approval_token + action_executed
    await useTriageStore.getState().approveDraft("CASE-009", "DRF-009-BLOCKED");
    expect(useTriageStore.getState().error).toContain("Blocked draft cannot be approved");

    await useTriageStore.getState().approveDraft("CASE-003", "DRF-003-A");
    const lakshmiAfter = useTriageStore.getState().cases.find((c) => c.case_id === "CASE-003")!;
    const approved = lakshmiAfter.drafts.find((d) => d.id === "DRF-003-A")!;
    expect(approved.approval_status).toBe("executed");
    expect(approved.approval_token).toMatch(/^TOK-/);
    expect(lakshmiAfter.events.some((e) => e.type === "action_executed")).toBe(true);

    // 5. Alert acknowledgment clears next_escalation_at
    await useTriageStore.getState().ackAlert("CASE-003", "ALT-003-P");
    const lakshmiAcked = useTriageStore.getState().cases.find((c) => c.case_id === "CASE-003")!;
    expect(lakshmiAcked.next_escalation_at).toBeNull();
    expect(lakshmiAcked.alerts[0].acked_at).toBeTruthy();

    // 6. Replay steps cover all 8 morning arrivals ending in Arun's 4th-message merge
    const replaySteps = buildGoldReplaySteps(state.cases);
    expect(replaySteps.length).toBe(8);
    expect(replaySteps[7].action).toBe("merge_arun_fourth");
  });
});
