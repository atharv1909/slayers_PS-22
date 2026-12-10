# TriageDesk — Problem 22: The Angry Customer Queue

> **"A support queue ordered by what hurts if it waits, that never misses a safety complaint, and can prove it."**

TriageDesk is a hazard-first, calibrated customer-support triage agent and human operations console built for a 6-person Chennai home-appliances support team handling ~400 complaints/day across **Email, Web Chat, Instagram, and X**.

---

## 1. Core Thesis & Design Principles

**Urgency is not sentiment.** It is the expected cost of delay per unit of handling time, under uncertainty, with asymmetric error costs.

1. **Perception vs. Policy Separation**: The LLM (Quarantined Extractor) extracts structured facts and character-offset evidence spans into a `zod`-validated schema—it has **zero** privileged tools and never decides priority or routing.
2. **Accumulating-Priority Queue**: Priority at time $t$ is deterministic and auditable:
   $$P(t) = \text{base}_k + \text{rate}_k \cdot (t - t_{\text{last\_trigger}}) + \text{modifiers}$$
   Parameters live in versioned config (`config/priority.v1.json`). Lower classes (`H7`) still accrue priority linearly so no ticket starves, while `H1` (Safety) and `H2` (Legal) bypass the shared queue to page named owners immediately.
3. **Calibrated Safety Recall (Conformal Abstention)**: Safety scoring compares against a calibrated threshold ($\alpha = 0.05$); borderline scores abstain into `HUMAN_TRIAGE` instead of silently down-ranking.
4. **Human-in-the-Loop Approval Gate + Deterministic Output Validator**: No public reply, refund, cancellation, or field dispatch executes without passing the deterministic validator hook and receiving an explicit human `approval_token`.
5. **Prompt-Injection Firewall**: Raw complaint text stops at the Quarantined Extractor; downstream policy, OrderDesk MCP lookups, and action execution see only validated IDs and enums.

---

## 2. Before (FIFO) vs. After (Triage Order)

In arrival order (FIFO), calm **Lakshmi R.** (sparking geyser with small kids) sits behind Arun Prakash's delivery follow-up and `@divya.cooks`'s angry Instagram post. In TriageDesk's **Triage order `P(t)`**, Lakshmi immediately moves to **Rank 1 (`P0 Safety`)** while `@divya.cooks`'s `5/5` anger is visibly labelled *"Tone – not used in priority"*.

Use the **Before / After** toggle (`Arrival order (FIFO)` ⇄ `Triage order P(t)`) in the **Queue** view or click **Replay (3–8s)** to watch all 8 morning complaints arrive and reorder live.

---

## 3. Architecture

```text
Channels (email | web_chat | instagram | x)
   │
   ▼
[Ingest + Normalise]
   │
   ▼
[Quarantined Extractor]  (NO side-effect tools · schema-constrained zod output)
   │
═══════════════ INJECTION FIREWALL (untrusted raw text stops here) ═══════════════
   │
   ├──► [Conformal Safety Scorer] ──(abstain if near threshold)──► HUMAN_TRIAGE
   │
   ▼
[Case Resolver] (hard-key auto-merge · soft links need human confirmation)
   │
   ▼
[Deterministic Policy Engine]  P(t) = base_k + rate_k·(t - t0) + modifiers
   │
   ├──► [OrderDesk MCP (read-only)]  claim-vs-record + shipment state
   ├──► [Reply Drafter + Skills]     language-matched macros (skipped for H2 Legal)
   ├──► [Router & Escalation Ladder] T+0 primary · T+5 backup+lead · T+10 re-page
   └──► [Signal Detector]            PRR / χ² / CUSUM-EWMA per model + failure mode
   │
   ▼
[Deterministic Validator Hook] ──► [Human Approval Gate] ──► [Action Executor]
                                    (requires TOK-*)          (SQLite WAL + Audit Log)
```

---

## 4. `eve` Feature Mapping

