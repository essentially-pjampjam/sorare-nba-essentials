# Changelog

All notable changes to pjampjam's Sorare NBA Essentials. Newest first.

## 3.1.10 (2027-01-02)

Added:
- **Website: your running Solo teams and the play-or-wait advice**, with your own login, for your own cards only.

Fixed:
- The play-or-wait advice shows within seconds on a first visit with many cards. Before, it waited up to a minute for Sorare's projections; now they refine it when they arrive.
- Something you open no longer waits for extras that were already in line for the same answer.
- **Building teams is many times faster with a large collection**, with the same teams as before. It could block the website for many seconds.

## 3.1.9 (2027-01-02)

Added:
- **Your Solo teams: expected against real points.** A bar under each card, with a mark at the expected score. A finished player shows how far he is above or below it, the others what is expected of them.
- Point at a card, tab to it or tap it for the details: points with and without the card bonus, and what the team's chance would be had he scored as expected.
- The chance before the first game stands next to the chance now.
- Signed in with Sorare, the panel asks Sorare for your step, lives and running Solo teams. If Sorare does not answer that, it reads them from the open Sorare page, as before.

Changed:
- The expectation of a finished player is Sorare's own number for that game. Before, it moved on to his next game.

Fixed:
- A card in a running Solo team shows its picture even when it is not among the loaded cards.

## 3.1.8 (2027-01-01)

Changed:
- **Website: sign in with Sorare to load cards.** Everyone now uses their own Sorare limit, so visitors no longer wait for each other. Before signing in you see a short start page with an example team.
- Website: when a sign-in has ended, you are back on the start page with the reason.
- **Faster first load**, also in the extension: pack odds load when you open Packs, and team rosters are kept for 10 minutes instead of loading again on every switch between Pro and Set. Your cards load first, and extras such as rosters and game projections come after them.

## 3.1.7 (2027-01-01)

Changed:
- **Next Set bonus** now uses Sorare's official rules from its post of December 30: 1,000 Essence for every 10% of the players, 10 gems from 70%, and extra gems for gems you bought (not used). It also says how many more players bring the next step.
- For a later Set the card says that these were the Divination rules, until Sorare confirms them again.

Fixed:
- The "Before the Set ends" card is gone as soon as Sorare has closed the Set.

## 3.1.6 (2027-01-01)

Added:
- **Before the Set ends** (Set > Collections, only in the last week of a Set): your nearest Collect rewards, which missing players help, the best day for Live Today packs, about how many packs it takes and whether the gems come back. Open Sorare's Collect page once so it can read your missions.
- **Start of the next Set:** what your collection would bring if Sorare repeats its last start bonus, and what carries over. Sorare has not promised it, and the card says so.
- **Scrap helper in the last week:** extra copies of young players and of injured players who return too late are no longer held. One card of every version always stays.

Changed:
- Website: what only the extension can show is now one quiet line at the end of a page instead of a box at the top. Pack advice shows an example for 50 gems and 5,000 Essence there.

Fixed:
- **Change to a new Set, whatever its name:** the tool notices the new Set within about 10 minutes after the old one ends (before: up to 6 hours), builds no teams from cards of the old Set on the first day, and the scrap helper no longer prefers the old Set because it has more cards.

## 3.1.5 (2026-12-31)

Added:
- **Website:** the tool also runs in the browser, without a download, at essentials.pjampjam.com/nba. It has lineups, daily picks, collections, craft, deals and gallery. Sign in with Sorare to load all your cards. What needs an open Sorare page (buttons on Sorare, gem and Essence balances, your running Solo and Squad teams, alerts) is only in the extension.
- **End of a Set:** in its last week one line in Set > Lineups says when the last games are. The date and the name come from Sorare, so it works for every Set.
- **Your Solo teams, live** (Set > Lineups): score, chance to reach the target, points to hope for from each player and one line of advice. While a team runs it compares it with the best new team its cards could make now, and tells you to swap only when that is worth more than saving the life for a later day, with the time of the next game.

