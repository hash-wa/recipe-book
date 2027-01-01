// Talking to Supabase: the book, its recipes, saving, photos and AI conversion.
import { createClient, FunctionsHttpError, type User } from '@supabase/supabase-js';
import { toPlainText, validateRecipe, type StructuredRecipe } from './model';

// From Supabase → Project Settings → API. The publishable key is meant to be public:
// row-level security (supabase/schema.sql) guards the data.
export const SUPABASE_URL = 'https://mdfcgrddjfoolgookkep.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Ix7KzeRPUO6oHOaoC7z4_g_BGxRcZp_';
const PHOTO_BUCKET = 'recipe-photos';
const PHOTO_LINK_TTL = 7 * 24 * 3600;

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

export type Role = 'owner' | 'editor' | 'viewer';
export interface Book { id: string; name: string; owner_id: string }
export interface RecipeRow {
  id: string;
  title: string;
  source_url: string | null;
  source_links: string[] | null;
  image_url: string | null;
  image_path: string | null;
  ingredients: string[];
  steps: string[];
  tags: string[];
  favorite: boolean;
  /** The cook's own notes for next time (not part of the recipe text) */
  cook_notes: string | null;
  structured: StructuredRecipe | null;
  created_at: string;
  updated_at: string;
}
const COLS = 'id,title,source_url,source_links,image_url,image_path,ingredients,steps,tags,favorite,cook_notes,structured,created_at,updated_at';

export class NeedsSchemaUpdate extends Error {}

export async function signIn() {
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } }
  });
  if (error) throw error;
}

export interface BookChoice { book: Book; role: Role }
const CHOSEN_BOOK = 'rb-book';

/** Every book this person can open, theirs first. */
export async function listBooks(user: User): Promise<BookChoice[]> {
  const { data, error } = await sb.from('books').select('id,name,owner_id').order('created_at');
  if (error) throw error;
  const books = data as Book[];
  const out: BookChoice[] = [];
  for (const book of books) {
    if (book.owner_id === user.id) { out.push({ book, role: 'owner' }); continue; }
    const { data: role, error: rErr } = await sb.rpc('book_role', { b: book.id });
    if (rErr) throw rErr;
    if (role) out.push({ book, role: role as Role });
  }
  return out.sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'));
}

/** Which book to open: the one picked last time; else a shared book if the person's
 *  own book is still empty (they made it before being invited); else their own. */
export async function openBook(user: User): Promise<{ book: Book; role: Role; books: BookChoice[] } | null> {
  const books = await listBooks(user);
  if (!books.length) return null;
  const saved = books.find(b => b.book.id === localStorage.getItem(CHOSEN_BOOK));
  let pick: BookChoice = saved ?? books[0]!;
  const shared = books.find(b => b.role !== 'owner');
  if (!saved && pick.role === 'owner' && shared) {
    const { count, error } = await sb.from('recipes').select('id', { count: 'exact', head: true }).eq('book_id', pick.book.id);
    if (error) throw error;
    if (!count) pick = shared;
  }
  return { ...pick, books };
}

export function chooseBook(id: string) { localStorage.setItem(CHOSEN_BOOK, id); }

/** Whether this person may start a book. Only the first book can be created (see
 *  can_create_book in supabase/schema.sql); an older database without it allows it. */
export async function canCreateBook(): Promise<boolean> {
  const { data, error } = await sb.rpc('can_create_book');
  return error ? true : data !== false;
}

export async function createBook(): Promise<void> {
  const { error } = await sb.from('books').insert({ name: 'My Recipe Book' });
  if (error) throw error;
}

export async function loadRecipes(bookId: string): Promise<RecipeRow[]> {
  const { data, error } = await sb.from('recipes').select(COLS).eq('book_id', bookId).is('deleted_at', null).order('created_at');
  if (error) {
    if (/structured|source_links|favorite|cook_notes/.test(error.message)) throw new NeedsSchemaUpdate(error.message);
    throw error;
  }
  // A structured version saved by an older or broken client is ignored rather than trusted
  return (data as RecipeRow[]).map(r => {
    if (!r.structured) return r;
    const v = validateRecipe(r.structured);
    return { ...r, structured: v.ok ? v.recipe : null };
  });
}

