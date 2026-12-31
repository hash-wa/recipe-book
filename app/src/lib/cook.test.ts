import { describe, expect, it } from 'vitest';
import { addTime, countdown, finishStep, gatherList, loadProgress, newProgress, nextStep, readySteps, saveProgress, scaledLabel, scaleText, startTimer, stepStatus } from './cook';
import type { Ingredient, Step, StructuredRecipe } from './model';

const ing = (amount: number | null, unit: string | null, item: string, alt: string | null = null): Ingredient => ({ amount, amount_max: null, unit, item, prep: null, alt });
const step = (title: string, after: number[], extra: Partial<Step> = {}): Step =>
  ({ title, text: title, ingredients: [], equipment: [], oven: null, active_minutes: 2, wait_minutes: null, wait_unattended: false, after, ...extra });
// 1 Preheat (wait 15, unattended)  2 Dry  3 Wet  4 Combine (after 2,3)  5 Bake (after 1,4, wait 20)
const R: StructuredRecipe = { v: 2, title: 'Muffins', yield_amount: 12, yield_unit: 'muffins', notes: null, to_confirm: [], steps: [
  step('Preheat', [], { oven: { temp: 375, unit: 'F' }, wait_minutes: 15, wait_unattended: true, equipment: ['oven'] }),
  step('Dry', [], { ingredients: [ing(2, 'cups', 'flour', '233 g'), ing(0.5, 'tsp', 'salt')], equipment: ['medium bowl'] }),
  step('Wet', [], { ingredients: [ing(2, null, 'eggs')], equipment: ['large bowl'] }),
  step('Combine', [2, 3], { equipment: ['Large bowl'] }),
  step('Bake', [1, 4], { wait_minutes: 20, wait_unattended: true, equipment: ['muffin tin'] })
] };

describe('cook mode', () => {
  it('scales amounts to measurable values, including the second measure', () => {
    expect(scaledLabel(R.steps[1]!.ingredients[0]!, 2)).toBe('4 cups (466 g) flour');
    expect(scaledLabel(R.steps[1]!.ingredients[1]!, 0.5)).toBe('¼ tsp salt');
    expect(scaledLabel(ing(1, 'cup', 'milk'), 1.5)).toBe('1½ cup milk');
    expect(scaledLabel(ing(1, 'cup', 'sugar'), 1 / 3)).toBe('⅓ cup sugar');
    expect(scaleText('200 g', 1.5)).toBe('300 g');
    expect(scaledLabel(ing(2, null, 'eggs'), 1)).toBe('2 eggs');
  });

  it('knows which steps can start', () => {
    let p = newProgress(R);
    expect(readySteps(R, p)).toEqual([0, 1, 2]);
    expect(stepStatus(R, p, 3)).toBe('blocked');
    p = finishStep(R, { ...p, current: 1 }, 1);
    p = finishStep(R, p, 2);
    expect(stepStatus(R, p, 3)).toBe('ready');
    expect(stepStatus(R, p, 4)).toBe('blocked');       // the oven isn't preheated yet
  });

  it('runs a timer, suggests other steps meanwhile, and moves on', () => {
    let p = { ...newProgress(R), current: 0 };
    p = startTimer(p, 0, 15, 1000);
    expect(stepStatus(R, p, 0)).toBe('waiting');
    expect(nextStep(R, p, 0)).toBe(1);                 // while preheating, do the dry ingredients
    p = { ...p, current: 1 };
    p = finishStep(R, p, 1);
    expect(p.current).toBe(2);
    expect(p.checked).toEqual(['1:0', '1:1']);
    p = finishStep(R, p, 2);
    expect(p.current).toBe(3);
    p = finishStep(R, p, 3);
    expect(p.current).toBe(-2);                        // only the preheat wait is left
    p = finishStep(R, p, 0);                           // preheat done (from the timer banner)
    expect(stepStatus(R, p, 4)).toBe('ready');
    p = finishStep(R, { ...p, current: 4 }, 4);
    expect(p.current).toBe(5);                         // finished
  });

  it('adds time to a timer, from now once it is over', () => {
    const p = startTimer(newProgress(R), 4, 20, 0);
    expect(addTime(p, 4, 5, 60_000).timers[0]!.endsAt).toBe(25 * 60_000);
    expect(addTime(p, 4, 5, 30 * 60_000).timers[0]!.endsAt).toBe(35 * 60_000);
  });

  it('keeps progress per recipe and drops it when the recipe changed', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveProgress('r1', { ...newProgress(R), current: 2, scale: 2 }, store);
    expect(loadProgress('r1', R, store).current).toBe(2);
    const changed = { ...R, steps: R.steps.map((s, i) => i === 1 ? { ...s, text: 'Whisk.' } : s) };
    expect(loadProgress('r1', changed, store).current).toBe(-1);
    mem.set('cook:r2', '{bad json');
    expect(loadProgress('r2', R, store).current).toBe(-1);
  });

  it('formats countdowns and the gather list', () => {
    expect(countdown(65_000)).toBe('1:05');
    expect(countdown(3_725_000)).toBe('1:02:05');
    expect(countdown(-5)).toBe('0:00');
    expect(gatherList(R)).toEqual({ equipment: ['oven', 'medium bowl', 'large bowl', 'muffin tin'], oven: { temp: 375, unit: 'F' } });
  });
});

describe('cook mode with a plan order', () => {
  it('goes to the ready step the plan starts first', () => {
    const p = { ...newProgress(R), current: -1 };
    expect(nextStep(R, p, -1, [2, 1, 0, 3, 4])).toBe(2);
    expect(readySteps(R, p, -1, [2, 1, 0, 3, 4])).toEqual([2, 1, 0]);
    expect(finishStep(R, { ...p, current: 2 }, 2, [2, 1, 0, 3, 4]).current).toBe(1);
  });
});
