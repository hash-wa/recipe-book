import { app, toast } from './state.svelte';
import { setFavorite, type RecipeRow } from './data';

/** Flips the heart at once, then saves; puts it back if saving fails. */
export async function toggleFavorite(r: RecipeRow): Promise<void> {
  const row = app.recipes.find(x => x.id === r.id);
  if (!row) return;
  const want = !row.favorite;
  row.favorite = want;
  try {
    const at = await setFavorite(row.id, want);
    if (at) row.updated_at = at;
  } catch (e) {
    row.favorite = !want;
    toast((e as Error).message, 'error');
  }
}

/** Tags compare without case or spaces, and "*" (the old favourite mark) is not a tag. */
export const normTag = (t: string) => t.trim().toLowerCase();
export const visibleTags = (tags: string[]) => [...new Set(tags.map(normTag).filter(t => t && t !== '*'))];
