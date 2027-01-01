<script lang="ts">
  import { canEdit, toast } from '../lib/state.svelte';
  import { saveNotes, withDatedLine } from '../lib/notes';
  import type { RecipeRow } from '../lib/data';
  /** page: show and edit the notes. after: the end of cook mode, where a dated line is added. */
  let { r, mode = 'page' }: { r: RecipeRow; mode?: 'page' | 'after' } = $props();
  let editing = $state(false);
  let text = $state('');
  let saving = $state(false);
  let added = $state(false);

  function edit() { text = r.cook_notes ?? ''; editing = true; }
  async function save() {
    saving = true;
    const ok = await saveNotes(r, mode === 'after' ? withDatedLine(r.cook_notes, text) : text);
    saving = false;
    if (!ok) return;
    editing = false;
    if (mode === 'after') { added = true; text = ''; toast('Saved for next time'); }
  }
</script>

{#if mode === 'after'}
  {#if canEdit() && !added}
    <div class="after stack">
      <label class="field"><span>Anything to remember next time?</span>
        <textarea class="input" rows="2" bind:value={text} placeholder="Needed 5 more minutes; less sugar…"></textarea>
      </label>
      <button class="btn primary small" onclick={save} disabled={saving || !text.trim()}>{saving ? 'Saving…' : 'Save note'}</button>
    </div>
  {/if}
{:else if editing}
  <div class="notes editing">
    <label class="field"><span>Your notes for next time</span>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea class="input" rows="3" bind:value={text} autofocus placeholder="Needed 5 more minutes; use less sugar…"></textarea>
    </label>
    <div class="row">
      <button class="btn primary small" onclick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
      <button class="btn ghost small" onclick={() => (editing = false)}>Cancel</button>
    </div>
  </div>
{:else if r.cook_notes}
  <div class="notes">
    <div class="head">
      <span class="lbl">📝 Your notes</span>
      {#if canEdit()}<button class="btn ghost small" onclick={edit}>Edit</button>{/if}
    </div>
    <p>{r.cook_notes}</p>
  </div>
{:else if canEdit()}
  <button class="addnote" onclick={edit}>📝 Add a note for next time</button>
{/if}

<style>
  .notes { padding: 12px 14px; border-radius: 14px; background: #FFFBEA; border: 1px solid #F3E7B8; display: grid; gap: 4px; }
  .notes.editing { gap: 10px; }
  .head { display: flex; align-items: center; justify-content: space-between; margin: -4px -6px -2px 0; }
  .lbl { font-size: 13px; font-weight: 600; color: #7A6412; }
  .notes p { margin: 0; white-space: pre-line; font-size: 15px; }
  .addnote { justify-self: start; border: 1px dashed var(--line); background: none; border-radius: 12px; height: 38px; padding: 0 14px; font-size: 13px; color: var(--muted); cursor: pointer; }
  .addnote:hover { color: var(--ink); border-color: #ccc; }
  .after { text-align: left; width: 100%; max-width: 420px; }
</style>