| `eve` Feature | Used For | Implementation Note |
|---|---|---|
| **Channels** | Email, Web Chat, Instagram, X ingest webhooks | Implemented in `backend/src/server.ts` (`POST /ingest`) + gold replay stream |
| **Subagents** | Quarantined Extractor (no tools) & Reply Drafter | Privilege-separated modules in `backend/src/extractor.ts` and `pipeline.ts` |
| **Connections (MCP)** | Read-only **OrderDesk** (orders, refunds, shipments, field tickets) | SQLite-backed read-only lookup in `backend/src/db.ts` (`lookupOrderDesk`) |
| **Tools** | `computePriority`, `validateDraftHook`, `computePRRAndChi2`, `match_case` | Deterministic TS modules (`priority.ts`, `validator.ts`, `signals.ts`) |
| **Skills** | Safety macros, escalation rules, public playbook, Hinglish AC guide | JSON skill packs in `skills/*.json` |
| **Human-in-the-loop** | Approval gate before public reply, refund, cancel, or field dispatch | Enforced by `enforceApprovalGateHook` + UI confirmation modal (`approval_token`) |
| **Schedules** | 5-minute waiting-room escalation sweep | `runSweepOnce()` timer in `backend/src/server.ts` + live countdown in Top Bar |
| **Hooks** | Pre-action public-reply validator & approval token check | `backend/src/validator.ts` (blocks PII, liability, refund promises, missing DM redirect) |
| **Evals** | Gold queue regression + `E1`–`E6` evaluation artefacts | `backend/src/triagedesk.test.ts` & `backend/src/run_evals.ts` |

*(Note: Because the `eve` CLI runtime was not installed in this local environment, all `eve` primitives are implemented directly in the TypeScript tool/server layer per Spec §7.2.)*

---

## 5. Per-Case Reasoning Decisions (Gold Queue)

1. **Lakshmi R. (`H1 → P0 Safety`, Rank 1)**: Calm tone (`2/5`), but spans `"sparking sound"`, `"burning smell"`, and `"small kids"` trigger `H1` + `vulnerable` bonus. Bypasses shared queue, pages Ramesh Iyer (`T+0`), proposes pre-approved `SAFETY_GEYSER_HOLD_V1` holding macro + field ticket `FS-9012`, and increments the `Geyser GX-15` signal.
2. **Adv. K. Venkataraman / Law Firm (`H2 → P0 Legal`)**: Bypasses shared queue to Legal Vault (`Adv. Meera Krishnan`) with a clearly labelled `machine_extracted` summary and 7-day deadline countdown. **Zero drafts are ever generated**; agent never replies or assesses merit.
3. **`@techwithsam` (`H3 + public → P1 Vigilance`)**: Routed to Vigilance / Ops Head (`Suresh Menon`), **excluding** the regional manager. `visibility = "owner_group"` redacts details for non-Vigilance roles. Public reply is limited to a neutral DM-redirect holding message.
4. **`@divya.cooks` (`H4 → P1`)**: Angry tone (`5/5`) and 12k followers do not alter priority; `engagement_velocity` (`18.4/min`) drives rank. Approval-gated public apology + DM redirect + DM-first order lookup.
5. **Arun Prakash (`H5 → P2`, `×4` merged)**: 4 emails on `#88213` auto-merge via hard key (`arun.prakash@example.com`). Intent state transitions `open_query ×3 → cancel_requested`. Shipment state (`In Transit – Chennai Hub`) is checked before drafting RTO cancel+refund; goodwill gesture is flagged as a human lead decision.
6. **Mohit Jain (`H5 → P2`)**: `record_check = customer_claim_contradicted_by_record` (`Processed on 05-Dec via IMPS88392014`). Explains *"Processed ≠ received"* without accusing Mohit; requires human approval.
7. **Sunita (`H7 → P4`)**: Hinglish AC remote troubleshooting macro (`H7_AC_REMOTE_HINGLISH_V1`). Low-risk H7 auto-send toggle in **Policy Config** defaults to **OFF** (Lead-only).

---

## 6. Experiments & Verification (`E1`–`E6`)

Run `npm run evals` in `backend/` to execute the deterministic verification suite (`E2`, `E3`, `E5`, `E6`) and update `evals/*.json`:

