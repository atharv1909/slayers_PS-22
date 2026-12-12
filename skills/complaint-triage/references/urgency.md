# Urgency Model Reference

- **Tiers & Human-Ack SLAs:**
  - **P0** (≤ 5 min): Physical safety hazard (`H1`), Legal instrument (`H2`), Customer self-harm/welfare (`WELFARE_SELF_HARM`), Physical threat (`INTEGRITY_HARASS` physical).
  - **P1** (≤ 30 min): Staff integrity / cash demand (`H3` / `INTEGRITY_CASH`), Staff violence threat (`THREAT_STAFF`), Consumer court / police threat (`LEGAL_THREAT`), Media/regulator tag (`MEDIA_REGULATOR`), Viral post (`velocity >= theta1`), Ambiguous safety candidate (`HUMAN_TRIAGE` / P1 clarifying hold).
  - **P2** (≤ 4 h): Financial disputes (`H5`), repeat contacts (`>= 3`), unknown/low-confidence language (`language_unknown`), public complaint with low velocity (`H4`), SLA breach promotion.
  - **P3** (≤ 24 h): Ordinary fulfilment/delivery delay (`H6`) or non-urgent product query.
  - **P4** (≤ 48 h or eligible auto-answer): Simple KB-answerable how-to (`H7`) in private channel with no flags.

- **Accumulating Priority Formula:**
  `P(t) = base_k + rate_k * elapsed_min + modifiers`
  - `base_k` and `rate_k` live in `config/priority.v1.json`.
  - Tone (`emotion_register.score_1_to_5`) is **never** used to promote or demote tiers.
  - Anti-starvation: `sla_pct = elapsed_minutes / sla_minutes(tier)`. When `sla_pct >= 1.0`, `breach = true` and the item promotes one tier (capped at P1 unless a P0 floor applies).
