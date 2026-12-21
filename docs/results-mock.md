# Benchmark results

- Date: 2026-12-21
- Model: mock (**simulated**: answers are placeholders, only token and cache accounting are meaningful)
- Embedder: hash

## Accuracy, cost and latency

| Box   | Strategy       | Correct    | 95% interval | Input tokens / question | Cost / question | Median latency |
| ----- | -------------- | ---------- | ------------ | ----------------------- | --------------- | -------------- |
| 20    | RAG (naive)    | 0/100 (0%) | 0% to 4%     | 1,659                   | $0.00669        | 1 ms           |
| 20    | RAG (filtered) | 0/100 (0%) | 0% to 4%     | 1,806                   | $0.00735        | 1 ms           |
| 20    | CAG            | 0/100 (0%) | 0% to 4%     | 4,031                   | $0.00498        | 0 ms           |
| 200   | RAG (naive)    | 0/100 (0%) | 0% to 4%     | 1,716                   | $0.00692        | 2 ms           |
| 200   | RAG (filtered) | 0/100 (0%) | 0% to 4%     | 1,863                   | $0.00757        | 2 ms           |
| 200   | CAG            | 0/100 (0%) | 0% to 4%     | 38,006                  | $0.046          | 1 ms           |
| 2,000 | RAG (naive)    | 0/100 (0%) | 0% to 4%     | 1,697                   | $0.00685        | 11 ms          |
| 2,000 | RAG (filtered) | 0/100 (0%) | 0% to 4%     | 1,844                   | $0.00750        | 10 ms          |
| 2,000 | CAG            | 0/100 (0%) | 0% to 4%     | 377,614                 | $0.456          | 5 ms           |

## Accuracy by question category

| Box   | Strategy       | lookup | multi-criteria | aggregation | absent | updated |
| ----- | -------------- | ------ | -------------- | ----------- | ------ | ------- |
| 20    | RAG (naive)    | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 20    | RAG (filtered) | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 20    | CAG            | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 200   | RAG (naive)    | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 200   | RAG (filtered) | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 200   | CAG            | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 2,000 | RAG (naive)    | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 2,000 | RAG (filtered) | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |
| 2,000 | CAG            | 0/20   | 0/20           | 0/20        | 0/20   | 0/20    |

## When does CAG pay off? (modelled)

CAG cost per question depends on whether the cache is still warm (5-minute TTL). With questions arriving at random, the share that find it warm is 1 - e^(-rate × 5 min). The break-even is the traffic above which CAG costs less per question than filtered RAG.

| Box   | CAG cold | CAG warm | RAG (filtered) | Break-even traffic    |
| ----- | -------- | -------- | -------------- | --------------------- |
| 20    | $0.020   | $0.00092 | $0.00735       | 13.2 questions / hour |
| 200   | $0.190   | $0.00771 | $0.00757       | never cheaper         |
| 2,000 | $1.888   | $0.076   | $0.00750       | never cheaper         |

## One-off and update costs

| Box   | Strategy       | Indexing | One recipe corrected                         |
| ----- | -------------- | -------- | -------------------------------------------- |
| 20    | RAG (naive)    | 59 ms    | 1.4 ms                                       |
| 20    | RAG (filtered) | 29 ms    | 1.3 ms                                       |
| 20    | CAG            | 0 ms     | 0.3 ms + a cache write on the next question  |
| 200   | RAG (naive)    | 314 ms   | 1.4 ms                                       |
| 200   | RAG (filtered) | 294 ms   | 1.3 ms                                       |
| 200   | CAG            | 0 ms     | 1.7 ms + a cache write on the next question  |
| 2,000 | RAG (naive)    | 2,344 ms | 1.4 ms                                       |
| 2,000 | RAG (filtered) | 2,256 ms | 1.4 ms                                       |
| 2,000 | CAG            | 0 ms     | 12.7 ms + a cache write on the next question |
