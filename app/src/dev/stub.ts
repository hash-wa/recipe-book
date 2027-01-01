// Development only: open http://localhost:5173/?stub to try the app with no backend.
// Fakes the sign-in, the book, recipes (in memory, reset on reload), photo links and
// the structure-recipe function. Never part of the production build (see main.ts).
import { SUPABASE_URL } from '../lib/data';
import { toPlainText, type StructuredRecipe } from '../lib/model';

const UID = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const invited = new URLSearchParams(location.search).has('invited');
const stranger = new URLSearchParams(location.search).has('stranger');   // signed in, not invited
const now = () => new Date().toISOString();
const ing = (amount: number | null, unit: string | null, item: string, prep: string | null = null, alt: string | null = null) =>
  ({ amount, amount_max: null, unit, item, prep, alt });
const step = (title: string, text: string, ingredients: ReturnType<typeof ing>[], extra: Record<string, unknown> = {}) =>
  ({ title, text, ingredients, equipment: [], oven: null, active_minutes: null, wait_minutes: null, wait_unattended: false, after: [], ...extra });

const MUFFINS: StructuredRecipe = {
  v: 2, title: 'Blueberry Muffins', yield_amount: 12, yield_unit: 'muffins', notes: 'Keeps 2 days in a tin.', to_confirm: [],
  steps: [
    step('Preheat', 'Heat the oven and line the tin.', [], { equipment: ['muffin tin'], oven: { temp: 375, unit: 'F' }, active_minutes: 1, wait_minutes: 15, wait_unattended: true }),
    step('Dry ingredients', 'Whisk together.', [ing(2, 'cups', 'white flour', null, '233 g'), ing(2, 'tsp', 'baking powder'), ing(0.5, 'tsp', 'salt')], { equipment: ['medium bowl'], active_minutes: 2 }),
    step('Wet ingredients', 'Whisk until smooth.', [ing(2, null, 'large eggs'), ing(1, 'cup', 'milk'), ing(0.5, 'cup', 'butter', 'melted'), ing(0.5, 'cup', 'sugar')], { equipment: ['large bowl'], active_minutes: 3 }),
    step('Combine', 'Pour the wet into the dry and fold until just mixed, then fold in the blueberries.', [ing(1, 'cup', 'blueberries')], { equipment: ['medium bowl'], active_minutes: 2, after: [2, 3] }),
    step('Bake', 'Spoon into the tin, sprinkle with the sugar and bake until golden.', [ing(0.5, 'cup', 'sugar')], { equipment: ['muffin tin'], oven: { temp: 375, unit: 'F' }, active_minutes: 2, wait_minutes: 20, wait_unattended: true, after: [1, 4] })
  ]
};

const ROAST: StructuredRecipe = {
  v: 2, title: 'Roast Vegetables', yield_amount: 4, yield_unit: 'servings', notes: null, to_confirm: [],
  steps: [
    step('Preheat', 'Heat the oven.', [], { oven: { temp: 425, unit: 'F' }, active_minutes: 1, wait_minutes: 15, wait_unattended: true }),
    step('Chop', 'Cut the vegetables into chunks.', [ing(500, 'g', 'potatoes'), ing(3, null, 'carrots'), ing(1, null, 'red onion')], { equipment: ['chopping board'], active_minutes: 8 }),
    step('Season', 'Toss with the oil and salt.', [ing(2, 'tbsp', 'olive oil'), ing(1, 'tsp', 'salt')], { equipment: ['large bowl'], active_minutes: 2, after: [2] }),
    step('Roast', 'Spread on a tray and roast, turning once.', [], { equipment: ['baking tray'], oven: { temp: 425, unit: 'F' }, active_minutes: 2, wait_minutes: 35, wait_unattended: true, after: [1, 3] })
  ]
};

