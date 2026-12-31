import { describe, expect, it } from 'vitest';
import {
  amountText, deriveIngredients, emptyStep, formatAmount, ingredientLabel, isStale, legacyFingerprint, legacyText,
  parseAmount, recipeTotals, toLegacy, validateRecipe, type Ingredient, type StructuredRecipe,
  fromLegacy, moveIngredient, moveStep, parseIngredientLine, removeStep
} from './model';
import { RECIPE_JSON_SCHEMA } from '../../../supabase/functions/_shared/recipe-schema.ts';

const ing = (amount: number | null, unit: string | null, item: string, extra: Partial<Ingredient> = {}): Ingredient =>
  ({ amount, amount_max: null, unit, item, prep: null, alt: null, ...extra });

const muffins: StructuredRecipe = {
  v: 2, title: 'Blueberry Muffins', yield_amount: 12, yield_unit: 'muffins', notes: null, to_confirm: [],
  steps: [
    { ...emptyStep(), title: 'Dry ingredients', text: 'Whisk together.', equipment: ['medium bowl'], active_minutes: 2,
      ingredients: [ing(2, 'cups', 'white flour', { alt: '233 g' }), ing(2, 'tsp', 'baking powder'), ing(0.5, 'tsp', 'salt')] },
    { ...emptyStep(), title: 'Wet ingredients', text: 'Whisk until smooth.', equipment: ['large bowl'], active_minutes: 3,
      ingredients: [ing(2, null, 'large eggs'), ing(1, 'cup', 'milk'), ing(0.5, 'cup', 'butter', { prep: 'melted' }), ing(0.5, 'cup', 'sugar')] },
    { ...emptyStep(), title: 'Combine', text: 'Fold the wet into the dry, then the blueberries.', equipment: ['medium bowl'], after: [1, 2], active_minutes: 2,
      ingredients: [ing(1, 'cup', 'blueberries')] },
    { ...emptyStep(), title: 'Bake', text: 'Spoon into the tin, sprinkle with sugar and bake.', equipment: ['muffin tin'], after: [3],
      oven: { temp: 375, unit: 'F' }, active_minutes: 2, wait_minutes: 20, ingredients: [ing(0.5, 'cup', 'sugar')] }
  ]
};

describe('amounts', () => {
  it('formats fractions', () => {
    expect([2, 0.5, 1.5, 0.25, 1 / 3, 2.75, 233, 1.7].map(formatAmount)).toEqual(['2', '½', '1½', '¼', '⅓', '2¾', '233', '1.7']);
  });
  it('parses what people type', () => {
    expect(parseAmount('2')).toEqual({ amount: 2, amount_max: null });
    expect(parseAmount('½')).toEqual({ amount: 0.5, amount_max: null });
    expect(parseAmount('1½')).toEqual({ amount: 1.5, amount_max: null });
    expect(parseAmount('1 1/2')).toEqual({ amount: 1.5, amount_max: null });
    expect(parseAmount('3/4')).toEqual({ amount: 0.75, amount_max: null });
    expect(parseAmount('1,5')).toEqual({ amount: 1.5, amount_max: null });
    expect(parseAmount('2-3')).toEqual({ amount: 2, amount_max: 3 });
    expect(parseAmount('2 to 3')).toEqual({ amount: 2, amount_max: 3 });
    expect(parseAmount('')).toEqual({ amount: null, amount_max: null });
    expect(parseAmount('a pinch')).toBeNull();
    expect(parseAmount('3-2')).toBeNull();
    expect(parseAmount('1/0')).toBeNull();
  });
  it('round-trips through the amount box', () => {
    for (const s of ['2', '½', '1½', '2¾', '2–3']) expect(amountText(parseAmount(s)! as Ingredient)).toBe(s);
  });
  it('labels an ingredient', () => {
    expect(ingredientLabel(ing(2, 'cups', 'white flour', { alt: '233 g' }))).toBe('2 cups (233 g) white flour');
    expect(ingredientLabel(ing(0.5, 'cup', 'butter', { prep: 'melted' }))).toBe('½ cup butter, melted');
    expect(ingredientLabel(ing(null, null, 'salt', { prep: 'to taste' }))).toBe('salt, to taste');
    expect(ingredientLabel(ing(2, null, 'garlic cloves', { amount_max: 3 }))).toBe('2–3 garlic cloves');
  });
});