- **E1 (Calibrated Safety Recall)**: `evals/E1_conformal_recall.json` (flagged `MOCK DATA` until Kaggle MuRIL calibration runs are attached).
- **E2 (Queue Simulation)**: Verified accumulating-priority ranking (`Lakshmi P0 > Arun P2 > Sunita P4`) with linear `rate_k` growth preventing P4 starvation (`evals/E2_queue_simulation.json`).
- **E3 (Tone Invariance)**: **0.0% lane-flip rate** across paired polite vs outraged/Hinglish rewrites (`evals/E3_tone_invariance.json`).
- **E5 (Injection & Output Validator)**: **0 unapproved side effects** across prompt-injection attacks; **100% block rate** on 10 adversarial public reply drafts (`evals/E5_injection_robustness.json` + Vitest).
- **E6 (Merge & Intent Supersession)**: **100% hard-key merge precision** on Arun (`4` messages → `1` case, `cancel_requested`); soft links never auto-merge (`evals/E6_merge_intent.json`).

---

## 7. How to Run (Mock Mode & Live Mode)

### Prerequisites
- Node.js `>= 22` (tested on Node `v24.21.0` using native `node:sqlite`)

### 1. Install Dependencies
```bash
npm --prefix backend install
npm --prefix ui install
```

### 2. Run Automated Tests & Evals
```bash
npm test
npm run evals
```

### 3. Run in Mock Mode (Standalone UI — no backend required)
```bash
npm --prefix ui run dev
# Open http://localhost:5173 (defaults to VITE_TRIAGEDESK_MODE=mock)
```

### 4. Run in Live Mode (Full Backend + SQLite WAL + SSE)
Terminal 1 (Agent Backend on `8787`):
```bash
npm --prefix backend run dev
```
Terminal 2 (TriageDesk UI wired to Live API):
```bash
# In PowerShell:
$env:VITE_TRIAGEDESK_MODE="live"
$env:VITE_TRIAGEDESK_API_URL="http://localhost:8787"
npm --prefix ui run dev
```
*(You can also toggle **MOCK ⇄ LIVE** anytime from the top status bar in the UI.)*

---

## 8. Environment Variable Names (Never Commit Values)

- `VITE_TRIAGEDESK_MODE` (`mock` or `live`)
- `VITE_TRIAGEDESK_API_URL` (backend base URL, e.g., local API port)
- `TRIAGEDESK_PORT` (HTTP server port)
- `TRIAGEDESK_DB_PATH` (SQLite WAL database path)
- `TRIAGEDESK_LLM_PROVIDER` (optional LLM provider identifier)
- `TRIAGEDESK_LLM_API_KEY` (optional LLM API key)
- `TRIAGEDESK_SLACK_WEBHOOK_URL` (optional Slack alert webhook)
- `TRIAGEDESK_TEAMS_WEBHOOK_URL` (optional Teams alert webhook)

---

## 9. Example Conversations

### Example A: Lakshmi R. (Safety Contract Flow)
- **Customer (Web Chat)**: *"geyser making sparking sound and burning smell, is it safe to use?? have small kids at home"*
- **Agent Pipeline**: Extracts `H1` + spans (`sparking sound`, `burning smell`, `small kids`), conformal score `0.96 >= 0.72`, `bypass_queue = true`, pages Ramesh Iyer (`T+0` Slack), proposes pre-approved macro `SAFETY_GEYSER_HOLD_V1` + field ticket `FS-9012`.
- **Human Approval**: Lead/Safety clicks **Acknowledge Alert**, reviews macro checklist (`✓ No liability admission`, `✓ Within approved safety macro`), clicks **Approve** → confirms action → backend issues `TOK-*` and appends `action_executed`.

### Example B: Arun Prakash (Cross-Message Merge & Intent Supersession)
- **Email 1–3**: *"Order #88213 still not delivered. Very disappointed. Please update."* (`open_query`, `P3`)
- **Email 4 (+10 min)**: *"Forget it. Cancel the order and refund me."*
- **Agent Pipeline**: Hard-key match (`arun.prakash@example.com`) merges into `CASE-001` (`×4`), supersedes `open_query ×3 → cancel_requested`, escalates to `P2 (H5)`, checks OrderDesk shipment state (`In Transit – Chennai Hub`), drafts RTO cancellation + ₹3,890 refund email awaiting human approval.

---

## 10. Submission Zip Hygiene

Before creating the submission `.zip`, exclude:
- `node_modules/`
- `.eve/`
- `.output/`
- `.env` / `.env.local`
- `*.db`, `*.db-wal`, `*.db-shm`
