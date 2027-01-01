// Showing a recipe in other units: "as written", metric or US.
// The recipe itself is never changed; this only affects what is shown.
import { formatAmount, type Ingredient, type Step, type StructuredRecipe } from './model';
import { scaleIngredient } from './cook';

export type Units = 'asis' | 'metric' | 'us';
type Kind = 'metric' | 'us' | 'other';

const US: Record<string, { base: 'ml' | 'g'; f: number }> = {
  cup: { base: 'ml', f: 240 }, c: { base: 'ml', f: 240 }, 'fl oz': { base: 'ml', f: 29.57 }, pint: { base: 'ml', f: 473 }, pt: { base: 'ml', f: 473 },
  quart: { base: 'ml', f: 946 }, qt: { base: 'ml', f: 946 }, gallon: { base: 'ml', f: 3785 }, gal: { base: 'ml', f: 3785 },
  oz: { base: 'g', f: 28.35 }, ounce: { base: 'g', f: 28.35 }, lb: { base: 'g', f: 453.6 }, pound: { base: 'g', f: 453.6 }
};
const METRIC: Record<string, { base: 'ml' | 'g'; f: number }> = {
  g: { base: 'g', f: 1 }, gram: { base: 'g', f: 1 }, gramme: { base: 'g', f: 1 }, kg: { base: 'g', f: 1000 }, kilogram: { base: 'g', f: 1000 },
  ml: { base: 'ml', f: 1 }, millilitre: { base: 'ml', f: 1 }, milliliter: { base: 'ml', f: 1 }, cl: { base: 'ml', f: 10 }, dl: { base: 'ml', f: 100 },
  l: { base: 'ml', f: 1000 }, litre: { base: 'ml', f: 1000 }, liter: { base: 'ml', f: 1000 }
};

/** "Cups" → "cup", "fl. oz." → "fl oz", "lbs" → "lb" */
function norm(u: string): string {
  let t = u.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  if (t === 'lbs') return 'lb';
  if (t.endsWith('s') && !['fl oz', 'oz'].includes(t)) t = t.slice(0, -1);
  if (t === 'fluid ounce' || t === 'fl ounce') return 'fl oz';
  return t;
}
function kindOf(u: string | null): Kind {
  if (!u) return 'other';
  const n = norm(u);
  return n in METRIC ? 'metric' : n in US ? 'us' : 'other';
}

const round = (n: number, step: number) => Math.max(step, Math.round(n / step) * step);
/** A measurable metric amount: 3 g, 45 g, 230 g, 1.2 kg */
function toMetric(n: number, base: 'ml' | 'g'): { amount: number; unit: string } {
  if (n >= 1000) return { amount: Math.round(n / 100) / 10, unit: base === 'g' ? 'kg' : 'l' };
  return { amount: n < 20 ? round(n, 1) : n < 200 ? round(n, 5) : round(n, 10), unit: base };
}
/** A measurable US amount: cups in quarters, spoons for little liquid, oz or lb for weight */
function toUS(n: number, base: 'ml' | 'g'): { amount: number; unit: string } {
  if (base === 'g') return n >= 454 ? { amount: round(n / 453.6, 0.25), unit: 'lb' } : { amount: round(n / 28.35, 0.5), unit: 'oz' };
  if (n < 45) return n < 15 ? { amount: round(n / 4.93, 0.25), unit: 'tsp' } : { amount: round(n / 14.8, 0.5), unit: 'tbsp' };
  return { amount: round(n / 240, 0.25), unit: n / 240 > 1 ? 'cups' : 'cup' };
}

/** "233 g" → { amount: 233, unit: 'g' } */
function parseMeasure(s: string): { amount: number; unit: string } | null {
  const m = s.trim().match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-Z. ]+)$/);
  return m ? { amount: +m[1]!.replace(',', '.'), unit: m[2]!.trim() } : null;
}

const written = (g: Ingredient) => [g.amount === null ? '' : g.amount_max !== null ? `${formatAmount(g.amount)}–${formatAmount(g.amount_max)}` : formatAmount(g.amount), g.unit].filter(Boolean).join(' ');

/** The ingredient in the chosen units. Uses the recipe's own other measure ("233 g") when it has one,
 *  since that's right for things like flour, where volume to weight depends on the ingredient. */
export function convertIngredient(g: Ingredient, to: Units): Ingredient {
  if (to === 'asis' || g.amount === null || kindOf(g.unit) !== (to === 'metric' ? 'us' : 'metric')) return g;
  const orig = written(g);
  const alt = g.alt ? parseMeasure(g.alt) : null;
  if (alt && kindOf(alt.unit) === to) {
    const k = alt.amount / g.amount;
    return { ...g, amount: alt.amount, amount_max: g.amount_max === null ? null : Math.round(g.amount_max * k), unit: alt.unit, alt: orig };
  }
  const table = to === 'metric' ? US : METRIC;
  const u = table[norm(g.unit!)]!;
  const conv = to === 'metric' ? toMetric : toUS;
  const lo = conv(g.amount * u.f, u.base);
  const hi = g.amount_max === null ? null : conv(g.amount_max * u.f, u.base);
  return { ...g, amount: lo.amount, amount_max: hi && hi.unit === lo.unit && hi.amount > lo.amount ? hi.amount : null, unit: lo.unit, alt: orig };
}

export function convertOven(o: Step['oven'], to: Units): Step['oven'] {
  if (!o || to === 'asis') return o;
  if (to === 'metric' && o.unit === 'F') return { temp: round((o.temp - 32) * 5 / 9, 5), unit: 'C' };
  if (to === 'us' && o.unit === 'C') return { temp: round(o.temp * 9 / 5 + 32, 25), unit: 'F' };
  return o;
}

/** The recipe as shown: scaled by k and in the chosen units. Only for display; never save it. */
export function viewRecipe(r: StructuredRecipe, k: number, to: Units): StructuredRecipe {
  if (k === 1 && to === 'asis') return r;
  return {
    ...r,
    yield_amount: r.yield_amount === null ? null : r.yield_amount * k,
    steps: r.steps.map(s => ({ ...s, oven: convertOven(s.oven, to), ingredients: s.ingredients.map(g => convertIngredient(scaleIngredient(g, k), to)) }))
  };
}

const KEY = 'rb-units';
export function loadUnits(): Units {
  const v = localStorage.getItem(KEY);
  return v === 'metric' || v === 'us' ? v : 'asis';
}
export function saveUnits(u: Units) { try { localStorage.setItem(KEY, u); } catch { /* not kept */ } }
