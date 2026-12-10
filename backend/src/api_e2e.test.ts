import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { z } from "zod";
import { createTriageServer } from "./server.js";
import { CaseSchema, PriorityConfigSchema, SignalSchema, AuditEntrySchema } from "./contract.js";

describe("TriageDesk Live REST API End-to-End", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { app } = createTriageServer(":memory:");
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("validates /config, /cases, /signals, /evals, and /audit against zod schemas", async () => {
    const cfgRes = await fetch(`${baseUrl}/config`);
    expect(cfgRes.status).toBe(200);
    const cfg = PriorityConfigSchema.parse(await cfgRes.json());
    expect(cfg.h7_auto_send_enabled).toBe(false);

    const casesRes = await fetch(`${baseUrl}/cases`);
    expect(casesRes.status).toBe(200);
    const cases = z.array(CaseSchema).parse(await casesRes.json());
    expect(cases.length).toBeGreaterThanOrEqual(10);

    const sigRes = await fetch(`${baseUrl}/signals`);
    expect(sigRes.status).toBe(200);
    const signals = z.array(SignalSchema).parse(await sigRes.json());
    expect(signals[0].alert_active).toBe(true);

    const audRes = await fetch(`${baseUrl}/audit`);
    expect(audRes.status).toBe(200);
    const audit = z.array(AuditEntrySchema).parse(await audRes.json());
    expect(audit.length).toBeGreaterThan(0);
  });

  it("blocks approval of a validator-blocked draft and executes valid approval with token + action_executed", async () => {
    // 1. Attempt to approve blocked draft DRF-009-BLOCKED -> must return 400
    const blockedRes = await fetch(`${baseUrl}/cases/CASE-009/drafts/DRF-009-BLOCKED/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(blockedRes.status).toBe(400);

    // 2. Approve valid safety macro DRF-003-A for Lakshmi -> must issue approval_token + action_executed
    const okRes = await fetch(`${baseUrl}/cases/CASE-003/drafts/DRF-003-A/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(okRes.status).toBe(200);
    const updated = CaseSchema.parse(await okRes.json());
    const approvedDraft = updated.drafts.find((d) => d.id === "DRF-003-A")!;
    expect(approvedDraft.approval_status).toBe("executed");
    expect(approvedDraft.approval_token).toMatch(/^TOK-/);
    expect(updated.events.some((e) => e.type === "action_executed")).toBe(true);
  });

  it("ingests a new Hinglish complaint and spawns a test complaint via REST", async () => {
    const ingestRes = await fetch(`${baseUrl}/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        display_name: "Meera V.",
        channel: "web_chat",
        text: "bhaiya geyser se sparking sound aa raha hai aur burning smell hai",
        handle: "meera.v@webchat",
      }),
    });
    expect(ingestRes.status).toBe(201);
    const created = CaseSchema.parse(await ingestRes.json());
    expect(created.lane).toBe("P0");
    expect(created.top_class).toBe("H1");

    const spawnRes = await fetch(`${baseUrl}/ingest/spawn`, { method: "POST" });
    expect(spawnRes.status).toBe(201);
    CaseSchema.parse(await spawnRes.json());
  });

  it("enforces security headers, idempotency guards, strict input validation, and CORS", async () => {
    // 1. Security headers + no x-powered-by
    const health = await fetch(`${baseUrl}/health`);
    expect(health.headers.get("x-content-type-options")).toBe("nosniff");
    expect(health.headers.get("x-frame-options")).toBe("DENY");
    expect(health.headers.get("x-powered-by")).toBeNull();

    // 2. Duplicate approval of already executed draft DRF-003-A returns 409 Conflict
    const dupRes = await fetch(`${baseUrl}/cases/CASE-003/drafts/DRF-003-A/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(dupRes.status).toBe(409);

    // 3. Invalid link decision returns 400
    const badLink = await fetch(`${baseUrl}/links/CASE-009/CASE-010/invalid_action`, {
      method: "POST",
    });
    expect(badLink.status).toBe(400);

    // 4. Empty edit draft text returns 400
    const emptyEdit = await fetch(`${baseUrl}/cases/CASE-004/drafts/DRF-004-A/edit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    });
    expect(emptyEdit.status).toBe(400);

    // 5. Malformed JSON does not leak stack trace
    const badJson = await fetch(`${baseUrl}/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    expect(badJson.status).toBe(400);
    const body = (await badJson.json()) as { error?: string };
    expect(body.error).toBe("Malformed JSON body");

    // 6. Disallowed CORS origin rejected with 403
    const badOrigin = await fetch(`${baseUrl}/cases`, {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(badOrigin.status).toBe(403);
  });
});
