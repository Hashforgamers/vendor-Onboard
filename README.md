# Hash Super Admin Dashboard (`vendor-Onboard`)

Production-focused super-admin console for Hash operations:
- Onboard new cafes
- Review/verify documents
- Manage vendor status, PIN/password, and team access
- Track day-end payouts and settle vendor dues
- Manage collaborators and collaborator products
- Manage subscriptions (inventory-level view)

## Tech
- Next.js (App Router)
- Server-side API proxy for backend calls (`/api/backend/[...path]`)
- Flat, responsive UI (no gradients), light/dark compatible

## Required Environment Variables

Set these in your deployment platform:

- `ONBOARD_BACKEND_URL`
  - Example: `https://hfg-onboard.onrender.com`
  - The proxy will call `${ONBOARD_BACKEND_URL}/api/...`

- `SUPER_ADMIN_API_KEY`
  - Must match backend `hfg-onboard` env `SUPER_ADMIN_API_KEY`
  - Injected only server-side by Next route handler (not exposed to browser)

- `SUPER_ADMIN_DASHBOARD_USERNAME` / `SUPER_ADMIN_DASHBOARD_PASSWORD` (password 16+ characters)
  - The old shared console login. Now used only once, on `/login`, to create the first owner account
    when the backend has no team members yet. Keep it secret; it can be rotated after setup.

Optional:
- `NEXT_PUBLIC_ONBOARD_BACKEND_URL`
  - Fallback only when `ONBOARD_BACKEND_URL` is not set

## Sign-in and roles

Every person signs in at `/login` with their own email and password. The session is an httpOnly
cookie (`hfg_admin_session`, 12 hours) that the server exchanges with `hfg-onboard`; the API key never
reaches the browser. Roles: **Owner** (everything), **Admin** (everything except owners), **Operations**
(cafes, documents, follow-ups, catalog), **Finance** (payouts, invoices, subscriptions) and **Viewer**
(read only). Owners and admins add teammates in Settings → Team & roles; every change is in Settings →
Audit log.

First run after deploying: open `/login`, enter the shared setup login above plus your own details, and
you become the first owner.

## Layout

`app/_console/` holds the console: `shell.tsx` (sidebar, ⌘K search, routing by URL hash such as
`#cafes?cafe=42&tab=documents`), `ui.tsx` (shared components) and one lazily loaded file per section in
`sections/`. Lists load from the server 25 rows at a time.

## Contracts

`#contracts` makes agreements for any vertical from a template: a form, clauses with `{{field}}` markers and schedules, all
editable per contract. Drafts, e-signing and PDFs come from hash-medusa (`/hash-internal/agreements`), with the same
`MEDUSA_BACKEND_URL` and `MEDUSA_INTERNAL_API_KEY` as the marketplace pages. Only an owner or admin can sign for Hash.
Marketplace partner contracts stay on the Partners page, because signing one also creates the partner's login.

## Local Run

```bash
npm ci
npm run dev
```

Open: [http://localhost:3000](http://localhost:3000)

## Build Check

```bash
npm run lint
npm run build
```

## Backend API Surface Used

Super-admin endpoints in `hfg-onboard`:
- `GET /api/admin/vendors`
- `GET /api/admin/vendors/:vendor_id`
- `POST /api/admin/vendors/:vendor_id/status`
- `POST /api/admin/vendors/:vendor_id/documents/verify`
- `GET /api/admin/vendors/:vendor_id/subscriptions`
- `GET /api/admin/subscriptions`
- `POST /api/admin/vendors/:vendor_id/subscriptions/change`
- `POST /api/admin/vendors/:vendor_id/subscriptions/provision-default`
- `GET /api/admin/vendors/:vendor_id/team-access`
- `POST /api/admin/vendors/:vendor_id/team-access/staff`
- `PATCH /api/admin/vendors/:vendor_id/team-access/staff/:staff_id`
- `DELETE /api/admin/vendors/:vendor_id/team-access/staff/:staff_id`
- `POST /api/admin/vendors/:vendor_id/credentials/reset-pin`
- `POST /api/admin/vendors/:vendor_id/credentials/reset-password`
- `GET /api/admin/settlements/daily`
- `POST /api/admin/settlements/daily/settle`

Existing operational endpoints reused:
- `POST /api/onboard`
- `GET/POST/PUT/DELETE /api/collaborators...`
- `GET/POST/PUT/DELETE /api/products...`

