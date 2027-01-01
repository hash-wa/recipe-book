<script lang="ts">
  import { tick } from 'svelte';
  import { app, canEdit, go, toast } from '../lib/state.svelte';
  import { structureRecipe } from '../lib/data';
  import { SCALES, gatherList, hasProgress, loadProgress, saveProgress } from '../lib/cook';
  import { planOrder, planRecipe } from '../lib/schedule';
  import { loadUnits, saveUnits, viewRecipe, type Units } from '../lib/units';
  import PlanTimeline from './PlanTimeline.svelte';
  import Dish from './Dish.svelte';
  import Heart from './Heart.svelte';
  import CookNotes from './CookNotes.svelte';
  import { visibleTags } from '../lib/favorite';
  import ClaudeChat from './ClaudeChat.svelte';
  import type { StructuredRecipe } from '../lib/model';
  import { recipeLinks, linkLabel, deriveIngredients, fmtMinutes, formatAmount, ingredientLabel, legacyText, recipeTotals } from '../lib/model';

  let { id }: { id: string } = $props();
  const r = $derived(app.recipes.find(x => x.id === id));
  const s = $derived(r?.structured ?? null);
  const links = $derived(r ? recipeLinks(r) : []);

  // What you see: scaled and in your units. Times and the plan come from the recipe itself.
  let scale = $state(1);
  let units = $state<Units>(loadUnits());
  $effect.pre(() => { if (r && s) scale = loadProgress(r.id, s).scale; });
  function setScale(k: number) {
    scale = k;
    if (r && s) { const p = loadProgress(r.id, s); saveProgress(r.id, { ...p, scale: k }); }   // cook mode starts at this size
  }
  const si = $derived(Math.max(0, SCALES.indexOf(scale as (typeof SCALES)[number])));
  function setUnits(u: Units) { units = u; saveUnits(u); }
  const v = $derived(s ? viewRecipe(s, scale, units) : null);

  const totals = $derived(v ? recipeTotals(v) : null);
  const list = $derived(v ? deriveIngredients(v) : []);
  const gather = $derived(v ? gatherList(v) : null);
  let tab = $state<'steps' | 'ingredients' | 'plan'>('steps');
  let tabsEl: HTMLDivElement | undefined = $state();
  let tabsMark: HTMLDivElement | undefined = $state();
  /** Switching tabs keeps your place: if the tabs are pinned at the top, the new tab starts right under them. */
  async function pick(t: typeof tab, jump = false) {
    if (t === tab && !jump) return;
    const top = tabsEl ? parseFloat(getComputedStyle(tabsEl).top) || 0 : 0;
    const pinned = !!tabsMark && tabsMark.getBoundingClientRect().top < top;
    tab = t;
    await tick();
    if ((pinned || jump) && tabsMark) scrollTo({ top: tabsMark.getBoundingClientRect().top + window.scrollY - top, behavior: 'instant' });
  }
  const plan = $derived(s ? planRecipe(s) : null);
  let converting = $state(false);
  let showChecks = $state(false);
  let scrollY = $state(0);
  /** When the sliding page reaches the top buttons, the bar turns solid (sooner when there's no photo, since that header is shorter). */
  const solidAt = $derived(app.photos.get(id) ? 204 : 94);

  /** Steps the plan fits into this step's wait, so the quickest order shows in the list too. */
  function meanwhile(i: number): number[] {
    if (!plan) return [];
    const me = plan.steps.find(p => p.step === i);
    if (!me || me.end <= me.activeEnd) return [];
    return plan.steps.filter(p => p.step !== i && p.start >= me.activeEnd && p.start < me.end).map(p => p.step + 1);
  }
  const order = $derived(plan ? planOrder(plan) : []);
  const reordered = $derived(order.some((x, k) => x !== k));
  const ovenStep = $derived(s ? s.steps.findIndex(x => x.oven) : -1);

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
    const st = v!.steps[i]!;
    const f: { icon: string; text: string; label: string }[] = [];
    if (st.after.length) f.push({ icon: '↳', text: `after ${st.after.join(', ')}`, label: 'Needs steps' });
    for (const e of st.equipment) f.push({ icon: /bowl/i.test(e) ? '🥣' : '🍳', text: e, label: 'Equipment' });
    if (st.oven) f.push({ icon: '🔥', text: `${st.oven.temp}°${st.oven.unit}`, label: 'Oven' });
    if (st.active_minutes) f.push({ icon: '✋', text: fmtMinutes(st.active_minutes), label: 'Hands-on' });
    if (st.wait_minutes) f.push({ icon: st.wait_unattended ? '⏳' : '👀', text: fmtMinutes(st.wait_minutes), label: st.wait_unattended ? 'Waiting, free to do other things' : 'Watching' });
    return f;
  }
  const toolIcon = (e: string) => (/bowl/i.test(e) ? '🥣' : /tin|tray|sheet|dish|pan/i.test(e) ? '🍳' : '🔧');
  const UNITS: [Units, string][] = [['asis', 'As written'], ['metric', 'Metric'], ['us', 'US']];
