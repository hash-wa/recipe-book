<script lang="ts">
  import NavBar from './NavBar.svelte';
  import Dish from './Dish.svelte';
  import { fmtMinutes, recipeTotals } from '../lib/model';
  import { planRecipe } from '../lib/schedule';
  import type { RecipeRow } from '../lib/data';
  import { app, go } from '../lib/state.svelte';
  import { planRecipes } from '../lib/schedule';
  import PlanTimeline from './PlanTimeline.svelte';

  let { ids }: { ids: string[] } = $props();

  const choices = $derived(app.recipes.filter(r => r.structured).sort((a, b) => a.title.localeCompare(b.title)));
  const picked = $derived(ids.map(id => app.recipes.find(r => r.id === id)).filter(r => r?.structured));
  const plan = $derived(picked.length ? planRecipes(picked.map(r => r!.structured!)) : null);
  const waiting = $derived(app.recipes.filter(r => !r.structured).length);

  let eatAt = $state('');
  const readyAt = $derived.by(() => {
    if (!eatAt) return null;
    const [h, m] = eatAt.split(':').map(Number);
    const d = new Date(); d.setHours(h!, m!, 0, 0);
    if (plan && d.getTime() - plan.total * 60_000 < Date.now() - 60_000) d.setDate(d.getDate() + 1);   // that time has passed: tomorrow
    return d;
  });

  function meta(r: RecipeRow): string {
    const t = recipeTotals(r.structured!);
    return [`${fmtMinutes(planRecipe(r.structured!).total)} ready`, t.active ? `${fmtMinutes(t.active)} hands-on` : ''].filter(Boolean).join(' · ');
  }

  function toggle(id: string) {
    const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
    go(`#/meal/${next.join(',')}`);
  }
</script>

<header class="topbar">
  <a class="iconbtn" href="#/" aria-label="Back to recipes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6 8.5 12l6 6"/></svg></a>
  <h1 class="grow" style="text-align:center">Plan a meal</h1>
  <span style="width:44px"></span>
</header>

<main class="wrap stack">
  <p class="muted">Pick the dishes to cook together. The plan fits them around one cook and one oven so they’re ready at the same time.</p>
  {#if !choices.length}
    <p class="notice">No recipes are in steps yet. Convert one first.</p>
  {:else}
    <ul class="pick" aria-label="Recipes">
      {#each choices as r (r.id)}
        <li>
          <label class={[ids.includes(r.id) && `on r${ids.indexOf(r.id) % 4}`]}>
            <Dish id={r.id} src={app.photos.get(r.id)} cls="thumb" />
            <span class="grow"><span class="title">{r.title}</span><span class="small muted sub">{meta(r)}</span></span>
            <input type="checkbox" checked={ids.includes(r.id)} onchange={() => toggle(r.id)} />
          </label>
        </li>
      {/each}
    </ul>
    {#if waiting}<p class="small muted">{waiting} recipe{waiting > 1 ? 's aren’t' : ' isn’t'} in steps yet, so {waiting > 1 ? 'they’re' : 'it’s'} not listed.</p>{/if}
  {/if}

  {#if plan && picked.length}
    <label class="field eat"><span>Eat at (optional)</span>
      <input class="input" type="time" bind:value={eatAt} />
    </label>
    {#if readyAt}<p><strong>Start at {readyAt && new Date(readyAt.getTime() - plan.total * 60_000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</strong></p>{/if}
    <PlanTimeline {plan} recipes={picked.map(r => r!.structured!)} {readyAt} colors={picked.length > 1} />
    {#if picked.length === 1}
      <a class="btn block" href="#/r/{picked[0]!.id}/cook">▶ Cook {picked[0]!.title}</a>
    {:else}
      <p class="small muted">Cook mode runs one recipe at a time for now. Keep this plan open beside it to know when to start each dish.</p>
    {/if}
  {/if}
</main>

<NavBar here="meal" />

<style>
  .pick { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .pick label { display: flex; align-items: center; gap: 12px; padding: 8px 14px 8px 8px; background: var(--soft); border-radius: 18px; cursor: pointer; transition: background .15s; }
  .pick label.on { background: color-mix(in srgb, var(--c) 10%, var(--bg)); }
  .pick label.on input { background: var(--c); }
  .pick :global(.thumb) { width: 52px; height: 52px; border-radius: 14px; flex: none; }
  .pick label.on :global(.thumb) { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--c); }
  .sub { display: block; }
  .title { display: block; font-weight: 600; line-height: 1.25; }
  .r0 { --c: #E4642B; } .r1 { --c: #2F7A5B; } .r2 { --c: #3D5A99; } .r3 { --c: #8A3D7A; }
  .eat { max-width: 200px; }
</style>
