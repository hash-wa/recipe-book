<script lang="ts">
  import { clearPanel, filters } from '../lib/filters.svelte';
  import { fmtMinutes } from '../lib/model';
  import { lockScroll } from '../lib/scrollLock';
  let { count, onclose }: { count: number; onclose: () => void } = $props();

  // Slider stops; the last one means "any"
  const TIME = [15, 30, 45, 60, 90, 120, null];
  const HANDS = [5, 10, 15, 20, 30, 45, null];
  const idx = (stops: (number | null)[], v: number | null) => Math.max(0, stops.indexOf(v) === -1 ? stops.length - 1 : stops.indexOf(v));
  const show = (v: number | null) => (v === null ? 'Any' : `${fmtMinutes(v)} or less`);

  let sheet: HTMLDivElement | undefined = $state();
  $effect(() => { sheet?.querySelector<HTMLElement>('input, button')?.focus(); });
  $effect(() => lockScroll());   // the recipes behind stay put while the panel is open
  function key(e: KeyboardEvent) { if (e.key === 'Escape') onclose(); }
</script>

<svelte:window onkeydown={key} />
<div class="backdrop" onclick={onclose} aria-hidden="true"></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="f-title" bind:this={sheet}>
  <div class="grab" aria-hidden="true"></div>
  <div class="head">
    <h2 id="f-title">Filters</h2>
    <button class="btn ghost small" onclick={clearPanel}>Reset</button>
  </div>

  <div class="group">
    <div class="row"><span class="lbl">Ready in</span><span class="val">{show(filters.time)}</span></div>
    <input type="range" min="0" max={TIME.length - 1} step="1" value={idx(TIME, filters.time)} aria-label="Ready in at most" aria-valuetext={show(filters.time)}
      oninput={e => (filters.time = TIME[+e.currentTarget.value] ?? null)} />
    <div class="ticks" aria-hidden="true"><span>15 min</span><span>1 h</span><span>Any</span></div>
  </div>

  <div class="group">
    <div class="row"><span class="lbl">Hands-on</span><span class="val">{show(filters.handsOn)}</span></div>
    <input type="range" min="0" max={HANDS.length - 1} step="1" value={idx(HANDS, filters.handsOn)} aria-label="Hands-on time at most" aria-valuetext={show(filters.handsOn)}
      oninput={e => (filters.handsOn = HANDS[+e.currentTarget.value] ?? null)} />
    <div class="ticks" aria-hidden="true"><span>5 min</span><span>20 min</span><span>Any</span></div>
  </div>

  <div class="group">
    <span class="lbl" id="f-bowls">Bowls to wash</span>
    <div class="seg" role="radiogroup" aria-labelledby="f-bowls">
      {#each [[null, 'Any'], [1, '1 or none'], [2, '2 or less'], [3, '3 or less']] as [v, l] (l)}
        <button role="radio" aria-checked={filters.bowls === v} class={{ on: filters.bowls === v }} onclick={() => (filters.bowls = v as number | null)}>{l}</button>
      {/each}
    </div>
  </div>

  <div class="group">
    <span class="lbl" id="f-oven">Oven</span>
    <div class="seg" role="radiogroup" aria-labelledby="f-oven">
      {#each [['any', 'Any'], ['yes', 'Uses the oven'], ['no', 'No oven']] as [v, l] (v)}
        <button role="radio" aria-checked={filters.oven === v} class={{ on: filters.oven === v }} onclick={() => (filters.oven = v as 'any' | 'yes' | 'no')}>{l}</button>
      {/each}
    </div>
  </div>

  <p class="small muted">Time, bowls and oven come from the steps, so recipes not in steps yet are left out while these are set.</p>
  <button class="btn dark block show" onclick={onclose}>{count ? `Show ${count} recipe${count === 1 ? '' : 's'}` : 'No recipes match'}</button>
</div>

<style>
  .sheet { overscroll-behavior: contain; }
  .backdrop { touch-action: none; position: fixed; inset: 0; z-index: 30; background: rgba(0,0,0,.32); animation: fade .15s; }
  .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 31; max-width: 560px; margin: 0 auto; background: #fff; border-radius: 24px 24px 0 0;
    padding: 8px 20px calc(18px + env(safe-area-inset-bottom)); display: grid; gap: 18px; box-shadow: 0 -10px 40px rgba(0,0,0,.15); animation: up .2s ease-out; max-height: 88vh; overflow-y: auto; }
  .grab { width: 40px; height: 4px; border-radius: 4px; background: var(--line); margin: 0 auto; }
  .head { display: flex; align-items: center; justify-content: space-between; }
  .head h2 { font-size: 19px; }
  .group { display: grid; gap: 8px; }
  .row { display: flex; justify-content: space-between; align-items: baseline; }
  .lbl { font-weight: 600; font-size: 15px; }
  .val { font-size: 14px; color: var(--green-dark); font-weight: 600; }
  input[type=range] { width: 100%; accent-color: var(--green); height: 28px; margin: 0; }
  .ticks { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); margin-top: -4px; }
  .seg { display: flex; gap: 6px; flex-wrap: wrap; }
  .seg button { flex: 1 1 auto; height: 40px; padding: 0 12px; border-radius: 12px; border: 0; background: var(--soft); font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; }
  .seg button.on { background: var(--ink); border-color: var(--ink); color: #fff; }
  .sheet p { margin: -6px 0 0; }
  .show { height: 52px; }
  @keyframes up { from { transform: translateY(100%); } }
  @keyframes fade { from { opacity: 0; } }
</style>
