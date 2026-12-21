import { sha256 } from '@fetch-or-remember/core';

/** Turns text into vectors whose distance reflects meaning ("embeddings"). */
export interface Embedder {
  readonly name: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

function normalize(vector: number[]): number[] {
  const norm = Math.hypot(...vector) || 1;
  return vector.map((v) => v / norm);
}

/**
 * A lexical stand-in for a real embedding model: words and word pairs are hashed into a fixed
 * number of buckets. It knows nothing about meaning ("quick" and "fast" are unrelated to it), so
 * it is only used in tests and when no model can be downloaded. Results from it are a floor,
 * not a measurement of what RAG can do.
 */
export class HashEmbedder implements Embedder {
  readonly name = 'hash';

  constructor(readonly dimensions = 512) {}

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const vector = new Array<number>(this.dimensions).fill(0);
      const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
      const features = [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
      for (const feature of features) {
        const bucket = Number.parseInt(sha256(feature).slice(0, 8), 16) % this.dimensions;
        vector[bucket]! += 1;
      }
      return normalize(vector);
    });
  }
}

type FeatureExtractor = (
  texts: string[],
  options: { pooling: 'mean'; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

/**
 * A real sentence-embedding model (all-MiniLM-L6-v2, 384 dimensions) run locally with
 * transformers.js: free, no API key, about 90 MB downloaded from Hugging Face on first use.
 */
export class LocalEmbedder implements Embedder {
  readonly name = 'all-MiniLM-L6-v2';
  readonly dimensions = 384;
  private extractor?: Promise<FeatureExtractor>;

  constructor(private readonly model = 'onnx-community/all-MiniLM-L6-v2-ONNX') {}

  private load(): Promise<FeatureExtractor> {
    this.extractor ??= import('@huggingface/transformers').then(
      ({ pipeline }) =>
        pipeline('feature-extraction', this.model) as unknown as Promise<FeatureExtractor>,
    );
    return this.extractor;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const extract = await this.load();
    const vectors: number[][] = [];
    // Small batches keep memory flat on the 2'000-recipe box.
    for (let i = 0; i < texts.length; i += 32) {
      const output = await extract(texts.slice(i, i + 32), { pooling: 'mean', normalize: true });
      vectors.push(...output.tolist());
    }
    return vectors;
  }
}