export async function photoLinks(rows: RecipeRow[]): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  for (const r of rows) if (!r.image_path && r.image_url) links.set(r.id, r.image_url);
  const paths = rows.filter(r => r.image_path).map(r => r.image_path!);
  if (paths.length) {
    const { data } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(paths, PHOTO_LINK_TTL);
    const byPath = new Map((data ?? []).filter(d => d.signedUrl).map(d => [d.path, d.signedUrl]));
    for (const r of rows) if (r.image_path && byPath.has(r.image_path)) links.set(r.id, byPath.get(r.image_path)!);
  }
  return links;
}

/** photo: undefined = leave as is; otherwise the new image_path / image_url (null to clear). */
export interface Draft { recipe: StructuredRecipe; tags: string[]; links: string[]; photo?: { image_path: string | null; image_url: string | null } }
export class EditConflict extends Error {}

/** Saves the notes for next time. Returns the new updated_at (see setFavorite). */
export async function setCookNotes(id: string, notes: string): Promise<string | null> {
  const { data, error } = await sb.from('recipes').update({ cook_notes: notes.trim() || null }).eq('id', id).select('id,updated_at');
  if (error) throw error;
  if (!data?.length) throw new Error('You can’t change recipes in this book.');
  return (data[0] as { updated_at?: string }).updated_at ?? null;
}

/** Marks or unmarks a favourite. Returns the new updated_at, so a later edit isn't mistaken for a conflict. */
export async function setFavorite(id: string, favorite: boolean): Promise<string | null> {
  const { data, error } = await sb.from('recipes').update({ favorite }).eq('id', id).select('id,updated_at');
  if (error) throw error;
  if (!data?.length) throw new Error('You can’t change recipes in this book.');
  return (data[0] as { updated_at?: string }).updated_at ?? null;
}

/** Saves the recipe, with its plain text for search.
 *  When `base` is given, refuses (EditConflict) if someone else saved the recipe since it was opened. */
export async function saveRecipe(bookId: string, d: Draft, id: string | null, base: string | null): Promise<string> {
  const row = {
    title: d.recipe.title, ...toPlainText(d.recipe), tags: d.tags, source_url: null, source_links: d.links,
    structured: d.recipe, ...(d.photo ?? {})
  };
  if (id === null) {
    const { data, error } = await sb.from('recipes').insert({ ...row, book_id: bookId }).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('You can’t add recipes to this book.');
    return data[0]!.id as string;
  }
  let q = sb.from('recipes').update(row).eq('id', id).is('deleted_at', null);
  if (base) q = q.eq('updated_at', base);
  const { data, error } = await q.select('id');
  if (error) throw error;
  if (!data?.length) {
    const { data: now } = await sb.from('recipes').select('updated_at,deleted_at').eq('id', id).maybeSingle();
    if (now && !now.deleted_at && now.updated_at !== base) throw new EditConflict('Someone else changed this recipe while you were editing.');
    throw new Error(now?.deleted_at ? 'This recipe was moved to the trash.' : 'You can’t change recipes in this book.');
  }
  return id;
}

/** Batch conversion: stores the structured version next to the original text, which is left as it is */
export async function attachStructured(r: RecipeRow, recipe: StructuredRecipe): Promise<void> {
  const { data, error } = await sb.from('recipes')
    .update({ structured: recipe })
    .eq('id', r.id).eq('updated_at', r.updated_at).select('id');
  if (error) throw error;
  if (!data?.length) throw new EditConflict('Changed while converting; skipped.');
}

// ── AI conversion (supabase/functions/structure-recipe) ──────────────────────
export type Source =
  | { kind: 'url'; url: string }
  | { kind: 'text' | 'convert'; text: string }
  | { kind: 'photo'; image: { media_type: string; data: string } };