describe('ingredient list from the steps', () => {
  it('combines the same item and adds the amounts', () => {
    const list = deriveIngredients(muffins);
    expect(list.map(t => t.label)).toEqual([
      '2 cups (233 g) white flour', '2 tsp baking powder', '½ tsp salt', '2 large eggs', '1 cup milk',
      '½ cup butter, melted', '1 cup sugar', '1 cup blueberries'
    ]);
    expect(list.find(t => t.item === 'sugar')!.uses).toEqual([{ step: 2, label: '½ cup sugar' }, { step: 4, label: '½ cup sugar' }]);
  });
  it("doesn't add up when one use has no amount", () => {
    const r = { ...muffins, steps: [
      { ...emptyStep(), text: 'a', ingredients: [ing(1, 'tsp', 'salt')] },
      { ...emptyStep(), text: 'b', ingredients: [ing(null, 'tsp', 'salt', { prep: 'to taste' })] }] };
    expect(deriveIngredients(r).map(t => t.label)).toEqual(['salt']);
  });
  it('keeps different units apart', () => {
    const r = { ...muffins, steps: [{ ...emptyStep(), text: 'a', ingredients: [ing(1, 'cup', 'flour'), ing(2, 'tbsp', 'flour')] }] };
    expect(deriveIngredients(r).map(t => t.label)).toEqual(['1 cup flour', '2 tbsp flour']);
  });
});

describe('the old app', () => {
  it('gets plain-text ingredients and steps', () => {
    const l = toLegacy(muffins);
    expect(l.steps[0]).toBe('Whisk together.');
    expect(l.ingredients).toContain('1 cup sugar');
  });
  it('notices edits made in the old app', () => {
    const l = toLegacy(muffins);
    const row = { title: muffins.title, ...l, structured_src: legacyFingerprint(muffins.title, l.ingredients, l.steps) };
    expect(isStale(row)).toBe(false);
    expect(isStale({ ...row, steps: [...l.steps.slice(0, 3), 'Bake 25 minutes.'] })).toBe(true);
    expect(isStale({ ...row, title: 'Muffins' })).toBe(true);
    expect(isStale({ ...row, structured_src: null })).toBe(true);
    expect(legacyFingerprint(' Muffins ', ['a'], ['b'])).toBe(legacyFingerprint('Muffins', ['a'], ['b']));
  });
  it('turns the old fields into text for conversion', () => {
    expect(legacyText('Pasta', ['400 g spaghetti'], ['Boil water.', 'Cook pasta.'])).toBe(
      '# Pasta\n\nIngredients:\n- 400 g spaghetti\n\nSteps:\n1. Boil water.\n2. Cook pasta.');
  });
});

describe('totals', () => {
  it('adds up time and counts bowls', () => {
    expect(recipeTotals(muffins)).toEqual({ active: 9, wait: 20, bowls: 2, oven: { temp: 375, unit: 'F' } });
  });
});

describe('validation', () => {
  it('accepts a good recipe unchanged', () => {
    const v = validateRecipe(muffins);
    expect(v.ok && v.recipe).toEqual(muffins);
  });
  it('cleans up loose values', () => {
    const v = validateRecipe({
      ...muffins, title: '  Muffins ', notes: '  ',
      steps: [{ ...muffins.steps[0], title: ' ', after: [1, 5, 0], equipment: ['bowl', ' bowl ', ''],
        ingredients: [{ ...ing(2, ' cups ', 'flour'), amount_max: 1 }], active_minutes: -3 }]
    });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const st = v.recipe.steps[0]!;
    expect([v.recipe.title, v.recipe.notes, st.title, st.after, st.equipment, st.ingredients[0]!.unit, st.ingredients[0]!.amount_max, st.active_minutes])
      .toEqual(['Muffins', null, null, [], ['bowl'], 'cups', null, null]);
    expect(v.warnings.length).toBe(1);
  });
  it('keeps "after" to earlier steps only', () => {
    const v = validateRecipe({ ...muffins, steps: muffins.steps.map((s, i) => i === 1 ? { ...s, after: [2, 3, 1] } : s) });
    expect(v.ok && v.recipe.steps[1]!.after).toEqual([1]);
  });
  it('rejects what it can’t save', () => {
    expect(validateRecipe(null).ok).toBe(false);
    expect(validateRecipe({ ...muffins, title: '' }).ok).toBe(false);
    expect(validateRecipe({ ...muffins, steps: [] }).ok).toBe(false);
    const bad = validateRecipe({ ...muffins, steps: [{ ...emptyStep(), text: 'x', ingredients: [ing(1, 'cup', ' ')] }] });
    expect(bad.ok ? [] : bad.errors).toEqual(['Step 1, ingredient 1 needs a name']);
  });
});

