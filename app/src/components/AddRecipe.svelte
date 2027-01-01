<script lang="ts">
  import NavBar from './NavBar.svelte';
  import { app, clearIncoming, go, toast } from '../lib/state.svelte';
  import { guessSteps, importText } from '../lib/importer';
  import { photoForConversion, saveRecipe, structureRecipe, type Source } from '../lib/data';
  import ClaudeChat from './ClaudeChat.svelte';
  import type { ChatSource } from '../lib/chat';
  import { fmtMinutes, recipeTotals, type StructuredRecipe } from '../lib/model';
  import { planRecipe } from '../lib/schedule';

  let { onsaved }: { onsaved?: () => Promise<void> } = $props();
  let input = $state('');
  let busy = $state(false);
  let elapsed = $state(0);
  let error = $state('');
  let result = $state<{ recipe: StructuredRecipe; warnings: string[]; source_url: string | null; image?: string | null } | null>(null);
  let saving = $state(false);
  let fileInput = $state<HTMLInputElement>();
  let chat = $state<ChatSource | null>(null);
  let chatUrl: string | null = null;              // the page a Claude.ai answer is for
  let chatImage: string | null = null;

  // From the Save to Recipe Book bookmark
  const inc = $derived(app.incoming);
  const incHost = $derived(inc?.url ? new URL(inc.url).hostname.replace(/^www\./, '') : '');
  const incHasData = $derived(!!inc && (inc.ingredients.length > 0 || inc.steps.length > 0));
  $effect(() => {                                 // no recipe data on that page: use the text it sent
    if (inc && !incHasData) { input = importText(inc); clearIncoming(); }
  });
  function incAI() { if (!inc) return; const d = inc; clearIncoming(); run({ kind: 'text', text: importText(d) }, d.url || null, d.image); }
  function incChat() { if (!inc) return; chatUrl = inc.url || null; chatImage = inc.image; chat = { kind: 'text', text: importText(inc) }; clearIncoming(); }
  function incQuick() { if (!inc) return; result = { recipe: guessSteps(inc), warnings: [], source_url: inc.url || null, image: inc.image }; clearIncoming(); }

  function openChat(kind?: "photo") {
    const v = input.trim();
    error = "";
    chatUrl = isUrl(v) ? v : null;
    chatImage = null;
    chat = kind === "photo" ? { kind: "photo" } : isUrl(v) ? { kind: "url", url: v } : v ? { kind: "text", text: v } : null;
    if (!chat) error = "Paste a link or the recipe text first, or use a photo.";
  }

  const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());
  const totals = $derived(result ? recipeTotals(result.recipe) : null);
  const planned = $derived(result ? planRecipe(result.recipe).total : 0);
  const notes = $derived(result ? [...result.recipe.to_confirm, ...result.warnings] : []);
  const progress = $derived(elapsed < 6 ? 'Reading the recipe…' : elapsed < 20 ? 'Splitting it into steps…' : elapsed < 45 ? 'Working out bowls and timings…' : 'Almost there. Long recipes take up to a minute or two.');

  async function run(src: Source, source_url: string | null, image: string | null = null) {
    if (!app.book) return;
    busy = true; error = ''; result = null; elapsed = 0;
    const timer = setInterval(() => elapsed++, 1000);
    try {
      const out = await structureRecipe(app.book.id, src);
      result = { ...out, source_url, image };
    } catch (e) {
      error = (e as Error).message;
    } finally {
      clearInterval(timer);
      busy = false;
    }
  }

  function submit() {
    const v = input.trim();
    if (!v) return;
    if (isUrl(v)) run({ kind: 'url', url: v }, v);
    else run({ kind: 'text', text: v }, null);
  }

  async function photo(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    if (!f) return;
    try { await run({ kind: 'photo', image: await photoForConversion(f) }, null); }
    catch { error = 'Couldn’t read that photo. Try a JPEG or PNG.'; }
  }

  function review() {
    if (!result) return;
    app.draft = { recipe: result.recipe, tags: [], links: result.source_url ? [result.source_url] : [], photo: result.image ? { image_path: null, image_url: result.image } : undefined, forId: null, warnings: result.warnings };
    go('#/new');
  }

  async function saveNow() {
    if (!result || !app.book) return;
    saving = true;
    try {
      const id = await saveRecipe(app.book.id, { recipe: { ...result.recipe, to_confirm: [] }, tags: [], links: result.source_url ? [result.source_url] : [], photo: result.image ? { image_path: null, image_url: result.image } : undefined }, null, null);
      await onsaved?.();
      toast('Recipe added');
      go(`#/r/${id}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      saving = false;
    }
  }
</script>

<header class="topbar">
  <a class="iconbtn" href="#/" aria-label="Back to recipes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6 8.5 12l6 6"/></svg></a>
  <h1 class="grow" style="text-align:center">Add a recipe</h1>
  <span style="width:44px"></span>
</header>

<main class="wrap stack">
  {#if chat && !result}
    <ClaudeChat source={chat} oncancel={() => (chat = null)}
      onresult={out => { result = { ...out, source_url: chatUrl, image: chatImage }; chat = null; }} />
  {:else if !result}
    {#if inc && incHasData}
      <section class="card incoming" aria-label="Recipe from the bookmark">
        <p class="small muted">From {incHost || 'a web page'}</p>
        <h2>{inc.title || 'Recipe'}</h2>
        <p class="small muted">{inc.ingredients.length} ingredients · {inc.steps.length} steps</p>
        <div class="stack-s">
          <button class="btn primary block" onclick={incAI} disabled={busy}>Split into steps with AI</button>
          <button class="btn block" onclick={incChat} disabled={busy}>Free: use my Claude.ai chat</button>
          <button class="btn block" onclick={incQuick} disabled={busy}>Quick version, no AI</button>
          <button class="btn ghost small" onclick={clearIncoming}>Dismiss</button>
        </div>
        <p class="small muted">The quick version puts each ingredient in the first step that names it and reads oven temperatures and times from the text. You check it before saving.</p>
      </section>
    {/if}
    <label class="field"><span>Paste a link or the recipe text</span>
      <textarea class="input paste" bind:value={input} disabled={busy}
        placeholder={'https://…\n\nor paste the whole recipe: ingredients and steps'}
        onkeydown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}></textarea>
    </label>
    <button class="btn primary block" onclick={submit} disabled={busy || !input.trim()}>
      {busy ? progress : isUrl(input) ? 'Import from link' : 'Split into steps'}
    </button>
    {#if busy}<div class="bar" aria-hidden="true"><div style="width:{Math.min(95, elapsed * 2.2)}%"></div></div>{/if}
    {#if error}<p class="notice" role="alert">{error}{#if isUrl(input)} If the site needs a subscription or sign-in (like NYT Cooking), use the <strong>Save to Recipe Book</strong> button instead (set it up in <a href="#/book">Book settings</a>).{/if}</p>{/if}

    <div class="two">
      <button class="btn" onclick={() => fileInput?.click()} disabled={busy}>📷 Photo of a card</button>
      <a class="btn" href="#/new">✏️ Write my own</a>
    </div>
    <input bind:this={fileInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onchange={photo} />
    <details class="more">
      <summary>More ways to add</summary>
      <div class="stack">
        <div class="free">
          <strong>Free: use my Claude.ai chat</strong>
          <span class="small muted">Copy a ready-made prompt into your own Claude.ai chat, then paste the answer back. No API credits needed.</span>
          <div class="two">
            <button class="btn small" onclick={() => openChat()} disabled={busy}>With the link or text above</button>
            <button class="btn small" onclick={() => openChat("photo")} disabled={busy}>With a photo</button>
          </div>
        </div>
        <div class="free">
          <strong>Sites you’re signed in to (NYT Cooking and others)</strong>
          <span class="small muted">Add the <em>Save to Recipe Book</em> button to your browser once, then tap it on any recipe page.</span>
          <a class="btn small" href="#/book">Set it up in Book settings →</a>
        </div>
      </div>
    </details>
    <p class="small muted">Links and text are sent to Claude (Anthropic’s AI) to split into steps. You check the result before saving.</p>
  {:else}
    <p class="small muted">Split into steps. Check it below.</p>
    {#if result.image}<img class="hero" src={result.image} alt="" referrerpolicy="no-referrer" />{/if}
    <h2>{result.recipe.title}</h2>
    <div class="chips">
      {#if result.recipe.yield_amount}<span class="chip">{result.recipe.yield_amount} {result.recipe.yield_unit ?? ''}</span>{/if}
      {#if planned}<span class="chip">Ready in {fmtMinutes(planned)}</span>{/if}
      {#if totals?.bowls}<span class="chip">{totals.bowls} bowl{totals.bowls > 1 ? 's' : ''}</span>{/if}
      {#if totals?.oven}<span class="chip">Oven {totals.oven.temp}°{totals.oven.unit}</span>{/if}
    </div>
    <ol class="card steps">
      {#each result.recipe.steps as st, i (i)}
        <li>
          <span class="n">{i + 1}</span>
          <span class="grow"><strong>{st.title ?? `Step ${i + 1}`}</strong>
            <span class="small muted">{[st.equipment[0], st.wait_minutes ? `${fmtMinutes(st.wait_minutes)} waiting` : '', st.ingredients.length ? `${st.ingredients.length} ingredient${st.ingredients.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || st.text.slice(0, 70)}</span>
          </span>
        </li>
      {/each}
    </ol>
    {#if notes.length}
      <div class="notice"><strong>{notes.length} thing{notes.length > 1 ? 's' : ''} to confirm:</strong><ul>{#each notes as c, i (i)}<li>{c}</li>{/each}</ul></div>
    {/if}
    <div class="two">
      <button class="btn" onclick={review}>Review steps</button>
      <button class="btn primary" onclick={saveNow} disabled={saving}>{saving ? 'Saving…' : 'Looks right, save it'}</button>
    </div>
    <button class="btn ghost" onclick={() => (result = null)}>Start over</button>
  {/if}
</main>

<NavBar here="add" />

<style>
  .paste { min-height: 180px; }
  .hero { width: 100%; max-height: 220px; object-fit: cover; border-radius: var(--radius); }
  .incoming { padding: 14px; border-color: var(--green); }
  .incoming h2 { margin: 2px 0; }
  .stack-s { display: grid; gap: 8px; margin: 10px 0; }
  .more summary { cursor: pointer; color: var(--muted); font-weight: 600; font-size: 15px; padding: 6px 0; }
  .more summary:hover { color: var(--ink); }
  .more[open] summary { margin-bottom: 8px; }
  .free { display: grid; gap: 6px; padding: 14px 16px; background: var(--soft); border-radius: 18px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .free .two { grid-template-columns: 1fr; }
  .free .btn { background: var(--card); justify-self: stretch; }
  .free .btn:hover { background: color-mix(in srgb, var(--ink) 6%, var(--card)); }
  .bar { height: 4px; background: var(--soft); border-radius: 4px; overflow: hidden; }
  .bar div { height: 100%; background: var(--green); transition: width 1s linear; }
  .steps { list-style: none; margin: 0; padding: 4px 14px; }
  .steps li { display: flex; gap: 12px; align-items: center; padding: 12px 14px; background: var(--soft); border-radius: 14px; }
  .steps li:last-child { border: none; }
  .steps strong, .steps .small { display: block; }
  .n { width: 26px; height: 26px; border-radius: 50%; background: var(--green-soft); color: var(--green-dark); display: grid; place-items: center; font-weight: 600; font-size: 13px; flex: none; }
</style>
