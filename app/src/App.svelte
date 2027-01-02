<script lang="ts">
  import { onMount } from 'svelte';
  import { app, route } from './lib/state.svelte';
  import { canCreateBook, chooseBook, createBook, loadRecipes, NeedsSchemaUpdate, openBook, photoLinks, sb, signIn } from './lib/data';
  import Library from './components/Library.svelte';
  import RecipeView from './components/RecipeView.svelte';
  import Editor from './components/Editor.svelte';
  import CookMode from './components/CookMode.svelte';
  import MealPlan from './components/MealPlan.svelte';
  import BookSettings from './components/BookSettings.svelte';
  import AddRecipe from './components/AddRecipe.svelte';
  import ConvertAll from './components/ConvertAll.svelte';

  export async function refresh() {
    if (!app.book) return;
    try {
      app.recipes = await loadRecipes(app.book.id);
      app.status = 'ready';
      app.photos = await photoLinks(app.recipes);
    } catch (e) {
      app.status = e instanceof NeedsSchemaUpdate ? 'needs-schema' : 'error';
      app.error = (e as Error).message;
    }
  }

  async function start() {
    app.status = 'loading';
    try {
      const opened = await openBook(app.user!);
      if (!opened) { canCreate = await canCreateBook(); app.status = 'no-book'; return; }
      app.book = opened.book;
      app.role = opened.role;
      app.books = opened.books;
      await refresh();
    } catch (e) {
      app.status = 'error';
      app.error = (e as Error).message;
    }
  }

  onMount(() => {
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      const changed = (session?.user.id ?? null) !== (app.user?.id ?? null);
      app.user = session?.user ?? null;
      if (!app.user) { app.status = 'signed-out'; app.book = null; app.recipes = []; return; }
      if (changed || event === 'INITIAL_SESSION') setTimeout(start);   // outside the auth callback, as supabase-js asks
    });
    return () => data.subscription.unsubscribe();
  });

  let canCreate = $state(true);

  async function switchBook(id: string) {
    chooseBook(id);
    location.hash = '#/';
    await start();
  }

  async function newBook() {
    try { await createBook(); await start(); } catch (e) { app.error = (e as Error).message; app.status = 'error'; }
  }
</script>

