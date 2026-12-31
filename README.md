# My Recipe Book

A single-page recipe book (`index.html`) hosted on GitHub Pages. Recipes are stored in
[Supabase](https://supabase.com) (Postgres), and you sign in with Google.

- **Owner:** whoever creates the book. They can add, edit and delete recipes, invite people and import from Google Sheets.
- **Editors:** invited by email. They can add, edit and delete recipes.
- **Viewers:** invited by email. They can only read.

Access is enforced in the database with row-level security (`supabase/schema.sql`), not just in the page.

## Setup

### 1. Create the Supabase project

1. Sign in at https://supabase.com/dashboard and click **New project**. The free tier is enough.
2. Open **SQL Editor → New query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. Open **Project Settings → API** and copy the **Project URL** and the **anon / publishable key**.
   Paste them into `SUPABASE_URL` and `SUPABASE_ANON_KEY` near the top of the `<script>` in `index.html`.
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

Then open http://localhost:8000/ (and make sure that URL is in Supabase's Redirect URLs).

## Maintenance

- **Upgrading supabase-js.** `index.html` loads a pinned version with an integrity hash, so a CDN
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
- Importing from a URL uses public CORS proxies, which can see the recipe URL you fetch.
