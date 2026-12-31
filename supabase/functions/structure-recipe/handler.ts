// structure-recipe: turns a recipe (a web page, pasted text, a photo of a card,
// or an existing recipe's text) into the structured form in ../_shared/recipe-schema.ts.
//
// POST, signed in, as an owner or editor of the book:
//   { book_id, kind: "url",     url }
//   { book_id, kind: "text",    text }
//   { book_id, kind: "photo",   image: { media_type: "image/jpeg", data: "<base64>" } }
//   { book_id, kind: "convert", text }           // an existing recipe's text
// → 200 { recipe, warnings }   or   { error } with 400/401/403/422/429/502
//
// Secrets: ANTHROPIC_API_KEY (required), MODEL (optional, default claude-opus-5-6), AI_DAILY_LIMIT (optional, default 60 per person),
// PUBLISHABLE_KEY (only if the project's legacy anon key is turned off).
// Deploy with --no-verify-jwt: the function checks the sign-in itself (auth.getUser).
import Anthropic from 'npm:@anthropic-ai/sdk@^1';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { RECIPE_JSON_SCHEMA, validateRecipe } from '../_shared/recipe-schema.ts';
import { RECIPE_INSTRUCTIONS } from '../_shared/recipe-prompt.ts';

const DEFAULT_MODEL = 'claude-opus-5-6';   // override with the MODEL secret, e.g. claude-haiku-5-5
const MAX_TEXT = 60_000;            // characters of recipe text or page text sent to Claude
const MAX_PAGE_BYTES = 3_000_000;
const MAX_IMAGE_BASE64 = 7_000_000; // about 5 MB
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

const SYSTEM = RECIPE_INSTRUCTIONS;

// ── Fetching a recipe page ───────────────────────────────────────────────────
export function checkPublicUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new HttpError(400, 'That link isn’t a valid URL.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'Only http and https links can be imported.');
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const privateHost = h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || /^(::1?|f[cd][0-9a-f]{2}:|fe80:)/.test(h);
  if (privateHost) throw new HttpError(400, 'That link points to a private address.');
  return u;
}

async function fetchPage(raw: string): Promise<{ url: string; text: string }> {
  let u = checkPublicUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(u, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RecipeBookImporter/1.0)', Accept: 'text/html,application/xhtml+xml' }
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      u = checkPublicUrl(new URL(res.headers.get('location')!, u).toString());   // re-check every redirect
      continue;
    }
    if (!res.ok) throw new HttpError(422, `The page answered with an error (${res.status}). Try pasting the recipe text instead.`);
    if (Number(res.headers.get('content-length') || 0) > MAX_PAGE_BYTES) throw new HttpError(422, 'That page is too large to import.');
    const html = (await res.text()).slice(0, MAX_PAGE_BYTES);
    return { url: u.toString(), text: pageToText(html) };
  }
  throw new HttpError(422, 'That link redirects too many times.');
}

// The recipe's schema.org data when the page has it (most recipe sites do), then the page's visible text
export function pageToText(html: string): string {
  const recipes: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (x: unknown): void => {
        if (Array.isArray(x)) return x.forEach(walk);
        if (x && typeof x === 'object') {
          const o = x as Record<string, unknown>;
          const t = o['@type'];
          if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) recipes.push(o);
          if (o['@graph']) walk(o['@graph']);
        }
      };
      walk(JSON.parse(m[1]!));
    } catch { /* not valid JSON: skip it */ }
  }
  const visible = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&frac12;/g, '½').replace(/&frac14;/g, '¼').replace(/&frac34;/g, '¾')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  const data = recipes.length ? `Recipe data from the page (schema.org):\n${JSON.stringify(recipes).slice(0, MAX_TEXT / 2)}\n\n` : '';
  return (data + 'Page text:\n' + visible).slice(0, MAX_TEXT);
}

// ── Claude ───────────────────────────────────────────────────────────────────
let anthropic: Anthropic | null = null;   // created on first use; reads ANTHROPIC_API_KEY

