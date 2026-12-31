# My Recipe Book

A recipe book hosted on GitHub Pages at https://hash-wa.github.io/recipe-book/. Recipes are stored in
[Supabase](https://supabase.com) (Postgres), and you sign in with Google.

| Address | What it is |
| --- | --- |
| `/recipe-book/` | The app (`app/`), described in [The app](#the-app-app) below |
| `/recipe-book/classic/` | The old single-page app (`classic/index.html`), kept for now. Its only remaining use is the one-time CSV import from Google Sheets |
| `/recipe-book/next/` | The app's earlier address. It forwards to `/recipe-book/`, keeping the rest of the address, so old links and bookmarks still work |

The setup steps below were written for the classic app; the app uses the same Supabase project and book.

- **Owner:** whoever creates the book. They can add, edit and delete recipes, invite people and import from Google Sheets.
- **Editors:** invited by email. They can add, edit and delete recipes.
- **Viewers:** invited by email. They can only read.

Access is enforced in the database with row-level security (`supabase/schema.sql`), not just in the page.

## Setup

### 1. Create the Supabase project

1. Sign in at https://supabase.com/dashboard and click **New project**. The free tier is enough.
2. Open **SQL Editor → New query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. Open **Project Settings → API** and copy the **Project URL** and the **anon / publishable key**.
   Paste them into `SUPABASE_URL` and `SUPABASE_ANON_KEY` near the top of the `<script>` in `classic/index.html`
   (the app reads them from `app/src/lib/data.ts`).
   The anon key is meant to be public. Never put the `service_role` / secret key in the page.

### 2. Turn on Google sign-in

1. In Google Cloud Console (https://console.cloud.google.com/) go to **APIs & Services → Credentials**.
   You can reuse the OAuth client you made for the Sheets version, or create a new **OAuth client ID** of type **Web application**.
2. Under **Authorized redirect URIs**, add `https://<your-project-ref>.supabase.co/auth/v1/callback`.
   This is shown in Supabase under **Authentication → Sign In / Providers → Google**.
3. Copy the **Client ID** and **Client secret** into Supabase at **Authentication → Sign In / Providers → Google**, then enable it.
4. In Supabase, open **Authentication → URL Configuration**:
   - **Site URL:** where the app is hosted, e.g. `https://hashcx.github.io/recipe-book/`
   - **Redirect URLs:** the same URL, plus any local address you test from, e.g. `http://localhost:8000/`
5. Recommended: under **Sign In / Providers**, disable **Email** so Google is the only way to sign in.
   Invitations match on the signed-in email, and Google emails are always verified.
6. The Google Sheets API is no longer used, so you can disable it in Google Cloud if you like.

### 3. First sign-in and moving your recipes over

1. Open the app and sign in with Google. Click **Create my recipe book**.
2. In Google Sheets, open your recipe sheet and choose **File → Download → Comma-separated values (.csv)**.
3. In the app, click **Manage**, then choose the CSV under **Import from Google Sheets**.
   The importer reads the original columns (Date, Recipe Name, Source URL, Ingredients + Steps with
   `[INGREDIENTS]` / `[STEPS]` tags, Tags, Image URL) and keeps each recipe's original date.
   Recipes whose name is already in the book are skipped, so you can run it again safely.
4. Under **People with access**, invite people by their Google email as **Can view** or **Can edit**.
   No email is sent, so tell them the link.

### Running locally

Google sign-in needs the page to be served over http(s), not opened as a file:

```
python -m http.server 8000
```

Then open http://localhost:8000/classic/ (and make sure that URL is in Supabase's Redirect URLs).

## Updating the database

`supabase/schema.sql` is safe to run again: it only adds what's missing and refreshes the access rules.
After pulling a change that touches it, open **SQL Editor → New query**, paste the whole file and click **Run**.

## Cooking mode and time estimates

Open a recipe and tap **Start cooking**. The app reads the recipe text with simple keyword rules
(no AI, nothing leaves the browser) and estimates:

- **Hands-on vs waiting time** per step. Stated times are used ("8-10 minutes" counts as 9); otherwise it guesses
  from the wording ("preheat" about 15 min, "bring to a boil" about 10 min, other steps by length).
  Guesses are marked *est.* Preheating runs in the background, so it isn't added to the total.
- **Equipment:** bowls, pots, pans, baking sheets and dishes. "A bowl" or "another bowl" counts as new and
  "the bowl" doesn't. Also the oven temperature and appliances.
- **Hints**, such as preheating at the start or putting the water on first, and which ingredients need prep.

Each step shows its ingredients **inside the sentence, with full amounts**, as tick-boxes:
"In a medium bowl, mix ☐ 2 cups (233 g) white flour, ☐ 2 tsp baking powder and ☐ ½ tsp salt." Tick each one as it goes
in. When a step's ingredients are all ticked, the Next button lights up, and **Finish** warns about any you skipped.

**Cooking plan.** The app suggests which ingredients go into each step by matching names in the text. Editors can open
**📝 Cooking plan** on a recipe to check it once:
- add or remove ingredients;
- set how much goes in each step, for split amounts like "1 cup sugar, divided";
- give steps titles ("Dry ingredients").

The screen lists any ingredient not used in a step yet. The plan is saved with the recipe (`recipes.cook_plan`) and shared
with everyone in the book. If the recipe is edited later, the plan keeps what still matches, fills in the new parts from
the suggestion, and is marked out of date until reviewed again. Without a reviewed plan, cooking mode uses the
suggestion and marks guessed ingredients with ⚠.

During a waiting step, **While you wait** lists the ingredients still to prep and the next hands-on steps.
After **Finish**, you see actual vs estimated time per step, saved to the `cook_logs` table (each person sees only
their own). These records are the data the later scheduling and optimizing features will use.

## The app: `app/`

A rebuild aimed at making cooking fast. Each recipe is a list of **steps that own their
ingredients** (amount, unit, item, preparation), plus the bowls and tools, oven temperature,
hands-on and waiting time, and which earlier steps each one needs. The ingredient list is built
from the steps, so nothing can be left out. Adding a recipe from a link, pasted text or a photo
sends it to Claude, which splits it into steps for you to check before saving.

It uses the same Supabase project, sign-in and book as the classic app, and both stay in sync.
When the new app saves a recipe, it also writes the plain ingredient and step text the classic
app reads. If a recipe is later edited in the classic app, the new app marks it
**Edited in the classic app** and offers to redo its steps. **Convert my recipes** converts
the existing recipes in one go and leaves their original text unchanged. **Book settings** (⚙ in
the library) has sharing and the trash; photos are added in the editor. The classic app, at
`/recipe-book/classic/`, shows a banner pointing back to the app; the only thing left there is the
one-time CSV import from Google Sheets.

| Path | What it is |
| --- | --- |
| `app/` | Vite + Svelte 5 + TypeScript. `npm run dev`, `npm test`, `npm run check`, `npm run build` |
| `supabase/functions/_shared/recipe-schema.ts` | The recipe format, its JSON Schema (sent to Claude) and its validator, shared by the app and the function |
| `supabase/functions/structure-recipe/` | Edge Function: checks the sign-in and the book role, fetches the link, calls Claude, validates the result |

### Setting it up

1. **Database.** Run `supabase/schema.sql` again. It adds `recipes.structured`, `recipes.structured_src`
   and the `ai_imports` table, which enforces a per-person daily limit on conversions.
2. **Anthropic API key.** Create a key in the [Claude Console](https://platform.claude.com/) (API usage
   is billed to that Console organization). In Supabase, open **Edge Functions → Secrets** and add
   `ANTHROPIC_API_KEY`. The key lives only in Supabase and never reaches the browser.
   Optional secrets: `AI_DAILY_LIMIT` (default 60 conversions per person per 24 hours) and
   `PUBLISHABLE_KEY` (set it to the publishable key only if the project's legacy anon key is turned off).
3. **Deploy the function** (needs Node; the Supabase CLI runs through `npx`):

   ```
   npx supabase login
   npx supabase functions deploy structure-recipe --project-ref mdfcgrddjfoolgookkep --no-verify-jwt
   ```

   `--no-verify-jwt` is intended: the function checks the sign-in itself, so it works with the
   new API keys and answers the browser's CORS preflight.
4. **Redirect URLs.** In **Authentication → URL Configuration**, the **Site URL** should be
   `https://hash-wa.github.io/recipe-book/`. Add `https://hash-wa.github.io/recipe-book/`,
   `https://hash-wa.github.io/recipe-book/classic/` and `http://localhost:5173/` to **Redirect URLs**.
5. **Publishing.** `.github/workflows/pages.yml` tests and builds `app/`, then publishes it at `/recipe-book/`,
   the classic app at `/recipe-book/classic/` and the `/next/` redirect (`next/index.html`).
   **Settings → Pages → Source** must be **GitHub Actions**.

The function uses Claude Opus 5.6 (`claude-opus-5-6`), which requires your Console organization to
allow 30-day data retention. To use another model, add a `MODEL` secret next to `ANTHROPIC_API_KEY`:
`claude-opus-5-5` under zero data retention, or `claude-haiku-5-5` to cut the cost to a fraction of a
cent per recipe (less careful with messy pages). It also turns on Anthropic's
server-side fallback, so a request the model declines is retried on a fallback model.

**Free alternative: "Use my Claude.ai chat".** On *Add a recipe* and on a recipe's *Convert to steps*
box, this copies a ready-made prompt (the same instructions the function uses, from
`supabase/functions/_shared/recipe-prompt.ts`) and opens claude.ai. Paste it into your own chat, send,
then paste Claude's answer back; the app checks it and shows it for review. It needs neither the
function nor API credits, so it works before steps 2-3 above. For a photo, attach it in Claude.

### Planning and cooking

Each recipe has a **Plan** tab: `app/src/lib/schedule.ts` fits the steps around one cook and one oven
(hands-on time can't overlap; unattended waits can; the `after` links are respected), longest remaining
chain first, and counts the bowls in use at once. **Plan a meal** in the library does the same for several
recipes, planned backwards so they finish together; the oven holds one temperature from a recipe's preheat
to its last oven step. Cook mode follows the plan's order.

### Developing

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

## Maintenance

- **Upgrading supabase-js (classic app).** `classic/index.html` loads a pinned version with an integrity hash, so a CDN
  change can't alter the app. To upgrade, change the version in the `<script src>` and replace the
  `integrity` value with the new file's hash:

  ```
  curl -sL https://cdn.jsdelivr.net/npm/@supabase/supabase-js@<version>/dist/umd/supabase.js | openssl dgst -sha384 -binary | openssl base64 -A
  ```

  Prefix the output with `sha384-`. If the hash is wrong, the library won't load, and the sign-in page says so.
- **Link previews** use absolute URLs in the `og:` meta tags (`https://hash-wa.github.io/recipe-book/`).
  Update them if the site moves.

## Data

- Deleting a recipe moves it to the trash (`deleted_at` is set) and you get an **Undo** button.
  Nothing is permanently removed by the app. To restore or purge, use Supabase's **Table Editor** on `recipes`.
- Backups: **Database → Backups** in Supabase, or export the `recipes` table as CSV from the Table Editor.
- Photos are stored in the private Supabase Storage bucket `recipe-photos`, at `<book id>/<random>.jpg`.
  Before uploading, the app resizes each photo on the device (at most 1600 px on the longest side, JPEG)
  and drops its metadata, including GPS location. The page shows photos through signed links that
  expire after 7 days and are renewed automatically. Only people with access to the book can view them;
  owners and editors can upload or replace them.
- Replacing or removing a photo deletes the old file. A recipe in the trash keeps its photo so it can be
  restored, and **Delete forever** removes the photo too. The free plan includes 1 GB of storage,
  roughly 5,000+ photos at this size.
- Importing from a URL uses public CORS proxies, which can see the recipe URL you fetch.
