<script lang="ts">
  import { app, canEdit } from '../lib/state.svelte';
  import { attachStructured, structureRecipe, type RecipeRow } from '../lib/data';
  import { legacyText } from '../lib/model';

  let { onchanged }: { onchanged: () => Promise<void> } = $props();

  // The list is fixed when the screen opens, so it doesn't reshuffle as recipes are converted
  const todo: RecipeRow[] = app.recipes.filter(r => !r.structured).sort((a, b) => a.title.localeCompare(b.title));
  let picked = $state<Record<string, boolean>>(Object.fromEntries(todo.map(r => [r.id, true])));
  let status = $state<Record<string, { state: 'waiting' | 'working' | 'done' | 'failed'; note?: string }>>({});
  let running = $state(false);
  let stopAsked = $state(false);

  const count = $derived(todo.filter(r => picked[r.id]).length);
  const done = $derived(Object.values(status).filter(s => s.state === 'done').length);
  const failed = $derived(Object.values(status).filter(s => s.state === 'failed').length);

  async function run() {
    if (!app.book) return;
    running = true; stopAsked = false;
    const queue = todo.filter(r => picked[r.id] && status[r.id]?.state !== 'done');
    for (const r of queue) status[r.id] = { state: 'waiting' };
    for (const r of queue) {
      if (stopAsked) { status[r.id] = { state: 'failed', note: 'Stopped' }; continue; }
      status[r.id] = { state: 'working' };
      try {
        const out = await structureRecipe(app.book.id, { kind: 'convert', text: legacyText(r.title, r.ingredients, r.steps) });
        await attachStructured(r, { ...out.recipe, title: r.title, to_confirm: [...out.recipe.to_confirm, ...out.warnings] });
        const n = out.recipe.to_confirm.length + out.warnings.length;
        status[r.id] = { state: 'done', note: `${out.recipe.steps.length} steps${n ? ` · ${n} to check` : ''}` };
      } catch (e) {
        const msg = (e as Error).message;
        status[r.id] = { state: 'failed', note: msg };
        if (/limit/i.test(msg)) stopAsked = true;    // daily limit: the rest would fail too
      }
    }
    running = false;
    await onchanged();
  }
</script>

<header class="topbar">
  <a class="iconbtn" href="#/" aria-label="Back to recipes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6 8.5 12l6 6"/></svg></a>
  <h1 class="grow" style="text-align:center">Convert my recipes</h1>
  <span style="width:44px"></span>
</header>

<main class="wrap stack">
  {#if !canEdit()}
    <p class="notice">Only the book’s owner and editors can convert recipes.</p>
  {:else if !todo.length}
    <p class="notice green">Every recipe is already in steps.</p>
  {:else}
    <p class="muted">Each recipe is split into steps with its ingredients, bowls and timings. Open each one afterwards to check it. Recipes with notes to check are marked in the list.</p>
    <p class="small muted">About 30 seconds per recipe. There’s a daily limit per person (60 by default), counted across adding and converting.</p>

    <ul class="card list">
      {#each todo as r (r.id)}
        <li>
          <label class="row grow">
            <input type="checkbox" bind:checked={picked[r.id]} disabled={running || status[r.id]?.state === 'done'} />
            <span class="grow">
              <span class="t">{r.title}</span>
              <span class="small muted">{r.steps.length} steps as text</span>
            </span>
          </label>
          <span class={['state small', { ok: status[r.id]?.state === 'done', bad: status[r.id]?.state === 'failed' }]}>
            {#if status[r.id]?.state === 'working'}<span class="spinner mini"></span>{:else if status[r.id]?.state === 'done'}✓ {status[r.id]?.note}{:else if status[r.id]?.state === 'failed'}{status[r.id]?.note}{:else if status[r.id]?.state === 'waiting'}Waiting{/if}
          </span>
        </li>
      {/each}
    </ul>
    {#if done || failed}
      <p class="small" role="status">{done} converted{failed ? `, ${failed} not converted` : ''}.{#if !running && done}{' '}<a href="#/">Back to recipes</a>{/if}</p>
    {/if}
  {/if}
</main>

{#if canEdit() && todo.length}
  <div class="bottombar"><div>
    {#if running}
      <button class="btn block" onclick={() => (stopAsked = true)} disabled={stopAsked}>{stopAsked ? 'Stopping after this one…' : 'Stop'}</button>
    {:else}
      <button class="btn primary block" onclick={run} disabled={!count}>Convert {count} recipe{count === 1 ? '' : 's'}</button>
    {/if}
  </div></div>
{/if}

<style>
  .list { list-style: none; margin: 0; padding: 4px 14px; }
  .list li { display: flex; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--line); }
  .list li:last-child { border: none; }
  .list input { width: 20px; height: 20px; accent-color: var(--green); flex: none; }
  .t { display: block; font-weight: 600; }
  .t + .small { display: block; }
  .state { text-align: right; max-width: 45%; color: var(--muted); }
  .state.ok { color: var(--green); } .state.bad { color: var(--red); }
  .mini { width: 18px; height: 18px; border-width: 2px; display: inline-block; }
</style>
