import { describe, expect, it } from 'vitest';
import { convertIngredient, convertOven, viewRecipe } from './units';
import { ingredientLabel, type Ingredient } from './model';

const ing = (p: Partial<Ingredient>): Ingredient => ({ amount: null, amount_max: null, unit: null, item: 'x', prep: null, alt: null, ...p });

describe('units', () => {
  it('uses the recipe’s own other measure when it has one', () => {
    const g = convertIngredient(ing({ amount: 2, unit: 'cups', item: 'white flour', alt: '233 g' }), 'metric');
    expect(ingredientLabel(g)).toBe('233 g (2 cups) white flour');
  });
  it('converts US volume and weight to metric', () => {
    expect(ingredientLabel(convertIngredient(ing({ amount: 1, unit: 'cup', item: 'milk' }), 'metric'))).toBe('240 ml (1 cup) milk');
    expect(ingredientLabel(convertIngredient(ing({ amount: 8, unit: 'oz', item: 'cheese' }), 'metric'))).toBe('230 g (8 oz) cheese');
    expect(ingredientLabel(convertIngredient(ing({ amount: 2, unit: 'lbs', item: 'beef' }), 'metric'))).toBe('910 g (2 lbs) beef');
  });
  it('converts metric to US', () => {
    expect(ingredientLabel(convertIngredient(ing({ amount: 400, unit: 'g', item: 'spaghetti' }), 'us'))).toBe('14 oz (400 g) spaghetti');
    expect(ingredientLabel(convertIngredient(ing({ amount: 500, unit: 'ml', item: 'stock' }), 'us'))).toBe('2 cups (500 ml) stock');
    expect(ingredientLabel(convertIngredient(ing({ amount: 30, unit: 'ml', item: 'oil' }), 'us'))).toBe('2 tbsp (30 ml) oil');
  });
  it('leaves spoons, counts and things already in the right units alone', () => {
    const tsp = ing({ amount: 2, unit: 'tsp', item: 'baking powder' });
    expect(convertIngredient(tsp, 'metric')).toBe(tsp);
    const eggs = ing({ amount: 2, item: 'eggs' });
    expect(convertIngredient(eggs, 'us')).toBe(eggs);
    const g = ing({ amount: 100, unit: 'g' });
    expect(convertIngredient(g, 'metric')).toBe(g);
  });
  it('converts oven temperatures to round numbers', () => {
    expect(convertOven({ temp: 375, unit: 'F' }, 'metric')).toEqual({ temp: 190, unit: 'C' });
    expect(convertOven({ temp: 180, unit: 'C' }, 'us')).toEqual({ temp: 350, unit: 'F' });
    expect(convertOven({ temp: 200, unit: 'C' }, 'asis')).toEqual({ temp: 200, unit: 'C' });
  });
  it('scales before converting, and scales the yield', () => {
    const r = viewRecipe({ v: 2, title: 't', yield_amount: 12, yield_unit: 'muffins', notes: null, to_confirm: [],
      steps: [{ title: null, text: '', equipment: [], oven: null, active_minutes: null, wait_minutes: null, wait_unattended: false, after: [],
        ingredients: [ing({ amount: 1, unit: 'cup', item: 'milk' })] }] }, 2, 'metric');
    expect(r.yield_amount).toBe(24);
    expect(ingredientLabel(r.steps[0]!.ingredients[0]!)).toBe('480 ml (2 cup) milk');
  });
});
