<script lang="ts">
  import { fmtMinutes, type StructuredRecipe } from '../lib/model';
  import { clock, wallTime, type Plan } from '../lib/schedule';

  let { plan, recipes, readyAt = null, colors = false }: {
    plan: Plan; recipes: StructuredRecipe[]; readyAt?: Date | null; colors?: boolean;
  } = $props();

  const pct = (m: number) => (plan.total ? (m / plan.total) * 100 : 0);
  const when = (m: number) => (readyAt ? wallTime(m, readyAt, plan.total) : clock(m));
  const name = (ri: number, si: number) => recipes[ri]!.steps[si]!.title ?? recipes[ri]!.steps[si]!.text.split(/[.!]/)[0];
  const saved = $derived(plan.sequential - plan.total);
</script>

<div class="summary">
  <div><strong>{fmtMinutes(plan.total)}</strong><span>ready in</span></div>
  <div><strong>{fmtMinutes(plan.handsOn)}</strong><span>hands-on</span></div>
  {#if plan.bowls.listed}<div><strong>{plan.bowls.atOnce}</strong><span>bowl{plan.bowls.atOnce === 1 ? '' : 's'} at once</span></div>{/if}
</div>
{#if colors && recipes.length > 1}
  <ul class="ready">
    {#each recipes as r, ri (ri)}
      <li class={`r${ri % 4}`}><span class="dot"></span><span class="grow">{r.title}</span><strong>ready {when(plan.readyAt[ri] ?? 0)}</strong></li>
    {/each}
  </ul>
  {#if Math.max(...plan.readyAt) - Math.min(...plan.readyAt) > 10 && plan.ovenChanges.length}
    <p class="small muted">They need different oven temperatures, so one is done first. Choose dishes that keep warm or rest well to go first.</p>
  {/if}
{/if}
{#if saved > 0}<p class="small muted">Overlapping steps saves {fmtMinutes(saved)} over doing them one after another ({fmtMinutes(plan.sequential)}).</p>{/if}

{#if plan.bowls.reuse.length || plan.ovenChanges.length || plan.steps.some(s => s.estimated)}
  <ul class="tips">
    {#each plan.bowls.reuse as b, i (i)}
      <li>🥣 Wash the <strong>{b.free}</strong> after {colors ? `${recipes[b.recipe]!.title} ` : ''}step {b.freeAfterStep + 1} and use it for step {b.forStep + 1} instead of the {b.use}.</li>
    {/each}
    {#each plan.ovenChanges as o, i (i)}
      <li>🔥 Change the oven from {o.from} to {o.to} at {when(o.at)}.</li>
    {/each}
    {#if plan.steps.some(s => s.estimated)}<li class="muted">Steps marked * have no hands-on time yet, so {fmtMinutes(3)} is assumed. Add times in the editor for a better plan.</li>{/if}
  </ul>
{/if}

<ol class="timeline" aria-label="Plan">
  {#each plan.steps as s (s.recipe + ':' + s.step)}
    <li class={colors ? `r${s.recipe % 4}` : ''}>
      <span class="t">{when(s.start)}</span>
      <span class="what">
        <span class="name">{#if colors}<span class="dot"></span>{/if}{s.step + 1}. {name(s.recipe, s.step)}{s.estimated ? ' *' : ''}</span>
        <span class="track" aria-hidden="true">
          <span class="active" style="left:{pct(s.start)}%;width:{Math.max(1, pct(s.activeEnd - s.start))}%"></span>
          {#if s.end > s.activeEnd}<span class="wait" style="left:{pct(s.activeEnd)}%;width:{pct(s.end - s.activeEnd)}%"></span>{/if}
        </span>
        <span class="small muted">{fmtMinutes(s.activeEnd - s.start)} hands-on{s.end > s.activeEnd ? ` · then ${fmtMinutes(s.end - s.activeEnd)} waiting` : ''}</span>
      </span>
    </li>
  {/each}
  <li class="done"><span class="t">{when(plan.total)}</span><span class="what"><span class="name">Ready</span></span></li>
</ol>

<style>
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); gap: 8px; }
  .summary div { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; }
  .summary strong { display: block; font-family: var(--head); font-size: 20px; }
  .summary span { font-size: 13px; color: var(--muted); }
  .ready { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .ready li { display: flex; align-items: center; gap: 8px; font-size: 14px; }
  .tips { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 14px; }
  .tips li { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 8px 12px; }
  .timeline { list-style: none; margin: 0; padding: 0; }
  .timeline li { display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); }
  .t { font-variant-numeric: tabular-nums; font-weight: 600; font-size: 14px; color: var(--muted); padding-top: 1px; }
  .what { display: grid; gap: 4px; min-width: 0; }
  .name { font-weight: 600; display: flex; align-items: center; gap: 6px; }
  .track { position: relative; height: 8px; background: var(--soft); border-radius: 4px; overflow: hidden; }
  .track span { position: absolute; top: 0; bottom: 0; }
  .active { background: var(--green); border-radius: 4px; }
  .wait { background: repeating-linear-gradient(45deg, var(--green-soft), var(--green-soft) 4px, #cfe0d6 4px, #cfe0d6 8px); }
  .done .name { color: var(--green-dark); }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--c); flex: none; }
  .r0 { --c: #2F6B4E; } .r1 { --c: #B4530F; } .r2 { --c: #3D5A99; } .r3 { --c: #8A3D7A; }
  li[class^='r'] .active { background: var(--c); }
  li[class^='r'] .wait { background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--c) 18%, white), color-mix(in srgb, var(--c) 18%, white) 4px, color-mix(in srgb, var(--c) 32%, white) 4px, color-mix(in srgb, var(--c) 32%, white) 8px); }
</style>
