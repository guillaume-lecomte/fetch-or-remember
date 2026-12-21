import { describe, expect, it } from 'vitest';
import {
  applyEdit,
  CATEGORIES,
  generateQuestions,
  generateRecipes,
  renderBox,
  renderRecipe,
} from '../src/index.js';

describe('generateRecipes', () => {
  it('is deterministic', () => {
    expect(generateRecipes(50)).toEqual(generateRecipes(50));
  });

  it('makes the small box a prefix of the large one', () => {
    expect(generateRecipes(2000).slice(0, 20)).toEqual(generateRecipes(20));
  });

  it('gives every recipe a unique id and title', () => {
    const box = generateRecipes(2000);
    expect(new Set(box.map((r) => r.id)).size).toBe(2000);
    expect(new Set(box.map((r) => r.title)).size).toBe(2000);
  });

  it('marks a dish with smoked bacon as not vegetarian', () => {
    const smoky = generateRecipes(2000).filter((r) => r.title.includes('smoky'));
    expect(smoky.length).toBeGreaterThan(0);
    expect(smoky.every((r) => !r.vegetarian)).toBe(true);
  });
});

describe('renderRecipe', () => {
  const recipe = generateRecipes(1)[0]!;
  const card = renderRecipe(recipe);

  it('puts the parseable facts in the header', () => {
    expect(card).toContain(`Cook ${recipe.cookMinutes} min`);
    expect(card).toContain(`Serves ${recipe.servings}`);
  });

  it('puts the tips only in the free-text note', () => {
    const [header] = card.split('\n\n');
    expect(header).not.toContain(recipe.secret);
    expect(card).toContain(`the secret is ${recipe.secret}`);
  });

  it('stays between 150 and 450 tokens per card (about 4 characters per token)', () => {
    const box = generateRecipes(200);
    const avgChars = renderBox(box).length / box.length;
    expect(avgChars / 4).toBeGreaterThan(150);
    expect(avgChars / 4).toBeLessThan(450);
  });
});

describe('generateQuestions', () => {
  it('gets 20 questions per category on the 200 and 2000 recipe boxes', () => {
    for (const size of [200, 2000]) {
      const questions = generateQuestions(generateRecipes(size));
      for (const category of CATEGORIES) {
        expect(questions.filter((q) => q.category === category)).toHaveLength(20);
      }
    }
  });

  it('never asks about a dish that is in the box as an absent one', () => {
    const box = generateRecipes(2000);
    const dishes = new Set(box.map((r) => r.dish));
    for (const q of generateQuestions(box).filter((q) => q.category === 'absent')) {
      expect([...dishes].some((d) => q.text.includes(`the ${d} cook`))).toBe(false);
    }
  });

  it('computes counts exactly from the ground truth', () => {
    const box = generateRecipes(200);
    const q = generateQuestions(box, 1000).find(
      (q) => q.text === 'How many recipes are vegetarian?',
    )!;
    expect(q.expected).toEqual({ kind: 'number', value: box.filter((r) => r.vegetarian).length });
  });

  it('applies an edit before the updated question is asked', () => {
    const box = generateRecipes(20);
    const q = generateQuestions(box).find((q) => q.category === 'updated')!;
    const edited = applyEdit(box, q.edit!);
    const recipe = edited.find((r) => r.id === q.edit!.recipeId)!;
    expect(recipe.cookMinutes).toBe(q.edit!.value);
    expect(renderRecipe(recipe)).toContain(`Cook ${q.edit!.value} min`);
  });
});
