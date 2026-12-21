import type { Answer, LLMProvider, PriceList, Strategy } from '@fetch-or-remember/core';
import { CagPipeline, ContextTooLargeError } from '@fetch-or-remember/cag';
import {
  applyEdit,
  generateQuestions,
  generateRecipes,
  renderRecipe,
  type Question,
  type Recipe,
} from '@fetch-or-remember/dataset';
import { parseCard, RagPipeline, type Embedder, type VectorStore } from '@fetch-or-remember/rag';
import { grade } from '@fetch-or-remember/verify';

export interface BenchConfig {
  sizes: number[];
  strategies: Strategy[];
  perCategory: number;
  llm: LLMProvider;
  embedder: Embedder;
  makeStore: () => VectorStore;
  prices: PriceList;
  /** Called after each answer, for progress output. */
  onResult?: (row: ResultRow) => void;
}

export interface ResultRow {
  size: number;
  strategy: Strategy;
  questionId: string;
  category: Question['category'];
  factSource: Question['factSource'];
  correct: boolean;
  reason: string;
  inputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  model: string;
  simulated: boolean;
  /** Set when the strategy could not run at all (CAG on a box that does not fit). */
  error?: string;
}

export interface IndexRow {
  size: number;
  strategy: Strategy;
  /** One-off preparation: embedding and storing every card for RAG, nothing for CAG. */
  indexMs: number;
  /** Re-embedding one corrected card (RAG) or rebuilding the box (CAG). */
  meanUpdateMs: number;
}

export interface BenchResult {
  rows: ResultRow[];
  index: IndexRow[];
}

function row(size: number, question: Question, answer: Answer, boxIds: Set<string>): ResultRow {
  const g = grade(question.expected, answer.text, boxIds);
  return {
    size,
    strategy: answer.strategy,
    questionId: question.id,
    category: question.category,
    factSource: question.factSource,
    correct: g.correct,
    reason: g.reason,
    inputTokens: answer.usage.inputTokens,
    cacheWriteTokens: answer.usage.cacheWriteTokens,
    cacheReadTokens: answer.usage.cacheReadTokens,
    outputTokens: answer.usage.outputTokens,
    costUsd: answer.costUsd,
    latencyMs: answer.latencyMs,
    model: answer.model,
    simulated: answer.usage.simulated,
  };
}

/** Updated questions go last: each one edits the box, is asked, then the edit is undone. */
function ordered(questions: Question[]): Question[] {
  return [...questions.filter((q) => !q.edit), ...questions.filter((q) => q.edit)];
}

async function runRag(
  config: BenchConfig,
  mode: 'naive' | 'filtered',
  size: number,
  box: Recipe[],
  questions: Question[],
  result: BenchResult,
) {
  const store = config.makeStore();
  const rag = new RagPipeline({
    llm: config.llm,
    embedder: config.embedder,
    store,
    prices: config.prices,
    mode,
  });
  const indexMs = await rag.index(box.map((r) => parseCard(renderRecipe(r))));
  const boxIds = new Set(box.map((r) => r.id));
  const updates: number[] = [];
  try {
    for (const question of ordered(questions)) {
      if (question.edit) {
        const edited = applyEdit(box, question.edit).find((r) => r.id === question.edit!.recipeId)!;
        updates.push(await rag.update(parseCard(renderRecipe(edited))));
      }
      const r = row(size, question, await rag.answer(question.text), boxIds);
      result.rows.push(r);
      config.onResult?.(r);
      if (question.edit) {
        await rag.update(
          parseCard(renderRecipe(box.find((x) => x.id === question.edit!.recipeId)!)),
        );
      }
    }
  } finally {
    await store.close();
  }
  result.index.push({
    size,
    strategy: rag.strategy,
    indexMs,
    meanUpdateMs: updates.length ? updates.reduce((a, b) => a + b, 0) / updates.length : 0,
  });
}

async function runCag(
  config: BenchConfig,
  size: number,
  box: Recipe[],
  questions: Question[],
  result: BenchResult,
) {
  const cag = new CagPipeline({ llm: config.llm, prices: config.prices });
  const boxIds = new Set(box.map((r) => r.id));
  try {
    cag.load(box.map(renderRecipe));
  } catch (error) {
    if (!(error instanceof ContextTooLargeError)) throw error;
    for (const q of questions) {
      result.rows.push({
        size,
        strategy: 'cag',
        questionId: q.id,
        category: q.category,
        factSource: q.factSource,
        correct: false,
        reason: 'box does not fit in the context window',
        inputTokens: 0,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
        model: '',
        simulated: false,
        error: error.message,
      });
    }
    return;
  }
  const updates: number[] = [];
  for (const question of ordered(questions)) {
    if (question.edit) {
      const started = performance.now();
      cag.load(applyEdit(box, question.edit).map(renderRecipe));
      updates.push(performance.now() - started);
    }
    const r = row(size, question, await cag.answer(question.text), boxIds);
    result.rows.push(r);
    config.onResult?.(r);
    if (question.edit) cag.load(box.map(renderRecipe));
  }
  result.index.push({
    size,
    strategy: 'cag',
    indexMs: 0,
    meanUpdateMs: updates.length ? updates.reduce((a, b) => a + b, 0) / updates.length : 0,
  });
}

/**
 * Asks every question of every box size to every strategy, in a fixed order, and grades each
 * answer. Questions run back to back, so CAG's cache stays warm between them except after an
 * edit; the effect of slower traffic is modelled afterwards from these measured costs.
 */
export async function runBench(config: BenchConfig): Promise<BenchResult> {
  const result: BenchResult = { rows: [], index: [] };
  for (const size of config.sizes) {
    const box = generateRecipes(size);
    const questions = generateQuestions(box, config.perCategory);
    for (const strategy of config.strategies) {
      if (strategy === 'cag') await runCag(config, size, box, questions, result);
      else
        await runRag(
          config,
          strategy === 'rag-naive' ? 'naive' : 'filtered',
          size,
          box,
          questions,
          result,
        );
    }
  }
  return result;
}
