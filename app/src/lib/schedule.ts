// The scheduler: plans when each step runs so the food is ready as soon as possible.
//
// Model: one cook and one oven.
//  - A step takes its hands-on time, then its wait. The cook is busy during the hands-on time,
//    and during the wait too unless the wait is unattended (baking, chilling, rising).
//  - A step starts only after the steps in its `after` list are finished (hands-on + wait).
//  - Steps that use the oven at different temperatures can't overlap; at the same temperature they can.
// Method: serial schedule generation on a one-minute grid, longest remaining path first
// (a standard heuristic for this kind of problem; good, not always optimal).
// For several recipes the plan is built backwards from the end, so everything is ready together.
import type { Step, StructuredRecipe } from './model';

export interface PlannedStep {
  recipe: number;          // index into the recipes given
  step: number;            // step index within that recipe
  start: number;           // minutes from the start of cooking
  activeEnd: number;       // end of the hands-on part
  end: number;             // end of the wait (finished)
  estimated: boolean;      // the hands-on time wasn't given; a default was used
}
export interface BowlReuse { recipe: number; free: string; freeAfterStep: number; use: string; forStep: number }
export interface OvenChange { at: number; from: string; to: string }
export interface Plan {
  steps: PlannedStep[];    // in start order
  total: number;           // minutes until everything is finished
  sequential: number;      // minutes if every step ran one after another
  handsOn: number;
  bowls: { listed: number; atOnce: number; reuse: BowlReuse[] };
  ovenChanges: OvenChange[];
  readyAt: number[];       // when each recipe is finished, by recipe index
}

const DEFAULT_ACTIVE = 3;   // minutes, when a step gives no hands-on time
const ceil = (n: number) => Math.max(0, Math.ceil(n - 1e-9));

interface Task {
  recipe: number; step: number; a: number; w: number; d: number;
  attended: boolean; oven: string | null; deps: number[]; succs: number[]; estimated: boolean;
}

function tasksFor(recipes: StructuredRecipe[]): Task[] {
  const tasks: Task[] = [];
  recipes.forEach((r, ri) => {
    const base = tasks.length;
    r.steps.forEach((s: Step, si) => {
      const w = ceil(s.wait_minutes ?? 0);
      const a = s.active_minutes === null ? (w ? 1 : DEFAULT_ACTIVE) : ceil(s.active_minutes);
      tasks.push({
        recipe: ri, step: si, a, w, d: a + w, attended: w > 0 && !s.wait_unattended,
        oven: s.oven ? `${s.oven.temp}°${s.oven.unit}` : null,
        deps: s.after.filter(n => n >= 1 && n <= si).map(n => base + n - 1), succs: [], estimated: s.active_minutes === null
      });
    });
  });
  tasks.forEach((t, i) => t.deps.forEach(d => tasks[d]!.succs.push(i)));
  return tasks;
}

/** Serial schedule generation. `reverse` plans from the end (deps and succs swapped, hands-on at the end). */
function place(tasks: Task[], reverse: boolean): number[] {
  const before = (t: Task) => (reverse ? t.succs : t.deps);
  const afterOf = (t: Task) => (reverse ? t.deps : t.succs);
  const prio = new Array<number>(tasks.length).fill(-1);
  const cp = (i: number): number => {
    if (prio[i]! >= 0) return prio[i]!;
    const t = tasks[i]!;
    return (prio[i] = t.d + Math.max(0, ...afterOf(t).map(cp)));
  };
  tasks.forEach((_, i) => cp(i));

  const H = tasks.reduce((s, t) => s + t.d, 0) + 1;
  const cook = new Uint8Array(H + 1);
  const oven: (string | null)[] = new Array(H + 1).fill(null);
  const start = new Array<number>(tasks.length).fill(-1);
  const cookWindow = (t: Task): [number, number] =>
    t.attended ? [0, t.d] : reverse ? [t.w, t.d] : [0, t.a];

  for (let n = 0; n < tasks.length; n++) {
    let pick = -1;
    tasks.forEach((t, i) => {
      if (start[i]! >= 0 || before(t).some(j => start[j]! < 0)) return;
      if (pick < 0 || prio[i]! > prio[pick]!) pick = i;
    });
    const t = tasks[pick]!;
    const [c0, c1] = cookWindow(t);
    let s = Math.max(0, ...before(t).map(j => start[j]! + tasks[j]!.d));
    const fits = (s: number) => {
      for (let m = s + c0; m < s + c1; m++) if (cook[m]) return false;
      if (t.oven) for (let m = s; m < s + t.d; m++) if (oven[m] !== null && oven[m] !== t.oven) return false;
      return true;
    };
    while (!fits(s)) s++;
    for (let m = s + c0; m < s + c1; m++) cook[m] = 1;
    if (t.oven) for (let m = s; m < s + t.d; m++) oven[m] = t.oven;
    start[pick] = s;
  }
  if (!reverse) return start;
  const T = Math.max(0, ...tasks.map((t, i) => start[i]! + t.d));
  return tasks.map((t, i) => T - start[i]! - t.d);       // mirror back to forward time
}

