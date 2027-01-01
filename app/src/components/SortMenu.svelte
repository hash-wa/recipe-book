<script lang="ts">
  import { filters, setSort, SORTS } from '../lib/filters.svelte';
  let open = $state(false);
  let root: HTMLDivElement | undefined = $state();
  const short: Record<string, string> = { az: 'A–Z', quick: 'Quickest', handson: 'Least hands-on', bowls: 'Fewest bowls', new: 'Newest' };
  function outside(e: PointerEvent) { if (open && root && !root.contains(e.target as Node)) open = false; }
  function key(e: KeyboardEvent) { if (open && e.key === 'Escape') open = false; }
</script>

<svelte:window onpointerdown={outside} onkeydown={key} />
<div class="sort" bind:this={root}>
  <button class="trigger" aria-haspopup="listbox" aria-expanded={open} onclick={() => (open = !open)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M4 16l3 3 3-3M17 19V5M14 8l3-3 3 3" /></svg>
    <span><span class="sr-only">Sort: </span>{short[filters.sort]}</span>
  </button>
  {#if open}
    <ul class="menu" role="listbox" aria-label="Sort recipes">
      {#each SORTS as s (s.id)}
        <li>
          <button role="option" aria-selected={filters.sort === s.id} class={{ on: filters.sort === s.id }} onclick={() => { setSort(s.id); open = false; }}>
            {s.label}
            {#if filters.sort === s.id}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .sort { position: relative; }
  .trigger { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--line); background: #fff; font-size: 13px; font-weight: 500; cursor: pointer; color: var(--ink); }
  .trigger:hover, .trigger[aria-expanded='true'] { background: var(--soft); }
  svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; list-style: none; margin: 0; padding: 6px; min-width: 210px; background: #fff; border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 12px 30px rgba(0,0,0,.12); }
  .menu button { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 10px; height: 40px; padding: 0 12px; border: 0; border-radius: 9px; background: none; font-size: 14px; cursor: pointer; text-align: left; color: var(--ink); }
  .menu button:hover { background: var(--soft); }
  .menu button.on { font-weight: 600; color: var(--green-dark); }
</style>
