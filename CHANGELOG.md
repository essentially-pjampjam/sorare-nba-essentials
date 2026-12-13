# Changelog

All notable changes to pjampjam's Sorare NBA Essentials. Newest first.

## 3.1.1-exp10 (2026-12-13)

Added & Improved:
- Full-Roster 2-Phase Gameweek Suggestor (`portfolioAllocatorMath.ts`, `SuggestedPortfolioCard.tsx`, `GameweekSuggestorPanel.tsx`):
  - **Solid vs. Low-Chance Tiering:** classifies recommended Gameweek lineups using contest-calibrated odds (`strong` >= 45% or viable Arena, `solid` >= 25% In-Season / >= 15% Classic, `long_shot` below) and auto-promotes `#1 Best Available` on thin rosters so the suggestor is never blank.
  - **0-Energy Free XP Fill Pass:** Phase 1 optimizes core Arena/Pro EV untouched, then Phase 2 greedily packs leftover active cards into 0-Energy free Pro rooms (up to live entry caps, never burning Arena Energy) with a collapsible drawer, segmented roster utilization bar, and honest bench reason (`< 5 cards left`, `Free caps full`, `Cap/season unfit`, or `Same-player duplicates`).
- Screen-1 Visibility & Navigation Polish (`App.tsx`, `LineupsTab.tsx`):
  - Promotes `Lineups` to the #1 default workspace tab (`Lineups | Collections | Craft | Deals | Gallery`) and adds concise Pro sub-tabs (`Suggested | My Lineups | Daily | XP & Buys`) with `Gameweek Plan | Custom Builder`, collapsible Filters, 1-click `Skip Locked` banner when submitted lineups exist, fixed Arena lineup `Go` links, unified `XP & Buys` boost advisor context, and removal of duplicate portfolio blocks.

## 3.1.1-exp9 (2026-12-13)

Fixed:
- Pro Duplicate Sell Guard (`duplicateAdvisorMath.ts`): scopes Set Shiny/Holo/Variant tier ranking strictly to Common/Set cards (or explicit `skinEdition`), so In-Season Pro Limited duplicates with `+5%..+14%` XP/In-Season power multipliers are no longer mislabeled Shiny/Holo or blocked from Sell suggestions.
- Explicit Common Query & Bonus Multiplier Guard (`sorareClient.ts`, `background/index.ts`, `sorareDetector.ts`, `sorareDomParser.ts`, `LineupsTab.tsx`): passes explicit `includeProExtra = false` to `buildCardsQuery` for Set/Common queries, fixes raw-percent normalization (`>= 3` instead of `> 1.5`) so legitimate `> 1.50` multipliers never corrupt, rejects unverified `<svg>` skeleton placeholders in Set Scrap, adds bare `video` / `[style*="--mask-shape"]` / `svg image[href]` selectors across remaining Scrap DOM helpers & UUID extraction, raises boost pill/text regex caps to `150%`, and forwards `skin`/`variantName` from Pro `applyLineupHighlight` buttons too.

## 3.1.1-exp8 (2026-12-13)

Added & Fixed:
- Live `skinEdition` / `cardSet` GraphQL Sync & `gallery_v8` Cache (`types.ts`, `sorareClient.ts`, `index.ts`, `alertTracker.ts`):
  - **Live Common `skinEdition` + `cardSet`:** queries `cardSet { slug name }` and `skinEdition { skin skinName variant variantName bonus }` on Set/Common cards within Sorare's 500 unauthenticated complexity cap (and on Fast-mode Pro queries) so live `divination_shiny_variant_1` (`Four Suits +15%`), `divination_holo_variant_1` (`Eclipse +20%`), and `divination_holo_variant_2` (`Action Shot +20%`) receive exact multipliers instead of falling back to `+5%` / `+10%`.
  - **Common Pagination & Cache Invalidation:** expands Set/Common pagination headroom up to 1,500 cards in Fast mode (and `first: 8` per page in Safe mode) and bumps gallery cache keys (`gallery_v8` / `gallery_common_v2`) so stale pre-exp8 boost values never trigger false Auto-Fill rejections.
- `/compose-team` Split-Pane Auto-Fill & Distinct-Card Matching (`sorareDomParser.ts`, `sorareDetector.ts`, `index.ts`):
  - **Split-Pane Picker & Search Input Fix:** distinguishes top-level site `<nav>`/`<header>` bars from split-pane picker `<header>` search bars, enables `getVisibleDrawerRoots` + `STAMP_DRAWER_CARD_CELLS` on `/compose-team` (where `<main>` is absent), excludes `[data-field-card="true"]` court cards, and stops `[aria-busy="true"]` infinite-scroll progressbars from blocking once card tiles are rendered.
  - **Holo Double-Count, Stacked Copies & Boost Badge Fixes:** counts distinct card identities (`pictureUuid` / `cardSlug` / `href`) instead of raw `<video>` + `--mask-shape` nodes so single Holo cards resolve cleanly; allows interchangeable stacked Common copies sharing the same `cardsamplepicture/<UUID>`; skips `power === "1.000"` poisoning on Common fibers while preserving 3-decimal Pro powers; ignores footer `+4` matchup deltas; and fixes `"P.J. Washington"` slug matching.
