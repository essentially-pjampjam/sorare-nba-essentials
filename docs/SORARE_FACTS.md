# Sorare NBA Facts Register

Every Sorare rule the extension depends on, with **where** and **when** it was checked.
Sorare's official help pages lag the live game (the Competition Overview article still lists
Sorare 26 competitions such as Daily Pickup), so the **live sorare.com UI is the source of truth**.
Re-check anything marked `NEEDS CONFIRMATION` or older than one season before relying on it.

Status legend: `LIVE-VERIFIED` (seen on sorare.com) · `OFFICIAL DOC` (Sorare help/blog) ·
`THIRD-PARTY` (guides/tools) · `NEEDS CONFIRMATION` · `OUTDATED IN CODE` (code disagrees with live).

## Routes (checked 2026-11-19, signed-in Chrome)

| Route | Result | Status |
|---|---|---|
| `/nba/arena` | "Page not found" | LIVE-VERIFIED 404 - never emit |
| `/nba/set` | "Page not found" | LIVE-VERIFIED 404 - never emit |
| `/nba/lineups/arena/ongoing` | Locked **LIVE** lineups only (not editable) | LIVE-VERIFIED |
| `/nba/lineups/arena/<fixtureSlug>` e.g. `nba-21-23-nov-2026` | Open (editable) lineups for that Game Week; slug format matches the API `So5Fixture.slug` | LIVE-VERIFIED |
| `/nba/lineups/pro` | Valid lineups hub | LIVE-VERIFIED (linked from nav) |
| `/nba/play` | Redirects to `/nba/play/boards/arena/cash/<fixture>/<fixture>-nba_limited_in_season_champion` | LIVE-VERIFIED |
| `/nba/series/play` | Set / Arcade hub | LIVE-VERIFIED |
| `/nba/series/squad` | Set Squad hub | LIVE-VERIFIED |
| `/nba/play/classic/compose/<fixture>-<leaderboard>/lineup/<uuid>` | Lineup editor | LIVE-VERIFIED |

## Competitions & lineup rules

| Fact | Value | Status / Source |
|---|---|---|
| In-Season Champion entry limit | **5** per Game Week ("0 SET / 5" on the board) | LIVE-VERIFIED 2026-11-19 |
| Contender star cap | **11★** (editor star meter "4/11" on a Limited Contender lineup listed under `/nba/lineups/arena/...`) | LIVE-VERIFIED 2026-11-19 |
| Champion star cap | 16★ | LIVE-VERIFIED 2026-12-23 (public API, see "Live competition rules") |
| Arena rooms use the same caps as Pro (Champion 16★ / Contender 11★) | Code currently models Arena Champion **15★** / Arena Contender **12★** | FIXED: caps come from Sorare since 3.1.2-exp8 |
| "Arena" lineups on `/nba/lineups/arena/<gw>` | Includes Pro **Classic** (All Seasons) Limited Contender lineups (container id `...~competition_with_arena~contender`) | LIVE-VERIFIED - parser labels them "Arena Classic Contender" |
| Arena cash boards | Board URL `/nba/play/boards/arena/cash/...`, showed `$5` entry, 833 entrants, `$5,125` prize | LIVE-VERIFIED (factual display only) |
| Classic entry limit | **3** per competition (Classic Limited Champion board "0 SET / 3"; Classic Limited Contender "1 SET / 3"). Code says 4 Limited/Rare, 2 SR/Unique | LIVE-VERIFIED 2026-12-23 for every rarity; read live since 3.1.2-exp8 |
| Board URLs | Classic boards: `/nba/play/boards/arena/essence/<gw>/<gw>-nba_limited_contender`; In-Season: `/boards/arena/cash/...`; your lineups: append `/lineups` (Edit/Clear buttons, no lineup ids in markup) | LIVE-VERIFIED |
| Same card in two lineups in one Game Week | Editor has a **"Used in another lineup"** player filter → cards are tracked as committed | Strong LIVE evidence of no reuse; NEEDS CONFIRMATION (user) |
| Same player, two different cards, two lineups | Unknown | NEEDS CONFIRMATION |
| Player scoring with 2+ games in a Game Week | Best game counts | OFFICIAL DOC (help: player scores) / THIRD-PARTY |
| Star rating | From L10 average, 1–5★ | THIRD-PARTY |

## Mode structure - user screenshots 2026-11-19 (GW10) - LIVE-VERIFIED

Sorare's "Choose Mode" menu: **PRO** (events) and **ARENA** → **In-Season** / **Classic** / **Rooms**.
Ignore Sorare's naming overlap ("Arena", "Rooms"); classify by these three branches.

| Branch | Rarities | Formats & caps | Other rules |
|---|---|---|---|
| Arena **Rooms** (10-player rooms) | Limited, Rare, Super Rare | Contender 11★ (75 energy), Champion 16★ (150), Uncapped ∞ (200), U23 11★ (150), Veterans 11★ (150) | Entry cost in energy per format. **Supersedes code's 12★/15★ and third-party "Veterans 16★"** |
| Arena **Classic** | Limited, Rare, Super Rare, Unique | Champion 16★, Contender 11★ | Any season ("All Seasons"); 5 cards of the rarity; max 4 players per NBA team |
| Arena **In-Season** | Limited, Rare, Super Rare (Unique allowed inside the Super Rare section: "missing 5 Unique or Super Rare cards") | Champion 16★, Contender 11★ | Min 4 In-Season (26/27) cards; max 4 per team; Rare = card score +10%; "0 SET / 5" entries |
| In-Season **Hot Streak** | per competition | Limited Champion: score 240+ → $5 credit (0/5 steps); Limited Contender: 190+ → 150 energy | Shown as badge on the competition |
| **PRO** events (e.g. Most Wanted, featured, ends in 18 days) | Limited, higher scarcities permitted | 16★ cap | Step targets ("reach more than 200 PTS" → 500 energy), 4 lives (hearts), min 1 Most Wanted Edition card |
| PRO **Most Wanted** ladder | - | Consecutive levels: 500 energy → 1,000 energy → $10 → $50 (locks until previous step done) | 4 lives (hearts), event ends in 18 days; Pro main section has similar level ladders; Daily Picker missions too |
| Prize pools | - | Limited Contender (In-Season), 364 entrants: 1st $500, 2nd $250, 3rd $100, then energy tiers down to 1,501–2,500th | Must be read live; changes every GW |