type Row = Record<string, unknown> & { id: string; updated_at: string; deleted_at: string | null };
const legacyM = toPlainText(MUFFINS);
const legacyR = toPlainText(ROAST);
const rows: Row[] = [
  { id: 'r-muffins', book_id: 'b1', title: MUFFINS.title, source_url: 'https://example.com/muffins', source_links: ['https://example.com/muffins', 'https://www.youtube.com/watch?v=muffins'], image_url: null, image_path: null, tags: ['baking', 'Breakfast'], favorite: true, cook_notes: 'Needed 2 more minutes in my oven.',
    ...legacyM, structured: MUFFINS, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null },
  { id: 'r-roast', book_id: 'b1', title: ROAST.title, source_url: null, source_links: null, image_url: null, image_path: null, tags: ['dinner'], favorite: false,
    ...legacyR, structured: ROAST, created_at: '2026-01-04T00:00:00Z', updated_at: '2026-01-04T00:00:00Z', deleted_at: null },
  { id: 'r-pancakes', book_id: 'b1', title: 'Weekend Pancakes', source_url: null, source_links: null, image_url: null, image_path: null, tags: ['breakfast'], favorite: false,
    ingredients: ['1 1/2 cups flour', '3 1/2 tsp baking powder', '1 tbsp sugar', '1 1/4 cups milk', '1 egg', '3 tbsp butter, melted'],
    steps: ['Whisk the flour, baking powder and sugar.', 'Make a well, pour in the milk, egg and butter; mix smooth.', 'Cook ¼ cup at a time on a hot griddle until bubbly, then flip.'],
    structured: null, created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', deleted_at: null },
  { id: 'r-pasta', book_id: 'b1', title: 'Tomato Pasta', source_url: null, source_links: null, image_url: null, image_path: null, tags: ['Dinner', 'quick'], favorite: true,
    ingredients: ['400 g spaghetti', '2 cloves garlic, sliced', '1 can tomatoes', 'salt'], steps: ['Boil salted water.', 'Cook the pasta.', 'Fry garlic, add tomatoes, simmer 10 min.', 'Toss together.'],
    structured: null, created_at: '2026-01-03T00:00:00Z', updated_at: '2026-01-03T00:00:00Z', deleted_at: null }
];

const members: { book_id: string; email: string; role: string; added_at: string }[] = [
  { book_id: 'b1', email: 'sam@example.test', role: 'viewer', added_at: '2026-01-05T00:00:00Z' }
];
const photos = new Map<string, number>();   // uploaded path → size in bytes
rows.push({ ...rows[2]!, id: 'r-old-soup', title: 'Old Soup', tags: [], deleted_at: '2026-02-01T00:00:00Z', image_path: 'b1/old.jpg' });

function converted(title: string, text: string): StructuredRecipe {
  const lines = text.split('\n').map(l => l.replace(/^[-\d.\s]+/, '').trim()).filter(l => l && !/^(#|ingredients|steps)/i.test(l));
  return {
    v: 2, title, yield_amount: 4, yield_unit: 'servings', notes: null,
    to_confirm: ['Stub conversion: the steps are placeholders, not a real AI result.'],
    steps: [
      step('Get ready', lines[0] ?? 'Gather everything.', [ing(1, 'cup', 'flour'), ing(1, 'tsp', 'salt')], { equipment: ['large bowl'], active_minutes: 3 }),
      step('Cook', lines.slice(1).join(' ') || 'Cook it.', [ing(2, 'tbsp', 'butter')], { equipment: ['frying pan'], active_minutes: 10, wait_minutes: 5, after: [1] })
    ]
  };
}

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
const delay = (ms: number) => new Promise(r => setTimeout(r, ms));

export function install() {
  const ref = new URL(SUPABASE_URL).hostname.split('.')[0];
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'cook@example.test', app_metadata: { provider: 'google' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify({ access_token: 'stub', refresh_token: 'stub', token_type: 'bearer', expires_in: 86400, expires_at: exp, user }));

  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (!req.url.startsWith(SUPABASE_URL)) return real(input, init);
    const p = url.searchParams;
    const eq = (k: string) => p.get(k)?.replace(/^eq\./, '');
    const body = req.method === 'GET' || req.method === 'HEAD' ? null : await req.text();
    await delay(150);

    if (url.pathname === '/auth/v1/user') return json(user);
    if (url.pathname === '/auth/v1/logout') { localStorage.clear(); return new Response(null, { status: 204 }); }
    // ?stub&invited: you own an empty book, and someone else's book is shared with you
    if (url.pathname === '/rest/v1/rpc/can_create_book') return json(!stranger);
    if (url.pathname === '/rest/v1/books') return json(stranger ? [] : invited
      ? [{ id: 'b1', name: 'Test Kitchen', owner_id: OTHER }, { id: 'b0', name: 'My Recipe Book', owner_id: UID }]
      : [{ id: 'b1', name: 'Test Kitchen', owner_id: UID }]);
    if (url.pathname === '/rest/v1/rpc/book_role') return json(invited && JSON.parse(body!).b === 'b1' ? 'editor' : null);
    if (url.pathname.startsWith('/storage/v1/object/sign/')) return json([]);
    if (url.pathname.startsWith('/storage/v1/object/recipe-photos/') && req.method === 'POST') {
      const path = decodeURIComponent(url.pathname.slice('/storage/v1/object/recipe-photos/'.length));
      photos.set(path, body?.length ?? 0);
      return json({ Key: `recipe-photos/${path}`, Id: path });
    }
    if (url.pathname === '/storage/v1/object/recipe-photos' && req.method === 'DELETE') {
      const { prefixes } = JSON.parse(body!) as { prefixes: string[] };
      prefixes.forEach(p => photos.delete(p));
      return json(prefixes.map(name => ({ name })));
    }
    if (url.pathname === '/rest/v1/book_members') {
      if (req.method === 'GET') return json(members.map(({ email, role }) => ({ email, role })));
      if (req.method === 'POST') {
        const m = JSON.parse(body!);
        const old = members.find(x => x.email === m.email);
        if (old) old.role = m.role; else members.push({ ...m, added_at: now() });
        return new Response(null, { status: 201 });
      }
      const m = members.find(x => x.email === eq('email'));
      if (req.method === 'PATCH' && m) { Object.assign(m, JSON.parse(body!)); return new Response(null, { status: 204 }); }
      if (req.method === 'DELETE' && m) { members.splice(members.indexOf(m), 1); return new Response(null, { status: 204 }); }
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/rest/v1/recipes') {
      const inBook = rows.filter(r => !eq('book_id') || r.book_id === eq('book_id'));
      const live = inBook.filter(r => !r.deleted_at);
      if (req.method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${live.length}` } });
      if (req.method === 'GET') {
        const id = eq('id');
        const found = id ? rows.filter(r => r.id === id) : p.get('deleted_at') === 'not.is.null' ? inBook.filter(r => r.deleted_at) : live;
        return (req.headers.get('accept') ?? '').includes('vnd.pgrst.object') ? json(found[0] ?? null) : json(found);
      }
      if (req.method === 'POST') {
        const r = { image_url: null, image_path: null, favorite: false, cook_notes: null, ...JSON.parse(body!), id: `r-${Math.random().toString(36).slice(2, 8)}`, created_at: now(), updated_at: now(), deleted_at: null };
        rows.push(r);
        return json([{ id: r.id }], 201);
      }
      if (req.method === 'PATCH') {
        const r = rows.find(x => x.id === eq('id') && (p.get('deleted_at') !== 'is.null' || !x.deleted_at));
        if (!r || (p.has('updated_at') && r.updated_at !== eq('updated_at'))) return json([]);
        Object.assign(r, JSON.parse(body!), { updated_at: now() });
        return json([{ id: r.id, updated_at: r.updated_at }]);
      }
      if (req.method === 'DELETE') {
        const gone = rows.filter(r => r.deleted_at && (eq('id') ? r.id === eq('id') : true));
        gone.forEach(g => rows.splice(rows.indexOf(g), 1));
        return json(gone.map(g => ({ id: g.id, image_path: g.image_path ?? null })));
      }
    }
    if (url.pathname === '/functions/v1/structure-recipe') {
      const b = JSON.parse(body!);
      await delay(2500);
      const src: string = b.text ?? b.url ?? 'Photo recipe';
      if (/fail/i.test(src)) return json({ error: 'No recipe was found in that. Try pasting just the recipe.' }, 422);
      if (b.kind === 'url' || /muffin/i.test(src)) return json({ recipe: { ...MUFFINS, to_confirm: ['"1 cup sugar, divided" was split into ½ cup for the batter and ½ cup for the topping.'] }, warnings: [] });
      const title = src.match(/^# (.+)$/m)?.[1] ?? (b.kind === 'photo' ? 'Recipe from a photo' : 'Pasted recipe');
      return json({ recipe: converted(title, src), warnings: [] });
    }
    return json({ message: `stub: no route for ${req.method} ${url.pathname}` }, 404);
  };
  // Simulates another person saving: window.stubTouch('r-muffins')
  Object.assign(window, { stubTouch: (id: string) => { const r = rows.find(x => x.id === id); if (r) r.updated_at = now(); }, stubRows: rows, stubMembers: members, stubPhotos: photos });
  console.info('[stub] Fake backend on: data is in memory and resets on reload.');
}
