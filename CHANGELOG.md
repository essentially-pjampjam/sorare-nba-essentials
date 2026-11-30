# Changelog

All notable changes to pjampjam's Sorare NBA Essentials. Newest first.

## 3.1.0-exp3 (2026-12-01)

Added & Improved:
- Background Cache Auto-Pruning (`background/index.ts`, `cache.ts`): invokes `pruneExpiredCache()` on extension boot, `chrome.runtime.onInstalled`, and `chrome.runtime.onStartup` so stale expired cache entries never accumulate in `chrome.storage.local`.
- Lazy Rare Modals & Accurate Cache/History Reset Refresh (`App.tsx`, `SettingsModal.tsx`): lazy-loads `SupportModal` and `TierEditorModal` into the Side Panel `<Suspense>` chunk boundary to trim eager startup JS, awaits `onClearCache()` before re-measuring Local Storage usage with a toast status, and passes `onHistoryReset` to clear stale `pageLineups` state cleanly.
- Git & Chrome Web Store Release Hygiene (`.gitattributes`, `package.json`, `INPUT_NEEDED.md`): added `.gitattributes` (`eol=lf` for text/code, binary markers for images/archives), added `npm run zip:cws` (`pack-webstore.mjs --cws`), and updated `INPUT_NEEDED.md` release target text.

## 3.1.0-exp2 (2026-12-01)

Added & Improved:
- Live Lineup Standings & Rank Badges (`lineupScanner.ts`, `ProProgressCard.tsx`, `LineupsTab.tsx`, `App.tsx`): added Apollo fallback extraction for `ranking.rank`, `ranking.projectedRanking`, `ranking.totalScore`, `entriesCount`, and locale-prefixed `/[lang]/nba/lineups` routes; added a clickable header `LIVE #rank • pts` pill jumping to Lineups > Pro > Overview, a Live Standings summary banner with paying-spot count in `ProProgressCard`, and rank/score pills in `Upcoming Lineups & Upgrade Swaps`.
- Portfolio Transparency & Offline Gap Rendering (`sorareClient.ts`, `wrappedHistoryStore.ts`, `portfolioMath.ts`, `PortfolioTrackerSection.tsx`, `types.ts`): added `tradesTruncated` notice in Deals Ledger when `user.trades` hits pagination caps, and added `splitChartSegmentsByGap()` (>36h gap detection) so Live Value charts render subtle dashed bridges across offline snapshot gaps instead of interpolating solid curves.
- Local Storage Inspector, Safe History Reset & OAuth Expiry Alert (`background/index.ts`, `api.ts`, `SettingsModal.tsx`, `App.tsx`): added `GET_STORAGE_USAGE` (`X KB / 10 MB` quota bar with History vs 10m Cache breakdown), 2-step `Reset Local History` in Settings > Data (preserving settings, API keys, tags, watchlist, and rosters), and a dismissible `Sorare session expired` Reconnect banner when OAuth refresh fails.
- Faster Cold Startup & Workspace/CI Hygiene (`App.tsx`, `.gitignore`, `scripts/verify.mjs`): reduced cold-start cache hydration wait from `2500ms` to `800ms`, ignored local scratch images/drafts (`/logo4.png`, `/logo4-oauth-512.png`, `/tweet-drafts.txt`), expanded em-dash checks to `PRIVACY.md` / `DISCLAIMER.md` / `CHROMEWEBSTORE.md`, and added Check 8 (`No unsafe HTML/eval sinks in src/`).

## 3.1.0-exp1 (2026-12-01)

Fixed:
- Bargains & Watchlist Quest Tags (`questOptimizerMath.ts`, `sorareClient.ts`, `alertTrackerMath.ts`, `background/index.ts`, `BargainsTab.tsx`): added `classifyListingQuestLabels()` in `fetchNbaBargains()` so every scanned market listing populates `questLabels` (`Draft 26'`, `26' Conf Finals`, `26' Playoffs`, `26' Non-Playoffs`), activating `+ Non-Playoffs` / `+ Conf Finals` Sniper Watchlist rules, background alerts, and Lineup Buy Quest Synergy chips. Normalized `Non-Playoffs` / `Non Playoffs` matching everywhere.
- Guides, Settings & Store Metadata Accuracy (`GuidesModal.tsx`, `SettingsModal.tsx`, `LineupsTab.tsx`, `public/manifest.json`, `PRIVACY.md`, `README.md`, `CHROMEWEBSTORE.md`, `INPUT_NEEDED.md`): aligned GuidesModal Privacy FAQ with `PRIVACY.md`, fixed Set edition bonuses to `Shiny (+10%) / Holo (+20%)`, replaced stale `Prioritize today` / `(M5)` / `Wrapped` UI references, updated `manifest.json` description to cover all v3.1 tools, and added optional `--cws` key-stripping mode to `scripts/pack-webstore.mjs`.

## 3.0.1-exp21 (2026-12-01)

Fixed:
- Collect Essence Quests Accuracy After Card Sales (`questOptimizerMath.ts`, `sorareDomParser.ts`, `sorareDetector.ts`, `missionScanner.ts`, `background/index.ts`, `CollectionsTab.tsx`): Sorare League Collect quests (`Draft 26'`, `26' Non Playoffs`, `26' Playoffs`, `26' Conference Finals`) retain credit when you sell 1st-owner cards. Added a persistent 1st-owner high-water ledger (`jamassist_quest_first_owner_history_v1`) plus automatic live syncing from Sorare's open Collect modal & Apollo `TasksTrack` (`Synced from Collect`) so counts match Sorare 1:1 and already-collected/sold players are excluded from buy recommendations.
- Non-Existent `"Daily Boost"` Checklist Noise (`dailyChecklistMath.ts`, `missionScanner.ts`, `packAdvisorMath.tsx`, `PackAdvisorCard.tsx`): filtered out non-existent Limited & Set `"Daily Boost"` pseudo-missions from the on-page Dailies mini-bar and stale Pack Advisor copy.
- Faster Limited & Set Essence Sync (`sorareDetector.ts`): added `characterData` DOM watching, `90ms` micro-debounce (`reportEssenceFast`), `focus`/`visibilitychange` checks, a `1500ms` visible-tab Essence watcher, and expanded expanded-sidebar/header selectors so Essence balance changes sync right away.
- Clean Own Gallery & Own Lineups Overlays (`sorareDomParser.ts`, `sorareDetector.ts`): added `isOwnCardsOrLineupsRoute()` to suppress redundant `"✅ OWNED"` / `"✅ 1ST"` overlay pills on your own Gallery and Lineups pages while preserving them on Market, Auctions, Collections, and other managers' clubs.
- Set 16-Star DFS Pool Coverage & Near-Tie Cap Utilization (`lineupOptimizerMath.ts`): prevented duplicate Common copies from crowding out high-star (`>= 3.5★`) anchors inside `generateTopLineups`, widened pool diversity (`targetPoolSize` + top anchors/value-per-star/budget enablers), and added a subtle `0.15`-pt tie-break preferring fuller star-cap use plus under-cap tooltips.

