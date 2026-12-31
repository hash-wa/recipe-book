// Cook mode: the logic behind the step-by-step screen (no Svelte here, so it's testable).
// Progress is kept per recipe in localStorage, so a reload or a locked phone loses nothing.
import { formatAmount, ingredientLabel, legacyFingerprint, type Ingredient, type StructuredRecipe } from './model';

export interface Timer { step: number; endsAt: number; minutes: number }
export interface CookProgress {
  v: 1;
  fp: string;              // which version of the recipe this progress belongs to
  scale: number;
  current: number;         // -1 = "Before you start", steps.length = finished, else a step index
  checked: string[];       // "<step>:<ingredient>" ticked off
  done: number[];          // finished step indexes
  timers: Timer[];
  startedAt: number | null;
}

export type StepStatus = 'done' | 'waiting' | 'ready' | 'blocked';

export const recipeFingerprint = (r: StructuredRecipe) => legacyFingerprint(r.title, [], [JSON.stringify(r.steps)]);

export function newProgress(r: StructuredRecipe): CookProgress {
  return { v: 1, fp: recipeFingerprint(r), scale: 1, current: -1, checked: [], done: [], timers: [], startedAt: null };
}

// ── Saving progress ──────────────────────────────────────────────────────────
const key = (id: string) => `cook:${id}`;

/** Saved progress for this recipe, or a fresh start if there is none or the recipe changed since. */
export function loadProgress(id: string, r: StructuredRecipe, store: Pick<Storage, 'getItem'> = localStorage): CookProgress {
  try {
    const p = JSON.parse(store.getItem(key(id)) ?? 'null') as CookProgress | null;
    if (p && p.v === 1 && p.fp === recipeFingerprint(r)) return p;
  } catch { /* corrupt: start again */ }
  return newProgress(r);
}
export function saveProgress(id: string, p: CookProgress, store: Pick<Storage, 'setItem'> = localStorage) {
  try { store.setItem(key(id), JSON.stringify(p)); } catch { /* private mode or full: progress just isn't kept */ }
}
export function clearProgress(id: string, store: Pick<Storage, 'removeItem'> = localStorage) {
  try { store.removeItem(key(id)); } catch { /* ignore */ }
}
export function hasProgress(id: string, r: StructuredRecipe, store: Pick<Storage, 'getItem'> = localStorage): boolean {
  const p = loadProgress(id, r, store);
  return p.startedAt !== null && p.current < r.steps.length;
}

// ── Scaling ──────────────────────────────────────────────────────────────────
export const SCALES = [0.5, 1, 1.5, 2, 3] as const;

/** Rounds to what a cook can measure: fractions for small amounts, whole numbers for big ones. */
function nice(n: number): number {
  if (n >= 20) return Math.round(n);
  if (n >= 5) return Math.round(n * 2) / 2;
  const eighths = Math.round(n * 8) / 8, thirds = Math.round(n * 3) / 3;
  return Math.abs(thirds - n) < Math.abs(eighths - n) ? thirds : eighths;
}

/** Multiplies the numbers in a measure written as text: "233 g" × 2 → "466 g". */
export function scaleText(s: string, k: number): string {
  if (k === 1) return s;
  return s.replace(/\d+(?:[.,]\d+)?/g, m => formatAmount(nice(+m.replace(',', '.') * k)));
}

export function scaleIngredient(g: Ingredient, k: number): Ingredient {
  if (k === 1) return g;
  return {
    ...g,
    amount: g.amount === null ? null : nice(g.amount * k),
    amount_max: g.amount_max === null ? null : nice(g.amount_max * k),
    alt: g.alt ? scaleText(g.alt, k) : null
  };
}
export const scaledLabel = (g: Ingredient, k: number) => ingredientLabel(scaleIngredient(g, k));

// ── Which steps can run ──────────────────────────────────────────────────────
export function stepStatus(r: StructuredRecipe, p: CookProgress, i: number): StepStatus {
  if (p.done.includes(i)) return 'done';
  if (p.timers.some(t => t.step === i)) return 'waiting';
  return r.steps[i]!.after.every(n => p.done.includes(n - 1)) ? 'ready' : 'blocked';
}

/** Steps that could be started now, other than `except`; in plan order when one is given. */
export function readySteps(r: StructuredRecipe, p: CookProgress, except = -1, order?: number[]): number[] {
  const ready = r.steps.map((_, i) => i).filter(i => i !== except && stepStatus(r, p, i) === 'ready');
  return order ? ready.sort((a, b) => order.indexOf(a) - order.indexOf(b)) : ready;
}

/** Where to go after leaving step `from`. With a plan order: the ready step the plan starts first.
 *  Without: the next ready step after it, else the first ready one.
 *  -2 when only waits are left, steps.length when finished. */
export function nextStep(r: StructuredRecipe, p: CookProgress, from: number, order?: number[]): number {
  const ready = readySteps(r, p, from, order);
  const after = order ? ready[0] : ready.find(i => i > from);
  if (after !== undefined) return after;
  if (ready.length) return ready[0]!;
  if (p.timers.length || r.steps.some((_, i) => stepStatus(r, p, i) === 'waiting')) return -2;
  return r.steps.length;
}

/** Marks a step finished (its ingredients ticked, its timer gone) and picks the next one. */
export function finishStep(r: StructuredRecipe, p: CookProgress, i: number, order?: number[]): CookProgress {
  const done = p.done.includes(i) ? p.done : [...p.done, i];
  const checked = [...new Set([...p.checked, ...r.steps[i]!.ingredients.map((_, k) => `${i}:${k}`)])];
  const q: CookProgress = { ...p, done, checked, timers: p.timers.filter(t => t.step !== i) };
  return { ...q, current: p.current === i ? nextStep(r, q, i, order) : p.current };
}

export function startTimer(p: CookProgress, step: number, minutes: number, now = Date.now()): CookProgress {
  return { ...p, timers: [...p.timers.filter(t => t.step !== step), { step, minutes, endsAt: now + minutes * 60_000 }] };
}
export function addTime(p: CookProgress, step: number, minutes: number, now = Date.now()): CookProgress {
  return { ...p, timers: p.timers.map(t => t.step === step ? { ...t, endsAt: Math.max(t.endsAt, now) + minutes * 60_000 } : t) };
}

/** "12:05", "1:02:05", or "0:00" once it's over */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** Everything to get out before starting: equipment (each once) and the ingredients, scaled. */
export function gatherList(r: StructuredRecipe) {
  const seen = new Map<string, string>();
  for (const s of r.steps) for (const e of s.equipment) if (!seen.has(e.toLowerCase())) seen.set(e.toLowerCase(), e);
  return { equipment: [...seen.values()], oven: r.steps.find(s => s.oven)?.oven ?? null };
}
