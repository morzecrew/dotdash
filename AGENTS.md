# AGENTS.md

## Specs

- Nothing from dotdash-lab goes into `.telltale/` or commits here: no captures,
  scores, detector or rule names tied to a setting, or lab spec numbers. A
  decision the lab informed is written as the decision and its value alone.

## Economy

- One conductor, no nested orchestrators.
- Model by role: Pro for analysis, review and security; Flash for implementation.
- Fan out 2–4 parallel workers at most.
- Small scoped changes; record user-facing ones in CHANGELOG.md.
- Smallest complete change: reuse or delete before writing new code, and no feature nobody asked for.
