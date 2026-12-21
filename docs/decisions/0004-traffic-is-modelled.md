# 0004: The effect of traffic is modelled from measured costs

**Status:** accepted (2026-12-21)

## Context

Whether CAG is cheaper than RAG depends on how often the cache is still warm, which depends on traffic. Measuring it directly would mean running the benchmark at several real arrival rates, for hours, at full price.

## Decision

The benchmark asks its questions back to back and measures two CAG costs per box size: a question that writes the cache (cold) and one that reads it (warm). Assuming questions arrive at random (a Poisson process), the share that find the cache warm with a 5-minute TTL is 1 - e^(-rate × 5 min). The expected cost per question at a given rate is the weighted mix, and the break-even traffic against filtered RAG is solved from it.

## Consequences

- Cheap and reproducible, but a model: real traffic is burstier than Poisson (bursts favour CAG), and a read refreshes the TTL, which the formula captures only through the arrival rate. The chart and the report say "modelled".
