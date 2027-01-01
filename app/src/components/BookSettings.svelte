<script lang="ts">
  import NavBar from './NavBar.svelte';
  import { onMount } from 'svelte';
  import BookmarkInstall from './BookmarkInstall.svelte';
  import { app, canEdit, toast } from '../lib/state.svelte';
  import {
    addMember, emptyTrash, listMembers, loadTrash, purgeRecipe, removeMember, setDeleted, setMemberRole, validEmail,
    sb, type Member, type MemberRole, type TrashRow
  } from '../lib/data';

  let { onchanged }: { onchanged: () => Promise<void> } = $props();
  const owner = $derived(app.role === 'owner');

  let members = $state<Member[] | null>(null);
  let trash = $state<TrashRow[] | null>(null);
  let email = $state('');
  let role = $state<MemberRole>('editor');
  let busy = $state(false);
  let loadError = $state('');
  /** The person just invited: the app sends no email, so offer a message to send them. */
  let invited = $state<string | null>(null);
  const appLink = location.origin + location.pathname;
  const inviteText = (e: string) =>
    `I've shared my recipe book with you. Open ${appLink} and sign in with Google as ${e}.`;
  async function copyInvite(e: string) {
    try { await navigator.clipboard.writeText(inviteText(e)); toast('Message copied. Paste it into a text or email.'); }
    catch { toast('Couldn’t copy. Select the message and copy it yourself.', 'error'); }
  }

  async function load() {
    if (!app.book) return;
    loadError = '';
    try {
      const [m, t] = await Promise.all([owner ? listMembers(app.book.id) : Promise.resolve([]), canEdit() ? loadTrash(app.book.id) : Promise.resolve([])]);
      members = m; trash = t;
    } catch (e) { loadError = (e as Error).message; }
  }
  onMount(load);

  async function run(fn: () => Promise<void>) {
    busy = true;
    try { await fn(); } catch (e) { toast((e as Error).message, 'error'); } finally { busy = false; }
  }

  const invite = () => run(async () => {
    const e = email.trim().toLowerCase();
    if (!validEmail(e)) throw new Error('Enter a valid email address.');
    if (e === app.user?.email?.toLowerCase()) throw new Error('You’re already the owner.');
    await addMember(app.book!.id, e, role);
    email = '';
    invited = e;
    members = await listMembers(app.book!.id);
  });
  const changeRole = (m: Member, r: MemberRole) => run(async () => {
    await setMemberRole(app.book!.id, m.email, r);
    m.role = r;
    toast('Access updated');
  });
  const remove = (m: Member) => run(async () => {
    if (!confirm(`Remove ${m.email}? They won’t be able to open the book any more.`)) return;
    await removeMember(app.book!.id, m.email);
    members = members!.filter(x => x.email !== m.email);
    toast(`Removed ${m.email}`);
  });
  const restore = (r: TrashRow) => run(async () => {
    await setDeleted(r.id, false);
    trash = trash!.filter(x => x.id !== r.id);
    await onchanged();
    toast(`“${r.title}” restored`);
  });
  const purge = (r: TrashRow) => run(async () => {
    if (!confirm(`Delete “${r.title}” forever? This can’t be undone.`)) return;
    await purgeRecipe(r);
    trash = trash!.filter(x => x.id !== r.id);
    toast(`“${r.title}” deleted forever`);
  });
  const empty = () => run(async () => {
    if (!confirm(`Delete all ${trash!.length} recipes in the trash forever? This can’t be undone.`)) return;
    const n = await emptyTrash(app.book!.id);
    trash = [];
    toast(`Deleted ${n} recipe${n === 1 ? '' : 's'} forever`);
  });

  const when = (d: string) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
</script>

<header class="topbar">
  <a class="iconbtn" href="#/" aria-label="Back to recipes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6 8.5 12l6 6"/></svg></a>
  <h1 class="grow" style="text-align:center">Book settings</h1>
  <span style="width:44px"></span>
</header>

