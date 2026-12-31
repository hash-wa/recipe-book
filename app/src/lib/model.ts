// Working with structured recipes in the app: amounts, the derived ingredient
// list, and the plain-text version the old app reads.
import type { Ingredient, Step, StructuredRecipe } from '../../../supabase/functions/_shared/recipe-schema.ts';
export type { Ingredient, Step, StructuredRecipe };
export { validateRecipe } from '../../../supabase/functions/_shared/recipe-schema.ts';

// ── Amounts ──────────────────────────────────────────────────────────────────
const FRACTIONS: [number, string][] = [[1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞']];
const GLYPHS: Record<string, number> = Object.fromEntries(FRACTIONS.map(([v, g]) => [g, v]));

/** 1.5 → "1½", 0.333 → "⅓", 233 → "233", 2.25 → "2¼", 1.7 → "1.7" */
export function formatAmount(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  if (frac < 0.01) return String(whole);
  const hit = FRACTIONS.find(([v]) => Math.abs(frac - v) < 0.01);
  if (hit) return (whole ? String(whole) : '') + hit[1];
  return String(Math.round(n * 100) / 100);
}

/** One amount: "2", "1.5", "1,5", "½", "1½", "1 1/2", "3/4" → number, or null if not a number */
function parseOne(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  let m = t.match(/^(\d+)?\s*([⅛¼⅓⅜½⅝⅔¾⅞])$/);
  if (m) return (m[1] ? +m[1] : 0) + GLYPHS[m[2]!]!;
  m = t.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (m) return +m[3]! ? (m[1] ? +m[1] : 0) + +m[2]! / +m[3]! : null;
  return /^\d+(\.\d+)?$/.test(t) ? +t : null;
}

/** What the person typed in the amount box → { amount, amount_max }, or null when it isn't an amount */
export function parseAmount(s: string): { amount: number | null; amount_max: number | null } | null {
  const t = s.trim();
  if (!t) return { amount: null, amount_max: null };
  const range = t.split(/\s*(?:-|–|to)\s*/);
  if (range.length === 2) {
    const a = parseOne(range[0]!), b = parseOne(range[1]!);
    return a !== null && b !== null && b > a ? { amount: a, amount_max: b } : null;
  }
  const a = parseOne(t);
  return a === null ? null : { amount: a, amount_max: null };
}

export function amountText(g: Pick<Ingredient, 'amount' | 'amount_max'>): string {
  if (g.amount === null) return '';
  return g.amount_max !== null ? `${formatAmount(g.amount)}–${formatAmount(g.amount_max)}` : formatAmount(g.amount);
}

/** "2 cups (233 g) white flour, sifted" */
export function ingredientLabel(g: Ingredient): string {
  const lead = [amountText(g), g.unit].filter(Boolean).join(' ');
  return [lead, g.alt ? `(${g.alt})` : '', g.item].filter(Boolean).join(' ') + (g.prep ? `, ${g.prep}` : '');
}

// ── The ingredient list, built from the steps ────────────────────────────────
export interface IngredientTotal {
  item: string;
  unit: string | null;
  label: string;              // the line shown in the list: "1 cup (200 g) sugar"
  uses: { step: number; label: string }[];
}

const key = (g: Ingredient) => `${g.item.toLowerCase()}|${(g.unit ?? '').toLowerCase()}`;

/** One line per ingredient, in the order first used. The same item in the same unit is
 *  combined and its amounts added up ("½ cup sugar" in two steps → "1 cup sugar"). */
export function deriveIngredients(r: StructuredRecipe): IngredientTotal[] {
  const groups = new Map<string, { first: Ingredient; all: Ingredient[]; uses: IngredientTotal['uses'] }>();
  r.steps.forEach((st, s) => {
    for (const g of st.ingredients) {
      const k = key(g);
      const grp = groups.get(k) ?? { first: g, all: [], uses: [] };
      grp.all.push(g);
      grp.uses.push({ step: s + 1, label: ingredientLabel(g) });
      groups.set(k, grp);
    }
  });
  return [...groups.values()].map(({ first, all, uses }) => {
    if (all.length === 1) return { item: first.item, unit: first.unit, label: ingredientLabel(first), uses };
    const summable = all.every(g => g.amount !== null && g.amount_max === null);
    const prep = all.every(g => g.prep === first.prep) ? first.prep : null;
    const total: Ingredient = {
      amount: summable ? all.reduce((t, g) => t + g.amount!, 0) : null, amount_max: null,
      unit: summable ? first.unit : null, item: first.item, prep, alt: null
    };
    return { item: first.item, unit: first.unit, label: ingredientLabel(total) || first.item, uses };
  });
}

// ── The old app's plain-text fields ──────────────────────────────────────────
/** What the old single-page app reads: an ingredient list and one line per step */
export function toLegacy(r: StructuredRecipe): { ingredients: string[]; steps: string[] } {
  return {
    ingredients: deriveIngredients(r).map(t => t.label),
    steps: r.steps.map(st => st.text || st.ingredients.map(ingredientLabel).join(', '))
  };
}

/** Fingerprint of the plain-text fields (FNV-1a). Saved with the structured version as
 *  `structured_src`; when the row's text no longer matches it, someone edited the recipe
 *  in the old app after it was structured. */
export function legacyFingerprint(title: string, ingredients: string[], steps: string[]): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify([title.trim(), ingredients, steps])) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** True when the plain-text fields changed since the structured version was made from them */
export function isStale(row: { title: string; ingredients: string[]; steps: string[]; structured_src: string | null }): boolean {
  return row.structured_src !== legacyFingerprint(row.title, row.ingredients, row.steps);
}

/** The old fields as text, to send for conversion */
export function legacyText(title: string, ingredients: string[], steps: string[]): string {
  return [`# ${title}`, '', 'Ingredients:', ...ingredients.map(l => `- ${l}`), '', 'Steps:', ...steps.map((l, i) => `${i + 1}. ${l}`)].join('\n');
}

// ── Summaries ────────────────────────────────────────────────────────────────
export function recipeTotals(r: StructuredRecipe) {
  const active = r.steps.reduce((t, s) => t + (s.active_minutes ?? 0), 0);
  const wait = r.steps.reduce((t, s) => t + (s.wait_minutes ?? 0), 0);
  const bowls = new Set(r.steps.flatMap(s => s.equipment).filter(e => /\bbowls?\b/i.test(e)).map(e => e.toLowerCase())).size;
  const oven = r.steps.find(s => s.oven)?.oven ?? null;
  return { active, wait, bowls, oven };
}

export function fmtMinutes(min: number): string {
  if (min < 1) return '<1 min';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

export const emptyIngredient = (): Ingredient => ({ amount: null, amount_max: null, unit: null, item: '', prep: null, alt: null });
export const emptyStep = (): Step => ({ title: null, text: '', ingredients: [], equipment: [], oven: null, active_minutes: null, wait_minutes: null, wait_unattended: false, after: [] });

// ── Editing steps (keeps "after" pointing at the same steps) ─────────────────
const clone = <T>(x: T): T => structuredClone(x);

/** Moves step `from` to position `to` (0-based). Links that would point forward are dropped. */
export function moveStep(r: StructuredRecipe, from: number, to: number): StructuredRecipe {
  const out = clone(r);
  const order = out.steps.map((_, i) => i);
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved!);
  const newPos = new Map(order.map((old, pos) => [old + 1, pos + 1]));   // old 1-based number → new
  out.steps = order.map((old, pos) => {
    const st = out.steps[old]!;
    st.after = st.after.map(n => newPos.get(n)!).filter(n => n < pos + 1).sort((a, b) => a - b);
    return st;
  });
  return out;
}

/** Removes a step. Steps that came after it now come after whatever it came after. */
export function removeStep(r: StructuredRecipe, i: number): StructuredRecipe {
  const out = clone(r);
  const [gone] = out.steps.splice(i, 1);
  const n = i + 1;
  out.steps.forEach(st => {
    const after = st.after.flatMap(a => (a === n ? gone!.after : [a])).map(a => (a > n ? a - 1 : a));
    st.after = [...new Set(after)].sort((a, b) => a - b);
  });
  return out;
}

export function moveIngredient(r: StructuredRecipe, step: number, index: number, toStep: number): StructuredRecipe {
  const out = clone(r);
  const [g] = out.steps[step]!.ingredients.splice(index, 1);
  out.steps[toStep]!.ingredients.push(g!);
  return out;
}

// ── Without AI: a starting point from the old text ───────────────────────────
const UNITS = 'cups?|c|tablespoons?|tbsps?|tbs|tsps?|teaspoons?|t|g|grams?|kg|mg|ml|l|liters?|litres?|oz|ounces?|lbs?|pounds?|pinch(?:es)?|dash(?:es)?|cloves?|cans?|sticks?|slices?|packages?|bunch(?:es)?|sprigs?|handfuls?';
const LINE_RE = new RegExp(`^\\s*((?:\\d+\\s+)?\\d+\\s*/\\s*\\d+|\\d*[⅛¼⅓⅜½⅝⅔¾⅞]|\\d+(?:[.,]\\d+)?)(?:\\s*(?:-|–|to)\\s*((?:\\d+\\s+)?\\d+\\s*/\\s*\\d+|\\d*[⅛¼⅓⅜½⅝⅔¾⅞]|\\d+(?:[.,]\\d+)?))?\\s*(?:(${UNITS})\\.?\\b)?\\s*(.*)$`, 'i');

/** "2 cups (233 g) white flour, sifted" → structured ingredient (best effort) */
export function parseIngredientLine(line: string): Ingredient {
  const g = emptyIngredient();
  let rest = line.trim().replace(/^[-•*]\s*/, '');
  const m = rest.match(LINE_RE);
  if (m && m[1]) {
    const a = parseAmount(m[2] ? `${m[1]}-${m[2]}` : m[1]);
    if (a) { g.amount = a.amount; g.amount_max = a.amount_max; g.unit = m[3] ?? null; rest = m[4] ?? ''; }
  }
  const alt = rest.match(/^\(([^)]*)\)\s*/);
  if (alt) { g.alt = alt[1]!.trim() || null; rest = rest.slice(alt[0].length); }
  const comma = rest.indexOf(',');
  if (comma > 0) { g.prep = rest.slice(comma + 1).trim() || null; rest = rest.slice(0, comma); }
  g.item = rest.trim() || line.trim();
  return g;
}