async function structure(content: Anthropic.Beta.BetaContentBlockParam[]) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    anthropic ??= new Anthropic({ fetch: (url, init) => globalThis.fetch(url, init) });   // looks up fetch per call (tests swap it)
    const res = await anthropic.beta.messages.create({
      model: Deno.env.get('MODEL')?.trim() || DEFAULT_MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',             // a declined request is re-run on Anthropic's recommended fallback model
      system: SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: RECIPE_JSON_SCHEMA } },
      messages: [{ role: 'user', content }]
    });
    if (res.stop_reason === 'schema_enforcement_failed' && attempt === 1) continue;   // discard and resend once
    if (res.stop_reason === 'refusal') throw new HttpError(422, 'This recipe couldn’t be converted. Try pasting the recipe text instead.');
    if (res.stop_reason === 'max_tokens') throw new HttpError(422, 'That recipe is too long to convert in one go.');
    if (res.stop_reason !== 'end_turn') throw new HttpError(502, `The conversion stopped early (${res.stop_reason}). Try again.`);
    const text = [...res.content].reverse().find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text;
    let parsed: unknown;
    try { parsed = JSON.parse(text ?? ''); } catch { throw new HttpError(502, 'The conversion came back incomplete. Try again.'); }
    const p = parsed as { steps?: unknown[]; to_confirm?: string[] };
    if (Array.isArray(p.steps) && !p.steps.length) throw new HttpError(422, 'No recipe was found in that. Try pasting just the recipe.');
    const v = validateRecipe(parsed);
    if (!v.ok) throw new HttpError(502, `The conversion wasn’t usable: ${v.errors[0]}. Try again.`);
    return v;
  }
  throw new HttpError(502, 'The conversion didn’t match the recipe format twice. Try again, or paste the text.');
}

// ── Handler ──────────────────────────────────────────────────────────────────
export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) throw new HttpError(401, 'Sign in first.');
    // Acts as the signed-in person, so row-level security applies to everything below
    // PUBLISHABLE_KEY: set it as a secret if the project's legacy anon key is turned off
    const key = Deno.env.get('PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY')!;
    const db = createClient(Deno.env.get('SUPABASE_URL')!, key, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
    if (!user) throw new HttpError(401, 'Your sign-in has expired. Sign in again.');

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body.book_id !== 'string') throw new HttpError(400, 'Missing book_id.');
    const kind = body.kind;
    if (kind !== 'url' && kind !== 'text' && kind !== 'photo' && kind !== 'convert') throw new HttpError(400, 'Unknown kind.');

    const { data: role } = await db.rpc('book_role', { b: body.book_id });
    if (role !== 'owner' && role !== 'editor') throw new HttpError(403, 'Only the book’s owner and editors can add recipes.');

    const limit = Number(Deno.env.get('AI_DAILY_LIMIT') || 60);
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await db.from('ai_imports').select('id', { count: 'exact', head: true }).gte('created_at', since);
    if ((count ?? 0) >= limit) throw new HttpError(429, `You’ve reached today’s limit of ${limit} conversions. Try again tomorrow.`);

    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (kind === 'url') {
      if (typeof body.url !== 'string') throw new HttpError(400, 'Missing url.');
      const page = await fetchPage(body.url);
      content.push({ type: 'text', text: `Convert the recipe on this web page (${page.url}).\n\n<page>\n${page.text}\n</page>` });
    } else if (kind === 'photo') {
      const img = body.image as { media_type?: string; data?: string } | undefined;
      const type = IMAGE_TYPES.find(t => t === img?.media_type);
      if (!type || typeof img?.data !== 'string' || !img.data) throw new HttpError(400, 'Send the photo as a JPEG, PNG or WebP.');
      if (img.data.length > MAX_IMAGE_BASE64) throw new HttpError(400, 'That photo is too large. Try a smaller one.');
      content.push({ type: 'image', source: { type: 'base64', media_type: type, data: img.data } });
      content.push({ type: 'text', text: 'Convert the recipe in this photo. If part of it is hard to read, add a to_confirm note.' });
    } else {
      if (typeof body.text !== 'string' || !body.text.trim()) throw new HttpError(400, 'Paste the recipe text.');
      if (body.text.length > MAX_TEXT) throw new HttpError(400, 'That text is too long. Paste just the recipe.');
      content.push({ type: 'text', text: `Convert this recipe.\n\n<recipe>\n${body.text}\n</recipe>` });
    }

    await db.from('ai_imports').insert({ kind });     // counts toward the daily limit, success or not
    const v = await structure(content);
    return reply(200, { recipe: v.recipe, warnings: v.warnings });
  } catch (e) {
    if (e instanceof HttpError) return reply(e.status, { error: e.message });
    if (e instanceof Anthropic.RateLimitError) return reply(429, { error: 'The AI service is busy. Try again in a minute.' });
    if (e instanceof Anthropic.AuthenticationError) { console.error('Anthropic key rejected'); return reply(500, { error: 'The AI service isn’t set up. Check the ANTHROPIC_API_KEY secret.' }); }
    if (e instanceof Anthropic.APIError) { console.error('Anthropic error', e.status, e.message); return reply(502, { error: 'The AI service had a problem. Try again.' }); }
    console.error(e);
    return reply(500, { error: 'Something went wrong converting the recipe.' });
  }
}
