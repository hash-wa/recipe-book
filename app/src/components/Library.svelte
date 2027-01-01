<script lang="ts">
  import { app, canEdit } from '../lib/state.svelte';
  import type { RecipeRow } from '../lib/data';
  import { fmtMinutes, recipeTotals } from '../lib/model';
  import { planRecipe } from '../lib/schedule';

  let { onrefresh, onswitch }: { onrefresh: () => Promise<void>; onswitch: (id: string) => Promise<void> } = $props();
  let q = $state('');
  let tag = $state<string | null>(null);
  let refreshing = $state(false);

  const tags = $derived([...new Set(app.recipes.flatMap(r => r.tags))].sort((a, b) => a.localeCompare(b)));
  const shown = $derived.by(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return app.recipes
      .filter(r => !tag || r.tags.includes(tag))
      .filter(r => {
        if (!words.length) return true;
        const hay = [r.title, ...r.tags, ...r.ingredients].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  });
  const unconverted = $derived(app.recipes.filter(r => !r.structured).length);

  function summary(r: RecipeRow): string {
    if (!r.structured) return `${r.steps.length} steps · ${r.ingredients.length} ingredients`;
    const t = recipeTotals(r.structured);
    const total = planRecipe(r.structured).total;
    return [
      `${r.structured.steps.length} steps`,
      total ? fmtMinutes(total) : '',
      t.bowls ? `${t.bowls} bowl${t.bowls > 1 ? 's' : ''}` : ''
    ].filter(Boolean).join(' · ');
  }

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
  <p class="small muted">
    {app.recipes.length} recipe{app.recipes.length === 1 ? '' : 's'} ·
    {app.role === 'owner' ? app.user?.email : `Shared with you · ${app.role === 'editor' ? 'can edit' : 'view only'}`}
  </p>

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
  {#if tags.length}
    <div class="chips" role="group" aria-label="Filter by tag">
      <button class={['chip tagbtn', { on: !tag }]} onclick={() => (tag = null)}>All</button>
      {#each tags as t (t)}
        <button class={['chip tagbtn', { on: tag === t }]} onclick={() => (tag = tag === t ? null : t)}>{t}</button>
      {/each}
    </div>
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
            <div class="ph" aria-hidden="true">{r.title.slice(0, 1).toUpperCase()}</div>
          {/if}
          <div class="grow">
            <h3>{r.title}</h3>
            <p class="small muted">{summary(r)}</p>
            <div class="chips">
              {#if !r.structured}<span class="chip">Not in steps yet</span>
              {:else if r.structured.to_confirm.length}<span class="chip orange">Check {r.structured.to_confirm.length}</span>{/if}
            </div>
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
  .item { display: flex; gap: 12px; padding: 10px; text-decoration: none; color: inherit; align-items: center; }
  .item:hover { border-color: #CFC8BA; color: inherit; }
  .item h3 { margin-bottom: 2px; }
  .item .chips:not(:empty) { margin-top: 6px; }
  img, .ph { width: 72px; height: 72px; border-radius: 10px; object-fit: cover; flex: none; }
  .ph { display: grid; place-items: center; background: var(--green-soft); color: var(--green); font: 700 28px var(--head); }
  .tagbtn { border: none; cursor: pointer; }
  .tagbtn.on { background: var(--ink); color: #fff; }
  .empty { padding: 24px; text-align: center; display: grid; gap: 10px; justify-items: center; }
  .booksel { font: inherit; font-size: 20px; font-weight: 700; color: var(--ink); background: none; border: 0; padding: 4px 0; min-width: 0; max-width: 100%; cursor: pointer; }
</style>
