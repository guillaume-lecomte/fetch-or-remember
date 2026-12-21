#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  AnthropicProvider,
  isStrategy,
  loadPriceList,
  MockProvider,
  RecordingProvider,
  type LLMProvider,
} from '@fetch-or-remember/core';
import {
  HashEmbedder,
  InMemoryVectorStore,
  LocalEmbedder,
  PgVectorStore,
} from '@fetch-or-remember/rag';
import { buildReport, runBench } from '../src/index.js';

const HELP = `Usage: pnpm bench [options]

  --provider mock|anthropic   model to use (default: mock, no API key needed)
  --model <id>                Claude model id (default: claude-opus-5-5)
  --record                    call the real model and save every answer under recordings/
  --replay                    answer from recordings/ only, no API call, no key needed
  --sizes 20,200,2000         recipe box sizes (default: 20,200,2000)
  --strategies a,b            rag-naive, rag-filtered, cag (default: all three)
  --per-category <n>          questions per category (default: 20)
  --embedder local|hash       local MiniLM model, or the lexical stand-in (default: local)
  --store pg|memory           PostgreSQL + pgvector (needs DATABASE_URL) or in memory (default: pg if DATABASE_URL is set)
  --out <dir>                 where to write results (default: results/<provider>-<date>)
`;

const { values } = parseArgs({
  options: {
    provider: { type: 'string', default: 'mock' },
    model: { type: 'string', default: 'claude-opus-5-5' },
    record: { type: 'boolean', default: false },
    replay: { type: 'boolean', default: false },
    sizes: { type: 'string', default: '20,200,2000' },
    strategies: { type: 'string', default: 'rag-naive,rag-filtered,cag' },
    'per-category': { type: 'string', default: '20' },
    embedder: { type: 'string', default: 'local' },
    store: { type: 'string' },
    out: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const root = resolve(import.meta.dirname, '../../../..');
// Optional .env at the repository root (see .env.example); variables already set win.
try {
  process.loadEnvFile(join(root, '.env'));
} catch {
  // No .env file: rely on the environment.
}

if (!['mock', 'anthropic'].includes(values.provider)) {
  console.error(`Unknown --provider "${values.provider}": use mock or anthropic`);
  process.exit(1);
}
if (values.record && values.provider !== 'anthropic') {
  console.error('--record calls the real model: add --provider anthropic');
  process.exit(1);
}
if (values.record && values.replay) {
  console.error('--record and --replay cannot be used together');
  process.exit(1);
}
const recordings = join(root, 'recordings', values.model);
const strategies = values.strategies.split(',').filter(isStrategy);

let llm: LLMProvider;
if (values.replay) llm = new RecordingProvider(recordings, 'replay');
else if (values.provider === 'anthropic') {
  const real = new AnthropicProvider({ model: values.model });
  llm = values.record ? new RecordingProvider(recordings, 'record', real) : real;
} else llm = new MockProvider();

const embedder = values.embedder === 'hash' ? new HashEmbedder() : new LocalEmbedder();
const usePg = (values.store ?? (process.env.DATABASE_URL ? 'pg' : 'memory')) === 'pg';
if (usePg && !process.env.DATABASE_URL) {
  console.error('--store pg needs DATABASE_URL (see .env.example), or use --store memory');
  process.exit(1);
}

const date = new Date().toISOString().slice(0, 10);
const modelLabel = llm instanceof MockProvider ? 'mock' : values.model;
const out = resolve(values.out ?? join(root, 'results', `${modelLabel}-${date}`));

console.log(
  `Model ${modelLabel} · embedder ${embedder.name} · store ${usePg ? 'pgvector' : 'memory'} · sizes ${values.sizes}`,
);
const result = await runBench({
  sizes: values.sizes.split(',').map(Number),
  strategies,
  perCategory: Number(values['per-category']),
  llm,
  embedder,
  makeStore: () =>
    usePg ? new PgVectorStore(process.env.DATABASE_URL!) : new InMemoryVectorStore(),
  prices: loadPriceList(join(root, 'config', 'pricing.yaml')),
  onResult: (r) => process.stdout.write(r.correct ? '.' : 'x'),
});
process.stdout.write('\n');

const report = buildReport(result, { model: modelLabel, embedder: embedder.name, date });
await mkdir(out, { recursive: true });
const header = Object.keys(result.rows[0] ?? {}).join(',');
const csv = [
  header,
  ...result.rows.map((r) =>
    Object.values(r)
      .map((v) => JSON.stringify(v ?? ''))
      .join(','),
  ),
].join('\n');
await Promise.all([
  writeFile(join(out, 'answers.csv'), `${csv}\n`),
  writeFile(join(out, 'results.md'), report.markdown),
  writeFile(join(out, 'accuracy.svg'), report.accuracySvg),
  writeFile(join(out, 'traffic.svg'), report.trafficSvg),
]);
console.log(report.markdown);
console.log(`Written to ${out}`);