{#if app.status === 'loading'}
  <div class="center"><div><div class="spinner"></div><p class="muted">Opening your recipe book…</p></div></div>
{:else if app.status === 'signed-out'}
  <div class="center">
    <div class="stack" style="max-width:340px">
      <h1>Recipe Book</h1>
      <p class="muted">Recipes as steps you can cook from: every ingredient where it goes in, with the bowls and timings.</p>
      <button class="btn primary block" onclick={() => signIn().catch(e => { app.error = e.message; })}>Sign in with Google</button>
      {#if app.error}<p class="notice">{app.error}</p>{/if}
    </div>
  </div>
{:else if app.status === 'no-book'}
  <div class="center">
    <div class="stack" style="max-width:360px">
      {#if canCreate}
        <h2>No recipe book yet</h2>
        <p class="muted">You’re signed in as <strong>{app.user?.email}</strong>. If someone shared a book with you, ask them to invite this email. Otherwise, start your own.</p>
        <button class="btn primary block" onclick={newBook}>Create my recipe book</button>
      {:else}
        <h2>You haven’t been invited yet</h2>
        <p class="muted">You’re signed in as <strong>{app.user?.email}</strong>. Ask the book’s owner to invite this email, then tap Try again. If they invited a different address, use that account.</p>
        <button class="btn primary block" onclick={start}>I’ve been invited: try again</button>
      {/if}
      <button class="btn ghost block" onclick={() => sb.auth.signOut()}>Use another account</button>
    </div>
  </div>
{:else if app.status === 'needs-schema'}
  <div class="center">
    <div class="stack" style="max-width:420px">
      <h2>The database needs an update</h2>
      <p class="muted">Run <code>supabase/schema.sql</code> again in the Supabase SQL editor (it’s safe to re-run), then reload.</p>
      <p class="small muted">{app.error}</p>
      <button class="btn primary" onclick={() => location.reload()}>Reload</button>
    </div>
  </div>
{:else if app.status === 'error'}
  <div class="center">
    <div class="stack" style="max-width:420px">
      <h2>Couldn’t open the recipe book</h2>
      <p class="small muted">{app.error}</p>
      <button class="btn primary" onclick={start}>Try again</button>
    </div>
  </div>
{:else}
  {#key route.current}
    {#if route.current.name === 'recipe'}
      <RecipeView id={route.current.id} />
    {:else if route.current.name === 'book'}
      <BookSettings onchanged={refresh} />
    {:else if route.current.name === 'meal'}
      <MealPlan ids={route.current.ids} />
    {:else if route.current.name === 'cook'}
      <CookMode id={route.current.id} />
    {:else if route.current.name === 'edit'}
      <Editor id={route.current.id} onsaved={refresh} />
    {:else if route.current.name === 'new'}
      <Editor id={null} onsaved={refresh} />
    {:else if route.current.name === 'add'}
      <AddRecipe onsaved={refresh} />
    {:else if route.current.name === 'convert'}
      <ConvertAll onchanged={refresh} />
    {:else}
      <Library onrefresh={refresh} onswitch={switchBook} />
    {/if}
  {/key}
{/if}

{#if app.toast}
  {#key app.toast}
    <div class={['toast', { error: app.toast.kind === 'error', act: app.toast.action }]} role="status" aria-live="polite">
      <span class="tic" aria-hidden="true">
        {#if app.toast.kind === 'error'}<svg viewBox="0 0 24 24"><path d="M12 7.5v5.5M12 16.5v.01" /></svg>
        {:else}<svg viewBox="0 0 24 24"><path d="m6.5 12.5 3.5 3.5 7.5-8" /></svg>{/if}
      </span>
      <span class="ttext">{app.toast.text}</span>
      {#if app.toast.action}<button class="undo" onclick={() => { const a = app.toast?.action; app.toast = null; a?.run(); }}>{app.toast.action.label}</button>{/if}
      {#if app.toast.action}<span class="tleft" aria-hidden="true"></span>{/if}
    </div>
  {/key}
{/if}

<style>
  .toast { position: fixed; left: 50%; bottom: calc(84px + env(safe-area-inset-bottom)); z-index: 40; width: max-content; max-width: min(420px, calc(100vw - 32px));
    display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 10px; border-radius: 18px; overflow: hidden;
    background: #1F1D1A; color: #fff; font-size: 14px; font-weight: 500; line-height: 1.35;
    box-shadow: 0 12px 32px -8px rgba(0,0,0,.35), 0 2px 6px rgba(0,0,0,.12); transform: translateX(-50%); animation: tin .25s cubic-bezier(.2,.9,.3,1.2); }
  .toast:not(.act) { padding-right: 16px; }
  @keyframes tin { from { transform: translate(-50%, 16px) scale(.96); opacity: 0; } }
  .tic { width: 28px; height: 28px; flex: none; border-radius: 50%; background: var(--green); display: grid; place-items: center; }
  .toast.error .tic { background: var(--red); }
  .tic svg { width: 16px; height: 16px; fill: none; stroke: #fff; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
  .ttext { flex: 1; min-width: 0; padding: 4px 0; }
  .undo { flex: none; height: 36px; padding: 0 14px; border: 0; border-radius: 12px; background: rgba(255,255,255,.12); color: #FFB48C; font: inherit; font-weight: 600; cursor: pointer; }
  .undo:hover { background: rgba(255,255,255,.2); }
  /* How long is left to undo */
  .tleft { position: absolute; left: 0; bottom: 0; height: 3px; width: 100%; background: var(--green); transform-origin: left; animation: tleft 7s linear forwards; }
  @keyframes tleft { to { transform: scaleX(0); } }
  code { background: var(--soft); padding: 1px 5px; border-radius: 5px; font-size: 14px; }
</style>
