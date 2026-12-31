<script lang="ts">
  import { CLAUDE_URL, chatPrompt, parseChatReply, type ChatSource } from '../lib/chat';
  import type { StructuredRecipe } from '../lib/model';

  let { source, onresult, oncancel }: {
    source: ChatSource;
    onresult: (r: { recipe: StructuredRecipe; warnings: string[] }) => void;
    oncancel: () => void;
  } = $props();

  const prompt = $derived(chatPrompt(source));
  let copied = $state(false);
  let showPrompt = $state(false);
  let reply = $state('');
  let error = $state('');

  async function copyAndOpen() {
    try {
      await navigator.clipboard.writeText(prompt);
      copied = true;
    } catch {
      showPrompt = true;   // clipboard blocked: let them copy it by hand
    }
    window.open(CLAUDE_URL, '_blank', 'noopener');
  }

  function use() {
    error = '';
    try { onresult(parseChatReply(reply)); }
    catch (e) { error = (e as Error).message; }
  }
</script>

<section class="card stack chat" aria-label="Use my Claude.ai chat">
  <h2>Use my Claude.ai chat</h2>
  <ol class="howto">
    <li>
      <strong>Copy the prompt and open Claude.ai.</strong>
      {#if source.kind === 'photo'}<span class="small muted">Then attach the photo of the recipe in Claude before sending.</span>{/if}
      {#if source.kind === 'url'}<span class="small muted">Claude can’t open pages that need a subscription or sign-in (like NYT Cooking). For those, use the <strong>Save to Recipe Book</strong> button on the Add screen, or paste the recipe text instead of the link.</span>{/if}
      <div class="row">
        <button class="btn primary small" onclick={copyAndOpen}>{copied ? 'Copied ✓ Open again' : 'Copy prompt & open Claude.ai ↗'}</button>
        <button class="btn ghost small" onclick={() => (showPrompt = !showPrompt)}>{showPrompt ? 'Hide prompt' : 'Show prompt'}</button>
      </div>
      {#if showPrompt}<textarea class="input prompt" readonly value={prompt} onfocus={e => e.currentTarget.select()} aria-label="Prompt to paste into Claude"></textarea>{/if}
    </li>
    <li><strong>Paste it into the chat and send.</strong> <span class="small muted">Wait until Claude finishes its answer.</span></li>
    <li>
      <strong>Copy Claude’s whole answer and paste it here.</strong>
      <textarea class="input answer" bind:value={reply} placeholder={'```json\n{ "title": … }\n```'} aria-label="Claude’s answer"
        aria-invalid={error ? 'true' : undefined}></textarea>
    </li>
  </ol>
  {#if error}<p class="notice" role="alert">{error}</p>{/if}
  <div class="row">
    <button class="btn primary" onclick={use} disabled={!reply.trim()}>Use this answer</button>
    <button class="btn ghost" onclick={oncancel}>Cancel</button>
  </div>
</section>

<style>
  .chat h2 { margin: 0; }
  .howto { margin: 0; padding-left: 20px; display: grid; gap: 14px; }
  .howto li > strong, .howto li > .small { display: block; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .prompt { margin-top: 8px; min-height: 120px; font-size: 12px; }
  .answer { margin-top: 8px; min-height: 140px; font-family: ui-monospace, monospace; font-size: 12px; }
</style>
