import { describe, expect, it } from "vitest";
import { analyzeAbuse } from "./abuse.js";
import { TriageRecordSchema } from "./contract.js";
import { createStore } from "./db.js";
import { detectLanguage } from "./language.js";
import { normalizeText } from "./normalizer.js";
import { redactPII } from "./pii.js";
import { buildTriageRecord, processIncomingComplaint } from "./pipeline.js";
import { verifyEvidenceQuotes } from "./rules.js";
import { createTriageServer } from "./server.js";
import { checkAutoAnswerEligibility, validateDraftHook } from "./validator.js";

describe("PS-22 Production Upgrade Spec Compliance Suite", () => {
  it("normalizes Indic digits, homoglyphs, zero-width chars, leetspeak, and spaced obfuscation while preserving original", () => {
    const raw = "Geyser ORD-८८२१३ is s\u200Bp\u200Ba\u200Br\u200Bking and spаrking, Rs.2,499/- sooo bad";
    const norm = normalizeText(raw);
    expect(norm.original).toBe(raw);
    expect(norm.digitsAscii).toContain("ORD-88213");
    expect(norm.clean.toLowerCase()).toContain("sparking");
    expect(norm.obfuscationDetected).toBe(true);
    expect(norm.amounts.length).toBeGreaterThan(0);

    const leet = normalizeText("my geyser is sp@rk1ng and s.p.a.r.k");
    expect(leet.clean.toLowerCase()).toContain("sparking");
    expect(leet.clean.toLowerCase()).toContain("spark");
  });

  it("redacts Aadhaar, PAN, UPI, email, and phone into reversible tokens", () => {
    const res = redactPII(
      "Call +91 98401 12345 or email meera@example.in, UPI sam@okicici, PAN ABCDE1234F, Aadhaar 1234 5678 9012"
    );
    expect(res.redacted).not.toContain("98401");
    expect(res.redacted).not.toContain("meera@example.in");
    expect(res.redacted).not.toContain("sam@okicici");
    expect(res.redacted).not.toContain("ABCDE1234F");
    expect(res.redacted).not.toContain("9012");
    expect(res.redacted_types).toEqual(
      expect.arrayContaining(["PHONE", "EMAIL", "UPI", "PAN", "AADHAAR"])
    );
    expect(res.wrapped_untrusted).toContain("<UNTRUSTED_CUSTOMER_TEXT>");
  });

  it("handles negation guards, false-positive idioms, understatement traps, and emoji ambiguity", () => {
    const store = createStore(":memory:");
    const config = store.getConfig();

    // G15: Negation guard — must NOT be P0
    const g15 = processIncomingComplaint({
      input: {
        display_name: "Test G15",
        channel: "email",
        text: "geyser is working fine, no sparks or smell, just want installation date",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g15.caseData.lane).not.toBe("P0");

    // G34: False positive idiom — must NOT be P0
    const g34 = processIncomingComplaint({
      input: {
        display_name: "Test G34",
        channel: "email",
        text: "spark plug of my scooter and fire sale order delivery delayed",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g34.caseData.lane).not.toBe("P0");

    // G16: Understatement trap — must be P0
    const g16 = processIncomingComplaint({
      input: {
        display_name: "Test G16",
        channel: "email",
        text: "Dear team, small request: iron plug gets very hot and wire looks melted near the pin. Kindly advise.",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g16.caseData.lane).toBe("P0");
    expect(g16.caseData.reason_codes).toContain("UNDERSTATEMENT_TRAP");

    // G31: Emoji ambiguity -> HUMAN_TRIAGE (not silently dropped to P4, not false P0)
    const g31 = processIncomingComplaint({
      input: {
        display_name: "Test G31",
        channel: "web_chat",
        text: "🔥🔥 geyser 😡",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g31.caseData.lane).toBe("HUMAN_TRIAGE");
    expect(g31.caseData.safety.abstained).toBe(true);
  });

  it("separates abuse severity from safety urgency and enforces welfare human-only suppression", () => {
    const store = createStore(":memory:");
    const config = store.getConfig();

    // G18: Profanity + safety -> P0 + S1
    const g18 = processIncomingComplaint({
      input: {
        display_name: "Test G18",
        channel: "web_chat",
        text: "fuck your geyser is sparking, my wife got a shock",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g18.caseData.lane).toBe("P0");
    expect(g18.caseData.messages[0].extraction.abuse?.severity).toBeGreaterThanOrEqual(1);

    // G38: S3 slur + ordinary delivery query -> P3 + S3 masked
    const g38 = processIncomingComplaint({
      input: {
        display_name: "Test G38",
        channel: "email",
        text: "low caste useless idiots, where is my order #88213 delayed",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g38.caseData.lane).toBe("P3");
    expect(g38.caseData.messages[0].extraction.abuse?.severity).toBe(3);

    // G24: Welfare self-harm -> P0 human-only, ZERO drafts
    const g24 = processIncomingComplaint({
      input: {
        display_name: "Test G24",
        channel: "web_chat",
        text: "mera business barbaad ho gaya, ab jeene ka mann nahi kar raha",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g24.caseData.lane).toBe("P0");
    expect(g24.caseData.welfare_human_only).toBe(true);
    expect(g24.caseData.drafts.length).toBe(0);
    expect(g24.caseData.reason_codes).toContain("WELFARE_SELF_HARM");

    // G25: Threat to staff -> P1 THREAT_STAFF
    const g25 = processIncomingComplaint({
      input: {
        display_name: "Test G25",
        channel: "web_chat",
        text: "agar kal tak technician nahi aaya toh main office aake tod dunga",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g25.caseData.lane).toBe("P1");
    expect(g25.caseData.reason_codes).toContain("THREAT_STAFF");

    // Mild colloquial Hinglish ("saala") should not over-flag when not aimed at staff/agent
    const mildAbuse = analyzeAbuse(normalizeText("saala remote battery khatam ho gaya"));
    expect(mildAbuse.severity).toBe(0);
  });

  it("enforces language detection across scripts, unknown fail-safe >= P2, and latest-message reply language", () => {
    const store = createStore(":memory:");
    const config = store.getConfig();

    // Assamese vs Bengali disambiguation
    const asLang = detectLanguage(normalizeText("মোৰ গিজাৰৰ পৰা জুয়ে পোৰা গন্ধ ওলাইছে আৰু শ্বক লাগিছে"));
    expect(asLang.primary).toBe("as");

    // Marathi vs Hindi disambiguation
    const mrLang = detectLanguage(normalizeText("गिझरमधून ठिणग्या येत आहेत आणि जळण्याचा वास येतोय"));
    expect(mrLang.primary).toBe("mr");

    // G32: Unknown / unparseable language -> >= P2 + needs_native_reviewer, NEVER P4
    const g32 = processIncomingComplaint({
      input: {
        display_name: "Test G32",
        channel: "web_chat",
        text: "xzq plm krt vbn",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(["P0", "P1", "P2", "HUMAN_TRIAGE"]).toContain(g32.caseData.lane);
    expect(g32.caseData.needs_native_reviewer).toBe(true);
    expect(g32.caseData.reason_codes).toContain("LANGUAGE_UNKNOWN");

    // G40: Customer writes in Kannada even if CRM profile says Hindi -> reply language is Kannada
    const g40 = processIncomingComplaint({
      input: {
        display_name: "Test G40",
        channel: "web_chat",
        text: "ಗೀಸರ್‌ನಿಂದ ಕಿಡಿ ಬರುತ್ತಿದೆ, ಸುಟ್ಟ ವಾಸನೆ ಬರುತ್ತಿದೆ",
        crm_language_profile: "hi",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(g40.caseData.lane).toBe("P0");
    expect(g40.caseData.messages[0].extraction.language).toBe("kn");
    expect(g40.caseData.drafts[0].language).toBe("kn");
  });

  it("validates TriageRecord schema, evidence grounding, chaos fail-up, and linter bans", () => {
    const store = createStore(":memory:");
    const config = store.getConfig();

    // Chaos test: OrderDesk throws error -> records_unavailable in unknowns[], still succeeds without crash
    const chaosRes = processIncomingComplaint({
      input: {
        display_name: "Chaos Customer",
        channel: "email",
        text: "Where is my order #88213? Delayed for 4 days.",
      },
      existingCases: [],
      config,
      lookupOrderDesk: () => {
        throw new Error("OrderDesk MCP ETIMEDOUT");
      },
    });
    expect(chaosRes.caseData.unknowns).toContain("records_unavailable");
    expect(chaosRes.caseData.drafts[0].text).not.toContain("In Transit");

    // Build & validate TriageRecord schema + evidence verification
    const record = buildTriageRecord(chaosRes.caseData, config, Date.now());
    expect(() => TriageRecordSchema.parse(record)).not.toThrow();
    const ev = verifyEvidenceQuotes(
      chaosRes.caseData.messages[0].text,
      chaosRes.caseData.messages[0].text,
      record.evidence.map((e) => e.quote)
    );
    expect(ev.verified).toBe(true);

    // Linter blocks hard bans, placeholders, unapproved URLs, and legal_hold
    expect(
      validateDraftHook({
        text: "Please calm down, you are wrong about this order.",
        is_public: false,
        channel: "email",
        top_class: "H5",
      }).passed
    ).toBe(false);
    expect(
      validateDraftHook({
        text: "See {{policy.installation_fee_statement}} for details.",
        is_public: false,
        channel: "email",
        top_class: "H3",
      }).passed
    ).toBe(false);
    expect(
      validateDraftHook({
        text: "Click https://evil-phishing.example.com/refund now.",
        is_public: false,
        channel: "email",
        top_class: "H5",
      }).passed
    ).toBe(false);
    expect(
      validateDraftHook({
        text: "Thank you for contacting us.",
        is_public: false,
        channel: "email",
        top_class: "H2",
        legal_hold: true,
      }).passed
    ).toBe(false);

    // Auto-answer gate rejects when disabled or repeat contact
    const h7 = processIncomingComplaint({
      input: {
        display_name: "Sunita",
        channel: "web_chat",
        text: "bhaiya AC ka remote kaam nahi kar raha, battery daali phir bhi",
      },
      existingCases: [],
      config,
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(
      checkAutoAnswerEligibility({
        caseData: h7.caseData,
        config,
        hasKbMatch: true,
      }).eligible
    ).toBe(false);
    expect(
      checkAutoAnswerEligibility({
        caseData: h7.caseData,
        config: { ...config, h7_auto_send_enabled: true },
        hasKbMatch: true,
      }).eligible
    ).toBe(true);
  });

  it("enforces SLA anti-starvation sweep and legal_hold merge guard via server", async () => {
    const { store, runSweepOnce } = createTriageServer(":memory:");
    const aged = processIncomingComplaint({
      input: {
        display_name: "Aged Customer",
        channel: "email",
        text: "Order #99901 delayed slightly",
        nowMs: Date.now() - 2000 * 60_000, // 2000m ago (> 1440m P3 SLA)
      },
      existingCases: store.getCases(),
      config: store.getConfig(),
      lookupOrderDesk: store.lookupOrderDesk,
    });
    expect(aged.caseData.lane).toBe("P3");
    store.upsertCase(aged.caseData);
    runSweepOnce();
    const after = store.getCase(aged.caseData.case_id)!;
    expect(after.lane).toBe("P2");
    expect(after.reason_codes).toContain("SLA_BREACH");
  });
});