// ── Bowls ────────────────────────────────────────────────────────────────────
// A bowl holds its contents from the first step that uses it until the step that moves them
// on (a later step that depends on its last use and doesn't use it), else until the end.
function bowls(recipes: StructuredRecipe[], tasks: Task[], start: number[], total: number): Plan['bowls'] {
  interface Life { recipe: number; name: string; from: number; to: number; firstStep: number; lastStep: number }
  const lives: Life[] = [];
  recipes.forEach((r, ri) => {
    const idx = (si: number) => tasks.findIndex(t => t.recipe === ri && t.step === si);
    const names = new Map<string, string>();
    r.steps.forEach(s => s.equipment.forEach(e => { if (/\bbowls?\b/i.test(e) && !names.has(e.toLowerCase())) names.set(e.toLowerCase(), e); }));
    for (const [key, name] of names) {
      const using = r.steps.map((s, si) => (s.equipment.some(e => e.toLowerCase() === key) ? si : -1)).filter(si => si >= 0);
      const first = using[0]!, last = using[using.length - 1]!;
      const movers = r.steps.map((s, si) => si).filter(si => r.steps[si]!.after.includes(last + 1) && !using.includes(si));
      const ti = idx(first), tl = idx(last);
      const to = movers.length
        ? Math.min(...movers.map(si => { const k = idx(si); return start[k]! + tasks[k]!.a; }))
        : total;
      lives.push({ recipe: ri, name, from: start[ti]!, to: Math.max(to, start[tl]! + tasks[tl]!.a), firstStep: first, lastStep: last });
    }
  });
  // most at once: sweep over the lifetimes
  const events = lives.flatMap(l => [[l.from, 1], [l.to, -1]] as [number, number][]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let now = 0, atOnce = 0;
  for (const [, d] of events) atOnce = Math.max(atOnce, (now += d));
  // reuse: walk lifetimes in order of start; a bowl that's free by then can be washed and used instead
  const reuse: BowlReuse[] = [];
  const free: Life[] = [];
  const busy: Life[] = [];
  for (const l of [...lives].sort((x, y) => x.from - y.from)) {
    for (let i = busy.length - 1; i >= 0; i--) if (busy[i]!.to <= l.from) free.push(...busy.splice(i, 1));
    const f = free.findIndex(b => b.recipe === l.recipe);
    if (f >= 0) {
      const b = free.splice(f, 1)[0]!;
      reuse.push({ recipe: l.recipe, free: b.name, freeAfterStep: b.lastStep, use: l.name, forStep: l.firstStep });
    }
    busy.push(l);
  }
  return { listed: lives.length, atOnce, reuse };
}

function ovenChanges(tasks: Task[], start: number[]): OvenChange[] {
  const uses = tasks.map((t, i) => ({ t, s: start[i]! })).filter(x => x.t.oven).sort((a, b) => a.s - b.s);
  const out: OvenChange[] = [];
  for (let i = 1; i < uses.length; i++) {
    if (uses[i]!.t.oven !== uses[i - 1]!.t.oven) out.push({ at: uses[i]!.s, from: uses[i - 1]!.t.oven!, to: uses[i]!.t.oven! });
  }
  return out;
}

// ── Sharing the oven between recipes ─────────────────────────────────────────
// Once a recipe preheats, the oven stays at its temperature until its last oven step is done, so
// another recipe at a different temperature can't slip in between. Recipes are grouped by oven
// temperature (same temperature can share); each order of the groups is tried and the fastest kept.
function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map(p => [x, ...p]));
}

