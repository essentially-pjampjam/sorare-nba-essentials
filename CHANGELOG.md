# Changelog

All notable changes to pjampjam's Sorare NBA Essentials. Newest first.

## 3.1.2-exp13 (2026-12-23)

Fixed:
- **Replace advice for locked lineups:** lineups of a running Game Week (for example GW 19 while GW 20 is open) were compared with the plan for the next one, so the panel asked to replace players that can no longer be replaced. The check for live lineups compared two different id formats and never matched. One rule (`src/calculators/editableLineups.ts`) now decides which lineups can still change, for replace advice, upgrade swaps, team boosts, buy targets and the injury / cutoff alerts.
- An open lineup could be counted twice in the replace advice.
- Injury and cutoff alerts keep working when the saved Game Week has locked and the next one was seen on sorare.com.
- Cards in live lineups still count as in use for selling and sealing. Skip Locked (off by default) is unchanged.

## 3.1.2-exp12 (2026-12-23)

Fixed:
- **Daily pickers that need stats (Block, Rebounds, Double Double...) started empty:** games and player stats waited behind up to 30 team roster requests. They now load first; the rosters follow and only the Not owned / All lists wait for them.
- The Daily tab shows what is loading, and says when games or stats could not be loaded (with Try again) instead of "0 owned cards eligible".
- **Outdated players:** picks and Set teams drop a game the moment it starts (checked by the clock every 30 seconds and when the computer wakes up). The list of games could be 20 minutes old or more before.
- **No games left** (for example Dec 24) was treated as "all teams allowed". It now says so and shows the next game. The same goes for games that could not be loaded.
- **Locked Game Week:** Pro suggestions disappear at the cutoff and the next Game Week loads once by itself.
- Dailies could tick off such a picker because missing stats counted as "no cards fit".

## 3.1.2-exp11 (2026-12-23)

Design (panel):
- **One selected color:** every filter and switch turns blue when on (it was blue, green, amber, violet, gray or red). Green, amber and red now only mean good, attention and stop. About 100 buttons also tell screen readers whether they are on.
- **Readable:** no text below 11px, no weak gray text, buttons in the page at least 24px high, a visible focus ring on every field.
- **Themes reach everything:** surfaces use `bg-card`, `bg-inset` and `bg-raised` tokens instead of about 20 fixed colors.
- The page no longer shifts when the scrollbar appears, and only the dialog scrolls while one is open.
- Daily Picker choices sit in named rows; the cutoff reminder is a bell icon; contest names are written out in the Recommended Entry heading.

