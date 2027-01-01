<script lang="ts">
  import { visibleTags } from '../lib/favorite';
  import { onMount } from 'svelte';
  import { app, canEdit, go, toast } from '../lib/state.svelte';
  import { EditConflict, removePhotos, saveRecipe, setDeleted, shrinkPhoto, uploadPhoto, type Draft } from '../lib/data';
  import { cleanLinks, recipeLinks, deriveIngredients, emptyStep, fromLegacy, moveIngredient, moveStep, removeStep, validateRecipe, type StructuredRecipe } from '../lib/model';
  import StepCard from './StepCard.svelte';

  let { id, onsaved }: { id: string | null; onsaved: () => Promise<void> } = $props();

  // ── Starting point: a draft from the add/convert flow, the saved steps, or the old text ──
  // The editor is re-created for each route ({#key} in App), so reading `id` once is intended.
  // svelte-ignore state_referenced_locally
  const startId = id;
  const row = app.recipes.find(r => r.id === startId) ?? null;
  const fromDraft = app.draft && app.draft.forId === startId ? app.draft : null;
  app.draft = null;
  const start: StructuredRecipe = fromDraft?.recipe
    ?? (row?.structured ? structuredClone($state.snapshot(row.structured)) : null)
    ?? (row ? fromLegacy(row.title, row.ingredients, row.steps) : { ...fromLegacy('', [], []), steps: [emptyStep()] });

  let recipe = $state<StructuredRecipe>(start);
  let tags = $state(visibleTags(fromDraft?.tags ?? row?.tags ?? []).join(', '));
  const startLinks = fromDraft?.links ?? (row ? recipeLinks(row) : []);
  let links = $state<string[]>(startLinks.length ? [...startLinks] : ['']);
  let badLinks = $state<string[]>([]);
  let base = row?.updated_at ?? null;                 // for edit-conflict detection

  // Photo: a newly picked (shrunk) file, or the saved one removed; uploaded only when saving.
  const savedPath = row?.image_path ?? null;
  let photo = $state<{ file: Blob | null; preview: string; removed: boolean; preparing: boolean }>({ file: null, preview: '', removed: false, preparing: false });
  const draftPhoto = fromDraft?.photo?.image_url ?? null;   // e.g. the picture from an imported page
  const shownPhoto = $derived(photo.file ? photo.preview : photo.removed ? '' : row ? app.photos.get(row.id) ?? '' : draftPhoto ?? '');
  let photoInput = $state<HTMLInputElement>();
  async function pickPhoto(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    if (!f) return;
    photo.preparing = true;
    try {
      const blob = await shrinkPhoto(f);
      if (photo.preview) URL.revokeObjectURL(photo.preview);
      photo = { file: blob, preview: URL.createObjectURL(blob), removed: false, preparing: false };
      dirty = true;
    } catch (err) { photo.preparing = false; toast((err as Error).message, 'error'); }
  }
  function dropPhoto() {
    if (photo.preview) URL.revokeObjectURL(photo.preview);
    photo = { file: null, preview: '', removed: (!!row && !!app.photos.get(row.id)) || !!draftPhoto, preparing: false };
    dirty = true;
  }
  onMount(() => () => { if (photo.preview) URL.revokeObjectURL(photo.preview); });

  async function moveToTrash() {
    if (!id || !row) return;
    const rid = id, title = row.title;            // the Undo runs after this editor is gone
    const refresh = onsaved;
    try {
      await setDeleted(rid, true);
      dirty = false;
      await onsaved();
      go('#/');
      toast(`“${title}” moved to the trash`, 'ok', { label: 'Undo', run: async () => {
        try { await setDeleted(rid, false); await refresh(); toast(`“${title}” restored`); }
        catch (e) { toast((e as Error).message, 'error'); }
      } });
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  const warnings = fromDraft?.warnings ?? [];
  const usedLegacy = !fromDraft && !!row && !row.structured;

  let open = $state(0);
  let tab = $state<'steps' | 'ingredients'>('steps');
  let saving = $state(false);
  let errors = $state<string[]>([]);
  let conflict = $state(false);
  let dirty = $state(!!fromDraft);
  const snapshot = JSON.stringify(start);
  $effect(() => { if (JSON.stringify(recipe) !== snapshot) dirty = true; });

  const list = $derived(deriveIngredients(recipe));

  onMount(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty && !saving) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  });

  function addStep() {
    recipe.steps.push(emptyStep());
    open = recipe.steps.length - 1;
  }

  async function save(force = false) {
    if (!app.book) return;
    const bad = document.querySelector<HTMLInputElement>('main input.amt[aria-invalid="true"]');
    if (bad) { bad.focus(); toast('Fix the highlighted amount first', 'error'); return; }
    const lk = cleanLinks(links);
    badLinks = lk.invalid;
    if (lk.invalid.length) { document.querySelector<HTMLInputElement>('main .link-row [aria-invalid="true"]')?.focus(); toast('Fix the highlighted link first', 'error'); return; }
    const cleaned = validateRecipe({ ...$state.snapshot(recipe), to_confirm: [] });   // saving = checked
    if (!cleaned.ok) { errors = cleaned.errors; scrollTo({ top: 0, behavior: 'smooth' }); return; }
    errors = [];
    saving = true;
    let uploaded: string | null = null;
    try {
      let photoChange: Draft['photo'];
      if (photo.file) photoChange = { image_path: (uploaded = await uploadPhoto(app.book.id, photo.file)), image_url: null };
      else if (photo.removed) photoChange = { image_path: null, image_url: null };
      else if (fromDraft?.photo) photoChange = fromDraft.photo;
      const saved = await saveRecipe(app.book.id, {
        recipe: cleaned.recipe,
        tags: [...new Set(tags.split(',').map(t => t.trim().toLowerCase()).filter(t => t && t !== '*'))],
        links: lk.links,
        photo: photoChange
      }, id, force ? null : base);
      uploaded = null;
      if (photoChange && savedPath && savedPath !== photoChange.image_path) removePhotos([savedPath]);
      dirty = false;
      conflict = false;
      await onsaved();
      toast(id ? 'Saved' : 'Recipe added');
      go(`#/r/${saved}`);
    } catch (e) {
      if (uploaded) removePhotos([uploaded]);      // the save failed: don't leave the new file behind
      if (e instanceof EditConflict) conflict = true;
      else toast((e as Error).message, 'error');
    } finally {
      saving = false;
    }
  }

  function cancel() {
    if (dirty && !confirm('Discard your changes?')) return;
    dirty = false;
    go(id ? `#/r/${id}` : '#/');
  }
