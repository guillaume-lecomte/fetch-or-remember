# fetch-or-remember

Should your assistant **fetch** the right page each time it is asked (RAG), or **remember** the whole book and answer from memory (CAG)? This repository answers that question with measurements instead of opinions, on something everybody understands: a family recipe box.

The same 100 questions are asked to three strategies on a box of 20, 200 and 2,000 recipes. Every answer is graded against an exact ground truth, and every call is priced. The output is two charts: how accuracy holds up as the box grows, and from how many questions per hour remembering becomes cheaper than fetching.

Everything runs locally against a mock model, with no API key and no cost. The mock reproduces the prompt-cache mechanics and the prices faithfully, not the answers: the cost side is measured here, the accuracy side needs one recorded run with Claude, which the benchmark can then replay for free.

## RAG and CAG with a recipe box

Imagine asking "How long does Grandma Jeanne's lasagne bake?"

- **RAG, retrieval-augmented generation: the librarian.** Every recipe card is turned into a vector (a list of numbers that captures its meaning, an _embedding_) and stored. For each question, the system finds the handful of cards closest to it and hands only those to the model. It scales to any number of recipes, but the model only ever sees what the search found. Ask "how many vegetarian desserts do we have?" on the 200-recipe box and it sees 8 cards out of the 43 that match.
- **CAG, cache-augmented generation: the cook who knows the book by heart.** The whole box is put in front of the model with every question. That would be slow and expensive, except that the provider can cache the beginning of a prompt: the first question pays to read the box, the following ones read it from cache at a fraction of the price. No search, so nothing is missed, but the box has to fit in the model's context window, and the cache expires after 5 minutes without questions.

```mermaid
flowchart LR
  subgraph RAG [RAG: fetch]
    q1[Question] --> e[Embed the question] --> s[(pgvector: nearest cards)] --> f[Drop weak matches] --> m1[Model reads 8 cards] --> a1[Answer]
  end
  subgraph CAG [CAG: remember]
    q2[Question] --> m2[Model reads the whole box, from the prompt cache] --> a2[Answer]
    box[Recipe box, versioned] -. edit invalidates the cache .-> m2
  end
```

### A note on the popular diagram

