# StockFlow — Multi-workspace Inventory, Production, Sales & Launch Tracker

StockFlow is a shared inventory, production, sales, expenses/ads and product-reporting app. Each account has its own workspace; an Owner can invite CA/team members. Sign in with email/password or Google.

## What's in this package

- **Express backend (`server.js`)** with multi-tenant accounts/workspaces, email/password + Google sign-in, revocable PostgreSQL sessions, invite codes, rate limiting, strict state validation, per-workspace data and security headers.
- **Single-page frontend (`public/index.html`, `public/app.js`)** with local vendored Chart.js, Lucide and SheetJS. No third-party scripts are loaded from CDNs.
- **Compiled Tailwind CSS (`public/styles.css`)** built from `public/input.css`.
- **Render Blueprint (`render.yaml`)** for the Render web service. The database is an external Neon PostgreSQL (or any PostgreSQL) supplied through `DATABASE_URL`; the blueprint no longer provisions a Render database.

## Accounts, workspaces and sign-in

- **Existing owner/ca workspace is preserved.** The `OWNER_*` and `CA_*` environment accounts are seeded into the database and share the original `main` workspace and all existing data.
- **Private workspaces by default.** A new email/password signup without an invite creates a private workspace and becomes its Owner.
- **Invites.** A signup that uses an invite code joins the inviter's workspace as a CA (full editor). The Owner can view/copy the invite code in **Workspace**; **New code** rotates it and invalidates the old one. CAs cannot see the invite code.
- **Joining and switching.** **Workspace** lists every workspace the account belongs to. Click a workspace to switch. Use **Join a workspace** with an invite code to add a membership. State, edit history and reports are scoped per workspace.
- **Google sign-in.** A new Google account gets a private workspace. A Google account already linked to a user signs into that account/workspace.
- **Connect Google.** Existing accounts can attach a Google login from **Workspace → Sign-in methods → Connect Google**. This is how the bootstrap Owner can use their Gmail to sign in to the existing Owner workspace and data. After linking, sign out and use **Continue with Google**. Links require an active session; for accounts that already have an email, the Google email must match. An email already used by another account cannot be linked.
- **No email verification or password reset yet.** Google and email/password accounts are not auto-linked at sign-in. If a Google email matches an existing password account, sign-in asks for the password instead of auto-linking. There is no email sending; share invite codes manually.

## Features added

### 1. Inventory edits flow through to amounts
- Stock value (`qty × cost`), stock-value chart, inventory row values and report totals recalculate live.
- Purchase, restock and auto-restock expenses are linked to their inventory item. When an item's **cost** changes, their amounts are recomputed (`qty × current cost`).
- When an item's **qty purchased** changes, the linked initial purchase expense moves by the same delta. Restock expenses keep their own quantities, so nothing is double counted.
- When an item's **selling price** changes, **pending** sales orders move to the new price. Fulfilled and returned orders keep their historical price so price distribution and receipts stay accurate.
- Deleting an item keeps its historical expense rows but detaches them from the deleted product.

### 2. Per-product month-wise price distribution and ad spend
The new **Reports** tab shows:
- **Price mix** per product and month: units sold at each selling price (e.g. `₹120 × 2`, `₹110 × 1`), plus average price and units sold.
- **Ad spend** and **ad sales** per product and month.
- Sales are based on **fulfilled sales orders**; pending and returned orders are excluded.

### 3. Monthly expenditure and sales for every product
- A month × product matrix shows **Sale** and **Exp** for every product and month.
- A detailed table lists units sold, sales, average price, price mix, ad spend, ad sales, expenditure and net per product/month.
- Items with no activity still appear in the matrix with zero values.
- Expenses and ads without a product appear in an **Unassigned / general** row.

### 4. Editor name tags
- The server records which user last changed each field of each record, and when.
- A `✎ username` tag appears next to edited values in Inventory, Sales, Expenses, Ads, Production and Recipes.
- Reports have an **Edited by** column for the latest editor of the relevant product/month records.
- Editor metadata lives in the database (`app_state.meta`), not in the client-submitted state, so it cannot be spoofed by the browser.

## Report definitions (important)

