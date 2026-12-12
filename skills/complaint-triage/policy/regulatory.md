# Regulatory & Consumer Protection Timelines (`policy:regulatory_v1`)

- **Policy ID:** `policy:regulatory_v1`
- **Effective Date:** `2026-11-20`
- **Owner:** Legal & Compliance Counsel (pending final external counsel sign-off)

## Reference Obligations
1. **Consumer Protection (E-Commerce) Rules, 2020 (India):**
   - Grievance Officer acknowledgement target: within **48 hours** of receipt (internal P0–P3 acknowledgement SLAs are stricter: 5m / 30m / 4h / 24h).
   - Grievance redressal target: within **1 month** from date of receipt (escalate unresolved tickets well before SLA thresholds).
2. **Legal Notices (`LEGAL_NOTICE`):**
   - Preserve original message, PDF/attachments untouched, and exact receipt timestamp immutably.
   - Set `legal_hold = true` on the case and any linked cases.
   - Suppress **all** automated replies, courtesy acknowledgements, or agent drafts. Route strictly to Legal Counsel.