A widely shared infographic presents CAG as "Context-Augmented Generation" with steps such as _Bias removal_, _Context enrichment_ or _Consistency check_. In the literature, CAG stands for **Cache**-Augmented Generation ([Chan et al., 2024, arXiv:2412.15605](https://arxiv.org/abs/2412.15605)): preload all the knowledge into the context and reuse the model's cached state instead of retrieving. The quality checks in that diagram are not specific to either method; here they are one shared step (`packages/verify`) applied to both. Step names in the code follow the diagram only where they have a real counterpart.

## What is compared

| Strategy       | What the model sees                                                                                                                                                                              | Built like this because                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `rag-naive`    | The 8 cards nearest to the question                                                                                                                                                              | It is the textbook version, and the straw man everybody beats                                 |
| `rag-filtered` | The model first turns the question into metadata filters (category, vegetarian, author, total time, dish), then the 8 nearest cards **inside** those, plus the exact SQL count of matching cards | It is what a competent team would ship. Comparing CAG to naive RAG only would prove nothing   |
| `cag`          | The whole box, behind a prompt-cache breakpoint                                                                                                                                                  | The setup of the CAG paper, with the provider's prompt cache playing the role of the KV cache |

The answering instructions are identical for the three; only the cards change ([`packages/core/src/prompt.ts`](packages/core/src/prompt.ts)).

### The recipe box

Recipes are generated from a fixed seed ([`packages/dataset`](packages/dataset)): 50 dishes, 12 variants, 10 family members, up to 6,000 distinct cards of about 190 tokens. Nothing is copied from a real cookbook, and the ground truth is exact. A card has a header a program can parse (category, servings, times, vegetarian, author) and a free-text family note with the facts nobody tags: the secret ingredient, how long it rests, whether it can be made the day before, whether it freezes. That split is deliberate: metadata filters can use the header, not the note.

```text
## Mum's Sunday lemon drizzle cake [r0003]
Category: dessert · Serves 8 · Prep 15 min · Cook 55 min · Tags: vegetarian · By: Mum

Nobody remembers who wrote the first version of this lemon drizzle cake, but Mum is the one who wrote it down properly after an argument about the quantities.

Ingredients: 50 g flour, 300 g butter, 200 g sugar, 3 eggs, 2 lemons.

1. Cream the butter and sugar.
2. Add eggs, flour and zest.
3. Bake and pour over the lemon syrup.

Cook for 55 minutes in total. Bring it to the table in the dish it was cooked in, everybody helps themselves.

Family note: Mum says the secret is a bay leaf. Do not try to make it in advance, it goes soggy. Leftovers freeze well for a month.
```

### The questions

Five categories, 20 questions each, per box size:

| Category       | Example                                                                 | Why it is there                                               |
| -------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| lookup         | How many minutes does Uncle Paul's summer quiche lorraine need to cook? | Both should succeed; checks the plumbing                      |
| multi-criteria | Which vegetarian dessert recipes did Aunt Julie write?                  | Several conditions at once                                    |
| aggregation    | How many recipes freeze well?                                           | Needs the whole box: the classic weak spot of top-k retrieval |
| absent         | How long does the paella cook? (there is none)                          | The right answer is "not in the box", not an invented one     |
| updated        | Aunt Julie just corrected a recipe. How long does it cook now?          | Freshness: RAG re-embeds one card, CAG pays a new cache write |

Grading is exact and involves no model ([`packages/verify`](packages/verify)): a number must be the number, a list must be the same set of recipes, an absent dish must be declared absent, and an answer that cites a recipe id that does not exist fails. With 20 questions per category, one question is 5 points, so every accuracy comes with its 95% interval.

## The hypotheses, and what would prove them wrong

| #   | Expectation                                                                                                                | Proven wrong if                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| H1  | On a small box, CAG is at least as accurate as both RAGs, and cheaper once the cache is warm                               | A RAG scores higher with non-overlapping intervals                         |
| H2  | On aggregation questions, CAG beats naive RAG, but filtered RAG closes most of the gap on header facts (not on note facts) | Filtered RAG stays far below CAG on header facts, or naive RAG matches CAG |
| H3  | CAG accuracy drops as the box grows, before the context window is full                                                     | CAG accuracy is flat from 20 to 2,000 recipes                              |
| H4  | CAG only pays off above some traffic, because the cache expires after 5 minutes                                            | CAG is cheaper than RAG even at one question per hour                      |
| H5  | Correcting one recipe is cheap for RAG and costs CAG a full cache write                                                    | The CAG rewrite is negligible next to the RAG update                       |

These are expectations written before any real run. The mock results below test H4 and H5 on cost; H1 to H3 need a run with a real model.

## Quickstart

Requirements: Node 24 (22 works) with corepack, and Docker for PostgreSQL.

```bash
git clone https://github.com/guillaume-lecomte/fetch-or-remember.git && cd fetch-or-remember
corepack enable && pnpm install
docker compose up -d postgres
export DATABASE_URL=postgres://recipes:recipes@localhost:5432/recipe_box

pnpm bench --sizes 20,200            # mock model: no key, shows cost and cache behaviour only
```

The first run with the default embedder downloads all-MiniLM-L6-v2 (about 90 MB) from Hugging Face. `--embedder hash` uses a lexical stand-in that needs no download (and retrieves much worse). `--store memory` runs without PostgreSQL. `pnpm bench --help` lists every option.

Each run writes `answers.csv` (one line per question and strategy), `results.md`, `accuracy.svg` and `traffic.svg` under `results/`.

Settings can also go in a `.env` file at the root (copy `.env.example`); variables already exported win.

To record real answers yourself, then replay them for free:

```bash
ant auth login                       # or ANTHROPIC_API_KEY in .env
pnpm bench --provider anthropic --record --sizes 20,200
pnpm bench --replay --sizes 20,200   # no key, no cost, same answers
```

Recordings are written under `recordings/<model>/`; commit them to share the run.

A full run asks 900 questions (100 × 3 strategies × 3 sizes) and costs roughly $60 on Claude Opus 5.5 (estimate: 300 output tokens per answer, prices of 2026-12-21). About $46 of it is CAG on the 2,000-recipe box, mostly its 21 cache writes of about 380,000 tokens each (the first question, then every edited recipe). `--sizes 20,200` costs about $12.

| Symptom                         | Likely cause and fix                                                             |
| ------------------------------- | -------------------------------------------------------------------------------- |
| `--store pg needs DATABASE_URL` | Export `DATABASE_URL` as above, or add `--store memory`                          |
| `ECONNREFUSED 127.0.0.1:5432`   | PostgreSQL is not running: `docker compose up -d postgres`                       |
| `No recording for this request` | `--replay` only knows the questions that were recorded; run with `--record` once |
| The embedder download hangs     | Hugging Face is unreachable from your network: use `--embedder hash`             |

## Results

**These numbers come from the mock model.** Its answers are placeholders, so it reports no accuracy; what it measures is cost and cache behaviour, with token counts estimated at 4 characters per token and placeholder-length answers. A recorded run with a real model is the next step. Full output: [docs/results-mock.md](docs/results-mock.md).

![Cost per question versus traffic, mock model](docs/media/traffic-mock.svg)

What the mock run already shows (prices: Claude Opus 5.5, checked 2026-12-21):

| Box           | CAG, cache cold | CAG, cache warm | RAG (filtered) | CAG cheaper above     |
| ------------- | --------------- | --------------- | -------------- | --------------------- |
| 20 recipes    | $0.020          | $0.00092        | $0.00735       | 13 questions per hour |
| 200 recipes   | $0.190          | $0.00771        | $0.00757       | never                 |
| 2,000 recipes | $1.888          | $0.076          | $0.00750       | never                 |

On these simulated counts, a warm cache only beats retrieval while the box is about the size of what RAG puts in the prompt anyway (a few thousand tokens). Real answers are longer than the mock's, which adds the same output cost to every strategy and moves the break-even; a recorded run would confirm or contradict this.

## When to choose which

Rows on cost follow from the mock run above; rows on accuracy are the hypotheses, not yet measured.

| Your situation                                                                            | Lean towards                                                        |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Small, stable knowledge (a policy, a product sheet, tens of documents) and steady traffic | CAG: simpler, nothing to miss                                       |
| Questions that need the whole corpus (counts, "which ones...")                            | CAG if it fits; otherwise RAG with structured filters, or plain SQL |
| Large or growing corpus, or quiet traffic (cache keeps expiring)                          | RAG                                                                 |
| Frequent edits                                                                            | RAG: one re-embedding versus a full cache write                     |
| Facts that live in structured fields                                                      | Neither: a database query answers exactly                           |

## How it fits together

| Path                                         | What it is                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`packages/core`](packages/core)             | `LLMProvider` interface, mock provider with prompt-cache bookkeeping, Anthropic provider, recording and replay, price list, shared answer format |
| [`packages/dataset`](packages/dataset)       | Deterministic recipe box and question set with ground truth                                                                                      |
| [`packages/rag`](packages/rag)               | Card parsing, embedders, pgvector and in-memory stores, naive and filtered pipelines                                                             |
| [`packages/cag`](packages/cag)               | Versioned knowledge pack, cached-prompt pipeline, context-size guard                                                                             |
| [`packages/verify`](packages/verify)         | Exact grading and invented-citation check                                                                                                        |
| [`packages/bench`](packages/bench)           | The benchmark CLI, statistics, traffic model, report and charts                                                                                  |
| [`config/pricing.yaml`](config/pricing.yaml) | Prices with their source and the date they were checked                                                                                          |
| [`docs/decisions`](docs/decisions)           | Why things are built the way they are                                                                                                            |

## Development

```bash
corepack enable && pnpm install
docker compose up -d postgres
DATABASE_URL=postgres://recipes:recipes@localhost:5432/recipe_box pnpm check
```

`pnpm check` runs formatting, lint, typecheck and all tests. The pgvector tests run only when `DATABASE_URL` is set; CI runs them against PostgreSQL 17 with pgvector.

## Known limits

- Synthetic recipes are cleaner than real ones: real cards have typos, photos and contradictions.
- One embedding model, one chunk per card, no reranker. A stronger RAG would score higher; the filtered variant is there so the comparison is not against a straw man, not to be state of the art.
- The traffic chart is a model (random arrivals, 5-minute TTL) fed with measured costs, not a load test. The 1-hour cache TTL, which costs more to write, is not modelled.
- Token counts in mock mode are estimates (4 characters per token); real runs use the API's counts.
- Prices change: `config/pricing.yaml` carries its source and date, check it before quoting a figure.

## License

[MIT](LICENSE)
