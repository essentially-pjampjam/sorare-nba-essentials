<p align="center">
  <img src="public/icons/icon128.png" alt="pjampjam's Sorare NBA Essentials logo" width="72" />
</p>

<h1 align="center">pjampjam's Sorare NBA Essentials</h1>

<p align="center">
  <strong>v3.1.5</strong> - Unofficial Chrome Side Panel &amp; Dashboard for Sorare NBA
</p>

<p align="center">
  <a href="https://essentials.pjampjam.com/nba/"><strong>Use it in the browser</strong></a>
  &nbsp;|&nbsp;
  <a href="https://github.com/essentially-pjampjam/sorare-nba-essentials/releases/latest"><strong>Download latest release</strong></a>
  &nbsp;|&nbsp;
  <a href="https://github.com/essentially-pjampjam/sorare-nba-essentials/issues/new">Send Feedback / Report Bug</a>
  &nbsp;|&nbsp;
  <a href="DISCLAIMER.md">Disclaimer</a>
  &nbsp;|&nbsp;
  <a href="PRIVACY.md">Privacy Policy</a>
  &nbsp;|&nbsp;
  <a href="LICENSE">MIT License</a>
</p>

---

Hey - welcome! I originally put this Chrome extension together for myself because too many basic convenience tools in fantasy sports are locked behind subscriptions and paywalls. Eventually it got useful enough that I figured I might as well clean it up and share it publicly in case anyone else finds parts of it handy.

## No install: the website

