<script lang="ts">
  import { onMount } from 'svelte';
  import { app, go } from '../lib/state.svelte';
  import { planOrder, planRecipe } from '../lib/schedule';
  import { deriveIngredients, fmtMinutes, formatAmount, ingredientLabel, type Step } from '../lib/model';
  import { convertIngredient, convertOven, loadUnits } from '../lib/units';
  import CookNotes from './CookNotes.svelte';
  import {
    SCALES, addTime, clearProgress, countdown, finishStep, gatherList, loadProgress, newProgress, nextStep,
    readySteps, saveProgress, scaleIngredient, startTimer, stepStatus, type CookProgress, type StepStatus, type Timer
  } from '../lib/cook';

  let { id }: { id: string } = $props();
  const row = $derived(app.recipes.find(x => x.id === id));
  const r = $derived(row?.structured ?? null);

  // svelte-ignore state_referenced_locally
  let p = $state<CookProgress | null>(row?.structured ? loadProgress(id, row.structured) : null);
  let now = $state(Date.now());
  const alerted = new Set<number>();          // timers already announced this session

  $effect(() => { if (p) saveProgress(id, $state.snapshot(p) as CookProgress); });

  const set = (q: CookProgress) => { p = q; };
  const status = (i: number) => stepStatus(r!, p!, i);
  const cur = $derived(p && r && p.current >= 0 && p.current < r.steps.length ? r.steps[p.current]! : null);
  const timerFor = (i: number) => p?.timers.find(t => t.step === i) ?? null;
  const overTimers = $derived(p ? p.timers.filter(t => t.endsAt <= now) : []);
  const units = loadUnits();   // as chosen on the recipe page
  const show = (g: Parameters<typeof scaleIngredient>[0], k: number) => ingredientLabel(convertIngredient(scaleIngredient(g, k), units));
  const oven = (o: Step['oven']) => convertOven(o, units)!;
  const gather = $derived(r ? gatherList(r) : null);
  const scaledAll = $derived(r && p ? deriveIngredients({ ...r, steps: r.steps.map(s => ({ ...s, ingredients: s.ingredients.map(g => convertIngredient(scaleIngredient(g, p!.scale), units)) })) }) : []);
  const plan = $derived(r ? planRecipe(r) : null);
  const order = $derived(plan ? planOrder(plan) : undefined);
  const stepName = (i: number) => r!.steps[i]!.title ?? `Step ${i + 1}`;

  // ── Screen awake, sound, vibration ─────────────────────────────────────────
  let wake: WakeLockSentinel | null = null;
  async function keepAwake() {
    try { if (document.visibilityState === 'visible' && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); }
    catch { /* not allowed (battery saver, old browser): fine */ }
  }
  let audio: AudioContext | null = null;
  function unlockSound() {
    try { audio ??= new AudioContext(); if (audio.state === 'suspended') void audio.resume(); } catch { /* no sound */ }
  }
  function ring() {
    navigator.vibrate?.([300, 150, 300, 150, 300]);
    if (!audio) return;
    for (let k = 0; k < 3; k++) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + k * 0.45;
      o.frequency.value = 880; g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.4);
    }
  }

  onMount(() => {
    void keepAwake();
    const vis = () => { if (document.visibilityState === 'visible') { void keepAwake(); now = Date.now(); } };
    document.addEventListener('visibilitychange', vis);
    const tick = setInterval(() => {
      now = Date.now();
      for (const t of p?.timers ?? []) if (t.endsAt <= now && !alerted.has(t.step)) { alerted.add(t.step); ring(); }
    }, 1000);
    // timers that ended while the page was closed are announced quietly (no ring on load)
    for (const t of p?.timers ?? []) if (t.endsAt <= Date.now()) alerted.add(t.step);
    return () => { clearInterval(tick); document.removeEventListener('visibilitychange', vis); void wake?.release(); audio?.close(); };
  });

  // ── Actions ────────────────────────────────────────────────────────────────
  function begin() {
    unlockSound();
    set({ ...p!, startedAt: p!.startedAt ?? Date.now(), current: nextStep(r!, p!, -1, order) });
  }
  function restart() { clearProgress(id); alerted.clear(); p = newProgress(r!); }
  function toggle(k: string) {
    unlockSound();
    set({ ...p!, checked: p!.checked.includes(k) ? p!.checked.filter(x => x !== k) : [...p!.checked, k] });
  }
  function done(i: number) {
    unlockSound(); alerted.delete(i);
    const q = finishStep(r!, p!, i, order);
    set(q.current === -2 ? { ...q, current: nextStep(r!, q, -1, order) } : q);   // was only waiting: carry on
    scrollTo(0, 0);
  }
  function jump(i: number) { set({ ...p!, current: i, startedAt: p!.startedAt ?? Date.now() }); scrollTo(0, 0); }
  function timer(i: number) { unlockSound(); alerted.delete(i); set(startTimer(p!, i, r!.steps[i]!.wait_minutes ?? 0)); }
  function more(i: number) { alerted.delete(i); set(addTime(p!, i, 5)); }
  function moveOn(i: number) { set({ ...p!, current: nextStep(r!, p!, i, order) }); scrollTo(0, 0); }
  function exit() { go(`#/r/${id}`); }
  /** The step before this one in the plan's order. */
  function back(i: number) {
    const seq = order ?? r!.steps.map((_, k) => k);
    const at = seq.indexOf(i);
    if (at > 0) jump(seq[at - 1]!);
  }
  const toolIcon = (e: string) => (/bowl/i.test(e) ? '🥣' : '🍳');
  const isFirst = (i: number) => (order ?? [0])[0] === i;

  // ── Kitchen view: text size and a dark look, remembered on this device ─────
  const SIZES = ['s', 'm', 'l', 'xl', 'xxl'] as const;
  let size = $state<(typeof SIZES)[number]>((SIZES as readonly string[]).includes(localStorage.getItem('rb-cook-size') ?? '') ? localStorage.getItem('rb-cook-size') as 'm' : 'm');
  let dark = $state(localStorage.getItem('rb-cook-dark') ? localStorage.getItem('rb-cook-dark') === '1' : matchMedia('(prefers-color-scheme: dark)').matches);
  function resize(by: 1 | -1) {
    const i = Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + by));
    size = SIZES[i]!; localStorage.setItem('rb-cook-size', size);
  }
  function toggleDark() { dark = !dark; localStorage.setItem('rb-cook-dark', dark ? '1' : '0'); }
  $effect(() => {
    document.documentElement.classList.toggle('cook-dark', dark);
    return () => document.documentElement.classList.remove('cook-dark');
  });