export async function structureRecipe(bookId: string, src: Source): Promise<{ recipe: StructuredRecipe; warnings: string[] }> {
  const { data, error } = await sb.functions.invoke('structure-recipe', { body: { book_id: bookId, ...src } });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const body = await (error.context as Response).json().catch(() => null) as { error?: string } | null;
      throw new Error(body?.error ?? `Conversion failed (${(error.context as Response).status}).`);
    }
    throw new Error('Couldn’t reach the conversion service. Check your connection, or that the function is deployed.');
  }
  const v = validateRecipe((data as { recipe?: unknown })?.recipe);
  if (!v.ok) throw new Error('The conversion came back unusable. Try again.');
  return { recipe: v.recipe, warnings: [...((data as { warnings?: string[] }).warnings ?? []), ...v.warnings] };
}

/** Shrinks a photo to at most 1600 px on the long side, as JPEG base64 */
export async function photoForConversion(file: File): Promise<{ media_type: string; data: string }> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.85);
  return { media_type: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
}

// ── Photos (private bucket, files at <book_id>/<random>.jpg) ─────────────────
const PHOTO_MAX_SIDE = 1600;
export const PHOTO_MAX_INPUT = 30 * 1024 * 1024;

/** Resizes to at most 1600 px and re-encodes as JPEG. Drawing to a canvas also drops the
 *  file's metadata, including any GPS location. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.size > PHOTO_MAX_INPUT) throw new Error('That file is too large (over 30 MB).');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('Couldn’t read this image. Try a JPEG or PNG (some HEIC photos can’t be opened in this browser).'); }
  const k = Math.min(1, PHOTO_MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(new Error('Couldn’t compress this image.'))), 'image/jpeg', 0.82));
}

export async function uploadPhoto(bookId: string, blob: Blob): Promise<string> {
  const path = `${bookId}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

/** Best effort: a leftover file only costs storage. */
export function removePhotos(paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p);
  if (list.length) void sb.storage.from(PHOTO_BUCKET).remove(list).then(({ error }) => { if (error) console.warn('Couldn’t remove photos:', error.message); });
}

// ── Trash ────────────────────────────────────────────────────────────────────
export interface TrashRow { id: string; title: string; deleted_at: string; image_path: string | null }

export async function setDeleted(id: string, deleted: boolean): Promise<void> {
  const { data, error } = await sb.from('recipes').update({ deleted_at: deleted ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('You can’t change recipes in this book.');
}

export async function loadTrash(bookId: string): Promise<TrashRow[]> {
  const { data, error } = await sb.from('recipes').select('id,title,deleted_at,image_path')
    .eq('book_id', bookId).not('deleted_at', 'is', null).order('deleted_at', { ascending: false });
  if (error) throw error;
  return data as TrashRow[];
}

/** Permanently deletes one recipe from the trash (owner only) and its photo. */
export async function purgeRecipe(r: TrashRow): Promise<void> {
  const { data, error } = await sb.from('recipes').delete().eq('id', r.id).not('deleted_at', 'is', null).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Only the book’s owner can delete recipes forever.');
  removePhotos([r.image_path]);
}

export async function emptyTrash(bookId: string): Promise<number> {
  const { data, error } = await sb.from('recipes').delete().eq('book_id', bookId).not('deleted_at', 'is', null).select('image_path');
  if (error) throw error;
  removePhotos((data ?? []).map(d => d.image_path as string | null));
  return data?.length ?? 0;
}

// ── People (owner only; RLS enforces it) ─────────────────────────────────────
export type MemberRole = 'viewer' | 'editor';
export interface Member { email: string; role: MemberRole }
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export async function listMembers(bookId: string): Promise<Member[]> {
  const { data, error } = await sb.from('book_members').select('email,role').eq('book_id', bookId).order('added_at');
  if (error) throw error;
  return data as Member[];
}
export async function addMember(bookId: string, email: string, role: MemberRole): Promise<void> {
  const { error } = await sb.from('book_members').upsert({ book_id: bookId, email: email.trim().toLowerCase(), role });
  if (error) throw error;
}
export async function setMemberRole(bookId: string, email: string, role: MemberRole): Promise<void> {
  const { error } = await sb.from('book_members').update({ role }).eq('book_id', bookId).eq('email', email);
  if (error) throw error;
}
export async function removeMember(bookId: string, email: string): Promise<void> {
  const { error } = await sb.from('book_members').delete().eq('book_id', bookId).eq('email', email);
  if (error) throw error;
}
