import { app, toast } from './state.svelte';
import { setCookNotes, type RecipeRow } from './data';

/** Saves the notes for next time; returns whether it worked. */
export async function saveNotes(r: RecipeRow, text: string): Promise<boolean> {
  const row = app.recipes.find(x => x.id === r.id);
  if (!row) return false;
  const before = row.cook_notes;
  row.cook_notes = text.trim() || null;
  try {
    const at = await setCookNotes(row.id, text);
    if (at) row.updated_at = at;
    return true;
  } catch (e) {
    row.cook_notes = before;
    toast((e as Error).message, 'error');
    return false;
  }
}

/** Adds a dated line to the notes: "1 Jan: needed 5 more minutes" */
export function withDatedLine(notes: string | null, line: string, d = new Date()): string {
  const date = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return [notes?.trim(), `${date}: ${line.trim()}`].filter(Boolean).join('\n');
}
