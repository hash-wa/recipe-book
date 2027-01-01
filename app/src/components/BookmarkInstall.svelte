<script lang="ts">
  import { toast } from '../lib/state.svelte';
  import { bookmarkletCode } from '../lib/importer';

  const bookmark = bookmarkletCode(location.origin + location.pathname);
  let showInstall = $state(false);
  async function copyBookmark() {
    try { await navigator.clipboard.writeText(bookmark); toast('Copied. Paste it as the address of a new bookmark.'); }
    catch { toast('Couldn’t copy. Long-press the button and copy the link instead.', 'error'); }
  }
</script>

<p class="small muted">Sites you’re signed in to, like NYT Cooking, can’t be opened by the app, but your browser can read them. Add this button to your bookmarks, open a recipe, and tap it: the recipe comes straight to the Add screen.</p>
<div class="row">
  <a class="btn small bm" href={bookmark} onclick={e => { e.preventDefault(); showInstall = true; }} title="Drag me to your bookmarks bar">📥 Save to Recipe Book</a>
  <button class="btn small" onclick={() => (showInstall = !showInstall)}>{showInstall ? 'Hide' : 'How to add it'}</button>
</div>
{#if showInstall}
  <div class="install small">
    <p><strong>On a computer:</strong> show the bookmarks bar (Ctrl+Shift+B, or ⌘+Shift+B on a Mac) and drag the green button onto it.</p>
    <p><strong>On a phone or tablet:</strong></p>
    <ol>
      <li><button class="btn small" onclick={copyBookmark}>Copy the button’s code</button></li>
      <li>Bookmark any page (this one is fine), then edit that bookmark.</li>
      <li>Name it <em>Save to Recipe Book</em> and replace its address with the copied code.</li>
      <li>On a recipe page, open your bookmarks and tap it. (In Chrome on Android, you can also type its name in the address bar and tap it.)</li>
    </ol>
    <p class="muted">It reads the recipe from the page you’re on and opens this app with it. Nothing is sent anywhere else.</p>
  </div>
{/if}

<style>
  .bm { background: var(--green-soft); border-color: var(--green); color: var(--green-dark); cursor: grab; }
  .install p, .install ol { margin: 6px 0; }
  .install ol { padding-left: 20px; display: grid; gap: 6px; }
</style>