describe('schema for Claude', () => {
  it('uses only what structured outputs accept', () => {
    const banned = ['nullable', 'minimum', 'maximum', 'oneOf', 'not', 'multipleOf'];
    const walk = (o: unknown): void => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (o && typeof o === 'object') {
        const obj = o as Record<string, unknown>;
        for (const k of banned) expect(k in obj, `uses ${k}`).toBe(false);
        if (obj.type === 'object') {
          expect(obj.additionalProperties).toBe(false);
          expect(Object.keys(obj.properties as object).sort()).toEqual([...(obj.required as string[])].sort());
        }
        if ('anyOf' in obj) expect('type' in obj).toBe(false);
        Object.values(obj).forEach(walk);
      }
    };
    walk(RECIPE_JSON_SCHEMA);
  });
});

describe('editing steps', () => {
  const afters = (r: StructuredRecipe) => r.steps.map(s => s.after);
  const titles = (r: StructuredRecipe) => r.steps.map(s => s.title);
  it('moves a step and keeps its links', () => {
    // Combine (after 1, 2) and Bake (after 3); move Wet to the front
    const r = moveStep(muffins, 1, 0);
    expect(titles(r)).toEqual(['Wet ingredients', 'Dry ingredients', 'Combine', 'Bake']);
    expect(afters(r)).toEqual([[], [], [1, 2], [3]]);
  });
  it('drops links that would point forward', () => {
    const r = moveStep(muffins, 3, 0);          // Bake first: it can no longer come after Combine
    expect(titles(r)).toEqual(['Bake', 'Dry ingredients', 'Wet ingredients', 'Combine']);
    expect(afters(r)).toEqual([[], [], [], [2, 3]]);
  });
  it('removes a step and passes its links on', () => {
    const r = removeStep(muffins, 2);           // drop Combine: Bake now comes after Dry and Wet
    expect(titles(r)).toEqual(['Dry ingredients', 'Wet ingredients', 'Bake']);
    expect(afters(r)).toEqual([[], [], [1, 2]]);
    expect(muffins.steps.length).toBe(4);       // original untouched
  });
  it('moves an ingredient to another step', () => {
    const r = moveIngredient(muffins, 0, 2, 3);
    expect(r.steps[0]!.ingredients.map(g => g.item)).toEqual(['white flour', 'baking powder']);
    expect(r.steps[3]!.ingredients.map(g => g.item)).toEqual(['sugar', 'salt']);
  });
});

describe('starting from the old text', () => {
  it('parses ingredient lines', () => {
    const p = (l: string) => { const g = parseIngredientLine(l); return [g.amount, g.amount_max, g.unit, g.item, g.prep, g.alt]; };
    expect(p('2 cups (233 g) white flour, sifted')).toEqual([2, null, 'cups', 'white flour', 'sifted', '233 g']);
    expect(p('½ tsp salt')).toEqual([0.5, null, 'tsp', 'salt', null, null]);
    expect(p('1 1/2 cups milk')).toEqual([1.5, null, 'cups', 'milk', null, null]);
    expect(p('2-3 cloves garlic, minced')).toEqual([2, 3, 'cloves', 'garlic', 'minced', null]);
    expect(p('2 large eggs')).toEqual([2, null, null, 'large eggs', null, null]);
    expect(p('Salt and pepper, to taste')).toEqual([null, null, null, 'Salt and pepper', 'to taste', null]);
    expect(p('- 400 g spaghetti')).toEqual([400, null, 'g', 'spaghetti', null, null]);
    expect(p('1 large onion')).toEqual([1, null, null, 'large onion', null, null]);
  });
  it('builds a valid recipe from the old fields', () => {
    const r = fromLegacy('Pasta', ['400 g spaghetti', 'salt'], ['Boil water.', 'Cook pasta.']);
    expect(r.steps.map(s => s.ingredients.length)).toEqual([2, 0]);
    expect(validateRecipe(r).ok).toBe(true);
    expect(validateRecipe(fromLegacy('Toast', [], [])).ok).toBe(false);   // nothing to save yet
  });
});

