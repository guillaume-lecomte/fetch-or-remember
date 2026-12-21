import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from './hash.js';
import type { Completion, CompletionRequest, LLMProvider } from './llm.js';

export type RecordingMode = 'record' | 'replay';

/**
 * Records real completions to disk once, then replays them. This lets the repository ship real
 * answers, token counts and latencies that anyone can reproduce without an API key.
 *
 * A request is keyed by its full content plus a `scenario` label. The label matters for caching:
 * the same request costs a cache write the first time and a cache read the next, so the caller
 * names the situation ("cold", "warm") instead of letting a replay pretend the cache state.
 */
export class RecordingProvider implements LLMProvider {
  readonly name: string;

  constructor(
    private readonly dir: string,
    private readonly mode: RecordingMode,
    private readonly inner?: LLMProvider,
  ) {
    this.name = `${mode}:${inner?.name ?? 'disk'}`;
    if (mode === 'record' && !inner) throw new Error('record mode needs a real provider');
  }

  static key(request: CompletionRequest, scenario: string): string {
    return sha256(JSON.stringify({ scenario, request }));
  }

  async complete(request: CompletionRequest, scenario = 'default'): Promise<Completion> {
    const key = RecordingProvider.key(request, scenario);
    const file = join(this.dir, key.slice(0, 2), `${key}.json`);
    if (this.mode === 'replay') {
      try {
        return JSON.parse(await readFile(file, 'utf8')) as Completion;
      } catch {
        throw new Error(
          `No recording for this request (${key.slice(0, 12)}). Run the benchmark with --record.`,
        );
      }
    }
    const completion = await this.inner!.complete(request);
    await mkdir(join(this.dir, key.slice(0, 2)), { recursive: true });
    await writeFile(file, `${JSON.stringify(completion, null, 2)}\n`);
    return completion;
  }
}