Changed:
- Pro lineup suggestions leave out Arena until you switch on "Use Arena". Your choice is kept.
- Settings: tidier layout.
- Daily Picker explains its picks in plain words.
- **Set Gallery:** the scrap helper is on top. Players to scrap, on hold and to keep are separate folds, each player opens with a click, and the settings are folded away.
- **Craft and Deals** are clearly switched off in Set. They no longer jump to Pro.
- **Set teams use Sorare's projection for the exact next game** of each player instead of one for another Game Week. When a star is out but still projected, his teammates count higher.
- **Daily Picker uses Sorare's projection for tonight's exact game** in the fantasy missions, and counts players higher when a star of their team is out but still projected.
- **Play or skip follows your Game days.** It also counts the teams you already entered, leaves their cards out of new suggestions, and knows that your best cards are free again two days later.
- The button on Sorare's Solo page says "Play", "Play 1", "Add 1", "Team set" or "Skip".
- "This week" is now "All days", like Sorare's team picker: each player counts with his next game.
- **Pack buttons** are now a small round "?" at every pack, in the Shop and beside a pack you are about to open. A green dot marks the best pack for the gems you have now, an amber dot the one that is better if you save up.
- **Best now or save up:** with few gems the advice also names the pack that gives more 4★ cards per gem and how many gems are missing. It never tells you to save for a pack that ends within a day.
- Prepared for packs with a start date: they would not count as buyable and would show when they open. Sorare has not used such a date in the NBA shop yet.

Fixed:
- A started Solo team was counted twice ("3 teams are in" with 2).
- **Wrong Solo step for managers who also play Football:** after switching from Football to NBA in the same tab, the advice could use the Football board ("Step 1, add 2 teams" on NBA step 5). Solo, Squad and the end of the Set now only use what Sorare marks as NBA.
- The panel updates as soon as a Sorare Set page shows something new, and the button on Sorare says "checking" while a page is being read.
- **Flickering lights on Sorare's pages:** our boxes no longer blur what is behind them, which made Chrome redraw Sorare's light effects.
- **Security:** a Sorare login is only ever sent to the built-in sign-in server, and CSV exports cannot start a spreadsheet formula.
- **Gallery opened slowly in Set** with many cards, so the first click seemed to do nothing. It now builds 60 cards at a time (1,066 cards: 45 ms instead of 660 ms).
- **Alerts** no longer ask you to swap a player who only misses tonight and is expected back during the Game Week of your lineup.
- The pack advice no longer tells you to save gems for a Set that ends within a week.
- **Pro suggestions left out players who are only out tonight.** A player who is expected back during the next Game Week, and whom Sorare projects for it, now counts as questionable or doubtful instead of out.
- Squad Activity could show "0 / 0 pts, target reached" after a visit to Sorare's Play page.
- **Set Solo and Squad rated the wrong games:** while one Pro Game Week runs, opponents came from the next one. Every player is now rated on the next game he plays, with that game's opponent, rest day and betting line. The play-or-skip advice uses the same games.
- While Sorare's projections are for a later Game Week, players who are out tonight count in full for their teammates.
- A team that played yesterday is now seen as on a back-to-back in the Set tabs.
- Without a login, Solstice cards counted as +15% instead of +25%.
- **Deprecated Sorare API field (`CardPackGroup.cardPacks.onlyForSale`):** removed `... on CardPackGroup { cardPacks { slug } }` from the Set Shop query (`SetSpecialOffers` now reads `SpecialOffers`, `WeeklyDeals`, and `FeaturedMarketSection`), stopping Sorare's deprecation warnings while keeping special-offer pack detection working.
- **Traded players** now count for the team they play for today, not the one printed on their card (Aaron Gordon: Clippers, not Nuggets). This changes games, injuries and matchups in lineups, daily picks and market suggestions. Prices, quests and collections still use the team on the card. Players without a team no longer count as having a game.
- "2 entered lineups could be better" could name lineups and players you never had. Boxes on a page without a known competition are no longer read as lineups, and saved ones are removed.
- The packs under "Playing Today" had no advice button.
- **Daily missions for one game** (for example "Christmas Game Picker: Nuggets @ Warriors") suggested players of all games. They now only show players of the two teams, and say so when that game has started.
- Solo tracker: the card bonus counts during and after a game, and a team counts as started at the exact minute Sorare locks it. Before that it shows until when you can change it.

## 3.1.4 (2026-12-24)

Added:
- **Pack advisor on Sorare's Shop page:** a "Worth it?" button next to the price of each pack ("Best pick" for the recommended one). It shows the chance for good cards, what is special about the pack, the odds per card slot and the best use of your gems or Essence. Packs you already own show "What's inside?" before you open them.
- **Set Collections:** the Collections tab now works in Set too. Your progress, the teams closest to complete, who is missing and which pack fits best.
- **Play or skip today** for Set Solo and Squad, in the builder and on Sorare's Set pages. Solo: how many teams to enter today and how many lives to keep for the next game day. Squad: your captain's call first (a request, not a rule), then a rough chance from your squad's past stages.
- **Cards update by themselves:** after you scrap, craft, open a pack or claim something, the panel loads your new cards about 10 seconds later, at most once every 2 minutes. Scrapped Set cards leave the lists right away.
- **Real scores with and without a teammate** in Who Steps Up and next to suggested players, for example "Without Embiid: median 14 in 6 games (with: 8 in 7)". Suggested players get one word: Star, Starter or Cheap pick.
- **Craft helper with one step at a time,** with the time left to pick, Sorare's own button names and what your clues can do.

