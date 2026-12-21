import { STRATEGIES, type Strategy } from '@fetch-or-remember/core';
import { CATEGORIES } from '@fetch-or-remember/dataset';
import type { BenchResult, ResultRow } from './run.js';
import { breakEvenTraffic, cagCostAtTraffic, mean, percentile, wilson } from './stats.js';

export const TRAFFIC_PER_HOUR = [1, 4, 12, 60, 600];

const LABEL: Record<Strategy, string> = {
  'rag-naive': 'RAG (naive)',
  'rag-filtered': 'RAG (filtered)',
  cag: 'CAG',
};
// Reference categorical palette, slots 1 to 3, validated for adjacent pairs on white.
const COLOR: Record<Strategy, string> = {
  'rag-naive': '#257de0',
  'rag-filtered': '#f47230',
  cag: '#00b894',
};
const INK = { primary: '#191919', secondary: '#666666', grid: '#e6e6e6', surface: '#ffffff' };

const pct = (x: number) => `${Math.round(x * 100)}%`;
const usd = (x: number) => `$${x >= 0.01 ? x.toFixed(3) : x.toFixed(5)}`;
const thousands = (n: number) =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export interface Cell {
  size: number;
  strategy: Strategy;
  n: number;
  correct: number;
  low: number;
  high: number;
  failed: boolean;
  meanCost: number;
  coldCost: number;
  warmCost: number;
  p50Latency: number;
  meanInputTokens: number;
  simulated: boolean;
}

function cell(rows: ResultRow[], size: number, strategy: Strategy): Cell | undefined {
  const mine = rows.filter((r) => r.size === size && r.strategy === strategy);
  if (!mine.length) return undefined;
  const ran = mine.filter((r) => !r.error);
  const correct = mine.filter((r) => r.correct).length;
  const { low, high } = wilson(correct, mine.length);
  const cold = ran.filter((r) => r.cacheWriteTokens > 0);
  const warm = ran.filter((r) => r.cacheReadTokens > 0 && r.cacheWriteTokens === 0);
  const costs = ran.map((r) => r.costUsd);
  return {
    size,
    strategy,
    n: mine.length,
    correct,
    low,
    high,
    failed: ran.length === 0,
    meanCost: mean(costs),
    coldCost: cold.length ? mean(cold.map((r) => r.costUsd)) : mean(costs),
    warmCost: warm.length ? mean(warm.map((r) => r.costUsd)) : mean(costs),
    p50Latency: percentile(
      ran.map((r) => r.latencyMs),
      50,
    ),
    meanInputTokens: mean(ran.map((r) => r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens)),
    simulated: ran.some((r) => r.simulated),
  };
}

export function summarize(result: BenchResult): Cell[] {
  const sizes = [...new Set(result.rows.map((r) => r.size))].sort((a, b) => a - b);
  return sizes.flatMap((size) =>
    STRATEGIES.map((s) => cell(result.rows, size, s)).filter((c): c is Cell => !!c),
  );
}

function accuracyChart(cells: Cell[]): string {
  const sizes = [...new Set(cells.map((c) => c.size))];
  const W = 640,
    H = 340,
    left = 56,
    right = 130,
    top = 40,
    bottom = 48;
  const pad = 40;
  const x = (i: number) =>
    left + pad + (W - left - right - 2 * pad) * (sizes.length === 1 ? 0.5 : i / (sizes.length - 1));
  const y = (v: number) => top + (H - top - bottom) * (1 - v);
  const parts: string[] = [
    `<rect width="${W}" height="${H}" fill="${INK.surface}"/>`,
    `<text x="${left}" y="22" font-size="14" font-weight="600" fill="${INK.primary}">Share of questions answered exactly right, by size of the recipe box</text>`,
  ];
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    parts.push(
      `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="${INK.grid}" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${left - 8}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="${INK.secondary}">${pct(v)}</text>`,
    );
  }
  sizes.forEach((s, i) =>
    parts.push(
      `<text x="${x(i)}" y="${H - bottom + 20}" font-size="11" text-anchor="middle" fill="${INK.secondary}">${thousands(s)} recipes</text>`,
    ),
  );
  const offsets: Record<Strategy, number> = { 'rag-naive': -10, 'rag-filtered': 0, cag: 10 };
  const endLabels: { text: string; x: number; y: number }[] = [];
  for (const strategy of STRATEGIES) {
    const mine = sizes.map((s) => cells.find((c) => c.size === s && c.strategy === strategy));
    const pts = mine
      .map((c, i) => (c && !c.failed ? { c, px: x(i) + offsets[strategy] } : undefined))
      .filter((p): p is { c: Cell; px: number } => !!p);
    if (!pts.length) continue;
    parts.push(
      `<polyline fill="none" stroke="${COLOR[strategy]}" stroke-width="2" points="${pts.map((p) => `${p.px},${y(p.c.correct / p.c.n)}`).join(' ')}"/>`,
    );
    for (const { c, px } of pts) {
      parts.push(
        `<line x1="${px}" x2="${px}" y1="${y(c.low)}" y2="${y(c.high)}" stroke="${COLOR[strategy]}" stroke-width="2"/>`,
      );
      parts.push(
        `<circle cx="${px}" cy="${y(c.correct / c.n)}" r="5" fill="${COLOR[strategy]}" stroke="${INK.surface}" stroke-width="2"/>`,
      );
    }
    const last = pts.at(-1)!;
    endLabels.push({ text: LABEL[strategy], x: last.px + 12, y: y(last.c.correct / last.c.n) + 4 });
  }
  // Keep end labels at least 15 px apart so equal scores do not print on top of each other.
  endLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) {
    endLabels[i]!.y = Math.max(endLabels[i]!.y, endLabels[i - 1]!.y + 15);
  }
  const overflow = endLabels.length ? endLabels.at(-1)!.y - (H - bottom + 4) : 0;
  const labelX = Math.max(0, ...endLabels.map((l) => l.x));
  for (const label of endLabels) {
    parts.push(
      `<text x="${labelX}" y="${label.y - Math.max(0, overflow)}" font-size="12" fill="${INK.primary}">${label.text}</text>`,
    );
  }
  parts.push(
    `<text x="${left}" y="${H - 8}" font-size="10" fill="${INK.secondary}">Dot: share correct. Bar: 95% interval (Wilson). ${cells.some((c) => c.simulated) ? 'SIMULATED run (mock model): accuracy is meaningless.' : ''}</text>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif">${parts.join('')}</svg>\n`;
}