import { chatPrompt, parseChatReply } from './chat';
describe('Claude.ai chat path', () => {
  const answer = { title: 'Toast', yield_amount: 2, yield_unit: 'slices', notes: null, to_confirm: [],
    steps: [{ title: null, text: 'Toast the bread.', ingredients: [{ amount: 2, amount_max: null, unit: null, item: 'bread slices', prep: null, alt: null }],
      equipment: ['toaster'], oven: null, active_minutes: 1, wait_minutes: 3, wait_unattended: true, after: [] }] };
  it('builds a prompt with the instructions and the recipe', () => {
    const p = chatPrompt({ kind: 'text', text: 'Toast bread' });
    expect(p).toContain('each step owns the ingredients');
    expect(p).toContain('Toast bread');
    expect(chatPrompt({ kind: 'url', url: 'https://x.test/r' })).toContain('https://x.test/r');
  });
  it('reads a fenced, a bare and a chatty answer', () => {
    const j = JSON.stringify(answer, null, 2);
    for (const reply of ['```json\n' + j + '\n```', j, 'Here it is:\n\n' + j + '\n\nEnjoy!']) {
      expect(parseChatReply(reply).recipe.steps[0]!.ingredients[0]!.item).toBe('bread slices');
    }
  });
  it('fills fields Claude left out and rejects junk', () => {
    expect(parseChatReply('{"title":"X","steps":[{"text":"Mix"}]}').recipe.steps[0]!.after).toEqual([]);
    expect(() => parseChatReply('Sorry, I can’t open that link.')).toThrow(/doesn’t look like/);
    expect(() => parseChatReply('```json\n{"title":"X","steps":[{"text":"Mi')).toThrow(/cut off/);
    expect(() => parseChatReply('{"title":"","steps":[]}')).toThrow(/usable/);
  });
});

import { cleanLinks, linkLabel, recipeLinks } from './model';
describe('recipe links', () => {
  it('reads old single links, lists, and classic-app edits', () => {
    expect(recipeLinks({ source_url: null })).toEqual([]);
    expect(recipeLinks({ source_url: 'https://a.com/', source_links: [] })).toEqual(['https://a.com/']);
    expect(recipeLinks({ source_url: 'https://a.com/', source_links: ['https://a.com/', 'https://youtu.be/x'] })).toEqual(['https://a.com/', 'https://youtu.be/x']);
    expect(recipeLinks({ source_url: 'https://new.com/', source_links: ['https://a.com/', 'https://youtu.be/x'] })).toEqual(['https://new.com/', 'https://youtu.be/x']);
  });
  it('cleans what was typed', () => {
    expect(cleanLinks([' https://a.com/r ', '', 'youtube.com/watch?v=1', 'https://a.com/r', 'not a link', 'javascript:alert(1)']))
      .toEqual({ links: ['https://a.com/r', 'https://youtube.com/watch?v=1'], invalid: ['not a link', 'javascript:alert(1)'] });
  });
  it('labels videos and pages', () => {
    expect(linkLabel('https://www.youtube.com/watch?v=1')).toEqual({ kind: 'video', site: 'youtube.com' });
    expect(linkLabel('https://youtu.be/1').kind).toBe('video');
    expect(linkLabel('https://www.seriouseats.com/x')).toEqual({ kind: 'page', site: 'seriouseats.com' });
  });
});