</script>

{#if !row || !r || !p}
  <main class="wrap stack"><p>This recipe isn’t in steps yet.</p><a class="btn" href="#/r/{id}">← Back</a></main>
{:else}
  <header class="topbar cook-top">
    <button class="btn ghost small" onclick={exit} aria-label="Leave cook mode">✕</button>
    <h1 class="grow">{r.title}</h1>
    {#if p.current !== -1}<span class="chip">{formatAmount(p.scale)}×</span>{/if}
    <div class="sizes" role="group" aria-label="Text size">
      <button class="btn ghost small" onclick={() => resize(-1)} disabled={size === SIZES[0]} aria-label="Smaller text" title="Smaller text"><span class="aa">A−</span></button>
      <button class="btn ghost small" onclick={() => resize(1)} disabled={size === SIZES[SIZES.length - 1]} aria-label="Bigger text" title="Bigger text"><span class="aa big-a">A+</span></button>
    </div>
    <button class="btn ghost small" onclick={toggleDark} aria-pressed={dark} aria-label="Dark look" title={dark ? 'Light look' : 'Dark look'}>{dark ? '☀️' : '🌙'}</button>
  </header>

  {#if p.current !== -1}
    <nav class="pills" aria-label="Steps">
      {#each r.steps as _, i (i)}
        <button class={['pill', status(i), p.current === i && 'here']} onclick={() => jump(i)}
          aria-label={`Step ${i + 1}: ${stepName(i)}, ${status(i)}`} aria-current={p.current === i ? 'step' : undefined}>
          {status(i) === 'done' ? '✓' : status(i) === 'waiting' ? '⏱' : i + 1}
        </button>
      {/each}
    </nav>
  {/if}

  {#if p.timers.length}
    <div class="timers" role="status">
      {#each p.timers as t (t.step)}
        <div class={['timer', t.endsAt <= now && 'over']}>
          <button class="tname" onclick={() => jump(t.step)}>{stepName(t.step)}</button>
          <span class="time">{t.endsAt <= now ? 'Time’s up' : countdown(t.endsAt - now)}</span>
          {#if t.endsAt <= now}
            <button class="btn small" onclick={() => more(t.step)}>+5 min</button>
            <button class="btn small primary" onclick={() => done(t.step)}>Done</button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  <main class={['wrap stack cook', `size-${size}`]}>
    {#if p.current === -1}
      <h2>Before you start</h2>
      <div class="card pad stack">
        <div>
          <span class="label">How much?</span>
          <div class="scales" role="radiogroup" aria-label="Scale the recipe">
            {#each SCALES as k (k)}
              <button role="radio" aria-checked={p.scale === k} class={['btn small', p.scale === k && 'primary']} onclick={() => set({ ...p!, scale: k })}>{formatAmount(k)}×</button>
            {/each}
          </div>
          {#if plan?.total}<p><strong>Ready in about {fmtMinutes(plan.total)}</strong> <span class="muted">({fmtMinutes(plan.handsOn)} hands-on). Steps come in the order of the plan.</span></p>{/if}
          {#if r.yield_amount}<p class="small muted">Makes {formatAmount(r.yield_amount * p.scale)} {r.yield_unit ?? ''}</p>{/if}
        </div>
        {#if gather?.oven}<p><strong>Oven:</strong> {oven(gather.oven).temp}°{oven(gather.oven).unit}. Step {r.steps.findIndex(s => s.oven) + 1} tells you when to turn it on.</p>{/if}
        {#if gather?.equipment.length}
          <div><span class="label">Get out</span><p>{gather.equipment.join(' · ')}</p></div>
        {/if}
        <div>
          <span class="label">Ingredients ({scaledAll.length})</span>
          <ul class="plain">{#each scaledAll as g (g.item + (g.unit ?? ''))}<li>{g.label}</li>{/each}</ul>
        </div>
      </div>
      <div class="bottombar"><div>
        {#if p.startedAt}<button class="btn" onclick={restart}>Start over</button>{/if}
        <button class="btn primary grow" onclick={begin}>{p.startedAt ? `Resume at step ${Math.max(0, nextStep(r, p, -1, order)) + 1}` : 'Start cooking'}</button>
      </div></div>

    {:else if p.current === -2}
      <div class="center stack">
        <p class="big">⏱</p>
        <h2>Nothing to do until the timer ends</h2>
        <p class="muted">Keep this screen open: it rings when time’s up.</p>
      </div>

    {:else if p.current >= r.steps.length}
      <div class="center stack">
        <p class="big">🎉</p>
        <h2>All done</h2>
        {#if p.startedAt}<p class="muted">Took {fmtMinutes((now - p.startedAt) / 60_000)}.</p>{/if}
        {#if row}<CookNotes r={row} mode="after" />{/if}
        <div class="row">
          <button class="btn" onclick={() => { restart(); }}>Cook again</button>
          <button class="btn primary" onclick={() => { clearProgress(id); exit(); }}>Back to the recipe</button>
        </div>
      </div>

    {:else if cur}
      {@render stepView(p.current, cur, status(p.current), timerFor(p.current), readySteps(r, p, p.current, order))}
    {/if}
  </main>
{/if}

{#snippet stepView(i: number, s: Step, st: StepStatus, t: Timer | null, others: number[])}
  <p class="small muted">Step {i + 1} of {r!.steps.length}</p>
  <h2 class="step-title">{s.title ?? s.text.split(/[.!]/)[0]}</h2>
  {#if st === 'blocked'}
    <p class="notice">Usually done after {s.after.map(n => `step ${n} (${stepName(n - 1)})`).join(' and ')}.</p>
  {/if}
  {#if s.equipment.length || s.oven || s.active_minutes}
    <p class="facts">
      {#each s.equipment as e (e)}<span>{toolIcon(e)} {e}</span>{/each}
      {#if s.oven}<span class="oven">🔥 Oven {oven(s.oven).temp}°{oven(s.oven).unit}</span>{/if}
      {#if s.active_minutes}<span>✋ {fmtMinutes(s.active_minutes)}</span>{/if}
    </p>
  {/if}

  {#if s.ingredients.length}
    <ul class="checks" aria-label="Ingredients for this step">
      {#each s.ingredients as g, k (k)}
        <li>
          <label class={[p!.checked.includes(`${i}:${k}`) && 'ticked']}>
            <input type="checkbox" checked={p!.checked.includes(`${i}:${k}`)} onchange={() => toggle(`${i}:${k}`)} />
            <span>{show(g, p!.scale)}</span>
          </label>
        </li>
      {/each}
    </ul>
    {#if p!.scale !== 1}<p class="small muted">Amounts are scaled {formatAmount(p!.scale)}×; numbers in the text below aren’t.</p>{/if}
  {/if}

  <p class="text">{s.text}</p>

  {#if s.wait_minutes && st !== 'done'}
    <div class="card pad wait">
      {#if t}
        <p class={['countdown', t.endsAt <= now && 'over']}>{t.endsAt <= now ? 'Time’s up' : countdown(t.endsAt - now)}</p>
        {#if t.endsAt > now && s.wait_unattended}
          {#if others.length}
            <p class="small"><strong>While it waits</strong>, you can do:</p>
            <div class="row">{#each others.slice(0, 3) as o (o)}<button class="btn small" onclick={() => jump(o)}>Step {o + 1}: {stepName(o)}</button>{/each}</div>
          {/if}
        {/if}
      {:else}
        <p><strong>{fmtMinutes(s.wait_minutes)}</strong> {s.wait_unattended ? 'waiting, no need to watch' : 'waiting, keep an eye on it'}</p>
        <button class="btn primary block" onclick={() => timer(i)}>Start {fmtMinutes(s.wait_minutes)} timer</button>
      {/if}
    </div>
  {/if}

  <div class="bottombar cookbar"><div>
    {#if !isFirst(i)}<button class="btn back" onclick={() => back(i)} aria-label="Previous step">◀</button>{/if}
    {#if t && t.endsAt > now && !s.wait_unattended}
      <button class="btn primary grow" onclick={() => done(i)}>Done early</button>
    {:else if t && t.endsAt > now}
      <button class="btn" onclick={() => done(i)}>Done early</button>
      <button class="btn primary grow" onclick={() => moveOn(i)}>{others.length ? 'Next while it waits' : 'Wait for the timer'}</button>
    {:else if st === 'done'}
      <button class="btn primary grow" onclick={() => moveOn(i)}>Next step ▶</button>
    {:else}
      <button class="btn primary grow" onclick={() => done(i)}>✓ Done{i + 1 < r!.steps.length ? ', next' : ''}</button>
    {/if}
  </div></div>
{/snippet}

<style>
  .cook-top h1 { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .pills { display: flex; gap: 6px; overflow-x: auto; padding: 4px 16px 8px; max-width: 720px; margin: 0 auto; }
  .pill { flex: none; width: 34px; height: 34px; border-radius: 50%; border: 1.5px solid var(--line); background: var(--card); font-weight: 600; font-size: 14px; color: var(--muted); cursor: pointer; }
  .pill.done { background: var(--green-soft); border-color: var(--green-soft); color: var(--green-dark); }
  .pill.waiting { background: var(--orange-soft); border-color: var(--orange-soft); color: var(--orange); }
  .pill.blocked { opacity: .6; }
  .pill.here { border-color: var(--green); color: var(--ink); box-shadow: 0 0 0 2px var(--green-soft); }
  .timers { position: sticky; top: 56px; z-index: 4; display: grid; gap: 6px; padding: 0 16px 8px; max-width: 720px; margin: 0 auto; }
  .timer { display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px 12px; border-radius: 12px; background: var(--ink); color: #fff; }
  .timer.over { background: var(--orange); animation: pulse 1s ease-in-out infinite alternate; }
  .timer .btn { background: #fff; color: var(--ink); border-color: #fff; }
  .timer .btn.primary { background: var(--green); color: #fff; border-color: var(--green); }
  .tname { flex: 1; min-width: 0; text-align: left; background: none; border: 0; color: inherit; font: inherit; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; padding: 0; }
  .time { font-variant-numeric: tabular-nums; font-weight: 700; }
  @keyframes pulse { to { opacity: .8; } }
  @media (prefers-reduced-motion: reduce) { .timer.over { animation: none; } }
  .pad { padding: 14px; }
  .label { display: block; font-size: 13px; font-weight: 600; color: var(--muted); margin-bottom: 6px; }
  .scales, .row { display: flex; flex-wrap: wrap; gap: 6px; }
  .step-title { font-size: 28px; }
  .facts { margin: 0; display: flex; flex-wrap: wrap; gap: 2px 16px; color: var(--muted); font-size: 15px; }
  .facts .oven { color: var(--orange); font-weight: 600; }
  .sizes { display: flex; } .sizes .btn { padding: 0 9px; }
  .aa { font-weight: 700; font-size: 14px; } .big-a { font-size: 18px; }
  /* Text size: the step, its ingredients and the countdown grow together */
  .cook { --t: 20px; }
  .cook.size-s { --t: 17px; }
  .cook.size-s .step-title { font-size: 24px; }
  .cook.size-l { --t: 24px; }
  .cook.size-xl { --t: 29px; }
  .cook.size-xxl { --t: 35px; }
  .cook.size-xxl .step-title { font-size: 44px; }
  .cook.size-xxl .facts { font-size: 19px; }
  .cook.size-l .step-title { font-size: 32px; }
  .cook.size-xl .step-title { font-size: 38px; }
  .cook.size-xl .facts, .cook.size-l .facts { font-size: 17px; }
  /* Big buttons you can hit with a floury knuckle */
  .cookbar .btn { height: 64px; font-size: 18px; border-radius: 16px; }
  .cookbar .back { width: 64px; padding: 0; flex: none; font-size: 20px; }
  .checks { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .checks label { display: flex; align-items: center; gap: 14px; min-height: 60px; padding: 10px 14px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; font-size: var(--t); line-height: 1.3; cursor: pointer; }
  .checks input { width: 28px; height: 28px; accent-color: var(--green); flex: none; }
  .checks label.ticked { background: var(--green-soft); border-color: var(--green-soft); color: var(--muted); }
  .checks label.ticked span { text-decoration: line-through; }
  .text { font-size: var(--t); line-height: 1.5; }
  .wait p { margin: 0 0 10px; }
  .countdown { font-size: 44px; font-weight: 700; font-variant-numeric: tabular-nums; text-align: center; }
  .countdown.over { color: var(--orange); }
  .center { text-align: center; padding-top: 40px; }
  .center .row { justify-content: center; }
  .big { font-size: 48px; margin: 0; }
</style>