</script>

<header class="topbar">
  <button class="btn ghost small" onclick={cancel}>Cancel</button>
  <h1 class="grow" style="text-align:center">{id ? 'Edit recipe' : 'New recipe'}</h1>
  <span style="width:64px"></span>
</header>

<main class="wrap stack">
  {#if !canEdit()}<p class="notice">You can view this book but not change it.</p>{/if}
  {#if errors.length}
    <div class="notice" role="alert"><strong>Fix these to save:</strong><ul>{#each errors as e, i (i)}<li>{e}</li>{/each}</ul></div>
  {/if}
  {#if conflict}
    <div class="notice" role="alert">
      <strong>Someone else saved this recipe while you were editing.</strong>
      <div class="row" style="margin-top:10px;flex-wrap:wrap">
        <button class="btn small" onclick={() => { dirty = false; location.reload(); }}>Discard mine, load theirs</button>
        <button class="btn small danger" onclick={() => save(true)}>Save mine over theirs</button>
      </div>
    </div>
  {/if}
  {#if recipe.to_confirm.length || warnings.length}
    <div class="notice">
      <strong>{fromDraft ? 'Split into steps. Check these:' : 'Worth checking:'}</strong>
      <ul>{#each [...recipe.to_confirm, ...warnings] as c, i (i)}<li>{c}</li>{/each}</ul>
      <p class="small" style="margin:6px 0 0">Saving marks them as checked.</p>
    </div>
  {:else if usedLegacy}
    <div class="notice">Started from the recipe’s text: one step per line, with all ingredients in step 1. Move each to its step, or go back and use <em>Convert to steps</em>.</div>
  {/if}

  <label class="field"><span>Title</span><input class="input big" bind:value={recipe.title} placeholder="Blueberry Muffins" /></label>

  <div class="field">
    <span>Photo</span>
    <div class="photo">
      {#if shownPhoto}<img src={shownPhoto} alt="" referrerpolicy="no-referrer" />{:else}<div class="ph" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.3-2h6l1.3 2h1.2A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/></svg></div>{/if}
      <div class="photo-btns">
        <button type="button" class="btn small" onclick={() => photoInput?.click()} disabled={photo.preparing || !canEdit()}>
          {photo.preparing ? 'Preparing…' : shownPhoto ? 'Replace photo' : 'Add a photo'}
        </button>
        {#if shownPhoto}<button type="button" class="btn ghost small danger" onclick={dropPhoto} disabled={!canEdit()}>Remove</button>{/if}
        {#if photo.file || photo.removed}<span class="small muted">Saved when you save the recipe.</span>{/if}
      </div>
    </div>
    <input bind:this={photoInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden onchange={pickPhoto} />
  </div>
  <div class="two">
    <label class="field"><span>Makes</span>
      <span class="row">
        <input class="input" inputmode="decimal" style="width:80px" placeholder="12" value={recipe.yield_amount ?? ''}
          onchange={e => { const x = parseFloat(e.currentTarget.value); recipe.yield_amount = Number.isFinite(x) && x > 0 ? x : null; }} />
        <input class="input" placeholder="muffins" value={recipe.yield_unit ?? ''} oninput={e => (recipe.yield_unit = e.currentTarget.value.trim() || null)} />
      </span>
    </label>
    <label class="field"><span>Tags (comma-separated)</span><input class="input" bind:value={tags} placeholder="baking, breakfast" /></label>
  </div>

  <div class="tabs" role="tablist">
    <button role="tab" aria-selected={tab === 'steps'} onclick={() => (tab = 'steps')}>Steps ({recipe.steps.length})</button>
    <button role="tab" aria-selected={tab === 'ingredients'} onclick={() => (tab = 'ingredients')}>Ingredients</button>
  </div>

  {#if tab === 'steps'}
    <ol class="steps">
      {#each recipe.steps as _, i (i)}
        <StepCard bind:step={recipe.steps[i]!} n={i + 1} count={recipe.steps.length} open={open === i}
          ontoggle={() => (open = open === i ? -1 : i)}
          onmove={to => { recipe = moveStep($state.snapshot(recipe), i, to); open = to; }}
          onremove={() => { if (confirm(`Delete step ${i + 1}?`)) { recipe = removeStep($state.snapshot(recipe), i); open = -1; } }}
          onmoveingredient={(g, to) => { recipe = moveIngredient($state.snapshot(recipe), i, g, to); toast(`Moved to step ${to + 1}`); }} />
      {/each}
    </ol>
    <button class="btn block" onclick={addStep}>+ Add step</button>
  {:else}
    <p class="small muted">Built from the steps, so nothing can be left out. Change amounts on the step that uses them.</p>
    {#if list.length}
      <ul class="total">
        {#each list as t (t.item + t.unit)}
          <li><span class="grow">{t.label}</span><span class="small muted">step {t.uses.map(u => u.step).join(', ')}</span></li>
        {/each}
      </ul>
    {:else}
      <p class="muted">No ingredients yet. Add them to the steps that use them.</p>
    {/if}
  {/if}

  <label class="field"><span>Notes (tips, storage, variations)</span>
    <textarea class="input" value={recipe.notes ?? ''} oninput={e => (recipe.notes = e.currentTarget.value.trim() ? e.currentTarget.value : null)}></textarea>
  </label>
  <fieldset class="field links">
    <legend>Original recipe links <span class="muted small">(the write-up, a video…)</span></legend>
    {#each links as _, i (i)}
      <div class="link-row">
        <input class="input" type="url" inputmode="url" placeholder="https://…" aria-label={`Link ${i + 1}`}
          bind:value={links[i]} oninput={() => { dirty = true; badLinks = []; }}
          aria-invalid={badLinks.includes(links[i]!.trim()) ? 'true' : undefined} />
        {#if links.length > 1 || links[0]}
          <button type="button" class="btn ghost small" aria-label={`Remove link ${i + 1}`}
            onclick={() => { links.splice(i, 1); if (!links.length) links.push(''); dirty = true; }}>✕</button>
        {/if}
      </div>
    {/each}
    {#if badLinks.length}<p class="small err" role="alert">Not a web link: {badLinks.join(', ')}</p>{/if}
    <button type="button" class="btn ghost small add-link" onclick={() => { links.push(''); dirty = true; }}>+ Add another link</button>
  </fieldset>
  {#if id && row && canEdit()}
    <div class="trash-row"><button type="button" class="btn ghost small danger" onclick={moveToTrash}>🗑 Move to trash</button></div>
  {/if}
</main>

<div class="bottombar"><div>
  <button class="btn primary block" onclick={() => save()} disabled={saving || !canEdit()}>{saving ? 'Saving…' : 'Save recipe'}</button>
</div></div>

<style>
  .photo { display: flex; gap: 12px; align-items: center; }
  .photo img, .ph { width: 96px; height: 72px; border-radius: 16px; object-fit: cover; flex: none; background: var(--soft); display: grid; place-items: center; color: var(--muted); }
  .ph svg { width: 28px; height: 28px; }
  .photo-btns { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .trash-row { padding-top: 8px; }
  .links { border: none; padding: 0; margin: 0; min-width: 0; display: grid; gap: 6px; }
  .links legend { padding: 0; margin-bottom: 4px; font-size: 13px; font-weight: 600; color: var(--muted); }
  .link-row { display: flex; gap: 6px; align-items: center; }
  .link-row .input { flex: 1; }
  .add-link { justify-self: start; }
  .err { color: var(--red); margin: 0; }
  .big { font: 700 20px var(--head); }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  @media (max-width: 480px) { .two { grid-template-columns: 1fr; } }
  .tabs { display: grid; grid-template-columns: 1fr 1fr; background: var(--soft); border-radius: 16px; padding: 4px; }
  .tabs button { height: 40px; border: none; border-radius: 12px; background: none; font-weight: 500; color: var(--muted); cursor: pointer; font-size: 14px; }
  .tabs button[aria-selected='true'] { background: var(--card); color: var(--ink); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
  .steps { margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .total { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .total li { display: flex; gap: 10px; padding: 12px 14px; background: var(--soft); border-radius: 14px; align-items: baseline; }
</style>
