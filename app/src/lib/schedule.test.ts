import { describe, expect, it } from 'vitest';
import { clock, planOrder, planRecipe, planRecipes } from './schedule';
import type { Step, StructuredRecipe } from './model';

const step = (title: string, after: number[], extra: Partial<Step> = {}): Step =>
  ({ title, text: title, ingredients: [], equipment: [], oven: null, active_minutes: 2, wait_minutes: null, wait_unattended: false, after, ...extra });
const recipe = (title: string, steps: Step[]): StructuredRecipe => ({ v: 2, title, yield_amount: null, yield_unit: null, notes: null, to_confirm: [], steps });

const MUFFINS = recipe('Muffins', [
  step('Preheat', [], { oven: { temp: 375, unit: 'F' }, wait_minutes: 15, wait_unattended: true }),
  step('Dry', [], { equipment: ['medium bowl'] }),
  step('Wet', [], { equipment: ['large bowl'] }),
  step('Combine', [2, 3], { equipment: ['Large bowl'] }),
  step('Bake', [1, 4], { wait_minutes: 20, wait_unattended: true, oven: { temp: 375, unit: 'F' }, equipment: ['muffin tin'] })
]);
const at = (p: ReturnType<typeof planRecipe>, recipe: number, step: number) => p.steps.find(s => s.recipe === recipe && s.step === step)!;

describe('scheduler', () => {
  it('overlaps prep with the preheat and waits for the oven', () => {
    const p = planRecipe(MUFFINS);
    expect(planOrder(p)).toEqual([0, 1, 2, 3, 4]);
    expect(at(p, 0, 0).start).toBe(0);
    expect(at(p, 0, 1).start).toBe(2);            // dry ingredients while the oven heats
    expect(at(p, 0, 4).start).toBe(17);           // bake once preheated
    expect(p.total).toBe(39);
    expect(p.sequential).toBe(45);
    expect(p.handsOn).toBe(10);
  });

  it('never has the cook doing two hands-on things at once', () => {
    const p = planRecipe(MUFFINS);
    const busy = p.steps.map(s => [s.start, s.activeEnd] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < busy.length; i++) expect(busy[i]![0]).toBeGreaterThanOrEqual(busy[i - 1]![1]);
  });

  it('keeps the cook busy through a wait that needs watching', () => {
    const p = planRecipe(recipe('Caramel', [
      step('Melt sugar', [], { wait_minutes: 10, wait_unattended: false }),
      step('Chop nuts', [])
    ]));
    expect(at(p, 0, 1).start).toBeGreaterThanOrEqual(12);
  });

  it('counts bowls held at once, and suggests reusing a free one', () => {
    expect(planRecipe(MUFFINS).bowls).toEqual({ listed: 2, atOnce: 2, reuse: [] });
    const p = planRecipe(recipe('Cake', [
      step('Cream', [], { equipment: ['medium bowl'] }),
      step('Into tin', [1], { equipment: ['cake tin'], wait_minutes: 30, wait_unattended: true }),
      step('Glaze', [], { equipment: ['small bowl'] }),
      step('Finish', [2, 3], { equipment: ['cake tin'] })
    ]));
    // the medium bowl is emptied into the tin in step 2; the glaze is made later
    expect(p.bowls.listed).toBe(2);
    expect(p.bowls.atOnce).toBe(1);
    expect(p.bowls.reuse).toEqual([{ recipe: 0, free: 'medium bowl', freeAfterStep: 0, use: 'small bowl', forStep: 2 }]);
  });

  it('plans several recipes to finish together, without oven clashes', () => {
    const roast = recipe('Roast', [step('Roast', [], { oven: { temp: 425, unit: 'F' }, wait_minutes: 40, wait_unattended: true })]);
    const salad = recipe('Salad', [step('Chop', [], { active_minutes: 5 }), step('Dress', [1], { active_minutes: 1 })]);
    const p = planRecipes([roast, salad]);
    expect(at(p, 0, 0).end).toBe(p.total);
    expect(at(p, 1, 1).end).toBe(p.total);        // the salad is ready when the roast is
    const both = planRecipes([MUFFINS, roast]);
    expect(both.ovenChanges.length).toBeGreaterThan(0);
    const ovenUse = both.steps.filter(s => (s.recipe === 1) || [0, 4].includes(s.step) && s.recipe === 0);
    const roastS = at(both, 1, 0);
    for (const s of ovenUse.filter(s => s.recipe === 0)) expect(s.end <= roastS.start || s.start >= roastS.end).toBe(true);
  });

  it('handles missing times and empty recipes', () => {
    const p = planRecipe(recipe('X', [step('A', [], { active_minutes: null }), step('B', [1], { active_minutes: null, wait_minutes: 5 })]));
    expect(p.steps.every(s => s.estimated)).toBe(true);
    expect(p.total).toBe(3 + 1 + 5);
    expect(planRecipes([]).total).toBe(0);
    expect(clock(65)).toBe('1:05');
  });
});

describe('sharing the oven', () => {
  const ROAST = recipe('Roast veg', [
    step('Preheat', [], { oven: { temp: 425, unit: 'F' }, active_minutes: 1, wait_minutes: 15, wait_unattended: true }),
    step('Chop', [], { active_minutes: 8 }),
    step('Season', [2], { equipment: ['large bowl'] }),
    step('Roast', [1, 3], { oven: { temp: 425, unit: 'F' }, wait_minutes: 35, wait_unattended: true })
  ]);
  it('holds the oven at one temperature from preheat to the last bake', () => {
    const p = planRecipes([MUFFINS, ROAST]);
    expect(p.ovenChanges).toHaveLength(1);
    const window = (ri: number, first: number, last: number) => [at(p, ri, first).start, at(p, ri, last).end] as const;
    const m = window(0, 0, 4), r = window(1, 0, 3);
    expect(m[1] <= r[0] || r[1] <= m[0]).toBe(true);
    // one oven at two temperatures: about the two oven times back to back, not much more
    expect(p.total).toBeLessThanOrEqual((m[1] - m[0]) + (r[1] - r[0]) + 3);
    expect(p.readyAt).toHaveLength(2);
  });
  it('lets recipes at the same temperature share the oven', () => {
    const p = planRecipes([MUFFINS, recipe('Cookies', [
      step('Preheat', [], { oven: { temp: 375, unit: 'F' }, wait_minutes: 15, wait_unattended: true }),
      step('Bake', [1], { oven: { temp: 375, unit: 'F' }, wait_minutes: 10, wait_unattended: true })
    ])]);
    expect(p.ovenChanges).toHaveLength(0);
    expect(p.total).toBeLessThan(45);
  });
});
