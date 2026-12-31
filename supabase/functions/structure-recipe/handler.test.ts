// Tests the Edge Function end to end with the network stubbed: Supabase (auth,
// role, daily limit), Anthropic and a recipe web page. No real calls are made.
// Run: npx deno test --allow-env supabase/functions/structure-recipe/
import { checkPublicUrl, handle, HttpError, pageToText } from './handler.ts';

Deno.env.set('SUPABASE_URL', 'https://proj.supabase.co');
Deno.env.set('SUPABASE_ANON_KEY', 'test-anon-key');
Deno.env.set('ANTHROPIC_API_KEY', 'test-key-not-real');

const assert = (cond: unknown, msg: string) => { if (!cond) throw new Error(msg); };
const eq = (a: unknown, b: unknown, msg: string) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const RECIPE = {
  v: 2, title: 'Blueberry Muffins', yield_amount: 12, yield_unit: 'muffins', notes: null, to_confirm: ['Split 1 cup sugar ½ + ½'],
  steps: [
    { title: 'Dry ingredients', text: 'Whisk the flour and baking powder.', equipment: ['medium bowl'], oven: null, active_minutes: 2, wait_minutes: null, wait_unattended: false, after: [],
      ingredients: [{ amount: 2, amount_max: null, unit: 'cups', item: 'white flour', prep: null, alt: '233 g' }] },
    { title: 'Bake', text: 'Bake until golden.', equipment: ['muffin tin'], oven: { temp: 375, unit: 'F' }, active_minutes: 1, wait_minutes: 20, wait_unattended: true, after: [1, 7],
      ingredients: [] }
  ]
};

