# Data Retention & DPDP Act 2023 Alignment (`policy:retention_v1`)

- **Policy ID:** `policy:retention_v1`
- **Effective Date:** `2026-11-20`
- **Owner:** Data Protection & Security

## Principles
1. **PII Minimisation:** Mask/tokenise phones, emails, Aadhaar, PAN, payment cards, and UPI IDs prior to LLM processing, audit logs, and analytics exports. Reversible mapping is restricted to authorized human reviewers inside the approval console.
2. **Abusive Content Masking:** Profane/hate spans (S2–S4) are masked by default in UI views and redacted to `[ABUSIVE_SPAN]` in drafting prompts. Reveal actions are audit-logged.
3. **Immutable Audit Trail:** Store hashed input identifiers, policy/skill/lexicon versions, reason codes, evidence quotes, human approval tokens, and edit diffs.
4. **Retention:** Active case records retained per grievance redressal window; legal-hold records frozen until counsel releases the hold.
