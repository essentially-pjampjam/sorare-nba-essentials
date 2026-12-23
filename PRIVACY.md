# Privacy Policy - pjampjam's Sorare NBA Essentials

Last updated: 2026-12-23

**pjampjam's Sorare NBA Essentials** is an independent, client-side Chrome extension.

## Data Storage & Usage
- **Local-only storage (`chrome.storage.local`):** Your entered Sorare username/slug, per-rarity Essence balances, UI preferences, watchlist rules, portfolio snapshots & historical cost ledger, 1st-owner Collect quest high-water records, optional Sorare API Key (encrypted on your device with a key that web pages cannot reach), and a temporary 10-minute market/collection cache are stored **exclusively on your local device** in Chrome storage.
- **No analytics or developer tracking:** This extension does not collect telemetry, track browsing history, or transmit your API key or personal data to any third-party analytics service.
- **Read-only GitHub update check:** Once every 24 hours, the background worker sends an unauthenticated GET request to `https://api.github.com/repos/essentially-pjampjam/sorare-nba-essentials/releases/latest` solely to check if a newer release is available. No user data or identifiers are sent.
- **Optional opt-in Cloud Sync & Login with Sorare:** Card tags (`Keep` / `Sell` / `Core` / `Trade`), theme/UI settings, saved rosters, and Pro Game Week progress stay 100% local by default, and zero data leaves your device unless you explicitly click **Sign in with Sorare** (OAuth2 via `chrome.identity`) or verify your profile. The extension includes a built-in hosted sync Worker (`https://sorare-nba-essentials-tags.pps-essentials.workers.dev`) backed by Cloudflare D1 (with an option in Advanced Settings to swap in your own Worker URL). While signed in, the Worker stores your Sorare username, Sorare user id, tags, settings, rosters and Game Week history. Only you can read them: tags are never public. To sign you in, the Worker exchanges the login code with Sorare and passes the resulting Sorare tokens to your device; tokens pass through it but are never stored there. **Settings > Account > Delete cloud data** removes everything stored for you. Short-lived counters keyed by IP address or username limit abuse. Your personal Sorare API Key stays strictly local-only and is never uploaded; JWTs are encrypted at rest locally and cleared on Worker URL change, 401 expiry, or Sign Out.
- **Reading your open Sorare tabs (on your device only):** Some of your Sorare data is private and not in the public API (your lineups and their live rank, Squad, daily pickers, Collect quest counters, shop packs, sealed states, Essence). The extension reads it from the data your logged-in `sorare.com` tab has already loaded, inside your browser. It does this only on Sorare NBA pages, and sends no requests with your session. Nothing leaves your computer, except the card tags, settings, rosters and Game Week history above if you turned on Cloud Sync.
- **Direct Sorare API requests:** Queries are sent directly from Chrome's background service worker to `https://api.sorare.com/graphql` (and never include your `sorare.com` browser session cookies). If you provide a personal Sorare API key, it is sent solely in the `APIKEY` request header to `https://api.sorare.com/graphql`.

## Chrome Permissions Explained
- `sidePanel`: Renders the extension workspace in Chrome's native Side Panel.
- `storage`: Persists your local settings, portfolio history, watchlist rules, isolated local API key, and 10-minute API cache on your device.
- `scripting`: Reads the private data listed above from your own open `sorare.com` tabs (read-only, nothing is changed or submitted).
- `identity`: Opens the official `sorare.com` OAuth2 authorization popup (`chrome.identity.launchWebAuthFlow`) when you click **Sign in with Sorare** for cross-device Cloud Sync.
- `notifications`: Shows optional alerts you turn on (price moves, injuries, cutoff reminder).
- `alarms`: Runs optional periodic background checks (every 10 minutes for user-configured Quest/player watchlist alerts, and every 60 minutes for local portfolio snapshots).
- Host permissions (`https://sorare.com/*`, `https://api.sorare.com/*`, `https://site.api.espn.com/*`): Detects your Sorare handle/craft/collect route on `sorare.com`, opens Sorare market/card tabs cleanly when clicked, queries public Sorare NBA GraphQL data, and fetches public ESPN NBA injury, schedule, and season minute/stat feeds.