/** One step per line of the old steps; every ingredient goes in step 1 for the cook to move */
export function fromLegacy(title: string, ingredients: string[], steps: string[]): StructuredRecipe {
  const lines = steps.length ? steps : [''];
  return {
    v: 2, title, yield_amount: null, yield_unit: null, notes: null,
    to_confirm: ingredients.length ? ['All ingredients are in step 1. Move each one to the step that uses it.'] : [],
    steps: lines.map((text, i) => ({ ...emptyStep(), text, ingredients: i === 0 ? ingredients.map(parseIngredientLine) : [] }))
  };
}

// ── Recipe links (a video, a write-up, …) ─────────────────────────────────────
// `source_links` holds them all; `source_url` (the classic app's single link) mirrors the first.

/** The links to show for a row. A classic-app edit only changes source_url, so a
 *  source_url that isn't in the list replaces the first link. */
export function recipeLinks(row: { source_url: string | null; source_links?: string[] | null }): string[] {
  const list = row.source_links ?? [];
  if (!list.length) return row.source_url ? [row.source_url] : [];
  if (row.source_url && !list.includes(row.source_url)) return [row.source_url, ...list.slice(1)];
  return list;
}

/** Trims, keeps only http(s) links, drops duplicates and blanks. */
export function cleanLinks(list: string[]): { links: string[]; invalid: string[] } {
  const links: string[] = [], invalid: string[] = [];
  for (const raw of list) {
    const s = raw.trim();
    if (!s) continue;
    let u: URL | null = null;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`); } catch { /* invalid */ }
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname.includes('.')) { invalid.push(s); continue; }
    if (!links.includes(u.href)) links.push(u.href);
  }
  return { links, invalid };
}

const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com|facebook\.com|fb\.watch)$/i;
/** "Video · youtube.com" or the site name, for showing a link. */
export function linkLabel(url: string): { kind: 'video' | 'page'; site: string } {
  let host = url;
  try { host = new URL(url).hostname; } catch { /* keep as is */ }
  host = host.replace(/^(www|m)\./i, '');
  return { kind: VIDEO_HOSTS.test(host) ? 'video' : 'page', site: host };
}