Added & Changed:
- Clear 3-Option Set Game Days (`Only today`, `Today + tomorrow`, `All days (GW)`) for Both Solo & Squad (`commonSetMath.ts`, `LineupsTab.tsx`): replaced confusing duplicate "today" wording with `Only today`, `Today + tomorrow` (gentle `0.96` Solo tie-break), and `All days (GW)` stretching across all upcoming games in the active Game Week slate (`allGamesPerTeam`), with legacy preference migration (`normalizeSetSoloTiming`).
- Minutes Played & Teammate-OUT Usage Redistribution in Pro & Set Lineups (`lineupOptimizerMath.ts`, `commonSetMath.ts`, `LineupsTab.tsx`, `types.ts`): attached ESPN `avgMinutes` onto `GalleryCard` in `annotateSeasonActivity`, added `computeTeamOutUsageBoostMap` (`+5%` 1 OUT star / `+8%` 2+ OUT stars for active rotation teammates in `blended_smart`), tightened CV for `32+ MPG` starters (`-0.04`), widened CV + `0.94x` risk haircut for `<18 MPG` bench roles unless RW projects a surge, and folded `scheduleByTeam` + `avgMinutes` into Set builds.
- Pre-Release UI Polish (`App.tsx`, `ProProgressCard.tsx`, `GalleryTab.tsx`, `LineupsTab.tsx`): temporarily hid Wrapped launcher buttons cleanly ahead of public release.

## 3.0.1-exp20 (2026-11-27)

Fixed:
- Interactive Portfolio Chart Hover Offset & Ambiguous Time Ticks (`PortfolioTrackerSection.tsx`, `portfolioMath.ts`): fixed the horizontal cursor-to-dot offset caused by `viewBox="0 0 320 100"` letterboxing inside wider side-panel containers by measuring exact pixel width via `ResizeObserver` (`1:1` viewBox). Upgraded bottom X-axis labels (`selectSpacedAxisTicks`, `formatTimeAxisTick`) so multi-day `1H` plots show dates (`Nov 24 20h`) and never overlap.
- Persistent Priced Floors & Portfolio History Survival Across Cache Expiry (`background/index.ts`, `wrappedHistoryStore.ts`): `fetchGalleryForLineups()` now carries forward `lowestAskCents` / `floorsCurrency` from previous gallery snapshots and `wrapped_activity_ledger_v1` instead of wiping `0/49 priced` after the 10-minute cache TTL. Clicking **`Sync Portfolio`** now prices missing Pro floors across all owned rarities, automatically records a `Live Value` dot, and hydrates cached P&L/deals immediately on reopen (`cacheOnly: true`).
- Live Sales Query Compatibility (`sorareClient.ts`): replaced the broken `currentUser.tokenOffers(status: ACCEPTED)` argument with paginated `user.trades(sport: [NBA])` (`fetchUserNbaTradeHistory()`), capturing secondary sales, primary buys, auctions won, and P2P swaps even without OAuth.

Added & Changed:
- Click-and-Drag Region Zoom + Top History Brush Scrollbar (`PortfolioTrackerSection.tsx`, `portfolioMath.ts`): added a full-history top minimap brush track (`computeInitialChartViewport` caps dense `1H`/`1D` initial windows to recent activity while letting you drag/resize back in time), click-and-drag region zoom on the main plot with auto-scaled Y-axis, double-click / `Reset Zoom` pill, floating smart hover tooltip (Date + Value + Window Delta), Total Cost vs Net Invested toggle with dashed `Live Floor` reference line, and blurred first-run pre-sync gates.
- **`Sync Portfolio`** & **Account Deals / Wallet Cash Flow** (`PortfolioTrackerSection.tsx`, `sorareClient.ts`, `wrappedHistoryStore.ts`, `types.ts`): renamed `Scan P&L` to **`Sync Portfolio`**, added persistent `AccountDealRecord[]` & OAuth/API-key `currentUser.accountEntries` wallet ledger summary (`Deposited`, `Withdrawn`, `Cash Rewards`, `Fees Paid`, `Net Cash Out`), and added a **`Holdings | Deals`** toggle inside the expandable Ledger.

## 3.0.1-exp19 (2026-11-24)

Added & Changed:
- CS2-Standard Portfolio Charts, Time Buckets & Liquidity Cockpit (`portfolioMath.ts`, `portfolioStore.ts`, `PortfolioTrackerSection.tsx`, `types.ts`):
  - Replaced index-spaced curves with true time-scaled SVG charts (`SvgTimeSeriesChart`) featuring full-area mouse scrubbing, timestamp X-axis ticks, Period Peak / Low labels, ATH drawdown %, and explicit dot granularity controls (`Auto | 1H | 1D | 1W | 1M | 1Y`) across `24H | 7D | 30D | 6M | 1Y | ALL`.
  - Upgraded `portfolioStore.ts` to hourly intraday background snapshot capture (`PORTFOLIO_SNAPSHOT_ALARM_NAME` every 60m) with automatic 72-hour hourly retention and >72h daily closing compaction (`bucketKey`).
  - Added **Liquidity & Health** (`computePortfolioHealth`: Net Cash after 5% Sorare secondary fee, Tradable / Vault Sealed / In-Lineups / 0G Stagnant splits, Top-3 concentration %), expandable sortable **Holdings Ledger** (`P&L | ROI% | Floor | Cost`), and 1-click **CSV Export** (`buildPortfolioHoldingsCsv`).
