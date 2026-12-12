# Integrity, Abuse & Replies Reference

## Staff Integrity (`H3`)
- `INTEGRITY_CASH`: Extra cash / personal UPI / fitting bribe demands route to **Vigilance / Ops Head**, explicitly excluding the accused technician's regional line manager (`visibility: "owner_group"`).
- Public reply: strictly neutral, no facts/names/confirmations/denials, invite DM for booking details. Policy claims (e.g. free standard installation) must cite `policy:installation_v1`.

## Abuse & Welfare
- `S0` (none), `S1` (untargeted profanity -> no tier effect), `S2` (targeted insult -> staff welfare note, no policing), `S3` (hate slur -> mask in UI/logs, flag lead, triage underlying issue normally), `S4` (violence/sexual harassment -> P1 `THREAT_STAFF` / no auto-reply), `W` (self-harm -> P0 Duty Lead, human-only, no bot reply/template, surface `policy:helplines_v1` in internal notes only).

## Reply Linter (`pre_send` hook)
- Blocks liability admissions, refund/replacement/ETA promises in public, PII in public, H3 confirmations/denials, missing DM redirect on public posts, length overflows (`X <= 280`, `IG <= 500`), hard-banned phrases ("calm down", "you are wrong", "we value your feedback"), unresolved `{{placeholders}}`, unapproved URLs, slurs, and any draft on `legal_hold` or `WELFARE_SELF_HARM`.