Design (on Sorare's pages): dock, dailies, lineup helper, scrap helper and live craft share one style (`src/content/overlayStyles.ts`).

Fixed:
- The ⋯ menu was see-through and did not close with Escape.
- The dailies list, lineup helper and scrap helper could run off a small window. The helpers now sit on the side the dock does not use.
- The dock stays minimized on the next page.
- Icon buttons on Sorare's pages had no name for screen readers; Escape closes the dailies list and the tag menu.
- Essence shows "--" until it was read or typed, not 0.
- Speed claims said 3x, 4x and 60x in different places. They now come from the real request limits (sign in 4x, API key 5x).
- The footer said "local-only storage", which is not true when Cloud Sync is on.
- Unpriced card groups no longer show $0.00.
- Text scrolling behind the header no longer shines through the tabs.
- Player names and team names are shown in full (they were cut to "De'A..."), and the team table fits the panel.
- "No legal lineup" messages name the filter to change and no longer show an internal name.

Tests: `npm run test:browser` now checks every overlay on a stand-in page, the menu, a second theme, loaded Collections, Craft, Deals and Custom Builder, and text below 11px (`-- --overlay` runs only the overlays).

## 3.1.2-exp10 (2026-12-23)

Fixed:
- **Advent calendars:** read from Sorare's `calendarTasksTrack` (Set and Pro). Shows opened / ready / time to the next door and turns ready by itself. The old code looked for data that does not exist.
- **Essence and XP gains:** a balance is reported after it stops counting up, and gains close together add up to one total. The most recently used Sorare tab wins, so an old tab cannot bring back old numbers.
- **Loading steps:** the total comes from Sorare's card counts and stays the same until the end; waiting for the rate limit is not a step.
- **Gems and exact XP** come from `inGameCurrencyBalances`.
- **First start:** Scan loads what the open tab shows. It always loaded Collections, so new users waited over a minute and still saw an empty Lineups tab. Signing in now loads the gallery too.
- **Speed without a key:** 11 cards per request instead of 6 (open lineups are never returned without a login), and the Game Week history waits until nothing else is loading.
- **ESPN down:** uses the last good injuries for up to a day and says when they are old or missing, instead of "0 injuries".
- Dailies count follows the Set / Pro filter.

Added:
- **`npm run test:browser`:** runs the built extension in your Chrome with a throwaway profile, clicks through every tab and dialog, and reports errors, cut-off text, unnamed buttons and broken values. Add `-- --show` to include ESPN data.

## 3.1.2-exp9 (2026-12-23)

Privacy (Worker deployed 2026-12-23):
- **Private tags:** removed the public `GET /api/tags/:username` endpoint and the club-page lookup that sent visited managers' names to the Worker.
- **Delete cloud data:** `DELETE /api/account` and a button in Settings > Account.
- **Username changes:** accounts are matched by Sorare user id. A rename keeps the data (it broke sign-in before), and a new owner of an old name never sees the previous owner's data.
- The older profile-code sign-in no longer opens an account that uses Sign in with Sorare.
- Worker tests run on real SQLite with the shipped schema.

Changed:
- **Lineup search:** tighter safe bounds make floor and ceiling lineups faster again after the exp8 spread change (same lineups in 450 random galleries).
- **Page script:** scans only NBA pages, at most about once per 0.7 s on busy pages and every 3 s on quiet ones; runs on `sorare.com` only, not on subdomains.
- **Panel:** tabs on one row, 10 px minimum text, one "Better option" box per lineup instead of two, plainer labels.

## 3.1.2-exp8 (2026-12-23)

Fixed:
- **Reward lines:** forecast from up to 8 closed Game Weeks and the number of NBA games instead of last week alone, per rarity (Rare and Super Rare were judged against Limited lines). The remaining miss (about 5%) is part of the odds.
- **2-game weeks:** Sorare's projection is for one game, so 2-game players were valued about 10% too low.
- **Player spread:** fitted on 890 real games; cheap players swing more than the old model said. Monte Carlo no longer narrows the spread twice.
- **Rules:** U23 and Veterans Arena rooms use 11★; Classic allows 3 entries in every rarity.

Added:
- **Live rules (`gameRules.ts`, `gameRulesStore.ts`, `LiveRulesCard.tsx`):** caps, entry limits, entry cost, team limit, market fee and unseal cooldown are read from Sorare every 6 hours, with a change log and a notice when something changes.
- **One place per kind of number:** `gameRules.ts` (rules), `modelTuning.ts` (model), `seasonData.ts` (per-season teams, draft, missions, ladders). Season labels are calculated.
- `npm run rules:check` compares the built-in copy with Sorare.

## 3.1.2-exp7 (2026-12-20)

Fixed & Improved:
- **Deal Finder Health & Season-Activity Filtering (`bargainHunterMath.ts`, `creditOptimizerMath.ts`, `sorareClient.ts`, `background/index.ts`, `BargainsTab.tsx`, `types.ts`):** fixes inactive/hiatus/retired players (such as Kristaps Porzingis with stale prior-season L10) ranking as #1 Best Deal by enriching every bargain scan (`bargains_v7`) with live ESPN season games played/minutes (guarded at `>= 200` players), live ESPN injury status (`OUT` / `DOUBTFUL` / `GTD`), explicit DNP checks (`projected === 0` with no recent L5), and Sorare `age` (chunk size lowered safely to `9` unauthenticated). Zeroes `valueScore` for `0G` inactive players, discounts injured/DNP deals, hardens `evaluateCreditDeals` (`excludedInactiveCount` + `0x` lineup value for `0G`), and adds a default-on `Hide Inactive/OUT` filter toggle plus clear `INACTIVE 0G` / `OUT` / `DOUBTFUL` / `GTD` / `DNP (Proj 0)` badges and avg-minutes subline.
- **Lineup Buy Advisor Parity & Multi-Target Selector (`lineupOptimizerMath.ts`, `LineupsTab.tsx`):** introduces shared `bargainToSyntheticCard` carrying `seasonGamesPlayed`, `avgMinutes`, `playerAge`, and `dailyProjected` across `buildBudgetLineups`, `recommendLineupMarketBuys`, `recommendTwoCardComboSwaps`, and `analyzeFocusStrength`; excludes `0G` inactive, `OUT`, `DOUBTFUL`, and age-ineligible listings (U23 / Veterans Arena); passes `avgMinutesByName` and `usageBoostPctByTeam` so market buys score identically to owned cards under `pjampjam_ref`; computes live Reward Cutoff odds delta (`+X% Rew`) for 1-for-1 and 2-Card combo swaps; fixes `ownedPlayerSlugs` to ignore sealed/ineligible-rarity cards; and adds a **Target Lineup Selector** so you can optimize your **Suggested Gameweek Plan**, **Submitted/Open Lineups** (`buildSuggestedLineupFromCurrentEntry`), or **Custom Builder #1**.

## 3.1.2-exp6 (2026-12-20)

Fixed & Improved:
- **`pjampjam_ref` & Set/Pro Projection Hardening (`lineupOptimizerMath.ts`):** Set single-game scoring (`singleGameScoring`) now prefers `sorareDailyProjected` and deflates multi-game `sorareClassicProjected` when daily is absent; Pro recovers positive `sorareDailyProjected` when `sorareClassicProjected` is stale `0`; halves uniform G/F/C opponent-strength proxy (`+-1.75%`) when Vegas ITT is already active to prevent double-counting; replaces the discontinuous `1.15`/`0.85` momentum cliff with a smooth bounded ramp (`+-5%` deadband, capped `+-2.5%`); softens non-ACTIVE `floorEdgeMult` floor (`0.975`) and clamps combined edge to `[0.90, 1.10]`.
- **Unified Full-Roster Usage Boosts (`LineupsTab.tsx`, `lineupReplacementMath.ts`):** computes `usageBoostPctByTeam` once across Pro + Common + live daily rosters and passes it into every optimizer (`formatRec`, `currentLineupComparisons`, `mutualCrossLineupSwaps`, `setAutoBuilt`, `built`, `portfolioPlan`, and `planReplacementReport`).
- **Cooldown UI Consistency & Hydration Dedupe (`App.tsx`, `LineupsTab.tsx`):** filters Quick XP Strip `cdCount` with `isValidBoostCooldownExpiry`, clears purged/expired cooldowns live on `chrome.storage.onChanged`, and skips redundant `loadGallery` rescans within `8s` of an incremental `GALLERY_UPDATED` card hydration.

## 3.1.2-exp5 (2026-12-20)

Fixed & Improved:
- **XP Boost Math & Card Cooldown Detection (`energyBoostMath.ts`, `sorareDomParser.ts`, `sorareDetector.ts`, `cardStateScanner.ts`, `accountStateScanner.ts`, `EnergyBoostAdvisorCard.tsx`):** aligns level progression to Sorare NBA's real **+1% per level up to Lv 10** (+10% max, milestones Lv 3 / 5 / 10); fixes concatenated balance/timer bugs (`09723h 59m`, `12523h 59m`, `3826d 23h`) with strict leaf-pill anchored parsing and a 35-day ceiling; auto-purges corrupted stored cooldowns on read/write and formats live remaining time; extracts exact card-page `Balance: 1,097` XP over rounded sidebar `1.1K`.
- **Faster Scoped Scanning & Incremental New-Card Hydration (`constants.ts`, `sorareClient.ts`, `background/index.ts`, `api.ts`, `App.tsx`):** adds `fetchCardsBySlugs` (`anyCards(slugs:)`) to merge newly bought, crafted, or claimed cards straight into the cached gallery in <1s without wiping the cache; eliminates false-positive `onOwnedCards` rescan storms; splits `currentScanAbort` into per-domain AbortControllers; caches closed-GW benchmarks for 6 hours; omits `config`/`so5` on page 2+ and Pro-only fields on Common pages (larger public page size 12); supports scoped `pro` / `set` refreshes (plus `Full sync (Pro + Set)` in header menu); raises safe authenticated limits (`OAuth 45/min @ 220ms`, `APIKEY 60/min @ 150ms, concurrency 3`).
- **Stable Lineups & Visual Sync / Rebuild Indicators (`App.tsx`, `LineupsTab.tsx`):** deduplicates unchanged DOM/page lineup polls and increases `ACCOUNT_ACTIVITY_DETECTED` debounce to `15s` so lineups stop shifting silently; adds live in-tab sync banners, emerald `"Added <Player> - lineups updated"` pills, amber throttle/cooldown progress bars with a 1-click sign-in shortcut, subtle dimming during refresh/rebuild, and animated spinning `"Rebuilding..."` + confirmation notices on both Set `Rebuild` and Pro `Auto-Build` buttons.

## 3.1.2-exp4 (2026-12-13)

Fixed:
- **Honest Submitted-Lineup Matching (`lineupReplacementMath.ts`):** requires genuine player overlap in Pass 1 (`>= 2` shared starters, or `>= 1` in the same contest scope and star cap) and restricts `in_sync` (`Matches Submitted`) strictly to matching starters rather than pairing `0`-overlap unsubmitted / Free Fill entries with unrelated submitted lineups.
- **Reliable `Apply` Auto-Fill HUD (`sorareDetector.ts`, `background/index.ts`):** promotes `#jamassist-lineup-hud` (and `#jamassist-scrap-hud`) into Chrome's Top Layer (`popover="manual"` + `showPopover()`) so Sorare's Lineup Composer dialogs never hide it, re-promotes/re-attaches when modals open, checks pending HUDs across SPA route changes, and automatically injects `sorareDetector.js` + retries when a Sorare tab wasn't refreshed after reloading the extension.

## 3.1.2-exp3 (2026-12-13)

Added & Improved:
- **Snowglobe Decision Advisor & Compact Post-Pick Layout (`liveCraftMath.ts`, `CraftTab.tsx`, `sorareDetector.ts`, `types.ts`):** models post-pick Snowglobe/Reshuffle EV with exact per-card equal hit odds (`11.1%` on 9 cards), overall `Upgrade Odds`, `Globe Avg` (`★` & `L10`), `Top Target`, sorted upgrade/missed board cards, 20% refund floor safety net, and clear `Use Snowglobe` / `Claim <Player>` / `Return & Get +200E` recommendations even before market floor prices load; reorganizes `CraftTab` with the Hero Verdict & Snowglobe Advisor upfront and manual clue filters collapsed during post-pick reviews.
- **Persistent Top-Layer Craft HUD & Live Pick/Snowglobe Auto-Sync (`sorareDetector.ts`, `craftScanner.ts`, `background/index.ts`, `App.tsx`):** promotes the on-page Craft Advisor HUD via Top-Layer `popover="manual"` + `isConnected` auto-reattach & `6s` stale-flight recovery so Sorare craft modals/transitions never hide it; shrinks the HUD to a compact `296px` action-first card; adds fast `280ms` click sync, `2s` live polling while viewing `Craft`, broader Apollo `pulledCards`/`card`/`pickedCard` & DOM post-pick/Snowglobe reveal fallback, and bidirectional background pushes.

## 3.1.2-exp2 (2026-12-13)

Added & Improved:
- **Suggested Lineup Replacement Advisor (`lineupReplacementMath.ts`, `GameweekSuggestorPanel.tsx`, `SuggestedPortfolioCard.tsx`, `LineupsTab.tsx`):** compares every suggested Gameweek Plan lineup (both Solid cards and Free XP Fills drawer entries) 1-to-1 against synced upcoming submitted lineups; surfaces a top alert banner when >= 1 submitted lineup needs attention, per-card urgent/upgrade replacement callouts with `Out -> In` player swaps and plain-English reasons (`OUT` / `GTD` / `0G` / `SEALED` / `SOLD` alerts, `+pts` upgrades, teammate-OUT usage boosts, multi-game schedules, higher EV contest switches), `Matches Submitted` / `New Entry` status pills, and drawer alert counters.
- **Instant XP Reserve Detection & Live Animated Sync (`sorareDomParser.ts`, `sorareDetector.ts`, `accountStateScanner.ts`, `background/index.ts`, `App.tsx`, `LineupsTab.tsx`, `EnergyBoostAdvisorCard.tsx`):** detects Pro XP / Energy directly from Sorare's sidebar Essence-sibling buttons and modal/Apollo cache entities (`extractEnergyVal` across nested `CurrentUser` & cache refs, rejecting compact-K clobbers), triggers immediate + follow-up background syncs on XP changes and level-up toasts, clears stale manual overrides automatically when live XP updates, renders a clickable live rolling XP counter (`+N` delta chip) in the Pro header bar, and fixes `EnergyBoostAdvisorCard` so live Sorare XP syncs reliably including dropping to `0`.

## 3.1.2-exp1 (2026-12-13)

Added & Improved:
- **Exact Multi-Rarity Essence Sync & Animated Gain Feedback (`accountStateScanner.ts`, `sorareDomParser.ts`, `sorareDetector.ts`, `EssenceTubeBar.tsx`, `index.css`, `App.tsx`):** reads exact `CardShardsChest.cardShardsCount` across all 5 rarities (Set/Common, Limited, Rare, Super Rare, Unique) directly from Sorare's live Apollo cache, parses compact K displays (`1.1K` / `1.15K`) without clobbering exact balances, triggers immediate + follow-up `+950ms` Apollo syncs when Sorare's Essence counter animates, smoothly rolls the header Essence counter over `650ms` in sync with the liquid glass tube sweep, and displays floating `+E` gain chips & inactive-rarity `+N` pill badges across every rarity (and no false animations when switching tabs).
- **Instant Purchase & Collect Progress Auto-Refresh (`cache.ts`, `background/index.ts`, `sorareDetector.ts`, `App.tsx`):** detects new owned NBA card slugs/counts in Apollo, purchase/reward-claim confirmation toasts/dialogs, and case-insensitive `Collect` modal quest increments; selectively invalidates stale user collection/gallery cache (`invalidateCacheMatching`) and automatically refreshes Collections/Quests & Gallery with a subtle `"New card synced"` / `"Collect synced"` status pill.
- **Advent Calendar Cooldown Completion (`accountStateScanner.ts`, `sorareDomParser.ts`, `dailyChecklistMath.ts`):** treats future cooldown timestamps (`nextClaimAt`, `cooldownEndsAt`, `resetsAt`, `remainingSeconds`), `canClaim === false`, and visible DOM Advent countdowns / `"Come back tomorrow"` states as completed for today (showing `"Door opened today · Next in ..."` and preserving completion across navigation within the same 07:00 UTC day).

## 3.1.1 (2026-12-13)

Added:
- **Suggested Gameweek Plan (Screen-1 Default) & 2-Phase Full-Roster Allocator** (`App.tsx`, `LineupsTab.tsx`, `GameweekSuggestorPanel.tsx`, `SuggestedPortfolioCard.tsx`, `portfolioAllocatorMath.ts`): promotes `Lineups` to the #1 default tab with clean Pro sub-tabs (`Suggested | My Lineups | Daily | XP & Buys`) and `Gameweek Plan | Custom Builder`. Jointly compares 1-lineup vs 2-5 disjoint splits across In-Season/Classic Champion & Contender and Arena Rooms (`75E / 150E / 200E` with Energy hurdle and cross-lineup swaps); surfaces Strong/Solid entries immediately (`>= 45%` or viable Arena, `>= 25%` In-Season, `>= 15%` Classic, or `#1 Best Available` fallback) while packing remaining active cards into collapsed 0-Energy free XP fills with a segmented roster utilization bar, honest bench reasons, a 1-click `Skip Locked` banner when submitted lineups exist, fixed Arena lineup `Go` routes, and unified `XP & Buys` boost context.
- **Live Read-Only On-Page Craft Advisor Overlay & Card Factory Overhaul** (`liveCraftMath.ts`, `craftAdvisorMath.ts`, `craftScanner.ts`, `sorareDetector.ts`, `CraftTab.tsx`, `routes.ts`): adds a draggable read-only HUD and floating per-card pills on `sorare.com/nba/essence/{rarity}` (plus Pool & History links) backed by live Apollo sync. Models all 9 Sorare NBA tiers (`GOAT` through `Reserve` matching `Key+`/`Key`/`Reserve+`/`Reserve`) and 4 live Draw Types (`Standard 80%`, `Full Roster 10%`, `Full Key 5%`, `Special Star 5%`), displaying Best Team Odds, Top Players, Teams Ruled Out (`0%`), Best Face-Down Slot, Division/Position/50-50/Best Star Rank/Nationality clues + EVOI, live Clue Balances (with future-clue passthrough), auto-detected promo event countdowns, Keep Best 5 EV, dynamic 20% Refund break-even, and Reshuffle EV.
- **`pjampjam Pro` Default Lineup Reference & Math Upgrades** (`lineupOptimizerMath.ts`, `vegasMath.ts`, `commonSetMath.ts`, `monteCarloMath.ts`, `SettingsModal.tsx`): adds `pjampjam Pro (Floor + Matchups)` as the global default Lineup Reference (configurable in Settings -> Gameplay) combining positional DvP matchups, L5/L10 momentum, starter vs bench minutes reliability, and a safer-floor certainty-equivalent tilt; adds multi-game CV compression (`peakSlateCvFactor`), Set single-game clamping, per-game `-0.05` Monte Carlo teammate correlation, and collapsible "Why weren't other players picked?" omission explanations.
- **Primary-Only Market Credits Helper** (`creditOptimizerMath.ts`, `BargainsTab.tsx`): evaluates `50%` and `100%` Market Credits exclusively on Primary Auctions and Primary Instant Buys (strictly excluding manager-to-manager secondary sales), with live `EUR <-> USD` FX, 14d/45d resale lock disclosure, `-5%` resale fee math, and Best Resale Flip / Best for Lineups / Best 1ST Quests rankings.
- **Instant Account Sync, Green Set Gems, Pro Daily Play & Advent Reminders** (`accountStateScanner.ts`, `dailyChecklistMath.ts`, `DailyPlayHub.tsx`, `App.tsx`, `LineupsTab.tsx`): reads Essence across rarities, green Set Gems pill beside Set Essence, per-rarity XP Reserve and active Card XP Boost Cooldowns, Market Credits, and separate Set/Pro December Advent reminders directly from open Sorare tabs with zero extra API calls; adds Set Squad 1-day slate lock and auto-completes unfillable Daily Pick'ems once valid owned eligible cards are placed.

Changed & Fixed:
- **Edition-Accurate `/compose-team` & Drawer Auto-Fill** (`sorareClient.ts`, `sorareDomParser.ts`, `sorareDetector.ts`, `commonSetMath.ts`): queries live GraphQL `skinEdition` and `cardSet` within Sorare's 500 complexity cap (and raises Set pagination up to 1,500 cards on `gallery_v8`), fixes split-pane picker & `<video>`/`--mask-shape`/`cardsamplepicture` UUID matching + MAIN-world React fiber stamping so Holo (`+10%`), Four Suits (`+15%`), Eclipse/Action Shot (`+20%`), and Legendary (`+30%`) cards select reliably without idling or falling back to `+0%` Standard copies, and aligns edition badge colors to Sorare's live palette.
- **Set Duplicate Keep Strategies & Injured-Star 5E Scrap Protection** (`duplicateAdvisorMath.ts`, `DuplicateAdvisorSection.tsx`, `starRatings.ts`): adds `Smart (2/1) | Keep 1 Best | Boosted (>=+5%) Only` scrap strategies (always keeping at least 1 copy per player), protects Four Suits and all non-standard Set variants unconditionally, holds injured/DNP-tier stars (`Temp 1★` vs high normal L10) out of `5E` scrap traps, and restores Pro Limited duplicate Sell recommendations cleanly.
- **General Polish** (`LineupCardStrip.tsx`, `PortfolioTrackerSection.tsx`, docs): generalizes portfolio terminology across docs and UI, fixes generational suffix thumbnail names (`Carter Jr.`), and hides cosmetic `Usage ↑` badges on bench cards receiving `0%` boost.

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