- Live `USD <-> EUR` Currency Conversion (`portfolioMath.ts`, `sorareClient.ts`, `background/index.ts`, `PortfolioTrackerSection.tsx`, `GalleryTab.tsx`, `DuplicateAdvisorSection.tsx`, `App.tsx`, `types.ts`):
  - Fixed switching `USD <-> EUR` leaving Portfolio, Gallery floor asks, Duplicate sell estimates, and P&L values stuck in the previous currency or blanking out single-currency snapshot curves. Captures Sorare's live `usdCents / eurCents` FX ratio automatically (`getLiveEurToUsdRate()`), stamps `lowestAskCurrency` / `floorsCurrency`, and converts Gallery cards, P&L records, sales, and cross-currency portfolio snapshots seamlessly when toggling currency.
- Sorare NBA Cross-Rarity Lineups Lobby Rules & Toggle (`lineupOptimizerMath.ts`, `LineupsTab.tsx`):
  - Verified live from Sorare NBA GraphQL (`rarityLimits`): added `getSorareNbaLobbyRarityRule()`, `resolveEligibleLineupRarities()`, and `isCardRarityEligible()` across Auto-Build, Recommended Entry, Compare Swaps, Mutual Swaps, Buy Advisor, Combo Swaps, Focus Grade, Budget Lineups, and Multi-Competition Portfolio.
  - **Super Rare** lobbies allow mixing `Super Rare + Unique` (`0-5` each) under **`Lobby Rules`**, while **Limited**, **Rare**, and **Unique** remain strict `5/5` exclusive; added a 3-mode selector (`Lobby Rules | Exclusive Only | All Pro Mix`), automatic syncing with the top-bar rarity selector, and cross-rarity card pills in suggested lineups.

## 3.0.1-exp18 (2026-11-24)

Fixed:
- Set Scrap `"Hide unselected on screen"` Blank-Page & Untick Restore Bug (`sorareDomParser.ts`, `sorareDetector.ts`): fixed `applyHideUnselected()` hiding all gallery cards when 0 selected cards were visible on the active page and failing to un-hide cells on untick because `findScrapCardCell()` skipped `0x0` hidden nodes. Now restores strictly via `[data-jamassist-scrap-hidden]` first, restricts selection matching to `main`, and refuses to hide unselected cards unless at least 1 selected and 1 unselected card exist on screen (`shouldHideUnselectedScrapCards`).

Added & Changed:
- All-Rarity Portfolio & Historical Account P&L Cockpit (`portfolioMath.ts`, `portfolioStore.ts`, `sorareClient.ts`, `background/index.ts`, `PortfolioTrackerSection.tsx`, `types.ts`, `api.ts`):
  - Added **All Pro** portfolio aggregation alongside per-rarity views (`Limited`, `Rare`, `Super Rare`, `Unique`) with a **Pro Rarity Mix** allocation bar & floor percentage share.
  - Added atomic multi-rarity + `"all"` snapshot recording (`recordGalleryPortfolioSnapshots`), extended ranges (`7D / 30D / 6M / 1Y / All`), smooth SVG gradient charts, and a **`Live Value` / `Account History`** chart mode showing cumulative acquisition cost back to `User.createdAt` ("Member since...") anchored to Today's live floor.
  - Added **Realized Sales** (via OAuth sales ledger), **Top Gainers vs Biggest Drops** (click to inspect player price history), **Acquisition Mix** chips, `unpricedCostCount` badges, and an explicit historical P&L accuracy disclaimer (bundles, swaps, ETH/SOL rate swings, marketplace fees, $0 crafts/rewards, and ask-based floors).

## 3.0.1-exp17 (2026-11-24)

Fixed:
- Set Scrap Essence Payout Calibration & Live Sync (`duplicateAdvisorMath.ts`, `DuplicateAdvisorSection.tsx`, `sorareDetector.ts`, `sorareDomParser.ts`, `background/index.ts`): replaced the outdated flat star fallback (`5★=500`, `4★=240`, `2★=45`) and wrong `1.5x/2x` edition multipliers with Sorare Set NBA's live-verified `gameplayTier` x edition payout curve (`DNP=5`, `DNP_PLUS=10`, `ROSTER=20`, `ROSTER_PLUS=65`, `IMPACT=200`, `IMPACT_PLUS=630`, `STAR=2,000`, `STAR_PLUS=4,500`, `GOAT=10,000`; `Shiny=1.25x`, `Holo=1.50x`, `Legendary=2.0x` rounded cleanly to Sorare's live `5`/`10` steps). Added `buildLiveTierScrapMap()` so scanning 1 live card calibrates un-scanned peers in the same tier+edition, wired `chrome.storage.onChanged` in `DuplicateAdvisorSection` for instant live updates while Sorare is open, synced live scanned totals in `#jamassist-scrap-hud`, added passive selection-mode DOM scanning, and raised max scannable Essence cap from `10,000` to `25,000`.

## 3.0.1-exp16 (2026-11-24)

Fixed:
- Set Scrap Cards #2+ Selection Skipping (`sorareDomParser.ts`, `sorareDetector.ts`, `background/index.ts`): fixed `isInsideScrapConfirmBar()` walking out of Card #2+'s cell into Sorare's shared column wrapper (`DIV.fGUrEP`) containing the sibling bottom sticky bar (`iconX` + `"Scrap"`), which falsely marked every remaining card's numeric footer button as forbidden. Added `shouldTreatAncestorAsScrapConfirmBar()` (stops at multi-card grids and never flags card-containing wrappers) and `isScrapFooterEssenceButtonText()`, fixed `findScrapCardCell()` jumping to the full grid row when starting from stamped `[data-jamassist-card-slug]` cells, awaited `STAMP_SCRAP_GALLERY_CELLS` in `pollSelect()` with `__reactFiber$` priority + 14-hop walk + `--mask-foil` Shiny backup guard, separated `clickFailures` from search polling attempts, and verified post-click selection state on Cards #2+.