- Dynamic Edition Protection & Sorare Palette Alignment (`commonSetMath.ts`, `duplicateAdvisorMath.ts`, `LineupCardStrip.tsx`, `LineupsTab.tsx`, `DuplicateAdvisorSection.tsx`, `GuidesModal.tsx`):
  - Protects `divination_shiny_variant_1` (`Four Suits +15%`) and all non-standard Set variants against auto-scrap across `Keep 1 Best`, `scrapExcessShinyCap`, and DOM Scrap (`<video>` + variant guards now unconditional regardless of exact slug), while restoring scrapping for plain Standard 4★/5★ extras.
  - Aligns badge colors across Side Panel strips, Slot breakdowns, and Duplicate Advisor to Sorare's live palette (Violet = Legendary `+30%`, Amber/Orange = Holo `+10%` / Eclipse `+20%` / Action Shot `+20%`, Cyan = Shiny `+5%` / Four Suits `+15%`) and updates Guides Modal copy.

## 3.1.1-exp7 (2026-12-13)

Added & Fixed:
- Unified Video / UUID Auto-Fill & Set Scrap Tile Matcher (`sorareDomParser.ts`, `sorareDetector.ts`, `background/index.ts`):
  - **Holo & Special `<video>` Matching:** extracts `cardsamplepicture/<UUID>` across `img[src]`, `video[poster]`, `video.style.mask`, and CSS `--mask-shape` so `<video>`-backed Holo (`+10%`), Holo Eclipse / Prophecy Fulfilled (`+20%`), `FULL_ART`, `FOUR_SUITS` (`+15%`), and `LEGENDARY` (`+30%`) cards match even when Sorare renders zero player-name text or `<img>` tags in the tile DOM.
  - **Unified MAIN-World Fiber Stamper & Fail-Closed Copy Selection:** upgrades `STAMP_DRAWER_CARD_CELLS` and `STAMP_SCRAP_GALLERY_CELLS` to read `benchObject`, `anyCard`, `skinEdition.{skin, bonus}`, string `power`, and Apollo `{ __ref }` pointers; bypasses the 350ms throttle after search/open; clears stale attributes on React-recycled nodes; refuses wrong same-player editions/slugs instead of falling back to `+0%` Standard copies.
  - **`Auto-Fill All` Hang & Misfire Fixes:** adds module-level HUD teardown across `Apply` re-renders, eliminates the `stepBusy` `Stop (Esc)` lock, opens `[data-field-card="true"]` empty slots before scanning `<main>`, snapshots pre-click tile identity + field counts to prevent 360ms double-clicks, avoids `<a>` card detail link navigation, shows edition/boost badges on `#jamassist-lineup-hud` rows, and protects `+20%` / `Full Art` / `Prophecy` / `Legendary` / `>=1000E` Set copies from Scrap.
- `pjampjam Pro` Default Reference & Lineup Polish (`types.ts`, `constants.ts`, `lineupOptimizerMath.ts`, `SettingsModal.tsx`, `LineupsTab.tsx`, `LineupCardStrip.tsx`):
  - Adds **`pjampjam Pro (Floor + Matchups)`** (`pjampjam_ref`, now global default) folding positional DvP matchups (`+3.5%` / `-3.5%`), L5/L10 momentum, sharper starter vs bench minutes reliability, and a safer-floor certainty-equivalent tilt, selectable globally in **Settings -> Gameplay -> Default Lineup Reference**.
  - Fixes generational suffix card labels (`Wendell Carter Jr.` displays `Carter Jr.` instead of `Jr.`) and hides cosmetic `Usage ↑` badges on bench cards receiving `0%` math boost.

## 3.1.1-exp6 (2026-12-13)

Added & Fixed:
- Lineup Math & Simulation Audit Fixes (`vegasMath.ts`, `lineupOptimizerMath.ts`, `commonSetMath.ts`, `monteCarloMath.ts`):
  - **Multi-Game CV Compression & Variance Consistency:** compresses per-player CV across 2-4 game peak-of-week slates via `peakSlateCvFactor` so `p10Floor` / cash odds reflect multi-game stability, and aligns `recommendBestFormat` `stdDev` + adds `Arena Room Uncapped`.
  - **Set Solo & Squad Single-Game Clamping:** fixes Set Solo `all_days` mode from inflating 2G-4G teams with Pro's peak-of-week multiplier since Set modes score from 1 single game per card.
  - **Monte Carlo Teammate Equicorrelation:** replaces positive week-long shocks with exact closed-form per-game `-0.05` teammate correlation.
- Optimal Multi-Lineup Gameweek Allocator (`portfolioAllocatorMath.ts`, `LineupsTab.tsx`):
  - **Joint Contest + Split Solver:** compares 1-lineup vs 2-5 disjoint lineup splits across `In-Season Champion 16★`, `In-Season Contender 11★`, `Classic Champion 16★`, `Classic Contender 11★`, and Arena Rooms (`75E / 150E / 200E` with pod win-rate hurdle), refines splits via 1-for-1, bench, and 2-for-2 cross-lineup swaps, enforces per-contest `minInSeasonCards` & `maxEntries`, and adds 1-click `Apply` + `Go` controls inside Recommended Entry & Builder Portfolio.

