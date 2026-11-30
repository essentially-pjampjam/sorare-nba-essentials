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
    version: "3.1.0-exp3",
    title: "v3.1.0-exp3: Startup Cache Auto-Prune, Lazy Modals & Storage Sync Polish",
    items: [
      "Automatically prunes expired 10m cache entries on background worker boot, install, and browser startup to keep local storage lean.",
      "Lazy-loaded Support and Tier Editor modals out of the eager Side Panel entry bundle and wired async storage-bar refresh on Clear 10m Cache & Reset Local History.",
    ],
  },
  {
    version: "3.1.0-exp2",
    title: "v3.1.0-exp2: Live Standings Pill, Portfolio Gap Lines & Storage Controls",
    items: [
      "Live Lineups now surface #rank and score directly in a clickable top-bar LIVE pill, Upcoming Lineup headers, and a Live Standings summary bar inside Pro Progress (with paying-spot tracking and Apollo/locale URL fallbacks).",
      "Portfolio charts now show subtle dashed lines across >36h offline snapshot gaps and clearly flag when trade history is capped at recent pages.",
      "Added Local Storage usage tracking & safe Reset Local History (Settings -> Data), a one-click Reconnect Sorare banner when OAuth sessions expire, and faster cold Side Panel startup (800ms hydration timeout).",
    ],
  },
  {
    version: "3.1.0-exp1",
    title: "v3.1.0-exp1: Bargains Quest Sniper Tags, Guides & Release Candidate Polish",
    items: [
      "Populated questLabels on all scanned Market & Deal listings so Non-Playoffs and Conf Finals Sniper Watchlist alerts and Lineup Buy Synergy badges fire accurately.",
      "Updated Guides & Strategy Hub (Set Shiny +10% / Holo +20%, Minutes & Usage math transparency, accurate Local-First Privacy FAQ), Settings, Lineups empty states, and Chrome Web Store metadata.",
    ],
  },
  {
    version: "3.0.1-exp21",
    title: "v3.0.1-exp21: Accurate Collect Quests, Smarter Minutes/Usage Odds & Set GW Timing",
    items: [
      "Collect Essence Quests now keep credit after selling 1st-owner cards (high-water tracking + live Synced from Collect modal/Apollo sync) so targets never regress and sold players aren't re-recommended.",
      "Minutes & Teammate-OUT Usage Calibration: NBA minutes per game (32+ MPG starter stability vs <18 MPG variance) and OUT-star usage bumps (+5%/+8%) now refine Pro & Set projections, CV spread, and Reward/Cash odds.",
      "Reworked Set Game Days into 3 clear choices for both Solo & Squad (Only today | Today + tomorrow | All days (GW)), fixed duplicate Common copies crowding out 16-star anchors in DFS, removed fake Daily Boost checklist items, sped up Essence counter detection, suppressed redundant OWNED pills on your own Gallery/Lineups pages, and hid Wrapped buttons ahead of release.",
    ],
  },
  {
    version: "3.0.1-exp20",
    title: "v3.0.1-exp20: Zoomable Portfolio Brush, Exact Hover, Persistent Sync & Cash Flow",
    items: [
      "Fixed the Account History & Live Value chart hover offset (exact 1:1 ResizeObserver pixels), added floating Date + Value + Delta tooltips, added click-and-drag region zoom + double-click reset, and added a top History Brush scrollbar so dense 1H / 1D dots never crowd while you pan freely back to your Sorare join date.",
      "Upgraded Scan P&L into Sync Portfolio: prices missing Pro rarity floors automatically (preserving them across 10m cache expiry), snaps a Live Value dot on scan, saves P&L & deals persistently in local storage for instant load on reopen, and shows a clean blurred teaser gate before your first sync.",
      "Added Account Deals & Wallet Cash Flow cockpit + Holdings | Deals ledger: pulls public paginated Sorare NBA buys, auction wins, sales & P2P trades (zero OAuth required) plus OAuth/API-key Deposited, Withdrawn, Cash Rewards & Fees totals.",
    ],
  },
  {
    version: "3.0.1-exp19",
    title: "v3.0.1-exp19: CS2-Standard Portfolio Charts, Live USD/EUR Toggle & Cross-Rarity Lineup Rules",
    items: [
      "Upgraded Portfolio charts to CS2-inventory tracking standards: real time-scaled X-axis, 24H-to-ALL ranges with selectable 1H / 1D / 1W / 1M / 1Y dot buckets, 72h hourly intraday snapshots, ATH Peak & drawdown %, Net Cash after 5% Sorare fee, Liquidity & Health breakdown (Tradable / Vault / In-Lineups / 0G Stagnant / Top-3 concentration), sortable Holdings Ledger, and CSV export.",
      "Fixed USD <-> EUR toggle across Gallery floors, Portfolio charts, Duplicate sell values, Cost Basis, Unrealized P&L & Realized Sales using Sorare's live EUR/USD FX ratio so toggling currency updates every number immediately without blanking the chart.",
      "Added live Sorare NBA Cross-Rarity Lobby Rules in Lineups: Super Rare lobbies can include eligible Unique cards under Lobby Rules (0-5 each) or stay strict 5/5 with Exclusive Only (Limited/Rare/Unique stay strict 5/5), plus All Pro Mix sandbox mode and automatic top-bar rarity sync.",
    ],
  },
  {
    version: "3.0.1-exp18",
    title: "v3.0.1-exp18: All-Rarity Portfolio Cockpit & Hide Unselected Fix",
    items: [
      "Upgraded Portfolio Value & P&L into a full All-Rarity + Per-Rarity cockpit: toggle All Pro or individual rarities, view the Pro Rarity Mix allocation bar, switch between Live Value (7D-All) and Account History (back to your Sorare join date & earliest buys), compare Cost Basis vs Unrealized P&L vs OAuth Realized Sales, click Top Gainers / Biggest Drops, and see clear historical accuracy caveats.",
      "Fixed Hide unselected on screen in the Set Scrap HUD so unticking always restores hidden cards and ticking never blanks out a page that has 0 selected cards visible.",
    ],
  },
  {
    version: "3.0.1-exp17",
    title: "v3.0.1-exp17: Calibrated Set Scrap Essence Values & Live Sync",
    items: [
      "Calibrated Set Scrap Essence estimates to match Sorare Set NBA's real gameplayTier x edition payouts (DNP 5E, Roster 20E, Key/Impact 200E, Key+ 630E, Star 2,000E, Star+ 4,500E, GOAT 10,000E; Shiny +25% / Holo +50%), instead of using outdated star estimates (500E/240E) or inflating OUT DNP stars.",
      "Added live peer-tier calibration plus chrome.storage.onChanged auto-refresh so scanning cards on Sorare updates the Side Panel and floating HUD totals in real time.",
    ],
  },
  {
    version: "3.0.1-exp16",
    title: "v3.0.1-exp16: Set Scrap Cards #2+ Selection Fix",
    items: [
      "Fixed Set Scrap skipping Card #2+ after Card #1 entered selection mode: stopped ancestor confirm-bar checks from flagging Sorare's shared gallery column beside the bottom sticky Scrap bar, kept stamped card cells scoped to 1 card, prioritized __reactFiber$ + deeper Shiny foil stamping, and verified per-card numeric footer clicks cleanly.",
    ],
  },
  {
    version: "3.0.1-exp15",
    title: "v3.0.1-exp15: Live-DOM Set Scrap Safety Fix & Calm Editorial Wrapped Polish",
    items: [
      "Critical Set Scrap fix (verified against live Sorare Set gallery DOM): deleted page-level Scrap button matching so Sorare's bottom-middle Scrap confirmation button can NEVER be clicked; targets ONLY Card #1's hover icon button and Sorare's big numeric Essence buttons below remaining duplicate cards via MAIN-world React Fiber slug/edition stamping.",
      "Wrapped MVP & Favorite Player fix: excludes sealed and 0-game-this-season cards when active cards exist so inactive high-L10 cards no longer hijack Top Card, plus added per-rarity Best Craft tracking (Limited / Rare / SR / Unique).",
      "Calmer Spotify-Wrapped presentation: 4.8s readable teaser curtain with countdown bar, 11s Play slide pacing, smoother fade transitions, decluttered header/footer chrome, and WIP-only gating for Wrapped until ready for public release.",
    ],
  },
  {
    version: "3.0.1-exp14",
    title: "v3.0.1-exp14: Set Scrap Auto-Resume Fix, Account History Wrapped Ledger & Teaser Animations",
    items: [
      "Set Scrap Auto-Select fix: walks to the full single-card wrapper so both hover triggers and Sorare's big buttons below each card are clickable, keeps hard safety guards away from the bottom-middle Scrap confirmation button, and adds an automatic Step-1 watcher that auto-resumes selecting the rest as soon as you select 1 card.",
      "Persistent Wrapped Activity Ledger: click Sync History once in Wrapped to store purchases, sales (with OAuth/API key), crafts, rewards, Essence earned deltas, XP drained, Squad #1/carries, Set Solo highest level, and scrapped cards locally so they never need to be re-researched.",
      "Expanded Sorare NBA Wrapped deck: adds Essence & Rarity, Training Room & Sealed Vault (most XP drained, most boosted), Market & Crafts (biggest sale, biggest purchase, best craft), Franchise & Wildcard (favorite team this season, favorite player, sleeper wildcard), and Common/Set Arcade (scraps, Squad carries, Solo level, best pull with exact pack odds).",
      "Spotify-Wrapped-style presentation: teaser reveal curtains announcing what is coming in each slide (with instant tap-to-reveal), directional slide transitions, hero metric count-up, Play/Pause story mode, and clean 2026 neon pink visual styling.",
    ],
  },
  {
    version: "3.0.1-exp13",
    title: "v3.0.1-exp13: OAuth Mode, Set Scrap Fix, Multi-Theme Pickers, Set Lineups Rework & Wrapped",
    items: [
      "OAuth 429 retry + automatic OAuth Mode (3x speed / 5,000 complexity / 50-card gallery pages & Set pack odds when signed in without an API key; optional personal API key remains 60x Fast Mode).",
      "Set Scrap Helper gallery fix: stays in the Set gallery, reveals & clicks ONLY verified per-card Select to scrap / multi-select checkboxes, never opens card detail views or clicks wrong/Holo/final Scrap buttons.",
      "Multi-theme Daily Play Pickers: detects Sharpshooter 3+ 3PM and 13+ stat/threshold themes from Sorare Apollo fields & live ESPN season averages.",
      "Reworked Common / Set Lineups tab (mode-aware header strip, daily slate bar, Set collection filter pills, visual card strips with edition & TODAY/TMRW badges, stage target 150-290, Lock/Exclude, Set presets), calibrated MC 2k Ref, and Sorare NBA Wrapped overhaul (Nov 15 - Jan 5 Year-End + Sneak Peek, YoY Regular Season recap, Post-Finals Champion & Rivalry slide, Manager Personas, and 2026 neon pink palette).",
    ],
  },
  {
    version: "3.0.1-exp12",
    title: "v3.0.1-exp12: Fixed Sorare OAuth Sync, M4 Set Scrap Helper, Auto-Fill & Monte Carlo Odds",
    items: [
      "Fixed the post-OAuth 'Not authenticated' error caused by loadCloudJwt rejecting encrypted JWT storage objects, and added clean 401 session recovery.",
      "M4 Set Duplicate Scrap Advisor & Safe Semi-Auto Helper: edition-aware keep rules (never scrap Holo/Legendary), live cached vs est. scrap Essence previews, and floating Auto-Select HUD with Stop (Esc) and Hide Unselected (never clicks final Scrap).",
      "Lineups Auto-Fill All + Stop stepper on sorare.com lineup drawers (never auto-submits) and 2,000-sample Peak-Game Monte Carlo odds (p10/p50/p90/p95 + Reward/Cash %) on built Pro lineups.",
    ],
  },
  {
    version: "3.0.1-exp11",
    title: "v3.0.1-exp11: Top-Left Header Sorare Sign-In & Custom Worker Subdomain",
    items: [
      "Added a 1-click Sign in / Synced button right next to @username in the top-left of the Side Panel header so Sorare OAuth & Cloud Sync is always one click away.",
      "Switched the hosted M5 sync endpoint cleanly to pps-essentials.workers.dev and auto-migrated any previously saved Worker URL.",
    ],
  },
  {
    version: "3.0.1-exp10",
    title: "v3.0.1-exp10: Live 1-Click Sorare Login, ?card= Detail Tags & Hover Corner Polish",
    items: [
      "Deployed the hosted M5 Cloudflare Worker & D1 sync backend and baked it in as default: click Sign in with Sorare in Settings -> Account with zero URL setup.",
      "Enabled the interactive card Tag button cleanly left of List my Card on both ?card= gallery drawers (/nba/my-cards/cards/limited?card=...) and standalone card pages (/nba/cards/...).",
      "Kept smooth uniform 10px corners on card hover overlay pills, cleared stale overlays when navigating away from galleries, and removed corner clipping around the extension logo.",
    ],
  },
  {
    version: "3.0.1-exp9",
    title: "v3.0.1-exp9: Restore On-Page Floating Dock & Card Overlays",
    items: [
      "Fixed an MV3 content-script bundle regression from 3.0.1-exp8 so the Sorare Floating Dock Anchor, Dailies checklist, card hover overlays, and + Tag buttons load reliably on sorare.com again.",
      "Added a permanent classic-script bundle guard to verify.mjs so shared-chunk imports can never break content_scripts in future builds.",
    ],
  },
  {
    version: "3.0.1-exp8",
    title: "v3.0.1-exp8: M5 Sorare OAuth2 Cloud Sync, Card-Detail Tagging & Active-L5 RW0 Note",
    items: [
      "M5 Sign in with Sorare (OAuth2 + Cloudflare D1): added 1-click Sorare OAuth login and cross-device auto-sync for card tags, non-secret UI preferences, saved rosters, and Wrapped Pro progress history (API keys stay local-only).",
      "On-Page Card-Detail Tagging & Bottom-Right Tiles: moved gallery tile tags to bottom-right, added an inline tag menu left of Sorare's List my Card button on card pages, and eliminated hover/flicker refreshes when updating tags.",
      "Wrap-Downward Hover Overlays: truncated overlay pills stay crisp and grow downwards clear of Sorare's right-side buttons and OUT/GTD badges instead of shrinking.",
      "Sam Merrill / Active-L5 RW0 Protection: active starters with stale RW 0 projections receive a cautious discounted L5/L10 blend with an amber RW 0 · Active L5? warning and Cap-Saver value badges in Lineups.",
    ],
  },
  {
    version: "3.0.1-exp7",
    title: "v3.0.1-exp7: Card Tagging Fix, Header Dock Spacing, Left Gallery Stars & Wrapped Redesign",
    items: [
      "Fixed on-page Pro card tagging on /nba/my-cards/cards/<rarity>?card=... so each card keeps its own slug (no longer tagging every card at once), synced Gallery tags onto sorare.com cards, and styled the on-page tag menu with Gallery's Keep / Sell / Core / Trade palette in a frosted obsidian overlay.",
      "Fixed Header (top_bar) dock detection so the quick launcher detects Sorare's shopping cart, notifications, wallet, and nav controls and anchors cleanly in the open header gap without overlapping.",
      "Moved Gallery star ratings to the left of each player portrait icon, eliminated the 2-line hover flicker on card overlays, and scaled overflowing overlay text cleanly left of Sorare's right-side hover buttons and OUT/GTD badges.",
      "Redesigned the Wrapped top-bar button (wider electric fuchsia-magenta pill, no gold tint) and rebuilt WrappedModal with editorial spotlight posters, MVP player portraits, Reward Hit Rate bar, and arrow-key navigation.",
    ],
  },
  {
    version: "3.0.1-exp6",
    title: "v3.0.1-exp6: Live Sorare XP & Cooldowns, Golden Borderless Stars & Popover Tags",
    items: [
      "XP Reserve & Level-Up Boost Advisor: reads real Sorare card XP progress, applies Sorare's true progressive XP schedule (200 / 400 / 600 / 1000...), detects XP Reserve and card boost cooldowns (6d 21h) on sorare.com, and adds a 1-click Boost Mode shortcut.",
      "Golden Borderless Tiered Stars: unified all stars to pure gold with progressive glow, borderless Vertical/Constellation layouts, 5-point pentagon cluster at 5★, left-side portrait placement in Gallery, and a live 1★..5★ preview strip in Settings.",
      "Popover Card Tags & Smooth Hover Overlays: replaced tag click-cycling with Keep / Sell / Core / Trade menus in both Gallery and sorare.com, fixed /nba/my-cards slug detection, and made truncated overlays expand on hover.",
      "Sidebar-Aware Dock & Wrapped Alignment: defaulted dock to bottom-left beside Sorare's sidebar, added Header top-bar integration next to the cart icon, and matched the Wrapped button cleanly to the tab bar.",
    ],
  },
  {
    version: "3.0.1-exp5",
    title: "v3.0.1-exp5: M3 Visual Refresh, Tiered Star Display, Energy Filter & 4-Tab Settings",
    items: [
      "Applied the new dark-mode logo4 icon set across the extension header, toolbar, and on-page launcher.",
      "Moved card star ratings to top-right with 5 customizable styles (Vertical stack, Constellation shapes, Number + ★, Both, Number only) and progressive tier glow up to 5★ supercharged gold.",
      "Fixed Energy auto-sync persistence from Sorare's sidebar and added Fits My Energy vs. Save For filters in the Energy Boost Advisor.",
      "Fixed hover blur on sorare.com card overlays, isolated overlays by rarity, added 1-click interactive Pro Tag pills on your gallery cards, centered the floating dock (6 anchor presets in Settings), added a sparkling top-bar Wrapped button, and reorganized Settings into 4 clean tabs.",
    ],
  },
  {
    version: "3.0.1-exp4",
    title: "v3.0.1-exp4: M2 Overview Swap Policy, Portrait Tags & Pinned OAuth ID",
    items: [
      "Pinned a permanent extension key in manifest.json so OAuth callback URLs stay fixed across builds.",
      "Gallery card tags (Keep / Sell / Core / Trade) are now Pro-only and appear as a high-contrast pill straddling the bottom edge of each player portrait.",
      "Overview & Live now defaults Upgrade Swaps to Bench Only (with a toggle for All Cards), surfaces legal 2-way Cross-Lineup Mutual Swaps, adds a synced Ref: projection model selector, and matches LineupCardStrip scores to the active model.",
      "Calibrated Smart Consensus (blended_smart) weights to 55% RotoWire projected / 25% L5 / 20% L10.",
    ],
  },
  {
    version: "3.0.1-exp3",
    title: "v3.0.1-exp3: M1 Critical Fixes (Tags, RW 0 DNP, 2-Step Cap Swaps, Dailies)",
    items: [
      "Fixed Settings & Gallery Tag persistence: saved cardTags, savedRosters, cloudSyncWorkerUrl, cloudSyncUsername, dismissedUpdateVersion, and energyBalance no longer revert on save (fixes 1-frame Tag flash in Gallery).",
      "Fixed RotoWire 0.0 (DNP) projections: active-slate players projected at 0 by RotoWire now score 0.0 in Smart Consensus and Sorare Projected with an RW Proj 0 (DNP) warning badge instead of falling back to L5/L10.",
      "Fixed over-cap swap suggestions: standalone swaps never push you over the star cap; dependent moves pair into a clear 2-Step Cap Swap (Free cap -> Upgrade).",
      "Fixed duplicate Set Daily Picker rows and stuck Set Daily Solo on Hot Streak boards in the Dailies popover.",
    ],
  },
  {
    version: "3.0.1-exp2",
    title: "v3.0.1-exp2: Energy Advisor Accuracy, Error Boundary & Workflow Automation",
    items: [
      "Fixed synced Pro In-Season / Classic lineups being misclassified as Arena in the Energy Boost Advisor (preserving In-Season Cash EV), added est. labeling on the Energy cost curve, debounced Energy budget saves, and collapsed the section by default.",
      "Updated ChunkErrorBoundary to show real error details + Try Again for ordinary UI errors instead of masking them as build updates.",
      "Hardened optional Cloud Tag Sync to clear the stored JWT session whenever the Worker URL changes, and updated PRIVACY.md for V3.",
    ],
  },
  {
    version: "3.0.1-exp1",
    title: "v3.0.1-exp1: Energy & Level-Up Boost ROI Advisor",
    items: [
      "Added the Energy & Level-Up Boost Advisor in Pro Lineups -> Upgrades & Schedule: ranks every rostered starter across your Open Lineups and Auto-Built Lineups by cutoff impact (+Reward %, +Cash %, +Podium %) and value (+$ EV and +Essence EV per 100 Energy).",
      "Switch between +1 Lvl, +3 Lvls, +5 Lvls, Milestone (Lv 5/10/15/20), and Max in Budget, or enter your Available Energy pool to get a step-by-step Optimal Energy Allocation Plan and clear High Impact vs. Save Energy badges.",
      "Added automatic recovery when an open Side Panel encounters a stale lazy chunk after an unpacked build update.",
    ],
  },
  {
    version: "3.0.0",
    title: "v3.0.0: Portfolio & P&L Charts, Wrapped, Shareable Cards, On-Page Dailies & Liquid Glass UI",
    items: [
      "Added Skinledger-style Portfolio Value & P&L tracking in Gallery: daily local floor snapshots with Day/Week/Month charts, Sorare acquisition P&L (Biggest Spend, Best Auction Won, Best Trade, Exclude current-season mints toggle), and per-player recent market sale charts.",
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