## 3.0.1-exp15 (2026-11-24)

Fixed:
- Critical Set Scrap Bottom-Bar Safety & Live-DOM Selector (`background/index.ts`, `sorareDomParser.ts`, `sorareDetector.ts`): removed `tryEnterScrapSelectionMode()` so automation NEVER clicks outside a card cell or any button labeled `"Scrap"` (matching Sorare's live sticky bottom-middle bar pairing `"Scrap"` with `svg[data-icon="iconX"]`). Hardened `isScrapConfirmationButtonText()` to block bare `"Scrap"`, added `isForbiddenScrapClickTarget()` fail-closed checks on every automated click, matched Sorare's live top-right hover icon button (`<svg viewBox="0 0 17 16">`) and post-first-select numeric Essence footer buttons (`<svg viewBox="0 0 27 36">` / `.fullWidth`), excluded `<video>` Holo cells, recognized `.withGlow.active` / `Undo (N)` selected state, and added `STAMP_SCRAP_GALLERY_CELLS` MAIN-world React Fiber card-slug/edition/sealed stamper so selection mode never loses track of exact duplicate slugs after `<a href>` is removed.
- Wrapped Active-Player MVP / Favorite Filter & WIP Gating (`wrappedMath.ts`, `WrappedModal.tsx`, `App.tsx`): excluded sealed and 0-game-this-season cards (e.g. inactive cards carrying stale last-season L10s) from `mvpCard`, `favoritePlayer`, and `wildcardPlayer` whenever active unsealed cards exist; gated Sorare NBA Wrapped strictly to `-exp` WIP builds (`isExperimentalBuild`) so public releases only expose it once finalized.

Added & Changed:
- Best Craft by Rarity & Decluttered Calm Wrapped Pacing (`wrappedMath.ts`, `WrappedModal.tsx`, `index.css`): added `bestCraftByRarity` tracking (`Limited`, `Rare`, `Super Rare`, `Unique`) in **Market & Crafts**, calmed the Spotify-style teaser curtain to `4.8s` with a smooth countdown bar + `11s` calm reading window in `Play` mode, softened slide fade/stagger curves (`520ms-640ms`), and decluttered the header/footer chrome inside `WrappedModal`.

## 3.0.1-exp14 (2026-11-24)

Fixed:
- Set Scrap Auto-Select Hover + Big Per-Card Buttons + Auto-Resume (`sorareDomParser.ts`, `sorareDetector.ts`): fixed `findScrapCardCell()` breaking early on `.jamassist-card-tag-btn` so Sorare's hover button and big per-card select buttons rendered below each card now live inside the matched single-card cell; upgraded hover dispatch to real `PointerEvent` + `MouseEvent` coordinates; added explicit `isScrapConfirmationButtonText()` and `isInsideScrapConfirmBar()` hard safety guards so Sorare's bottom-middle confirmation `Scrap` button is NEVER clicked; and added an automatic Step-1 unlock watcher (`MutationObserver` + poll) so if the first card requires a real mouse hover click, the HUD highlights it and automatically resumes clicking the big per-card buttons below every remaining target card as soon as you pick 1 card.
- Removed `"Vice City Edition"` text everywhere in Sorare NBA Wrapped (`wrappedMath.ts`, `WrappedModal.tsx`, `wrappedShareCard.ts`): preserved the 2026 neon magenta/pink visual aesthetic cleanly under a simple `2026 WRAPPED` badge.

Added:
- Persistent Wrapped Account Activity Ledger (`wrappedHistoryStore.ts`, `sorareClient.ts`, `missionScanner.ts`, `background/index.ts`, `types.ts`, `api.ts`): saves account activity locally in `chrome.storage.local` (`wrapped_activity_ledger_v1`) so Wrapped never has to re-research old history. Incrementally syncs Pro card acquisition history (purchases, crafts, rewards, trades) + authenticated outgoing sales (OAuth/API key), and passively accumulates period-specific Essence earned deltas, per-card XP training baselines, Set Squad `#1` & carried-stage records, Set Solo highest cleared `CareerStep` levels, and user-confirmed Set card scraps.
- Rich Wrapped Story Deck & Spotify-Wrapped Teaser Reveals (`wrappedMath.ts`, `WrappedModal.tsx`, `wrappedShareCard.ts`, `index.css`): expanded Wrapped to include Essence Earned, Rarity & Set Edition Breakdown, Training Room (Most XP Drained into 1 player, Most Boosted Card, Total XP & Sealed Vault), Market & Crafts (Biggest Sale, Biggest Purchase, Best Craft, Auction Steal), Franchise & Wildcard (Favorite Team collected this season, Favorite Player, low-star Wildcard sleeper), and Common / Set Arcade (Scrapped cards, Squad `#1` & stages carried, Biggest Solo level, Best Common pull with exact pack pull odds). Added directional slide transitions, 1.15s interactive teaser curtains announcing what is coming next (`Tap to reveal now`), staggered compositor-only reveals with hero metric count-up, and an accessible `Play` / `Pause` story mode (plus hold-to-pause and full `prefers-reduced-motion` support).

## 3.0.1-exp13 (2026-11-24)

Fixed:
- OAuth 429 Token Exchange Hardening & OAuth Bearer Acceleration (`cloudflare-worker/src/index.ts`, `cloudSyncClient.ts`, `sorareClient.ts`, `background/index.ts`, `constants.ts`): added automatic single 429 retry with `Retry-After` handling + clean `User-Agent` and proper HTTP `429` passthrough (instead of opaque `401`) on `/api/auth/oauth/exchange`, added authenticated `/api/auth/oauth/refresh` proxy (storing zero Sorare tokens in D1), deduplicated concurrent sign-in clicks, sealed Sorare OAuth tokens locally via WebCrypto AES-GCM, and wired an automatic **OAuth Mode** (`36 req/min`, `5,000` complexity, 50-card gallery pages & Set pack odds) with seamless `401` refresh/fallback when no personal API key is configured.
- Set Duplicate Scrap Auto-Select / Select Next (`sorareDomParser.ts`, `sorareDetector.ts`, `background/index.ts`): fixed scrap helper opening individual card detail views instead of selecting cards in the gallery. Now stays strictly in the Set Common gallery (strips `?card=`), walks up to the bounded single-card grid cell, hovers to reveal and clicks ONLY verified per-card `"Select to scrap"` / checkbox / menu controls, waits after the 1st pick for Sorare's multi-select UI to appear on remaining cards, and never clicks `<a href>` card links or final Scrap confirmation buttons.
- Daily Play Multi-Theme Picker Detection & Sharpshooter 3PM (`dailyPicksMath.ts`, `externalDataClient.ts`, `missionScanner.ts`, `DailyPlayHub.tsx`, `types.ts`): fixed `"Sharpshooter Picker"` (`3+ three-pointers`) silently falling back to L10+7 Daily Picker suggestions. Now reads structured `DecisivePlayerPickerTask.decisiveActions` / `statTarget` / `overperformBy` from Sorare's Apollo cache, pulls all remaining ESPN `byathlete` offensive stats (`3PM`, `3PA`, `3P%`, `FTM`, `FT%`, `FGM`, `FG%`, `TOV`) from the same single request (`espn_player_season_stats_v3`), supports 13+ picker themes (`3PM`, `REB`, `AST`, `PTS`, `STL`, `BLK`, `STL+BLK` stocks, `PRA`, `FTM`, `FGM`, `DD`, `TD`, fantasy score thresholds, and `L10+7`), and surfaces a live rule badge (`3+ 3PM`, `5+ REB`, etc.).
- Calibrated Pro Monte Carlo Reference (`monteCarloMath.ts`, `LineupsTab.tsx`): fixed GTD/Doubtful double-discounting and multi-game peak inflation via `calibrateSingleGameMeanForPeakMc`, added `med` (`p50`) alongside `p10/p90/p95`, and clearly labeled it `MC 2k Ref` (display-only stress test).

Changed & Added:
- Common / Set Lineups Rework (`LineupsTab.tsx`, `commonSetMath.ts`, `StatusStrip.tsx`): made `StatusStrip` mode-aware (Daily reset 07:00 UTC + slate games + Common count in Set mode instead of Pro GW clutter); upgraded Set Solo & Squad builder with live daily slate status bar, Projection Source & Strategy (`Max Proj / Safe / Ceiling`), Set collection filter pills, Solo team count pills (`1-4`) & Stage Target selector (`150-290`), `Skip OUT / Skip GTD / Unique players` toggles, visual `LineupCardStrip` (with edition & `TODAY`/`TMRW` badges, no bogus `MVP`/`C`), `LineupRangeBar`, 3-column odds strip, Save Set Preset, unweighted `Apply`, per-slot `Lock / Exclude` breakdown, and updated live 16★ Solo & Squad guide copy.
- Sorare NBA Wrapped Overhaul (`wrappedMath.ts`, `WrappedModal.tsx`, `wrappedShareCard.ts`): extended Year-End window through Jan 5 (`Nov 15 - Jan 5`) with previous-season wrap + new-season `Sneak Peek` card; added `Regular Season` Year-over-Year comparison; added post-Finals Champion + Favorite Team (profile or most-collected) + 30-team NBA Rivalry verdict slide across 6 emotional outcomes (36+ curated multi-year quotes); added Spotify-Wrapped-inspired Manager Personas, eras, slogans, singular/plural grammar (`1 GW`), and predetermined annual palettes keeping 2026 `Vice City Neon` Pink.

## 3.0.1-exp12 (2026-11-24)

Fixed:
- OAuth Encrypted JWT Load Bug (`cloudSyncClient.ts`, `background/index.ts`, `SettingsModal.tsx`): `saveCloudJwt()` stores the session JWT as a WebCrypto AES-GCM `EncryptedSecret` object (`{ v, iv, ct }`), while `loadCloudJwt()` previously aborted on `if (typeof raw !== "string")` before calling `isEncryptedSecret(raw)`, immediately throwing `"Not authenticated. Sign in with Sorare first."` right after OAuth login completed. Reordered `loadCloudJwt()`, pulled/merged cloud state before saving `cloudSyncUsername`, switched `syncCloudFullStateNow()` onto `saveSettings(..., { skipCloudSync: true })`, added 401 session cleanup & clear Settings error reset, and added `cloudSyncClient.test.ts`.

Added:
- M4 Set Duplicate Scrap Advisor & Safe Semi-Auto Selector (`duplicateAdvisorMath.ts`, `DuplicateAdvisorSection.tsx`, `sorareDomParser.ts`, `sorareDetector.ts`, `background/index.ts`, `routes.ts`):
  - Edition-aware protective caps that never suggest scrapping Holo or Legendary copies, keep protective Shiny thresholds, and toggle `"Cap good cards at 2"` vs bench keep `1`.
  - Live per-card scrap Essence reader on Sorare's Set scrap page (`jamassist_scrap_essence_cache_v1`) with clearly labeled `est.` fallback when uncached.
  - Safe semi-auto **Auto-Select to Scrap** HUD (`#jamassist-scrap-hud`) with **Auto-Select All**, **Select Next**, **Stop (Esc)**, `"Hide unselected on screen"`, and verified Standard-only filtering (skips Shiny/Holo/Legendary, `IN LINEUP`, `SEALED`, and `<= 20E` injured traps) while **never** clicking Sorare's final `Scrap` confirmation button.
- Lineups Auto-Apply Helper (`sorareDetector.ts`): upgraded `#jamassist-lineup-hud` with **Auto-Fill All** + **Stop** stepper to search and highlight/pick each planned card sequentially without ever clicking final submit confirmation.
- 2,000-Sample Peak-Game Monte Carlo Simulator (`monteCarloMath.ts`, `LineupsTab.tsx`): deterministic seeded simulator modeling `max(G_1..G_k)` multi-game peak rules, log-normal variance, teammate correlation, and GTD/OUT DNP risk to display `p10/p50/p90/p95` plus Reward & Cash odds on Pro lineups.
- Release Prep (`PRIVACY.md`, `CHROMEWEBSTORE.md`, `README.md`, `scripts/verify.mjs`): updated permissions (`identity`), OAuth/Worker disclosures, and `v3.1.0` store listing checklist.

## 3.0.1-exp11 (2026-11-24)

Added:
- Top-Left Header Sorare Sign-In / Synced Button (`App.tsx`, `SettingsModal.tsx`): added a compact 1-click **Sign in** button immediately next to `@username` in the top-left of the Side Panel header that launches Sorare OAuth and flips to an emerald **Synced** pill opening **Settings -> Account** on click.

Changed:
- Anonymous Worker Subdomain (`constants.ts`, `background/index.ts`, `SettingsModal.tsx`): moved the hosted M5 Cloud Sync Worker endpoint to `https://sorare-nba-essentials-tags.pps-essentials.workers.dev` and automatically migrate any legacy `sorare-nba-essentials-tags.*.workers.dev` URLs stored locally.

## 3.0.1-exp10 (2026-11-24)

Added:
- Live M5 Cloudflare Worker & Zero-Setup 1-Click Sorare Login (`wrangler.toml`, `constants.ts`, `background/index.ts`, `SettingsModal.tsx`): deployed `https://sorare-nba-essentials-tags.pps-essentials.workers.dev` backed by D1 `sorare-essentials-tags` and baked it in as the built-in default so clicking **Sign in with Sorare** works immediately without typing or pasting a URL (with custom Worker URL & bio fallback neatly inside `Advanced`).
- `?card=` Drawer Detail Tagging (`sorareDetector.ts`): `injectCardDetailTagControl()` now resolves `?card=<slug>` drawer URLs (e.g. `/nba/my-cards/cards/limited?card=...`) as well as `/nba/cards/<slug>` and scopes `List my Card` detection to open card dialogs first.

Fixed:
- Smooth Hover Pill Corners (`sorareDomParser.ts`, `sorareDetector.ts`): kept a uniform `border-radius: 10px` at rest and on hover so card overlay corners never snap or look jagged when wrapping downward.
- Stuck Top-Left Orphan Badge & Route Hygiene (`sorareDetector.ts`): clears stale card overlays on pathname changes and rejects oversized non-card containers when attaching grid wrappers.
- Sharp Logo Edges (`App.tsx`, `SettingsModal.tsx`, `LoadingStage.tsx`, `sorareDetector.ts`): removed rounded corner clipping around the extension logo badge so every edge renders crisp.

## 3.0.1-exp9 (2026-11-24)

Fixed:
- Restored Sorare Floating Dock Anchor, Dailies checklist, and all on-page card overlays/tags (`sorareDetector.ts`, `sorareDomParser.ts`): `3.0.1-exp8` accidentally imported `cardTagsMath.ts` (shared with sidepanel chunks), causing Rollup to emit an ESM `import` at line 1 of `dist/content/sorareDetector.js` that Chrome rejects for classic content scripts. Inlined `isValidContentCardSlug` in `sorareDomParser.ts` and added an automated `dist/content/sorareDetector.js` classic-script invariant check to `scripts/verify.mjs`.

## 3.0.1-exp8 (2026-11-24)

Added:
- M5 Official Sorare OAuth2 & Cross-Device Cloud Sync (`manifest.json`, `cloudSyncClient.ts`, `cloudflare-worker/`, `background/index.ts`, `SettingsModal.tsx`): added `"identity"` permission and 1-click **"Sign in with Sorare"** via `chrome.identity.launchWebAuthFlow` + `/api/auth/oauth/exchange`, plus debounced `GET / PUT /api/state` sync across devices for card tags, non-secret UI preferences, saved rosters, and Wrapped Pro progress history (keeping personal API keys strictly local).
- Card Detail Tag Button (`sorareDetector.ts`): injects a synced interactive tag pill immediately left of Sorare's `List my Card` button on `/nba/cards/<slug>` pages with the matching frosted menu.
- Stale `RW 0` Active-Form & Cap-Saver Notes (`lineupOptimizerMath.ts`, `LineupsTab.tsx`): when Sorare/RotoWire still shows `0` while ESPN is not `OUT` and recent `L5 > 0` (e.g., returning starters like Sam Merrill), Smart Consensus applies a cautious 35%-discounted L5/L10 blend with an amber **`RW 0 · Active L5?`** warning pill plus subtle **`Cap-Saver`** tags for low-star value starters.

Changed & Fixed:
- Wrap-Downward Hover Card Overlays (`sorareDetector.ts`): removed shrinking hover scale so truncated overlay pills never get smaller; hover expands smoothly downward in wrapped lines cleanly clear of right-side Sorare buttons and `OUT`/`GTD` badges.
- Bottom-Right Card Tile Tags & Zero-Flicker In-Place Sync (`sorareDetector.ts`): moved gallery tile tag buttons to **bottom-right** and updated tag edits in-place via `syncRenderedCardTagsInPlace()` without tearing down or refreshing untouched card overlays.

## 3.0.1-exp7 (2026-11-24)

Fixed:
- Individual Card Tagging & Sync (`sorareDomParser.ts`, `sorareDetector.ts`, `cardTagsMath.ts`, `settingsMerge.ts`, `background/index.ts`): fixed `/nba/my-cards/cards/<rarity>?card=<slug>` parsing so `?card=` is extracted before `/cards/<rarity>` (stopping every card from sharing `"limited"` as its slug), scrubbed legacy bare rarity keywords from saved `cardTags`, added `[data-card-slug]` / unique owned `(playerSlug, rarity)` fallback, and aligned the on-page tag button & popover to the exact Gallery `Keep / Sell / Core / Trade / Clear Tag` color palette inside the frosted obsidian overlay frame.
- Header Top-Bar Dock Spacing (`sorareDomParser.ts`, `sorareDetector.ts`): replaced the fixed right offset heuristic with `computeTopBarDockPlacement`, scanning visible header/nav/cart/notifications/wallet/profile controls and anchoring the quick launcher in the open horizontal gap to the left of Sorare's shopping cart with explicit spacing on both sides and post-hydration re-measurement.
- Gallery Star Placement & Hover Overlay Scaling (`GalleryTab.tsx`, `sorareDomParser.ts`, `sorareDetector.ts`): moved `StarRatingBadge` to the **left** of the player portrait icon in Gallery rows (`leftBadge`), kept `.jamassist-card-overlay-pill` strictly single-line (`white-space: nowrap`) to eliminate 2-line hover flicker, and smoothly scaled overflowing overlay pills inside a safe right-gutter zone so they never slide under Sorare's right-side hover buttons or `OUT`/`GTD` badges.

Changed:
- Electric Wrapped Button & Poster Modal Redesign (`App.tsx`, `index.css`, `WrappedModal.tsx`): widened the top-bar **`Wrapped`** button with an unmistakable electric fuchsia-purple-magenta gradient (removing the muddy gold tint) and redesigned **`WrappedModal`** with a cohesive dark editorial poster aesthetic, native `closedby="any"` light dismiss, arrow-key slide navigation, live Reward Hit Rate bar, MVP player & core portraits, achievement stat pills, and a trading-card summary recap.

## 3.0.1-exp6 (2026-11-24)

Added:
- Live Sorare XP & Cooldown Accuracy (`sorareClient.ts`, `cardStateScanner.ts`, `energyBoostMath.ts`, `sorareDetector.ts`, `EnergyBoostAdvisorCard.tsx`): fetches real card `xp`, `xpNeededForCurrentGrade`, and `xpNeededForNextGrade` from Sorare GraphQL, applies Sorare's real progressive XP schedule (`200, 400, 600, 1000, 1400...`), detects `XP RESERVE` from Sorare's sidebar/card pages plus active card boost cooldowns (`6d 21h`) with persistent cooldown overrides, renames the advisor to **XP Reserve & Level-Up Boost Advisor**, and adds a 1-click **`Boost Mode`** shortcut (`?selectionMode=boost`).
- Popover Tag Menus & Hover-Expanding Overlays (`GalleryTab.tsx`, `sorareDetector.ts`): replaced click-cycling on card tags with clean popover tag menus (`Keep`, `Sell`, `Core`, `Trade`, `Clear`) in both the Side Panel and `sorare.com`, fixed `/nba/my-cards` card slug matching (`IMG` fallback + `/cards/` path support), and made truncated card overlays smoothly expand on hover.
- Top-Bar Dock Anchor & Sidebar-Aware Bottom-Left Default (`sorareDetector.ts`, `SettingsModal.tsx`, `settingsMerge.ts`): set **`Bot L`** (`bottom_left`) as the default dock anchor positioned safely past Sorare's left sidebar (`--jam-left-offset`) and added **`Header`** (`top_bar`) docking cleanly left of Sorare's top-right shopping cart button.

Changed & Fixed:
- Golden Borderless Tiered Stars & Gallery Left Placement (`StarRatingBadge.tsx`, `PlayerCardRow.tsx`, `GalleryTab.tsx`, `SettingsModal.tsx`, `index.css`): unified all star ratings to pure gold across rarities, removed dark chip backgrounds/borders in `Vertical` and `Constellation` modes, shaped `5★` as a true 5-point pentagon star cluster with progressive golden glow, moved stars to the left side beside portraits in Gallery (kept top-right on Lineup strips), added a live `1★..5★` preview strip and vivid theme palette cards in Settings, and aligned the top-bar **`Wrapped`** button + **`WrappedModal`** bar cleanly.

## 3.0.1-exp5 (2026-11-24)

Added:
- Tiered Star Rating Visuals (`StarRatingBadge.tsx`, `LineupCardStrip.tsx`, `PlayerCardRow.tsx`, `SettingsModal.tsx`): locked star display at top-right of cards with `Vertical Stars` (default top-down column), `Constellation` (triangle / 2x2 / star cluster), `Number + ★`, `Stars + Num`, and `Number Only` styles plus progressive tier glow up to supercharged `5★` gold.
- Energy Auto-Detect & Filter (`EnergyBoostAdvisorCard.tsx`, `sorareDetector.ts`, `background/index.ts`): fixed `loadSettings()` dropping synced `walletBalance.energyAmount`, broadened sidebar Energy detection, and added `All | Fits My Energy | Save For` filter tabs with `Need +X E` notes.
- 6-Anchor Floating Dock & Card Overlay Controls (`sorareDetector.ts`, `SettingsModal.tsx`): added `launcherPosition` (defaults to centered bottom dock with auto-flipping Dailies popover) and `showCardOverlays` toggle, plus an interactive Pro `Tag` cycle button on your own Sorare gallery tiles.
- 4-Tab Settings Facelift (`SettingsModal.tsx`): reorganized Settings into `Appearance`, `Gameplay`, `Account`, and `Data` tabs with visual theme palette cards and live Star/Dock previews.
- Top-Bar `Wrapped` Button & Seasonal Auto-Mode (`App.tsx`, `WrappedModal.tsx`, `wrappedMath.ts`): added a subtle shimmering `Wrapped` button to the right of the tab bar with automatic seasonal mode selection (`detectDefaultWrappedMode`).

Changed & Fixed:
- Updated all extension icons (`public/logo.png`, `public/icons/icon16..128.png`) to the new `logo4.png` emblem.
- Fixed card overlay hover blur on Sorare by attaching overlays to non-scaled outer grid wrappers, separated `OVERLAY_LOOKUP_KEY` by rarity & `byCardSlug`, and auto-pruned stale `cardTags` after full Pro gallery scans.

## 3.0.1-exp4 (2026-11-24)

Added:
- Permanent Extension ID (`manifest.json`): pinned a 2048-bit RSA `"key"` so the unpacked extension keeps deterministic ID `kpgngipecnhalbfnjaeikloekcmnnlle` for Sorare OAuth (`https://kpgngipecnhalbfnjaeikloekcmnnlle.chromiumapp.org/sorare-callback`).
- Overview & Live swap policy & synced model controls (`lineupOptimizerMath.ts`, `LineupsTab.tsx`): added `Bench Only | All Cards` swap pool toggle (defaults to `Bench Only` so cards locked in your other submitted lineups aren't recommended), added `findMutualCrossLineupSwaps` (`>= +2.5 net pts` legal 2-way trades), and added a synced `Ref:` projection selector in `Overview & Live`.

Changed:
- Gallery card tagging (`GalleryTab.tsx`, `PlayerCardRow.tsx`, `cardTagsMath.ts`): restricted card tagging & filter chips to **Pro** mode (Common Set cards are non-tradable) and displayed the active tag as a high-contrast pill straddling the bottom edge of the player portrait.
- `Overview & Live` strip score parity (`LineupsTab.tsx`): `LineupCardStrip` now shows each card's evaluated effective score under the active `Ref:` model (`evaluatedEffectiveBySlug`) matching lineup totals and swap deltas.
- Calibrated `blended_smart` weights (`lineupOptimizerMath.ts`): shifted Smart Consensus weights to `0.55` RotoWire / `0.25` L5 / `0.20` L10.

## 3.0.1-exp3 (2026-11-24)

Fixed:
- Gallery Tag & Settings persistence (`settingsMerge.ts`, `background/index.ts`): fixed `saveSettings()` omitting `cardTags`, `savedRosters`, `cloudSyncWorkerUrl`, `cloudSyncUsername`, `dismissedUpdateVersion`, and `energyBalance` (fixing the 1-frame Gallery `Tag` open/close bug), backed by a full round-trip unit test.
- RotoWire `0.0` DNP protection (`lineupOptimizerMath.ts`, `LineupsTab.tsx`): respects explicit `0` Sorare / RotoWire projections in `blended_smart` and `sorare_projected` when a player's team has games in the slate instead of falling back to L5/L10, and labels them `RW Proj 0 (DNP)`.
- Over-cap & 2-Step Cap-Reallocation Swaps (`lineupOptimizerMath.ts`, `LineupsTab.tsx`): stops emitting illegal standalone `+0.5★` over-cap upgrades and instead groups dependent cap-freeing downgrades + upgrades into explicit `2-Step Cap Swap` cards (`1. Free cap -> 2. Upgrade`).
- Dailies popover dedupe & Set Hot Streak detection (`missionScanner.ts`, `dailyChecklistMath.ts`): filters settled/expired pickers by `endDate`, deduplicates same-title pickers, suppresses redundant `"Play the Daily Picker"` mission rows (using completion as backup `autoDone`), and detects Set Hot Streak lineups across Apollo cache & `/series/<id>/lineups` DOM.

## 3.0.1-exp2 (2026-11-23)

Fixed:
- Energy & Level-Up Boost Advisor (`energyBoostMath.ts`, `EnergyBoostAdvisorCard.tsx`): fixed `inferEntryFormatAndScope` so synced Pro In-Season / Classic lineups whose name includes `"Arena"` keep their Pro `seasonScope` and Cash EV instead of being misclassified as `"arena"`; added explicit `est.` cost curve labeling, debounced Energy budget storage writes, and defaulted `<details id="sec-energy">` collapsed.
- Error Boundary (`ChunkErrorBoundary.tsx`): distinguishes real runtime UI crashes (showing error details + `Try Again` reset) from stale lazy-chunk rebuild errors (`Extension build updated`).
- Cloud Tag Sync security (`background/index.ts`): automatically clears the encrypted Cloud JWT session and linked username whenever `cloudSyncWorkerUrl` changes.
- Privacy disclosure (`PRIVACY.md`): updated for V3 to document the read-only daily GitHub Releases update check and optional opt-in Cloudflare Worker tag sync.

Changed:
- Workflow automation (`package.json`, `vite.config.ts`, `scripts/verify.mjs`, `scripts/bump-version.mjs`, `.githooks/`, `.github/workflows/ci.yml`): added `npm run verify`, `npm run verify:all`, `npm run bump`, Vitest `isolate: false` speedup, fixed Node `DEP0190` in `verify.mjs`, and added Git hooks + GitHub Actions CI & tag-triggered ZIP release workflow.

## 3.0.1-exp1 (2026-11-23)

Added:
- Energy & Level-Up Boost Advisor (`src/calculators/energyBoostMath.ts`, `src/sidepanel/components/EnergyBoostAdvisorCard.tsx`, `LineupsTab.tsx`): models Sorare NBA card level progression (`grade` 0..20, `+0.5%` scoring power per level) and the convex Energy cost curve across levels 0->20 (`+1 Lvl`, `+3 Lvls`, `+5 Lvls`, `Milestone`, `Max in Budget`), calculating each rostered starter's Energy cost, projected points added (`+Delta pts`), cutoff impact (`+Delta Reward %`, `+Delta Cash %`, `+Delta Podium %`), expected payout gain (`+$ EV`, `+Essence EV`, efficiency per 100 Energy), recommendation verdict (`High Impact`, `Solid Boost`, `Low ROI`, `Save Energy`, `Max Lv 20`), and a greedy optimal Energy budget allocation plan across your Open and Auto-Built lineups.
- Persistent Available Energy budget input in `Lineups -> Upgrades & Schedule` (`UserSettings.energyBalance`) with quick presets (`150 E`, `300 E`, `500 E`, `1000 E`) and optional `sorare.com` DOM Energy balance sync.

Fixed:
- Resilient dynamic-import chunk reload recovery (`src/sidepanel/main.tsx`, `src/sidepanel/components/ChunkErrorBoundary.tsx`, `App.tsx`): catches `vite:preloadError` and lazy-loaded tab/modal chunk mismatches after an unpacked rebuild and reloads cleanly.

## 3.0.0 (2026-11-23)

Major public release consolidating the entire v3 redesign, portfolio & wrapped suite, on-page Dailies & Lineup Helper overhaul, and optional cloud card tagging.

Added:
- Portfolio Value Tracker, P&L & Price History Charts (`PortfolioTrackerSection.tsx`, `portfolioMath.ts`, `sorareClient.ts`): Skinledger-style daily local floor snapshots with Day / Week / Month charts, Sorare GraphQL ownership/purchase history P&L (Biggest Spend, Best Auction Won, Best Trade, and Exclude current-season mints toggle), plus per-player recent market sale charts.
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