## 3.1.1-exp5 (2026-12-13)

Added & Fixed:
- Live Read-Only On-Page Craft Advisor Overlay & Per-Card Badges (`liveCraftMath.ts`, `craftScanner.ts`, `sorareDetector.ts`, `background/index.ts`, `CraftTab.tsx`, `routes.ts`, `constants.ts`):
  - **Verified Live Craft Routes:** fixed `buildCraftUrl(rarity)` to open `https://sorare.com/nba/essence/{rarity}` (`limited`, `rare`, `super_rare`, `unique`) and added direct `Pool` (`https://sorare.com/nba/rewards/essence/goat/{rarity}`) and `History` (`https://sorare.com/my-sorare/transactions/essence`) links.
  - **Exact 9-Tier & 4-Draw Bayesian Engine (`liveCraftMath.ts`):** models all 9 Sorare NBA Gameplay Tiers (`GOAT` 5.0★ through `Reserve` 1.0★, matching live Sorare `Key+`/`Key`/`Reserve+`/`Reserve` UI labels) and exact verified Pro Draw Type odds (`Standard 80%`, `Full Roster 10%`, `Full Key 5%`, `Special Star 5%` with 1 guaranteed Star+ slot).
  - **Live Apollo Cache Sync (`craftScanner.ts`):** strictly read-only inspection of `CurrentUser.cardPull`, `activePulledCards`, `CardPullConfig.revealCosts` (`propertyName` / `amountInShards` / `amountInCurrency`), `CardShardsChest.cardShardsCount` across all rarities (Limited, Rare, Super Rare, Unique, and Common/Set `cardSet` expiry timers), `inGameCurrencyBalances` (with automatic passthrough for newly released future crafting clues), and all active/upcoming `CardShardThresholdsPromotionalEvent` promo events with live countdowns and zero automated clicking.
  - **Draggable Live Craft HUD & Floating Card Badges (`sorareDetector.ts`):** displays live **Best Team Odds**, **Top Best Players**, **Teams Ruled Out (0% - Won't Be For Sure)** out of all 30 canonical NBA teams, **Best Face-Down Card Slot** callout + interactive `All | #1..#10` slot inspector, `pointer-events: none` floating card pills over `button[data-revealing-card="true"]`, live Clue Balances (`Division`, `Position`, `50/50`, `Best Star Rank`, `Event Reshuffle`, plus any newly released clues), auto-detected per-rarity Event Countdowns & other-Essence timers, Smart Next Clue advice (warning that Reshuffle disables clues), and dynamic Post-Pick Refund (default 20% / +200E, live `refundAmountInShards`) & Reshuffle verdicts, synchronized live with the Side Panel Craft tab.

## 3.1.1-exp4 (2026-12-13)

Added & Fixed:
- Set / Pro Auto-Fill Lineup Idle Fix (`sorareDetector.ts`, `sorareDomParser.ts`, `background/index.ts`): excludes global header/nav search bars from `findDrawerSearchInput()`, supports inline Set lineup containers when no modal dialog is open, automatically opens empty lineup slots if no drawer is open yet, dispatches full pointer/mouse click events onto the primary inner card `<button>`, adds cancellation-safe `runSeq` gating, prevents silent false placement confirmations, and falls back after 6 attempts if an edition stamp differs slightly so Auto-Fill never hangs idle at 0 cards placed.
- Upgraded NBA Card Factory Crafting Advisor (`craftAdvisorMath.ts`, `CraftTab.tsx`, `sorareClient.ts`, `constants.ts`, `types.ts`, `routes.ts`, `App.tsx`):
  - **Draw Types:** switch between `Standard (10)`, `Special T2+`, `Aim for Star` (>=1 T0 guaranteed), and `Full Star (T1+)`.
  - **Clues & EVOI:** added NBA **Division** clues (Atlantic, Central, Southeast, Northwest, Pacific, Southwest + Division EVOI ranking), **Nationality** (`All | USA | Intl`), **Min Star Rating**, **Excluded Player restore chips**, live candidate **Stars / Division / 1ST Collect Quest** tags, **Essence & Synced Clues** status bar with **`Open Craft`**, and priced-supply coverage (`Price Top 15`).
  - **Draw Decisions Calculator:** models **Keep Best 5** (exact 10-to-5 Top-5 probability jump, EV lift, and net gain vs Essence cost), **10% Essence Refund** break-even card floor value, and **Post-Pick Shuffle / Snowglobe Reshuffle** net EV (`SHUFFLE` vs `KEEP`).

## 3.1.1-exp3 (2026-12-05)

Fixed & Polished:
- Green Set Gems Pill & Header Layout (`App.tsx`, `sorareDetector.ts`): moved Set Gems onto the Set Essence progress bar row with Sorare's emerald green Gem icon (eliminating 6th-column squishing) and expanded Sorare green Gem SVG detection so Set Gems never clash with XP Reserve.
- Async Auto-Select Edition Stamping (`sorareDetector.ts`, `sorareDomParser.ts`): `locateSlot()` now awaits React-fiber drawer cell stamping before choosing card tiles, fixing race-condition Standard fallbacks when selecting Holo/Shiny/Legendary slots.
- Reactive Market Credits & Cross-Currency FX (`creditOptimizerMath.ts`, `BargainsTab.tsx`): Market Credits now hydrate reactively after mount, align cross-currency `EUR <-> USD` listings & secondary floors accurately, and show a 1-click pre-scan prompt when synced credits are present.
- Live Cooldowns, Per-Rarity XP Reserve, Advent Live Sync & Pick'ems Bridge (`App.tsx`, `LineupsTab.tsx`, `DailyPlayHub.tsx`, `sorareDetector.ts`): wired `xpReserveByRarity` + inline XP sync button in Overview, subscribed cleanly to live storage updates for Advent doors and card XP Boost cooldowns, collapsed `Recommended Entry` when open lineups are present, and bridged owned-eligible Daily Pick'ems counts to on-page Dailies.
- Set Duplicate Advisor UI & Cleanup (`DuplicateAdvisorSection.tsx`, `duplicateAdvisorMath.ts`, `CHROMEWEBSTORE.md`): hid irrelevant `Keep per player` numeric buttons in `Keep 1 Best` / `Boosted Only` modes, matched explanatory copy to each strategy, removed unused `skipLowValueInjured` option, and updated `CHROMEWEBSTORE.md` for `3.1.1`.

## 3.1.1-exp2 (2026-12-05)

Added & Fixed:
- Injured / DNP-Tier Superstar Scrap Protection & Normal Star Indicator (`starRatings.ts`, `duplicateAdvisorMath.ts`, `DuplicateAdvisorSection.tsx`, `GalleryTab.tsx`): detects stars (e.g. Paolo Banchero, Anthony Edwards) whose live Sorare `gameplayTier` temporarily drops to `DNP` (`1★` / `5E` scrap) while their `L10` remains star-level (`>= 2.5★`), surfaces a `Temp 1★ (norm ~4.5★)` badge and healthy-Essence recovery preview in Gallery & Duplicate Advisor, and places duplicates on **Hold** across ALL Keep Strategies (`Smart (2/1)`, `Keep 1 Best`, `Boosted (>=+5%) Only`) unless explicitly unchecked so the Auto-Select Scrap HUD never scraps stars for 5E.

## 3.1.1-exp1 (2026-12-05)

Experimental feature and UX pass focused on instant account state detection, Market Credits shopping optimization, clearer XP Reserve & Pro Daily Play navigation, lineup omission explanations, safer Set duplicate scrapping, and edition-accurate auto-fill.

Added:
- Instant Account State Sync (`accountStateScanner.ts`, `sorareDetector.ts`, `App.tsx`): reads Essence across rarities, Set Gems, XP Reserve & per-rarity XP Reserve balances, active Market Credits, December Advent doors, and active Card XP Boost Cooldowns directly from Sorare's live Apollo cache and DOM on open tabs with zero extra GraphQL API calls.
- Set Gems Header Pill (`App.tsx`, `sorareDetector.ts`): displays your live Set Gems balance next to Set Essence whenever Set mode is active, with manual inline edit override fallback.
- Primary-Only Market Credits Helper (`creditOptimizerMath.ts`, `BargainsTab.tsx`): scans Primary Market Auctions & Primary Instant Buys exclusively (strictly excluding manager-to-manager Secondary sales), models partial/full discount caps (`50%` or `100%` promo credits) plus Sorare's 14-day / 45-day resale lock and 5% resale fee, and ranks cards by **Best Resale Flip**, **Best for Lineups**, or **Best 1ST Quests**.
- Pro `Daily Play` Top-Level Sub-Tab & Reordered XP/Upgrades Workflow (`LineupsTab.tsx`, `EnergyBoostAdvisorCard.tsx`): promoted `Daily Play` to a top-level sibling tab beside `Overview`, `Builder`, and `XP & Upgrades` for 1-click access; added a Quick XP Reserve strip directly inside `Overview`, an always-expanded `XP & Upgrades` advisor with a plain-English explainer and an **Active XP Boost Cooldowns** panel.
- Lineup Omission Explanations (`lineupOptimizerMath.ts`, `LineupsTab.tsx`): collapsible "Why weren't other players picked?" panel below Pro, Set Solo, and Set Squad builds explaining why notable players were skipped (Manual exclude, Sealed, Rarity locked, Not In-Season, Inactive 0 NBA GP, OUT/GTD, 0G in slate, Max 4/team, Star cap fit, or Outscored margin).
- Set Duplicate Scrap Keep Strategies (`duplicateAdvisorMath.ts`, `DuplicateAdvisorSection.tsx`): added `Smart (2/1) | Keep 1 Best | Boosted (>=+5%) Only` strategy pills while always keeping at least 1 copy per player so collection coverage is never lost when scrapping unboosted extras.
- December Advent Calendar Reminders (`dailyChecklistMath.ts`, `DailyPlayHub.tsx`, `LineupsTab.tsx`, `sorareDetector.ts`): separate Set and Pro Advent daily door reminders inside the on-page Dailies pill and Daily Play hubs (noting transparently that Sorare locks future doors server-side until midnight UTC).

Changed & Fixed:
- Fixed Auto-Select Lineup Edition Mismatch (`sorareDetector.ts`, `background/index.ts`, `LineupCardStrip.tsx`, `LineupsTab.tsx`): drawer cells are now stamped via React fiber with card slug, edition, and power multiplier so Holo, Shiny, and Legendary lineup slots select the exact boosted edition instead of clicking a Standard unboosted copy.
- Color-Coded Card Edition Tiers (`LineupCardStrip.tsx`, `DuplicateAdvisorSection.tsx`, `LineupsTab.tsx`): edition labels now use distinct rarity colors (`LEG` amber, `HOLO` fuchsia, `SHINY` cyan) across lineup strips, Set breakdowns, and Duplicate Scrap cards.
- Set Squad Single-Day Slate Lock (`commonSetMath.ts`, `LineupsTab.tsx`): hides the Game Days toggle in Set Squad mode and locks builds strictly to today's single-day slate since Squad lineups cannot mix players across different game days.
- Auto-Complete Unfillable Daily Pick'ems (`dailyChecklistMath.ts`, `missionScanner.ts`, `DailyPlayHub.tsx`): detects owned eligible player counts from Apollo and marks Daily Pick'ems complete in Dailies once all valid owned eligible cards are placed (or when 0 eligible cards are owned on today's slate).
- Generalized Portfolio Terminology (`manifest.json`, `CHROMEWEBSTORE.md`, `README.md`, `WhatsNewModal.tsx`, `PortfolioTrackerSection.tsx`, `portfolioMath.ts`, `CHANGELOG.md`): replaced external game/site comparisons with clear, direct Sorare portfolio & cash-flow terminology.

## 3.1.0 (2026-12-01)

Major release delivering official Sorare OAuth2 & Cross-Device Cloud Sync, interactive All-Rarity Portfolio & Wallet Cash Flow tracking, Live Lineup Standings, safe Set Duplicate Scrapping, ESPN Minutes & OUT-Star Usage calibration, Collect Quest high-water tracking, and storage/performance hardening.

Added:
- Official Sorare OAuth2 Login & Cross-Device Cloud Sync (`cloudSyncClient.ts`, `cloudflare-worker/`, `SettingsModal.tsx`, `App.tsx`): 1-click top-left Sorare OAuth2 sign-in unlocks OAuth Mode (50-card GraphQL pages, 5,000 query limit, live Set pack odds) with zero personal API key needed, encrypted on-device token refresh, OAuth session-expiry Reconnect banner, and cross-device Cloudflare D1 sync for card tags (`Keep / Sell / Core / Trade`), UI preferences, saved rosters, and GW history (`pps-essentials.workers.dev`).
- All-Rarity Portfolio Value Tracker, Interactive History Brush & Wallet Cash Flow (`PortfolioTrackerSection.tsx`, `portfolioMath.ts`, `portfolioStore.ts`, `wrappedHistoryStore.ts`, `sorareClient.ts`): track `All Pro` or individual Pro rarities with a Rarity Allocation Breakdown bar; zoomable time-scaled SVG charts (`24H / 7D / 30D / 6M / 1Y / ALL` with `1H / 1D / 1W / 1M / 1Y` dot buckets), click-and-drag region zoom, top minimap brush scrollbar, dashed `>36h` offline gap bridges, exact 1:1 hover crosshair, ATH peak drawdown %, and `USD <-> EUR` live FX conversion. Includes `Liquidity & Health` splits (Net Cash after 5% fee, Tradable / Vault Sealed / In-Lineups / 0G Stagnant, Top-3 concentration %), paginated Holdings & Deals Ledger (with recent-trade cap disclosure), OAuth/API-key wallet cash flow (Deposited, Withdrawn, Cash Rewards, Fees), 1-click `Sync Portfolio`, and CSV export.
- Live Lineup Standings & Rank Badges (`lineupScanner.ts`, `ProProgressCard.tsx`, `LineupsTab.tsx`, `App.tsx`): clickable top-bar `LIVE #rank • score` button jumping straight to Lineups > Pro > Overview, Live Standings summary banner with paying-spot count in `ProProgressCard`, rank/score pills in Upcoming Lineup headers, and locale-prefixed `/[lang]/nba/lineups` extraction fallbacks.
- Energy & Level-Up Boost ROI Advisor (`energyBoostMath.ts`, `EnergyBoostAdvisorCard.tsx`): live Level 0-20 XP progression curve, XP Reserve budget checks, and 3-day boost cooldown awareness per card.
- Safe Set Duplicate Scrap Advisor & Auto-Select HUD (`duplicateAdvisorMath.ts`, `DuplicateAdvisorSection.tsx`, `sorareDomParser.ts`, `sorareDetector.ts`): edition-aware keep rules (protects Holo, Legendary, Sealed & In-Lineup cards; keeps Shiny safe by default), live-calibrated Essence payouts (`5E` Reserve through `10,000E` GOAT x edition multipliers), reliable `Hide unselected on screen` toggle/restore, and guarded auto-select HUD that verifies each card selection and leaves final Scrap confirmation to you.
- Cross-Rarity Lobby Rules, Minutes/Usage Calibration & 2,000-Sim Monte Carlo Odds (`lineupOptimizerMath.ts`, `monteCarloMath.ts`, `LineupsTab.tsx`): enforces Sorare NBA's live Super Rare + Unique lobby mix alongside strict `Exclusive Only` / `All Pro Mix` toggles; weights ESPN NBA `avgMinutes` floor/ceiling reliability (`Low MPG` risk tags vs starters) and teammate-OUT star usage bumps (`+5% / +8%`); adds 2,000-sample Peak-Game Monte Carlo odds (`p10 / p50 / p90 / p95` + Reward/Cash odds), `Bench Only | All Cards` mutual swaps, 2-Step Cap-Reallocation combo swaps, and RotoWire `0.0` DNP protection.
- Auto-Fill Lineup Stepper & 3-Way Set Game Days (`commonSetMath.ts`, `LineupsTab.tsx`, `sorareDetector.ts`): 1-click Auto-Fill stepper inside Sorare lineup builders with Cancel/Pause control; 3-way Set Solo & Squad Game Days selector (`Only today | Today + tomorrow | All days (GW)`); duplicate-safe 16-star DFS pool diversity; and Set `4 In-Season` / `Classic` guardrails.
- Collect Quests High-Water Ledger & Bargains Quest Sniper Tags (`questOptimizerMath.ts`, `sorareClient.ts`, `BargainsTab.tsx`): maintains a 1st-owner high-water Quest ledger synced with Sorare's live Collect modal and Apollo cache so selling previously minted 1st-owner cards never regresses Quest progress; adds `classifyListingQuestLabels()` for Deals Sniper alerts (`+ Non-Playoffs`, `+ Conf Finals`, `+ Draft 26'`) and Lineup Buy synergy pills.
- Multi-Theme Daily Pickers & On-Page UI Refinements (`dailyPicksMath.ts`, `dailyChecklistMath.ts`, `sorareDetector.ts`, `SettingsModal.tsx`): 13+ live Daily Picker stat themes (Sharpshooter 3PM, Rebounds, PRA, Double-Double, `L10+7`, etc.), faster Essence detection, golden borderless Gallery star badges, per-card tags on individual tiles & `?card=` pages, clean unobtrusive overlays on your own Gallery/Lineups pages, 6-anchor Floating Dock (`Header` top-bar + bottom corners), and 4-tab Settings modal (`General | Sync & Cloud | Alerts & Filters | System & Data`).

Changed & Fixed:
- Accuracy & Sync Fixes (`entryEvMath.ts`, `dailyChecklistMath.ts`, `sorareDetector.ts`): aligned Pro/Arena Cash EV calculations with live leaderboards, fixed Dailies picker deduplication and Set Hot Streak detection, removed non-existent Daily Boost quests from Set/Limited Dailies, added OAuth 429 exponential-backoff recovery, persisted all 6 previously skipped settings fields on save, and temporarily hid Wrapped launchers pending a dedicated polish pass.
- Performance, Storage & Release Hygiene (`App.tsx`, `background/index.ts`, `cache.ts`, `SettingsModal.tsx`, `ErrorBoundary.tsx`, `scripts/verify.mjs`, `package.json`, `PRIVACY.md`, `.gitattributes`): 800ms cold startup cache hydration, lazy-loaded `SupportModal` & `TierEditorModal`, chunk-reload recovery & React ErrorBoundary, automatic expired-cache pruning on boot/install/startup, Settings Local Storage quota meter + safe 2-step `Reset Local History` (preserving keys/tags/rosters), strict classic-IIFE, HTML/eval sink & em-dash invariants, `PRIVACY.md`, `npm run zip:cws`, and `.gitattributes` LF normalization.

## 3.0.0 (2026-11-23)

Major public release consolidating the entire v3 redesign, portfolio & wrapped suite, on-page Dailies & Lineup Helper overhaul, and optional cloud card tagging.

Added:
- Portfolio Value Tracker, P&L & Price History Charts (`PortfolioTrackerSection.tsx`, `portfolioMath.ts`, `sorareClient.ts`): daily local floor snapshots with Day / Week / Month charts, Sorare GraphQL ownership/purchase history P&L (Biggest Spend, Best Auction Won, Best Trade, and Exclude current-season mints toggle), plus per-player recent market sale charts.
- End-of-Season / Playoffs / Year-End Wrapped (`WrappedModal.tsx`, `wrappedMath.ts`, `wrappedShareCard.ts`): multi-slide Sorare NBA Wrapped modal with currency-aware stats and 1-click 16:9 PNG summary export.
- 1-Click Shareable Lineup & GW Recap PNG Cards (`lineupShareCard.ts`, `recapShareCard.ts`, `ProProgressCard.tsx`): export 16:9 PNG graphics for Pro Optimal Lineups, Set Solo/Squad teams, and Game Week recaps directly to clipboard or file, plus a Pro Season Pulse & Reward Streak strip.
- Card Tags (`Keep / Sell / Core / Trade`), Saved Rosters & Optional Cloudflare Workers/D1 Cloud Sync (`cardTagsMath.ts`, `cloudSyncClient.ts`, `cloudflare-worker/`): local card tags in Gallery, saved lineup presets in Lineups, 1-time Sorare profile verification auth (`profile.status` / `clubName` / `nickname`), and public gallery tag overlays when visiting other managers on sorare.com.
- On-Page Dailies & Daily Missions Overlay (`sorareDetector.ts`, `dailyChecklistMath.ts`, `missionScanner.ts`, `shopScanner.ts`): zero-API-call bottom-right `Dailies • N left` pill tracking Set Free Daily Pack (in Play -> Daily Solo), Set Daily Solo, Set/Pro Daily Pickers, and Daily Missions, with default-ON `trackDailyTasks` toggle, 1-click Sync, and manual mobile check-offs that auto-reset at 07:00 UTC.
- In-Panel GitHub Releases Update Checker (`updateChecker.ts`, `App.tsx`): daily check against GitHub Releases with a subtle dismissible update banner for sideloaded Chrome / Edge / Brave / Opera installs.
- Visual & Strategy Tools: Liquid Essence Glass Tube with randomized rising bubbles & star-shine glints (optional milestone ticks via `showEssenceMilestones`), username-first decluttered header, Hoops Hairline logo across all surfaces, 5-card artwork preview strips with tooltips and p10-mean-p90 range bars, Playmaker Picker & named Sorare tier caps, Lock (Must-Start) & minutes chips, Position-Aware Injury Impact panel, Craft Clue EVOI advisor, Vault Unseal & Reseal profit detector, Unified Guides & Strategy Hub (`GuidesModal.tsx`), `Try Demo (@pjampjam)` onboarding, and global `Alt+Shift+S` shortcut.

Changed & Fixed:
- Smart Lineup Helper HUD (`sorareDetector.ts`): isolates searches to the open Sorare drawer, resets stale filters, waits for placement confirmation and next-slot card loading, and displays player portraits, star cost, and projected points.
- Optimizer & Math Hardening: enforced Sorare NBA's max 4 players/team rule, direct p10/p90 DFS optimization, exact 0/1 Knapsack DP in Sealing Deal Finder, per-game Vegas/B2B peak order statistics, Negative Binomial CDF for count-stat Daily Pickers, Set Holo (+20%) / Shiny (+10%) edition bonus fallbacks, `< 24h` Quest auction window, and MV3 `chrome.storage.local` quota-safe cache eviction.
- Performance & Hygiene: Fast-Mode concurrency-2 pipelining under rate limits, parallel ESPN/local-tab sync, React.lazy code splitting, and 446 automated checks (invariants, unit tests, and E2E tests).

---

## Legacy (v2.x)

## 2.7.4 (2026-11-21)

Added:
- Set | Pro switch in the top bar (Set sits left of Limited, like on Sorare): Set mode shows Set lineups, packs, Squad, Set cards, Set duplicates and Set Essence. Collections, Craft and Deals stay Pro (Limited and up).
- Current Pro Progress shows your real lineups: live Game Week with rank, points, projected rank and field size, plus lineups submitted for the next Game Week. They are read from your logged-in Sorare tab (Sorare keeps lineups private, so the public API never returned them); Refresh and Sync re-read them.
- Special Set shop packs (for example "Emirates Cup Platinum") are found on your Sorare Shop tab and get the same price and 3★+ / 4★+ odds breakdown as the standard packs, with a NEW badge and time left.
- Quick-jump chips under the header on Lineups, Gallery and Deals.

Changed:
- New layout: two-row header with a "..." menu, a lightning bolt on the logo for your API key status (blue = Fast Mode, gray = public mode, click for Settings), one status line on Lineups (live Game Week and best rank, next cutoff, daily reset, injuries, reminder).
- Colors mean one thing each: green = money and rewards (solid green = cash places), blue = info, buttons and selected options, amber = warning, red = live / injured, light gray = Set, violet = sealing and the Vault.
- New section order: Pro starts with your progress, Set starts with packs.
- Gallery hides sealed cards by default ("Hide sealed" to show them). The Sealing Deal Finder moved to Deals. Duplicate Sell Advisor colors Pro and Set cards differently.
- "Upcoming Lineups & Upgrade Swaps" (was "Current Open Lineups") with a correct explanation.

Fixed:
- Your submitted lineups never showed up in Pro Progress.
- Set Essence could pick up your Limited Essence (Sorare uses the same icon id for both counters); they are now told apart by color.
- Squad reward packs showed up as shop packs, and pack odds failed for every pack once several packs were listed.
- Pro Progress said "Outside rewards" when the reward places were unknown.

Security:
- Your Sorare API key is encrypted on this device (AES-GCM with a key that cannot be exported and that web pages cannot reach), and the side panel only ever sees it masked.

## 2.7.3 (2026-11-21)

Fixed:
- Sealed cards were still suggested for lineups until the next refresh; sealed states are now read live from open sorare.com tabs.
- Players with no NBA games this season (L10 from last season, e.g. John Konchar) were projected and tagged as hot; now 0 projection, no form tags, "No games this season" badge (ESPN season stats).
- Free agents (no team) counted as having a game in the slate.

## 2.7.2 (2026-11-20)

Added:
- Daily Play syncs Sorare's live daily pickers (auto when the missions page is opened, or Scan missions); presets until then.
- Double-double / triple-double picker odds; generic stat pickers (target and star cap parsed from Sorare).
- Sealing Deal Finder: cheapest Instant Buy cards ranked by live Sealing Points (`sealableFor`) per euro, with a budget planner.

Fixed:
- Pro Daily Play showed the Rebounds Picker when Sorare's second picker was the Double Double Picker.
- No-key Deals scan used 12 cards per request (complexity 517 > 500); now 10.

## 2.7.1 (2026-11-20)

Fixed:
- Support / Trade Cards button opened Sorare's "Page not found" (`/nba/club/pjampjam`); it now opens `/nba/my-club/pjampjam`.

## 2.7.0 (2026-11-20)

Added:
- Duplicate Sell Advisor: keep 1-3 copies per player (Set default 2), hold extras of injured or young / rookie players.
- Current lineups sorted from highest to lowest potential.
- Set Solo game days: Only today / Prioritize today (fast finish) / Best of today + tomorrow, with today-only finish odds.
- Duplicate Sell Advisor (Gallery).
- Pro Progress Tracker: live rank vs reward / cash places and Game Week history.
- Pack & Mission Advisor (Set): Daily Pack, Bronze+ progress, Live Today packs, 3★+ / 4★+ odds per pack.
- Squad Activity: best-3 counting teams and points they still need.
- Squad Activity (Set): who has a team in the live Squad stage, who is missing, points to target.
- Daily Play: Scan not-owned / refresh slate button with a loaded-players count.
- Daily Play guide: Pro Daily Picker, Rebounds Picker and Set Daily Picker with Best odds, Safe and Risk / upside strategies, and a Mine / Not owned / All filter.
- Pro lineup strategies: Max projection, Safe floor, High ceiling, with a score range per lineup.
- Daily Picker: your own cards first; better picks you don't own shown grayed as "Not owned".
- Live leaderboard rewards from Sorare: cash, Essence and XP tiers per contest. Recommended Entry now shows **Reward** odds (Essence or cash) and real **Cash $** odds separately, plus the live tier list.
- Daily Picker uses Sorare's live rule: only players from today's games before the next 07:00 UTC reset, including players you don't own (team rosters).
- Set Solo builds full 5-card teams under the 16-star cap (up to 4), with Apply, Go, card boost % and odds for the Hot Streak step targets (150 to 290).
- Release tooling: `scripts/verify.mjs` (invariants, `--full` runs the checks), `scripts/ship-helper.mjs` (read-only checklist), `.agents/skills/ship-update`, `TESTING.md`, `INPUT_NEEDED.md`.
- M4 side panel tools: GW cutoff and Daily Reset timers with a cutoff reminder; Alert & Price Tracker settings, test notification and feed; synced-lineup floor/ceiling, notes and sync age; contest table; focus grade; Go buttons; up to 5 lineups; Vault & Sealing guide; "est." star badge.
- M3 live data: Sorare star ratings (gameplay tier), sealing data and points, ESPN Vegas lines, back-to-backs, Game Week game counts; background alert tracker with browser notifications.
- M2 calculators: explained swaps, EV-ranked Recommended Entry, floor/ceiling ranges, card locking across lineups, focus grading, sealing candidates.

Changed:
- Set has two modes: Solo (incl. Hot Streak, up to 4 teams) and Squad (1 team), both 16-star cap.
- Seal advice keeps lineup players; only spare duplicates and bench-level cards are suggested.
- Primary buttons restyled green-to-blue with outlines.
- Classic Limited entry limit is 3 (live); Arena / In-Season up to 5.

Fixed:
- Gallery loaded only the first 100 Set cards with an API key (now up to 600 Set / 500 Pro), so duplicates were missed. Vault & Sealing guide hidden for Set cards.
- Set Essence was stored as Limited Essence on Set pages. Scan not-owned failed (Sorare rejects a duplicated `team` root field).
- Daily Picker silently showed the next day's slate after today's games tipped off; it now says so. Not-owned players were empty after a background restart (API key not loaded).
- League Collect quests used one shared milestone ladder (Non Playoffs showed 20 / 25 instead of 20 / 35); each quest now uses Sorare's live ladder and rewards.
- ESPN schedules were empty: ESPN stopped answering multi-day `dates=A-B` requests, so the extension fetches each day and merges them (Game Week game counts, Vegas lines, daily slate).
- Gallery failed without an API key (query complexity 720 over the 500 limit); safe mode now loads 6 cards per page.
- "Cash" odds were really odds of any reward including XP-only ranks.
- Daily Picker suggested players whose team had no game in the daily slate.
- Ghost empty lineup when opening Sorare's lineup menu; stale page-captured lineups after edits elsewhere.
- Players with no game are never drafted (0 games = 0 points).

## 2.6.4
Fixed:
- Honest Essence Quests only and Any-Year Team Hunter.

## 2.6.3
Fixed:
- Targeted Draft 26 PrimaryOffer and true sale end date for auctions under 1 hour.
