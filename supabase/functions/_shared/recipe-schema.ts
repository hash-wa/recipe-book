// The structured recipe: one source of truth for the Edge Function (which asks
// Claude to produce it) and the app (which edits, validates and saves it).
// Plain TypeScript with no imports, so both Deno and Vite can load it.
//
// The core idea: steps own their ingredients. The recipe's ingredient list is
// derived from the steps, so an ingredient can't be missing from a step.

export interface Ingredient {
  amount: number | null;      // 2, 0.5 (½), null for "salt to taste"
  amount_max: number | null;  // upper end of a range: "2-3 cloves" → amount 2, amount_max 3
  unit: string | null;        // "cup", "tsp", "g", null for "2 eggs"
  item: string;               // "white flour"
  prep: string | null;        // "melted", "finely chopped"
  alt: string | null;         // the amount in other units, as written: "233 g"
}

export interface Step {
  title: string | null;       // "Dry ingredients"
  text: string;               // what to do, in the recipe's words
  ingredients: Ingredient[];  // what goes in during this step, with the amount used here
  equipment: string[];        // "medium bowl", "muffin tin"
  oven: { temp: number; unit: 'F' | 'C' } | null;
  active_minutes: number | null;  // hands-on time
  wait_minutes: number | null;    // waiting time (baking, resting, simmering)
  wait_unattended: boolean;       // the wait needs no watching (preheating, chilling), so later steps can run during it
  after: number[];            // step numbers (1-based) that must be finished first; [] = can start any time
}

export interface StructuredRecipe {
  v: 2;
  title: string;
  yield_amount: number | null;  // 12
  yield_unit: string | null;    // "muffins"
  notes: string | null;         // tips, storage, variations: anything that isn't a step
  steps: Step[];
  to_confirm: string[];         // things the conversion wasn't sure about, for the person to check
}

// Nullable fields: a type list for plain values; anyOf for the one nullable object
// (structured outputs reject OpenAPI's `nullable` and numeric limits like `minimum`).
const orNull = (type: 'string' | 'number') => ({ type: [type, 'null'] });

// JSON Schema for Claude's structured output. Strict: every property required,
// no extra properties, null where a value can be missing.
export const RECIPE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['v', 'title', 'yield_amount', 'yield_unit', 'notes', 'steps', 'to_confirm'],
  properties: {
    v: { type: 'integer', enum: [2] },
    title: { type: 'string' },
    yield_amount: orNull('number'),
    yield_unit: orNull('string'),
    notes: orNull('string'),
    to_confirm: { type: 'array', items: { type: 'string' } },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'text', 'ingredients', 'equipment', 'oven', 'active_minutes', 'wait_minutes', 'wait_unattended', 'after'],
        properties: {
          title: orNull('string'),
          text: { type: 'string' },
          ingredients: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['amount', 'amount_max', 'unit', 'item', 'prep', 'alt'],
              properties: {
                amount: orNull('number'),
                amount_max: orNull('number'),
                unit: orNull('string'),
                item: { type: 'string' },
                prep: orNull('string'),
                alt: orNull('string')
              }
            }
          },
          equipment: { type: 'array', items: { type: 'string' } },
          oven: {
            anyOf: [
              {
                type: 'object',
                additionalProperties: false,
                required: ['temp', 'unit'],
                properties: { temp: { type: 'number' }, unit: { type: 'string', enum: ['F', 'C'] } }
              },
              { type: 'null' }
            ]
          },
          active_minutes: orNull('number'),
          wait_minutes: orNull('number'),
          wait_unattended: { type: 'boolean' },
          after: { type: 'array', items: { type: 'integer' } }
        }
      }
    }
  }
} as const;

// ── Validation ───────────────────────────────────────────────────────────────
// Checks a value is a StructuredRecipe and returns a cleaned copy: strings
// trimmed, blanks turned to null, bad numbers dropped, "after" limited to
// earlier steps. Used on Claude's output, on what the editor saves, and on
// what comes back from the database.