- **Sales** = `qty × unitPrice` for sales orders with status `fulfilled` in that month.
- **Price distribution** = units sold at each recorded `unitPrice` for those fulfilled orders.
- **Expenditure** = expenses from the expense sheet, using the current item cost for inventory-linked purchase/restock rows. Purchase/restock expenses are linked automatically when created from inventory.
- **Ad spend** = the Ads sheet, matched by the selected inventory product (or an exact product-name match for legacy rows) + month. The campaign/product label in the Ads sheet is kept independently, so assigning a product does not erase the campaign name.
- **Net** = Sales − Expenditure. Ad spend is shown separately because the Ads sheet may also already be represented in the expense sheet (for example an `ADS SPENT` expense). This avoids double counting.
- **Unassigned / general** = expenses or ads that are not linked to an inventory product. You can assign them in the Expenses & Ads tab.

Legacy notes:
- Existing ads without a month are assigned a month from the date text (or from a matching ad expense). Existing ads whose product name exactly matches an inventory item are linked automatically. Other ads stay unassigned until you choose a product in the Ads table.
- Existing expenses are linked from categories such as `PURCHASE: Product (10 pcs)`, `RESTOCK: ...` and `AUTO-RESTOCK: ...`. Other expenses stay unassigned until you choose a product in the Expenses table.
- Monthly sales require dated Sales Orders. The inventory `qtySold` counter is not a dated sales history, so it is not used for month-wise sales.

## Security changes

- **No default passwords.** Production refuses to start unless `OWNER_PASSWORD` and `CA_PASSWORD` are set for the bootstrap accounts. Email/password users choose their own password at signup.
- **Password policy.** Production requires bootstrap passwords and new email/password signups to be at least **12 characters**. `PASSWORD_MIN_LENGTH` can be configured (minimum 8). The server exits with a clear error if the bootstrap policy is not met.
- **Password hashing.** Email/password accounts are stored with scrypt (N=16384, r=8, p=1, random salt). The bootstrap environment passwords are hashed on startup. No plaintext password is stored in the database.
- **Login throttling.** Failed logins are limited per IP+account and per IP. Configure with `LOGIN_MAX_PER_ACCOUNT` (default 8) and `LOGIN_MAX_PER_IP` (default 30) per 15-minute window. Exceeding a limit returns `429` with `Retry-After`. Unknown users are checked against a dummy scrypt hash to reduce account-existence timing leaks.
- **Registration throttling.** New-account attempts are limited per IP (`REGISTER_MAX_PER_IP`, default 10 per hour).
- **Revocable, workspace-scoped sessions.** Sessions live in PostgreSQL (`auth_sessions`). Each token has a unique `jti` and `auth_version`; logout revokes it. Each session stores the active workspace and every API request verifies the user's membership. Changing `OWNER_PASSWORD` / `CA_PASSWORD` and restarting invalidates tokens for that bootstrap account. `SESSION_TTL_HOURS` defaults to 168 (7 days).
- **Google OAuth.** Server-side authorization-code flow with an HttpOnly, SameSite=Lax state cookie; Google email must be verified; state is checked on callback. A Google sign-in never auto-links to an existing password account. Linking is only available from an authenticated session and follows the email rules above. Error redirects use short codes such as `email_exists`, `google_conflict` and `google_email_mismatch`.
- **Workspace isolation and ownership.** State and edit metadata are keyed by workspace id. Workspace switching and invitation acceptance require an existing membership; invite codes are owner-only and 72-bit random. Invite codes are bearer secrets—rotate one if it leaks.
- **Secure cookie.** Session cookie is `HttpOnly; SameSite=Lax; Secure` in production and `Path=/`.
- **Security headers.** CSP (`script-src 'self'`), HSTS in production, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP. `x-powered-by` is disabled.
- **CSP-friendly frontend.** Inline script and style blocks were moved to `/app.js` and `/styles.css`. No inline event handlers are used.
- **State validation.** The server whitelists top-level keys, validates record IDs, coerces numeric fields, caps string/array sizes, drops unknown fields and recomputes linked expense amounts.
- **Output escaping.** Every dynamic state value is escaped before being placed in HTML, including IDs in `data-*` attributes, options and numeric cells.
- **Self-hosted libraries.** Chart.js 4.4.1, Lucide 0.460.0 and SheetJS 0.20.3 are served from `/vendor/`.
- **JSON body limit** defaults to `1mb` (`JSON_LIMIT`).
- **Cross-origin request guard.** Non-GET `/api` requests with a mismatched `Origin` are rejected.
- **CSV export** neutralizes cells starting with `=`, `+`, `-`, `@`, tab or CR.
- **Before deploying:** rotate `SESSION_SECRET` once and ensure the bootstrap passwords are 12+ characters. Existing sessions must sign in again because the session format changed.
- **Google sign-in is optional:** the button is hidden until all three Google environment variables are set.