**Direction (user request):** rules, events, hot-streak thresholds, entry costs and prizes change often, so
detect them **live** (Sorare GraphQL `so5Fixture.so5Leaderboards` + rules/rewards fields, from the
background worker) instead of hard-coding. Still open: Classic entry limits per rarity; whether one card
can sit in two lineups in the same GW (editor's "Used in another lineup" filter suggests not).

## Lineup editor (live screenshot 2026-11-19, Classic Limited Contender, GW 21-23 Nov)

| Fact | Value | Status |
|---|---|---|
| Star ratings | Shown as a badge under each card; Dillon Brooks = 2★ while the extension's L10 tiers say 2.5★. A lineup we count as 12.5★ was accepted in an 11★ competition | LIVE-VERIFIED: `computeStarCost(l10)` is OUTDATED, read live ratings in M3 |
| Games per GW | Each card lists both of its GW fixtures (e.g. PHX vs ... / @ UTA): most players have 2 games in a 3-day GW | LIVE-VERIFIED; how multiple games score (best / sum) still to verify |
| Power bonus | Shown per card (+0% / +6% / +9%) | LIVE-VERIFIED |
| Time to lock | Header badge (e.g. "1d 19h") | LIVE-VERIFIED |

## Sorare GraphQL fields (public API, probed 2026-11-19, no auth)

| Need | Field | Example |
|---|---|---|
| Star rating per player | `anyPlayer { ... on NBAPlayer { gameplayTier } }` | Dillon Brooks `ROSTER`, DeMar DeRozan `DNP_PLUS` |
| Tier -> stars map | `config { gameplayTierRatings(sport: NBA) { gameplayTier stars } }` | GOAT 5, STAR_PLUS 4.5, STAR 4, IMPACT_PLUS 3.5, IMPACT 3, ROSTER_PLUS 2.5, ROSTER 2, DNP_PLUS 1.5, DNP 1 |
| Set pack tier names | Same tiers, Set naming: Icon = GOAT, Star+ / Star, Key+ = IMPACT_PLUS, Key = IMPACT, Roster+ / Roster, Reserve+ = DNP_PLUS, Reserve = DNP | Pack odds screenshots |
| Sealing | Card `sealed`, `sealable`, `sealableFor` (live Sealing Points, e.g. 2 for a DNP Limited), `unsealableAt` | `sealableFor: 2` on Limited DNP cards |
| Introspection | Disabled (`__type` not on Query); read field names from sorare.com's Apollo cache (`window.__APOLLO_CLIENT__.cache.extract()`) | - |

## Multi-game Game Weeks

| Fact | Value | Status |
|---|---|---|
| GW span | Biweekly: Mon-Thu and Fri-Sun (3-4 days); submit before the GW's first game | OFFICIAL help (schedule article) |
| 2+ games in a GW | The player's **best single game** counts | THIRD-PARTY guide (laligaexpert); matches the extension's best-of-k model. Live check: a 2-game player's lineup score on a closed GW |

## Card reuse (user-confirmed 2026-11-19)

| Fact | Value | Status |
|---|---|---|
| Same card, two lineups, same GW | **Not allowed** (maybe in rare special events) | USER |
| Same card in a live Game Week and in the next open one | **Allowed** | USER (2026-12-23) |
| Two cards of the same player in one lineup | **Not allowed** | USER |
| Two different cards of the same player in separate lineups (same GW) | **Allowed** | USER |
| Classic board note | "One of the card was listed on the marketplace" warning on a submitted lineup | LIVE (Top Lineups screenshot) |

## Vault / Sealing (NBA)

| Fact | Value | Status / Source |
|---|---|---|
| Sealed card | Locked: cannot be sold, traded or played; still counts for Collection score | OFFICIAL (Sorare NBA 26 blog; MLB/Football help match) |
| Lineups | Sealing a card in an upcoming or live lineup cancels that lineup (warning before confirm) | OFFICIAL help (MLB article; same system) |
| Unseal | 1 card per scarcity every 2 weeks (14 days); removes its Sealing Points | OFFICIAL (NBA 26 blog + help) |
| Sealing Points | 1 / 2 / 5 / 20 / 50 / 200 by a card quality tier Sorare decides; shown before sealing. No first-owner/loyalty bonus since 2026 | OFFICIAL help. Extension **estimates** the tier from scarcity + L10: user reports the estimates are wrong, fetch live in M3 |
| Vault Levels | 1-20 = +1%..+20% rewards, one Vault per scarcity (no Common Vault); mixed lineups use the card-weighted average | OFFICIAL help |
| Boost scope | In-Season and Classic only; not Arena Rooms, Hot Streaks, Missions, Special Events | OFFICIAL (NBA 26 blog) |
| Listed card | Sealed cards cannot be sold, so a live listing is removed | INFERRED from "cannot be sold"; verify in the seal dialog |

## Timers

| Fact | Value | Status / Source |
|---|---|---|
| Daily reset | **07:00 UTC** (Set daily countdown read 11H 47M at 19:12:58 UTC on 2026-11-19 = 07:00 UTC). Only shown as a countdown in the Set section (Live Today packs, daily missions) | LIVE-VERIFIED 2026-11-19 |
| GW cutoff | `so5Fixture.cutOffDate` of the opened fixture | API |

## Set / Common

| Fact | Value | Status / Source |
|---|---|---|
| Daily Picker mission | Player must beat L10 by **7** pts and score **≥ 20** | LIVE-VERIFIED (Squad page mission text) |
| Set modes | **Arcade (Solo)** and **Squad**; the current theme/season is **Divination** ("1M 18D" left; Divination set ends Jan 7th; Divination Essence and cards can't be used in the next set; Divination Streaks count through the last game Wed Jan 6th) | LIVE (user screenshots 2026-11-19) |
| Arcade (Solo) | Up to **4 teams** at once, one rule: **16 stars cap** ("sum of players' stars must remain below 16"). Hot Streak ladder: "Chapter 1 - Step 2", target **180 PTS**, rewards along the path (10 gems, 30 gems, €100, €1,000), 4 lives (hearts) | LIVE (user screenshots) |
| Squad | Join a squad of **max 10 managers** (e.g. a full squad shows 10/10 and has a Captain). Each manager sets **1 team** (16★ cap). Squad stage target uses the squad's **3 best teams** (e.g. "Opts: your 3 best teams need to score 650+ PTS", next stage 730). Failing a stage resets to level 1. Result settles at a fixed time (e.g. "Friday 8:30 AM"). A Squad **Hub** shares members' wins | LIVE (user screenshots + user) |
| Squad cap (old code) | Code used a **120** non-MVP L10 cap (`SET_ARCADE_RULES.squadSalaryCap`) | `OUTDATED IN CODE`: live rule is a 16-star cap, fix in M3 |
| Set card stars | Set cards carry star tiers shown on packs: Reserve 1★, Reserve+ 1.5★, Roster 2★, Roster+ 2.5★, Key 3★, Key+ 3.5★, Star 4★, Star+ 4.5★, Icon 5★ | LIVE (pack odds screenshots) |
| Set card editions | Standard / Shiny / Holo (filter icons; Legendary Chase pack: Full Holo 0.5%, Full Shiny 1%, Slot 5 Legendary 1%) | LIVE |
| Packs (Divination shop) | Gold 50 gems, Silver 10 gems, Bronze 1000 Essence, Bronze+ unlocks after a 10-step progress bar; "Live Today" Silver (10 gems) / Bronze (1000 Essence) packs of today's playing teams, 3 cards, ends with the day; Legendary Chase 65 gems (4 cards + 1% bonus 5th Legendary card) | LIVE (user screenshots) |
| Pack odds | Shown per card slot (#1-#4); odds improve per slot and the **#4 slot carries the best tier** (Bronze #4: Icon 0.1%, Star+ 0.4%, Star 1.5%, Key+ 2.76%, Key 15.64%, Roster+ 11.94%, Roster 67.66%; Bronze #1: Roster+ 4.5%, Roster 25.5%, Reserve+ 10.5%, Reserve 59.5%) | LIVE (pack details) |
| Gems | Bought with cash: 5 = €0.99 ... 500 (+250) = €99.95; bundles 320 + 2 Gold packs €59.95, 850 + 6 Gold packs €149.95 | LIVE (shop) |
| Daily Boost | Checklist: Open Daily Pack, Buy a Pack, Play the Daily Picker, Collect at least a 3-stars player | LIVE |
| Daily Pack | Free pack openable once per day | USER |
| Gallery | Set gallery shows count per scarcity tier (e.g. 495 / 89 / 18 / 0), duplicate toggle, injury tags (OUT / GTD), star badge and power % per card | LIVE |
| Set lives | Start each level with **4 Lives**; lose a life when a lineup misses target; restart from level 1 at 0 lives | OFFICIAL DOC ("What is Sorare Set (NBA)?") |
| Collection Bonus | Up to **+5%** for owning multiple players of the same team | OUTDATED: removed for the Divination Set (Sorare blog, 2026-10-30) |
| Set cards get no XP / In-Season bonus | Only the edition bonus (Shiny, Holo, Legendary) applies in Divination | OFFICIAL DOC (Set launch blog); its "only Collection Bonus" part is OUTDATED since 2026-10-30 |
| Squad board example | "Score more than 450+ PTS", guaranteed Shiny card reward | LIVE-VERIFIED |
| Squad stages (data) | Page Apollo cache `SquadStep`: `state` (CLAIMED / LIVE / LOCKED), `target` (450, 580, 650, 730, 800), `totalLineups`, `minimumLineupsToStartStep` **3**, `totalScore`, `squadLeaderboardLineups[] -> lineup (TaskLineup) -> user`. `Squad`: `name`, `membersCount`, `maxMembersCount` 10, `private`, `captain`, `members[]` (members load only on `/nba/series/squad/members`). Not in the public API (logged-in only) | LIVE-VERIFIED 2026-11-20 |
| Daily Picker day | Before the 07:00 UTC reset, Sorare still shows the current day's picker (picks locked once games tip off), not the next day's | LIVE-VERIFIED 2026-11-20 |
| Squad scoring | Stage total = **sum of the best 3 teams** (`minimumLineupsToStartStep`); `squadLeaderboardLineups` is ordered best first (matches the 3 avatars on the score card). Per-team scores are not in the page data | LIVE-VERIFIED 2026-11-20 |
| Set Essence vs Gems | Set sidebar: Essence counter has `essence-gradient-purple` (23 = `CardShardsChest` common), green counter = Gems. Pro: green = Limited Essence | LIVE-VERIFIED 2026-11-20 |
| Set shop packs (API) | Public `market.cardPack(slug)`: title, price, currency (COMMON_GEM / COMMON_ESSENCE), category (LIVE_TODAY), endDate, cardsCount (standard 4, Live Today 3); `slotGameplayTierOdds(slotIndex)` {gameplayTier, probabilityBasisPoint} ~1000 complexity per slot (key needed). `market.setSections(sport: NBA)` without a key only returns MarketLiveOps (Live Today packs); the NBA Packs group needs login. Slugs: `divination-nba-{gold,silver,bronze}-pack`, `divination-nba-{silver,bronze}-live-today-YYYY-MM-DD`, `divination-nba-legendary-chase` | LIVE-VERIFIED 2026-11-20 |
| Daily Pack / Bronze+ | Private: `MarketRoot.myCommonDailyClaimTask(sport)` (Task DAILY_CLAIM, aasmState CLAIMED), Bronze+ = `CardPackGroup(nba-all-leagues).boughtPacksCountTask` (title Bronze+, progress 6, target 10) | LIVE-VERIFIED 2026-11-20 |
| Set Solo finish | A Solo stage completes as soon as the lineup's scores reach the target; players who play later don't matter (user saw a stage finish after 4 of 5 players) | USER 2026-11-20 |
| Set card editions | `cardEditionName` `divination_standard_base` / `divination_shiny_base` (Holo similar) | LIVE-VERIFIED 2026-11-20 |
| Lineup rank | `So5Lineup.so5Rankings { ranking score }` (public field; `so5Ranking` singular does not exist) | LIVE-VERIFIED 2026-11-20 |
| Daily pickers rotate | Pro missions page (`/nba/play/missions/play/limited`) Apollo cache: `DecisivePlayerPickerTask` {title, description, mode SCORE / DECISIVE, taskConfigSlug, maxAppearancesCount (picks), target, aasmState}. 2026-11-20: "Daily Picker" (SCORE, 3 picks, 100 XP) + "Double Double Picker" (DECISIVE, 3 picks, $2 market credit per hit, $15 if all). Set page: "Daily Picker" (1 pick). Private (logged-in) | LIVE-VERIFIED 2026-11-20 |
| Sealing Points on the market | `anyCard(slug).sealableFor` is public (no login) for any card; cheapest Limited Instant Buys (€0.49) give 1-5 points | LIVE-VERIFIED 2026-11-20 |
| ESPN season counts | `statistics/byathlete`: general `doubleDouble`, `tripleDouble`; offensive `avgAssists`; defensive `avgSteals`, `avgBlocks` | LIVE-VERIFIED 2026-11-20 |
| Sealed state on pages | Sorare page Apollo cache `NBACard:{slug}` has `sealed` (e.g. Gallery `/nba/my-cards/cards/limited` showed `john-konchar-...-limited-531` sealed right after sealing) | LIVE-VERIFIED 2026-11-20 |
| Inactive this season | ESPN `statistics/byathlete` lists only players with games this season (473 on 2026-11-20); John Konchar and Kristaps Porzingis absent while Sorare L10 still shows last-season games | LIVE-VERIFIED 2026-11-20 |
| Root fields | Sorare rejects the same root field twice in one query, even aliased ("Duplicated root field: team"); aliases inside `market { }` are fine | LIVE-VERIFIED 2026-11-20 |
| `team.activePlayers` | One team with 6 fields is complexity ~505-520 without a key; `activePlayers(first: 18)` fits under 500 | LIVE-VERIFIED 2026-11-20 |

## DOM facts used by the content-script parser

| Fact | Status |
|---|---|
| Card images carry clean names as `alt="DeMar DeRozan - limited"` (mixed case) | LIVE-VERIFIED |
| Visible names are rendered in ALL CAPS | LIVE-VERIFIED |
| No `/cards/<slug>` anchors on lineup tiles; card art URLs are UUID-based, not slug-based | LIVE-VERIFIED |
| Each lineup is its own `<article>` with `Clear Team` / `Edit Lineup` buttons | LIVE-VERIFIED |
| Lineup anchors encode the Sorare leaderboard: `.../<fixture>-nba_limited_contender~so5-lineup~<uuid>` | LIVE-VERIFIED (not yet used by parser) |

## Sources
- Live sorare.com pages listed above (signed-in session, 2026-11-19)
- [Competition Overview (official, outdated)](https://sorare.com/help/a/30841515703581/competition-overview)
- [What is Sorare Set (NBA)?](https://sorare.com/help/a/34063004335005/-)
- [Introducing Sorare Set NBA](https://sorare.com/blog/nba/%F0%9F%86%95-introducing-sorare-set-2)
- [How are player scores calculated in Sorare NBA?](https://help.sorare.com/hc/en-us/articles/7245592557725-How-are-player-scores-calculated-in-Sorare-NBA)
- [Sorare NBA 27: Stars, Rules and 2026-27 Strategy (third-party)](https://www.soraregoat.com/sorare-nba-27/)

## Leaderboard rewards (live, 2026-11-19, Apollo cache on sorare.com + public API)
- `So5Leaderboard.rewardsConfig { prizePoolCurrency ranking { ranks rankPct rewardConfigs } }`. `ranks` is the number of places in that tier (cumulative from rank 1).
- Reward types: `MonetaryRewardConfig { amount { usdCents eurCents } }` (cash), `CardShardRewardConfig { quantity configRarity }` (Essence), `InGameCurrencyRewardConfig { currency amount }` (e.g. `LIMITED_XP`).
- Example GW10 Limited In-Season Champion (1,243 lineups): cash for ranks 1-50 ($2,000, $1,000, $500, $250, $125, then $50 x5, $25 x40), Essence for 51-1,500 (2,000 down to 250), XP for 1,501-3,000.
- Querying `rewardConfigs` makes the board query depth 8: needs an API key (limit 13; no-key limit 7).

## Daily Picker (live, 2026-11-19)
- Mission `DecisivePlayerPickerTask` ("Daily Picker"): `overperform { averageType: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE, by: 7 }`, also must score 20+, `maxAppearancesCount: 1`, reward Common Essence (`CardShardRewardConfig`).
- `pickableGames` = the not-yet-started games before the next 07:00 UTC reset (2026-11-19: 4 games at 01:00 UTC Nov 20). Any player in those games can be picked.
- Opened from `/nba/series/play?missions=play`. User-specific (needs login), so the extension rebuilds the slate from ESPN + public `team(slug).activePlayers`.

## Set Solo steps (live, 2026-11-19)
- `CareerStep { target maxLineupsCount }`: targets 150, 180, 210, 230, 260, 290 on 2026-12-23 (240 and 270 in November: read them live); `maxLineupsCount` 4.
- Each step lineup has 5 `AppearanceRule`s (5 cards).
- One Solo team can mix game days. Sorare's Solo picker gives every card exactly one game, the player's next one: 287 cards read on 2026-12-30 had games from Dec 31 to Jan 4 (local dates).
- A card in a waiting Solo team is missing from the picker; other copies of the same player are offered (Maxey, Mobley and Ware, 2026-12-30).
- Cancelling a running lineup: "Your life will still be consumed", "Your cards will become instantly available again" (Sorare NBA blog, Court Report 05/02/26). The schema has `deleteTaskLineup(cancelIfLocked)` and `freeCancel` for interrupted games. Not seen done live.
- Only the page of a step (`/nba/series/<step id>/lineups`) holds a team's cards (`ThresholdPickerTaskLineup.taskAppearances`: `anyCard`, `upcomingGame`, `powerBreakdownOrPowerPointsBreakdown.specialEditionCardsBasisPoints`). `aasmState` READY = not settled. Opened directly, that page has no `CareerBoard`, only its own `CareerStep`. The Play page holds `SquadStep` with only a `state` (`LINEUP_SET` seen), no target.

- `powerBreakdownOrPowerPointsBreakdown` changes its type when the game starts: `PowerBreakdown` (`...BasisPoints`, 2500 = +25%) before, `PowerPointsBreakdown` (`...Points`, 14 for 56 points +25%) from then on. `score({"withBonus":false})` is the plain score, `score` counts the bonus. Sorare cuts decimals on screen (57.87 shows as 57). LIVE-VERIFIED 2026-12-31.

## Lock time and game status (LIVE-VERIFIED 2026-12-31)
- Set teams lock at the scheduled game time. `statusTyped` stays `scheduled` until the real tip-off: Suns v 76ers was due 02:00Z and still `scheduled` at 02:09:54Z while the team was "In progress" with 0 points. Always compare `date` with the clock.

## ESPN scoreboard and no-key limits (checked 2026-11-20)
- `site.api.espn.com/.../scoreboard?dates=YYYYMMDD-YYYYMMDD` now returns 0 events; single `dates=YYYYMMDD` still works (US calendar day). The extension fetches each day and merges.
- Live Daily Picker at 00:14 UTC Nov 20 offered GS@MEM, POR@MIL, NY@MIN, LAC@SA (01:00 UTC), matching ESPN's Nov 19 US-date games before the 07:00 UTC reset.
- No-key gallery query: 10 cards/page = complexity 720, 8 = 586, 6 fits under 500.

## Pro daily missions (live, 2026-11-20, /nba/play/missions/play/limited)
- **Daily Picker** (`DecisivePlayerPickerTask`, mode SCORE, rarity limited, 3 picks): beat L10 by 7+ and score 20+, 100 XP per hit.
- **Rebounds Picker** (mode DECISIVE, `decisiveActions: ["rebounds"]`, target 5, 3 picks): player rated 1.5★ or less with 5+ rebounds today; 1 Division Clue per hit, 10 if all 3 hit.
- Both offer only the manager's own Limited cards of today's slate games (`pickableCards`, e.g. 4 owned Bucks cards).
- Streaks shown on the same page: Limited Contender 190 (150 reward), Limited Champion 240 ($5).
- Rebound averages come from ESPN `site.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete` (472 players with `isqualified=false`).

## League Collect ladders (live, 2026-11-20, Sorare `TasksTrack.steps`, first-owner cards)
- Draft 26': 5, 10, 12, 14, 16, 18 (+500 each), 20, 25, 28 (+1,000), 30 (+3,000).
- 26' Non Playoffs: 10, 20, 35 (+1,000), 50, 75, 100 (+2,000), 125 (+3,000), 150 (+4,000), 200 (+4,500), 250 (+5,000).
- 26' Playoffs: 12, 25 (+500), 40, 60 (+750), 80 (+1,000), 100 (+2,000), 125 (+3,000), 150 (+4,000), 175 (+5,000), 200 (+6,000).
- 26' Conference Finals: 10, 15 (+500), 20, 25 (+750), 30 (+1,000), 40 (+2,000), 50 (+3,000), 60 (+4,000), 65 (+5,000), 70 (+6,000).
- Full Collection (complete teams): 1 (+2,000), 3 (+3,000), 6 (+4,000), 8 (+5,000), 10 (+6,000), 12 (+7,000), 15 (+8,000), 20 (+9,000), 25 (+10,000), 30 (+15,000).
- Panel: sorare.com Pro map, gold Collect icon (League tab). The ladders are user-specific queries, so the extension keeps them as constants.

## Market Credits & December Advent Calendars (verified 2026-12-05)
- **Market Credits:** Discount credits (`50%` standard promo or `100%` special promo) apply ONLY to **Primary Market** purchases (Auctions and Sorare Primary Instant Buy offers). They cannot be used on manager-to-manager Secondary market listings or private trades, cannot be withdrawn as cash, and attach a **14-day resale lock** (`45 days` for Welcome/onboarding credits).
- **December Advent Calendars:** Separate **Set (Arcade)** and **Pro** daily Advent calendars run Dec 1-24. Data: `CurrentUser.calendarTasksTrack(sport: NBA)` = Set, with `gameMode: PRO` = Pro: 24 steps, `CLAIMED` = opened, the next step has `claimableAt` (22:00 UTC on 2026-12-23, so not midnight UTC). Unopened future doors are locked server-side by Sorare and cannot be queried or previewed early; missed doors cannot be claimed retroactively.
- **Set edition power bonuses:** Standard `+0%`, Shiny `+5%`, Holo `+10%`, Shiny Four Suits `+15%`, Holo Eclipse `+20%`, Legendary `+30%`.
- **Injured star DNP-tier & scrap payout drop (observed 2026-12-05):** When an NBA star is injured/out over several games, Sorare can temporarily drop their live `gameplayTier` (e.g. down to `DNP` `1★` and `5E` Set scrap value) even while their `L10` remains star-level (`>= 2.5★`–`5★`); healthy star rating & Set scrap value recover once they return to action.

## Card Factory Crafting Mechanics (verified 2026-12-13, live Chrome Apollo cache)
- **Live Crafting URLs:** Pro Craft page `https://sorare.com/nba/essence/{rarity}` (`limited`, `rare`, `super_rare`; no Unique crafting: `cardPullConfigs` and `cardShardsPool` are empty for Unique, checked 2026-12-24), Crafting Pool `https://sorare.com/nba/rewards/essence/goat/{rarity}`, Essence History `https://sorare.com/my-sorare/transactions/essence`.
- **9 Gameplay Tiers (`Config.gameplayTierRatings`):** `GOAT` (5.0★), `STAR_PLUS` (4.5★), `STAR` (4.0★), `IMPACT_PLUS` / UI `Key+` (3.5★), `IMPACT` / UI `Key` (3.0★), `ROSTER_PLUS` (2.5★), `ROSTER` (2.0★), `DNP_PLUS` / UI `Reserve+` (1.5★), `DNP` / UI `Reserve` (1.0★).
- **Exact 4 Pro Draw Types (all 1,000 Essence, 10 cards drawn):**
  - `standard` (80%): GOAT 0.3%, STAR_PLUS 0.4%, STAR 1%, Key+ 5%, Key 6%, Roster+ 13%, Roster 15.5%, Reserve+ 17.8%, Reserve 41%.
  - `full_roster` (10%): GOAT 0.6%, STAR_PLUS 0.8%, STAR 2.5%, Key+ 6%, Key 10%, Roster+ 32.5%, Roster 47.6%, Reserve+ 0%, Reserve 0%.
  - `full_key` (5%): GOAT 1.2%, STAR_PLUS 1.5%, STAR 5%, Key+ 23%, Key 69.3%, lower tiers 0%.
  - `special_star` (5%): 1 card guaranteed Star+ (11% GOAT / 30% STAR_PLUS / 59% STAR), remaining 9 cards use Standard odds.
- **Exact 5 Crafting Clues (`inGameCurrencyBalances` & `cardPullConfigs.revealCosts` using `propertyName`, `currency`, `amountInShards`, `amountInCurrency`):**
  - `DIVISION` (`LIMITED_DIVISION_CRAFT_CLUE`): View Division of each card (10 clues, or 500E Standard / 1,000E Special).
  - `POSITION` (`LIMITED_POSITION_CRAFT_CLUE`): View Position of each card (10 clues, or 500E Standard / 1,000E Special).
  - `FIFTY_FIFTY` (`LIMITED_FIFTY_FIFTY_CRAFT_CLUE`): Keep the 5 highest-tier cards (5 clues, or 1,000E Standard / 2,000E Special).
  - `BEST_STAR_RANK` (`LIMITED_BEST_STAR_RANK_CRAFT_CLUE`): Display highest Gameplay Tier / Star Rank among drawn cards (10 clues, or 300E).
  - `RESHUFFLE` (`LIMITED_SPECIAL_EVENT_CRAFT_CLUE`, e.g. `wntr-shuffle-nba` until `2026-12-31T22:59:00Z`): reshuffle & pick a 2nd time; disables clues once activated (10 clues, or 1,000E). Future/new `*CRAFT_CLUE*` currencies & `revealCosts` are auto-detected dynamically.
- **Live Apollo Cache & DOM Selectors:** `CurrentUser.cardPull({"sport":"NBA"})` exposes `id`, `rarity`, `expiresAt`, `refundAmountInShards`, `bestQuality`, `bestGameplayTier`, `reshuffled`, `pullConfig`, and `activePulledCards` (10 `CardPullCard` items); `CardShardsChest` stores live Essence balance in `cardShardsCount` (and Common/Set chests include `cardSet.name` / `cardSet.endDate`); `CardShardThresholdsPromotionalEvent` exposes live promo events with `slug`, `title`/`name`, `startDate`, `endDate`, and `eligibilityRules`; mystery/revealed card buttons use `button[data-revealing-card="true"]`.
- **20% Essence Refund (dynamic via `refundAmountInShards`):** Live 1,000E Standard draws report `refundAmountInShards: 200` (20% = +200E per 1,000E craft; dynamically displayed from `CardPull.refundAmountInShards`). All crafted cards are minted First-Owner (`1ST`), making matching picks eligible for League Collect Quests.

## Card XP Levels & Boost Cooldowns (verified 2026-12-20, live Chrome card page + Sorare docs)
- **Level Cap & Bonus:** Sorare NBA Pro cards progress from **Level 0 to Level 10**, granting **+1% per level** (+10% max XP bonus at Lv 10; plus separate +5% In-Season bonus when eligible).
- **Cooldowns:** Applying reserve XP triggers a card-level cooldown (1d at Lv 1, 1w at Lv 2-3, 2-4w at Lv 4+, capped well under 35d). On card detail pages the exact XP reserve balance renders as `Balance: N` alongside a separate cooldown pill (e.g. `23h 59m`).

## Live competition rules (public API, no key, checked 2026-12-23)
- The extension reads these every 6 hours (`gameRulesStore.ts`). Built-in copy: `src/shared/gameRules.ts`. Compare with `npm run rules:check`. Full schema: `https://api.sorare.com/graphql/schema`.
- `So5Leaderboard.teamsCap` = entry limit: In-Season 5, Classic **3 for every rarity**, Arena none. Unique has only Classic Champion.
- `displayedTypedRules`: `So5AverageScoresRule` (averageType STARS, max), `So5SameActiveClubRule.boundaries.max` 4, `So5SeasonBonusRule.boundaries.min` 4, `So5AgeRule.age`, `So5ScarcityRule.rarities` (Super Rare lobbies also take Unique), `So5EntryItemRule.entryItem.quantity` (Arena: 75 / 150 / 200 Essence).
- U23 and Veterans Arena rooms are **11★**, not 16★. Age is counted as of February 1, 2027.
- Closed Arena rooms have UUID suffixes (`nba_limited_arena_75-<uuid>`): cut the slug at the first `-`.
- `config.marketFeeRateBasisPoints` 500; `sealingConfig`: 1 unseal per 14 days.
- `so5Fixture.anyGames` = NBA games in a Game Week; `featuredSo5Fixtures(first: N)` lists closed ones; `playerGameScores(last: 15)` has score and past `projectedScore`.
- `nextClassicFixtureProjectedScore` is a **one-game** number, also in 2-game weeks (226 players: ratio to L10 0.94 with 1 game, 0.96 with 2).
- L5 leaves out games not played. The Clippers slug is `la-clippers`. Craft odds need a signed-in user.

## Model calibration (890 player games and 14 closed Game Weeks, 2026-12-23)
Numbers live in `src/calculators/modelTuning.ts`.
- Spread of one game: sd = 7.5 + 0.115 x projection. 82-83% of real scores fall in the 80% band.
- Average miss: our blend 8.31, Sorare's projection 8.29.
- Best of 2 games is really 1.17x-1.42x one game. Teammate correlation -0.006.
- Reward line forecast: last Game Week alone misses 9.0%; mean of 8 weeks, adjusted 1% per NBA game, misses 5.2%.
- Not measured yet: injury play chance, back-to-back, blowout, star-out boost, best of 3 or 4.

## Balances and card counts (live, 2026-12-23)
- `CurrentUser.inGameCurrencyBalances`: exact XP per rarity (`LIMITED_XP`...), `COMMON_GEM`, clues. A query for one currency has no name in the answer, only in the cache key.
- `user.cardCounts(sport: NBA)` is public: cards per rarity.
- `openedSo5Lineups` is empty without a login (98 cards of 7 active managers) but costs 31 of 70 complexity per card.
- `/nba/series/play/arcade` is a 404; Arcade is `/nba/series/play`.
- ESPN answers 403 to headless browsers.

- **Game Week in competition names** (checked live 2026-12-23): every leaderboard slug starts with its Game Week's slug, e.g. `nba-25-28-dec-2026-nba_limited_in_season_champion` (GW 20: 26 of 26, GW 19: 203 of 203). One NBA Game Week is `opened` at a time, while the one before it can be `started`. `so5Leaderboards` can only be selected on one `so5Fixture(slug)`, not in the `so5Fixtures` list.

- **ESPN box scores** (checked live 2026-12-23): `summary?event=<id>` gives minutes and starters per player (about 42 KB compressed). Next-game minutes over 268 games: half last 3 games + half season is best (average miss 4.41 vs 4.58 for season only; 4.91 vs 6.25 when the last 3 games differ by 6+ minutes).

## Set board, Squad call and crafting rules (live, 2026-12-23)
- `Squad.playsCurrentMatchday` = the captain's call to play the running game day (schema text: "Only visible to the squad members"). `SquadBoard.nextMatchdayAt` tells which game day it belongs to. A game day runs 07:00 to 07:00 UTC.
- `SquadLeaderboardEntry.points` are ranking points (1st 10, 2nd 9, ... per game day), not lineup scores. They do not affect the squad's streak.
- `CareerStep`: `maxLineupsCount` 4 lives, `pendingLineupsCount` teams not settled yet, `lockedLineupsCount` those of them that started (live 2026-12-31: 2 teams, 1 started = pending 2, locked 1, remaining 2; do not add them up), `remainingLineupsCount` lives without a team. Sorare calls one team "one life".
- Lives belong to the level, not to a day (Sorare's Set post, 2026-01-20: "In Set, Game Weeks are gone", 4 attempts per level, lineups "all at once, or one after the other"; lives refill on completing a level, all lost = back to level 1). So unused lives stay for a later game day. Not seen across a real night yet.
- The captain's call is a request: Sorare's texts are "Your captain (name) requests you to Play / Skip today" (read in the page code 2026-12-24). UNCONFIRMED: whether a stage with fewer than 3 teams (`minimumLineupsToStartStep`) simply waits.
- The Collection Bonus is removed for the Divination Set (Sorare blog, 2026-10-30). Edition bonuses stay.
- `cardPullConfigs(rarity, sport)` is public: clue costs per draw and `ratioRefundedShardsBasisPoints` (2000 = 20%). `CardShardsChest.thresholds` has the draw chances (80 / 10 / 5 / 5). The odds per star tier (`thresholds[].draws[].drawProbabilities`) load when "Draw and odds" is opened in the Rules window; they match the built-in table.
- The picked card goes back in with the others (Sorare's own text, 2026-12-24: "Your card goes back into the globe - you may not get it back. Revealed clues are cleared (best 5 stays)."). So each card has 1 in 10, or 1 in 5 after a 50/50.
- Clue effect on the live Limited pool (474 players, Standard draw): 4 stars or better 1.7% without clues, 3.6% with 50/50, about 2% with Division or Position alone.
- Lowest Limited prices of 54 players: about 2x per extra star.

## Set shop packs and Set collections (public API, no key, 2026-12-24)
- `market.cardPack(slug)`: `effectivePrice`, `maxPurchasePerPack`, `remainingSupply`, `competition { slug }` and `boostedPackOdds { probabilityBasisPoint cardPack { title } }` are cheap (4 packs per request fit under complexity 500). One unknown slug fails the whole request: `PackConfig(slug=...) not found`.
- **Same name, other sport:** `divination-december-solstice` is a football pack with the same title and price as the NBA "December Solstice". NBA shop packs have `competition.slug` = `nba`; the football one has `null`, and so has the free `nba-divination-daily-free-pack`.
- `market.setSections(sport: NBA) { ... on SpecialOffers { cardPacks { slug } } }` lists the special offers without a login. More fields per pack go over 500.
- **Upcoming offers (checked 2026-12-25):** Sorare does not list future special offers. `setSections`, `cardPackGroup(slug)` and `FeaturedMarketSection.items` only return packs on sale now, and tomorrow's Live Today pack is `NOT_FOUND`. `CardPackGroup.startDate` ("coming soon until this date") exists and Sorare's shop code draws its own countdown from it, but it was null for Special Offers, Playing Today and NBA Packs: never seen filled.
- Playing Today cards in the page (2026-12-25): the block with title and price is only as wide as its text (149 / 159 px) inside a 640 px card.
- December Solstice: 60 gems, quality PLATINUM (no regular pack has that quality), 1 per manager. Special versions: 5% Christmas Games Solstice (+25%), 1% Full Shiny, 0.5% Full Holo.
- `slotGameplayTierOdds(slotIndex)` costs 1,002 per card, with or without `playerOdds { probabilityBasisPoint player { slug } }`: a key or sign-in is needed. Not read live by this code yet; the shape comes from the schema.
- `user.cardCollections(sport: NBA, rarities: [common], cardSetSlug: "divination", first: 8)`: 30 teams. `ownedPlayersCount` / `totalPlayersCount` = players, `fulfilledSlotsCount` / `slotsCount` = card versions.
- `userCardCollection.slots(onlyFulfilled: false, stackByPlayer: true)` lists every player; missing ones have `cardCollectionCardsCount` 0.
- `cardSets(active: true, sport: NBA)`: Divination ends 2027-01-07 15:00 UTC.
- Odds per card, read on the live site: Bronze AND Daily Pack: #1 Roster+ 4.5, Roster 25.5, Reserve+ 10.5, Reserve 59.5; #2 Roster+ 6, Roster 34, Reserve+ 9, Reserve 51; #3 Key+ 1.2, Key 6.8, Roster+ 13.8, Roster 78.2; #4 as in the table above. Whole pack: 26.8% for 3 stars or better, 2.0% for 4. The Daily Pack is quality GOLD in the data, so quality says nothing about odds.
- Opening a pack (seen live once, English page): the first click on the price turns the button into "Confirm"; then a `div[role=dialog]` (444 x 888 px, centered) says "Your pack is ready!" with one "Open" button. "Your cards: 1 / 4" is already in it, hidden. The pack is an Apollo entity `Pack:{"id":...}` with `cardPack` pointing to `CardPack:{"slug":...}`.
- UNCONFIRMED by Sorare: rewards for completing Set collections (other sites name Essence and gems). Not shown in the extension.

## Card XP, recent scores and the running Set (public API, no key, 2026-12-24)
- XP needed per level (`grade`, `xpNeededForCurrentGrade`, `xpNeededForNextGrade` on live cards): 200, 400, 600, 1,000, 1,500, 2,000, 3,000, 5,000, 7,500, 10,000. Level 10 = 31,200 XP in total. Limited and Rare are the same.
- `rawPlayerGameScores(last: 15)` = the team's last games, newest first, null = did not play. A running game is already the first entry, with the score so far (Tyrese Maxey 9.1, half an hour later 27.2) and 0 for players who are not playing (LeBron James, out that night). Once the game is over that 0 becomes null. A 0 in a finished game is a real score: Adem Bona, 4 minutes on Dec 17, 0.0 (checked against ESPN box scores). It fits in the team roster query with 18 players without a key.
- `playerGameScores(last: 15) { anyGame { date } }` lists the same games in the same order as `rawPlayerGameScores` (527 players of 30 teams, 2026-12-24). A traded player's list holds the games of his OLD team before the trade (Jordan Poole, Nets: the oldest 8 are Pelicans games), so two lists of 15 only line up when the dates are equal. 19 of 527 players differed from their team's list.
- `activeClubMembership.startDate` is mostly a filler (2000-01-01 for 16 of 17 76ers): no use for trades.
- Complexity without a key, 18 players: both score lists with dates and names fit in 500; added to the roster query 526, with game id 598, with the team per game 1,318 (all refused).
- L5 is 0 when a player missed the last 5 team games. An L5 far from L10 is often one or two games (Jaylen Brown: L10 33, L5 10.6).
- `cardSets(active: true, sport: NBA)` gives the running Set. Divination: `endDate` 2027-01-07T15:00Z, `lastGameDate` 2027-01-07T03:00Z.
- `nextClassicFixtureProjectedScore` describes the next (open) Game Week, not the running one (2026-12-30, week of Dec 29 running, Jan 1-4 open): it differs from the projection of the player's next game (see below). Players who were out that night also had normal numbers, which alone proves nothing: Embiid 36.4, LeBron James 37.7, Curry 42.1 and Kyshawn George 34.4 were out that night but had normal projections, while players out for weeks had 0. Sorare does not say it in the schema. `nextDailyFixtureProjectedScore` was null for all 9 players asked.
- **One page can hold several sports** (live 2026-12-31): after Football > NBA in the same tab the page data has both. `CurrentUser` names them: `setBoard({"mode":"CAREER","sport":"NBA"})`, `setBoard({"mode":"SQUAD","sport":"NBA"})`, `squad({"sport":"NBA"})`; `CardSet` ids end with `:nba` / `:football`. Football targets: 260, 300, 360, 400, 440, 480.
- **The classic projection is the best single game of the open Game Week** (2026-12-31): for 297 of 297 players it was the highest of the per-game projections in that week (121 with one game, 176 with two; the two games differ by 3% in the median). Of the players ESPN lists as out, all 52 who are out longer had 0, and 15 who are expected back by the end of the week had a normal number.
- **Projection per game** (public, no key, 2026-12-30): `anyGame(id: "Game:<uuid>") { statusTyped playerGameScores { score projectedScore scoreStatus anyPlayer { slug } } }`, the same number as in Sorare's Solo picker (Booker 40.95 against 43.65 in the classic field, Maxey 35.46 against 39.07). About 35 players per game, one game per request ("Duplicated root field"), published at least 4 days ahead. It still projected Embiid (32.8) and LeBron James (33.3), who were ruled out that night: the injury report stays necessary. Game ids: `so5Fixture(slug) { anyGames { id date } }`.
- L5 weight when L5 is more than 40% away from L10 (90 of 1,855 finished player games of 30 teams, L5 and L10 parts only): average miss 5.98 with 20% L5, 6.11 with the usual 55%. By case: L5 higher 6.30 against 6.61, L5 lower with 1-2 games 4.40 against 4.82, L5 lower with 3+ games 6.29 against 5.97 (worse). Small sample.
- **Star rating by L10** (checked 2026-12-24, 216 Limited craft-pool players, tier and L10 from the public API): under 15 = 1★, 15 = 1.5★, 20 = 2★, 25 = 2.5★, 30 = 3★, 35 = 3.5★, 40 = 4★, 45 = 4.5★, 50 = 5★. All 216 fit. The older limits the extension used until 3.1.4-exp2 (11 / 16 / 21 / 26 / 32 / 38 / 44 / 50) fit only 119. Nobody in the sample had 40, 45 or 50 exactly. Injured stars can be rated lower for a while.
- Craft prices (checked live 2026-12-24, keyless): `searchCards` takes the filters `season` = 2026 and `sale.type` = SingleSaleOffer together, `pageSize` 20 is accepted, 50 costs 651 of 500 complexity. Offers in LAMPORT, WEI and GBP have no `usdCents` or `eurCents`.
- Clue value on the real Limited pool (2026-12-24, 2x per star): if the best card has 4 stars, all three clues raise the chance to get it from 10% to about 60%; with a 3 star best card 50/50 adds about two thirds of its average.
- Craft window texts (owner's screenshots of "Rules & Eligibility" and "My Essence", 2026-12-24): "You have 10 minutes to pick a card - after that, one will be chosen for you!"; button names "Keep best five", "Reveal Highest rank", "Reveal division", "Reveal Position", "Snowglobe Shuffle"; "Each draw removes your oldest 1000 Essences". A Special Star draw has one card of 4 stars or better for sure (11% 5★, 30% 4.5★, 59% 4★).
- UNCONFIRMED: clue prices for Rare and Super Rare. The Rules window says x2 and x4 (Unique x8), the public `cardPullConfigs` gives the Limited price for all three. The price in the live draw (`revealCosts` of the active `CardPull`) decides. Also not seen live yet: whether `CardPull.expiresAt` is the end of the 10 minutes.
## Prices and card history (public API, no key, checked 2026-12-24)
- `tokens.tokenPrices(playerSlug, rarity, first, seasonEligibility)`: without `first` it returns 5 sales, the maximum is 20. `seasonEligibility` is `IN_SEASON` or `CLASSIC`; without it both kinds are mixed.
- `ownershipHistory.transferType`: `SHARDS` = crafted with Essence (amounts null), `SINGLE_BUY_OFFER` = a buy offer was accepted (has a price), `SINGLE_SALE_OFFER` = bought from a listing, `DIRECT_OFFER` = trade (amounts can be null), `INSTANT_BUY` can also have no amounts.
## Public reads for rates, active Set and packs (live without a key, 2026-12-24)
- `config { exchangeRate { time rates } }`: `rates.eth.eur` 1430.87, `rates.eth.usd` 1529.30, so 1 euro = 1.0688 dollar. `time` was 02:00 UTC the same day.
- `cardSets(active: true, first: 2, sport: NBA) { nodes { slug name endDate } }` gave one Set: `divination`, end 2027-01-07 15:00 UTC. It fits in one query with `market.setSections`.
- `market { cardPack(slug) }` for several packs: one unknown name gives only `PackConfig(slug=...) not found` (code `NOT_FOUND`) and no data for the other packs.

- **`CardSet.endDate`, `startDate` and `active` must not be selected** (Sorare's warning mail, 2026-12-24): they carry an outdated argument `sport` with a default value, so Sorare counts it as used even when it is not sent. Use `lastGameDate`. `active` as an argument of `cardSets` is fine.
- `CardPackGroup.cardPacks` has the outdated argument `onlyForSale` with a default value, so selecting the field alone brings the same warning mail (seen 2026-12-29). Only the test builds 3.1.5-exp1 to exp3 selected it. `src/shared/deprecatedFields.test.ts` guards both cases.
- `TokenOfferSide` has only `amounts`, `anyCards` and `id`; the old `nfts` and `TokenCardMetadata` are gone. All other requests of 3.1.4 match the schema of that day and use nothing deprecated.

## Set Squad, account button and team picker (seen live, 2026-12-24)
- Squad: after a stage failed overnight the squad was back at step 1 (450 points). On a day without NBA games the state is `PRE_MATCHDAY_LOCKED`, with "Available in 23h 47m", no captain's call button, `nextMatchdayAt` = the next 07:00 UTC and `scoresLockAt` null.
- The account button is `button[aria-haspopup="dialog"]` with the username as text and `<img alt="username">`. The 4 star badge is `svg role="img" aria-label="Star"`, so labels like that are never a username.
- Sorare's Solo team picker can leave out a player the manager owns: both Set copies of Derrick White were missing although he had a game, was not in a waiting team and was not on ESPN's injury list. Reason not known.
- Hot Streak: from 2026-12-21 to 2027-01-21 managers who have not cleared level 1 of Limited In-Season Champion this season get a 2x boost there (Sorare blog; accounts from before Dec 21).
- Sorare's terms (copy on their blog, last update 2023-10-31) forbid overburdening the site and "any robot, spider, or other automated means to access, scrape or scan" it in violation of the terms. The helpers keep a calm pace and never press the final button.

## Missions for one game (seen live 2026-12-25)
- Five extra Classic pickers, "Christmas Game Picker: <away> @ <home>", 3 picks each: 1+ block (Spurs @ Knicks), 10+ rebounds (Heat @ Celtics), 2+ steals (76ers @ Lakers), 3+ three-pointers (Nuggets @ Warriors), L10 + 5 with at least 20 (Thunder @ Timberwolves). The game stands in the title and in the rule text.
- Sorare's team slug for the Clippers is `la-clippers`; `los-angeles-clippers` does not exist there.

- Set edition Solstice (`divination_shiny_variant_2`): +25% (`skinEdition.bonus` 1.25, 2026-12-30). `power` is 1.000 on every Set card without a login.

## A player's team (live without a key, 2026-12-25)
- `card.anyTeam` is the team printed on the card and stays after a trade. `card.anyPlayer.activeClub` is the team now, `null` without one (Konchar, Green, Tyson, Gibson). Example: Aaron Gordon 2026 Limited: card Nuggets, now `la-clippers`.
- Cost without a login: `activeClub { slug }` adds 2 per card, leaving out `anyTeam.name` saves 1. 11 Pro cards on the first page still fit under 500.

## End of a Set and Collect missions (checked 2027-01-01)
- Collect missions are private page data: `CardsCountTargetTask` and `CompleteCollectionsCountTargetTask` with `title`, `progress`, `target`, `aasmState` (READY, CLAIMED), `rewardConfigs`, `cardSet { slug endDate }`. NBA ones have a `taskConfigSlug` that starts with `nba-`. `myRelatedCards(first: 10)` is only loaded for the mission that is open.
- "Top 4 West Conf" names no teams. Its first 10 cards were Spurs, Thunder, Nuggets and Lakers, and the players owned of these teams (15 + 14 + 14 + 15) equal its progress of 58: it counts different players.
- Reward packs of Collect are their own 3-card packs (`divination-nba-collection-mission-pack-lvl-N`), not the shop's Gold or Silver.
- Loyalty rewards, CONFIRMED by Sorare's post of 2026-12-30 (`/blog/football/...from-divination-to...`): 1,000 Essence of the next Set per full 10% of the collection, 10 gems from 70%, and for gems BOUGHT during the Set (bonus gems of offers count, won gems do not) 5 / 10 / 15 / 25 / 40 / 60 gems from 50 / 100 / 200 / 350 / 500 / 750. NBA and Football count separately. Different PLAYERS count, not versions: a profile with 478 of 498 players shows 96% and 9,000 Essence + 10 gems (`/nba/series/my-club/<user>`, box "Next Set Bonus", `CurrentUser.nextSetLoyaltyRewardTracks(sport)`). UNKNOWN: what happens to unopened packs.
- Divination closes 2027-01-07 15:00 UTC (last NBA game 03:00 UTC). The next Set starts 2027-01-08 on NBA and Football; name and rules not announced. To check on that day: star cap (Set teams use the Pro Champion cap, `champion_16`), step targets, teams per step (`SET_SOLO_MAX_TEAMS`), Collection Bonus.
- Gems carried over, Set Essence and cards did not (Sorare's post of 2026-12-30).
- `cardSets(sport: NBA)` lists divination, stellar, winter and common-base-set: no sign of the next Set.
- `currentUser.setBoard(mode: CAREER, sport: NBA)` is in the public schema (https://api.sorare.com/graphql/schema, read 2027-01-02) with steps, `myLineups`, `taskAppearances` and scores. Complexity 1928, so only with a login or a key. CONFIRMED live by the owner on 2027-01-02: it answers the OAuth login of the public app with an empty scope. An API key gives `currentUser: null`.
- `playerGameScores.projectedScore` stays after the game (Maxey 39.47 for the game of 2026-12-31, scored 56).
- Never send a request with cookies to `api.sorare.com` from a Sorare page: on 2027-01-02 the browser was signed out of Sorare right after one.
- Warning mail of 2027-01-02 06:15:40 UTC named `UserSportProfileInterface.commonGameOnboarded` and `.pictureFrame` and `CardSet.startDate.sport` and `.endDate.sport`. None of these is in this project's requests (searched in the code, both builds and the history); `pictureFrame` was also in the mail of 2026-12-06. Something else uses the same key.
