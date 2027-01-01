<script lang="ts">
  import { canEdit } from '../lib/state.svelte';
  let { here }: { here: 'home' | 'meal' | 'add' | 'book' } = $props();
  const items = $derived([
    { id: 'home', href: '#/', label: 'Recipes' },
    { id: 'meal', href: '#/meal', label: 'Plan' },
    ...(canEdit() ? [{ id: 'add', href: '#/add', label: 'Add' }] : []),
    { id: 'book', href: '#/book', label: 'Book' }
  ]);
</script>

<nav class="nav" aria-label="Main">
  <div class="pill">
    {#each items as it (it.id)}
      <a href={it.href} class={['item', { on: here === it.id }]} aria-current={here === it.id ? 'page' : undefined} aria-label={it.label}>
        <span class="ic" aria-hidden="true">
          {#if it.id === 'home'}
            <svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1Z" /></svg>
          {:else if it.id === 'meal'}
            <svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>
          {:else if it.id === 'add'}
            <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
          {:else}
            <svg viewBox="0 0 24 24"><path d="M5 4.5h10.5A3.5 3.5 0 0 1 19 8v11.5H8.5A3.5 3.5 0 0 1 5 16Z" /><path d="M5 16a3.5 3.5 0 0 1 3.5-3.5H19" /></svg>
          {/if}
        </span>
      </a>
    {/each}
  </div>
</nav>

<style>
  .nav { position: fixed; left: 0; right: 0; bottom: 0; z-index: 6; background: color-mix(in srgb, #fff 94%, transparent); backdrop-filter: blur(10px);
    border-top: 1px solid var(--line); padding: 8px 16px calc(8px + env(safe-area-inset-bottom)); }
  .pill { max-width: 480px; margin: 0 auto; display: flex; justify-content: space-around; }
  .item { width: 48px; height: 48px; display: grid; place-items: center; border-radius: 14px; color: #1B1B1B; }
  .item:hover { color: #1B1B1B; background: var(--soft); }
  .item.on { background: #1B1B1B; color: #fff; }
  .ic { display: grid; place-items: center; }
  svg { width: 23px; height: 23px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
</style>
