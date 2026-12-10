import { z } from "zod";
import {
  AuditEntrySchema,
  CaseSchema,
  EvalArtefactSchema,
  PriorityConfigSchema,
  SignalSchema,
  type AuditEntry,
  type Case,
  type EvalArtefact,
  type PriorityConfig,
  type Signal,
} from "./contract";

export type AppMode = "mock" | "live";

export function getEnvMode(): AppMode {
  const mode = import.meta.env.VITE_TRIAGEDESK_MODE;
  return mode === "live" ? "live" : "mock";
}

export function getApiBaseUrl(): string {
  return (import.meta.env.VITE_TRIAGEDESK_API_URL as string | undefined) || "http://localhost:8787";
}

async function fetchJson<T>(
  url: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HTTP ${res.status}: ${body || res.statusText}`);
  }
  const data = await res.json();
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(
      `Schema mismatch at ${url}: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  return parsed.data;
}

export const liveApi = {
  async getConfig(): Promise<PriorityConfig> {
    return fetchJson(`${getApiBaseUrl()}/config`, PriorityConfigSchema);
  },
  async getCases(): Promise<Case[]> {
    return fetchJson(`${getApiBaseUrl()}/cases`, z.array(CaseSchema));
  },
  async getSignals(): Promise<Signal[]> {
    return fetchJson(`${getApiBaseUrl()}/signals`, z.array(SignalSchema));
  },
  async getEvals(): Promise<Record<string, EvalArtefact | null>> {
    return fetchJson(
      `${getApiBaseUrl()}/evals`,
      z.record(EvalArtefactSchema.nullable())
    );
  },
  async getAudit(): Promise<AuditEntry[]> {
    return fetchJson(`${getApiBaseUrl()}/audit`, z.array(AuditEntrySchema));
  },
  async approveDraft(caseId: string, draftId: string, edited_text?: string): Promise<Case> {
    return fetchJson(
      `${getApiBaseUrl()}/cases/${caseId}/drafts/${draftId}/approve`,
      CaseSchema,
      { method: "POST", body: JSON.stringify({ edited_text }) }
    );
  },
  async rejectDraft(caseId: string, draftId: string, reason: string): Promise<Case> {
    return fetchJson(
      `${getApiBaseUrl()}/cases/${caseId}/drafts/${draftId}/reject`,
      CaseSchema,
      { method: "POST", body: JSON.stringify({ reason }) }
    );
  },
  async editDraft(caseId: string, draftId: string, text: string): Promise<Case> {
    return fetchJson(
      `${getApiBaseUrl()}/cases/${caseId}/drafts/${draftId}/edit`,
      CaseSchema,
      { method: "POST", body: JSON.stringify({ text }) }
    );
  },
  async ackAlert(alertId: string, actor: string): Promise<Case> {
    return fetchJson(`${getApiBaseUrl()}/alerts/${alertId}/ack`, CaseSchema, {
      method: "POST",
      body: JSON.stringify({ actor }),
    });
  },
  async resolveLink(
    caseId: string,
    otherId: string,
    decision: "accept" | "reject"
  ): Promise<Case[]> {
    return fetchJson(
      `${getApiBaseUrl()}/links/${caseId}/${otherId}/${decision}`,
      z.array(CaseSchema),
      { method: "POST", body: JSON.stringify({}) }
    );
  },
  async assignCase(caseId: string, agent: string): Promise<Case> {
    return fetchJson(`${getApiBaseUrl()}/cases/${caseId}/assign`, CaseSchema, {
      method: "POST",
      body: JSON.stringify({ agent }),
    });
  },
  async updateConfig(nextConfig: PriorityConfig): Promise<PriorityConfig> {
    return fetchJson(`${getApiBaseUrl()}/config`, PriorityConfigSchema, {
      method: "POST",
      body: JSON.stringify(nextConfig),
    });
  },
  async spawnTestComplaint(): Promise<Case> {
    return fetchJson(`${getApiBaseUrl()}/ingest/spawn`, CaseSchema, {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
  async resetGoldQueue(): Promise<Case[]> {
    return fetchJson(`${getApiBaseUrl()}/cases/reset-gold`, z.array(CaseSchema), {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
};
