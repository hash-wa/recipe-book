<script lang="ts">
  import { canEdit } from '../lib/state.svelte';
  import { toggleFavorite } from '../lib/favorite';
  import type { RecipeRow } from '../lib/data';
  let { r, cls = '' }: { r: RecipeRow; cls?: string } = $props();
</script>

{#if canEdit()}
  <button type="button" class={['heart', cls, { on: r.favorite }]} aria-pressed={r.favorite} aria-label={r.favorite ? `Remove ${r.title} from favourites` : `Add ${r.title} to favourites`}
    onclick={e => { e.preventDefault(); e.stopPropagation(); toggleFavorite(r); }}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" /></svg>
  </button>
{:else if r.favorite}
  <span class={['heart on', cls]} title="Favourite"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" /></svg><span class="sr-only">Favourite</span></span>
{/if}

<style>
  .heart { width: 34px; height: 34px; border-radius: 50%; border: 0; background: rgba(255,255,255,.92); display: grid; place-items: center; cursor: pointer; padding: 0; color: #1B1B1B; box-shadow: 0 1px 4px rgba(0,0,0,.12); }
  .heart svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linejoin: round; transition: transform .15s; }
  .heart.on { color: var(--green); } .heart.on svg { fill: currentColor; }
  .heart:active svg { transform: scale(1.25); }
</style>
