import { describe, expect, it } from 'vitest';
import { bookmarkletCode, guessSteps, importText, itemWords, readImport, type Imported } from './importer';
import { validateRecipe } from './model';
import { planRecipe } from './schedule';

// A page shaped like NYT Cooking's: a JSON-LD block with a Recipe inside @graph.
const LD = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebPage', name: 'Page' },
    {
      '@type': ['Recipe'],
      name: 'Sheet-Pan Chicken &amp; Potatoes',
      recipeYield: ['4', '4 servings'],
      description: 'A weeknight <b>favorite</b>.',
      image: [{ '@type': 'ImageObject', url: 'https://static.example/small.jpg', width: 300 }, { '@type': 'ImageObject', url: 'https://static.example/big.jpg', width: 1200 }],
      recipeIngredient: ['1 1/2 pounds small potatoes, halved', '3 tablespoons olive oil', '4 bone-in chicken thighs', 'Kosher salt and black pepper', '1 lemon, sliced'],
      recipeInstructions: [
        { '@type': 'HowToSection', name: 'Prep', itemListElement: [{ '@type': 'HowToStep', text: 'Heat oven to 425 degrees.' }] },
        { '@type': 'HowToStep', text: 'Toss the potatoes with 2 tablespoons oil on a sheet pan.' },
        { '@type': 'HowToStep', text: 'Season the chicken thighs with salt and pepper and nestle among the potatoes with the lemon.' },
        { '@type': 'HowToStep', text: 'Roast until the chicken is cooked through, 35 to 40 minutes.' }
      ]
    }
  ]
};

function runBookmarklet(scripts: string[], opts: { selection?: string; body?: string; og?: string } = {}): string {
  let opened = '';
  const doc = {
    title: 'Page title',
    body: { innerText: opts.body ?? 'visible text' },
    querySelector: (sel: string) => (sel.includes('og:image') && opts.og ? { getAttribute: () => opts.og } : null),
    querySelectorAll: () => scripts.map(textContent => ({ textContent })),
    createElement: () => { let h = ''; return { set innerHTML(v: string) { h = v; }, get textContent() { return h.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&'); } }; }
  };
  const code = decodeURIComponent(bookmarkletCode('https://app.test/next/').slice('javascript:'.length));
  new Function('document', 'location', 'getSelection', 'window', code)(
    doc, { href: 'https://cooking.example/recipes/1-chicken' }, () => opts.selection ?? '', { open: (u: string) => { opened = u; } }
  );
  return opened;
}

describe('the Save to Recipe Book bookmark', () => {
  it('reads the recipe data the page includes and opens the app with it', () => {
    const url = runBookmarklet(['not json', JSON.stringify(LD)]);
    expect(url.startsWith('https://app.test/next/#/import/')).toBe(true);
    const d = readImport(url.slice(url.indexOf('#/import/') + '#/import/'.length))!;
    expect(d.title).toBe('Sheet-Pan Chicken & Potatoes');
    expect(d.yield).toBe('4 servings');
    expect(d.ingredients).toHaveLength(5);
    expect(d.steps).toEqual([
      'Heat oven to 425 degrees.',
      'Toss the potatoes with 2 tablespoons oil on a sheet pan.',
      'Season the chicken thighs with salt and pepper and nestle among the potatoes with the lemon.',
      'Roast until the chicken is cooked through, 35 to 40 minutes.'
    ]);
    expect(d.notes).toBe('A weeknight favorite.');
    expect(d.url).toBe('https://cooking.example/recipes/1-chicken');
    expect(d.image).toBe('https://static.example/big.jpg');   // the largest one
  });

  it('falls back to the selected text when the page has no recipe data', () => {
    const url = runBookmarklet([], { selection: 'Grandma’s stew: 2 carrots, 1 onion. Simmer for an hour, stirring.' });
    const d = readImport(url.split('#/import/')[1]!)!;
    expect(d.ingredients).toEqual([]);
    expect(d.text).toContain('Grandma’s stew');
    expect(importText(d)).toContain('# Page title');
    expect(d.image).toBeNull();
    const withOg = readImport(runBookmarklet([], { og: '/img/stew.jpg' }).split('#/import/')[1]!)!;
    expect(withOg.image).toBe('https://cooking.example/img/stew.jpg');   // the page's share picture, made absolute
  });

  it('rejects anything that isn’t an import', () => {
    expect(readImport('%7B%22hello%22%3A1%7D')).toBeNull();
    expect(readImport('%E0%A4%A')).toBeNull();
    expect(readImport(encodeURIComponent(JSON.stringify({ v: 1, url: 'javascript:alert(1)', title: 'x' })))!.url).toBe('');
    expect(readImport(encodeURIComponent(JSON.stringify({ v: 1, url: 'https://a.test/', image: 'javascript:alert(1)' })))!.image).toBeNull();
  });
});

describe('without AI', () => {
  const d: Imported = readImport(runBookmarklet([JSON.stringify(LD)]).split('#/import/')[1]!)!;

  it('finds the words that name an ingredient', () => {
    expect(itemWords('unsalted butter')).toEqual(['butter']);
    expect(itemWords('small potatoes')).toEqual(['potato']);
    expect(itemWords('bone-in chicken thighs')).toEqual(['thigh', 'chicken', 'bone']);
  });

  it('puts ingredients in the step that names them and reads oven and times', () => {
    const r = guessSteps(d);
    expect(validateRecipe(r).ok).toBe(true);
    expect(r.steps[0]!.title).toBe('Preheat');
    expect(r.steps[0]!.oven).toEqual({ temp: 425, unit: 'F' });
    expect(r.steps[1]!.ingredients.map(g => g.item)).toEqual(['small potatoes', 'olive oil']);
    expect(r.steps[2]!.ingredients.map(g => g.item)).toEqual(['bone-in chicken thighs', 'Kosher salt and black pepper', 'lemon']);
    expect(r.steps[3]!.wait_minutes).toBe(38);
    expect(r.steps[3]!.wait_unattended).toBe(true);
    expect(r.steps[3]!.oven).toEqual({ temp: 425, unit: 'F' });
    expect(r.steps[1]!.after).toEqual([]);           // prep doesn't wait for the oven
    expect(r.steps[3]!.after).toEqual([1, 3]);       // roasting needs the oven and the chicken
    expect(r.yield_amount).toBe(4);
    expect(planRecipe(r).total).toBeLessThan(planRecipe(r).sequential);
  });

  it('puts ingredients no step names in step 1, with a note', () => {
    const r = guessSteps({ ...d, ingredients: [...d.ingredients, '1 teaspoon smoked paprika'] });
    expect(r.steps[0]!.ingredients.map(g => g.item)).toContain('smoked paprika');
    expect(r.to_confirm.join(' ')).toContain('smoked paprika');
  });
});
