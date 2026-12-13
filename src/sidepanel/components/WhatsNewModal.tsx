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
    version: "3.1.1-exp10",
    title: "v3.1.1-exp10: Suggested Gameweek Lineups Default View & 2-Phase Full-Roster Allocator",
    items: [
      "Promoted Lineups to #1 default tab with a new Suggested view (Gameweek Plan | Custom Builder) and 360px-clean sub-tabs (Suggested, My Lineups, Daily, XP & Buys) so your best multi-lineup plan opens first without scrolling.",
      "Upgraded the Gameweek Allocator to show Solid-chance lineups immediately (>=25% In-Season, >=15% Classic, or viable Arena) while collapsing remaining low-odds cards into 0-Energy free XP fill lineups underneath (never weakening core lineups or burning Arena Energy), complete with a segmented roster coverage bar and honest bench reasons.",
      "Fixed Arena Go links on suggested cards to open the active Gameweek Lineups route instead of /ongoing, wired Skip Locked 1-click banner when upcoming lineups are synced, and fed the active Gameweek Plan into XP & Buys boost ROI.",
    ],
  },
  {
    version: "3.1.1-exp9",
    title: "v3.1.1-exp9: Pro Duplicate Sell Restoration & <video>/<svg> Scrap Hardening",
    items: [
      "Fixes In-Season Pro Limited duplicates being mislabeled as Set Shiny/Holo due to XP/In-Season power multipliers so Sell recommendations work cleanly alongside Set Special/Variant scrap protection.",
      "Replaces fragile query string stripping on Common queries with explicit schema flags, fixes >1.50 bonus multiplier corruption, rejects <svg> skeleton placeholders in Scrap mode, and completes <video>/--mask-shape/svg image coverage across all Scrap helpers.",
    ],
  },
  {
    version: "3.1.1-exp8",
    title: "v3.1.1-exp8: Live skinEdition Sync, /compose-team Auto-Fill Fix, Variant Scrap Protection & Sorare Palette",
    items: [
      "Queries Sorare's live NBACard cardSet and skinEdition (skin, variantName, bonus) within the 500 unauthenticated complexity limit, raises Set pagination caps up to 1,500 cards, and bumps gallery_v8 so +15% Four Suits (variant_1), +20% Eclipse, and +20% Action Shot (Franz Wagner variant_2) always keep exact boosts.",
      "Unblocks /compose-team split-pane Auto-Fill search & MAIN-world fiber stamping (allowing panel sticky <header> search inputs, scanning split-pane pickers without <main>, ignoring infinite-scroll [aria-busy=true] progressbars once cards render, fixing Holo double-count on <video>+--mask-shape, matching interchangeable stacked Common copies by UUID, and preventing cand.power=1.000 from hiding +20%/+15%/+10% badges).",
      "Fixes Moussa Diabate Four Suits (+15%) and variant scrap protection unconditionally in both Duplicate Advisor and Set Auto-Scrap (plus P.J. Washington slugs and 2000E Standard 4★ scrap eligibility), and aligns UI badge colors everywhere to Sorare's live palette (Violet Legendary, Amber Holo/Special +20%, Cyan Shiny/Four Suits +15%).",
    ],
  },
  {
    version: "3.1.1-exp7",
    title: "v3.1.1-exp7: Unified Video/UUID Auto-Fill & Scrap Matcher, Special Protection & pjampjam Pro Ref",
    items: [
      "Rebuilt the shared card-tile matcher across Lineup Auto-Fill & Set Scrap using cardsamplepicture UUIDs (<video poster>, video mask, CSS --mask-shape) plus upgraded MAIN-world React fiber stamping (benchObject, skinEdition, numeric bonus, Apollo refs) and fail-closed copy verification so +10% Holo, +15% Four Suits, +20% Prophecy/Eclipse, Full Art, and Legendary cards are matched accurately and never replaced by +0% Standard copies.",
      "Fixed Auto-Fill All getting stuck/halting (HUD cleanup, stepBusy queue, empty [data-field-card] slot opener before <main> scan, pre-click identity/field snapshots to prevent 360ms double-clicks) and added high-tier +20% / Full Art / Legendary scrap hold protection.",
      "Added pjampjam Pro (Floor + Matchups) as the global default Lineup Reference (positional DvP, L5 momentum, starter minutes & safer-floor tilt) configurable in Settings -> Gameplay, plus Carter Jr. thumbnail & honest Usage pill fixes.",
    ],
  },
  {
    version: "3.1.1-exp6",
    title: "v3.1.1-exp6: Lineup Math Audit Fixes & Optimal Multi-Lineup Gameweek Allocator",
    items: [
      "Added Optimal Gameweek Plan inside Recommended Entry & Builder: jointly evaluates 1-lineup vs multi-lineup splits across In-Season Champion (16★), In-Season Contender (11★), Classic Champion/Contender, and Arena Rooms (with Arena toggle, Energy hurdle, and cross-lineup swaps) so 10+ card galleries know when splitting half Champion / half Contender beats playing a single lineup.",
      "Fixed multi-game Set Solo inflation (single-game clamping), added multi-game CV compression (peakSlateCvFactor), aligned recommendBestFormat to correlation-aware stdDev + Arena Uncapped, and upgraded Monte Carlo teammate correlation to exact per-game -0.05 equicorrelation.",
    ],
  },
  {
    version: "3.1.1-exp5",
    title: "v3.1.1-exp5: Live Read-Only Craft Advisor Overlay, Exact 9-Tier Odds & Fixed Essence Links",
    items: [
      "Added a draggable, read-only Live Craft Advisor Overlay & floating per-card badges on sorare.com/nba/essence/{rarity} showing Best Team Odds, Top Best Players, Teams Ruled Out (0% won't be for sure), Best Face-Down Card Slot, and live Clue Balances (including automatic support for newly released future clues) that recalculate automatically as you use Division, Position, 50/50, Best Star Rank, or Event Reshuffle clues.",
      "Auto-detects all active & upcoming NBA crafting promo events with live countdown timers, per-rarity Essence chest balances & Common/Set expiry timers, dynamic 20% (+200E) Refund break-even math from live pull data, and live Sorare NBA tier UI labels (Key+, Key, Reserve+, Reserve).",
      "Fixed the Open Craft URL to https://sorare.com/nba/essence/{rarity} (plus Pool & Essence History links), aligned Draw Types to Sorare's exact 4 live odds tables (Standard 80%, Full Roster 10%, Full Key 5%, Special Star 5%), and synchronized live active craft state directly into the Side Panel Craft tab.",
    ],
  },
  {
    version: "3.1.1-exp4",
    title: "v3.1.1-exp4: Card Factory Craft Overhaul & Auto-Fill Lineup Idle Fix",
    items: [
      "Fixed Set / Pro Auto-Fill sitting idle without placing cards: blocks global header search hijacking, supports Set inline pickers, auto-opens empty lineup slots when needed, clicks inner card buttons cleanly with pointer/mouse events, and adds edition fallback + real placement verification.",
      "Upgraded Craft Advisor for Card Factory: added Draw Type modes (Standard, Special T2+, Aim for Star, Full Star), NBA Division & Nationality clues + EVOI, live Star Ratings & 1ST Collect Quest badges, single-player un-exclude chips, Keep Best 5 EV lift, 10% Essence Refund break-even threshold, and Post-Pick Shuffle / Snowglobe Reshuffle EV.",
    ],
  },
  {
    version: "3.1.1-exp3",
    title: "v3.1.1-exp3: Green Set Gems Layout, Async Edition Auto-Select & Reactive Credits",
    items: [
      "Moved Set Gems to the Essence progress bar row with Sorare's green Gem icon so the header never clips, and improved green Gem SVG detection.",
      "Fixed the Auto-Select drawer timing race so Holo, Shiny, and Legendary slots await React-fiber edition stamping before clicking card tiles.",
      "Made Market Credits hydrate live after scan/sync, added EUR <-> USD cross-currency math, a pre-scan Credits callout, per-rarity XP Reserve + inline Sync button, live Advent/Cooldown updates, cleaner Overview layout, and bridged unfillable Daily Pick'em counts to Dailies.",
    ],
  },
  {
    version: "3.1.1-exp2",
    title: "v3.1.1-exp2: Protect Injured / DNP-Tier Superstars from 5E Scrap Traps",
    items: [
      "Detects injured stars whose live Sorare tier temporarily dropped to DNP (1★ / 5E) while L10 remains star-level (e.g. Paolo Banchero, Anthony Edwards), displaying Temp vs Normal L10 stars in Gallery and estimated healthy scrap Essence in Set Duplicate Advisor.",
      "Automatically places those duplicates on Hold across ALL Set Keep Strategies (including Keep 1 Best and Boosted Only) so Auto-Select Scrap never flags a star for 5E unless you explicitly uncheck protection.",
    ],
  },
  {
    version: "3.1.1-exp1",
    title: "v3.1.1-exp1: Instant Account Sync, Market Credits Helper, Pro Daily Play & Edition Auto-Fill",
    items: [
      "Instant Account State & Set Gems Sync: reads Essence, Set Gems (shown beside Set Essence in header), XP Reserve, Market Credits, Advent Calendar doors, and Card XP Boost Cooldowns directly from open Sorare tabs.",
      "Primary-Only Market Credits Helper (Deals): evaluates 50% and 100% Market Credits on Primary Auctions & Primary Instant Buys only (secondary sales excluded; 14d/45d resale lock noted) for Best Resale Flip (after 5% fee), Best for Lineups, or Best 1ST Quests.",
      "Pro Daily Play Top-Level Tab & XP Reserve Clarity: Daily Play sits right beside Overview/Builder/XP & Upgrades; Overview shows a Quick XP Reserve strip; XP & Upgrades opens expanded with an Active Boost Cooldowns list.",
      "Smarter Explanations, Duplicate Keep Strategies & Auto-Select Fix: adds 'Why weren't other players picked?' under Pro/Solo/Squad lineups, Keep 1 Best / Boosted (>=+5%) Only scrap strategies (always keeping >=1 copy per player), color-coded LEG/HOLO/SHINY edition tags, exact edition matching during Auto-Select Lineup, Set Squad 1-day lock, December Advent Calendar reminders, and auto-completed unfillable Daily Pick'ems.",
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
            className="rounded-xl border border-white/10 bg-[#0b101b] p-3"
          >
            <div className="mb-1.5 flex items-center gap-2">
              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300"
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
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-[#0b101b] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-amber-400/40"
          >
            View on GitHub
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </div>
    </dialog>
  );
}
