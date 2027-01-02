<script lang="ts">
  import { app, canEdit, toast } from '../lib/state.svelte';
  import type { RecipeRow } from '../lib/data';
  import { fmtMinutes, recipeTotals } from '../lib/model';
  import { planRecipe } from '../lib/schedule';
  import { clearProgress, loadProgress, saveProgress, type CookProgress } from '../lib/cook';
  import { greeting } from '../lib/look';
  import Dish from './Dish.svelte';
  import NavBar from './NavBar.svelte';
  import Heart from './Heart.svelte';
  import { visibleTags } from '../lib/favorite';
  import { anyFilter, clearFilters, filters, panelCount } from '../lib/filters.svelte';
  import FilterSheet from './FilterSheet.svelte';
  import SortMenu from './SortMenu.svelte';
  import { onMount, tick } from 'svelte';

  let { onrefresh, onswitch }: { onrefresh: () => Promise<void>; onswitch: (id: string) => Promise<void> } = $props();
  let sheetOpen = $state(false);
  let searching = $state(!!filters.q);
  let searchBox: HTMLInputElement | undefined = $state();
  async function openSearch() { searching = true; await tick(); searchBox?.focus(); }
  function closeSearch() { filters.q = ''; searching = false; }
  function clearAll() { clearFilters(); searching = false; }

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
  const big = Number.MAX_SAFE_INTEGER;
  const mins = (v: number) => fmtMinutes(v);
  const bowlsLabel = (n: number) => (n === 1 ? '1 bowl or none' : `${n} bowls or less`);
  const words = $derived(filters.q.toLowerCase().split(/\s+/).filter(Boolean));

  /** Each filter that's set, as passed or not for this recipe, with a short name for what's missing. */
  function checks(r: RecipeRow): { ok: boolean; label: string }[] {
    const m = mt(r), rt = visibleTags(r.tags), out: { ok: boolean; label: string }[] = [];
    if (filters.fav) out.push({ ok: !!r.favorite, label: 'not a favourite' });
    if (filters.time !== null) out.push({ ok: m.total !== null && m.total <= filters.time, label: m.total ? `ready in ${mins(m.total)}` : 'no timings' });
    if (filters.handsOn !== null) out.push({ ok: m.handsOn !== null && m.handsOn <= filters.handsOn, label: m.handsOn ? `${mins(m.handsOn)} hands-on` : 'no timings' });
    if (filters.bowls !== null) out.push({ ok: m.bowls !== null && m.bowls <= filters.bowls, label: m.bowls !== null ? `${m.bowls} bowls` : 'no bowls listed' });
    if (filters.oven !== 'any') out.push({ ok: m.oven !== null && m.oven === (filters.oven === 'yes'), label: filters.oven === 'yes' ? 'no oven' : 'uses the oven' });
    for (const t of filters.tags) out.push({ ok: rt.includes(t), label: `not #${t}` });
    if (words.length) {
      const hay = [r.title, ...rt, ...r.ingredients].join(' ').toLowerCase();
      for (const w of words) out.push({ ok: hay.includes(w), label: `no “${w}”` });
    }
    return out;
  }
  const byTitle = (a: RecipeRow, b: RecipeRow) => a.title.localeCompare(b.title);
  const sorts: Record<string, (a: RecipeRow, b: RecipeRow) => number> = {
    az: byTitle,
    quick: (a, b) => (mt(a).total ?? big) - (mt(b).total ?? big) || byTitle(a, b),
    handson: (a, b) => (mt(a).handsOn ?? big) - (mt(b).handsOn ?? big) || byTitle(a, b),
    bowls: (a, b) => (mt(a).bowls ?? big) - (mt(b).bowls ?? big) || byTitle(a, b),
    new: (a, b) => b.created_at.localeCompare(a.created_at)
  };
  const shown = $derived(app.recipes.filter(r => checks(r).every(c => c.ok)).sort(sorts[filters.sort]));
  /** When nothing matches: the recipes that pass the most filters, and what each one misses. */
  const closest = $derived.by(() => {
    if (shown.length || !anyFilter()) return [];
    return app.recipes
      .map(r => { const c = checks(r); return { r, hit: c.filter(x => x.ok).length, miss: c.filter(x => !x.ok).map(x => x.label) }; })
      .filter(x => x.hit > 0)
      .sort((a, b) => b.hit - a.hit || byTitle(a.r, b.r))
      .slice(0, 4);
  });

  // ── Tags: a tap picks one; a long press (or Shift/Ctrl/⌘) picks several ──────────
  let multi = $state(false);                 // after a long press, taps keep adding until no tag is left
  $effect(() => { if (!filters.tags.length) multi = false; });
  function pickTag(t: string, add: boolean) {
    const has = filters.tags.includes(t);
    if (add) filters.tags = has ? filters.tags.filter(x => x !== t) : [...filters.tags, t];
    else filters.tags = has && filters.tags.length === 1 ? [] : [t];
  }
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let pressAt: { x: number; y: number } | null = null;
  let pressTag = '';
  let longPressed = false;
  let lastPointer = 'mouse';
  function longPress(t: string) {
    clearTimeout(pressTimer); pressTimer = undefined; pressAt = null;
    longPressed = true;
    navigator.vibrate?.(15);
    if (!multi) { multi = true; if (!filters.tags.includes(t)) filters.tags = [...filters.tags, t]; toast('Picking several tags: tap more to add them'); }
    else pickTag(t, true);
  }
  function pressStart(e: PointerEvent, t: string) {
    lastPointer = e.pointerType;
    longPressed = false;
    if (e.pointerType === 'mouse') return;
    pressAt = { x: e.clientX, y: e.clientY }; pressTag = t;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => longPress(t), 450);
  }
  function pressMove(e: PointerEvent) {
    if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 10) pressEnd();   // scrolling the row, not pressing
  }
  function pressEnd() { clearTimeout(pressTimer); pressTimer = undefined; pressAt = null; }
  function tagMenu(e: Event, t: string) {
    e.preventDefault();
    if (pressTimer !== undefined && pressTag === t) longPress(t);   // some phones fire this before our timer
  }
  function tagClick(e: MouseEvent, t: string) {
    if (longPressed) { longPressed = false; return; }
    const add = multi || e.shiftKey || e.ctrlKey || e.metaKey;
    if (!add && lastPointer !== 'mouse' && filters.tags.length && !filters.tags.includes(t) && !localStorage.getItem('rb-tip-tags')) {
      localStorage.setItem('rb-tip-tags', '1');
      toast('Tip: press and hold a tag to pick more than one');
    }
    pickTag(t, add);
  }

  const unconverted = $derived(app.recipes.filter(r => !r.structured).length);

  // ── Continue cooking: recipes left with "Keep my place" ───────────────────────
  interface Going { r: RecipeRow; p: CookProgress; n: number; timer: 'running' | 'done' | null }
  let progressTick = $state(0);
  let now = $state(Date.now());
  const going = $derived.by(() => {
    void progressTick;
    const out: Going[] = [];
    for (const r of app.recipes) {
      if (!r.structured || !localStorage.getItem(`cook:${r.id}`)) continue;
      const p = loadProgress(r.id, r.structured), n = r.structured.steps.length;
      if (p.startedAt === null || p.current >= n) continue;
      const timer = p.timers.some(t => t.endsAt > now) ? 'running' : p.timers.length ? 'done' : null;
      out.push({ r, p, n, timer });
    }
    return out.sort((a, b) => (b.p.startedAt ?? 0) - (a.p.startedAt ?? 0));
  });
  function stopCooking(g: Going) {
    const saved = $state.snapshot(g.p) as CookProgress;
    clearProgress(g.r.id); progressTick++;
    toast(`Stopped cooking ${g.r.title}`, 'ok', { label: 'Undo', run: () => { saveProgress(g.r.id, saved); progressTick++; } });
  }
  const stepLabel = (g: Going) => (g.p.current < 0 ? 'Ready to start' : `Step ${g.p.current + 1} of ${g.n}`);

  // ── Grid or list ─────────────────────────────────────────────────────────────
  let view = $state<'grid' | 'list'>(localStorage.getItem('rb-view') === 'list' ? 'list' : 'grid');
  function toggleView() { view = view === 'grid' ? 'list' : 'grid'; localStorage.setItem('rb-view', view); }

  // ── Pull down to refresh (phones) ────────────────────────────────────────────
  const PULL = 70;
  let pull = $state(0);
  let pullFrom: number | null = null;
  function touchStart(e: TouchEvent) { pullFrom = window.scrollY <= 0 && !refreshing && !sheetOpen ? e.touches[0]!.clientY : null; }
  function touchMove(e: TouchEvent) {
    if (pullFrom === null) return;
    if (window.scrollY > 0) { pullFrom = null; pull = 0; return; }
    pull = Math.max(0, Math.min(PULL * 1.6, (e.touches[0]!.clientY - pullFrom) * 0.5));
  }
  async function touchEnd() {
    if (pullFrom === null) return;
    pullFrom = null;
    if (pull >= PULL) { pull = PULL; await refresh(); }
    pull = 0;
  }

  let scrollY = $state(0);
  onMount(() => {
    document.documentElement.classList.add('no-pull');   // the browser's own pull-to-reload would reload the whole app
    const t = setInterval(() => (now = Date.now()), 15_000);
    return () => { document.documentElement.classList.remove('no-pull'); clearInterval(t); };
  });

  const meta_ = $derived((app.user?.user_metadata ?? {}) as { full_name?: string; name?: string; avatar_url?: string; picture?: string });
  const firstName = $derived((meta_.full_name ?? meta_.name ?? '').split(' ')[0] ?? '');
  const avatar = $derived(meta_.avatar_url ?? meta_.picture ?? '');
  async function refresh() {
    refreshing = true;
    try { await onrefresh(); progressTick++; } finally { refreshing = false; }
  }