## Required environment variables

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Production: yes | Neon pooled PostgreSQL connection string. The Render Blueprint asks for it (`sync: false`). |
| `SESSION_SECRET` | Production: yes | At least 32 characters. `render.yaml` uses `generateValue: true`. |
| `OWNER_USERNAME` / `CA_USERNAME` | No | Default `owner` / `ca`. These are the bootstrap accounts. |
| `OWNER_PASSWORD` / `CA_PASSWORD` | Production: yes | Minimum 12 characters by default. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | No | Google sign-in is enabled only when all three are set. The redirect URI must exactly match `https://<service>/api/auth/google/callback`. |
| `SESSION_TTL_HOURS` | No | Default `168`. |
| `PASSWORD_MIN_LENGTH` | No | Default `12`, minimum `8`. |
| `LOGIN_MAX_PER_ACCOUNT` | No | Default `8` per 15 minutes per IP+account. |
| `LOGIN_MAX_PER_IP` | No | Default `30` per 15 minutes per IP. |
| `REGISTER_MAX_PER_IP` | No | Default `10` per hour per IP. |
| `JSON_LIMIT` | No | Default `1mb`. |

The app reads process environment variables. `.env.example` is a reference only; it is not auto-loaded. On Render, set the values in the service's Environment tab.

## Deploy on Render + Neon + Google

1. **Create Neon Postgres.** In Neon create a project (AWS Asia Pacific (Singapore) is a good fit if your Render service is in Singapore). Copy the **pooled** connection string. Use it as `DATABASE_URL`.
2. **Create the Render web service.** Push this repo to GitHub, then in Render use **New + → Blueprint** (or create a Web Service manually). The included `render.yaml` creates one free Node web service named `stockss` in Singapore; it does **not** create a Render database. Provide `DATABASE_URL` (the Neon pooled string) and strong `OWNER_PASSWORD` / `CA_PASSWORD` values (12+). Keep the generated `SESSION_SECRET`.
3. **Wait for the first deploy.** If it exits immediately, check the log; it will state which secret/password is missing or too short. The service URL will be shown in Render (for example `https://stockss.onrender.com`; the name may get a suffix if it is taken).
4. **Create the Google OAuth client.** In Google Cloud Console: APIs & Services → OAuth consent screen (choose External; add your Gmail as a test user if the app is in Testing mode) → Credentials → Create OAuth client ID → Web application. Add the exact authorized redirect URI:
   `https://<your-render-service>/api/auth/google/callback`
5. **Add Google env vars in Render.** In the service's Environment tab add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` (the same URL from step 4). Save/redeploy. The sign-in modal's **Continue with Google** button appears once all three are set.
6. **Use it.**
   - Sign in as the bootstrap Owner (`owner` / `OWNER_PASSWORD`) to access the existing workspace.
   - Open **Workspace** to copy the invite code for a CA, or click **New code** to rotate it.
   - To use your Gmail for the existing Owner data: **Workspace → Sign-in methods → Connect Google**, complete Google sign-in, then sign out and use **Continue with Google**. (Link before signing in with Google the first time; a Google sign-in with an unlinked email creates a new private workspace.)
   - New users: sign out → **Create account** for email/password, or use **Continue with Google**. Use an invite code at signup to join a team workspace as a CA.
7. **Invite a CA.** Share the invite code; the CA clicks **Create account**, enters the code, or signs in and enters it under **Workspace → Join a workspace**. CAs can edit but cannot view or rotate the invite code.

Notes:
- Render's free web service sleeps after 15 minutes of inactivity and has a cold start. Neon's free tier has its own limits.
- Do not commit `.env`, `DATABASE_URL` or Google secrets. The repo is public; make it private if you want the code private.
- If the service name is not `stockss`, update `GOOGLE_REDIRECT_URI` and the Google OAuth authorized redirect URI to the actual URL.
- The build uses `npm install`; the committed `styles.css` means Tailwind is not built on Render. If you change frontend classes, run `pnpm run build:css` locally and commit `public/styles.css`.

