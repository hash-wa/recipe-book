<script lang="ts">
  import { amountText, emptyIngredient, fmtMinutes, ingredientLabel, parseAmount, type Step } from '../lib/model';

  let { step = $bindable(), n, count, open, ontoggle, onmove, onremove, onmoveingredient }: {
    step: Step; n: number; count: number; open: boolean;
    ontoggle: () => void; onmove: (to: number) => void; onremove: () => void;
    onmoveingredient: (index: number, toStep: number) => void;
  } = $props();

  let badAmount = $state<Record<number, boolean>>({});

  const summary = $derived([
    ...step.equipment.slice(0, 1),
    step.oven ? `Oven ${step.oven.temp}°${step.oven.unit}` : '',
    step.wait_minutes ? `${fmtMinutes(step.wait_minutes)} ${step.wait_unattended ? 'waiting' : 'watching'}` : '',
    step.ingredients.length ? step.ingredients.map(g => g.item).filter(Boolean).join(', ') : ''
  ].filter(Boolean).join(' · ') || step.text.slice(0, 80));

  const num = (v: string): number | null => {
    const x = parseFloat(v.replace(',', '.'));
    return Number.isFinite(x) && x >= 0 ? x : null;
  };
  const text = (v: string): string | null => v.trim() || null;

  function setAmount(i: number, v: string) {
    const a = parseAmount(v);
    badAmount[i] = a === null;
    if (a) { step.ingredients[i]!.amount = a.amount; step.ingredients[i]!.amount_max = a.amount_max; }
  }
  function toggleAfter(k: number, on: boolean) {
    step.after = on ? [...new Set([...step.after, k])].sort((a, b) => a - b) : step.after.filter(x => x !== k);
  }
  function setOven(temp: string, unit: 'F' | 'C') {
    const t = num(temp);
    step.oven = t ? { temp: t, unit } : null;
  }
</script>

