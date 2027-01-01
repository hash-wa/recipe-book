<script lang="ts">
  import { app, canEdit, go, toast } from '../lib/state.svelte';
  import { structureRecipe } from '../lib/data';
  import { hasProgress } from '../lib/cook';
  import { planRecipe } from '../lib/schedule';
  import PlanTimeline from './PlanTimeline.svelte';
  import Dish from './Dish.svelte';
  import Heart from './Heart.svelte';
  import { visibleTags } from '../lib/favorite';
  import ClaudeChat from './ClaudeChat.svelte';
  import type { StructuredRecipe } from '../lib/model';
  import { recipeLinks, linkLabel, deriveIngredients, fmtMinutes, ingredientLabel, legacyText, recipeTotals } from '../lib/model';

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

  /** One quiet line of facts per step: what it waits for, the tools, oven and time. */
  function stepFacts(i: number): { icon: string; text: string; label: string }[] {
    const st = s!.steps[i]!;
    const f: { icon: string; text: string; label: string }[] = [];
    if (st.after.length) f.push({ icon: '↳', text: `after ${st.after.join(', ')}`, label: 'Needs steps' });
    for (const e of st.equipment) f.push({ icon: /bowl/i.test(e) ? '🥣' : '🍳', text: e, label: 'Equipment' });
    if (st.oven) f.push({ icon: '🔥', text: `${st.oven.temp}°${st.oven.unit}`, label: 'Oven' });
    if (st.active_minutes) f.push({ icon: '✋', text: fmtMinutes(st.active_minutes), label: 'Hands-on' });
    if (st.wait_minutes) f.push({ icon: st.wait_unattended ? '⏳' : '👀', text: fmtMinutes(st.wait_minutes), label: st.wait_unattended ? 'Waiting, free to do other things' : 'Watching' });
    return f;
  }
</script>

