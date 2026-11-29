# ICON Hotel System

Node 22 + PostgreSQL (Supabase). Vanilla-JS front end in `public/`.

## Setup
1. Create a Supabase project (region **Singapore** is closest to Phnom Penh) and run `db/schema.sql` in the SQL editor
   (it also enables Row Level Security with no policies, so the public Supabase REST API cannot touch these tables).
2. Copy the **Transaction pooler** connection string (Project Settings → Database → Connection pooling).
3. Set environment variables (locally or in Vercel → Settings → Environment Variables):
   - `DATABASE_URL` — the connection string above (required; contains the DB password, never commit it)
   - `ADMIN_PASSWORD` — password for the first `admin` user. **Set it before the first request**; the admin user is created once, on first start (default `admin123` if unset).
   - `HOTEL_TZ` — optional, default `Asia/Phnom_Penh`
4. `npm install && npm start` (local: set `AUTO_MIGRATE=1` once to apply `db/schema.sql` automatically).

On Vercel, `vercel.json` pins functions to `sin1` so they sit next to a Singapore database.

## Roles
`admin`, `manager`, `receptionist`, `accountant`. Manager/Admin can switch to the read-only **Second System (SS)** net-rate view.