interface Setup { role?: string; used?: number; replies?: { stop_reason: string; body?: unknown }[]; pages?: Record<string, Response> }
function stub(s: Setup = {}) {
  const calls: { url: string; method: string; body?: string; headers: Headers }[] = [];
  const replies = [...(s.replies ?? [{ stop_reason: 'end_turn', body: RECIPE }])];
  const original = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = req.url;
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text();
    calls.push({ url, method: req.method, body, headers: req.headers });
    const json = (x: unknown, status = 200, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json', ...headers } });
    if (url.endsWith('/auth/v1/user')) return json({ id: 'u1', aud: 'authenticated', email: 'cook@example.com', app_metadata: {}, user_metadata: {}, created_at: '' });
    if (url.includes('/rest/v1/rpc/book_role')) return json(s.role ?? 'editor');
    if (url.includes('/rest/v1/ai_imports') && req.method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${s.used ?? 3}` } });
    if (url.includes('/rest/v1/ai_imports') && req.method === 'POST') return new Response(null, { status: 201 });
    if (url.startsWith('https://api.anthropic.com/v1/messages')) {
      const r = replies.shift() ?? { stop_reason: 'end_turn', body: RECIPE };
      return json({
        id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: r.stop_reason, stop_sequence: null,
        content: r.body === undefined ? [] : [{ type: 'text', text: JSON.stringify(r.body) }],
        usage: { input_tokens: 10, output_tokens: 10 }
      });
    }
    if (s.pages?.[url]) return s.pages[url]!.clone();
    return new Response('not found', { status: 404 });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

const post = (body: unknown, auth = 'Bearer user-jwt') =>
  handle(new Request('https://proj.supabase.co/functions/v1/structure-recipe', { method: 'POST', headers: { Authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) }));

const PAGE = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Recipe","name":"Blueberry Muffins","recipeIngredient":["2 cups flour"]}]}</script>
<style>.x{}</style><script>track()</script></head><body><nav>Home | Shop</nav><h1>Blueberry Muffins</h1><p>Whisk&nbsp;the flour &amp; baking powder.</p></body></html>`;

Deno.test('imports a recipe page and asks Claude for the structured form', async () => {
  const net = stub({ pages: { 'https://recipes.example.com/muffins': new Response(PAGE, { headers: { 'content-type': 'text/html' } }) } });
  try {
    const res = await post({ book_id: 'b1', kind: 'url', url: 'https://recipes.example.com/muffins' });
    const out = await res.json();
    eq(res.status, 200, 'status');
    eq(out.recipe.title, 'Blueberry Muffins', 'title');
    eq(out.recipe.steps[1].after, [1], 'after cleaned to earlier steps');
    eq(out.warnings.length, 1, 'one warning for the cleaned reference');
    const call = net.calls.find(c => c.url.startsWith('https://api.anthropic.com'))!;
    const sent = JSON.parse(call.body!);
    eq(sent.model, 'claude-opus-5-6', 'model');
    eq(sent.fallbacks, 'default', 'fallbacks');
    assert(call.headers.get('anthropic-beta')?.includes('server-side-fallback-2026-07-01'), 'fallback beta header');
    eq(sent.output_config.format.type, 'json_schema', 'structured output');
    eq(sent.output_config.effort, 'medium', 'effort');
    const text = sent.messages[0].content[0].text as string;
    assert(text.includes('"@type":"Recipe"') && text.includes('Whisk the flour & baking powder.'), 'page data and text sent');
    assert(!text.includes('track()') && !text.includes('Home | Shop'), 'scripts and nav stripped');
    assert(net.calls.some(c => c.url.includes('/rest/v1/ai_imports') && c.method === 'POST'), 'logged toward the daily limit');
  } finally { net.restore(); }
});

Deno.test('only owners and editors can convert', async () => {
  const net = stub({ role: 'viewer' });
  try {
    const res = await post({ book_id: 'b1', kind: 'text', text: 'Boil pasta.' });
    eq(res.status, 403, 'viewer refused');
    assert(!net.calls.some(c => c.url.includes('anthropic')), 'Claude not called');
  } finally { net.restore(); }
});

Deno.test('the daily limit stops conversions', async () => {
  const net = stub({ used: 60 });
  try {
    const res = await post({ book_id: 'b1', kind: 'text', text: 'Boil pasta.' });
    eq(res.status, 429, 'limit');
    assert(!net.calls.some(c => c.url.includes('anthropic')), 'Claude not called');
  } finally { net.restore(); }
});

Deno.test('signed-out requests are refused', async () => {
  const res = await handle(new Request('https://x/', { method: 'POST', body: '{}' }));
  eq(res.status, 401, 'no auth');
});

Deno.test('private addresses are refused, including through redirects', async () => {
  for (const u of ['http://localhost:8000/', 'http://192.168.1.5/r', 'http://169.254.169.254/latest', 'http://[::1]/', 'file:///etc/passwd', 'http://intranet/']) {
    let status = 0;
    try { checkPublicUrl(u); } catch (e) { status = (e as HttpError).status; }
    eq(status, 400, u);
  }
  const net = stub({ pages: { 'https://recipes.example.com/r': new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }) } });
  try {
    const res = await post({ book_id: 'b1', kind: 'url', url: 'https://recipes.example.com/r' });
    eq(res.status, 400, 'redirect to a private address');
  } finally { net.restore(); }
});

Deno.test('resends once when the output misses the schema', async () => {
  const net = stub({ replies: [{ stop_reason: 'schema_enforcement_failed' }, { stop_reason: 'end_turn', body: RECIPE }] });
  try {
    const res = await post({ book_id: 'b1', kind: 'text', text: 'Muffins…' });
    eq(res.status, 200, 'second try works');
    eq(net.calls.filter(c => c.url.includes('anthropic')).length, 2, 'two calls');
  } finally { net.restore(); }
});

Deno.test('explains refusals, missing recipes and bad output', async () => {
  for (const [replies, status] of [
    [[{ stop_reason: 'refusal' }], 422],
    [[{ stop_reason: 'end_turn', body: { ...RECIPE, steps: [], to_confirm: ['No recipe found'] } }], 422],
    [[{ stop_reason: 'end_turn', body: { ...RECIPE, title: '' } }], 502],
    [[{ stop_reason: 'max_tokens' }], 422]
  ] as const) {
    const net = stub({ replies: [...replies] });
    try {
      const res = await post({ book_id: 'b1', kind: 'text', text: 'x' });
      eq(res.status, status, replies[0].stop_reason);
      assert(typeof (await res.json()).error === 'string', 'has an error message');
    } finally { net.restore(); }
  }
});

Deno.test('photos are passed as images; wrong types are refused', async () => {
  const net = stub();
  try {
    eq((await post({ book_id: 'b1', kind: 'photo', image: { media_type: 'image/gif', data: 'AAAA' } })).status, 400, 'gif refused');
    const res = await post({ book_id: 'b1', kind: 'photo', image: { media_type: 'image/jpeg', data: 'AAAA' } });
    eq(res.status, 200, 'jpeg accepted');
    const sent = JSON.parse(net.calls.find(c => c.url.includes('anthropic'))!.body!);
    eq(sent.messages[0].content[0].type, 'image', 'image block first');
  } finally { net.restore(); }
});

Deno.test('page text: schema.org data first, then visible text', () => {
  const t = pageToText(PAGE);
  assert(t.startsWith('Recipe data from the page (schema.org):'), 'data first');
  assert(t.includes('Blueberry Muffins') && !t.includes('<'), 'plain text');
});
