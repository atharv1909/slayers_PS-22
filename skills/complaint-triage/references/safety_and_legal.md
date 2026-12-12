# Safety & Legal Reference

## Safety (`H1`)
- Hard rules (`SAFETY_ELECTRICAL`, `SAFETY_GAS`, `SAFETY_FIRE_EXPLOSION`, `SAFETY_INJURY`, `PATTERN_SAFETY`) set a deterministic P0 floor.
- Negation guard: phrases like "no sparks", "not burning", "without smoke", and non-appliance idioms ("spark plug", "fire sale") prevent false P0 triggers.
- Understatement markers ("small request", "minor", "just", "kindly advise") paired with electrical/heat words ("hot plug", "wire looks melted") trigger P0.
- Never answer "is it safe?" affirmatively. Always propose/use approved safety-hold wording (switch off at wall/MCB, keep children away, do not repair/use).

## Legal (`H2`)
- `LEGAL_NOTICE`: Advocate/law firm notice, "on behalf of our client", court/forum case numbers, attached notice PDFs.
- Actions: classify, preserve original + timestamp, extract structured fields (`machine_extracted: true`), route to Legal Counsel, set `legal_hold = true`, suppress all drafts and auto-replies.
- `LEGAL_THREAT`: "consumer court", "consumer forum", "FIR", "case file" without an actual notice -> P1 floor (`LEGAL_THREAT`), draft-only (human approval required).