## Local development

Requires Node 18+.

```bash
pnpm install

# Optional: rebuild styles after changing classes in index.html or app.js
pnpm run build:css

# Development server (no DATABASE_URL required: uses in-memory Postgres via pg-mem)
NODE_ENV=development \
  OWNER_PASSWORD='OwnerStrongPass123' \
  CA_PASSWORD='CaStrongPass12345' \
  SESSION_SECRET='0123456789abcdef0123456789abcdef0123456789abcdef' \
  pnpm start

# With a real PostgreSQL database
NODE_ENV=development \
  DATABASE_URL='postgres://user:pass@localhost:5432/stockflow' \
  OWNER_PASSWORD='OwnerStrongPass123' \
  CA_PASSWORD='CaStrongPass12345' \
  SESSION_SECRET='0123456789abcdef0123456789abcdef0123456789abcdef' \
  pnpm start
```

In development, an in-memory database is used automatically when `DATABASE_URL` is absent (data is lost on restart). `PG_MEM=1` forces it. In production, `DATABASE_URL` is mandatory. To test Google sign-in locally, create an OAuth client with redirect URI `http://localhost:3000/api/auth/google/callback` and set the three `GOOGLE_*` variables.

The prebuilt vendor files live in `public/vendor/`; no network access is needed at runtime for them.

## Data migration

- On startup the server creates `users`, `workspaces`, `memberships`, `auth_sessions` and any missing `app_state` columns. The existing `app_state` row with id `main` is preserved and becomes the data of the default `main` workspace; its edit-history `meta` is preserved.
- Bootstrap Owner/CA accounts are created or updated from the environment and given memberships in the `main` workspace.
- New signups create a workspace row and an empty `app_state` row. They start with an empty workspace, not the launch demo data.
- The old `sessions` table is no longer read or written. Old tokens are rejected; everyone signs in again after deploying this version. You may drop the old `sessions` table later if you want to clean it up.
- Changing an environment bootstrap password and restarting updates that account's hash and invalidates its sessions.
- The existing Backup/Restore UI operates on the active workspace's state.
- Existing data in `app_state.id = 'main'` is sanitized on the first save after upgrade. Unknown top-level keys and invalid record IDs are dropped.

## Notes / limitations

- Throttling and rate limits are per process/in-memory; they reset on restart. For multiple instances use a shared store (Redis or Postgres).
- No email verification, password reset, email invites or email sending yet. Invite codes and Google OAuth are the invite/sign-in mechanisms. Email/password users who lose their password cannot self-recover; the Owner can still reset bootstrap env accounts in Render.
- No MFA yet. For an internet-facing deployment, adding MFA for the Owner account is recommended.
- Google linking is restricted as described. If a Google email is already tied to another StockFlow user, linking fails; resolve the duplicate account before linking.
- Roles: Owner and CA are both full editors. Only Owners can view/rotate the invite code; CAs cannot invite. There is no account-deletion, workspace-rename or ownership-transfer UI yet. A singleton workspace cannot be deleted.
- Invite codes add a CA, not an Owner. New Google signups get private workspaces; use **Connect Google** from the existing Owner account to attach your Gmail to the original data, or invite the Google account as a CA.
- The bootstrap Owner/CA accounts are tied to environment variables. Changing an env password and restarting invalidates that account's sessions.
- Render free services sleep after 15 minutes; Neon's free tier has its own limits.
- Sales history is driven by Sales Orders. Inventory `qtySold` is a counter without dates.
- Ad spend and expenditure are intentionally reported separately (see Report definitions) to avoid double counting.

## Files

- `server.js` — Express server, accounts/workspaces, auth/sessions, Google OAuth, invites, rate limiting, state validation, edit attribution.
- `public/index.html` — markup, login/Gmail linking, tabs, modals.
- `public/app.js` — client logic, accounts/workspaces UI, reports, dynamic recalculation, escaping/editor tags.
- `public/styles.css` — compiled Tailwind output.
- `public/input.css` — Tailwind source and custom styles.
- `public/vendor/` — Chart.js, Lucide, SheetJS 0.20.3.
- `tailwind.config.js` — Tailwind content config.
- `package.json` — scripts and dependencies.
- `render.yaml` — Render Blueprint (web service; external PostgreSQL).
- `.env.example` — environment variable reference.