</script>

<svelte:window bind:scrollY ontouchstart={touchStart} ontouchmove={touchMove} ontouchend={touchEnd} ontouchcancel={touchEnd} />

{#if pull > 0 || refreshing}
  <div class={['pull', { ready: pull >= PULL, busy: refreshing }]} style:transform={`translate(-50%, ${refreshing ? PULL : pull}px)`} aria-hidden="true">
    <svg viewBox="0 0 24 24" style:transform={refreshing ? undefined : `rotate(${pull * 4}deg)`}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" /></svg>
  </div>
{/if}
<div class="statusfill" aria-hidden="true"></div>

<header class={['hello', { pinned: searching }]}>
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
    <button class="iconbtn refreshbtn" onclick={refresh} disabled={refreshing} aria-label="Refresh" title="Refresh">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class={{ spin: refreshing }}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" /></svg>
    </button>
  {/if}
</header>

{#if app.recipes.length}
  <div class={['fbar', { under: searching, stuck: scrollY > 64 }]}>
    <div class="filters" role="group" aria-label="Filter recipes">
      {#if !searching && scrollY > 64}
        <button class="fbtn findbtn" onclick={openSearch} aria-label="Search recipes" title="Search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
        </button>
      {/if}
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
          onclick={e => tagClick(e, t)} onpointerdown={e => pressStart(e, t)} onpointermove={pressMove} onpointerup={pressEnd}
          onpointercancel={pressEnd} onpointerleave={pressEnd} oncontextmenu={e => tagMenu(e, t)}>{t}</button>
      {/each}
    </div>
    {#if multi}<p class="multi small">Picking several · tap to add or remove <button class="linkbtn" onclick={() => (filters.tags = [])}>Clear tags</button></p>{/if}
  </div>
{/if}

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

  {#each going as g (g.r.id)}
    <section class="going" aria-label="Continue cooking">
      <a class="going-main" href="#/r/{g.r.id}/cook">
        <Dish id={g.r.id} src={app.photos.get(g.r.id)} cls="gthumb" />
        <span class="grow ginfo">
          <span class="eyebrow">Continue cooking</span>
          <strong>{g.r.title}</strong>
          <span class="small gsub">{stepLabel(g)}{#if g.timer === 'running'} · <span class="tick">⏱ timer running</span>{:else if g.timer === 'done'} · <span class="tick">⏰ timer done</span>{/if}</span>
          <span class="gbar"><span style:width={`${Math.round((g.p.done.length / g.n) * 100)}%`}></span></span>
        </span>
        <span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5Z" /></svg></span>
      </a>
      <button class="gx" onclick={() => stopCooking(g)} aria-label={`Stop cooking ${g.r.title}`} title="Stop cooking"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
    </section>
  {/each}

  {#if canEdit() && app.incoming}
    <a class="notice convert" href="#/add"><strong>A recipe is waiting to be added: {app.incoming.title || 'from the bookmark'}</strong><span class="small">Tap to finish adding it.</span></a>
  {/if}

  {#if app.recipes.length}
    <div class="counthead">
      <h2 class="count">{anyFilter() ? 'Matching' : 'All recipes'} <span class="muted">{shown.length}{anyFilter() ? ` of ${app.recipes.length}` : ''}</span></h2>
      {#if anyFilter() && shown.length}<button class="btn ghost small" onclick={clearAll}>Clear all</button>{/if}
      <SortMenu />
      <button class="viewbtn" onclick={toggleView} aria-label={view === 'grid' ? 'Show as a list' : 'Show as a grid'} title={view === 'grid' ? 'List' : 'Grid'}>
        {#if view === 'grid'}
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="4.5" height="4.5" rx="1.2" /><rect x="4" y="14.5" width="4.5" height="4.5" rx="1.2" /><path d="M12 7.2h8M12 16.8h8" /></svg>
        {:else}
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" /></svg>
        {/if}
      </button>
    </div>
    {#if canEdit() && unconverted && !anyFilter()}
      <a class="toconvert small" href="#/convert"><span class="cdot" aria-hidden="true"></span>{unconverted} recipe{unconverted === 1 ? ' isn’t' : 's aren’t'} in steps yet <strong>Convert →</strong></a>
    {/if}
  {/if}

  {#if !app.recipes.length}
    <div class="card empty">
      <h2>No recipes yet</h2>
      <p class="muted">Paste a link or the recipe text, or snap a recipe card. It’s split into steps for you to check.</p>
      {#if canEdit()}<a class="btn primary" href="#/add">Add your first recipe</a>{/if}
    </div>
  {:else if !shown.length}
    <div class="nomatch">
      <span class="nm-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4M8.5 11h5" /></svg></span>
      <strong>Nothing matches all of that</strong>
      <span class="small muted">{closest.length ? 'Here are the closest, with what each one misses.' : 'Try fewer filters or other words.'}</span>
      <button class="btn primary small" onclick={clearAll}>Clear filters</button>
    </div>
  {/if}

  {#if shown.length}
    {@render recipes(shown.map(r => ({ r, miss: [] as string[] })))}
  {:else if closest.length}
    <h3 class="closest-h">Closest matches</h3>
    {@render recipes(closest)}
  {/if}
</main>

{#snippet metaLine(r: RecipeRow, full: boolean)}
  <span class="sub">
    {#if !r.structured}Not in steps yet
    {:else}
      {#if mt(r).total}<span title="Ready in"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>{fmtMinutes(mt(r).total ?? 0)}</span>{/if}
      {#if full && mt(r).handsOn}<span title="Hands-on"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10.5V5a1.5 1.5 0 0 1 3 0v5.5M14 10.5V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5A5.5 5.5 0 0 1 6 17.5l-1.6-3.2a1.4 1.4 0 0 1 2.4-1.4L8 14.5" /></svg>{fmtMinutes(mt(r).handsOn ?? 0)}</span>{/if}
      {#if mt(r).bowls}<span title="Bowls"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11h17a8.5 8.5 0 0 1-17 0Z" /><path d="M9 20h6" /></svg>{mt(r).bowls}</span>{/if}
    {/if}
  </span>
{/snippet}

{#snippet recipes(list: { r: RecipeRow; miss: string[] }[])}
  <ul class={view === 'grid' ? 'grid' : 'lines'}>
    {#each list as { r, miss } (r.id)}
      <li class="cell">
        <Heart {r} cls={view === 'grid' ? 'onpic' : 'inline'} />
        {#if view === 'grid'}
          <a class="tile" href="#/r/{r.id}">
            <div class="picwrap">
              <Dish id={r.id} src={app.photos.get(r.id)} cls="pic" />
              {#if r.structured?.to_confirm.length}<span class="check" title="Things to check">Check {r.structured.to_confirm.length}</span>{/if}
            </div>
            <span class="name">{r.title}</span>
            {@render metaLine(r, false)}
            {#if miss.length}<span class="miss">{miss.join(' · ')}</span>{/if}
          </a>
        {:else}
          <a class="line" href="#/r/{r.id}">
            <Dish id={r.id} src={app.photos.get(r.id)} cls="thumb" />
            <span class="grow linfo">
              <span class="name">{r.title}</span>
              {@render metaLine(r, true)}
              {#if miss.length}<span class="miss">{miss.join(' · ')}</span>{/if}
            </span>
          </a>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#if sheetOpen}<FilterSheet count={shown.length} onclose={() => (sheetOpen = false)} />{/if}

<NavBar here="home" />

<style>
  .statusfill { position: fixed; top: 0; left: 0; right: 0; height: env(safe-area-inset-top, 0px); background: var(--bg); z-index: 7; }
  .hello { display: flex; align-items: center; gap: 10px; min-height: 48px; max-width: 720px; margin: 0 auto; padding: max(12px, env(safe-area-inset-top)) 16px 2px; background: var(--bg); }
  .hello.pinned { position: sticky; top: 0; z-index: 6; }
  /* Only the filter row stays on screen while scrolling (and the search, while it's open) */
  .fbar { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5; background: color-mix(in srgb, var(--bg) 94%, transparent); backdrop-filter: blur(10px); padding: 10px 0; transition: box-shadow .2s; }
  .fbar.under { top: calc(max(12px, env(safe-area-inset-top)) + 50px); }
  .fbar.stuck { box-shadow: 0 8px 18px -10px rgba(0,0,0,.14); }
  .fbar > * { max-width: 720px; margin: 0 auto; padding: 0 16px; }
  .findbtn { animation: pop .18s ease-out; }
  @keyframes pop { from { transform: scale(.6); opacity: 0; } }
  .multi { display: flex; gap: 8px; align-items: center; color: var(--green-dark); margin-top: 8px; font-weight: 500; }
  .multi .linkbtn { margin-left: auto; }
  .refreshbtn { display: grid; }
  @media (pointer: coarse) { .refreshbtn { display: none; } }
  .pull { position: fixed; left: 50%; top: calc(env(safe-area-inset-top, 0px) - 34px); z-index: 20; width: 40px; height: 40px; border-radius: 50%; background: var(--card); box-shadow: 0 4px 14px rgba(0,0,0,.16); display: grid; place-items: center; color: var(--muted); }
  .pull svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .pull.ready, .pull.busy { color: var(--green); }
  .pull.busy svg { animation: spin .8s linear infinite; }
  :global(html.no-pull), :global(html.no-pull body) { overscroll-behavior-y: contain; }
  .hi { display: grid; line-height: 1.3; }
  .hi strong { font-size: 16px; font-weight: 600; }
  .avatar { width: 46px; height: 46px; border-radius: 50%; object-fit: cover; flex: none; display: grid; place-items: center; background: var(--green-soft); color: var(--green-dark); font-weight: 600; }
  .spin { animation: spin .8s linear infinite; }
  .search { flex: 1; display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 6px 0 16px; border-radius: 14px; background: var(--card); border: 1px solid var(--green); box-shadow: 0 0 0 3px var(--green-soft); animation: grow .18s ease-out; transform-origin: right; }
  .search > svg { width: 19px; height: 19px; color: var(--muted); flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
  .search input { flex: 1; min-width: 0; border: 0; background: none; outline: none; height: 100%; font-size: 16px; }
  .search input::-webkit-search-cancel-button { display: none; }
  .x { width: 36px; height: 36px; border: 0; border-radius: 10px; background: var(--soft); display: grid; place-items: center; cursor: pointer; flex: none; }
  .x svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  @keyframes grow { from { transform: scaleX(.3); opacity: 0; } }
  .filters { display: flex; gap: 8px; overflow-x: auto; touch-action: pan-x; scrollbar-width: none; align-items: center; }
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
  .toconvert { display: flex; align-items: center; gap: 8px; margin-top: -4px !important; color: var(--muted); text-decoration: none; }
  .toconvert strong { color: var(--green-dark); font-weight: 600; margin-left: auto; }
  .cdot { width: 8px; height: 8px; border-radius: 50%; background: var(--orange); flex: none; }
  .viewbtn { width: 34px; height: 34px; flex: none; border: 0; border-radius: 10px; background: var(--soft); display: grid; place-items: center; cursor: pointer; color: var(--ink); }
  .viewbtn svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .going { position: relative; }
  .going-main { display: flex; align-items: center; gap: 12px; padding: 10px 14px 10px 10px; border-radius: 22px; text-decoration: none; color: #fff;
    background: linear-gradient(135deg, #E4642B, #F08A55); box-shadow: 0 10px 24px -10px rgba(228,100,43,.7); }
  .going-main:hover { color: #fff; }
  .going :global(.gthumb) { width: 64px; height: 64px; border-radius: 16px; flex: none; }
  .ginfo { display: grid; gap: 2px; min-width: 0; padding-right: 22px; }
  .ginfo strong { font-size: 16px; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .eyebrow { font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; opacity: .85; }
  .gsub { opacity: .95; }
  .gbar { display: block; height: 5px; border-radius: 99px; background: rgba(255,255,255,.3); overflow: hidden; margin-top: 4px; }
  .gbar span { display: block; height: 100%; background: #fff; border-radius: 99px; }
  .play { width: 44px; height: 44px; flex: none; border-radius: 50%; background: #fff; color: var(--green); display: grid; place-items: center; }
  .play svg { width: 20px; height: 20px; fill: currentColor; margin-left: 2px; }
  .gx { position: absolute; top: 6px; right: 64px; width: 26px; height: 26px; border: 0; border-radius: 50%; background: rgba(255,255,255,.22); color: #fff; display: grid; place-items: center; cursor: pointer; }
  .gx svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }
  .nomatch { display: grid; justify-items: center; gap: 6px; text-align: center; padding: 22px 16px; background: var(--soft); border-radius: 22px; }
  .nomatch .btn { margin-top: 6px; }
  .nm-ic { width: 48px; height: 48px; border-radius: 50%; background: var(--card); display: grid; place-items: center; color: var(--muted); margin-bottom: 4px; }
  .nm-ic svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
  .closest-h { font-size: 15px; margin-top: 8px !important; }
  .miss { display: block; padding: 2px 4px 0; font-size: 12px; color: var(--orange); font-weight: 500; }
  .lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .line { display: flex; align-items: center; gap: 12px; padding: 8px 56px 8px 8px; border-radius: 18px; text-decoration: none; color: inherit; background: var(--soft); transition: transform .15s; }
  .line:hover { color: inherit; }
  .line:active { transform: scale(.985); }
  .line :global(.thumb) { width: 68px; height: 68px; border-radius: 14px; flex: none; }
  .linfo { display: grid; gap: 3px; min-width: 0; }
  .linfo .name, .linfo .sub, .linfo .miss { padding: 0; }
  .lines .name { font-size: 15px; }
  .cell :global(.inline) { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); z-index: 1; }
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
