<script lang="ts">
  import { app, canEdit } from '../lib/state.svelte';
  import type { RecipeRow } from '../lib/data';
  import { fmtMinutes, recipeTotals } from '../lib/model';
  import { planRecipe } from '../lib/schedule';

  let { onrefresh, onswitch }: { onrefresh: () => Promise<void>; onswitch: (id: string) => Promise<void> } = $props();
  let q = $state('');
  let tag = $state<string | null>(null);
  /** Quick filters by what you choose a recipe by: time and bowls. */
  const QUICK = [
    { id: 'u30', label: 'Under 30 min', test: (m: Meta) => m.total !== null && m.total <= 30 },
    { id: 'u60', label: 'Under 1 h', test: (m: Meta) => m.total !== null && m.total <= 60 },
    { id: 'b1', label: '1 bowl or none', test: (m: Meta) => m.bowls !== null && m.bowls <= 1 }
  ] as const;
  let quick = $state<string | null>(null);

  interface Meta { total: number | null; handsOn: number | null; bowls: number | null }
  function meta(r: RecipeRow): Meta {
    if (!r.structured) return { total: null, handsOn: null, bowls: null };
    const t = recipeTotals(r.structured);
    return { total: planRecipe(r.structured).total || null, handsOn: t.active || null, bowls: t.bowls };
  }
  const metas = $derived(new Map(app.recipes.map(r => [r.id, meta(r)])));
  const mt = (r: RecipeRow) => metas.get(r.id) ?? meta(r);
  let refreshing = $state(false);

  const tags = $derived([...new Set(app.recipes.flatMap(r => r.tags))].sort((a, b) => a.localeCompare(b)));
  const shown = $derived.by(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return app.recipes
      .filter(r => !tag || r.tags.includes(tag))
      .filter(r => { const f = QUICK.find(x => x.id === quick); return !f || f.test(metas.get(r.id)!); })
      .filter(r => {
        if (!words.length) return true;
        const hay = [r.title, ...r.tags, ...r.ingredients].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  });
  const unconverted = $derived(app.recipes.filter(r => !r.structured).length);

  async function refresh() {
    refreshing = true;
    try { await onrefresh(); } finally { refreshing = false; }
  }
</script>

<header class="topbar">
  {#if app.books.length > 1}
    <select class="booksel grow" value={app.book?.id} aria-label="Which recipe book" onchange={e => onswitch(e.currentTarget.value)}>
      {#each app.books as b (b.book.id)}
        <option value={b.book.id}>{b.book.name}{b.role === 'owner' ? ' (yours)' : ' (shared with you)'}</option>
      {/each}
    </select>
  {:else}
    <h1 class="grow">{app.book?.name ?? 'Recipes'}</h1>
  {/if}
  <button class="btn ghost small" onclick={refresh} disabled={refreshing} aria-label="Refresh">{refreshing ? '…' : '↻'}</button>
  <a class="btn ghost small" href="#/book" aria-label="Book settings: people, trash, account">⚙</a>
</header>

<main class="wrap stack">
  {#if app.role !== 'owner'}
    <p class="small muted">Shared with you · {app.role === 'editor' ? 'you can edit' : 'view only'}</p>
  {/if}

  {#if canEdit() && app.incoming}
    <a class="notice convert" href="#/add"><strong>A recipe is waiting to be added: {app.incoming.title || 'from the bookmark'}</strong><span class="small">Tap to finish adding it.</span></a>
  {/if}
  {#if canEdit() && unconverted}
    <a class="notice convert" href="#/convert">
      <strong>{unconverted} recipe{unconverted === 1 ? ' isn’t' : 's aren’t'} in steps yet.</strong>
      <span>Convert them so each step shows its ingredients, bowls and timings →</span>
    </a>
  {/if}

  <input class="input" type="search" placeholder="Search recipes or ingredients" bind:value={q} aria-label="Search" />
  {#if app.recipes.length}
    <div class="filters" role="group" aria-label="Filter recipes">
      {#each QUICK as f (f.id)}
        <button class={['chip tagbtn', { on: quick === f.id }]} aria-pressed={quick === f.id} onclick={() => (quick = quick === f.id ? null : f.id)}>{f.label}</button>
      {/each}
      {#if tags.length}<span class="sep" aria-hidden="true"></span>{/if}
      {#each tags as t (t)}
        <button class={['chip tagbtn', { on: tag === t }]} aria-pressed={tag === t} onclick={() => (tag = tag === t ? null : t)}>{t}</button>
      {/each}
    </div>
    <p class="small muted count">{shown.length === app.recipes.length ? `${app.recipes.length} recipe${app.recipes.length === 1 ? '' : 's'}` : `${shown.length} of ${app.recipes.length} recipes`}</p>
  {/if}

  {#if !app.recipes.length}
    <div class="card empty">
      <h2>No recipes yet</h2>
      <p class="muted">Paste a link or the recipe text, or snap a recipe card. It’s split into steps for you to check.</p>
      {#if canEdit()}<a class="btn primary" href="#/add">Add your first recipe</a>{/if}
    </div>
  {:else if !shown.length}
    <p class="muted">No recipes match.</p>
  {/if}

  <ul class="list">
    {#each shown as r (r.id)}
      <li>
        <a class="card item" href="#/r/{r.id}">
          {#if app.photos.get(r.id)}
            <img src={app.photos.get(r.id)} alt="" loading="lazy" referrerpolicy="no-referrer" />
          {:else}
            <div class="ph" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11h18a9 9 0 0 1-18 0Z"/><path d="M8 7c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5"/></svg>
            </div>
          {/if}
          <div class="grow">
            <h3>{r.title}</h3>
            {#if r.structured}
              <p class="meta">
                {#if mt(r).total}<span title="Ready in">⏱ {fmtMinutes(mt(r).total ?? 0)}</span>{/if}
                {#if mt(r).handsOn}<span title="Hands-on">✋ {fmtMinutes(mt(r).handsOn ?? 0)}</span>{/if}
                {#if mt(r).bowls}<span title="Bowls">🥣 {mt(r).bowls}</span>{/if}
                {#if r.structured.to_confirm.length}<span class="chip orange">Check {r.structured.to_confirm.length}</span>{/if}
              </p>
            {:else}
              <p class="meta"><span class="chip">Not in steps yet</span></p>
            {/if}
          </div>
        </a>
      </li>
    {/each}
  </ul>

</main>

{#if canEdit()}
  <div class="bottombar"><div><a class="btn" href="#/meal">🍽 Plan a meal</a><a class="btn primary grow" href="#/add">+ Add a recipe</a></div></div>
{/if}

<style>
  .convert { display: block; text-decoration: none; }
  .convert span { display: block; margin-top: 2px; }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
  .item { display: flex; gap: 12px; padding: 8px; text-decoration: none; color: inherit; align-items: center; }
  .item:hover { border-color: #CFC8BA; color: inherit; }
  .item h3 { margin-bottom: 2px; }
  .item h3 { font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { margin: 0; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; font-size: 14px; color: var(--muted); }
  .meta .chip { height: 22px; font-size: 12px; }
  img, .ph { width: 52px; height: 52px; border-radius: 10px; object-fit: cover; flex: none; }
  .ph { display: grid; place-items: center; background: var(--green-soft); color: var(--green); }
  .list { gap: 8px; }
  .filters { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin-left: -16px; margin-right: -16px; padding: 0 16px; }
  .filters::-webkit-scrollbar { display: none; }
  .filters .chip { flex: none; height: 32px; }
  .sep { flex: none; width: 1px; background: var(--line); margin: 4px 2px; }
  .count { margin-top: 8px; }
  .tagbtn { border: none; cursor: pointer; }
  .tagbtn.on { background: var(--ink); color: #fff; }
  .empty { padding: 24px; text-align: center; display: grid; gap: 10px; justify-items: center; }
  .booksel { font: inherit; font-size: 20px; font-weight: 700; color: var(--ink); background: none; border: 0; padding: 4px 0; min-width: 0; max-width: 100%; cursor: pointer; }
</style>
