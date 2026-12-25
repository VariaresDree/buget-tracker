# Budget Tracker

A personal budget tracker that works offline and installs on phones and desktops.
Your data is encrypted on your device with a passphrase only you know. Sync between
devices is optional, and the server only ever holds encrypted data.

## Run it

Needs Node 24.

```bash
npm ci
npm run dev      # http://localhost:5173/buget-tracker/
npm test         # all tests
npm run build    # type check and production build
```

Without the settings below the app runs without sync. Everything else works.

## Set up sync (optional)

1. Create a project at [supabase.com](https://supabase.com).
2. In its SQL editor, run
   [`supabase/migrations/20260719155125_create_vaults_table.sql`](supabase/migrations/20260719155125_create_vaults_table.sql).
   It creates one table, with rules that let each user reach only their own row.
3. Copy `.env.example` to `.env.local` and fill in both values from
   **Project Settings → API**:

   | Variable | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | Publishable (anon) key. Never the service role key. |

4. For deployed builds, set the same two in GitHub (**Settings → Actions → Variables**)
   and in Vercel (**Settings → Environment Variables**).

Supabase pauses free projects after about a week with little activity. The header then
shows "Sync problem"; resume the project from the Supabase dashboard within a year.

## Use it on two devices

1. On the first device: **More → Settings → Sync**, create an account and sign in.
2. On the second: choose **Restore from another device** on the first screen. Sign in and
   enter the same passphrase.
3. Changes upload a few seconds after you make them. Other open devices pick them up
   within about 30 seconds, or at once when you return to the app.

If both devices change things while apart, both sets of changes are kept. When both edit
the same field of the same entry, the later edit wins, and an edit beats a deletion.

If a device was set up on its own, with its own passphrase, its data can't be combined with
the synced copy. Settings then shows both and asks which one to keep.

There is no way to recover a forgotten passphrase. Keep a backup file as well
(**Settings → Export backup**).

## How it is built

React, Vite and TypeScript, with IndexedDB (Dexie) as the main store.

- `src/db/repo.ts` is the only place that reads and writes data, and encrypts it.
- `src/sync/mergeVault.ts` merges two devices' copies, and `vaultSync.ts` decides when.
- Amounts are whole numbers in cents. Accounts can have their own currency; nothing is
  converted, so totals in different currencies are shown side by side.
- `CLAUDE.md` lists the rules every change has to respect.
