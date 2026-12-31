// "Use my Claude.ai chat": the free path. The app builds a prompt, the cook pastes it
// into their own Claude.ai chat, then pastes Claude's answer back here.
import { RECIPE_INSTRUCTIONS } from '../../../supabase/functions/_shared/recipe-prompt.ts';
import { validateRecipe, type StructuredRecipe } from './model';

export const CLAUDE_URL = 'https://claude.ai/new';

export type ChatSource =
  | { kind: 'url'; url: string }
  | { kind: 'text'; text: string }
  | { kind: 'photo' };

const SHAPE = `{
  "title": "string",
  "yield_amount": number or null,
  "yield_unit": "string" or null,
  "notes": "string" or null,
  "to_confirm": ["string"],
  "steps": [
    {
      "title": "string" or null,
      "text": "string",
      "ingredients": [
        { "amount": number or null, "amount_max": number or null, "unit": "string" or null,
          "item": "string", "prep": "string" or null, "alt": "string" or null }
      ],
      "equipment": ["string"],
      "oven": { "temp": number, "unit": "C" or "F" } or null,
      "active_minutes": number or null,
      "wait_minutes": number or null,
      "wait_unattended": true or false,
      "after": [step numbers, starting at 1]
    }
  ]
}`;

export function chatPrompt(src: ChatSource): string {
  const input =
    src.kind === 'url' ? `The recipe is on this page. Open it and use only the recipe:\n${src.url}` :
    src.kind === 'photo' ? 'The recipe is in the photo I’ve attached.' :
    `The recipe:\n"""\n${src.text.trim()}\n"""`;
  return `${RECIPE_INSTRUCTIONS}

Reply with only one JSON object in a single \`\`\`json code block, no other text, in exactly this shape:
${SHAPE}

${input}`;
}

/** Reads Claude's pasted answer. Accepts a bare JSON object or one inside a code block or surrounding text. */
export function parseChatReply(reply: string): { recipe: StructuredRecipe; warnings: string[] } {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  let body = (fenced ?? reply).trim();
  const a = body.indexOf('{'), b = body.lastIndexOf('}');
  const cutOff = new Error("The answer is cut off or isn’t valid JSON. Ask Claude to “send the full JSON again”, then paste that.");
  if (a >= 0 && b <= a) throw cutOff;
  if (a < 0) throw new Error('That doesn’t look like Claude’s answer. Copy the whole reply, including the { … } part.');
  body = body.slice(a, b + 1);
  let data: unknown;
  try { data = JSON.parse(body); }
  catch { throw cutOff; }
  const v = validateRecipe(data);
  if (!v.ok) throw new Error(`Claude’s answer isn’t a usable recipe: ${v.errors.slice(0, 3).join('; ')}.`);
  return { recipe: v.recipe, warnings: v.warnings };
}