function ovenGroupOrders(recipes: StructuredRecipe[]): string[][] {
  const temps = [...new Set(recipes.map(r => r.steps.find(s => s.oven)?.oven).filter(o => !!o).map(o => `${o!.temp}°${o!.unit}`))];
  return temps.length > 5 ? [temps] : permutations(temps);
}

function sequenceOven(recipes: StructuredRecipe[], tasks: Task[], order: string[]) {
  const group = (ri: number) => { const o = recipes[ri]!.steps.find(s => s.oven)?.oven; return o ? order.indexOf(`${o.temp}°${o.unit}`) : -1; };
  const ovenTasks = tasks.map((t, i) => ({ t, i, g: group(t.recipe) })).filter(x => x.t.oven && x.g >= 0);
  for (const a of ovenTasks) for (const b of ovenTasks) {
    if (a.g < b.g && !b.t.deps.includes(a.i)) { b.t.deps.push(a.i); a.t.succs.push(b.i); }
  }
}

/** Plans one recipe (as soon as possible) or several (finishing together). */
export function planRecipes(recipes: StructuredRecipe[]): Plan {
  if (recipes.length > 1) {
    let best: Plan | null = null;
    for (const order of ovenGroupOrders(recipes)) {
      const p = planWith(recipes, order);
      if (!best || p.total < best.total) best = p;
    }
    return best ?? planWith(recipes, []);
  }
  return planWith(recipes, []);
}

function planWith(recipes: StructuredRecipe[], ovenOrder: string[]): Plan {
  const tasks = tasksFor(recipes);
  if (!tasks.length) return { steps: [], total: 0, sequential: 0, handsOn: 0, bowls: { listed: 0, atOnce: 0, reuse: [] }, ovenChanges: [], readyAt: recipes.map(() => 0) };
  if (ovenOrder.length > 1) sequenceOven(recipes, tasks, ovenOrder);
  let start = place(tasks, recipes.length > 1);
  const shift = Math.min(...start);
  start = start.map(s => s - shift);
  const total = Math.max(...tasks.map((t, i) => start[i]! + t.d));
  const steps = tasks
    .map((t, i): PlannedStep => ({ recipe: t.recipe, step: t.step, start: start[i]!, activeEnd: start[i]! + t.a, end: start[i]! + t.d, estimated: t.estimated }))
    .sort((a, b) => a.start - b.start || a.recipe - b.recipe || a.step - b.step);
  return {
    steps, total,
    sequential: tasks.reduce((s, t) => s + t.d, 0),
    handsOn: tasks.reduce((s, t) => s + (t.attended ? t.d : t.a), 0),
    bowls: bowls(recipes, tasks, start, total),
    ovenChanges: ovenChanges(tasks, start),
    readyAt: recipes.map((_, ri) => Math.max(0, ...steps.filter(s => s.recipe === ri).map(s => s.end)))
  };
}

export const planRecipe = (r: StructuredRecipe) => planRecipes([r]);

/** Step indexes of one recipe in the order the plan starts them (for cook mode). */
export const planOrder = (plan: Plan, recipe = 0) => plan.steps.filter(p => p.recipe === recipe).map(p => p.step);

/** "0:05", "1:20" — minutes from the start */
export const clock = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')}`;

/** Wall-clock time for a plan minute, given when the food should be ready: "6:45 PM" */
export function wallTime(min: number, readyAt: Date, total: number): string {
  return new Date(readyAt.getTime() - (total - min) * 60_000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
