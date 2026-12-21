# 0002: RAG is compared in two variants, one of them built to win

**Status:** accepted (2026-12-21)

## Context

"CAG beats RAG on counting questions" is true and uninteresting if RAG means top-k similarity search alone: nobody competent ships that for "how many vegetarian desserts do we have?". A comparison against a straw man would make the conclusion worthless to a reader who builds these systems.

## Decision

Two RAG variants run side by side:

- `rag-naive`: embed the question, take the 8 nearest cards, drop those under a similarity floor.
- `rag-filtered`: a first model call turns the question into metadata filters (category, vegetarian, author, maximum total time, dish), validated with zod. The search runs inside those filters, and the prompt also states the exact SQL count of matching cards.

The card header is parsed into metadata at ingestion without a model. The free-text note is deliberately not parsed, and questions record whether their fact lives in the header or in the note, so the report can show where filters help and where they cannot.

## Consequences

- The filtered variant costs one extra small model call per question; it is counted.
- If filtered RAG wins on header facts, the honest conclusion is partly "use a database for structured facts", and the README says so.
