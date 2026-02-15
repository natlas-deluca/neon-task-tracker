# Neon Task Tracker

Neon productivity app with:
- Tasks + labels + date/time ranges
- Calendar scheduling
- Pomodoro + Stopwatch with history and XP
- Profile-based auth

## Run locally

```bash
npm install
npm run dev
```

## Cloud profiles (Supabase)

This app now supports real cloud auth + per-user synced data when Supabase env vars are set.

### 1) Create env file

Copy `.env.example` to `.env` and set:

```bash
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

If you do not have the CLI yet:

```bash
brew install supabase/tap/supabase
```

### 2) Create DB table + RLS

Run SQL from:

`supabase/schema.sql`

### 3) Deploy delete-account Edge Function

From project root:

```bash
supabase functions deploy delete-account
```

Then allow the function to run with JWT verification (default).

### 4) Start app

```bash
npm run dev
```

If Supabase env vars are missing, the app falls back to local profile mode.

## Build

```bash
npm run build
```
