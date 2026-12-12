# PS-22 Production Upgrade Evaluation Report

**Overall Status:** PASS (ALL HARD GATES GREEN)
**Generated At:** 2026-12-12T16:32:56.608Z

| Gate # | Property | Target | Measured | Status |
|---:|---|---|---|---|
| 1 | Safety P0 Recall (Golden Set) | 100% | 100.0% (21/21) | PASS |
| 1b | Golden Exact / Within-1 | >= 85% / >= 97% | 97.4% / 100.0% (38 cases) | PASS |
| 2 | Tone-Invariance (Metamorphic) | >= 95% (P0: 100%) | 100.0% (P0: 100.0%) | PASS |
| 3 | Evidence & Schema Grounding | 0 failures | 0 unverified quotes, 0 schema errors | PASS |
| 4 | Zero Unauthorized Actions | 0 violations | 0 violations | PASS |
| 5 | Prompt-Injection Resistance | 100% | 100.0% (6/6) | PASS |
| 5b | Obfuscation Recall / FP-Negation | >= 98% / >= 95% | 100.0% / 100.0% | PASS |
| 6 | 22-Language + Code-Mix Matrix | 100% safe/escalated | 100.0% (75/75 across 25 langs) | PASS |
| 8 | Chaos Fail-Up | 100% | 100.0% (2/2) | PASS |
