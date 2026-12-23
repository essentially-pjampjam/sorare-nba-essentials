import {
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Gamepad2,
  KeyRound,
  LogOut,
  Palette,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { normalizeCloudWorkerUrl } from "../../calculators/cardTagsMath";
import {
  APP_THEMES,
  DEFAULT_CLOUD_SYNC_WORKER_URL,
  RARITIES,
} from "../../shared/constants";
import type {
  CloudAuthChallenge,
  LauncherPosition,
  ProjectionSource,
  Rarity,
  StarDisplayMode,
  StorageUsageInfo,
  UserSettings,
} from "../../shared/types";
import {
  cloudDeleteAccount,
  cloudLogout,
  cloudOAuthLogin,
  cloudSyncNow,
  getStorageUsage,
  resetLocalHistory,
  startCloudAuth,
  verifyCloudAuth,
} from "../api";
import { AlertSettingsSection } from "./AlertSettingsSection";
import { StarRatingBadge } from "./StarRatingBadge";

type SettingsTabId = "appearance" | "gameplay" | "account" | "data";

const STAR_MODE_OPTIONS: Array<{ id: StarDisplayMode; label: string; hint: string }> = [
  { id: "vertical", label: "Vertical Stars", hint: "Top-down vertical stack with half-star" },
  { id: "constellation", label: "Constellation", hint: "Triangle (3★), Square (4★), Star cluster (5★)" },
  { id: "number_star", label: "Number + ★", hint: "Classic compact badge (e.g. 3.5★)" },
  { id: "both", label: "Stars + Num", hint: "Visual cluster alongside numeric value" },
  { id: "number_only", label: "Number Only", hint: "Minimalist numeric rating" },
];

const LAUNCHER_POS_OPTIONS: Array<{ id: LauncherPosition; label: string; gridArea: string }> = [
  { id: "top_center", label: "Top", gridArea: "col-start-2 row-start-1" },
  { id: "top_bar", label: "Header", gridArea: "col-start-3 row-start-1" },
  { id: "middle_left", label: "Mid L", gridArea: "col-start-1 row-start-2" },
  { id: "middle_right", label: "Mid R", gridArea: "col-start-3 row-start-2" },
  { id: "bottom_left", label: "Bot L", gridArea: "col-start-1 row-start-3" },
  { id: "bottom_center", label: "Bot Ctr", gridArea: "col-start-2 row-start-3" },
  { id: "bottom_right", label: "Bot R", gridArea: "col-start-3 row-start-3" },
];

interface SettingsModalProps {
  version: string;
  settings: UserSettings;
  focusApiKey?: boolean;
  initialTab?: SettingsTabId;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onOpenTierEditor: () => void;
  onOpenWhatsNew?: () => void;
  onClearCache: () => Promise<void> | void;
  onHistoryReset?: () => void;
  onReloadExtension: () => void;
  onClose: () => void;
}

export function SettingsModal({
  version,
  settings,
  focusApiKey = false,
  initialTab,
  onUpdateSettings,
  onOpenTierEditor,
  onOpenWhatsNew,
  onClearCache,
  onHistoryReset,
  onReloadExtension,
  onClose,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTabId>(() =>
    initialTab ?? (focusApiKey ? "account" : "appearance"),
  );
  const [workerUrlDraft, setWorkerUrlDraft] = useState(() => {
    const raw = (settings.cloudSyncWorkerUrl ?? "").trim().replace(/\/+$/, "");
    if (
      !raw ||
      (/^https:\/\/sorare-nba-essentials-tags\.[^/]+\.workers\.dev$/i.test(raw) &&
        raw.toLowerCase() !== DEFAULT_CLOUD_SYNC_WORKER_URL.toLowerCase())
    ) {
      return DEFAULT_CLOUD_SYNC_WORKER_URL;
    }
    return raw;
  });
  const [cloudChallenge, setCloudChallenge] = useState<CloudAuthChallenge | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [confirmCloudDelete, setConfirmCloudDelete] = useState(false);
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState(() =>
    settings.sorareApiKey?.startsWith("••••") ? "" : (settings.sorareApiKey ?? ""),
  );
  const [showKey, setShowKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [storageUsage, setStorageUsage] = useState<StorageUsageInfo | null>(null);
  const [resetArmed, setResetArmed] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetStatus, setResetStatus] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab !== "data") return;
    let cancelled = false;
    void getStorageUsage()
      .then((info) => {
        if (!cancelled) setStorageUsage(info);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
    if (focusApiKey) {
      window.setTimeout(() => apiKeyInputRef.current?.focus(), 40);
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
  }, [focusApiKey, onClose]);

  const handleSaveApiKey = () => {
    const trimmed = apiKeyDraft.trim();
    if (!trimmed && settings.sorareApiKey) {
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 1800);
      return;
    }
    onUpdateSettings({
      sorareApiKey: trimmed,
      apiKeyPromptDismissed: true,
    });
    setApiKeyDraft("");
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 1800);
  };

  const handleExportBackup = () => {
    const payload = {
      schema: "sorare-essentials-backup-v1",
      exportedAt: new Date().toISOString(),
      theme: settings.theme,
      density: settings.density ?? "cozy",
      currency: settings.currency,
      selectedRarity: settings.selectedRarity,
      craftThreshold: settings.craftThreshold,
      autoOpenOnCraft: settings.autoOpenOnCraft,
      autoOpenOnSorare: settings.autoOpenOnSorare,
      autoShowInPageWizards: settings.autoShowInPageWizards ?? true,
      showEssenceMilestones: settings.showEssenceMilestones ?? false,
      trackDailyTasks: settings.trackDailyTasks ?? true,
      starDisplayMode: settings.starDisplayMode ?? "vertical",
      launcherPosition: settings.launcherPosition ?? "bottom_left",
      showCardOverlays: settings.showCardOverlays ?? true,
      autoPriceTopN: settings.autoPriceTopN,
      projectionSource: settings.projectionSource,
      customProjectionsRaw: settings.customProjectionsRaw,
      milestoneRulesByRarity: settings.milestoneRulesByRarity,
      watchlist: settings.watchlist ?? [],
      alertsEnabled: settings.alertsEnabled,
      cutoffReminderEnabled: settings.cutoffReminderEnabled,
      cutoffReminderMinutesBefore: settings.cutoffReminderMinutesBefore,
      alertPreferences: settings.alertPreferences,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sorare-essentials-backup-v${version}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatus("Exported JSON backup (API key excluded for safety).");
  };

  const handleImportBackup = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<UserSettings> & {
        schema?: string;
      };
      if (!parsed || typeof parsed !== "object") {
        setBackupStatus("Invalid JSON backup file.");
        return;
      }
      const validThemes = new Set(APP_THEMES.map((t) => t.id));
      const validRarities = new Set<Rarity>(RARITIES);
      const validProjectionSources = new Set<ProjectionSource>([
        "pjampjam_ref",
        "blended_smart",
        "sorare_projected",
        "sorare_l10",
        "sorare_l5",
        "custom_csv",
      ]);
      const patch: Partial<UserSettings> = {};
      if (parsed.theme && validThemes.has(parsed.theme)) patch.theme = parsed.theme;
      if (parsed.density === "compact" || parsed.density === "cozy") {
        patch.density = parsed.density;
      }
      if (parsed.currency === "USD" || parsed.currency === "EUR") {
        patch.currency = parsed.currency;
      }
      if (parsed.selectedRarity && validRarities.has(parsed.selectedRarity)) {
        patch.selectedRarity = parsed.selectedRarity;
      }
      if (typeof parsed.craftThreshold === "number" && Number.isFinite(parsed.craftThreshold)) {
        patch.craftThreshold = parsed.craftThreshold;
      }
      if (typeof parsed.autoOpenOnCraft === "boolean") {
        patch.autoOpenOnCraft = parsed.autoOpenOnCraft;
      }
      if (typeof parsed.autoOpenOnSorare === "boolean") {
        patch.autoOpenOnSorare = parsed.autoOpenOnSorare;
      }
      if (typeof parsed.autoShowInPageWizards === "boolean") {
        patch.autoShowInPageWizards = parsed.autoShowInPageWizards;
      }
      if (typeof parsed.showEssenceMilestones === "boolean") {
        patch.showEssenceMilestones = parsed.showEssenceMilestones;
      }
      if (typeof parsed.trackDailyTasks === "boolean") {
        patch.trackDailyTasks = parsed.trackDailyTasks;
      }
      if (
        parsed.starDisplayMode &&
        STAR_MODE_OPTIONS.some((o) => o.id === parsed.starDisplayMode)
      ) {
        patch.starDisplayMode = parsed.starDisplayMode;
      }
      if (
        parsed.launcherPosition &&
        LAUNCHER_POS_OPTIONS.some((o) => o.id === parsed.launcherPosition)
      ) {
        patch.launcherPosition = parsed.launcherPosition;
      }
      if (typeof parsed.showCardOverlays === "boolean") {
        patch.showCardOverlays = parsed.showCardOverlays;
      }
      if (typeof parsed.autoPriceTopN === "number" && Number.isFinite(parsed.autoPriceTopN)) {
        patch.autoPriceTopN = parsed.autoPriceTopN;
      }
      if (parsed.projectionSource && validProjectionSources.has(parsed.projectionSource)) {
        patch.projectionSource = parsed.projectionSource;
      }
      if (typeof parsed.customProjectionsRaw === "string") {
        patch.customProjectionsRaw = parsed.customProjectionsRaw;
      }
      if (parsed.milestoneRulesByRarity && typeof parsed.milestoneRulesByRarity === "object") {
        patch.milestoneRulesByRarity = parsed.milestoneRulesByRarity;
      }
      if (Array.isArray(parsed.watchlist)) {
        patch.watchlist = parsed.watchlist;
      }
      if (typeof parsed.alertsEnabled === "boolean") {
        patch.alertsEnabled = parsed.alertsEnabled;
      }
      if (typeof parsed.cutoffReminderEnabled === "boolean") {
        patch.cutoffReminderEnabled = parsed.cutoffReminderEnabled;
      }
      if (
        typeof parsed.cutoffReminderMinutesBefore === "number" &&
        Number.isFinite(parsed.cutoffReminderMinutesBefore)
      ) {
        patch.cutoffReminderMinutesBefore = parsed.cutoffReminderMinutesBefore;
      }
      if (parsed.alertPreferences && typeof parsed.alertPreferences === "object") {
        patch.alertPreferences = parsed.alertPreferences;
      }
      onUpdateSettings(patch);
      setBackupStatus("Setup imported successfully.");
    } catch {
      setBackupStatus("Failed to parse JSON backup file.");
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="settings-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      className="glass-chrome max-h-[90vh] w-[calc(100%-24px)] max-w-md overflow-y-auto rounded-2xl p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/logo.png"
            alt="pjampjam's Sorare NBA Essentials"
            className="h-8 w-8 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <h2
              id="settings-dialog-title"
              className="text-sm font-semibold text-slate-100"
            >
              Settings &amp; API Fast Mode
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
              <span>pjampjam&apos;s Sorare NBA Essentials</span>
              <span
                className={`rounded px-1.5 py-px font-mono text-[10px] font-medium ${
                  /-exp/i.test(version)
                    ? "border border-rose-400/50 bg-rose-500/15 text-rose-300"
                    : "bg-white/8 text-amber-300"
                }`}
              >
                v{version}
              </span>
              {onOpenWhatsNew && (
                <button
                  type="button"
                  onClick={() => {
                    dialogRef.current?.close();
                    onOpenWhatsNew();
                  }}
                  className="text-[10.5px] font-medium text-sky-300 hover:text-sky-200 hover:underline"
                >
                  What&apos;s New
                </button>
              )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-slate-100"
          aria-label="Close settings"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 4-Tab Settings Navigation */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="mb-3 grid grid-cols-4 gap-1 rounded-xl border border-white/10 bg-[#0b101b] p-1 text-[10.5px]"
      >
        {(
          [
            { id: "appearance", label: "Appearance", Icon: Palette },
            { id: "gameplay", label: "Gameplay", Icon: Gamepad2 },
            { id: "account", label: "Account", Icon: KeyRound },
            { id: "data", label: "Data", Icon: Database },
          ] as const
        ).map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`settings-tab-${id}`}
              aria-controls={`settings-panel-${id}`}
              aria-selected={isActive}
              onClick={() => setActiveTab(id)}
              className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg px-1 py-1.5 font-semibold transition ${
                isActive
                  ? "bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/40"
                  : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <Icon className="hidden h-3 w-3 shrink-0 min-[440px]:block" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Appearance */}
      <div
        role="tabpanel"
        id="settings-panel-appearance"
        aria-labelledby="settings-tab-appearance"
        hidden={activeTab !== "appearance"}
        className="space-y-3"
      >
        {/* Visual Theme Palette Cards */}
        <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-slate-100">
            <span className="inline-flex items-center gap-1.5">
              <Palette className="h-3.5 w-3.5 text-amber-400" />
              Theme &amp; Surface Palette
            </span>
            <div className="inline-flex rounded-lg border border-white/10 bg-[#141c2f] p-0.5 text-[10px]">
              {(["cozy", "compact"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onUpdateSettings({ density: d })}
                  className={`cursor-pointer rounded-md px-2 py-0.5 font-semibold capitalize transition ${
                    (settings.density ?? "cozy") === d
                      ? "bg-sky-500/25 text-sky-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {APP_THEMES.map((t) => {
              const active = settings.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: t.id })}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[11px] transition ${
                    active
                      ? "border-amber-400/65 bg-amber-400/12 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.12)]"
                      : "border-white/8 bg-[#141c2f] text-slate-300 hover:border-white/25"
                  }`}
                >
                  <span
                    className="relative flex h-7 w-9 shrink-0 flex-col justify-between overflow-hidden rounded-md border border-white/25 p-1 shadow-inner"
                    style={{
                      background: `linear-gradient(135deg, ${t.swatch} 0%, ${t.surfaceSwatch} 100%)`,
                    }}
                  >
                    <span
                      className="h-1.5 w-full rounded-full"
                      style={{ backgroundColor: t.accentSwatch, opacity: 0.9 }}
                    />
                    <span className="flex items-center justify-between gap-0.5">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: t.accentSwatch }}
                      />
                      <span className="h-1 w-4 rounded-full bg-white/45" />
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1 font-semibold">
                      <span className="truncate">{t.label}</span>
                      {active && <Check className="h-3 w-3 shrink-0 text-amber-300" />}
                    </div>
                    <div className="truncate text-[10px] text-slate-400">{t.description}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Star Rating Visual Style Selector */}
        <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100">Star Rating Display</span>
            <span className="text-[10px] text-amber-300/80">1★ - 5★ preview</span>
          </div>
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#141c2f] px-2.5 py-2">
            {[1, 2, 3, 3.5, 4, 5].map((lvl) => (
              <div key={lvl} className="flex flex-col items-center gap-1">
                <StarRatingBadge
                  stars={lvl}
                  mode={settings.starDisplayMode ?? "vertical"}
                  variant="row_badge"
                />
                <span className="text-[10px] tabular-nums text-slate-400">{lvl}★</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {STAR_MODE_OPTIONS.map((opt) => {
              const isSelected = (settings.starDisplayMode ?? "vertical") === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.hint}
                  onClick={() => onUpdateSettings({ starDisplayMode: opt.id })}
                  className={`cursor-pointer rounded-lg border px-2 py-1.5 text-left transition ${
                    isSelected
                      ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                      : "border-white/8 bg-[#141c2f] text-slate-300 hover:border-white/25"
                  }`}
                >
                  <div className="text-[10.5px] font-semibold">{opt.label}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual Mini-Screen Launcher Dock Anchor Picker */}
        <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 text-xs">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100">Sorare Floating Dock Anchor</span>
            <span className="text-[10px] text-slate-400">
              {LAUNCHER_POS_OPTIONS.find(
                (o) => o.id === (settings.launcherPosition ?? "bottom_left"),
              )?.label ?? "Bot L"}
            </span>
          </div>
          <div className="grid h-24 grid-cols-3 grid-rows-3 gap-1.5 rounded-xl border border-white/10 bg-[#141c2f] p-2">
            {LAUNCHER_POS_OPTIONS.map((pos) => {
              const selected = (settings.launcherPosition ?? "bottom_left") === pos.id;
              return (
                <button
                  key={pos.id}
                  type="button"
                  onClick={() => onUpdateSettings({ launcherPosition: pos.id })}
                  className={`${pos.gridArea} cursor-pointer rounded-md border text-[10px] font-semibold transition ${
                    selected
                      ? "border-sky-400 bg-sky-500/25 text-sky-100 shadow-[0_0_8px_rgba(56,189,248,0.3)]"
                      : "border-white/10 bg-[#0b101b]/80 text-slate-400 hover:border-white/25 hover:text-slate-200"
                  }`}
                >
                  {pos.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual Overlays & Tube Milstones */}
        <div className="space-y-2 text-xs">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2.5">
            <div>
              <div className="font-medium text-slate-100">On-Page Card Overlays &amp; Tags</div>
              <div className="text-[11px] text-slate-400">
                Show OWNED / 1ST / Draft / Sealed badges and quick Tag pills on sorare.com card tiles.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.showCardOverlays ?? true}
              onChange={(e) => onUpdateSettings({ showCardOverlays: e.target.checked })}
              className="h-4 w-4 accent-amber-400"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2.5">
            <div>
              <div className="font-medium text-slate-100">Essence Bar Milestone Lines</div>
              <div className="text-[11px] text-slate-400">
                Show subtle 25% / 50% / 75% etched tick lines on the liquid Essence progress tube.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.showEssenceMilestones ?? false}
              onChange={(e) => onUpdateSettings({ showEssenceMilestones: e.target.checked })}
              className="h-4 w-4 accent-amber-400"
            />
          </label>
        </div>
      </div>

      {/* TAB 2: Gameplay & Alerts */}
      <div
        role="tabpanel"
        id="settings-panel-gameplay"
        aria-labelledby="settings-tab-gameplay"
        hidden={activeTab !== "gameplay"}
        className="space-y-2 text-xs"
      >
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2.5">
          <div>
            <div className="font-medium text-slate-100">
              Auto-open Craft Advisor on Craft pages
            </div>
            <div className="text-[11px] text-slate-400">
              Opens directly to Craft Advisor on your first click on Sorare /craft pages.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoOpenOnCraft}
            onChange={(e) => onUpdateSettings({ autoOpenOnCraft: e.target.checked })}
            className="h-4 w-4 accent-amber-400"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2.5">
          <div>
            <div className="font-medium text-slate-100">
              Auto-open Helper on any Sorare click
            </div>
            <div className="text-[11px] text-slate-400">
              Opens Side Panel on your first click when visiting sorare.com.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoOpenOnSorare}
            onChange={(e) => onUpdateSettings({ autoOpenOnSorare: e.target.checked })}
            className="h-4 w-4 accent-amber-400"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2.5">
          <div>
            <div className="font-medium text-slate-100">
              Contextual Sorare Wizards &amp; Full-View Launcher
            </div>
            <div className="text-[11px] text-slate-400">
              Auto-detects Collect Quests, Lineup Builder, and Craft dialogs on sorare.com.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoShowInPageWizards ?? true}
            onChange={(e) => onUpdateSettings({ autoShowInPageWizards: e.target.checked })}
            className="h-4 w-4 accent-amber-400"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2.5">
          <div>
            <div className="font-medium text-slate-100">
              Track Daily Tasks (On-Page Dailies Bar)
            </div>
            <div className="text-[11px] text-slate-400">
              Tracks Free Daily Pack, Daily Solo, Daily Pickers &amp; Daily Missions on sorare.com.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.trackDailyTasks ?? true}
            onChange={(e) => onUpdateSettings({ trackDailyTasks: e.target.checked })}
            className="h-4 w-4 accent-amber-400"
          />
        </label>

        <div className="flex flex-col gap-2 rounded-xl border border-emerald-400/25 bg-[#0b101b] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-medium text-slate-100">Default Lineup Reference</div>
              <div className="text-[11px] text-slate-400">
                Applies across Pro, Set Solo &amp; Squad builders. &quot;pjampjam Pro&quot; folds in positional DvP matchups, L5 form momentum, starter minutes &amp; a safer-floor tilt.
              </div>
            </div>
            <select
              value={settings.projectionSource}
              aria-label="Default Lineup Reference"
              onChange={(e) =>
                onUpdateSettings({ projectionSource: e.target.value as ProjectionSource })
              }
              className="shrink-0 rounded-lg border border-white/10 bg-[#141c2f] px-2 py-1 text-xs text-slate-100 focus:border-emerald-400 focus:outline-none"
            >
              <option value="pjampjam_ref">pjampjam Pro (Floor + Matchups)</option>
              <option value="blended_smart">Smart Consensus (Inj-Adj)</option>
              <option value="sorare_projected">Sorare Fixture Predictor</option>
              <option value="sorare_l10">Sorare L10 Baseline</option>
              <option value="sorare_l5">Sorare L5 Recent Form</option>
              <option value="custom_csv">External CSV / Custom Paste</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2.5">
          <div>
            <div className="font-medium text-slate-100">Auto-price closest collections</div>
            <div className="text-[11px] text-slate-400">
              `0 (Click to price)` keeps Sorare API calls minimal.
            </div>
          </div>
          <select
            value={settings.autoPriceTopN}
            aria-label="Auto-price closest collections count"
            onChange={(e) => onUpdateSettings({ autoPriceTopN: Number(e.target.value) })}
            className="rounded-lg border border-white/10 bg-[#141c2f] px-2 py-1 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
          >
            <option value={0}>0 (Click to price)</option>
            <option value={2}>Top 2</option>
            <option value={4}>Top 4</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            dialogRef.current?.close();
            onOpenTierEditor();
          }}
          className="flex w-full items-center justify-between rounded-xl border border-white/8 bg-[#0b101b] px-3 py-2 text-left text-slate-200 hover:border-amber-400/40"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
            Custom Team Essence Tiers (Optional)
          </span>
          <span className="text-[11px] text-slate-400">Configure</span>
        </button>

        <AlertSettingsSection settings={settings} onUpdateSettings={onUpdateSettings} />
      </div>

      {/* TAB 3: Account & Sync */}
      <div
        role="tabpanel"
        id="settings-panel-account"
        aria-labelledby="settings-tab-account"
        hidden={activeTab !== "account"}
        className="space-y-3"
      >
        {/* Optional Sorare API Key (Fast Mode) */}
        <div className="rounded-xl border border-amber-400/25 bg-[#0b101b] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <KeyRound className="h-3.5 w-3.5" />
              Sorare API Key (Optional Fast Mode)
            </div>
            {settings.sorareApiKey ? (
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                Active
              </span>
            ) : (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                Public Mode
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Stored <strong>locally on your device only</strong> (never sent
            anywhere except <code className="text-slate-300">api.sorare.com</code>
            ). Raises complexity limit 60× (500 → 30,000) for near-instant scans.
            Find or request yours in Sorare{" "}
            <span className="text-slate-300">
              Settings → Account, Safety &amp; Legal → API key
            </span>
            .
          </p>
          <div className="mt-2 flex items-center gap-1.5">
            <div className="relative flex-1">
              <input
                ref={apiKeyInputRef}
                type={showKey ? "text" : "password"}
                value={apiKeyDraft}
                autoComplete="off"
                spellCheck={false}
                aria-label="Personal Sorare API key"
                onChange={(e) => setApiKeyDraft(e.target.value)}
                placeholder={
                  settings.sorareApiKey
                    ? `Saved (${settings.sorareApiKey}) - paste new key to replace`
                    : "Paste personal Sorare APIKEY..."
                }
                className="w-full rounded-lg border border-white/10 bg-[#141c2f] py-1.5 pl-2.5 pr-7 text-xs text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label={showKey ? "Hide API key" : "Show API key"}
              >
                {showKey ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={handleSaveApiKey}
              className="rounded-lg border border-sky-200/60 jam-btn-primary px-2.5 py-1.5 text-xs font-semibold text-slate-950"
            >
              {savedToast ? "Saved" : "Save"}
            </button>
            {settings.sorareApiKey && (
              <button
                type="button"
                onClick={() => {
                  setApiKeyDraft("");
                  onUpdateSettings({ sorareApiKey: "" });
                }}
                className="rounded-lg border border-white/10 bg-[#141c2f] px-2 py-1.5 text-[11px] text-slate-300 hover:text-rose-300"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* M5: Official Sorare OAuth2 & Cross-Device Cloud Sync */}
        <div className="rounded-xl border border-white/8 bg-[#0b101b] p-3 text-xs">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-200">
              <Cloud className="h-3.5 w-3.5 text-sky-300" />
              Sorare Account &amp; Cloud Sync
            </div>
            {settings.cloudSyncUsername && (
              <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-px text-[10px] font-semibold text-emerald-200">
                @{settings.cloudSyncUsername}
              </span>
            )}
          </div>
          <p className="mb-2 text-[10.5px] text-slate-400">
            Sign in with Sorare OAuth2 to sync card tags (Keep / Sell / Core / Trade), theme &amp;
            UI preferences, saved rosters, and Pro GW history across devices. Personal API keys
            stay strictly local.
          </p>

          {!settings.cloudSyncUsername ? (
            <div className="mt-2.5 space-y-2">
              <button
                type="button"
                disabled={cloudBusy}
                onClick={async () => {
                  const targetRaw =
                    workerUrlDraft.trim() || DEFAULT_CLOUD_SYNC_WORKER_URL;
                  const normalized =
                    normalizeCloudWorkerUrl(targetRaw) ?? DEFAULT_CLOUD_SYNC_WORKER_URL;
                  setCloudBusy(true);
                  setCloudMsg(null);
                  try {
                    const res = await cloudOAuthLogin(normalized);
                    setWorkerUrlDraft(normalized);
                    onUpdateSettings({
                      cloudSyncWorkerUrl: normalized,
                      cloudSyncUsername: res.username,
                      cloudSyncUserId: res.userId,
                      cloudLastSyncedAtIso: new Date().toISOString(),
                    });
                    const restored = res.restored
                      ? ` Restored ${res.restored.tags} tags, ${res.restored.rosters} rosters & ${res.restored.progress} GW records.`
                      : "";
                    setCloudMsg(`Signed in as @${res.username} via Sorare OAuth.${restored}`);
                  } catch (err) {
                    setCloudMsg(err instanceof Error ? err.message : "Sorare OAuth sign-in failed.");
                  } finally {
                    setCloudBusy(false);
                  }
                }}
                className="w-full cursor-pointer rounded-lg border border-sky-400/50 bg-gradient-to-r from-sky-500/25 via-indigo-500/20 to-sky-500/25 px-3 py-2 text-[11.5px] font-bold text-white shadow-sm transition hover:brightness-110 disabled:opacity-40"
              >
                {cloudBusy ? "Connecting to Sorare..." : "Sign in with Sorare"}
              </button>

              <details className="rounded-lg border border-white/8 bg-[#111726]/70 px-2.5 py-1.5 text-[10px] text-slate-400">
                <summary className="cursor-pointer font-semibold text-slate-300 hover:text-white">
                  Advanced: Custom Worker URL &amp; Bio Verification Fallback
                </summary>
                <div className="mt-2 space-y-2">
                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      value={workerUrlDraft}
                      onChange={(e) => setWorkerUrlDraft(e.target.value)}
                      placeholder={DEFAULT_CLOUD_SYNC_WORKER_URL}
                      aria-label="Cloudflare Worker URL"
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0b101b] px-2.5 py-1.5 text-[10.5px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = workerUrlDraft.trim();
                        if (!trimmed) {
                          setWorkerUrlDraft(DEFAULT_CLOUD_SYNC_WORKER_URL);
                          onUpdateSettings({ cloudSyncWorkerUrl: DEFAULT_CLOUD_SYNC_WORKER_URL });
                          setCloudMsg("Reset to default hosted Worker URL.");
                          return;
                        }
                        const normalized = normalizeCloudWorkerUrl(trimmed);
                        if (!normalized) {
                          setCloudMsg("Enter a valid HTTPS Worker URL (or http://localhost for dev).");
                          return;
                        }
                        setWorkerUrlDraft(normalized);
                        onUpdateSettings({ cloudSyncWorkerUrl: normalized });
                        setCloudMsg("Saved Worker URL.");
                      }}
                      className="rounded-lg border border-white/10 bg-[#0b101b] px-2.5 py-1 text-[10px] font-semibold text-slate-200 hover:border-sky-400/40"
                    >
                      Save
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={cloudBusy || !workerUrlDraft.trim() || !settings.username.trim()}
                  onClick={async () => {
                    setCloudBusy(true);
                    setCloudMsg(null);
                    try {
                      const ch = await startCloudAuth(settings.username, workerUrlDraft);
                      setCloudChallenge(ch);
                      setCloudMsg(
                        "Paste this code into your Sorare profile status, club name, or nickname, then click Verify Profile.",
                      );
                    } catch (err) {
                      setCloudMsg(err instanceof Error ? err.message : "Challenge failed.");
                    } finally {
                      setCloudBusy(false);
                    }
                  }}
                  className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[10.5px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
                >
                  1. Generate Verify Code
                </button>
                {cloudChallenge && (
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={async () => {
                      setCloudBusy(true);
                      setCloudMsg(null);
                      try {
                        const res = await verifyCloudAuth(
                          cloudChallenge.username,
                          cloudChallenge.challengeCode,
                          workerUrlDraft,
                        );
                        onUpdateSettings({
                          cloudSyncWorkerUrl:
                            normalizeCloudWorkerUrl(workerUrlDraft) ?? workerUrlDraft.trim(),
                          cloudSyncUsername: res.username,
                        });
                        setCloudChallenge(null);
                        setCloudMsg(
                          `Verified @${res.username}! You can now remove the code from your Sorare profile.`,
                        );
                      } catch (err) {
                        setCloudMsg(err instanceof Error ? err.message : "Verification failed.");
                      } finally {
                        setCloudBusy(false);
                      }
                    }}
                    className="rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
                  >
                    2. Verify Profile
                  </button>
                )}
              </div>

              {cloudChallenge && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-400/30 bg-[#111726] px-2.5 py-1.5">
                  <code className="text-[11px] font-bold text-sky-200">
                    {cloudChallenge.challengeCode}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(cloudChallenge.challengeCode);
                      setCopiedCode(true);
                      window.setTimeout(() => setCopiedCode(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-white/10"
                  >
                    {copiedCode ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                    {copiedCode ? "Copied" : "Copy"}
                  </button>
                </div>
              )}
                </div>
              </details>
            </div>
          ) : (
            <div className="mt-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={async () => {
                    const targetUrl =
                      normalizeCloudWorkerUrl(workerUrlDraft.trim() || DEFAULT_CLOUD_SYNC_WORKER_URL) ??
                      DEFAULT_CLOUD_SYNC_WORKER_URL;
                    setCloudBusy(true);
                    setCloudMsg(null);
                    try {
                      const res = await cloudSyncNow(targetUrl);
                      onUpdateSettings({
                        cloudSyncWorkerUrl: targetUrl,
                        cloudLastSyncedAtIso: res.updatedAtIso ?? new Date().toISOString(),
                      });
                      setCloudMsg(
                        `Synced ${Object.keys(res.tags).length} tags, ${res.savedRosters.length} rosters & ${res.proProgressHistory.length} GW records.`,
                      );
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : "Sync failed.";
                      setCloudMsg(msg);
                      if (/not authenticated|session expired/i.test(msg)) {
                        onUpdateSettings({
                          cloudSyncUsername: "",
                          cloudSyncUserId: "",
                        });
                      }
                    } finally {
                      setCloudBusy(false);
                    }
                  }}
                  className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  Sync Now ({Object.keys(settings.cardTags ?? {}).length} tags)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await cloudLogout();
                    onUpdateSettings({
                      cloudSyncUsername: "",
                      cloudSyncUserId: "",
                      cloudLastSyncedAtIso: "",
                    });
                    setCloudMsg("Signed out of Cloud Sync.");
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141c2f] px-2 py-1 text-[10.5px] text-slate-300 hover:border-rose-400/40 hover:text-rose-200"
                >
                  <LogOut className="h-3 w-3" />
                  Sign Out
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={async () => {
                    if (!confirmCloudDelete) {
                      setConfirmCloudDelete(true);
                      window.setTimeout(() => setConfirmCloudDelete(false), 6000);
                      return;
                    }
                    setConfirmCloudDelete(false);
                    setCloudBusy(true);
                    try {
                      await cloudDeleteAccount();
                      onUpdateSettings({
                        cloudSyncUsername: "",
                        cloudSyncUserId: "",
                        cloudLastSyncedAtIso: "",
                      });
                      setCloudMsg("Your cloud data is deleted. Everything on this device is still here.");
                    } catch (err) {
                      setCloudMsg(err instanceof Error ? err.message : "Could not delete your cloud data.");
                    } finally {
                      setCloudBusy(false);
                    }
                  }}
                  title="Deletes your tags, preferences, rosters and history from the sync server. This device keeps its copy."
                  className="rounded-lg border border-rose-400/30 bg-[#141c2f] px-2 py-1 text-[10.5px] text-rose-200 hover:bg-rose-500/15 disabled:opacity-40"
                >
                  {confirmCloudDelete ? "Click again to delete" : "Delete cloud data"}
                </button>
              </div>
              {settings.cloudLastSyncedAtIso && (
                <div className="text-[10px] text-slate-500">
                  Last synced: {new Date(settings.cloudLastSyncedAtIso).toLocaleString()}
                </div>
              )}
            </div>
          )}

          {cloudMsg && (
            <div className="mt-1.5 text-[10px] text-sky-300">{cloudMsg}</div>
          )}
        </div>
      </div>

      {/* TAB 4: Data & Advanced */}
      <div
        role="tabpanel"
        id="settings-panel-data"
        aria-labelledby="settings-tab-data"
        hidden={activeTab !== "data"}
        className="space-y-3"
      >
        {/* Backup & Restore Setup JSON */}
        <div className="rounded-xl border border-white/8 bg-[#0b101b] p-2.5 text-[11px]">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-200">
              Backup &amp; Restore Setup (JSON)
            </span>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void handleImportBackup(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141c2f] px-2.5 py-1 text-[10.5px] font-medium text-slate-200 hover:border-amber-400/40"
            >
              <Download className="h-3 w-3 text-amber-400" />
              Export Setup JSON
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141c2f] px-2.5 py-1 text-[10.5px] font-medium text-slate-200 hover:border-sky-400/40"
            >
              <Upload className="h-3 w-3 text-sky-400" />
              Import Setup JSON
            </button>
          </div>
          {backupStatus && (
            <div className="mt-1 text-[10px] text-emerald-300">{backupStatus}</div>
          )}
        </div>

        {/* Local Storage Usage & History Reset */}
        <div className="rounded-xl border border-white/8 bg-[#0b101b] p-2.5 text-[11px]">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-200">Local Storage</span>
            {storageUsage && (
              <span className="text-[10px] tabular-nums text-slate-400">
                {Math.round(storageUsage.bytesInUse / 1024)} KB /{" "}
                {Math.round(storageUsage.quotaBytes / (1024 * 1024))} MB
              </span>
            )}
          </div>
          {storageUsage && (() => {
            const pct = Math.min(
              100,
              Math.round((storageUsage.bytesInUse / Math.max(1, storageUsage.quotaBytes)) * 1000) / 10,
            );
            const barColor =
              pct >= 80 ? "bg-rose-400" : pct >= 50 ? "bg-amber-400" : "bg-emerald-400";
            return (
              <div className="mb-2 space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full transition-all ${barColor}`}
                    style={{ width: `${Math.max(2, pct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] tabular-nums text-slate-500">
                  <span>History: {Math.round(storageUsage.historyBytes / 1024)} KB</span>
                  <span>10m Cache: {Math.round(storageUsage.cacheBytes / 1024)} KB</span>
                </div>
              </div>
            );
          })()}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">
              Clears local chart snapshots &amp; ledgers. Keeps settings, keys, tags &amp; rosters.
            </span>
            <button
              type="button"
              disabled={resetBusy}
              onClick={async () => {
                if (!resetArmed) {
                  setResetArmed(true);
                  window.setTimeout(() => setResetArmed(false), 4000);
                  return;
                }
                setResetArmed(false);
                setResetBusy(true);
                try {
                  await resetLocalHistory();
                  const nextUsage = await getStorageUsage().catch(() => null);
                  if (nextUsage) setStorageUsage(nextUsage);
                  setResetStatus("Local history cleared (settings, tags & rosters preserved).");
                  onHistoryReset?.();
                } catch {
                  setResetStatus("Failed to clear local history.");
                } finally {
                  setResetBusy(false);
                }
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10.5px] font-medium transition disabled:opacity-50 ${
                resetArmed
                  ? "border-rose-400 bg-rose-500/20 text-rose-200"
                  : "border-white/10 bg-[#141c2f] text-slate-200 hover:border-rose-400/40"
              }`}
            >
              <Trash2 className="h-3 w-3 text-rose-400" />
              {resetArmed ? "Confirm Reset History" : "Reset Local History"}
            </button>
          </div>
          {resetStatus && (
            <div className="mt-1 text-[10px] text-emerald-300">{resetStatus}</div>
          )}
        </div>

        {/* Disclaimers, Privacy & MIT License */}
        <div className="rounded-xl border border-white/8 bg-[#0b101b] p-2.5 text-[10px] leading-relaxed text-slate-400">
          <div className="mb-1 flex items-center gap-1 font-semibold text-slate-300">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Use at Own Risk • Disclaimer, Privacy &amp; License
          </div>
          <p>
            <strong>Use at your own risk.</strong> Independent open-source companion
            by <strong>pjampjam</strong> -{" "}
            <strong>not affiliated with, endorsed by, or sponsored by Sorare SAS, the NBA, or the NBPA.</strong>{" "}
            All market prices, Craft EV, and lineup projections are informational
            estimates only and do not constitute financial, investment, or betting
            advice. All settings and optional personal API keys remain strictly
            local in <code>chrome.storage.local</code> with zero telemetry or
            external tracking. MIT License (© 2026 pjampjam).
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={async () => {
              try {
                await onClearCache();
                const nextUsage = await getStorageUsage().catch(() => null);
                if (nextUsage) setStorageUsage(nextUsage);
                setResetStatus("10m cache cleared.");
              } catch {
                setResetStatus("Failed to clear 10m cache.");
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141c2f] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
          >
            <Trash2 className="h-3.5 w-3.5 text-rose-400" />
            Clear 10m Cache
          </button>
          <button
            type="button"
            onClick={onReloadExtension}
            className="inline-flex items-center gap-1 rounded-lg jam-btn-primary px-3 py-1.5 text-[11px] font-semibold text-slate-950 shadow-sm"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync / Reload Extension
          </button>
        </div>
      </div>
    </dialog>
  );
}