Open [essentials.pjampjam.com/nba](https://essentials.pjampjam.com/nba/) and sign in with Sorare. It has most of the tool. The extension adds what needs an open Sorare page: buttons and advice on Sorare itself, your gem and Essence balance, your running Solo and Squad teams, and alerts.

## Install in 1 Minute (no coding)

1. Download `pjampjams-sorare-nba-essentials-v3.1.5.zip` from the [latest release](https://github.com/essentially-pjampjam/sorare-nba-essentials/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder.
4. Open `sorare.com/nba`, click the extension icon, type your Sorare username and press **Scan**.

Optional: paste your own Sorare API key in Settings (or click the **Fast Mode** lightning bolt button in the top bar) for much faster loading (it stays on your computer, encrypted with WebCrypto AES-GCM). The lightning bolt button turns blue when Fast Mode is active.

Tip: the **Set | Limited | Rare | Super Rare | Unique** bar at the top switches the whole panel between Set (Common) and Pro.

## A Quick Heads-Up (Early Version & Disclaimer)

- **Built for convenience, not an unfair advantage:** Everything here uses public Sorare NBA / ESPN data, plus your own data from your signed-in Sorare tab, that you can already check yourself, and organizes it in one place to save clicks (collection math, Essence per currency, Craft pool odds, lineup cap combos, ending-soon `< 1h` auctions, and gallery filters). It never auto-buys, auto-bids, or auto-submits anything for you.
- **Take what's useful:** Some features or numbers might make a lot of sense for how you play, while other parts might not fit your style at all - feel free to ignore whatever you don't need.
- **Early release - feedback appreciated:** This is still an early version and Sorare tweaks rules and pricing regularly. If you spot a bug, weird math, or have an idea that would save you time, please [open an issue on GitHub](https://github.com/essentially-pjampjam/sorare-nba-essentials/issues/new).
- **Rate limits in Public Mode:** Without a personal Sorare API key, Sorare caps unauthenticated GraphQL calls, so big actions like pricing every historical collection (`Load All`) can take 2-4 minutes. Smaller batches (`Top 3` in ~4s or `26-27` sets in ~45s) stay much quicker, and signing in with Sorare (about 4x) or your own local-only API key in Settings (about 5x) speeds it up.
- **How it was built:** I used AI coding tools to help write and iterate on parts of this project, and 100% of the source code is right here in the repo so anyone can inspect, audit, or customize it.

## Screenshots

![Pro Lineup & Cap Optimizer](docs/promo/promo-1-lineups.png)

![Collections & Cheapest Essence Finder](docs/promo/promo-2-collections.png)

![Live League Quests & 1st-Owner Picks](docs/promo/promo-5-quests.png)

![Multi-Entry Portfolio & Disjoint Lineups](docs/promo/promo-3-portfolio.png)

![Set & Common Daily Picker Odds](docs/promo/promo-4-common.png)

## What It Includes

- **Collections & Essence Finder (`Collections`):**
  - Ranks incomplete NBA team collections by instant-buy cost per Essence (`EUR` / `USD` / `ETH`) using grouped `SingleSaleOffer` and `PrimaryOffer` floors, while keeping Instant Buy separate from `< 24h` live Quest auctions (and `< 1h` ending-soon auctions in Deals).
  - Tracks live NBA League Collect Quests (`Draft 26'`, `26' Non-Playoffs`, `26' Conference Finals`, `26' Playoffs`, `Full Collection`) with automatic **Synced from Collect** modal/Apollo syncing + 1st-owner high-water tracking (never losing quest credit after you sell 1st-owner cards), Nearing Goal Radar bars, a Liquid Essence Glass Tube meter, and wallet shortfall checks.
- **Craft EV, Live Overlay & Clue EVOI Advisor (`Craft`):**
  - Models all 9 live Sorare NBA gameplay tiers and 4 Draw Types (`Standard`, `Full Roster`, `Full Key`, `Special Star`), ranks unused clues (Division, Position, 50/50, Highest star and the event Reshuffle) by Expected Value of Information (EVOI), estimates Keep Best 5 EV, 20% Essence Refund break-even, and Reshuffle EV, and displays a draggable read-only Live Craft Advisor overlay + floating card badges right on `sorare.com/nba/essence/{rarity}` (with Best Team Odds, Top Players, Teams Ruled Out 0%, and promo event countdowns).
- **Pro Lineup Optimizer (`Lineups`):**
  - Opens directly on **Suggested -> Gameweek Plan** (`Gameweek Plan | Custom Builder`) using a 2-phase full-roster allocator that surfaces Solid-chance entries (`Strong / Solid`) immediately while packing leftover active cards into collapsed 0-Energy free XP fills with a segmented roster bar, honest bench reasons, and 1-click `Skip Locked` support.
  - **Replacement advisor:** compares lineups you already submitted with the plan and says who to swap and why, only while they can still change. Star caps, entry limits and costs are read live from Sorare, with reward lines forecast per rarity.
  - Covers **Champion (`16★` Cap)**, **Contender (`11★` Cap)**, Arena rooms and **Uncapped**, with `Lobby Rules` cross-rarity support (**Super Rare** allows mixing `Super Rare + Unique` `0-5` each, while **Limited / Rare / Unique** stay strict `5/5`, plus `Exclusive Only` & `All Pro Mix` filters) and `4 In-Season + 1 Classic`, `5/5 In-Season`, and `Any Season` rules (max 4 players per NBA team).
  - **Real rewards** read live from Sorare: the chance of a reward, cash or podium place per contest, its average value in money and Essence, visual Reward Preview chips, plus a recommended entry.
  - Defaults to **`pjampjam Pro`** (change it in Settings -> Lineups), which combines opponent strength, recent form (L5/L10), **NBA Minutes Played reliability** (`32+ MPG` tighter variance vs `< 18 MPG` risk), and conservative **OUT-star teammate usage bumps** (`+5% / +8%`), alongside Floor (`p10`) / Ceiling (`p90`) modes, a lineup score simulator (likely range and chance of a reward), 5-card Sorare artwork preview strips, micro-SVG `p10-mean-p90` range bars, "Why weren't other players picked?" omission breakdowns, and manual **Lock (Must-Start)** / **Skip Card** controls.
  - **My Lineups (Pro Progress)**: your live and upcoming lineups (read from your logged-in Sorare tab) with rank, points, projected rank and reward status, legal 1-for-1 and 2-step cap-reallocation swaps, mutual cross-lineup swaps, plus a Game Week history.
  - Live ESPN injuries (with a Position-Aware **Who Steps Up** beneficiary panel), per-game team strength and back-to-back games, Game Week and Daily Reset countdowns, Pre-Lock Lineup Health Check reminders, live per-rarity XP Reserve & boost cooldown tracking, and an assisted edition-accurate on-page `Auto-Fill All` / `Stop` lineup stepper on `sorare.com` (never auto-submitting).
- **Daily Play guide:** synced with Sorare's live daily pickers (Daily Picker, Playmaker Picker, Double Double, Rebounds and more) on today's slate, with Negative Binomial count-stat odds, Best odds / Safe / Risk-upside picks, On-Page Dailies checklist, and a Mine / Not owned / All filter.
- **Set (Common) tools** (Set button in the top bar):
  - **Solo & Squad** builders: full 5-card teams under the `16★` cap with Shiny (`+5%`), Holo (`+10%`), special edition (`+15%` / `+20%`) and Legendary (`+30%`) bonuses, stage odds, and 3-way Game Days timing (`Only today`, `Today + tomorrow`, or `This week`).
  - **Squad Activity**: who has a team in the live stage, the best 3 teams that count, and the points still needed.
  - **Pack advisor**: a small button next to each pack in Sorare's Shop and before you open a pack, with the odds per card slot and the best use of your gems or Essence. The panel also tracks your free Daily Pack and Bronze+ progress.
  - **Set Collections**: your progress in the running Set, the teams closest to complete, who is missing and which pack fits best.
  - **Play or skip today** for Solo and Squad: how many teams to enter and how many lives to keep.
- **Portfolio Tracker, Deals Sniper, Market Credits, Gallery & Cloud Sync (`Deals`, `Gallery`, `Guides`):**
  - Scans unique instant-buy deals, `1ST` Primary Offers, and realistic auctions ending within 1 hour, plus optional 10-minute watchlist alerts (`chrome.alarms`).
  - **Primary-Only Market Credits Helper** (Deals): applies synced or manual `50%` / `100%` promo discounts across Primary Auctions & Primary Instant Buys (excluding secondary sales) for Best Resale Flip (`-5%` fee & 14d/45d resale lock aware), Best for Lineups, or Best 1ST Quests.
  - **Sealing Deal Finder** (Deals): cheapest market cards ranked by Sorare's live Sealing Points per euro, with an exact 0/1 Knapsack budget planner.
  - **Portfolio** (Gallery): one total with its change, a clean chart, a profit card that adds up, your deals and wallet cash flow, and CSV export. New cards do not count as profit.
  - Gallery tracks `On Fire` / `Cold` L5-vs-L10 form trends, customizable tiered gold star displays, Star Tier Shift candidates, Vault vs. Sell comparisons, clean market/collection `✅ 1ST / ✅ OWNED` overlays (kept unobtrusive on your own Gallery/Lineups pages), and a **Vault Unseal & Reseal Profit Detector** (14-day cooldown aware).
  - **Duplicate Sell & Set Scrap Advisor**: which extra copies to sell (Pro) or scrap (Set) (you choose how many copies to keep), copies from different Sets kept apart, injured/DNP-tier star 5E scrap protection, edition-aware protection (never scrapping Shiny+, Holo, Four Suits, Eclipse, Action Shot, or Legendary copies), live calibrated Essence payouts, and an optional safe semi-auto `Auto-Select` HUD on `sorare.com` (never clicks final Scrap confirmation).
  - **Opt-In Cloud Sync & Sign in with Sorare**: 1-click OAuth2 sign-in via the top-left header button to sync Pro card tags (`Keep` / `Sell` / `Core` / `Trade`), UI preferences, saved rosters, and Pro GW history across devices (personal API keys never leave your machine).
  - **Guides**: score calculator, star limits, Vault and Set guides, a checklist before each Game Week, and how the numbers are made.

## Install From Source (developers)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/essentially-pjampjam/sorare-nba-essentials.git
   cd sorare-nba-essentials
   ```
2. Install dependencies and build:
   ```bash
   npm install
   npm run build
   ```
3. Open `chrome://extensions` in Google Chrome.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and choose the `dist/` folder.
6. Visit `sorare.com/nba` and click the extension icon to open the Side Panel (or click the expand icon for the full dashboard tab).

## Scripts

```bash
npm run typecheck   # TypeScript strict check
npm test            # Unit tests (vitest)
npm run build       # Production Vite bundle -> dist/
npm run check       # typecheck + test + build
npm run zip         # Build dist/ and package zip
```

## Privacy & Support

- **Local-first by default:** Settings, portfolio history, watchlist alerts, optional personal Sorare API key (WebCrypto AES-GCM encrypted), and short-lived cache stay in `chrome.storage.local` on your machine, with zero analytics or tracking. Only if you click **Sign in with Sorare** do non-secret card tags, preferences, saved rosters, and Pro GW history sync to the hosted `pps-essentials.workers.dev` Cloudflare Worker / D1 backend. See [PRIVACY.md](PRIVACY.md) and [DISCLAIMER.md](DISCLAIMER.md).
- **Say hello or support:** Ideas and bug reports go straight to [GitHub Issues](https://github.com/essentially-pjampjam/sorare-nba-essentials/issues/new). Optional trades/tips: my Sorare club is [sorare.com/nba/my-club/pjampjam](https://sorare.com/nba/my-club/pjampjam) (also in the in-app **Support** dialog).

Best of luck with your lineups and crafts!

Released under the [MIT License](LICENSE).