function trafficChart(cells: Cell[]): string {
  const sizes = [...new Set(cells.map((c) => c.size))];
  const panelW = 300,
    H = 320,
    top = 84,
    bottom = 56,
    left = 64,
    gap = 24;
  const W = sizes.length * (panelW + gap) + 20;
  const lx = (q: number) => Math.log10(q);
  const [minQ, maxQ] = [lx(TRAFFIC_PER_HOUR[0]!), lx(TRAFFIC_PER_HOUR.at(-1)!)];
  const parts: string[] = [
    `<rect width="${W}" height="${H}" fill="${INK.surface}"/>`,
    `<text x="20" y="22" font-size="14" font-weight="600" fill="${INK.primary}">Cost per question as traffic grows (modelled from measured costs, 5-minute cache)</text>`,
  ];
  sizes.forEach((size, i) => {
    const ox = i * (panelW + gap) + 20;
    const plotL = ox + left,
      plotR = ox + panelW - 8;
    const series = STRATEGIES.map((s) =>
      cells.find((c) => c.size === size && c.strategy === s),
    ).filter((c): c is Cell => !!c && !c.failed);
    const steps = Array.from({ length: 41 }, (_, k) => 10 ** (minQ + ((maxQ - minQ) * k) / 40));
    const curve = (c: Cell) =>
      steps.map((q) =>
        c.strategy === 'cag' ? cagCostAtTraffic(q, c.warmCost, c.coldCost).cost : c.meanCost,
      );
    const maxCost = Math.max(...series.flatMap(curve), 1e-9) * 1.1;
    const x = (q: number) => plotL + ((plotR - plotL) * (lx(q) - minQ)) / (maxQ - minQ);
    const y = (v: number) => top + (H - top - bottom) * (1 - v / maxCost);
    parts.push(
      `<text x="${ox}" y="72" font-size="12" font-weight="600" fill="${INK.primary}">${thousands(size)} recipes</text>`,
    );
    for (const f of [0, 0.5, 1]) {
      const v = (maxCost * f) / 1.1;
      parts.push(
        `<line x1="${plotL}" x2="${plotR}" y1="${y(v)}" y2="${y(v)}" stroke="${INK.grid}"/>`,
      );
      parts.push(
        `<text x="${plotL - 6}" y="${y(v) + 4}" font-size="10" text-anchor="end" fill="${INK.secondary}">${(v * 1000).toFixed(2)}</text>`,
      );
    }
    for (const q of TRAFFIC_PER_HOUR) {
      parts.push(
        `<text x="${x(q)}" y="${H - bottom + 16}" font-size="10" text-anchor="middle" fill="${INK.secondary}">${q}</text>`,
      );
    }
    parts.push(
      `<text x="${(plotL + plotR) / 2}" y="${H - bottom + 32}" font-size="10" text-anchor="middle" fill="${INK.secondary}">questions per hour (log scale)</text>`,
    );
    for (const c of series) {
      const ys = curve(c);
      parts.push(
        `<polyline fill="none" stroke="${COLOR[c.strategy]}" stroke-width="2" points="${steps.map((q, k) => `${x(q)},${y(ys[k]!)}`).join(' ')}"/>`,
      );
    }
  });
  parts.push(
    `<text x="20" y="${H - 8}" font-size="10" fill="${INK.secondary}">Y axis: US dollars per 1,000 questions, own scale per panel.${cells.some((c) => c.simulated) ? ' SIMULATED token counts (mock model).' : ''}</text>`,
  );
  // Legend on its own row under the title.
  STRATEGIES.forEach((s, k) => {
    const lxp = 20 + k * 130;
    parts.push(
      `<rect x="${lxp}" y="38" width="14" height="4" rx="2" fill="${COLOR[s]}"/><text x="${lxp + 20}" y="44" font-size="11" fill="${INK.primary}">${LABEL[s]}</text>`,
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif">${parts.join('')}</svg>\n`;
}

export interface Report {
  markdown: string;
  accuracySvg: string;
  trafficSvg: string;
}

export function buildReport(
  result: BenchResult,
  meta: { model: string; embedder: string; date: string },
): Report {
  const cells = summarize(result);
  const simulated = cells.some((c) => c.simulated);
  const lines: string[] = [
    `# Benchmark results`,
    '',
    `- Date: ${meta.date}`,
    `- Model: ${meta.model}${simulated ? ' (**simulated**: answers are placeholders, only token and cache accounting are meaningful)' : ''}`,
    `- Embedder: ${meta.embedder}`,
    '',
    '## Accuracy, cost and latency',
    '',
    '| Box | Strategy | Correct | 95% interval | Input tokens / question | Cost / question | Median latency |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...cells.map((c) =>
      c.failed
        ? `| ${thousands(c.size)} | ${LABEL[c.strategy]} | does not fit | | | | |`
        : `| ${thousands(c.size)} | ${LABEL[c.strategy]} | ${simulated ? 'n/a (mock)' : `${c.correct}/${c.n} (${pct(c.correct / c.n)})`} | ${simulated ? 'n/a' : `${pct(c.low)} to ${pct(c.high)}`} | ${thousands(c.meanInputTokens)} | ${usd(c.meanCost)} | ${thousands(c.p50Latency)} ms |`,
    ),
    '',
    ...(simulated
      ? [
          'The mock model does not read the cards, so it is never graded correct: accuracy appears only in runs with a real model (`--provider anthropic --record`, then `--replay`).',
          '',
        ]
      : [
          '## Accuracy by question category',
          '',
          `| Box | Strategy | ${CATEGORIES.join(' | ')} |`,
          `| --- | --- | ${CATEGORIES.map(() => '---').join(' | ')} |`,
          ...cells.map((c) => {
            const rows = result.rows.filter((r) => r.size === c.size && r.strategy === c.strategy);
            return `| ${thousands(c.size)} | ${LABEL[c.strategy]} | ${CATEGORIES.map((cat) => {
              const mine = rows.filter((r) => r.category === cat);
              return mine.length ? `${mine.filter((r) => r.correct).length}/${mine.length}` : '';
            }).join(' | ')} |`;
          }),
          '',
        ]),
    '## When does CAG pay off? (modelled)',
    '',
    'CAG cost per question depends on whether the cache is still warm (5-minute TTL). With questions arriving at random, the share that find it warm is 1 - e^(-rate × 5 min). The break-even is the traffic above which CAG costs less per question than filtered RAG.',
    '',
    '| Box | CAG cold | CAG warm | RAG (filtered) | Break-even traffic |',
    '| --- | --- | --- | --- | --- |',
    ...[...new Set(cells.map((c) => c.size))].map((size) => {
      const cag = cells.find((c) => c.size === size && c.strategy === 'cag' && !c.failed);
      const rag = cells.find((c) => c.size === size && c.strategy === 'rag-filtered');
      if (!cag || !rag) return `| ${thousands(size)} | | | | n/a |`;
      const q = breakEvenTraffic(rag.meanCost, cag.warmCost, cag.coldCost);
      const be =
        q === null
          ? 'never cheaper'
          : q === 0
            ? 'always cheaper'
            : `${q.toFixed(1)} questions / hour`;
      return `| ${thousands(size)} | ${usd(cag.coldCost)} | ${usd(cag.warmCost)} | ${usd(rag.meanCost)} | ${be} |`;
    }),
    '',
    '## One-off and update costs',
    '',
    '| Box | Strategy | Indexing | One recipe corrected |',
    '| --- | --- | --- | --- |',
    ...result.index.map(
      (i) =>
        `| ${thousands(i.size)} | ${LABEL[i.strategy]} | ${thousands(i.indexMs)} ms | ${i.meanUpdateMs.toFixed(1)} ms${i.strategy === 'cag' ? ' + a cache write on the next question' : ''} |`,
    ),
    '',
  ];
  return {
    markdown: lines.join('\n'),
    accuracySvg: accuracyChart(cells),
    trafficSvg: trafficChart(cells),
  };
}
