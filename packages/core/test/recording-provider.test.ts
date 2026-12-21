import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MockProvider, RecordingProvider } from '../src/index.js';

const request = { system: [{ text: 'sys' }], user: 'How many eggs in the crêpes?', maxTokens: 100 };

describe('RecordingProvider', () => {
  it('replays exactly what it recorded', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rec-'));
    const recorder = new RecordingProvider(
      dir,
      'record',
      new MockProvider({ respond: () => 'Three eggs.' }),
    );
    const recorded = await recorder.complete(request, 'cold');

    const replayed = await new RecordingProvider(dir, 'replay').complete(request, 'cold');
    expect(replayed).toEqual(recorded);
  });

  it('tells the user how to fix a missing recording', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rec-'));
    await expect(new RecordingProvider(dir, 'replay').complete(request, 'warm')).rejects.toThrow(
      /--record/,
    );
  });
});
