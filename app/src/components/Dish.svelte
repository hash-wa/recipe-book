<script lang="ts">
  import { tint } from '../lib/look';
  let { id, src, cls = '' }: { id: string; src?: string | undefined; cls?: string } = $props();
</script>

{#if src}
  <img class={['dish', cls]} {src} alt="" loading="lazy" referrerpolicy="no-referrer" />
{:else}
  <div class={['dish ph', cls]} style:background={tint(id)} aria-hidden="true">
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M6 23h36a18 18 0 0 1-36 0Z" /><path d="M16 15c0-3 2-4 2-7M24 15c0-3 2-4 2-7M32 15c0-3 2-4 2-7" /><path d="M14 41h20" />
    </svg>
  </div>
{/if}

<style>
  .dish { display: block; width: 100%; object-fit: cover; }
  .ph { display: grid; place-items: center; color: rgba(40, 45, 35, .35); }
  .ph svg { width: 38%; max-width: 72px; height: auto; }
</style>
