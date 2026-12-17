# StockFlow — Render Deployment Guide (Owner + CA)

StockFlow is a shared inventory, production, sales, expenses/ads and product-reporting workspace.

## What's in this package

- **Express backend (`server.js`)** with Owner/CA login, server-side sessions (revocable), login rate limiting, PostgreSQL persistence, strict state validation and security headers.
- **Single-page frontend (`public/index.html`, `public/app.js`)** with local vendored Chart.js, Lucide and SheetJS. No third-party scripts are loaded from CDNs.
- **Compiled Tailwind CSS (`public/styles.css`)** built from `public/input.css`.
- **Render Blueprint (`render.yaml`)** for the web service and PostgreSQL database.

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

- **No default passwords.** Production refuses to start unless `OWNER_PASSWORD` and `CA_PASSWORD` are set.
- **Password policy.** Production requires both passwords to be at least **12 characters**. `PASSWORD_MIN_LENGTH` can be configured (minimum 8). The app exits with a clear error if the policy is not met.
- **Login throttling.** Failed logins are limited per IP+account and per IP. Configure with `LOGIN_MAX_PER_ACCOUNT` (default 8) and `LOGIN_MAX_PER_IP` (default 30) per 15-minute window. Exceeding a limit returns `429` with `Retry-After`.
- **Revocable sessions.** Sessions are stored in PostgreSQL. Each token has a unique `jti`, and logout marks that session revoked. A stolen token cannot be used after logout or after the session expires. Changing `OWNER_PASSWORD` / `CA_PASSWORD` and restarting also invalidates tokens issued under the old password. `SESSION_TTL_HOURS` defaults to 168 (7 days).
- **Secure cookie.** Session cookie is `HttpOnly; SameSite=Lax; Secure` in production and `Path=/`.
- **Security headers.** CSP (`script-src 'self'`), HSTS in production, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP. `x-powered-by` is disabled.
- **CSP-friendly frontend.** The inline script and style blocks were moved to `/app.js` and `/styles.css`. No inline event handlers are used.
- **State validation.** The server whitelists top-level keys, validates record IDs (`[A-Za-z0-9_.:@-]`), coerces numeric fields, caps string/array sizes, drops unknown fields and recomputes linked expense amounts.
- **Output escaping.** Every dynamic state value is escaped before being placed in HTML, including IDs in `data-*` attributes, options and numeric cells.
- **Self-hosted libraries.** Chart.js 4.4.1, Lucide 0.460.0 and SheetJS **0.20.3** (fixes CVE-2023-30533 and CVE-2024-22363) are served from `/vendor/`.
- **JSON body limit** defaults to `1mb` (`JSON_LIMIT`).
- **Cross-origin request guard.** Non-GET `/api` requests with a mismatched `Origin` are rejected.
- **CSV export** neutralizes cells starting with `=`, `+`, `-`, `@`, tab or CR.

> **Before deploying:** if your current `OWNER_PASSWORD` or `CA_PASSWORD` is shorter than 12 characters, change it in Render. Production will refuse to start otherwise. Also rotate `SESSION_SECRET` once after deploying this version so any tokens issued to the old code are invalidated. Existing sessions will require a fresh login in any case because the new token format includes a session id.

## Required environment variables

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Production: yes | Render provides this from `stockflow-db`. |
| `SESSION_SECRET` | Production: yes | At least 32 characters. `render.yaml` uses `generateValue: true`. |
| `OWNER_USERNAME` / `CA_USERNAME` | No | Default `owner` / `ca`. |
| `OWNER_PASSWORD` / `CA_PASSWORD` | Production: yes | Minimum 12 characters by default. |
| `SESSION_TTL_HOURS` | No | Default `168`. |
| `PASSWORD_MIN_LENGTH` | No | Default `12`, minimum `8`. |
| `LOGIN_MAX_PER_ACCOUNT` | No | Default `8` per 15 minutes per IP+account. |
| `LOGIN_MAX_PER_IP` | No | Default `30` per 15 minutes per IP. |
| `JSON_LIMIT` | No | Default `1mb`. |

## Deploy on Render

1. Upload this folder to a private GitHub repository (do **not** commit `node_modules`).
2. In Render: **New + → Blueprint** and select the repository. `render.yaml` creates the web service and PostgreSQL database.
3. When prompted, set strong `OWNER_PASSWORD` and `CA_PASSWORD` values (12+ characters). Keep the generated `SESSION_SECRET`.
4. Deploy. If the service exits immediately, check the log: it will state which secret/password is missing or too short.
5. Share the URL and the `ca` credentials with your CA.

The committed `public/styles.css` means Render does not need to run Tailwind. If you change HTML/JS classes, run `pnpm run build:css` locally and commit `public/styles.css` again.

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

In development, an in-memory database is used automatically when `DATABASE_URL` is absent (data is lost on restart). In production, `DATABASE_URL` is mandatory.

The prebuilt vendor files live in `public/vendor/`; no network access is needed at runtime.

## Data migration

- On startup the server creates the `sessions` table and adds the `meta` column to `app_state` if missing.
- On first load after upgrading, the browser infers product links and ad months for legacy rows, then saves the normalized state. The server also performs the same inference on every accepted save.
- Old session tokens (without a `jti`) are rejected; sign in again after deploying.
- `Backup` now writes version 4 backups. Existing version 3 backups still restore.
- Existing data in the database is sanitized on the first save after upgrade. Unknown top-level keys and invalid record IDs are dropped.

## Notes / limitations

- Login throttling is per instance and in memory. It resets on restart. For a multi-instance deployment, use a shared store such as Redis or Postgres.
- There is no MFA yet. For an internet-facing deployment, adding MFA for the Owner account is recommended.
- Passwords are configured as environment values; the app compares them using constant-time hashing, but the deployment secret store is responsible for protecting those values.
- Sales history is driven by Sales Orders. Inventory `qtySold` is a counter without dates.
- Ad spend and expenditure are intentionally reported separately (see Report definitions) to avoid double counting.
- The Owner and CA roles are both full editors by design. Role separation is not enforced.

## Files

- `server.js` — Express server, auth, sessions, rate limiting, state validation, edit attribution.
- `public/index.html` — markup, login, tabs, modals.
- `public/app.js` — client logic, reports, dynamic recalculation, escaping/editor tags.
- `public/styles.css` — compiled Tailwind output.
- `public/input.css` — Tailwind source and custom styles.
- `public/vendor/` — Chart.js, Lucide, SheetJS 0.20.3.
- `tailwind.config.js` — Tailwind content config.
- `package.json` — scripts and dependencies.
- `render.yaml` — Render Blueprint.
