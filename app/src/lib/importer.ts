// Importing from sites you're signed in to (NYT Cooking and other paywalled sites).
//
// The server and Claude.ai can't read a page behind a login, but your own browser can. The
// "Save to Recipe Book" bookmark runs on the recipe page, reads the recipe the page already
// describes for search engines (schema.org Recipe JSON-LD, which most recipe sites include),
// falling back to the selected or visible text, and opens this app with it in the address's
// #fragment. The fragment never leaves the browser: it isn't sent to any server.
import { emptyStep, parseIngredientLine, type Ingredient, type Step, type StructuredRecipe } from './model';

export interface Imported {
  v: 1;
  url: string;
  title: string;
  yield: string | null;
  ingredients: string[];
  steps: string[];
  notes: string | null;
  image: string | null;   // the recipe's photo, as a link
  text: string | null;    // fallback when the page had no recipe data: selected or visible text
}

/** The bookmark's code. `appUrl` is this app's address (ends with /). Kept as plain ES2017 so
 *  every browser runs it; all text is capped so the address stays a reasonable length. */
export function bookmarkletCode(appUrl: string): string {
  const src = `(()=>{
var A=${JSON.stringify(appUrl)};
function isR(n){var t=n&&n['@type'];return t==='Recipe'||(Array.isArray(t)&&t.indexOf('Recipe')>=0);}
function find(n){if(!n||typeof n!=='object')return null;if(Array.isArray(n)){for(var i=0;i<n.length;i++){var r=find(n[i]);if(r)return r;}return null;}if(isR(n))return n;return find(n['@graph'])||find(n.mainEntity);}
function txt(s){var d=document.createElement('div');d.innerHTML=String(s||'');return (d.textContent||'').replace(/\\s+/g,' ').trim();}
function img(x){if(!x)return null;if(typeof x==='string')return x;if(Array.isArray(x)){var b=null,bw=-1;x.forEach(function(y){var u=img(y),w=(y&&+y.width)||0;if(u&&w>=bw){b=u;bw=w;}});return b;}return x.url||x.contentUrl||null;}
function steps(x,out){if(!x)return out;if(typeof x==='string'){x.split(/\\n+/).forEach(function(l){l=txt(l);if(l)out.push(l);});return out;}if(Array.isArray(x)){x.forEach(function(y){steps(y,out);});return out;}if(x.itemListElement)return steps(x.itemListElement,out);var t=txt(x.text||x.name);if(t)out.push(t);return out;}
var r=null;document.querySelectorAll('script[type="application/ld+json"]').forEach(function(s){if(!r){try{r=find(JSON.parse(s.textContent));}catch(e){}}});
var d={v:1,url:location.href,title:'',yield:null,ingredients:[],steps:[],notes:null,image:null,text:null};
if(r){d.title=txt(r.name).slice(0,200);var y=Array.isArray(r.recipeYield)?r.recipeYield[r.recipeYield.length-1]:r.recipeYield;d.yield=y?txt(y).slice(0,80):null;d.ingredients=(r.recipeIngredient||r.ingredients||[]).map(txt).filter(Boolean).slice(0,150).map(function(l){return l.slice(0,300);});d.steps=steps(r.recipeInstructions,[]).slice(0,80).map(function(l){return l.slice(0,1500);});d.notes=r.description?txt(r.description).slice(0,1000):null;d.image=img(r.image);}
if(!d.image){var m=document.querySelector('meta[property="og:image"],meta[name="twitter:image"]');d.image=m?m.getAttribute('content'):null;}
try{d.image=d.image?new URL(d.image,location.href).href.slice(0,1500):null;}catch(e){d.image=null;}
if(!d.ingredients.length&&!d.steps.length){d.title=d.title||document.title.slice(0,200);var sel=String(getSelection()||'');d.text=(sel.length>40?sel:(document.querySelector('main,article')||document.body).innerText).slice(0,20000);}
window.open(A+'#/import/'+encodeURIComponent(JSON.stringify(d)),'_blank');
})()`;
  return 'javascript:' + encodeURIComponent(src.replace(/\n/g, ''));
}

/** Reads what the bookmark sent; null if it isn't one of ours. */
export function readImport(fragment: string): Imported | null {
  try {
    const d = JSON.parse(decodeURIComponent(fragment)) as Partial<Imported>;
    if (d?.v !== 1 || typeof d.url !== 'string') return null;
    const strs = (x: unknown, n: number) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && !!s.trim()).slice(0, n) : []);
    return {
      v: 1,
      url: /^https?:\/\//i.test(d.url) ? d.url.slice(0, 2000) : '',
      title: typeof d.title === 'string' ? d.title.slice(0, 200) : '',
      yield: typeof d.yield === 'string' ? d.yield.slice(0, 80) : null,
      ingredients: strs(d.ingredients, 150),
      steps: strs(d.steps, 80),
      notes: typeof d.notes === 'string' ? d.notes.slice(0, 1000) : null,
      image: typeof d.image === 'string' && /^https:\/\//i.test(d.image) ? d.image.slice(0, 1500) : null,
      text: typeof d.text === 'string' ? d.text.slice(0, 20000) : null
    };
  } catch { return null; }
}

