<script lang="ts">
  import { app, canEdit } from '../lib/state.svelte';
  import type { RecipeRow } from '../lib/data';
  import { fmtMinutes, recipeTotals } from '../lib/model';
  import { planRecipe } from '../lib/schedule';
  import { greeting } from '../lib/look';
  import Dish from './Dish.svelte';
  import NavBar from './NavBar.svelte';
  import Heart from './Heart.svelte';
  import { visibleTags } from '../lib/favorite';
  import { anyFilter, clearFilters, filters, panelCount } from '../lib/filters.svelte';
  import FilterSheet from './FilterSheet.svelte';
  import SortMenu from './SortMenu.svelte';
  import { tick } from 'svelte';

  let { onrefresh, onswitch }: { onrefresh: () => Promise<void>; onswitch: (id: string) => Promise<void> } = $props();
  let sheetOpen = $state(false);
  let searching = $state(!!filters.q);
  let searchBox: HTMLInputElement | undefined = $state();
  async function openSearch() { searching = true; await tick(); searchBox?.focus(); }
  function closeSearch() { filters.q = ''; searching = false; }

  interface Meta { total: number | null; handsOn: number | null; bowls: number | null; oven: boolean | null }
  function meta(r: RecipeRow): Meta {
    if (!r.structured) return { total: null, handsOn: null, bowls: null, oven: null };
    const t = recipeTotals(r.structured);
    return { total: planRecipe(r.structured).total || null, handsOn: t.active || null, bowls: t.bowls, oven: !!t.oven };
  }
  const metas = $derived(new Map(app.recipes.map(r => [r.id, meta(r)])));
  const mt = (r: RecipeRow) => metas.get(r.id) ?? meta(r);
  let refreshing = $state(false);

  /** Every tag once (ignoring capitals), most used first, with how many recipes have it. */
  const tagCounts = $derived.by(() => {
    const n = new Map<string, number>();
    for (const r of app.recipes) for (const t of visibleTags(r.tags)) n.set(t, (n.get(t) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  });
  const favCount = $derived(app.recipes.filter(r => r.favorite).length);
  const big = Number.MAX_SAFE_INTEGER;
  const shown = $derived.by(() => {
    const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = app.recipes.filter(r => {
      const m = metas.get(r.id)!;
      if (filters.fav && !r.favorite) return false;
      if (filters.time !== null && !(m.total !== null && m.total <= filters.time)) return false;
      if (filters.handsOn !== null && !(m.handsOn !== null && m.handsOn <= filters.handsOn)) return false;
      if (filters.bowls !== null && !(m.bowls !== null && m.bowls <= filters.bowls)) return false;
      if (filters.oven !== 'any' && (m.oven === null || m.oven !== (filters.oven === 'yes'))) return false;
      const rt = visibleTags(r.tags);
      if (!filters.tags.every(t => rt.includes(t))) return false;
      if (!words.length) return true;
      const hay = [r.title, ...rt, ...r.ingredients].join(' ').toLowerCase();
      return words.every(w => hay.includes(w));
    });
    const byTitle = (a: RecipeRow, b: RecipeRow) => a.title.localeCompare(b.title);
    const sorts: Record<string, (a: RecipeRow, b: RecipeRow) => number> = {
      az: byTitle,
      quick: (a, b) => (mt(a).total ?? big) - (mt(b).total ?? big) || byTitle(a, b),
      handson: (a, b) => (mt(a).handsOn ?? big) - (mt(b).handsOn ?? big) || byTitle(a, b),
      bowls: (a, b) => (mt(a).bowls ?? big) - (mt(b).bowls ?? big) || byTitle(a, b),
      new: (a, b) => b.created_at.localeCompare(a.created_at)
    };
    return out.sort(sorts[filters.sort]);
  });
  /** A tap picks just that tag (or clears it). Shift/Ctrl/⌘-click, or a long press on a phone, adds it to the others. */
  function pickTag(t: string, add: boolean) {
    const has = filters.tags.includes(t);
    if (add) filters.tags = has ? filters.tags.filter(x => x !== t) : [...filters.tags, t];
    else filters.tags = has && filters.tags.length === 1 ? [] : [t];
  }
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let longPressed = false;
  function pressStart(e: PointerEvent, t: string) {
    if (e.pointerType !== 'touch') return;
    longPressed = false;
    pressTimer = setTimeout(() => { longPressed = true; pickTag(t, true); navigator.vibrate?.(15); }, 450);
  }
  const pressEnd = () => clearTimeout(pressTimer);
  function tagClick(e: MouseEvent, t: string) {
    if (longPressed) { longPressed = false; return; }
    pickTag(t, e.shiftKey || e.ctrlKey || e.metaKey);
  }
  const mins = (v: number) => fmtMinutes(v);
  const bowlsLabel = (n: number) => (n === 1 ? '1 bowl or none' : `${n} bowls or less`);
  const unconverted = $derived(app.recipes.filter(r => !r.structured).length);

  const meta_ = $derived((app.user?.user_metadata ?? {}) as { full_name?: string; name?: string; avatar_url?: string; picture?: string });
  const firstName = $derived((meta_.full_name ?? meta_.name ?? '').split(' ')[0] ?? '');
  const avatar = $derived(meta_.avatar_url ?? meta_.picture ?? '');
  async function refresh() {
    refreshing = true;
    try { await onrefresh(); } finally { refreshing = false; }
  }
</script>

<div class="sticky">
  <header class="hello">
    {#if searching}
      <label class="search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
        <input type="search" placeholder="Search recipes or ingredients" bind:value={filters.q} bind:this={searchBox} aria-label="Search"
          onkeydown={e => { if (e.key === 'Escape') closeSearch(); }} />
        <button class="x" onclick={closeSearch} aria-label="Close search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      </label>
    {:else}
      <a class="me" href="#/book" aria-label="Settings: book, people, trash, account" title="Settings">
        {#if avatar}<img class="avatar" src={avatar} alt="" referrerpolicy="no-referrer" />{:else}<span class="avatar" aria-hidden="true">{(firstName || '?')[0]}</span>{/if}
        <span class="gear" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M21.5 12h-3M5.5 12h-3M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1M18.7 18.7l-2.1-2.1M7.4 7.4 5.3 5.3" /></svg></span>
      </a>
      <div class="grow hi">
        <strong>{greeting()}{firstName ? `, ${firstName}` : ''}</strong>
        <span class="small muted">What shall we cook?</span>
      </div>
      <button class="iconbtn" onclick={openSearch} aria-label="Search recipes" title="Search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
      </button>
      <button class="iconbtn" onclick={refresh} disabled={refreshing} aria-label="Refresh" title="Refresh">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class={{ spin: refreshing }}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" /></svg>
      </button>
    {/if}
  </header>

  {#if app.recipes.length}
    <div class="filters" role="group" aria-label="Filter recipes">
      <button class={['fbtn', { on: panelCount() }]} onclick={() => (sheetOpen = true)} aria-haspopup="dialog" aria-label={`Filters${panelCount() ? `, ${panelCount()} set` : ''}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
        {#if panelCount()}<span class="badge">{panelCount()}</span>{/if}
      </button>
      <button class={['fbtn heartf', { on: filters.fav }]} aria-pressed={filters.fav} onclick={() => (filters.fav = !filters.fav)} aria-label="Only favourites" title="Only favourites">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" /></svg>
      </button>
      {#if filters.time !== null}<button class="tagbtn on" onclick={() => (filters.time = null)} aria-label="Remove: ready in {mins(filters.time)} or less">⏱ ≤ {mins(filters.time)} <span aria-hidden="true">✕</span></button>{/if}
      {#if filters.handsOn !== null}<button class="tagbtn on" onclick={() => (filters.handsOn = null)} aria-label="Remove: hands-on {mins(filters.handsOn)} or less">✋ ≤ {mins(filters.handsOn)} <span aria-hidden="true">✕</span></button>{/if}
      {#if filters.bowls !== null}<button class="tagbtn on" onclick={() => (filters.bowls = null)} aria-label="Remove: {bowlsLabel(filters.bowls)}">🥣 {bowlsLabel(filters.bowls)} <span aria-hidden="true">✕</span></button>{/if}
      {#if filters.oven !== 'any'}<button class="tagbtn on" onclick={() => (filters.oven = 'any')} aria-label="Remove oven filter">{filters.oven === 'yes' ? '🔥 Oven' : 'No oven'} <span aria-hidden="true">✕</span></button>{/if}
      <span class="sep" aria-hidden="true"></span>
      {#each tagCounts as [t] (t)}
        <button class={['tagbtn', { on: filters.tags.includes(t) }]} aria-pressed={filters.tags.includes(t)}
          onclick={e => tagClick(e, t)} onpointerdown={e => pressStart(e, t)} onpointerup={pressEnd} onpointerleave={pressEnd} oncontextmenu={e => e.preventDefault()}>{t}</button>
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
    <div class="counthead">
      <h2 class="count">{anyFilter() ? 'Matching' : 'All recipes'} <span class="muted">{shown.length}{anyFilter() ? ` of ${app.recipes.length}` : ''}</span></h2>
      {#if anyFilter()}<button class="btn ghost small" onclick={() => { clearFilters(); searching = false; }}>Clear all</button>{/if}
      <SortMenu />
    </div>
  {/if}

  {#if !app.recipes.length}
    <div class="card empty">
      <h2>No recipes yet</h2>
      <p class="muted">Paste a link or the recipe text, or snap a recipe card. It’s split into steps for you to check.</p>
      {#if canEdit()}<a class="btn primary" href="#/add">Add your first recipe</a>{/if}
    </div>
  {:else if !shown.length}
    <p class="muted">No recipes match. <button class="linkbtn" onclick={() => { clearFilters(); searching = false; }}>Clear the filters</button></p>
  {/if}

  <ul class="grid">
    {#each shown as r (r.id)}
      <li class="cell">
        <Heart {r} cls="onpic" />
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

{#if sheetOpen}<FilterSheet count={shown.length} onclose={() => (sheetOpen = false)} />{/if}

<NavBar here="home" />

<style>
  .sticky { position: sticky; top: 0; z-index: 5; background: color-mix(in srgb, #fff 94%, transparent); backdrop-filter: blur(10px);
    padding: 0 16px 10px; padding-top: max(12px, env(safe-area-inset-top)); display: grid; gap: 10px; }
  .sticky > * { width: 100%; max-width: 688px; margin: 0 auto; }
  .hello { display: flex; align-items: center; gap: 10px; min-height: 48px; }
  .hi { display: grid; line-height: 1.3; }
  .hi strong { font-size: 16px; font-weight: 600; }
  .avatar { width: 46px; height: 46px; border-radius: 50%; object-fit: cover; flex: none; display: grid; place-items: center; background: var(--green-soft); color: var(--green-dark); font-weight: 600; }
  .spin { animation: spin .8s linear infinite; }
  .search { flex: 1; display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 6px 0 16px; border-radius: 14px; background: var(--card); border: 1px solid var(--green); box-shadow: 0 0 0 3px var(--green-soft); animation: grow .18s ease-out; transform-origin: right; }
  .search > svg { width: 19px; height: 19px; color: var(--muted); flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
  .search input { flex: 1; min-width: 0; border: 0; background: none; outline: none; height: 100%; font-size: 15px; }
  .search input::-webkit-search-cancel-button { display: none; }
  .x { width: 36px; height: 36px; border: 0; border-radius: 10px; background: var(--soft); display: grid; place-items: center; cursor: pointer; flex: none; }
  .x svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  @keyframes grow { from { transform: scaleX(.3); opacity: 0; } }
  .filters { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; align-items: center; }
  .filters::-webkit-scrollbar { display: none; }
  .fbtn { position: relative; flex: none; width: 40px; height: 38px; border-radius: 12px; border: 0; background: var(--soft); display: grid; place-items: center; cursor: pointer; color: var(--ink); }
  .fbtn svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .fbtn.on { background: var(--ink); border-color: var(--ink); color: #fff; }
  .heartf.on { background: var(--green); border-color: var(--green); } .heartf.on svg { fill: currentColor; }
  .badge { position: absolute; top: -5px; right: -5px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 99px; background: var(--green); color: #fff; font-size: 11px; font-weight: 600; display: grid; place-items: center; border: 2px solid #fff; }
  .sep { flex: none; width: 1px; height: 24px; background: var(--line); }
  .tagbtn { flex: none; height: 38px; padding: 0 14px; border-radius: 12px; border: 0; background: var(--soft); color: var(--ink); font-weight: 500; font-size: 13px; cursor: pointer; white-space: nowrap; user-select: none; -webkit-touch-callout: none; }
  .tagbtn.on { background: var(--green); border-color: var(--green); color: #fff; }
  .tagbtn span { margin-left: 4px; font-size: 11px; opacity: .85; }
  .linkbtn { border: 0; background: none; padding: 0; color: var(--green-dark); font: inherit; text-decoration: underline; cursor: pointer; }
  .convert { display: block; text-decoration: none; }
  .convert span { display: block; margin-top: 2px; }
  .count { font-size: 18px; } .count span { font-weight: 400; font-size: 14px; margin-left: 4px; }
  .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
  .tile { display: flex; flex-direction: column; gap: 2px; height: 100%; padding: 6px 6px 10px; border-radius: 18px; text-decoration: none; color: inherit;
    background: var(--card); box-shadow: 0 1px 2px rgba(0,0,0,.04), 0 6px 22px rgba(0,0,0,.07); transition: transform .15s, box-shadow .15s; }
  .tile:hover { color: inherit; box-shadow: 0 2px 4px rgba(0,0,0,.05), 0 10px 28px rgba(0,0,0,.10); }
  .tile:active { transform: scale(.98); }
  .picwrap { position: relative; margin-bottom: 6px; }
  .tile :global(.pic) { aspect-ratio: 4 / 3; border-radius: 13px; }
  .name { font-size: 14px; font-weight: 600; line-height: 1.3; padding: 0 4px; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .sub { display: flex; flex-wrap: wrap; gap: 2px 10px; padding: 0 4px; font-size: 12px; color: var(--muted); }
  .sub > span { display: inline-flex; align-items: center; gap: 3px; }
  .sub svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .check { position: absolute; top: 7px; left: 7px; height: 24px; padding: 0 9px; border-radius: 99px; background: #fff; color: var(--orange); font-size: 11px; font-weight: 600; display: grid; place-items: center; box-shadow: 0 1px 4px rgba(0,0,0,.12); }
  .me { position: relative; flex: none; display: block; border-radius: 50%; }
  .gear { position: absolute; right: -3px; bottom: -3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.18); display: grid; place-items: center; color: var(--ink); }
  .gear svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  .counthead { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
  .counthead .count { flex: 1; margin: 0; }
  .cell { position: relative; }
  .cell :global(.onpic) { position: absolute; top: 13px; right: 13px; z-index: 1; }
  .empty { padding: 24px; text-align: center; display: grid; gap: 10px; justify-items: center; }
  .booksel { font: inherit; font-size: 14px; font-weight: 500; color: var(--ink); background: var(--soft); border: 0; border-radius: 12px; padding: 9px 14px; max-width: 100%; cursor: pointer; }
</style>