</script>

<svelte:window bind:scrollY />
<header class={['rtop', { solid: scrollY > solidAt }]}>
  <a class="iconbtn" href="#/" aria-label="Back to recipes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6 8.5 12l6 6"/></svg></a>
  <span class="grow toptitle" aria-hidden={scrollY <= solidAt}>{r?.title ?? ''}</span>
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
    </div>

    {#if visibleTags(r.tags).length}
      <div class="tags">{#each visibleTags(r.tags) as t (t)}<span>#{t}</span>{/each}</div>
    {/if}
    {#if links.length}
      <p class="sources">
        {#each links as u (u)}<a href={u} target="_blank" rel="noopener noreferrer">{linkLabel(u).kind === 'video' ? '▶ Video' : '↗ Original recipe'} <span class="site">{linkLabel(u).site}</span></a>{/each}
      </p>
    {/if}
    {#if chat}<ClaudeChat source={{ kind: "text", text: legacyText(r.title, r.ingredients, r.steps) }} onresult={fromChat} oncancel={() => (chat = false)} />{/if}

    <CookNotes {r} />

    {#if !s}
      <div class="notice">
        <strong>Not in steps yet.</strong> Converting splits it into steps that each list their ingredients, bowls and timings. You check it before it’s saved.
        {#if canEdit()}
          <div style="margin-top:10px"><button class="btn primary small" onclick={convert} disabled={converting}>{converting ? 'Converting… (about 30 s)' : 'Convert to steps'}</button> <button class="btn ghost small" onclick={() => (chat = !chat)}>Free: use my Claude.ai chat</button></div>
        {/if}
      </div>
      <section class="stack">
        <h2>Ingredients</h2>
        <ul class="total">{#each r.ingredients as l, i (i)}<li><span class="grow">{l}</span></li>{/each}</ul>
        <h2>Steps</h2>
        <ol class="legacy">{#each r.steps as l, i (i)}<li><span class="num">{i + 1}</span><span class="grow">{l}</span></li>{/each}</ol>
      </section>
    {:else if v}
      <div class="controls">
        <div class="stepper" role="group" aria-label="Amount to make">
          <button onclick={() => setScale(SCALES[si - 1]!)} disabled={si === 0} aria-label="Make less">−</button>
          <span aria-live="polite">{v.yield_amount ? `${formatAmount(v.yield_amount)} ${v.yield_unit ?? ''}` : `${formatAmount(scale)}× the recipe`}</span>
          <button onclick={() => setScale(SCALES[si + 1]!)} disabled={si === SCALES.length - 1} aria-label="Make more">+</button>
        </div>
        <div class="seg" role="radiogroup" aria-label="Units">
          {#each UNITS as [u, l] (u)}<button role="radio" aria-checked={units === u} class={{ on: units === u }} onclick={() => setUnits(u)}>{l}</button>{/each}
        </div>
      </div>
      {#if scale !== 1 || units !== 'asis'}<p class="small muted hint">Amounts {scale !== 1 ? `are ${formatAmount(scale)}×` : ''}{scale !== 1 && units !== 'asis' ? ' and ' : ''}{units !== 'asis' ? `in ${units === 'us' ? 'US' : 'metric'} units` : ''}; numbers in the step text aren’t changed.</p>{/if}

      {#if s.to_confirm.length}
        <button class="checkchip" aria-expanded={showChecks} onclick={() => (showChecks = !showChecks)}>⚠ {s.to_confirm.length} thing{s.to_confirm.length === 1 ? '' : 's'} to check {showChecks ? '▴' : '▾'}</button>
        {#if showChecks}<ul class="checks">{#each s.to_confirm as c, i (i)}<li>{c}</li>{/each}</ul>{/if}
      {/if}

      <section class="ready" aria-labelledby="ready-h">
        <h2 id="ready-h">Get ready</h2>
        {#if gather?.equipment.length}
          <div class="tools">{#each gather.equipment as e (e)}<span><span aria-hidden="true">{toolIcon(e)}</span> {e}</span>{/each}</div>
        {/if}
        <ul class="readylist">
          {#if gather?.oven}<li>🔥 Oven to <strong>{gather.oven.temp}°{gather.oven.unit}</strong>{ovenStep > 0 ? `, needed from step ${ovenStep + 1}` : ', from the start'}.</li>{/if}
          {#if plan && plan.bowls.listed}
            <li>🥣 <strong>{plan.bowls.atOnce} bowl{plan.bowls.atOnce === 1 ? '' : 's'}</strong> at once{plan.bowls.listed > plan.bowls.atOnce ? ` (${plan.bowls.listed} listed)` : ''}.</li>
            {#each plan.bowls.reuse as b, i (i)}<li class="muted">↻ Wash the {b.free} after step {b.freeAfterStep + 1} and use it for step {b.forStep + 1} instead of the {b.use}.</li>{/each}
          {/if}
          <li>🧂 <button class="linkbtn" onclick={() => pick('ingredients', true)}>{list.length} ingredient{list.length === 1 ? '' : 's'}</button> to set out.</li>
        </ul>
      </section>

      <div class="mark" bind:this={tabsMark} aria-hidden="true"></div>
      <div class="tabs" role="tablist" bind:this={tabsEl}>
        <button role="tab" aria-selected={tab === 'steps'} onclick={() => pick('steps')}>Steps</button>
        <button role="tab" aria-selected={tab === 'ingredients'} onclick={() => pick('ingredients')}>Ingredients</button>
        <button role="tab" aria-selected={tab === 'plan'} onclick={() => pick('plan')}>Plan</button>
      </div>
      <div class="tabpanel">

      {#if tab === 'steps'}
        {#if reordered}<p class="small order">⚡ Quickest order: {order.map(x => x + 1).join(' → ')}. Cook mode follows it.</p>{/if}
        <ol class="steps">
          {#each v.steps as st, i (i)}
            <li class="step">
              <div class="row"><span class="n">{i + 1}</span><h3 class="grow">{st.title ?? `Step ${i + 1}`}</h3></div>
              {#if stepFacts(i).length}<p class="facts">{#each stepFacts(i) as f, j (j)}<span title={f.label}><span aria-hidden="true">{f.icon}</span> <span class="sr-only">{f.label}:</span>{f.text}</span>{/each}</p>{/if}
              {#if st.ingredients.length}
                <ul class="ings">{#each st.ingredients as g, j (j)}<li>{ingredientLabel(g)}</li>{/each}</ul>
              {/if}
              {#if st.text}<p>{st.text}</p>{/if}
              {#if meanwhile(i).length}<p class="meanwhile">⏳ While it {st.wait_unattended ? 'waits' : 'cooks'} ({fmtMinutes(st.wait_minutes ?? 0)}): do step{meanwhile(i).length > 1 ? 's' : ''} {meanwhile(i).join(' → ')}.</p>{/if}
            </li>
          {/each}
        </ol>
      {:else if tab === 'plan' && plan}
        <section class="stack"><PlanTimeline {plan} recipes={[s]} /></section>
      {:else}
        <ul class="total">
          {#each list as t (t.item + t.unit)}
            <li><span class="grow">{t.label}</span><span class="small muted">step {t.uses.map(u => u.step).join(', ')}</span></li>
          {/each}
        </ul>
      {/if}
      </div>
      {#if s.notes}<div class="notes"><h3>From the recipe</h3><p>{s.notes}</p></div>{/if}
      <div class="bottombar startbar"><div>
        <a class="btn dark start" href="#/r/{r.id}/cook"><span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 6.5v11l9-5.5Z" /></svg></span>{hasProgress(r.id, s) ? 'Resume cooking' : 'Start cooking'}</a>
      </div></div>
    {/if}
  </main>
{/if}

<style>
  .rtop { transition: background .15s; align-items: center; }
  .rtop.solid { pointer-events: auto; background: color-mix(in srgb, #fff 95%, transparent); backdrop-filter: blur(10px); box-shadow: 0 6px 18px rgba(0,0,0,.06); max-width: none; }
  .toptitle { font-weight: 600; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0; transition: opacity .15s; }
  .rtop.solid .toptitle { opacity: 1; }
  .tags { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 13px; color: var(--muted); margin-top: 8px; }
  .sources { margin: 4px 0 0; font-size: 14px; display: flex; flex-wrap: wrap; gap: 4px 16px; }
  .sources a { font-weight: 600; text-decoration: none; }
  .site { color: var(--muted); font-size: 12px; font-weight: 400; }
  .controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
  .stepper { display: flex; align-items: center; background: var(--soft); border-radius: 12px; height: 42px; }
  .stepper button { width: 42px; height: 100%; border: 0; background: none; font-size: 20px; cursor: pointer; color: var(--ink); }
  .stepper button:disabled { color: #ccc; cursor: default; }
  .stepper span { min-width: 96px; text-align: center; font-weight: 600; font-size: 14px; }
  .seg { display: flex; background: var(--soft); border-radius: 12px; padding: 3px; }
  .seg button { height: 36px; padding: 0 12px; border: 0; border-radius: 9px; background: none; font-size: 13px; color: var(--muted); cursor: pointer; font-weight: 500; }
  .seg button.on { background: #fff; color: var(--ink); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
  .hint { margin: -4px 0 0; }
  .checkchip { justify-self: start; height: 34px; padding: 0 12px; border-radius: 99px; border: 0; background: var(--orange-soft); color: var(--orange); font-weight: 600; font-size: 13px; cursor: pointer; }
  .checks { margin: 0; padding: 10px 14px 10px 30px; background: var(--orange-soft); border-radius: 14px; font-size: 14px; display: grid; gap: 4px; }
  .ready { background: linear-gradient(135deg, #FFF4EC, #FFF9F3); border-radius: 20px; padding: 16px; display: grid; gap: 10px; }
  .ready h2 { font-size: 16px; }
  .tools { display: flex; flex-wrap: wrap; gap: 6px; }
  .tools > span { height: 32px; padding: 0 10px; border-radius: 10px; background: #fff; font-size: 13px; display: inline-flex; align-items: center; gap: 5px; box-shadow: 0 1px 3px rgba(120,60,20,.08); }
  .readylist { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; font-size: 14px; }
  .linkbtn { border: 0; background: none; padding: 0; font: inherit; color: var(--green-dark); font-weight: 600; text-decoration: underline; cursor: pointer; }
  .tabs { position: sticky; top: calc(62px + max(12px, env(safe-area-inset-top))); z-index: 4; box-shadow: 0 0 0 6px var(--bg); }
  .order { margin: 0; padding: 10px 14px; background: var(--green-soft); color: var(--green-dark); border-radius: 14px; font-weight: 500; }
  .meanwhile { font-size: 14px; color: var(--green-dark) !important; background: var(--green-soft); padding: 9px 12px; border-radius: 12px; font-weight: 500; }
  .notes h3 { font-size: 14px; }
  .mark { height: 0; }
  .mark + .tabs { margin-top: 0; }
  /* Tall enough that a short tab doesn't pull the page back up */
  .tabpanel { min-height: calc(100vh - 150px); display: grid; gap: 12px; align-content: start; }

  .rtop { position: fixed; top: 0; left: 0; right: 0; z-index: 6; display: flex; padding: 12px 16px; padding-top: max(12px, env(safe-area-inset-top)); max-width: 720px; margin: 0 auto; pointer-events: none; }
  .rtop { gap: 8px; }
  .rtop :global(.heart.top) { pointer-events: auto; width: 44px; height: 44px; border-radius: 14px; }
  .rtop .iconbtn { pointer-events: auto; background: rgba(255,255,255,.85); border-color: rgba(255,255,255,.6); backdrop-filter: blur(8px); }
  /* The photo stays put while the recipe slides up over it */
  :global(.rhero) { height: 300px; max-width: 720px; margin: 0 auto; position: sticky; top: 0; z-index: 0; }
  :global(.rhero.short) { height: 190px; }
  .sheet { position: relative; z-index: 1; margin-top: -26px; background: var(--bg); border-radius: 26px 26px 0 0; padding-top: 22px; }
  .title { font-size: 24px; font-weight: 600; line-height: 1.25; }
  .pills { display: flex; flex-wrap: wrap; gap: 6px; }
  .pill { height: 32px; padding: 0 11px; border-radius: 10px; background: var(--soft); font-size: 13px; color: #555; display: inline-flex; align-items: center; gap: 5px; }
  .pill svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .startbar > div { justify-content: center; }
  .start { height: 58px; padding: 0 26px 0 7px; gap: 14px; font-size: 16px; }
  .play { width: 44px; height: 44px; border-radius: 50%; background: var(--green); display: grid; place-items: center; }
  .play svg { width: 18px; height: 18px; fill: #fff; }
  .facts { margin: 0; display: flex; flex-wrap: wrap; gap: 6px; font-size: 13px; color: #555; }
  .facts > span { background: #fff; border-radius: 99px; padding: 4px 10px; }
  .legacy { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .legacy li { display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; background: #F8F7F4; border-radius: 20px; line-height: 1.5; }
  .legacy .num { width: 26px; height: 26px; flex: none; border-radius: 9px; background: var(--green); color: #fff; display: grid; place-items: center; font-weight: 600; font-size: 13px; margin-top: 1px; }
  .tabs { display: grid; grid-template-columns: 1fr 1fr 1fr; background: var(--soft); border-radius: 14px; padding: 4px; }
  .tabs button { white-space: nowrap; height: 40px; border: none; border-radius: 11px; background: none; font-weight: 500; color: var(--muted); cursor: pointer; }
  .tabs button[aria-selected='true'] { color: var(--ink); font-weight: 600; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
  .steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; counter-reset: none; }
  .step { padding: 16px; display: grid; gap: 10px; background: #F8F7F4; border: 0; border-radius: 20px; box-shadow: none; }
  
  .step p { margin: 0; color: #555; }
  .n { width: 32px; height: 32px; border-radius: 10px; background: var(--green); color: #fff; display: grid; place-items: center; font-weight: 600; font-size: 14px; flex: none; }
  .ings { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .ings li { padding: 8px 12px; background: #fff; border-radius: 12px; font-size: 15px; display: flex; gap: 8px; align-items: center; }
  .ings li::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--green); flex: none; }
  .total { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; background: none; border: 0; box-shadow: none; }
  .total li { display: flex; gap: 10px; padding: 12px 14px; background: #F8F7F4; border-radius: 14px; align-items: baseline; }
  
  .notes { padding: 16px; background: #F8F7F4; border: 0; box-shadow: none; border-radius: 20px; } .notes p { margin: 6px 0 0; white-space: pre-line; }
</style>
