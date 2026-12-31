// App-wide state (Svelte 5 runes) and hash routing.
import type { User } from '@supabase/supabase-js';
import type { Book, Draft, RecipeRow, Role } from './data';

export const app = $state({
  user: null as User | null,
  book: null as Book | null,
  role: null as Role | null,
  recipes: [] as RecipeRow[],
  photos: new Map<string, string>(),
  status: 'loading' as 'loading' | 'signed-out' | 'no-book' | 'ready' | 'error' | 'needs-schema',
  error: '',
  /** A recipe structured by the add or convert flow, waiting for the editor.
   *  forId: the recipe it replaces (convert), or null for a new one. */
  draft: null as (Draft & { forId: string | null; warnings: string[] }) | null,
  toast: null as { text: string; kind: 'ok' | 'error'; action?: { label: string; run: () => void } } | null
});

export const canEdit = () => app.role === 'owner' || app.role === 'editor';

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, kind: 'ok' | 'error' = 'ok', action?: { label: string; run: () => void }) {
  app.toast = { text, kind, action };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (app.toast = null), kind === 'error' || action ? 7000 : 3000);
}

// ── Routes: #/  #/r/<id>  #/r/<id>/edit  #/r/<id>/cook  #/meal/<id,id>  #/book  #/new  #/add  #/convert ─────────────
export type Route =
  | { name: 'library' } | { name: 'recipe'; id: string } | { name: 'edit'; id: string } | { name: 'cook'; id: string }
  | { name: 'new' } | { name: 'add' } | { name: 'convert' } | { name: 'meal'; ids: string[] } | { name: 'book' };

function parse(hash: string): Route {
  const p = hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'r' && p[1]) return p[2] === 'edit' ? { name: 'edit', id: p[1] } : p[2] === 'cook' ? { name: 'cook', id: p[1] } : { name: 'recipe', id: p[1] };
  if (p[0] === 'book') return { name: 'book' };
  if (p[0] === 'meal') return { name: 'meal', ids: (p[1] ?? '').split(',').filter(Boolean) };
  if (p[0] === 'new' || p[0] === 'add' || p[0] === 'convert') return { name: p[0] };
  return { name: 'library' };
}

export const route = $state({ current: parse(location.hash) });
addEventListener('hashchange', () => { route.current = parse(location.hash); scrollTo(0, 0); });
export const go = (hash: string) => { location.hash = hash; };
