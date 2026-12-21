# 0001: CAG is implemented with the provider's prompt cache

**Status:** accepted (2026-12-21)

## Context

The CAG paper ([Chan et al., arXiv:2412.15605](https://arxiv.org/abs/2412.15605)) preloads the knowledge into an open model's context and keeps its key-value cache (the model's computed state for that text) in memory, so each question only pays for itself. With a hosted model we do not hold that cache ourselves.

## Decision

The whole box goes into the system prompt after the answering rules, with a `cache_control` breakpoint on it, and the question comes after. Claude's prompt cache then plays the role of the KV cache: the first request writes the prefix (1.25× the input price), later ones within 5 minutes read it (0.05× on Opus 5.5 and Sonnet 5.5), per the [prompt caching documentation](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), checked 2026-12-21.

The box is serialised deterministically and versioned by the hash of its text. Any edit changes the version, and with it the cached prefix, so the next question pays a full write. A guard refuses a box above 950,000 estimated tokens, under the 1M-token window.

## Consequences

- Same economics as the paper (pay once, then cheap reads), with two differences the benchmark must show: the cache expires after 5 minutes of silence, and the provider still processes the whole context on every question, so latency does not drop as much as with a local KV cache.
- The 1-hour TTL (2× write price) is not used; it would move the break-even traffic down.
