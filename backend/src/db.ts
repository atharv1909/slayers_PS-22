import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  AuditEntrySchema,
  CaseSchema,
  PriorityConfigSchema,
  SignalSchema,
  type AuditEntry,
  type Case,
  type PriorityConfig,
  type RecordCheck,
  type Signal,
} from "./contract.js";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
const CONFIG_PATH = path.join(ROOT_DIR, "config", "priority.v1.json");
const FIXTURE_PATH = path.join(ROOT_DIR, "fixtures", "gold_queue.json");
const EVALS_DIR = path.join(ROOT_DIR, "evals");

export function createStore(dbPath?: string) {
  const resolvedDbPath =
    dbPath || process.env.TRIAGEDESK_DB_PATH || path.join(ROOT_DIR, "backend", "data", "triagedesk.db");
  if (resolvedDbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedDbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS cases (
      case_id TEXT PRIMARY KEY,
      arrival_seq INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS signals (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS config_store (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orderdesk_orders (
      order_id TEXT PRIMARY KEY,
      customer_email TEXT,
      model TEXT,
      product_category TEXT,
      amount TEXT,
      shipment_state TEXT,
      refund_status TEXT,
      refund_ref TEXT,
      refund_date TEXT,
      installer_id TEXT,
      pincode TEXT
    );
  `);

  function seedOrderDesk() {
    const orders = [
      {
        order_id: "ORD-88091",
        customer_email: "lakshmi.r@chennaimail.in",
        model: "Geyser GX-15",
        product_category: "water_heater_geyser",
        amount: "₹7,499",
        shipment_state: "Delivered & Installed (28-Nov-2026)",
        refund_status: null,
        refund_ref: null,
        refund_date: null,
        installer_id: "INST-CHN-19",
        pincode: "600017",
      },
      {
        order_id: "ORD-88213",
        customer_email: "arun.prakash@example.com",
        model: "IC-2000",
        product_category: "induction_cooktop",
        amount: "₹3,890",
        shipment_state: "In Transit – Chennai Hub (AWB #DLV99421, dispatched 08-Dec)",
        refund_status: "none",
        refund_ref: null,
        refund_date: null,
        installer_id: null,
        pincode: "600001",
      },
      {
        order_id: "ORD-87904",
        customer_email: "mohit.jain@example.in",
        model: "EK-150",
        product_category: "electric_kettle",
        amount: "₹2,499",
        shipment_state: "Cancelled prior to dispatch (03-Dec)",
        refund_status: "PROCESSED",
        refund_ref: "IMPS88392014",
        refund_date: "05-Dec",
        installer_id: null,
        pincode: "600034",
      },
      {
        order_id: "WM-700Pro-8812",
        customer_email: "counsel@venkatassociates.in",
        model: "WM-700Pro",
        product_category: "washing_machine",
        amount: "₹32,990",
        shipment_state: "Delivered 14-Sep-2026 (2 prior repair tickets)",
        refund_status: "none",
        refund_ref: null,
        refund_date: null,
        installer_id: "INST-CHN-11",
        pincode: "600018",
      },
      {
        order_id: "FS-CHN-7741",
        customer_email: "x:@techwithsam",
        model: "Split AC 1.5T",
        product_category: "installation_service",
        amount: "₹0 (Standard Free Install)",
        shipment_state: "Installed 09-Dec-2026",
        refund_status: "none",
        refund_ref: null,
        refund_date: null,
        installer_id: "INST-CHN-44",
        pincode: "600042",
      },
      {
        order_id: "ORD-89104",
        customer_email: "ig:@rohan_k_chennai",
        model: "MG-400",
        product_category: "mixer_grinder",
        amount: "₹3,200",
        shipment_state: "Delivered 30-Nov-2026",
        refund_status: "none",
        refund_ref: null,
        refund_date: null,
        installer_id: null,
        pincode: "600020",
      },
    ];

    const stmt = db.prepare(`
      INSERT OR REPLACE INTO orderdesk_orders
      (order_id, customer_email, model, product_category, amount, shipment_state, refund_status, refund_ref, refund_date, installer_id, pincode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const o of orders) {
      stmt.run(
        o.order_id,
        o.customer_email,
        o.model,
        o.product_category,
        o.amount,
        o.shipment_state,
        o.refund_status,
        o.refund_ref,
        o.refund_date,
        o.installer_id,
        o.pincode
      );
    }
  }

  function resetFromGoldFixture(nowMs = Date.now()) {
    const rawConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8"));
    const cfg = PriorityConfigSchema.parse(rawConfig);
    db.prepare("INSERT OR REPLACE INTO config_store (key, payload) VALUES ('active', ?)").run(
      JSON.stringify(cfg)
    );

    const rawFixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf-8"));
    const offsets: Record<string, number> = {
      "CASE-001": -720,
      "CASE-002": -420,
      "CASE-003": -252,
      "CASE-004": -210,
      "CASE-005": -180,
      "CASE-006": -150,
      "CASE-007": -120,
      "CASE-008": -90,
      "CASE-009": -70,
      "CASE-010": -50,
    };

    db.exec("DELETE FROM cases; DELETE FROM signals; DELETE FROM audit_log;");

    const insertCase = db.prepare("INSERT INTO cases (case_id, arrival_seq, payload) VALUES (?, ?, ?)");
    for (const rawCase of rawFixture.cases) {
      const off = offsets[rawCase.case_id] ?? -120;
      const cloned = structuredClone(rawCase);
      cloned.arrived_at = new Date(nowMs + off * 1000).toISOString();
      cloned.priority_inputs.t_last_trigger = cloned.arrived_at;
      if (cloned.next_escalation_at) {
        cloned.next_escalation_at = new Date(nowMs + (off + 300) * 1000).toISOString();
      }
      for (const al of cloned.alerts ?? []) {
        al.sent_at = new Date(nowMs + (off + 2) * 1000).toISOString();
        if (al.acked_at) al.acked_at = new Date(nowMs + (off + 28) * 1000).toISOString();
      }
      const parsed = CaseSchema.parse(cloned);
      insertCase.run(parsed.case_id, parsed.arrival_seq, JSON.stringify(parsed));
    }

    const insertSig = db.prepare("INSERT INTO signals (id, payload) VALUES (?, ?)");
    for (const rawSig of rawFixture.signals) {
      const s = SignalSchema.parse(rawSig);
      insertSig.run(s.id, JSON.stringify(s));
    }

    const insertAud = db.prepare("INSERT INTO audit_log (id, at, payload) VALUES (?, ?, ?)");
    for (const rawAud of rawFixture.audit) {
      const a = AuditEntrySchema.parse(rawAud);
      insertAud.run(a.id, a.at, JSON.stringify(a));
    }
  }

  seedOrderDesk();
  const countRow = db.prepare("SELECT COUNT(*) as cnt FROM cases").get() as { cnt: number };
  if (countRow.cnt === 0) {
    resetFromGoldFixture();
  }

  return {
    db,
    getConfig(): PriorityConfig {
      const row = db.prepare("SELECT payload FROM config_store WHERE key = 'active'").get() as { payload: string } | undefined;
      if (!row) return PriorityConfigSchema.parse(JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8")));
      return PriorityConfigSchema.parse(JSON.parse(row.payload));
    },
    saveConfig(cfg: PriorityConfig): PriorityConfig {
      const parsed = PriorityConfigSchema.parse(cfg);
      db.prepare("INSERT OR REPLACE INTO config_store (key, payload) VALUES ('active', ?)").run(
        JSON.stringify(parsed)
      );
      return parsed;
    },
    getCases(): Case[] {
      const rows = db.prepare("SELECT payload FROM cases ORDER BY arrival_seq ASC").all() as Array<{ payload: string }>;
      return rows.map((r) => CaseSchema.parse(JSON.parse(r.payload)));
    },
    getCase(caseId: string): Case | null {
      const row = db.prepare("SELECT payload FROM cases WHERE case_id = ?").get(caseId) as { payload: string } | undefined;
      return row ? CaseSchema.parse(JSON.parse(row.payload)) : null;
    },
    upsertCase(c: Case): Case {
      const parsed = CaseSchema.parse(c);
      db.prepare("INSERT OR REPLACE INTO cases (case_id, arrival_seq, payload) VALUES (?, ?, ?)").run(
        parsed.case_id,
        parsed.arrival_seq,
        JSON.stringify(parsed)
      );
      return parsed;
    },
    deleteCase(caseId: string) {
      db.prepare("DELETE FROM cases WHERE case_id = ?").run(caseId);
    },
    getSignals(): Signal[] {
      const rows = db.prepare("SELECT payload FROM signals").all() as Array<{ payload: string }>;
      return rows.map((r) => SignalSchema.parse(JSON.parse(r.payload)));
    },
    upsertSignal(s: Signal): Signal {
      const parsed = SignalSchema.parse(s);
      db.prepare("INSERT OR REPLACE INTO signals (id, payload) VALUES (?, ?)").run(
        parsed.id,
        JSON.stringify(parsed)
      );
      return parsed;
    },
    getAudit(): AuditEntry[] {
      const rows = db.prepare("SELECT payload FROM audit_log ORDER BY at DESC").all() as Array<{ payload: string }>;
      return rows.map((r) => AuditEntrySchema.parse(JSON.parse(r.payload)));
    },
    appendAudit(entry: AuditEntry) {
      const parsed = AuditEntrySchema.parse(entry);
      db.prepare("INSERT OR REPLACE INTO audit_log (id, at, payload) VALUES (?, ?, ?)").run(
        parsed.id,
        parsed.at,
        JSON.stringify(parsed)
      );
    },
    lookupOrderDesk(orderIds: string[], emailOrHandle?: string): RecordCheck {
      for (const oid of orderIds) {
        const normalized = oid.startsWith("#") ? `ORD-${oid.slice(1)}` : oid;
        const row = db
          .prepare("SELECT * FROM orderdesk_orders WHERE order_id = ? OR order_id = ?")
          .get(oid, normalized) as Record<string, string | null> | undefined;
        if (row) {
          if (row.refund_status === "PROCESSED") {
            return {
              status: "customer_claim_contradicted_by_record",
              customer_claim: "Refund pending / not received",
              record_says: `Refund ${row.amount} marked PROCESSED on ${row.refund_date} via IMPS Ref #${row.refund_ref}`,
              record_ref: row.refund_ref,
              shipment_state: row.shipment_state,
              note: "Processed ≠ received: bank settlement delays happen. Never say 'you are wrong'.",
            };
          }
          return {
            status: "consistent",
            customer_claim: `Order ${row.order_id} inquiry`,
            record_says: `Order ${row.order_id} (${row.model}, ${row.amount}) — ${row.shipment_state}`,
            record_ref: row.order_id,
            shipment_state: row.shipment_state,
          };
        }
      }
      if (emailOrHandle) {
        const row = db
          .prepare("SELECT * FROM orderdesk_orders WHERE customer_email = ?")
          .get(emailOrHandle) as Record<string, string | null> | undefined;
        if (row) {
          if (row.refund_status === "PROCESSED") {
            return {
              status: "customer_claim_contradicted_by_record",
              customer_claim: "Refund pending / not received",
              record_says: `Refund ${row.amount} marked PROCESSED on ${row.refund_date} via IMPS Ref #${row.refund_ref}`,
              record_ref: row.refund_ref,
              shipment_state: row.shipment_state,
              note: "Processed ≠ received: bank settlement delays happen.",
            };
          }
          return {
            status: "consistent",
            customer_claim: `Matched via customer key ${emailOrHandle}`,
            record_says: `Order ${row.order_id} (${row.model}) — ${row.shipment_state}`,
            record_ref: row.order_id,
            shipment_state: row.shipment_state,
            owner_only_fields: row.installer_id
              ? { installer_id: row.installer_id, pincode: row.pincode ?? "600042", cluster_count: 2 }
              : undefined,
          };
        }
      }
      return {
        status: "record_missing",
        customer_claim: "No matching order ID provided",
        record_says: "OrderDesk MCP found no order matching provided identifiers.",
        record_ref: null,
        shipment_state: null,
      };
    },
    getEvals() {
      const files: Record<string, string> = {
        E1: "E1_conformal_recall.json",
        E2: "E2_queue_simulation.json",
        E3: "E3_tone_invariance.json",
        E4: "E4_signal_backtest.json",
        E5: "E5_injection_robustness.json",
        E6: "E6_merge_intent.json",
      };
      const out: Record<string, unknown> = {};
      for (const [id, file] of Object.entries(files)) {
        const full = path.join(EVALS_DIR, file);
        out[id] = fs.existsSync(full) ? JSON.parse(fs.readFileSync(full, "utf-8")) : null;
      }
      return out;
    },
    resetFromGoldFixture,
  };
}
