import {
  ExternalLink,
  MessageSquare,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { SUPPORT_DONATION_INFO } from "../../shared/constants";
import { openInActiveTab } from "../api";

interface WhatsNewModalProps {
  version: string;
  onClose: () => void;
}

const RELEASE_HIGHLIGHTS: Array<{
  version: string;
  title: string;
  items: string[];
}> = [
  {
    version: "3.1.2-exp13",
    title: "v3.1.2-exp13: No more swap advice for locked lineups",
    items: [
      "Lineups of a live Game Week no longer get replace, swap or buy advice. Only lineups you can still change do.",
      "Injury and cutoff alerts follow the same rule.",
      "Your live lineups stay visible in Current Pro Progress.",
    ],
  },
  {
    version: "3.1.2-exp12",
    title: "v3.1.2-exp12: Daily pickers load faster and say what they are doing",
    items: [
      "Block, Rebounds and other stat pickers show your picks much sooner, without a refresh.",
      "While games or stats load you see that, instead of a message that none of your cards fit.",
      "Players disappear from picks and Set teams as soon as their game starts. With no games left you see when the next one is.",
      "Pro suggestions for a locked Game Week are gone, and the next one loads by itself.",
      "Dailies no longer ticks off a picker just because its stats were not loaded yet.",
    ],
  },
  {
    version: "3.1.2-exp11",
    title: "v3.1.2-exp11: Cleaner, calmer look in the panel and on Sorare",
    items: [
      "Anything you switch on is now blue everywhere. Green, amber and red only mean good, attention and stop.",
      "Larger text and buttons, full player names, and your theme now colors every card.",
      "The dock, dailies, lineup helper, scrap helper and live craft share one look and always fit the window.",
      "The dock stays minimized when you open another page, and Escape closes the dailies and menus.",
      "Essence shows -- until it was read from Sorare, instead of 0.",
    ],
  },
  {
    version: "3.1.2-exp10",
    title: "v3.1.2-exp10: Advent timer, one-shot gains and a much better first start",
    items: [
      "Advent Calendar: sees which door you opened, for Set and Pro, and counts down to the next one.",
      "Essence and XP gains show once as one total instead of many small steps.",
      "Loading shows the real number of steps from the start, and Gems sync by themselves.",
      "First start: typing your username now loads your lineups right away, about twice as fast without an API key.",
      "If the NBA injury report can't be loaded, the panel says so instead of showing 0 injuries.",
    ],
  },
  {
    version: "3.1.2-exp9",
    title: "v3.1.2-exp9: Private tags, lighter on Sorare pages, tidier panel",
    items: [
      "Your card tags are private now. Before, anyone could look up the tags of a manager who used Cloud Sync.",
      "New in Settings > Account: Delete cloud data. It removes everything the sync server has about you.",
      "Changing your Sorare username no longer breaks Cloud Sync sign-in.",
      "Sorare pages have less work to do: the extension reads only NBA pages, and less often on busy ones.",
      "The panel's tabs fit on one row, small text is larger, and amber is kept for warnings on the plan screen.",
    ],
  },
  {
    version: "3.1.2-exp8",
    title: "v3.1.2-exp8: Better odds, and rules straight from Sorare",
    items: [
      "Reward odds now use up to 8 past Game Weeks instead of only the last one, separately for each rarity.",
      "Players with 2 games in a Game Week are no longer valued too low, and cheap players' ups and downs are more realistic.",
      "Star caps, entry limits and fees are read from Sorare every 6 hours. You get a notice when Sorare changes one.",
      "Fixed the U23 and Veterans Arena star cap (11★) and the Classic entry limit (3 in every rarity).",
    ],
  },
  {
    version: "3.1.2-exp7",
    title: "v3.1.2-exp7: Deal Finder Inactive/Injury Guard & Multi-Target Lineup Buy Advisor",
    items: [
      "Fixed inactive/hiatus players with stale prior-season L10 (like Kristaps Porzingis) appearing as #1 Best Deal: every scan now checks live ESPN season games played (0G -> score 0), injuries (OUT/DOUBTFUL/GTD), DNP projections, and player age, with a default-on Hide Inactive/OUT filter and clear status badges.",
      "Hardened Market Credits Helper so inactive/OUT cards cannot rank #1 for Best for Lineups.",
      "Upgraded Lineup Buy Advisor, 2-Card Combos, Budget Lineups, and Focus Grade to filter inactive/age-ineligible cards, match pjampjam Pro minutes & usage boosts, show +X% Reward odds gain, and let you target Suggested Plan, Submitted/Open, or Custom Builder lineups.",
    ],
  },
  {
    version: "3.1.2-exp6",
    title: "v3.1.2-exp6: Hardened pjampjam Pro Ref Math, Unified Usage Boosts & Live Cooldown Purge",
    items: [
      "Hardened pjampjam Pro (Floor + Matchups): Set single-game mode prefers daily projections and deflates multi-game GW peaks, Pro recovers stale 0 classic projections when daily is positive, avoids double-counting Vegas ITT + uniform DvP proxy, and uses a smooth L5/L10 momentum ramp.",
      "Unified teammate-OUT usage boosts across Pro + Common + daily rosters inside all lineup builders and replacement advisors.",
      "Live-purged expired/corrupted cooldowns directly in the open Side Panel and skipped redundant auto-rescans right after an instant new-card hydration.",
    ],
  },
  {
    version: "3.1.2-exp5",
    title: "v3.1.2-exp5: Accurate +1%/Lvl XP Math, Clean Cooldowns, Instant New Cards & Faster Scans",
    items: [
      "Fixed XP Boost math to match Sorare NBA's real +1% per level up to Lv 10 (+10% max, milestones Lv 3/5/10), eliminated corrupted cooldowns like 09723h 59m (auto-purges existing bad entries), and reads exact card-page Balance XP.",
      "New cards bought, crafted, or claimed now hydrate directly into your cached gallery in under 1 second via anyCards(slugs:) instead of forcing a full rescan.",
      "Faster scoped Pro/Set gallery refreshes with live card-count progress, per-domain scan aborts, 6-hour benchmark caching, and clearer Rebuilding / Syncing visual feedback across Lineups.",
    ],
  },
  {
    version: "3.1.2-exp4",
    title: "v3.1.2-exp4: Apply Window Top-Layer Fix & Honest Submitted Matching",
    items: [
      "Fixed Apply sometimes not showing the Auto-Fill All / Fill Next window inside Sorare lineup modals by promoting the HUD to Chrome's Top Layer above dialogs and auto-injecting after extension reloads.",
      "Fixed unsubmitted Free Fill lineups with 0 overlapping starters falsely showing Matches Submitted.",
    ],
  },
  {
    version: "3.1.2-exp3",
    title: "v3.1.2-exp3: Persistent Compact Craft HUD, Live Snowglobe Advisor & Instant Pick Sync",
    items: [
      "Fixed the on-page Live Craft Advisor disappearing behind Sorare modals (Top-Layer promotion + auto-reattach) and trimmed it into a compact 296px card synced on every click and 2s poll.",
      "Added a full Snowglobe Decision Advisor for Post-Pick & WNTR Shuffle draws: calculates your exact per-card odds (e.g. 11.1%), Upgrade Odds, Globe Avg stars/L10, Best Hit target, and 20% refund floor safety net to advise Use Snowglobe vs Claim Player vs Return & Get +200E.",
      "Reorganized the Craft panel so the live verdict banner, Snowglobe matrix, and clue recommendations stay upfront while manual filter dropdowns tuck cleanly underneath.",
    ],
  },
  {
    version: "3.1.2-exp2",
    title: "v3.1.2-exp2: Suggested Lineup Replacement Warnings & Instant Live XP Sync",
    items: [
      "Every suggested lineup in Gameweek Plan (both Solid cards and collapsed Free XP Fills) now compares against your synced upcoming submitted lineups and warns with concrete Out -> In swaps and reasons whenever a starter becomes OUT / 0G / Sealed / Sold or a better player / schedule upgrade is available.",
      "Pro XP Reserve now auto-detects from Sorare's live sidebar & Apollo cache, avoids stale manual lockouts, rolls smoothly in a clickable header XP pill with live +N delta chips, and syncs directly into Overview and XP Boost & ROI.",
    ],
  },
  {
    version: "3.1.2-exp1",
    title: "v3.1.2-exp1: Live Multi-Rarity Essence Gain Animations, Purchase/Collect Auto-Sync & Advent Cooldowns",
    items: [
      "Reads exact CardShardsChest Essence counts across Set, Limited, Rare, Super Rare, and Unique directly from Sorare tabs, handles 1.1K compact DOM numbers without overwriting exact counts, and smoothly rolls the header counter + animates floating +E gain chips on every Essence tube bar (plus subtle +N badges on inactive rarity pills).",
      "Detects newly bought cards, purchase/milestone toasts, and live Collect modal increments automatically, clearing stale collection/gallery cache and auto-refreshing Collections & Gallery in the background.",
      "Marks Set & Pro Advent Calendar dailies complete as soon as today's cooldown timer (e.g. next door countdown or 'Come back tomorrow') appears, keeping them checked across tabs until the next daily reset.",
    ],
  },
  {
    version: "3.1.1",
    title: "v3.1.1: Suggested Gameweek Plan, Live Craft Overlay, pjampjam Pro Ref & Set Auto-Fill",
    items: [
      "Promoted Lineups to #1 default tab opening directly on Suggested -> Gameweek Plan: shows Strong/Solid lineups upfront while packing remaining active cards into collapsed 0-Energy free XP fills with a segmented roster bar, honest bench reasons, 1-click Skip Locked banner, fixed Arena Go links, and unified XP & Buys context.",
      "Added a draggable read-only Live Craft Advisor overlay & floating card badges on sorare.com/nba/essence/{rarity} displaying Best Team Odds, Top Players, Teams Ruled Out (0%), Best Face-Down Slot, live Clue Balances, Division/Nationality clues + EVOI, promo event timers, Keep Best 5 EV, 20% Refund break-even, and Reshuffle EV.",
      "Made pjampjam Pro (Floor + Matchups) the global default Lineup Reference alongside multi-game CV stability, Set single-game clamping, -0.05 Monte Carlo teammate correlation, and 'Why weren't other players picked?' omission notes.",
      "Added a Primary-only Market Credits Helper (50% / 100% caps, 14d/45d resale locks, -5% fee resale flip math), green Set Gems pill beside Set Essence, instant Essence / XP Reserve / Boost Cooldown / Advent sync, Set Squad 1-day lock, and auto-completed unfillable Daily Pick'ems.",
      "Rebuilt Auto-Fill & Set Scrap card matching with live GraphQL skinEdition/cardSet sync and unified <video>/UUID React fiber stamping so Holo (+10%), Four Suits (+15%), Eclipse/Action Shot (+20%), and Legendary (+30%) cards place accurately, plus Keep 1 Best / Boosted Only strategies and injured-star 5E scrap protection.",
    ],
  },
  {
    version: "3.1.0",
    title: "v3.1.0: Sorare OAuth Sync, Portfolio & Cash Flow Tracker, Live Standings & Smarter Lineups",
    items: [
      "1-Click Sorare OAuth2 Login & Cross-Device Cloud Sync: unlocks OAuth Mode (50-card pages, Set pack odds) without needing an API key, notifies you if OAuth expires, and syncs card tags, settings & rosters across PCs.",
      "All-Rarity Portfolio Value & Account History: track All Pro or per-rarity values, click-and-drag region zoom with top history brush, >36h offline gap dashed lines, live USD <-> EUR FX, Liquidity & Health, Holdings & Deals Ledger, and OAuth wallet cash flows.",
      "Live Lineup Standings & Rank Badges: clickable header LIVE #rank/score pill, Pro Progress Live Standings summary with paying count, plus Upcoming Lineups rank/score pills across Sorare NBA and locale routes.",
      "Smarter Lineups, Set Scrap & Accurate Quests: Cross-Rarity Lobby Rules, ESPN NBA minutes & OUT-star usage calibration, 2,000-sim Monte Carlo odds, progressive XP Boost Advisor, Auto-Fill stepper, guarded Set Duplicate Scrap HUD, 3-way Set Game Days, Collect modal sync, Bargains Quest Sniper alerts, and Local Storage usage/history reset controls.",
    ],
  },
  {
    version: "3.0.0",
    title: "v3.0.0: Portfolio & P&L Charts, Wrapped, Shareable Cards, On-Page Dailies & Liquid Glass UI",
    items: [
      "Added Daily Portfolio Value & P&L tracking in Gallery: daily local floor snapshots with Day/Week/Month charts, Sorare acquisition P&L (Biggest Spend, Best Auction Won, Best Trade, Exclude current-season mints toggle), and per-player recent market sale charts.",
      "Added 1-click 16:9 PNG exporters for Pro Optimal Lineups, Set Solo/Squad teams, Game Week Recaps, and a multi-slide Sorare NBA Wrapped modal (Regular Season / Playoffs / Year-End).",
      "Added local + optional Cloudflare Workers/D1 Card Tags (Keep / Sell / Core / Trade), Saved Roster presets in Lineups, 1-time Sorare profile verification auth, and public gallery tag overlays on sorare.com.",
      "Added the on-page bottom-right Dailies & Daily Missions checklist (Set Free Daily Pack in Daily Solo, Set Solo, Daily Pickers, Daily Missions) with default-ON tracking toggle, 1-click Sync, and manual mobile check-offs that auto-reset at 07:00 UTC.",
      "Redesigned the side panel with a Liquid Essence Glass Tube (optional milestone lines in Settings), username-first top bar, Hoops Hairline logo, 5-card artwork preview strips, Smart Lineup Helper drawer stepper, Guides & Strategy Hub, Try Demo mode, Alt+Shift+S shortcut, and a daily GitHub Releases update checker.",
    ],
  },
  {
    version: "2.7.4",
    title: "v2.7.4: Set | Pro Switch, Your Lineups & New Look",
    items: [
      "New Set button left of Limited: one tap and Lineups, Gallery and duplicates switch to your Set cards, packs and Squad.",
      "Current Pro Progress shows your real lineups with live rank and points, read from your logged-in Sorare tab.",
      "Cleaner layout with quick-jump chips; green means rewards, light gray means Set.",
      "Special shop packs (like Emirates Cup Platinum) get odds automatically; Gallery hides sealed cards; Sealing Deal Finder is in Deals.",
      "Fixed: Set Essence reading, Squad reward packs in the shop list, missing pack odds. Your API key is now encrypted on this device.",
    ],
  },
  {
    version: "2.7.3",
    title: "v2.7.3: Sealed Cards & Inactive Players Fix",
    items: [
      "Cards you seal on sorare.com drop out of lineup suggestions right away (the extension reads the sealed state from your open Sorare tabs).",
      "Players with no NBA games this season (their L10 is from last season) are no longer suggested and lose the hot-form / On Fire tags; the Gallery marks them \"No games this season\".",
      "Players without a team (free agents) no longer count as having a game.",
    ],
  },
  {
    version: "2.7.2",
    title: "v2.7.2: Live Daily Pickers, Double-Double Odds, Sealing Deal Finder",
    items: [
      "Daily Play now syncs Sorare's real daily pickers: open Sorare's missions page once a day (Go) and the panel shows today's pickers (e.g. Double Double Picker instead of Rebounds). Scan missions does it on demand.",
      "Double-double and triple-double odds from each player's season (ESPN double-double counts plus points / rebounds / assists); stat pickers (rebounds, assists, ...) read their target and star cap from Sorare.",
      "New Sealing Deal Finder (Gallery, Pro cards): cheapest market cards with Sorare's live Sealing Points (colored badge), price and points per euro, plus a budget planner.",
    ],
  },
  {
    version: "2.7.1",
    title: "v2.7.1: Fixed Support Link",
    items: [
      "Fixed: the Support / Trade Cards button opened a Sorare \"Page not found\". It now opens my club (sorare.com/nba/my-club/pjampjam).",
    ],
  },
  {
    version: "2.7.0",
    title: "v2.7.0: Daily Play Guide, Real Rewards, Set Solo Fast Finish, Squad, Packs & Duplicates",
    items: [
      "Set Solo game days: Only today, Prioritize today (fast finish) or Best of today + tomorrow. A Solo stage completes as soon as your scores reach the target, so Prioritize today shows the chance today's players finish it alone.",
      "Duplicate Sell Advisor now checks all your Set cards, keeps 2 copies per player by default (choose 1-3) and holds extra copies of injured or young / rookie players whose value may rise.",
      "Your current lineups are sorted from highest to lowest potential.",
      "The Vault & Sealing guide only shows for Pro cards (Sorare has no Common Vault).",
      "New Duplicate Sell Advisor (Gallery): flags extra copies to sell (Pro, at the Instant Buy floor) or scrap (Set), never Shiny / Holo, sealed or in-lineup cards.",
      "New Pro Progress (Lineups, Pro): live rank of each open lineup vs the reward and cash places, plus a Game Week history saved on this device.",
      "New Pack & Mission Advisor (Set): free Daily Pack reminder, Bronze+ progress, Live Today packs and each pack's chance of a 3★+ / 4★+ card (live slot odds).",
      "Squad Activity now shows the best 3 teams whose scores add up to the stage total, and how many points they still need.",
      "Fixed: Set Essence (purple) was saved as Limited Essence when you switched Sorare to Set.",
      "Fixed: Scan not-owned failed with \"Duplicated root field: team\".",
      "New Squad Activity (Set): press Scan squad with your Sorare Squad page open to see who has a team in the live stage, who still needs one, and how far the squad is from its target.",
      "Daily Play: \"Scan not-owned / refresh slate\" button. It shows how many not-owned players loaded, and why if the scan failed.",
      "Fixed: after today's picker games tip off, the panel clearly says it is showing the NEXT Daily Picker (opens at the 07:00 UTC reset). The slate also refreshes every 10 minutes.",
      "Fixed: not-owned players stayed empty after Chrome restarted the extension in the background (the API key was not loaded yet).",
      "Fixed: League Collect quests now use Sorare's real milestones for each quest (e.g. Non Playoffs 20 / 35, not 20 / 25), with the right Essence per step.",
      "New Daily Play guide: Pro Daily Picker (3 picks), Rebounds Picker (1.5 stars or less, 5+ rebounds) and the Set Daily Picker, each with Best odds, Safe and Risk / upside picks.",
      "Filter picks by Mine, Not owned or All. Not-owned players are grayed (Sorare only lets you pick your own cards). Risk picks flag hot form, a star teammate OUT and big minutes.",
      "Pro lineups: switch between Max projection, Safe floor and High ceiling; each lineup shows its likely score range.",
      "Fixed: game schedules (Game Week game counts, Vegas lines, the daily slate) were empty because ESPN stopped answering multi-day requests; the extension now asks day by day.",
      "Daily Picker shows your own cards first; up to 3 better picks you don't own appear grayed as Not owned.",
      "Works without an API key again: the gallery loads in smaller pages that fit Sorare's no-key limit.",
      "Recommended Entry now splits Reward odds (Essence or cash) from real Cash $ odds, and lists each contest's live reward tiers from Sorare (cash only for the top ranks, then Essence, then XP).",
      "Daily Picker follows Sorare's live rule: only players from today's games before the 07:00 UTC reset, including players you don't own.",
      "Set Solo builds full 5-card teams under the 16-star cap (up to 4) with Apply, Go, card boost and odds for the Hot Streak steps (150, 180, 210, 240).",
      "Set teams only use players with a game on today's slate.",
    ],
  },
  {
    version: "2.6.10-exp.M4",
    title: "Experimental M4: New Side Panel Tools",
    items: [
      "Live timers on the Lineups tab: Game Week cutoff and Daily Reset (07:00 UTC), plus a cutoff reminder switch.",
      "Settings has an Alert & Price Tracker: price surge (sell opportunity) threshold, injury, watchlist, cutoff and daily reset alerts, browser notifications, a test button and a recent alerts feed.",
      "Synced lineups show floor/ceiling, boosts, risk and edit notes, how old the page sync is, and a button to refresh it from Sorare. Empty ghost lineups are hidden.",
      "Recommended Entry shows the contests side by side; a Focus strength grade panel rates your cards for the chosen format.",
      "Go buttons next to Apply and Pin open the right Sorare page (Pro, Arena, Set Solo, Set Squad). Builders show up to 5 lineups where the contest allows it.",
      "Gallery: Vault & Sealing guide (live points, sealed cards, 14-day unseal cooldown, delist and lineup-cancel warnings). Seal advice keeps lineup players. Stars marked est. when Sorare's rating isn't loaded.",
      "Set: only Solo (incl. Hot Streak, up to 4 teams) and Squad (1 team). Buttons restyled green-to-blue with outlines.",
    ],
  },
  {
    version: "2.6.9-exp.M3",
    title: "Experimental M3: Live Sorare Data",
    items: [
      "Star ratings now come from Sorare itself (player gameplay tier), so lineup star totals match the lineup editor and legal lineups no longer get false cap-fix swaps.",
      "Vault / sealing points use Sorare's live value for each card; sealed cards are read from Sorare and kept out of lineups.",
      "Projections use real Vegas lines (implied team totals, blowout risk) and count back-to-backs and games inside the current Game Week only.",
      "Set rules updated: Arcade up to 4 teams and Squad 1 team, both with a 16-star cap (the old 120 rule is gone).",
      "Background alert tracker and browser notifications are ready (GW cutoff, daily reset at 07:00 UTC, price surges, injuries); switches arrive with the M4 UI.",
      "Builder: a second card of the same player can now go in another lineup.",
    ],
  },
  {
    version: "2.6.8-exp.M2",
    title: "Experimental M2: Smarter Lineup Math",
    items: [
      "Swap suggestions explain themselves: hover the info icon to see why. A points-losing swap only appears when your lineup is over the star cap.",
      "Recommended Entry compares In-Season, Classic and Arena side by side by cash odds and payout EV, and never recommends a contest you have under 5% cash odds in.",
      "Cards already in another synced lineup are locked out of new builds. A player with no game this slate is never drafted (counts 0, not 25%).",
      "Projections now carry floor/ceiling ranges and Vegas, back-to-back and blowout adjustments (fed live in M3).",
      "Vault points use Sorare's real 1/2/5/20/50/200 sealing tiers (estimated); sealed cards are never suggested for lineups.",
      "Classic Limited entry limit corrected to 3 (live). Craft EV no longer overstates pools with unpriced cards.",
    ],
  },
  {
    version: "2.6.7-exp.M1.1",
    title: "Experimental M1.1: Lineup Sync Keeps Up With Your Edits",
    items: [
      "Fixed: after editing a lineup on Sorare (e.g. swapping a player), the synced lineup now updates. Board pages that show your lineup also sync, using Sorare's own lineup id.",
      "Synced lineups are updated one by one, so a page showing only 1 of your lineups no longer wipes the others.",
      "Lineups are labelled with Sorare's real competition (e.g. Classic Limited Contender, 11 stars) instead of a guessed Arena format.",
      "Experimental builds show a red version badge.",
    ],
  },
  {
    version: "2.6.7-exp.M1",
    title: "Experimental v2.7.0 M1: Working Sorare Links & Reliable Lineup Sync",
    items: [
      "Open Sorare Arena to Sync now opens the current Game Week's Arena lineups page (no more /nba/arena 404); Open Pro Play and Live Competition Rooms use verified Sorare NBA routes.",
      "The background now blocks known-404 Sorare routes, and lineup highlight can open a verified Sorare page first (groundwork for Go buttons).",
      "Arena lineup sync ignores status badges like Late Swap / 4/5 Locked and restores names shown in ALL CAPS (DeMar DeRozan, LeBron, LaMelo).",
    ],
  },
  {
    version: "2.6.6",
    title: "Live GW Cutoffs, Arena Open Lineup Sync & Market Buy Upgrades",
    items: [
      "Calibrated Pro & Arena lineup odds and Est. Rank against the latest closed Sorare Game Week cutoffs and field win rates (comparing e.g. In-Season 55% paid vs Classic 11% paid vs 50% Arena pods).",
      "Added Safe-Mode openedSo5Lineups querying plus automatic live Sorare Arena / Play DOM sync so submitted lineups populate Current Open Lineups & Upgrade Swaps immediately with a 1-click Open Sorare Arena CTA.",
      "Fixed Lineup Buy Advisor Safe-Mode market scans with best_value DESC starter discovery, unlocked 2-Card Cap Re-Allocator Combos even when 1-for-1 swaps are capped, upgraded Scan Market Buys CTA, and prioritized builder controls over reference drawers.",
    ],
  },
  {
    version: "2.6.5",
    title: "Live 2026-27 Pro/Arena Rooms, Accurate Boosting & Spinner Fix",
    items: [
      "Replaced retired Pro Daily Pickup (120 + MVP) with live 2026-27 Pro & Arena Star-Cap modes (Champion 16★, Contender 11★, Arena Champ 15★, Arena Contender 12★, Uncapped) plus U23 / Veterans sub-room filters.",
      "Updated the Best Boosting Guide to match verified 2026-27 rules (flat +5% In-Season, up to +5% Team Collection, Card XP halved on sale, Scarcity mix & Vault boosts, no Captain in Pro) and added a Live Competition Rooms directory.",
      "Added rebuild toast feedback on Auto-Build Best Pro Lineups and fixed Team Collections batch buttons so only the clicked button (Top 3, Load 26-27, or Load All) shows the loading spinner.",
    ],
  },
  {
    version: "2.6.4",
    title: "Real Essence Quests Only + Any-Year Team Hunter",
    items: [
      "Removed phantom +150E/+350E/+500E preset payouts from Team Collections so the Collections tab tracks only verified Sorare Essence sources (Live League Quests & Full Team +2,000E).",
      "Promoted Real Essence Quests (Quick Finder) to the top of Collections with Wallet Cash checks against the #1 real Quest cost.",
      "Moved Team Collections into its own Bonus % & Any-Year Hunter section with Top 3, Load 26-27, Load All, Active 26-27 <-> All Years toggle, and Min Card floor sorting.",
    ],
  },
  {
    version: "2.6.3",
    title: "Draft 26' 1ST Buy & True Ending-Soon Auctions Fix",
    items: [
      "Added targeted Draft 26' Top-30 rookie PrimaryOffer and <1h auction discovery so 1ST Instant Buys (EUR 3.49+) no longer get hidden behind cheaper vets.",
      "Switched live auction sorting to Sorare's real sale.end_date ASC field so auctions ending within <1h populate reliably in both Deals and League Quests.",
      "Kept top Instant Buy and <1h Auction picks independently per Quest so 1ST BUY rows never crowd out live auctions.",
    ],
  },
  {
    version: "2.6.2",
    title: "Sorare NBA Essentials Rebrand, <1h Auctions & Instant Buy Fix",
    items: [
      "Renamed extension & repository to pjampjam's Sorare NBA Essentials (sorare-nba-essentials) so Sorare and NBA sit front and center.",
      "Auction seeker now filters out auctions with >1h left so early 0-bid starting prices don't look artificially cheap.",
      "Switched 1ST Instant Buy & team collection pricing to grouped SingleSaleOffer / PrimaryOffer discovery so Instant Buy floors populate reliably.",
      "Added Load 26-27 alongside Top 3 / Load All with clear rate-limit timing notes, Stop button, and full-row clickable Quest & Collection headers.",
    ],
  },
  {
    version: "2.6.0",
    title: "Exact Scoring & Clean Community Feedback",
    items: [
      "Removed the obsolete +20% Captain bonus from Champion (16★) and Contender (11★) calculations so projections match Sorare NBA's live positional scoring.",
      "Daily Pickup (120 + MVP) now marks the cap-free superstar slot accurately without artificial score inflation.",
      "Added this in-app What's New dialog plus 1-click Send Feedback links to report bugs or request NBA features.",
    ],
  },
  {
    version: "2.5.0",
    title: "Multi-Season Longevity, 2-Card Swap & Setup Backup",
    items: [
      "Added 2-Card Cap Re-Allocator combo swaps (downsize one slot + buy a higher-tier star under your cap).",
      "Automatic October season rollover support for upcoming 2027-28+ NBA seasons.",
      "Export / Import JSON setup backup inside Settings (excludes personal API keys).",
    ],
  },
  {
    version: "2.4.0",
    title: "4+1 Classic Rule, Dual Buy Advisor & Pro UX",
    items: [
      "Added 3-way Season Rule switcher (4 In-Season + 1 Classic default, 5/5 In-Season, Any Season).",
      "Dual Buy Advisor comparing Best 1-Slot Classic steals vs. In-Season upgrades by +Pts/EUR, Max Pts, or Quest Synergy.",
      "Ctrl+K Quick Search Command Palette, Compact/Cozy density toggle, and 2-Player Head-to-Head Compare.",
    ],
  },
];

export function WhatsNewModal({ version, onClose }: WhatsNewModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }

    const onCloseEvent = () => onClose();
    dialog.addEventListener("close", onCloseEvent);

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
    }
    return () => {
      dialog.removeEventListener("close", onCloseEvent);
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="whats-new-title"
      {...({ closedby: "any" } as Record<string, string>)}
      className="glass-chrome max-h-[88vh] w-[calc(100%-24px)] max-w-md overflow-y-auto rounded-2xl p-4"
    >
      <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h2 id="whats-new-title" className="text-sm font-semibold text-slate-100">
            What&apos;s New (v{version})
          </h2>
        </div>
        <button
          type="button"
          autoFocus
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-slate-100"
          aria-label="Close release notes"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2.5">
        {RELEASE_HIGHLIGHTS.map((rel) => (
          <div
            key={rel.version}
            className="rounded-xl border border-white/10 bg-inset p-3"
          >
            <div className="mb-1.5 flex items-center gap-2">
              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                v{rel.version}
              </span>
              <span className="text-xs font-semibold text-slate-100">
                {rel.title}
              </span>
            </div>
            <ul className="space-y-1 text-[11px] leading-relaxed text-slate-300">
              {rel.items.map((item, idx) => (
                <li key={idx} className="flex gap-1.5">
                  <span className="text-emerald-400">-</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-3 rounded-xl border border-sky-400/25 bg-sky-500/10 p-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-200">
          <Wrench className="h-3.5 w-3.5" />
          Feedback, Bugs &amp; Requests
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
          Found a bug, quest mismatch, or have a feature idea? Open a GitHub Issue
          directly or message <strong>{SUPPORT_DONATION_INFO.sorareHandle}</strong>.
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              void openInActiveTab(SUPPORT_DONATION_INFO.feedbackUrl);
              dialogRef.current?.close();
            }}
            className="jam-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Send Feedback / Bug
            <ExternalLink className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              void openInActiveTab(SUPPORT_DONATION_INFO.githubUrl);
              dialogRef.current?.close();
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-inset px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-amber-400/40"
          >
            View on GitHub
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </div>
    </dialog>
  );
}