<main class="wrap stack">
  {#if loadError}<p class="notice" role="alert">{loadError}</p>{/if}

  <section class="stack">
    <h2>People</h2>
    {#if owner}
      <ul class="card rows">
        <li><span class="grow">{app.user?.email}</span><span class="muted small">Owner (you)</span></li>
        {#each members ?? [] as m (m.email)}
          <li>
            <span class="grow who">{m.email}</span>
            <select class="input sel" value={m.role} disabled={busy} aria-label={`Access for ${m.email}`}
              onchange={e => changeRole(m, e.currentTarget.value as MemberRole)}>
              <option value="viewer">Can view</option>
              <option value="editor">Can edit</option>
            </select>
            <button class="btn ghost small" disabled={busy} onclick={() => copyInvite(m.email)} aria-label={`Copy an invite message for ${m.email}`} title="Copy invite message">✉</button>
            <button class="btn ghost small danger" disabled={busy} onclick={() => remove(m)} aria-label={`Remove ${m.email}`}>✕</button>
          </li>
        {/each}
        {#if members === null && !loadError}<li class="muted">Loading…</li>{/if}
      </ul>
      <form class="invite" onsubmit={e => { e.preventDefault(); invite(); }}>
        <input class="input grow" type="email" bind:value={email} placeholder="their Google email" aria-label="Email to invite" autocomplete="off" />
        <select class="input sel" bind:value={role} aria-label="Access"><option value="editor">Can edit</option><option value="viewer">Can view</option></select>
        <button class="btn primary" disabled={busy || !email.trim()}>Invite</button>
      </form>
      {#if invited}
        <div class="notice stack" role="status">
          <strong>{invited} can now open your book.</strong>
          <span class="small">The app doesn’t email them. Send them this:</span>
          <p class="msg">{inviteText(invited)}</p>
          <div class="row">
            <button class="btn small" onclick={() => copyInvite(invited!)}>Copy message</button>
            <a class="btn ghost small" href={`mailto:${invited}?subject=${encodeURIComponent('My recipe book')}&body=${encodeURIComponent(inviteText(invited))}`}>Email it</a>
          </div>
        </div>
      {/if}
      <p class="small muted">The app doesn’t send an email: tell them to open this site and sign in with Google using that email. Editors can add, change and delete recipes; viewers can read and cook.</p>
    {:else}
      <p class="muted">This book is shared with you ({app.role === 'editor' ? 'you can edit' : 'view only'}). Only its owner can change who has access.</p>
    {/if}
  </section>

  {#if canEdit()}
    <section class="stack" id="save-button">
      <h2>Save from other sites</h2>
      <BookmarkInstall />
    </section>

    <section class="stack">
      <h2>Trash</h2>
      {#if trash === null && !loadError}
        <p class="muted">Loading…</p>
      {:else if !trash?.length}
        <p class="muted">The trash is empty. Deleted recipes go here so you can bring them back.</p>
      {:else}
        <ul class="card rows">
          {#each trash as r (r.id)}
            <li>
              <span class="grow who">{r.title}<span class="small muted block">deleted {when(r.deleted_at)}</span></span>
              <button class="btn small" disabled={busy} onclick={() => restore(r)}>Restore</button>
              {#if owner}<button class="btn ghost small danger" disabled={busy} onclick={() => purge(r)} aria-label={`Delete ${r.title} forever`}>✕</button>{/if}
            </li>
          {/each}
        </ul>
        {#if owner && trash.length > 1}<button class="btn small danger" disabled={busy} onclick={empty}>Empty trash ({trash.length})</button>{/if}
        {#if !owner}<p class="small muted">Only the owner can delete recipes forever.</p>{/if}
      {/if}
    </section>
  {/if}

  <section class="stack">
    <h2>Account</h2>
    <p class="small muted">Signed in as {app.user?.email}.</p>
    <div class="row">
      <button class="btn" onclick={() => sb.auth.signOut()}>Sign out</button>
    </div>
  </section>
</main>

<NavBar here="book" />

<style>
  .rows { list-style: none; margin: 0; padding: 4px 12px; }
  .rows li { display: flex; align-items: center; gap: 8px; padding: 10px 0; border-bottom: 1px solid var(--line); min-width: 0; }
  .rows li:last-child { border: none; }
  .who { overflow: hidden; text-overflow: ellipsis; }
  .block { display: block; }
  .sel { width: auto; flex: none; height: 38px; padding: 0 8px; }
  .invite { display: flex; gap: 6px; flex-wrap: wrap; }
  .invite .input[type='email'] { min-width: 180px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  .msg { margin: 0; padding: 8px 10px; background: #fff; border-radius: 8px; font-size: 14px; user-select: all; }
</style>
