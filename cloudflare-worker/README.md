# Sorare NBA Essentials - Cloudflare Workers + D1 Sync Backend

Optional backend for 1-click **"Sign in with Sorare"** (OAuth2), cross-device Cloud Sync (Card Tags, Preferences, Saved Rosters, Wrapped Progress) in **pjampjam's Sorare NBA Essentials**.

## Architecture & Guardrails

1. **Official Sorare OAuth2 Code Exchange (`/api/auth/oauth/exchange`):**
   - Keeps `SORARE_CLIENT_SECRET` strictly in Cloudflare Worker encrypted secrets (`wrangler secret put`).
   - Exchanges the authorization `code` with `https://api.sorare.com/oauth/token`, verifies identity via `https://api.sorare.com/graphql` (`currentUser { id slug nickname }`), records the immutable `sorare_user_id` in D1, and issues a 30-day HS256 session JWT.
   - Legacy passwordless profile bio verification (`/api/auth/challenge` + `/api/auth/verify`) remains available as fallback.
2. **Cross-Device Sync (`GET /api/state`, `PUT /api/state`):**
   - Stores card tags in `card_tags` plus non-secret UI preferences (`theme`, `starDisplayMode`, `launcherPosition`, etc.), saved rosters (`<= 25`), and Wrapped Pro progress history (`<= 120`) in `user_state`.
   - Enforces `<= 64 KB` payload limit, strict enum tags (`keep`, `sell`, `core`, `trade`), max 500 tags/manager, and rate limits in D1. Personal Sorare API keys are never uploaded.
3. **Privacy:**
   - Card tags are private: only the signed-in owner reads them through `GET /api/state`. There is no public endpoint.
   - `DELETE /api/account` removes everything stored for the signed-in manager.
   - Accounts are matched by Sorare user id, so a username change keeps the data and a new owner of an old name never sees it.

## Setup & Deployment

```bash
cd cloudflare-worker
npm install
npx wrangler login

# 1. Create the D1 database and paste the database_id into wrangler.toml
npx wrangler d1 create sorare-essentials-tags

# 2. Apply the SQL schema
npm run db:migrate:remote

# 3. Set private secrets (never committed to Git)
npx wrangler secret put SORARE_CLIENT_SECRET
npx wrangler secret put JWT_SECRET

# 4. Deploy
npm run deploy
```

Then paste your deployed Worker URL (e.g. `https://sorare-nba-essentials-tags.<subdomain>.workers.dev`) into **Settings -> Account -> Sorare Account & Cross-Device Cloud Sync** and click **Sign in with Sorare**.