export type ValidationResult =
  | { ok: true; recipe: StructuredRecipe; warnings: string[] }
  | { ok: false; errors: string[] };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): string | null => {
  if (typeof x !== 'string') return null;
  const t = x.trim().replace(/\s+/g, ' ');
  return t ? t : null;
};
const num = (x: unknown, max = 1e6): number | null =>
  typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? x : null;
const MAX_STEPS = 80, MAX_INGS_PER_STEP = 60, MAX_TEXT = 4000;

export function validateRecipe(x: unknown): ValidationResult {
  const errors: string[] = [], warnings: string[] = [];
  if (!isObj(x)) return { ok: false, errors: ['Not a recipe object'] };
  const title = str(x.title);
  if (!title) errors.push('The recipe needs a title');
  if (!Array.isArray(x.steps)) return { ok: false, errors: [...errors, 'The recipe has no steps list'] };
  if (x.steps.length > MAX_STEPS) errors.push(`Too many steps (${x.steps.length}, at most ${MAX_STEPS})`);

  const steps: Step[] = [];
  x.steps.slice(0, MAX_STEPS).forEach((s, i) => {
    const n = i + 1;
    if (!isObj(s)) { errors.push(`Step ${n} isn't valid`); return; }
    const text = str(s.text);
    const ingredients: Ingredient[] = [];
    const rawIngs = Array.isArray(s.ingredients) ? s.ingredients.slice(0, MAX_INGS_PER_STEP) : [];
    rawIngs.forEach((g, k) => {
      if (!isObj(g)) { errors.push(`Step ${n}, ingredient ${k + 1} isn't valid`); return; }
      const item = str(g.item);
      if (!item) { errors.push(`Step ${n}, ingredient ${k + 1} needs a name`); return; }
      let amount = num(g.amount), amount_max = num(g.amount_max);
      if (amount_max !== null && (amount === null || amount_max <= amount)) amount_max = null;
      ingredients.push({ amount, amount_max, unit: str(g.unit), item, prep: str(g.prep), alt: str(g.alt) });
    });
    if (!text && !ingredients.length) { errors.push(`Step ${n} is empty`); return; }
    const after = Array.isArray(s.after)
      ? [...new Set(s.after.filter((a): a is number => Number.isInteger(a) && a >= 1 && a < n))].sort((a, b) => a - b)
      : [];
    if (Array.isArray(s.after) && after.length !== s.after.length) warnings.push(`Step ${n}: removed "after" references that weren't earlier steps`);
    let oven: Step['oven'] = null;
    if (isObj(s.oven)) {
      const temp = num(s.oven.temp, 700), unit = s.oven.unit === 'C' ? 'C' : s.oven.unit === 'F' ? 'F' : null;
      if (temp !== null && unit) oven = { temp, unit };
    }
    steps.push({
      title: str(s.title),
      text: (text ?? '').slice(0, MAX_TEXT),
      ingredients,
      equipment: Array.isArray(s.equipment) ? [...new Set(s.equipment.map(str).filter((e): e is string => !!e))] : [],
      oven,
      active_minutes: num(s.active_minutes, 24 * 60),
      wait_minutes: num(s.wait_minutes, 7 * 24 * 60),
      wait_unattended: s.wait_unattended === true,
      after
    });
  });
  if (!steps.length && !errors.length) errors.push('The recipe needs at least one step');
  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    warnings,
    recipe: {
      v: 2,
      title: title!,
      yield_amount: num(x.yield_amount),
      yield_unit: str(x.yield_unit),
      notes: typeof x.notes === 'string' && x.notes.trim() ? x.notes.trim().slice(0, MAX_TEXT) : null,
      steps,
      to_confirm: Array.isArray(x.to_confirm) ? x.to_confirm.map(str).filter((t): t is string => !!t).slice(0, 20) : []
    }
  };
}
