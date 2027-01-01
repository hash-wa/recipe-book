<script lang="ts">
  import { app, canEdit } from '../lib/state.svelte';
  import type { RecipeRow } from '../lib/data';
  import { fmtMinutes, recipeTotals } from '../lib/model';
  import { planRecipe } from '../lib/schedule';
  import { greeting } from '../lib/look';
  import Dish from './Dish.svelte';
  import NavBar from './NavBar.svelte';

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

  const meta_ = $derived((app.user?.user_metadata ?? {}) as { full_name?: string; name?: string; avatar_url?: string; picture?: string });
  const firstName = $derived((meta_.full_name ?? meta_.name ?? '').split(' ')[0] ?? '');
  const avatar = $derived(meta_.avatar_url ?? meta_.picture ?? '');
  async function refresh() {
    refreshing = true;
    try { await onrefresh(); } finally { refreshing = false; }
  }
</script>

<header class="hello">
  {#if avatar}<img class="avatar" src={avatar} alt="" referrerpolicy="no-referrer" />{:else}<span class="avatar" aria-hidden="true">{(firstName || '?')[0]}</span>{/if}
  <div class="grow">
    <strong>{greeting()}{firstName ? `, ${firstName}` : ''}</strong>
    <span class="small muted">What shall we cook?</span>
  </div>
  <button class="iconbtn" onclick={refresh} disabled={refreshing} aria-label="Refresh">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class={{ spin: refreshing }}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" /></svg>
  </button>
</header>

<div class="sticky">
  <label class="search">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
    <input type="search" placeholder="Search recipes or ingredients" bind:value={q} aria-label="Search" />
  </label>
  {#if app.recipes.length}
    <div class="filters" role="group" aria-label="Filter recipes">
      <button class={['tagbtn', { on: !quick && !tag }]} aria-pressed={!quick && !tag} onclick={() => { quick = null; tag = null; }}>All</button>
      {#each QUICK as f (f.id)}
        <button class={['tagbtn', { on: quick === f.id }]} aria-pressed={quick === f.id} onclick={() => (quick = quick === f.id ? null : f.id)}>{f.label}</button>
      {/each}
      {#each tags as t (t)}
        <button class={['tagbtn', { on: tag === t }]} aria-pressed={tag === t} onclick={() => (tag = tag === t ? null : t)}>{t}</button>
      {/each}
    </div>
  {/if}
</div>

<main class="wrap stack">
  {#if app.books.length > 1}
    <select class="booksel" value={app.book?.id} aria-label="Which recipe book" onchange={e => onswitch(e.currentTarget.value)}>
      {#each app.books as b (b.book.id)}
        <option value={b.book.id}>{b.book.name}{b.role === 'owner' ? ' (yours)' : ' (shared with you)'}</option>
      {/each}
    </select>
  {/if}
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

  {#if app.recipes.length}
    <h2 class="count">{shown.length === app.recipes.length ? 'All recipes' : 'Matching recipes'} <span class="muted">{shown.length}</span></h2>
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

  <ul class="grid">
    {#each shown as r (r.id)}
      <li>
        <a class="tile" href="#/r/{r.id}">
          <div class="picwrap">
            <Dish id={r.id} src={app.photos.get(r.id)} cls="pic" />
            {#if r.structured?.to_confirm.length}<span class="check" title="Things to check">Check {r.structured.to_confirm.length}</span>{/if}
          </div>
          <span class="name">{r.title}</span>
          <span class="sub">
            {#if !r.structured}Not in steps yet
            {:else}
              {#if mt(r).total}<span title="Ready in"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>{fmtMinutes(mt(r).total ?? 0)}</span>{/if}
              {#if mt(r).bowls}<span title="Bowls"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11h17a8.5 8.5 0 0 1-17 0Z" /><path d="M9 20h6" /></svg>{mt(r).bowls}</span>{/if}
            {/if}
          </span>
        </a>
      </li>
    {/each}
  </ul>
</main>

<NavBar here="home" />

<style>
  .hello { display: flex; align-items: center; gap: 12px; max-width: 720px; margin: 0 auto; padding: max(16px, env(safe-area-inset-top)) 16px 6px; }
  .hello div { display: grid; line-height: 1.3; }
  .hello strong { font-size: 16px; font-weight: 600; }
  .avatar { width: 46px; height: 46px; border-radius: 50%; object-fit: cover; flex: none; display: grid; place-items: center; background: var(--green-soft); color: var(--green-dark); font-weight: 600; }
  .spin { animation: spin .8s linear infinite; }
  .sticky { position: sticky; top: 0; z-index: 5; background: color-mix(in srgb, #fff 94%, transparent); backdrop-filter: blur(10px);
    padding: 10px 16px 10px; padding-top: max(10px, env(safe-area-inset-top)); display: grid; gap: 10px; }
  .sticky > * { width: 100%; max-width: 688px; margin: 0 auto; }
  .convert { display: block; text-decoration: none; }
  .convert span { display: block; margin-top: 2px; }
  .search { display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 16px; border-radius: 14px; background: var(--card); border: 1px solid var(--line); }
  .search:focus-within { border-color: var(--green); box-shadow: 0 0 0 3px var(--green-soft); }
  .search svg { width: 19px; height: 19px; color: var(--muted); flex: none; }
  .search input { flex: 1; min-width: 0; border: 0; background: none; outline: none; height: 100%; font-size: 14px; }
  .filters { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
  .filters::-webkit-scrollbar { display: none; }
  .tagbtn { flex: none; height: 38px; padding: 0 16px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font-weight: 500; font-size: 13px; cursor: pointer; white-space: nowrap; }
  .tagbtn.on { background: var(--green); border-color: var(--green); color: #fff; }
  .count { font-size: 18px; margin-top: 6px; } .count span { font-weight: 400; font-size: 14px; margin-left: 4px; }
  .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
  .tile { display: flex; flex-direction: column; gap: 2px; height: 100%; padding: 6px 6px 10px; border-radius: 18px; text-decoration: none; color: inherit;
    background: var(--card); border: 1px solid var(--line); box-shadow: var(--shadow); }
  .tile:hover { color: inherit; border-color: #DADADA; }
  .picwrap { position: relative; margin-bottom: 6px; }
  .tile :global(.pic) { aspect-ratio: 4 / 3; border-radius: 13px; }
  .name { font-size: 14px; font-weight: 600; line-height: 1.3; padding: 0 4px; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .sub { display: flex; flex-wrap: wrap; gap: 2px 10px; padding: 0 4px; font-size: 12px; color: var(--muted); }
  .sub > span { display: inline-flex; align-items: center; gap: 3px; }
  .sub svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .check { position: absolute; top: 7px; right: 7px; height: 24px; padding: 0 9px; border-radius: 99px; background: #fff; color: var(--orange); font-size: 11px; font-weight: 600; display: grid; place-items: center; box-shadow: 0 1px 4px rgba(0,0,0,.12); }
  .empty { padding: 24px; text-align: center; display: grid; gap: 10px; justify-items: center; }
  .booksel { font: inherit; font-size: 14px; font-weight: 500; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 9px 14px; max-width: 100%; cursor: pointer; }
</style>
