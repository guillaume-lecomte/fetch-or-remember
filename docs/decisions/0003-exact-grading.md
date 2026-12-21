# 0003: Answers are graded by exact rules, with confidence intervals

**Status:** accepted (2026-12-21)

## Context

An LLM judge would add its own errors and cost, and the dataset is synthetic, so the ground truth of every question is known exactly.

## Decision

The model must reply with a small JSON object (answer, recipe ids, whether the box has it). Grading is code: a number must equal the expected number, a list must be the same set of ids, an absent dish must be declared absent, a keyword must be mentioned. A reply citing an id that does not exist fails, whatever else it says. A reply that is not valid JSON fails.

With 20 questions per category, one question moves a score by 5 points. Every accuracy is reported with a 95% Wilson interval, and the hypotheses are judged on non-overlapping intervals, not on point differences.

## Consequences

- Strict: "about 40 minutes" for 45 is wrong. That matches the use (you cook with the number) but lowers every score equally.
- A format failure counts as a wrong answer; the CSV keeps the reason so it can be told apart.
