<script lang="ts">
  import { app, canEdit, go, toast } from '../lib/state.svelte';
  import { structureRecipe } from '../lib/data';
  import { hasProgress } from '../lib/cook';
  import { planRecipe } from '../lib/schedule';
  import PlanTimeline from './PlanTimeline.svelte';
  import ClaudeChat from './ClaudeChat.svelte';
  import type { StructuredRecipe } from '../lib/model';
  import { recipeLinks, linkLabel, deriveIngredients, fmtMinutes, ingredientLabel, isStale, legacyText, recipeTotals } from '../lib/model';

  let { id }: { id: string } = $props();
  const r = $derived(app.recipes.find(x => x.id === id));
  const s = $derived(r?.structured ?? null);
  const links = $derived(r ? recipeLinks(r) : []);
  const totals = $derived(s ? recipeTotals(s) : null);
  const list = $derived(s ? deriveIngredients(s) : []);
  let tab = $state<'steps' | 'ingredients' | 'plan'>('steps');
  const plan = $derived(s ? planRecipe(s) : null);
  let converting = $state(false);

  async function convert() {
    if (!r || !app.book) return;
    converting = true;
    try {
      const out = await structureRecipe(app.book.id, { kind: 'convert', text: legacyText(r.title, r.ingredients, r.steps) });
      app.draft = { recipe: { ...out.recipe, title: r.title }, tags: r.tags, links: recipeLinks(r), forId: r.id, warnings: out.warnings };
      go(`#/r/${r.id}/edit`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      converting = false;
    }
  }

  let chat = $state(false);
  function fromChat(out: { recipe: StructuredRecipe; warnings: string[] }) {
    if (!r) return;
    app.draft = { recipe: { ...out.recipe, title: r.title }, tags: r.tags, links: recipeLinks(r), forId: r.id, warnings: out.warnings };
    go(`#/r/${r.id}/edit`);
  }

  function stepChips(i: number): string[] {
    const st = s!.steps[i]!;
    return [
      st.after.length ? `After step${st.after.length > 1 ? 's' : ''} ${st.after.join(' and ')}` : '',
      ...st.equipment,
      st.oven ? `Oven ${st.oven.temp}°${st.oven.unit}` : '',
      st.active_minutes ? `Hands-on ${fmtMinutes(st.active_minutes)}` : '',
      st.wait_minutes ? `${st.wait_unattended ? 'Waiting' : 'Watching'} ${fmtMinutes(st.wait_minutes)}` : ''
    ].filter(Boolean);
  }
</script>

<header class="topbar">
  <a class="btn ghost small" href="#/">← Recipes</a>
  <span class="grow"></span>
  {#if r && canEdit()}<a class="btn small" href="#/r/{r.id}/edit">Edit</a>{/if}
</header>

{#if !r}
  <main class="wrap"><p class="muted">This recipe isn’t in the book. It may have been moved to the trash.</p></main>
{:else}
  <main class="wrap stack">
    {#if app.photos.get(r.id)}<img class="hero" src={app.photos.get(r.id)} alt="" referrerpolicy="no-referrer" />{/if}
    <h1>{r.title}</h1>
    <div class="chips">
      {#if s?.yield_amount}<span class="chip">{s.yield_amount} {s.yield_unit ?? ''}</span>{/if}
      {#if plan?.total}<span class="chip">Ready in {fmtMinutes(plan.total)}</span>{/if}
      {#if totals?.bowls}<span class="chip">{totals.bowls} bowl{totals.bowls > 1 ? 's' : ''}</span>{/if}
      {#if totals?.oven}<span class="chip">Oven {totals.oven.temp}°{totals.oven.unit}</span>{/if}
      {#each r.tags as t (t)}<span class="chip green">{t}</span>{/each}
    </div>
    {#if links.length}
      <ul class="links" aria-label="Original recipe links">
        {#each links as u (u)}
          <li><a href={u} target="_blank" rel="noopener noreferrer">{linkLabel(u).kind === "video" ? "▶ Video" : "Original recipe"} <span class="muted">· {linkLabel(u).site}</span> ↗</a></li>
        {/each}
      </ul>
    {/if}
    {#if chat}<ClaudeChat source={{ kind: "text", text: legacyText(r.title, r.ingredients, r.steps) }} onresult={fromChat} oncancel={() => (chat = false)} />{/if}

    {#if !s}
      <div class="notice">
        <strong>Not in steps yet.</strong> Converting splits it into steps that each list their ingredients, bowls and timings. You check it before it’s saved.
        {#if canEdit()}
          <div style="margin-top:10px"><button class="btn primary small" onclick={convert} disabled={converting}>{converting ? 'Converting… (about 30 s)' : 'Convert to steps'}</button> <button class="btn ghost small" onclick={() => (chat = !chat)}>Free: use my Claude.ai chat</button></div>
        {/if}
      </div>
      <section class="stack">
        <h2>Ingredients</h2>
        <ul class="plain">{#each r.ingredients as l, i (i)}<li>{l}</li>{/each}</ul>
        <h2>Steps</h2>
        <ol class="plain num">{#each r.steps as l, i (i)}<li>{l}</li>{/each}</ol>
      </section>
    {:else}
      {#if isStale(r)}
        <div class="notice">
          <strong>Edited in the classic app since these steps were made.</strong> The steps below may be out of date.
          {#if canEdit()}<div style="margin-top:10px"><button class="btn small" onclick={convert} disabled={converting}>{converting ? 'Converting…' : 'Redo the steps from the latest text'}</button> <button class="btn ghost small" onclick={() => (chat = !chat)}>Free: use my Claude.ai chat</button></div>{/if}
        </div>
      {/if}
      {#if s.to_confirm.length}
        <div class="notice">
          <strong>Worth checking:</strong>
          <ul>{#each s.to_confirm as c, i (i)}<li>{c}</li>{/each}</ul>
        </div>
      {/if}

      <div class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'steps'} onclick={() => (tab = 'steps')}>Steps</button>
        <button role="tab" aria-selected={tab === 'ingredients'} onclick={() => (tab = 'ingredients')}>Ingredients ({list.length})</button>
        <button role="tab" aria-selected={tab === 'plan'} onclick={() => (tab = 'plan')}>Plan</button>
      </div>

      {#if tab === 'steps'}
        <ol class="steps">
          {#each s.steps as st, i (i)}
            <li class="card step">
              <div class="row"><span class="n">{i + 1}</span><h3 class="grow">{st.title ?? `Step ${i + 1}`}</h3></div>
              {#if stepChips(i).length}<div class="chips">{#each stepChips(i) as c, j (j)}<span class="chip">{c}</span>{/each}</div>{/if}
              {#if st.ingredients.length}
                <ul class="ings">{#each st.ingredients as g, j (j)}<li>{ingredientLabel(g)}</li>{/each}</ul>
              {/if}
              {#if st.text}<p>{st.text}</p>{/if}
            </li>
          {/each}
        </ol>
      {:else if tab === 'plan' && plan}
        <section class="stack"><PlanTimeline {plan} recipes={[s]} /></section>
      {:else}
        <ul class="card total">
          {#each list as t (t.item + t.unit)}
            <li><span class="grow">{t.label}</span><span class="small muted">step {t.uses.map(u => u.step).join(', ')}</span></li>
          {/each}
        </ul>
      {/if}
      {#if s.notes}<div class="card notes"><h3>Notes</h3><p>{s.notes}</p></div>{/if}
      <div class="bottombar"><div>
        <a class="btn primary grow" href="#/r/{r.id}/cook">{hasProgress(r.id, s) ? '▶ Resume cooking' : '▶ Start cooking'}</a>
      </div></div>
    {/if}
  </main>
{/if}

<style>
  .links { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 14px; }
  .hero { width: 100%; max-height: 280px; object-fit: cover; border-radius: var(--radius); }
  .plain { margin: 0; padding-left: 20px; display: grid; gap: 6px; }
  .tabs { display: grid; grid-template-columns: 1fr 1fr 1fr; background: var(--soft); border-radius: 12px; padding: 3px; }
  .tabs button { height: 38px; border: none; border-radius: 9px; background: none; font-weight: 500; color: var(--muted); cursor: pointer; }
  .tabs button[aria-selected='true'] { background: var(--card); color: var(--ink); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
  .steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
  .step { padding: 14px; display: grid; gap: 10px; }
  .step p { margin: 0; }
  .n { width: 28px; height: 28px; border-radius: 50%; background: var(--green); color: #fff; display: grid; place-items: center; font-weight: 600; font-size: 14px; flex: none; }
  .ings { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .ings li { padding: 6px 10px; background: var(--bg); border-radius: 8px; }
  .total { list-style: none; margin: 0; padding: 4px 14px; }
  .total li { display: flex; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--line); align-items: baseline; }
  .total li:last-child { border: none; }
  .notes { padding: 14px; } .notes p { margin: 6px 0 0; white-space: pre-line; }
</style>