<header class="rtop">
  <a class="iconbtn" href="#/" aria-label="Back to recipes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6 8.5 12l6 6"/></svg></a>
  <span class="grow"></span>
  {#if r}<Heart {r} cls="top" />{/if}
  {#if r && canEdit()}<a class="iconbtn" href="#/r/{r.id}/edit" aria-label="Edit recipe"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5h4l10-10a2.8 2.8 0 0 0-4-4l-10 10Z" /><path d="m13 7 4 4" /></svg></a>{/if}
</header>

{#if !r}
  <main class="wrap" style="padding-top:80px"><p class="muted">This recipe isn’t in the book. It may have been moved to the trash.</p></main>
{:else}
  <Dish id={r.id} src={app.photos.get(r.id)} cls={app.photos.get(r.id) ? 'rhero' : 'rhero short'} />
  <main class="wrap stack sheet">
    <h1 class="title">{r.title}</h1>
    <div class="pills">
      {#if plan?.total}<span class="pill" title="Ready in"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>{fmtMinutes(plan.total)}</span>{/if}
      {#if totals?.active}<span class="pill" title="Hands-on"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5v-1a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.9-2.5L4.5 14a1.5 1.5 0 0 1 2.4-1.8L8 13.5" /></svg>{fmtMinutes(totals.active)} hands-on</span>{/if}
      {#if totals?.bowls}<span class="pill" title="Bowls"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11h17a8.5 8.5 0 0 1-17 0Z" /><path d="M9 20h6" /></svg>{totals.bowls} bowl{totals.bowls > 1 ? 's' : ''}</span>{/if}
      {#if totals?.oven}<span class="pill" title="Oven">🔥 {totals.oven.temp}°{totals.oven.unit}</span>{/if}
      {#if s?.yield_amount}<span class="pill" title="Makes">{s.yield_amount} {s.yield_unit ?? ''}</span>{/if}
    </div>
    {#if visibleTags(r.tags).length || links.length}
      <div class="chips">
        {#each visibleTags(r.tags) as t (t)}<span class="chip green">{t}</span>{/each}
        {#each links as u (u)}
          <a class="chip link" href={u} target="_blank" rel="noopener noreferrer" aria-label={`${linkLabel(u).kind === 'video' ? 'Video' : 'Original recipe'} on ${linkLabel(u).site}`}>{linkLabel(u).kind === 'video' ? '▶' : '↗'} {linkLabel(u).site}</a>
        {/each}
      </div>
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
      {#if s.to_confirm.length}
        <div class="notice">
          <strong>Worth checking:</strong>
          <ul>{#each s.to_confirm as c, i (i)}<li>{c}</li>{/each}</ul>
        </div>
      {/if}

      <div class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'steps'} onclick={() => (tab = 'steps')}>Steps</button>
        <button role="tab" aria-selected={tab === 'ingredients'} onclick={() => (tab = 'ingredients')}>Ingredients</button>
        <button role="tab" aria-selected={tab === 'plan'} onclick={() => (tab = 'plan')}>Plan</button>
      </div>

      {#if tab === 'steps'}
        <ol class="steps">
          {#each s.steps as st, i (i)}
            <li class="card step">
              <div class="row"><span class="n">{i + 1}</span><h3 class="grow">{st.title ?? `Step ${i + 1}`}</h3></div>
              {#if stepFacts(i).length}<p class="facts">{#each stepFacts(i) as f, j (j)}<span title={f.label}><span aria-hidden="true">{f.icon}</span> <span class="sr-only">{f.label}:</span>{f.text}</span>{/each}</p>{/if}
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
      <div class="bottombar startbar"><div>
        <a class="btn dark start" href="#/r/{r.id}/cook"><span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 6.5v11l9-5.5Z" /></svg></span>{hasProgress(r.id, s) ? 'Resume cooking' : 'Start cooking'}</a>
      </div></div>
    {/if}
  </main>
{/if}

<style>
  .rtop { position: fixed; top: 0; left: 0; right: 0; z-index: 6; display: flex; padding: 12px 16px; padding-top: max(12px, env(safe-area-inset-top)); max-width: 720px; margin: 0 auto; pointer-events: none; }
  .rtop { gap: 8px; }
  .rtop :global(.heart.top) { pointer-events: auto; width: 44px; height: 44px; border-radius: 14px; }
  .rtop .iconbtn { pointer-events: auto; background: rgba(255,255,255,.85); border-color: rgba(255,255,255,.6); backdrop-filter: blur(8px); }
  :global(.rhero) { height: 300px; max-width: 720px; margin: 0 auto; }
  :global(.rhero.short) { height: 190px; }
  .sheet { position: relative; margin-top: -26px; background: var(--bg); border-radius: 26px 26px 0 0; padding-top: 22px; }
  .title { font-size: 24px; font-weight: 600; line-height: 1.25; }
  .pills { display: flex; flex-wrap: wrap; gap: 6px; }
  .pill { height: 32px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--line); font-size: 13px; color: var(--muted); display: inline-flex; align-items: center; gap: 5px; }
  .pill svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .startbar > div { justify-content: center; }
  .start { height: 58px; padding: 0 26px 0 7px; gap: 14px; font-size: 16px; }
  .play { width: 44px; height: 44px; border-radius: 50%; background: var(--green); display: grid; place-items: center; }
  .play svg { width: 18px; height: 18px; fill: #fff; }
  .facts { margin: 0; display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 14px; color: var(--muted); }
  .link { text-decoration: none; color: var(--green-dark); background: var(--card); }
  .link:hover { background: #fff; }
  .plain { margin: 0; padding-left: 20px; display: grid; gap: 6px; }
  .tabs { display: grid; grid-template-columns: 1fr 1fr 1fr; border-bottom: 1px solid var(--line); }
  .tabs button { white-space: nowrap; height: 46px; border: none; border-bottom: 2px solid transparent; margin-bottom: -1px; background: none; font-weight: 500; color: var(--muted); cursor: pointer; }
  .tabs button[aria-selected='true'] { color: var(--ink); font-weight: 600; border-bottom-color: var(--green); }
  .steps { list-style: none; margin: 0; padding: 0; display: grid; }
  .step { padding: 16px 0; display: grid; gap: 8px; background: none; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; box-shadow: none; }
  .step:last-child { border-bottom: 0; }
  .step p { margin: 0; color: #555; }
  .n { width: 30px; height: 30px; border-radius: 9px; background: var(--soft); color: var(--ink); display: grid; place-items: center; font-weight: 600; font-size: 14px; flex: none; }
  .ings { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .ings li { padding: 7px 12px; background: var(--soft); border-radius: 10px; font-size: 15px; }
  .total { list-style: none; margin: 0; padding: 4px 18px; }
  .total li { display: flex; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--line); align-items: baseline; }
  .total li:last-child { border: none; }
  .notes { padding: 14px; } .notes p { margin: 6px 0 0; white-space: pre-line; }
</style>
