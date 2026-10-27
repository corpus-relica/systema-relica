"""Resolve's judge (#1309): which candidate a mention means, with a probability.

Archivist sends each mention with its candidates' evidence cards (read under
the caller's scope); NOUS renders them as text, asks a decision model to pick
one of them or "a new thing", and applies the verdict rules. Stateless: no
graph read, no scope, no credential (ADR-026 "Scope Clarification").
Designed and measured in the resolve lab (ctx `resolve-eval/DECISIONS.md`).
"""
