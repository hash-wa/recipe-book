<script lang="ts">
  import { lockScroll } from '../lib/scrollLock';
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
  function leave() { go(`#/r/${id}`); }
  /** ✕: straight out when nothing is under way, otherwise ask whether to keep your place. */
  let asking = $state(false);
  $effect(() => { if (asking) return lockScroll(); });
  function exit() {
    if (look !== null || !p!.startedAt || p!.current === -1) return leave();
    asking = true;
  }
  function stopCooking() { clearProgress(id); p = null; leave(); }

  // ── Just looking: step through without timers, ticks or saved progress ─────
  let look = $state<number | null>(null);          // position in the plan's order
  const seq = $derived(order ?? (r ? r.steps.map((_, k) => k) : []));
  function lookAt(k: number) { look = Math.min(seq.length - 1, Math.max(0, k)); scrollTo(0, 0); }
  function cookFromHere() {
    const i = seq[look ?? 0] ?? 0;
    look = null; unlockSound();
    set({ ...p!, startedAt: p!.startedAt ?? Date.now(), current: i });
  }

  // ── Swipe left/right between steps (doesn't tick anything off) ────────────
  let sx = 0, sy = 0;
  function swipeStart(e: PointerEvent) { sx = e.clientX; sy = e.clientY; }
  function swipeEnd(e: PointerEvent) {
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
    const dir = dx < 0 ? 1 : -1;
    if (look !== null) return lookAt(look + dir);
    if (!p || p.current < 0 || p.current >= r!.steps.length) return;
    const at = seq.indexOf(p.current), to = seq[at + dir];
    if (to !== undefined) jump(to);
  }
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
  <header class="cook-top">
    <button class="iconbtn" onclick={exit} aria-label="Leave cook mode"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
    <div class="grow ttl">
      <span class="small muted">{look !== null ? 'Just looking' : p.current >= 0 && p.current < r.steps.length ? `Step ${p.current + 1} of ${r.steps.length}` : 'Cook mode'}</span>
      <h1>{r.title}</h1>
    </div>
    <div class="tools" role="group" aria-label="Display">
      <button onclick={() => resize(-1)} disabled={size === SIZES[0]} aria-label="Smaller text" title="Smaller text"><span class="aa">A</span></button>
      <button onclick={() => resize(1)} disabled={size === SIZES[SIZES.length - 1]} aria-label="Bigger text" title="Bigger text"><span class="aa big-a">A</span></button>
      <button onclick={toggleDark} aria-pressed={dark} aria-label="Dark look" title={dark ? 'Light look' : 'Dark look'}>
        {#if dark}<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></svg>
        {:else}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" /></svg>{/if}
      </button>
    </div>
  </header>

  {#if look !== null}
    <nav class="bar" aria-label="Steps">
      {#each seq as i, k (i)}<button class={['seg', k < look && 'done', k === look && 'here']} onclick={() => lookAt(k)} aria-label={`Step ${i + 1}: ${stepName(i)}`} aria-current={k === look ? 'step' : undefined}><span></span></button>{/each}
    </nav>
  {:else if p.current !== -1}
    <nav class="bar" aria-label="Steps">
      {#each seq as i (i)}
        <button class={['seg', status(i), p.current === i && 'here']} onclick={() => jump(i)}
          aria-label={`Step ${i + 1}: ${stepName(i)}, ${status(i)}`} aria-current={p.current === i ? 'step' : undefined}><span></span></button>
      {/each}
    </nav>
  {/if}

  {#if p.timers.length && look === null}
    <div class="timers" role="status">
      {#each p.timers as t (t.step)}
        <div class={['timer', t.endsAt <= now && 'over']}>
          <span class="ring" aria-hidden="true" style:--f={Math.min(1, Math.max(0, 1 - (t.endsAt - now) / (t.minutes * 60_000)))}></span>
          <button class="tname" onclick={() => jump(t.step)}>{stepName(t.step)}</button>
          <span class="time">{t.endsAt <= now ? 'Time’s up' : countdown(t.endsAt - now)}</span>
          {#if t.endsAt <= now}
            <button class="tbtn" onclick={() => more(t.step)}>+5 min</button>
            <button class="tbtn go" onclick={() => done(t.step)}>Done</button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  <main class={['wrap stack cook', `size-${size}`]} onpointerdown={swipeStart} onpointerup={swipeEnd}>
    {#if look !== null}
      {@render lookView(seq[look]!)}

    {:else if p.current === -1}
      <section class="intro">
        <h2>Before you start</h2>
        <div class="stats">
          {#if plan?.total}<div><strong>{fmtMinutes(plan.total)}</strong><span>ready in</span></div>{/if}
          {#if plan?.handsOn}<div><strong>{fmtMinutes(plan.handsOn)}</strong><span>hands-on</span></div>{/if}
          <div><strong>{r.steps.length}</strong><span>steps</span></div>
        </div>
      </section>
      <section class="panel">
        <span class="label">How much?</span>
        <div class="scales" role="radiogroup" aria-label="Scale the recipe">
          {#each SCALES as k (k)}
            <button role="radio" aria-checked={p.scale === k} class={{ on: p.scale === k }} onclick={() => set({ ...p!, scale: k })}>{formatAmount(k)}×</button>
          {/each}
        </div>
        {#if r.yield_amount}<p class="small muted">Makes {formatAmount(r.yield_amount * p.scale)} {r.yield_unit ?? ''}</p>{/if}
      </section>
      {#if gather?.equipment.length || gather?.oven}
        <section class="panel">
          <span class="label">Get out</span>
          <div class="chipset">
            {#each gather?.equipment ?? [] as e (e)}<span>{toolIcon(e)} {e}</span>{/each}
            {#if gather?.oven}<span class="hot">🔥 Oven {oven(gather.oven).temp}°{oven(gather.oven).unit} · step {r.steps.findIndex(s => s.oven) + 1}</span>{/if}
          </div>
        </section>
      {/if}
      <section class="panel">
        <span class="label">Ingredients ({scaledAll.length})</span>
        <ul class="inglist">{#each scaledAll as g (g.item + (g.unit ?? ''))}<li>{g.label}</li>{/each}</ul>
      </section>
      <div class="bottombar cookbar"><div>
        <button class="btn" onclick={() => lookAt(0)}>👀 Just look</button>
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
          <button class="btn primary" onclick={() => { clearProgress(id); leave(); }}>Back to the recipe</button>
        </div>
      </div>

    {:else if cur}
      {@render stepView(p.current, cur, status(p.current), timerFor(p.current), readySteps(r, p, p.current, order))}
    {/if}
  </main>
{/if}

{#if asking}
  <div class="backdrop" onclick={() => (asking = false)} aria-hidden="true"></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="leave-h">
    <h2 id="leave-h">Leave cook mode?</h2>
    <p class="muted">You’re on step {(p?.current ?? 0) + 1}{p?.timers.length ? ` with ${p.timers.length} timer${p.timers.length > 1 ? 's' : ''} running` : ''}.</p>
    <button class="btn primary block" onclick={leave}>Keep my place</button>
    <button class="btn block danger" onclick={stopCooking}>Stop cooking</button>
    <button class="btn ghost block" onclick={() => (asking = false)}>Stay</button>
  </div>
{/if}

{#snippet lookView(i: number)}
  <p class="looknote">👀 Just looking: nothing is ticked off or timed. Swipe or use the arrows.</p>
  {@render stepBody(i, r!.steps[i]!)}
  <p class="text">{r!.steps[i]!.text}</p>
  {#if r!.steps[i]!.wait_minutes}
    <div class="waitcard"><p><strong>{fmtMinutes(r!.steps[i]!.wait_minutes ?? 0)}</strong> {r!.steps[i]!.wait_unattended ? 'of waiting, no need to watch' : 'of waiting; keep an eye on it'}. When you cook, a timer starts here.</p></div>
  {/if}
  <div class="bottombar cookbar"><div>
    <button class="btn back" onclick={() => lookAt(look! - 1)} disabled={look === 0} aria-label="Previous step">◀</button>
    {#if look! < seq.length - 1}
      <button class="btn grow" onclick={() => lookAt(look! + 1)}>Next step ▶</button>
    {:else}
      <button class="btn grow" onclick={() => { look = null; }}>Back to the start</button>
    {/if}
    <button class="btn primary" onclick={cookFromHere} title="Start cooking at this step">Cook</button>
  </div></div>
{/snippet}

{#snippet stepBody(i: number, s: Step)}
  <div class="stephead">
    <span class="num">{i + 1}</span>
    <h2 class="step-title">{s.title ?? s.text.split(/[.!]/)[0]}</h2>
  </div>
  {#if s.equipment.length || s.oven || s.active_minutes || s.wait_minutes}
    <p class="facts">
      {#each s.equipment as e (e)}<span>{toolIcon(e)} {e}</span>{/each}
      {#if s.oven}<span class="oven">🔥 {oven(s.oven).temp}°{oven(s.oven).unit}</span>{/if}
      {#if s.active_minutes}<span>✋ {fmtMinutes(s.active_minutes)}</span>{/if}
      {#if s.wait_minutes}<span>{s.wait_unattended ? '⏳' : '👀'} {fmtMinutes(s.wait_minutes)}</span>{/if}
    </p>
  {/if}
  {#if s.ingredients.length && look !== null}
    <ul class="inglist">{#each s.ingredients as g, k (k)}<li>{show(g, p!.scale)}</li>{/each}</ul>
  {/if}
{/snippet}

{#snippet stepView(i: number, s: Step, st: StepStatus, t: Timer | null, others: number[])}
  {@render stepBody(i, s)}
  {#if st === 'blocked'}
    <p class="notice">Usually done after {s.after.map(n => `step ${n} (${stepName(n - 1)})`).join(' and ')}.</p>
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
    <div class="waitcard">
      {#if t}
        <div class={['bigring', t.endsAt <= now && 'over']} style:--f={Math.min(1, Math.max(0, 1 - (t.endsAt - now) / (t.minutes * 60_000)))}>
          <p class="countdown">{t.endsAt <= now ? 'Time’s up' : countdown(t.endsAt - now)}</p>
        </div>
        {#if t.endsAt > now && s.wait_unattended}
          {#if others.length}
            <p class="small"><strong>While it waits</strong>, you can do:</p>
            <div class="row">{#each others.slice(0, 3) as o (o)}<button class="btn small soft" onclick={() => jump(o)}>Step {o + 1}: {stepName(o)}</button>{/each}</div>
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
  /* Top: close, title, display buttons */
  .cook-top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 10px; padding: 10px 16px; padding-top: max(10px, env(safe-area-inset-top)); background: var(--bg); max-width: 720px; margin: 0 auto; }
  .cook-top .iconbtn svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  .ttl { display: grid; min-width: 0; line-height: 1.2; }
  .ttl h1 { font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tools { display: flex; background: var(--soft); border-radius: 14px; padding: 3px; }
  .tools button { width: 38px; height: 38px; border: 0; border-radius: 11px; background: none; color: var(--ink); display: grid; place-items: center; cursor: pointer; }
  .tools button:disabled { opacity: .35; cursor: default; }
  .tools button:hover:not(:disabled) { background: var(--card); }
  .tools svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .aa { font-weight: 700; font-size: 13px; } .big-a { font-size: 19px; }

  /* Progress: one segment per step, in plan order */
  .bar { display: flex; gap: 4px; padding: 0 16px 10px; max-width: 720px; margin: 0 auto; position: sticky; top: calc(58px + max(10px, env(safe-area-inset-top))); z-index: 5; background: var(--bg); }
  .seg { flex: 1; height: 22px; padding: 0; border: 0; background: none; cursor: pointer; display: grid; align-items: center; }
  .seg span { display: block; height: 6px; border-radius: 6px; background: var(--soft); transition: background .2s; }
  .seg.done span { background: var(--green); }
  .seg.waiting span { background: repeating-linear-gradient(90deg, var(--orange) 0 6px, var(--orange-soft) 6px 10px); }
  .seg.blocked span { opacity: .5; }
  .seg.here span { background: var(--ink); height: 8px; }

  /* Running timers */
  .timers { position: sticky; top: calc(90px + max(10px, env(safe-area-inset-top))); z-index: 4; display: grid; gap: 6px; padding: 0 16px 8px; max-width: 720px; margin: 0 auto; }
  .timer { display: flex; align-items: center; gap: 10px; padding: 6px 8px 6px 8px; border-radius: 16px; background: var(--ink); color: #fff; box-shadow: 0 6px 18px rgba(0,0,0,.15); }
  :global(html.cook-dark) .timer { background: #3A342C; }
  .timer.over { background: var(--orange); animation: pulse 1s ease-in-out infinite alternate; }
  .ring { width: 30px; height: 30px; border-radius: 50%; flex: none; background: conic-gradient(var(--green) calc(var(--f) * 360deg), rgba(255,255,255,.18) 0); -webkit-mask: radial-gradient(circle, transparent 9px, #000 10px); mask: radial-gradient(circle, transparent 9px, #000 10px); }
  .tname { flex: 1; min-width: 0; text-align: left; background: none; border: 0; color: inherit; font: inherit; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; padding: 0; }
  .time { font-variant-numeric: tabular-nums; font-weight: 700; }
  .tbtn { height: 34px; padding: 0 12px; border-radius: 10px; border: 0; background: #fff; color: #1B1B1B; font-weight: 600; font-size: 13px; cursor: pointer; }
  .tbtn.go { background: #1B1B1B; color: #fff; }
  @keyframes pulse { to { opacity: .85; } }
  @media (prefers-reduced-motion: reduce) { .timer.over { animation: none; } }

  /* Before you start */
  .intro { background: linear-gradient(135deg, var(--green), #F08A55); color: #fff; border-radius: 24px; padding: 20px; display: grid; gap: 14px; }
  .intro h2 { font-size: 22px; }
  .stats { display: flex; gap: 10px; }
  .stats div { flex: 1; background: rgba(255,255,255,.18); border-radius: 16px; padding: 10px 12px; display: grid; }
  .stats strong { font-size: 20px; } .stats span { font-size: 12px; opacity: .9; }
  .panel { background: var(--soft); border-radius: 20px; padding: 14px 16px; display: grid; gap: 10px; }
  .panel p { margin: 0; }
  .label { font-size: 13px; font-weight: 600; color: var(--muted); }
  .scales { display: flex; gap: 6px; }
  .scales button { flex: 1; height: 44px; border: 0; border-radius: 12px; background: var(--card); font-weight: 600; font-size: 15px; cursor: pointer; color: var(--ink); }
  .scales button.on { background: var(--ink); color: var(--bg); }
  .chipset { display: flex; flex-wrap: wrap; gap: 6px; }
  .chipset span { background: var(--card); border-radius: 10px; padding: 7px 11px; font-size: 14px; }
  .chipset .hot { color: var(--orange); font-weight: 600; }
  .inglist { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: var(--t); }
  .inglist li { background: var(--soft); border-radius: 12px; padding: 10px 14px; line-height: 1.35; }
  .panel .inglist li { background: var(--card); }
  .panel .inglist { font-size: 16px; }

  /* A step */
  .stephead { display: flex; gap: 14px; align-items: flex-start; }
  .num { width: 44px; height: 44px; border-radius: 14px; background: var(--green); color: #fff; font-weight: 700; font-size: 20px; display: grid; place-items: center; flex: none; }
  .step-title { font-size: 28px; line-height: 1.15; padding-top: 4px; }
  .facts { margin: 0; display: flex; flex-wrap: wrap; gap: 6px; font-size: 15px; }
  .facts > span { background: var(--soft); border-radius: 99px; padding: 6px 12px; }
  .facts .oven { color: var(--orange); font-weight: 600; }
  .looknote { margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--green-soft); color: var(--green-dark); font-size: 14px; font-weight: 500; }
  .row { display: flex; flex-wrap: wrap; gap: 6px; }
  .checks { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .checks label { display: flex; align-items: center; gap: 14px; min-height: 60px; padding: 10px 16px; background: var(--soft); border-radius: 16px; font-size: var(--t); line-height: 1.3; cursor: pointer; transition: background .15s; }
  .checks input { appearance: none; -webkit-appearance: none; margin: 0; width: 30px; height: 30px; flex: none; border-radius: 50%; cursor: pointer;
    background: var(--card); box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--muted) 45%, transparent); display: grid; place-items: center; transition: background .18s, box-shadow .18s, transform .12s; }
  .checks input::after { content: ''; width: 14px; height: 8px; border-left: 3px solid #fff; border-bottom: 3px solid #fff; transform: translateY(-2px) rotate(-45deg) scale(0); transition: transform .18s cubic-bezier(.3,1.6,.6,1); }
  .checks input:checked { background: var(--green); box-shadow: none; }
  .checks input:checked::after { transform: translateY(-2px) rotate(-45deg) scale(1); }
  .checks input:active { transform: scale(.9); }
  .checks input:focus-visible { outline: 3px solid color-mix(in srgb, var(--green) 55%, transparent); outline-offset: 2px; }
  .checks label.ticked { background: var(--green-soft); color: var(--muted); }
  .checks label.ticked span { text-decoration: line-through; }
  .text { font-size: var(--t); line-height: 1.55; margin: 0; }
  .waitcard { background: var(--soft); border-radius: 20px; padding: 16px; display: grid; gap: 10px; }
  .waitcard p { margin: 0; }
  .bigring { width: 200px; height: 200px; margin: 4px auto; border-radius: 50%; display: grid; place-items: center; position: relative;
    background: conic-gradient(var(--green) calc(var(--f) * 360deg), var(--card) 0); }
  .bigring::before { content: ''; position: absolute; inset: 12px; border-radius: 50%; background: var(--soft); }
  .bigring.over { background: var(--orange); }
  .countdown { position: relative; font-size: 40px; font-weight: 700; font-variant-numeric: tabular-nums; margin: 0; }
  .bigring.over .countdown { color: var(--orange); font-size: 26px; }
  .btn.soft { background: var(--card); border-color: transparent; }

  /* Text size: the step, its ingredients and the countdown grow together */
  .cook { --t: 20px; touch-action: pan-y; }
  .cook.size-s { --t: 17px; } .cook.size-s .step-title { font-size: 24px; }
  .cook.size-l { --t: 24px; } .cook.size-l .step-title { font-size: 32px; }
  .cook.size-xl { --t: 29px; } .cook.size-xl .step-title { font-size: 38px; }
  .cook.size-xxl { --t: 35px; } .cook.size-xxl .step-title { font-size: 44px; }
  .cook.size-xl .facts, .cook.size-l .facts { font-size: 17px; } .cook.size-xxl .facts { font-size: 19px; }

  /* Big buttons you can hit with a floury knuckle */
  .cookbar .btn { height: 64px; font-size: 18px; border-radius: 20px; }
  .cookbar .back { width: 64px; padding: 0; flex: none; font-size: 20px; }
  .center { text-align: center; padding-top: 40px; }
  .center .row { justify-content: center; }
  .big { font-size: 48px; margin: 0; }

  /* Leave? */
  .backdrop { position: fixed; inset: 0; z-index: 30; background: rgba(0,0,0,.4); }
  .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 31; max-width: 520px; margin: 0 auto; background: var(--card); border-radius: 24px 24px 0 0; padding: 22px 20px calc(18px + env(safe-area-inset-bottom)); display: grid; gap: 10px; animation: up .2s ease-out; }
  .sheet p { margin: 0 0 6px; }
  .sheet .btn { height: 52px; }
  @keyframes up { from { transform: translateY(100%); } }
</style>
