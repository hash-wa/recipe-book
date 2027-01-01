# My Recipe Book

A recipe book aimed at making cooking fast: the fewest bowls and the least time. It's hosted on
GitHub Pages at https://hash-wa.github.io/recipe-book/. Recipes are stored in
[Supabase](https://supabase.com) (Postgres), and you sign in with Google.

Each recipe is a list of **steps that own their ingredients** (amount, unit, item, preparation), plus
the bowls and tools, oven temperature, hands-on and waiting time, and which earlier steps each one
needs. The ingredient list is built from the steps, so nothing can be left out. Adding a recipe from a
link, pasted text or a photo sends it to Claude, which splits it into steps for you to check before saving.

- **Owner:** the first person to sign in, who creates the book. There is only one book: everyone else
  signs in and waits for an invitation, so strangers can't use your database or your AI import.
  The owner can add, edit and delete recipes, invite people and empty the trash.
- **Editors:** invited by email. They can add, edit and delete recipes.
- **Viewers:** invited by email. They can only read.

Access is enforced in the database with row-level security (`supabase/schema.sql`), not just in the page.

| Path | What it is |
| --- | --- |
| `app/` | The app: Vite + Svelte 5 + TypeScript. `npm run dev`, `npm test`, `npm run check`, `npm run build` |
| `supabase/schema.sql` | Tables, access rules and the photo bucket. Safe to run again |
| `supabase/functions/_shared/recipe-schema.ts` | The recipe format, its JSON Schema (sent to Claude) and its validator, shared by the app and the function |
| `supabase/functions/_shared/recipe-prompt.ts` | The instructions Claude gets, shared by the function and the Claude.ai chat option |
| `supabase/functions/structure-recipe/` | Edge Function: checks the sign-in and the book role, fetches the link, calls Claude, validates the result |
| `moved.html` | Served at `/recipe-book/next/` and `/recipe-book/classic/` (earlier addresses). Forwards to `/recipe-book/`, keeping the rest of the address |

## Setup

### 1. Create the Supabase project

1. Sign in at https://supabase.com/dashboard and click **New project**. The free tier is enough.
2. Open **SQL Editor → New query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. Open **Project Settings → API** and copy the **Project URL** and the **publishable key** into
   `SUPABASE_URL` and `SUPABASE_KEY` at the top of `app/src/lib/data.ts`.
   The publishable key is meant to be public. Never put the secret / `service_role` key in the page.

### 2. Turn on Google sign-in

1. In Google Cloud Console (https://console.cloud.google.com/) go to **APIs & Services → Credentials** and
   create an **OAuth client ID** of type **Web application**.
2. Under **Authorized redirect URIs**, add `https://<your-project-ref>.supabase.co/auth/v1/callback`.
   This is shown in Supabase under **Authentication → Sign In / Providers → Google**.
3. Copy the **Client ID** and **Client secret** into Supabase at **Authentication → Sign In / Providers → Google**, then enable it.
4. In Supabase, open **Authentication → URL Configuration**:
   - **Site URL:** `https://hash-wa.github.io/recipe-book/`
   - **Redirect URLs:** the same URL, plus `http://localhost:5173/` for development.
5. Recommended: under **Sign In / Providers**, disable **Email** so Google is the only way to sign in.
   Invitations match on the signed-in email, and Google emails are always verified.
6. In Google Cloud Console, open **Google Auth Platform → Audience**. While the app is in **Testing**,
   only the listed test users can sign in; everyone else sees "access blocked". Click **Publish app**
   (it asks only for email and profile, so no Google review is needed), or add each person as a test user.

### 3. Turning on AI import (optional)

Without this, adding recipes still works through the free Claude.ai chat option and the quick no-AI version.

1. **Anthropic API key.** Create a key in the [Claude Console](https://platform.claude.com/) (API usage
   is billed to that Console organization). In Supabase, open **Edge Functions → Secrets** and add
   `ANTHROPIC_API_KEY`. The key lives only in Supabase and never reaches the browser.
   Optional secrets: `AI_DAILY_LIMIT` (default 60 conversions per person per 24 hours) and
   `PUBLISHABLE_KEY` (set it to the publishable key only if the project's legacy anon key is turned off).
2. **Deploy the function** (needs Node; the Supabase CLI runs through `npx`):

   ```
   npx supabase login
   npx supabase functions deploy structure-recipe --project-ref mdfcgrddjfoolgookkep --no-verify-jwt
   ```

   `--no-verify-jwt` is intended: the function checks the sign-in itself, so it works with the
   new API keys and answers the browser's CORS preflight.

The function uses Claude Opus 5.6 (`claude-opus-5-6`), which requires your Console organization to
allow 30-day data retention. To use another model, add a `MODEL` secret next to `ANTHROPIC_API_KEY`:
`claude-opus-5-5` under zero data retention, or `claude-haiku-5-5` to cut the cost to a fraction of a
cent per recipe (less careful with messy pages). It also turns on Anthropic's
server-side fallback, so a request the model declines is retried on a fallback model.

### 4. First sign-in

Open the app, sign in with Google and click **Create my recipe book**. Do this yourself first: once a
book exists, no one else can create one. In **Book settings** (⚙ in the
library), invite people by their Google email as viewers or editors. No email is sent: after inviting,
copy the message the app shows (or ✉ next to a person) and send it to them. Someone with more than one
book (their own plus one shared with them) switches between them from the book name at the top of the library.

### Publishing

`.github/workflows/pages.yml` tests and builds `app/` on every push to `main`, then publishes it at
`/recipe-book/` along with the two forwarding pages. **Settings → Pages → Source** must be **GitHub Actions**.

## Updating the database

`supabase/schema.sql` is safe to run again: it only adds what's missing and refreshes the access rules.
After pulling a change that touches it, open **SQL Editor → New query**, paste the whole file and click **Run**.

## Adding recipes

- **A link, pasted text or a photo of a card** goes to the Edge Function, which has Claude split it into steps.
- **Free: use my Claude.ai chat.** Copies a ready-made prompt (the same instructions the function uses) and opens
  claude.ai. Paste it into your own chat, send, then paste Claude's answer back; the app checks it and shows it for
  review. It needs neither the function nor API credits. For a photo, attach it in Claude.
- **Save to Recipe Book bookmark**, for sites you're signed in to such as NYT Cooking, which neither the function nor
  Claude.ai can open. Install it from *Add a recipe*. On a recipe page it reads the recipe the page describes for search
  engines (schema.org `Recipe` data, with its photo), falling back to the selected or visible text, and opens the app
  with it in the address's `#` part, which browsers never send to a server. From there: AI, the Claude.ai chat, or a
  **quick version with no AI** that puts each ingredient in the first step that names it and reads oven temperatures
  and times from the text.
- **Write my own** opens an empty editor.

Recipes imported before the step format have only plain ingredient and step text. They're marked
**Not in steps yet**; open one and use **Convert to steps**, or **Convert my recipes** in the library for all of them.

## Planning and cooking

Each recipe has a **Plan** tab: `app/src/lib/schedule.ts` fits the steps around one cook and one oven
(hands-on time can't overlap; unattended waits can; the `after` links are respected), longest remaining
chain first, and counts the bowls in use at once. **Plan a meal** in the library does the same for several
recipes, planned backwards so they finish together; the oven holds one temperature from a recipe's preheat
to its last oven step.

**Cook mode** follows the plan's order: scale the recipe, tick each ingredient as it goes in, run timers for
the waits, and see what to do while something bakes. Progress is kept on the device, so a reload or a locked
phone picks up where you were.

## Developing

```
cd app
npm install
npm run dev
```

Open http://localhost:5173/ to use the real backend, or http://localhost:5173/?stub to try
everything against a fake in-memory backend (no sign-in, no AI calls; resets on reload).
The function's tests stub Supabase and Anthropic:

```
npx deno test --allow-env supabase/functions/structure-recipe/
```

**Link previews** use absolute URLs in the `og:` meta tags in `app/index.html`
(`https://hash-wa.github.io/recipe-book/`). Update them if the site moves.

## Data

- Deleting a recipe moves it to the trash (`deleted_at` is set) and you get an **Undo** button.
  **Book settings** lists the trash: editors can restore, and the owner can delete forever.
- Backups: **Database → Backups** in Supabase, or export the `recipes` table as CSV from the Table Editor.
- Photos you add are stored in the private Supabase Storage bucket `recipe-photos`, at `<book id>/<random>.jpg`.
  Before uploading, the app resizes each photo on the device (at most 1600 px on the longest side, JPEG)
  and drops its metadata, including GPS location. The page shows them through signed links that
  expire after 7 days and are renewed automatically. Only people with access to the book can view them.
  Photos brought in by the bookmark are kept as links to the original site's picture.
- Replacing or removing a photo deletes the old file. A recipe in the trash keeps its photo so it can be
  restored, and **Delete forever** removes the photo too. The free plan includes 1 GB of storage.
- Columns and tables the old app used and this one doesn't (`cook_plan`, `structured_src`, `cook_logs`) are
  left in the database untouched; nothing reads or writes them now.