/** The recipe as plain text, for the AI or the Claude.ai prompt. */
export function importText(d: Imported): string {
  if (!d.ingredients.length && !d.steps.length) return [d.title && `# ${d.title}`, d.text ?? ''].filter(Boolean).join('\n\n');
  return [
    `# ${d.title || 'Recipe'}`, d.yield ? `Makes: ${d.yield}` : '', '',
    'Ingredients:', ...d.ingredients.map(l => `- ${l}`), '',
    'Steps:', ...d.steps.map((l, i) => `${i + 1}. ${l}`),
    d.notes ? `\nNotes: ${d.notes}` : ''
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n').trim();
}

// ── Without AI: a best guess at the steps ────────────────────────────────────
const SKIP = new Set(['fresh', 'large', 'small', 'medium', 'chopped', 'minced', 'sliced', 'diced', 'ground', 'whole', 'kosher',
  'fine', 'coarse', 'finely', 'roughly', 'thinly', 'plus', 'more', 'for', 'and', 'the', 'with', 'about', 'taste', 'serving',
  'optional', 'cup', 'cups', 'tablespoon', 'tablespoons', 'teaspoon', 'teaspoons', 'ounce', 'ounces', 'pound', 'pounds',
  'extra', 'virgin', 'unsalted', 'salted', 'room', 'temperature', 'packed', 'light', 'dark', 'into', 'pieces', 'cut', 'peeled']);
const stem = (w: string) => w.replace(/(ies)$/, 'y').replace(/(oes|ches|shes|sses)$/, m => m.slice(0, -2)).replace(/([^s])s$/, '$1');

/** Words that name the ingredient, most telling first ("unsalted butter, melted" → ["butter"]). */
export function itemWords(item: string): string[] {
  const words = item.toLowerCase().replace(/\([^)]*\)/g, ' ').match(/[a-zà-ÿ]+/g) ?? [];
  return [...new Set(words.filter(w => w.length >= 3 && !SKIP.has(w)).map(stem))].reverse();
}

const OVEN_RE = /\b(?:pre)?heat(?:ing)?\s+(?:the\s+)?oven\s+to\s+(\d{3})\s*(?:°|degrees?)?\s*([CF])?/i;
const OVEN_ANY_RE = /(\d{3})\s*(?:°|degrees?)\s*([CF])?/i;
const WAIT_RE = /(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(minutes?|mins?|hours?|hrs?)\b/i;
const WAIT_VERBS = /\b(bake|roast|simmer|rest|chill|refrigerate|rise|proof|marinate|freeze|cool|braise|steep|soak|boil|cook)/i;
const UNATTENDED = /\b(bake|roast|rest|chill|refrigerate|rise|proof|marinate|freeze|cool|braise|steep|soak)/i;
const isPreheat = (t: string) => /\b(?:pre)?heat\s+(?:the\s+)?oven\b/i.test(t) && t.split(/[.!]/).filter(s => s.trim()).length <= 2;

/** A first version of the steps without AI: ingredients go to the first step that names them,
 *  oven temperatures and waits are read from the text, and each step follows the one before. */
export function guessSteps(d: Imported): StructuredRecipe {
  const lines = d.steps.length ? d.steps : [''];
  const steps: Step[] = lines.map(text => ({ ...emptyStep(), text }));
  const unplaced: Ingredient[] = [];
  for (const line of d.ingredients) {
    const g = parseIngredientLine(line);
    const words = itemWords(g.item);
    const hit = (w: string) => steps.findIndex(s => new RegExp(`\\b${w}(e?s)?\\b`, 'i').test(s.text));
    let at = -1;
    for (const w of words) { at = hit(w); if (at >= 0) break; }
    if (at >= 0) steps[at]!.ingredients.push(g); else unplaced.push(g);
  }
  if (unplaced.length) steps[0]!.ingredients.unshift(...unplaced);

  let ovenTemp: Step['oven'] = null;
  let lastPreheat = -1, prevWork = -1;
  steps.forEach((s, i) => {
    const o = s.text.match(OVEN_RE);
    if (o) ovenTemp = { temp: +o[1]!, unit: (o[2]?.toUpperCase() as 'C' | 'F') ?? (+o[1]! > 260 ? 'F' : 'C') };
    const usesOven = /\b(bake|roast|oven)\b/i.test(s.text);
    if (o || (usesOven && ovenTemp)) {
      const any = !o && s.text.match(OVEN_ANY_RE);
      s.oven = any ? { temp: +any[1]!, unit: (any[2]?.toUpperCase() as 'C' | 'F') ?? (+any[1]! > 260 ? 'F' : 'C') } : ovenTemp;
    }
    const w = s.text.match(WAIT_RE);
    if (isPreheat(s.text)) {
      s.active_minutes = 1; s.wait_minutes = 15; s.wait_unattended = true; s.title = 'Preheat';
      lastPreheat = i;
      return;                                     // nothing has to wait for it except the oven steps
    }
    if (w && WAIT_VERBS.test(s.text)) {
      const a = +w[1]!, b = w[2] ? +w[2] : a, hrs = /^h/i.test(w[3]!);
      s.wait_minutes = Math.round(((a + b) / 2) * (hrs ? 60 : 1));
      s.wait_unattended = UNATTENDED.test(s.text);
    }
    s.after = [...new Set([prevWork, s.oven && lastPreheat >= 0 ? lastPreheat : -1].filter(n => n >= 0).map(n => n + 1))].sort((x, y) => x - y);
    prevWork = i;
  });

  const yieldM = d.yield?.match(/(\d+(?:\.\d+)?)\s*(.*)/);
  const to_confirm = ['Made without AI: ingredients went to the first step that names them, and times were read from the text. Check each step.'];
  if (unplaced.length) to_confirm.push(`No step names ${unplaced.map(g => g.item).join(', ')}, so ${unplaced.length > 1 ? 'they’re' : 'it’s'} in step 1.`);
  return {
    v: 2, title: d.title || 'Imported recipe',
    yield_amount: yieldM ? +yieldM[1]! : null, yield_unit: yieldM ? yieldM[2]!.trim() || null : null,
    notes: d.notes, steps, to_confirm
  };
}