Changed:
- **Portfolio rebuilt:** one total, one change line, a clean chart, a profit card that adds up, and the rest folded. New cards no longer look like profit.
- **Settings** in five clear groups, with a question before anything is deleted. Backups include card tags and saved lineups.
- **Gallery:** value first, then your cards, then extra copies and the Vault.
- **Less text everywhere:** the answer comes first, details are folded. Craft, XP Boost, Collections and the Set tabs are much shorter.
- **New look for the Essentials bar** on Sorare, with the number of dailies left on the small logo.
- One odds engine for all of Craft, with clue costs, refund share and draw chances live from Sorare.
- Craft prices count only cards of this season, because a craft gives you one of those.
- Star estimates use Sorare's real limits, one star step per 5 points. Solo step targets come from your board.

Fixed:
- **Scrap helper:** works through the whole list instead of 100 players, no longer misses copies, and says what is left with a "Try the missing ones again" button. It keeps a calm pace on purpose.
- **Lineup helper:** no longer stops at a player Sorare does not offer. It places the others and lists who was skipped.
- **Large collections load completely when you are signed in.** Before, everything after 1,500 Set cards or 500 Pro cards was left out without a word. Without a sign-in only the first 360 Set and 110 Pro cards load, and the Gallery now says so.
- The shuffle advice said "shuffle" too often. The odds now count your own card too: Sorare puts it back in with the others, so each card has 1 in 10 (1 in 5 after a 50/50).
- "Best Clue" suggested clues that do not exist in Sorare NBA (team, conference, age, nationality).
- "Detected on sorare.com: @star": the name is read only from Sorare's own menu.
- Essence at the top could read 600 instead of 6000.
- Cloud Sync downloads and merges before it uploads, so two computers no longer delete each other's tags and lineups. A Sorare outage no longer signs you out.
- Injury alerts work with the panel closed, and the watchlist alert works again.
- Set Solo: teams that share players no longer look safer than they are.
- Players coming back from injury are no longer rated too low.
- No more requests with fields that Sorare is about to remove.

## 3.1.3 (2026-12-23)

Fixed:
- **"Bench" on players who now start:** minutes came from the season average alone, so Nikola Vucevic still counted as a bench player after Goga Bitadze's season-ending injury. Minutes are now half last 3 games, half season average (ESPN box scores of the last 9 days, each finished game loaded once). On 268 games this misses by 4.9 minutes instead of 6.3 for players whose role changed. It feeds the label, the low-minutes penalty and the picker notes.

## 3.1.2 (2026-12-23)

Added:
- **Replacement advisor:** compares your submitted lineups with the Gameweek Plan and says who to swap and why. Only lineups that can still change get advice.
- **Live competition rules:** star caps, entry limits, entry costs and the market fee are read from Sorare every 6 hours, with a notice when something changes.
- **Reward line forecast** per rarity from up to 8 closed Game Weeks and the number of NBA games.
- **Snowglobe advisor and compact craft helper** on Sorare's Essence pages.
- **Buy Advisor targets:** find market upgrades for the plan, a submitted lineup or your own build.
- **Advent Calendar timer** for Set and Pro.
- **Delete cloud data** in Settings > Account.
- Automatic check of the whole extension in a real browser (`npm run test:browser`).

Changed:
- **One design** for the panel and the helpers on Sorare's pages: blue is on, green good, amber attention, red stop. Larger text, full player names, buttons named for screen readers.
- **Private card tags:** the public tag lookup is gone. Accounts are matched by Sorare user id, so a new username keeps its data.
- **Faster:** lineups load first on the first start, new cards are added without a full rescan, and the page script does less work on Sorare.
- **Better odds:** player spread fitted on 890 real games, and 2-game players are no longer valued too low.
- **Essence and XP** update from open Sorare tabs and show one total per gain.
- **Skip Locked** leaves out cards entered for the open Game Week. Cards in a live Game Week stay available for the next one.

Fixed:
- Daily pickers that need stats started empty; started games and locked Game Weeks now drop out by the clock, and days without games say so.
- Injured, inactive and age-ineligible players ranked as top deals.
- XP boost math (+1% per level up to level 10) and wrong cooldown timers.
- The on-page lineup helper could be hidden behind Sorare's lineup window.
- "Matches Submitted" could appear on a lineup that was not submitted.
- If the NBA injury report cannot be loaded, the panel says so instead of showing 0 injuries.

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