<li class={["card", { open }]}>
  <button class="head" onclick={ontoggle} aria-expanded={open}>
    <span class="n">{n}</span>
    <span class="grow">
      <strong>{step.title || `Step ${n}`}</strong>
      {#if !open}<span class="small muted sum">{summary}</span>{/if}
    </span>
    <span class="muted" aria-hidden="true">{open ? '▴' : '▾'}</span>
  </button>

  {#if open}
    <div class="body stack">
      <label class="field"><span>Step title</span>
        <input class="input" placeholder="e.g. Dry ingredients" value={step.title ?? ''} oninput={e => (step.title = text(e.currentTarget.value))} />
      </label>

      <div>
        <div class="label">Ingredients in this step</div>
        <ul class="ings">
          {#each step.ingredients as g, i (i)}
            <li class="ing">
              <input class={['input amt', { bad: badAmount[i] }]} aria-label="Amount" aria-invalid={badAmount[i] ? 'true' : undefined} placeholder="2" value={amountText(g)}
                onchange={e => setAmount(i, e.currentTarget.value)} />
              <input class="input unit" aria-label="Unit" placeholder="cups" value={g.unit ?? ''} oninput={e => (g.unit = text(e.currentTarget.value))} />
              <input class="input item" aria-label="Ingredient" placeholder="flour" bind:value={g.item} />
              <details class="more">
                <summary aria-label="More for {ingredientLabel(g) || 'this ingredient'}">⋯</summary>
                <div class="pop stack">
                  <label class="field"><span>Preparation</span><input class="input" placeholder="melted, finely chopped" value={g.prep ?? ''} oninput={e => (g.prep = text(e.currentTarget.value))} /></label>
                  <label class="field"><span>Other measure</span><input class="input" placeholder="233 g" value={g.alt ?? ''} oninput={e => (g.alt = text(e.currentTarget.value))} /></label>
                  {#if count > 1}
                    <label class="field"><span>Move to step</span>
                      <select class="input" onchange={e => onmoveingredient(i, +e.currentTarget.value)}>
                        <option value="" selected disabled>Choose…</option>
                        {#each Array.from({ length: count }, (_, k) => k) as k (k)}{#if k !== n - 1}<option value={k}>Step {k + 1}</option>{/if}{/each}
                      </select>
                    </label>
                  {/if}
                  <button class="btn small danger" onclick={() => { step.ingredients.splice(i, 1); badAmount = {}; }}>Remove ingredient</button>
                </div>
              </details>
            </li>
            {#if badAmount[i]}<li class="small err">Use a number like 2, ½, 1 1/2 or 2-3.</li>{/if}
          {/each}
        </ul>
        <button class="btn small" onclick={() => step.ingredients.push(emptyIngredient())}>+ Ingredient</button>
      </div>

      <label class="field"><span>What to do</span>
        <textarea class="input" bind:value={step.text} placeholder="Whisk together."></textarea>
      </label>

      <label class="field"><span>Bowls, pans and tools (comma-separated)</span>
        <input class="input" placeholder="medium bowl, whisk" value={step.equipment.join(', ')}
          onchange={e => (step.equipment = [...new Set(e.currentTarget.value.split(',').map(x => x.trim()).filter(Boolean))])} />
      </label>

      <div class="grid">
        <label class="field"><span>Hands-on (min)</span>
          <input class="input" inputmode="decimal" value={step.active_minutes ?? ''} onchange={e => (step.active_minutes = num(e.currentTarget.value))} />
        </label>
        <label class="field"><span>Waiting (min)</span>
          <input class="input" inputmode="decimal" value={step.wait_minutes ?? ''} onchange={e => (step.wait_minutes = num(e.currentTarget.value))} />
        </label>
        <label class="field"><span>Oven</span>
          <span class="row">
            <input class="input" inputmode="numeric" placeholder="—" value={step.oven?.temp ?? ''} onchange={e => setOven(e.currentTarget.value, step.oven?.unit ?? 'F')} />
            <select class="input u" aria-label="Oven unit" value={step.oven?.unit ?? 'F'} onchange={e => setOven(String(step.oven?.temp ?? ''), e.currentTarget.value as 'F' | 'C')}>
              <option>F</option><option>C</option>
            </select>
          </span>
        </label>
      </div>
      {#if step.wait_minutes}
        <label class="check"><input type="checkbox" bind:checked={step.wait_unattended} /> Nothing to do while waiting (other steps can run meanwhile)</label>
      {/if}

      {#if n > 1}
        <fieldset>
          <legend class="label">Must come after</legend>
          <div class="chips">
            {#each Array.from({ length: n - 1 }, (_, k) => k + 1) as k (k)}
              <label class={['chip pick', { on: step.after.includes(k) }]}>
                <input type="checkbox" class="sr-only" checked={step.after.includes(k)} onchange={e => toggleAfter(k, e.currentTarget.checked)} />Step {k}
              </label>
            {/each}
          </div>
          <p class="small muted">Only steps whose result or bowl this one needs. Leave the rest so they can run at the same time.</p>
        </fieldset>
      {/if}

      <div class="row tools">
        <button class="btn small" disabled={n === 1} onclick={() => onmove(n - 2)} aria-label="Move step up">↑</button>
        <button class="btn small" disabled={n === count} onclick={() => onmove(n)} aria-label="Move step down">↓</button>
        <span class="grow"></span>
        <button class="btn small danger" onclick={onremove} disabled={count === 1}>Delete step</button>
      </div>
    </div>
  {/if}
</li>

<style>
  li.card { list-style: none; }
  li.card.open { background: var(--card); box-shadow: 0 2px 10px rgba(0,0,0,.05); }
  .head { display: flex; gap: 12px; align-items: center; width: 100%; padding: 14px; background: none; border: none; text-align: left; cursor: pointer; }
  .head strong { display: block; }
  .sum { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .n { width: 28px; height: 28px; border-radius: 50%; background: var(--green); color: #fff; display: grid; place-items: center; font-weight: 600; font-size: 14px; flex: none; }
  .body { padding: 0 14px 14px; }
  .label { font-size: 13px; font-weight: 600; color: var(--muted); margin-bottom: 6px; padding: 0; }
  .ings { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 6px; }
  .ing { display: grid; grid-template-columns: 64px 76px 1fr 40px; gap: 6px; align-items: center; }
  .ing .input { min-height: 40px; padding: 8px; min-width: 0; }
  .grid > *, .grid .input { min-width: 0; }
  .amt.bad { border-color: var(--red); }
  .err { color: var(--red); }
  .more { position: relative; }
  .more summary { list-style: none; height: 40px; display: grid; place-items: center; border-radius: 10px; cursor: pointer; color: var(--muted); font-weight: 700; }
  .more summary::-webkit-details-marker { display: none; }
  .more[open] summary { background: var(--soft); }
  .pop { position: absolute; right: 0; top: 44px; z-index: 3; width: 260px; padding: 12px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,.12); }
  .grid { display: grid; grid-template-columns: 1fr 1fr 1.3fr; gap: 8px; }
  .u { width: 64px; flex: none; }
  .check { display: flex; gap: 8px; align-items: flex-start; font-size: 14px; }
  .check input { margin-top: 3px; }
  fieldset { border: none; padding: 0; margin: 0; }
  .pick { cursor: pointer; }
  .pick.on { background: var(--ink); color: #fff; }
  .pick:has(:focus-visible) { outline: 3px solid color-mix(in srgb, var(--green) 55%, transparent); }
  .tools { padding-top: 4px; }
  @media (max-width: 420px) { .grid { grid-template-columns: 1fr 1fr; } .grid label:last-child { grid-column: span 2; } }
</style>
