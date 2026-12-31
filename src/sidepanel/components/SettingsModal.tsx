import {
  Bell,
  Check,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  LogOut,
  Palette,
  RefreshCw,
  Trash2,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { normalizeCloudWorkerUrl } from "../../calculators/cardTagsMath";
import {
  APP_THEMES,
  DEFAULT_CLOUD_SYNC_WORKER_URL,
  API_KEY_SPEEDUP,
} from "../../shared/constants";
import {
  buildSettingsBackup,
  NOT_A_BACKUP_MESSAGE,
  parseSettingsBackup,
  type ParsedBackup,
} from "../../shared/settingsBackup";
import type {
  CloudAuthChallenge,
  LauncherPosition,
  ProjectionSource,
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
import { IS_WEB } from "../../shared/platform";
import { webSignOut, webUser } from "../../shared/webSession";
import { AlertSettingsSection, ToggleRow } from "./AlertSettingsSection";
import { StarRatingBadge } from "./StarRatingBadge";

type SettingsTabId = "look" | "lineups" | "alerts" | "sorare" | "account";

const SETTINGS_TABS = [
  { id: "look", label: "Look", Icon: Palette },
  { id: "lineups", label: "Lineups", Icon: Trophy },
  { id: "alerts", label: "Alerts", Icon: Bell },
  { id: "sorare", label: "On Sorare", Icon: Globe },
  { id: "account", label: "Account", Icon: KeyRound },
] as const;

/** Alerts need the background of the extension, and the website changes nothing on sorare.com. */
const VISIBLE_TABS = IS_WEB ? SETTINGS_TABS.filter((t) => t.id !== "sorare" && t.id !== "alerts") : SETTINGS_TABS;

const STAR_MODE_OPTIONS: Array<{ id: StarDisplayMode; label: string }> = [
  { id: "vertical", label: "Stacked stars" },
  { id: "constellation", label: "Star shapes" },
  { id: "number_star", label: "Number and star" },
  { id: "both", label: "Shapes and number" },
  { id: "number_only", label: "Number only" },
];

const LAUNCHER_POS_OPTIONS: Array<{ id: LauncherPosition; label: string; gridArea: string }> = [
  { id: "top_center", label: "Top", gridArea: "col-start-2 row-start-1" },
  { id: "top_bar", label: "Header", gridArea: "col-start-3 row-start-1" },
  { id: "middle_left", label: "Middle left", gridArea: "col-start-1 row-start-2" },
  { id: "middle_right", label: "Middle right", gridArea: "col-start-3 row-start-2" },
  { id: "bottom_left", label: "Bottom left", gridArea: "col-start-1 row-start-3" },
  { id: "bottom_center", label: "Bottom", gridArea: "col-start-2 row-start-3" },
  { id: "bottom_right", label: "Bottom right", gridArea: "col-start-3 row-start-3" },
];

const BOX = "rounded-xl border border-white/8 bg-inset p-3 text-[11px]";
const GREY_BUTTON =
  "inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-raised px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-white/25 disabled:opacity-50";

/** Red action that asks once more, with the consequence in words, before it runs. */
function ConfirmAction({
  label,
  question,
  confirmLabel,
  disabled,
  onConfirm,
}: {
  label: string;
  question: string;
  confirmLabel: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" disabled={disabled} onClick={() => setAsking(true)} className={GREY_BUTTON}>
        <Trash2 className="h-3 w-3 text-rose-400" />
        {label}
      </button>
    );
  }
  return (
    <div role="group" aria-label={label} className="w-full rounded-lg border border-rose-400/40 bg-rose-500/10 p-2">
      <p className="text-rose-100">{question}</p>
      <div className="mt-1.5 flex gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
          className="min-h-6 cursor-pointer rounded-lg border border-rose-400 bg-rose-500/20 px-2.5 py-1 font-semibold text-rose-100 hover:bg-rose-500/30 disabled:opacity-50"
        >
          {confirmLabel}
        </button>
        <button type="button" autoFocus onClick={() => setAsking(false)} className={GREY_BUTTON}>
          Cancel
        </button>
      </div>
    </div>
  );
}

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
  const scrollRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTabId>(() =>
    initialTab ?? (focusApiKey ? "account" : "look"),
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
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState(() =>
    settings.sorareApiKey?.startsWith("••••") ? "" : (settings.sorareApiKey ?? ""),
  );
  const [showKey, setShowKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingBackup, setPendingBackup] = useState<(ParsedBackup & { text: string }) | null>(null);
  const [storageUsage, setStorageUsage] = useState<StorageUsageInfo | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [dataStatus, setDataStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (activeTab !== "account") return;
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
      // The browser would put a focus box on the first button; start on the title instead.
      titleRef.current?.focus();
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

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeTab]);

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
    const payload = buildSettingsBackup(settings, new Date().toISOString());
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sorare-essentials-backup-v${version}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setPendingBackup(null);
    setBackupStatus({ ok: true, text: "Backup file saved. Your API key is not in it." });
  };

  const handleChooseBackup = async (file: File | null | undefined) => {
    if (!file) return;
    const text = await file.text().catch(() => "");
    const parsed = parseSettingsBackup(text, settings);
    setPendingBackup(parsed && { ...parsed, text });
    setBackupStatus(parsed ? null : { ok: false, text: NOT_A_BACKUP_MESSAGE });
  };

  const backupContents = (b: ParsedBackup) =>
    `your settings, ${b.tagCount} card tag${b.tagCount === 1 ? "" : "s"} and ${b.lineupCount} saved lineup${b.lineupCount === 1 ? "" : "s"}`;

  const handleDeleteHistory = async () => {
    setResetBusy(true);
    try {
      await resetLocalHistory();
      setStorageUsage(await getStorageUsage().catch(() => storageUsage));
      setDataStatus({ ok: true, text: "Value history deleted." });
      onHistoryReset?.();
    } catch {
      setDataStatus({ ok: false, text: "Could not delete the history. Try again." });
    } finally {
      setResetBusy(false);
    }
  };

  const handleClearTemporaryData = async () => {
    try {
      await onClearCache();
      setStorageUsage(await getStorageUsage().catch(() => storageUsage));
      setDataStatus({ ok: true, text: "Temporary data cleared." });
    } catch {
      setDataStatus({ ok: false, text: "Could not clear the temporary data. Try again." });
    }
  };

  const handleDeleteCloudData = async () => {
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
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="settings-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      className={`glass-chrome w-[calc(100%-24px)] overflow-hidden rounded-2xl p-0 ${IS_WEB ? "max-w-xl" : "max-w-md"}`}
      style={IS_WEB ? { marginTop: "7vh", marginBottom: "auto" } : undefined}
    >
      {/* The window and its tabs stay in place when you switch tab: fixed height, or on the website a fixed top. */}
      <div className={`flex flex-col ${IS_WEB ? "max-h-[86vh]" : "h-[88vh] max-h-[660px]"}`}>
        <div className="flex items-center justify-between gap-2 px-4 pt-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2
              ref={titleRef}
              id="settings-dialog-title"
              tabIndex={-1}
              style={{ outline: "none" }}
              className="text-sm font-semibold text-slate-100"
            >
              Settings
            </h2>
            <span
              className={`rounded px-1.5 py-px font-mono text-[11px] font-medium ${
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
                className="min-h-6 text-[11px] font-medium text-sky-300 hover:text-sky-200 hover:underline"
              >
                What&apos;s new
              </button>
            )}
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

        <div className="border-b border-white/10 px-4 py-2.5">
          <div
            role="tablist"
            aria-label="Settings sections"
            style={{ gridTemplateColumns: `repeat(${VISIBLE_TABS.length}, minmax(0, 1fr))` }}
            className="grid gap-1 rounded-xl border border-white/10 bg-inset p-1 text-[11px]"
          >
            {VISIBLE_TABS.map(({ id, label, Icon }) => {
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
                  className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg py-1.5 font-semibold transition ${
                    isActive
                      ? "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/40"
                      : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          ref={scrollRef}
          className={`min-h-0 flex-1 overflow-y-auto px-4 py-3 ${IS_WEB ? "[scrollbar-width:thin]" : "[scrollbar-gutter:stable]"}`}
        >
          <div
            role="tabpanel"
            id="settings-panel-look"
            aria-labelledby="settings-tab-look"
            hidden={activeTab !== "look"}
            className="space-y-3"
          >
            <div className={BOX}>
              <div className="mb-2 text-xs font-semibold text-slate-100">Colors</div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {APP_THEMES.map((t) => {
                  const active = settings.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onUpdateSettings({ theme: t.id })}
                      aria-pressed={active}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[11px] transition sm:first:col-span-2 ${
                        active
                          ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                          : "border-white/8 bg-raised text-slate-300 hover:border-white/25"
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
                        <div className="text-[11px] text-slate-400">{t.description}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`${BOX} flex items-center justify-between gap-2`}>
              <div>
                <div className="text-xs font-semibold text-slate-100">Spacing</div>
                <div className="text-slate-400">Compact fits more on the screen.</div>
              </div>
              <div className="inline-flex shrink-0 rounded-lg border border-white/10 bg-raised p-0.5">
                {(["cozy", "compact"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onUpdateSettings({ density: d })}
                    aria-pressed={(settings.density ?? "cozy") === d}
                    className={`min-h-6 cursor-pointer rounded-md px-2 py-0.5 font-semibold capitalize transition ${
                      (settings.density ?? "cozy") === d
                        ? "bg-sky-500/20 text-sky-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div className={BOX}>
              <div className="mb-2 text-xs font-semibold text-slate-100">Star ratings on cards</div>
              <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-raised px-2.5 py-2">
                {[1, 2, 3, 3.5, 4, 5].map((lvl) => (
                  <div key={lvl} className="flex flex-col items-center gap-1">
                    <StarRatingBadge
                      stars={lvl}
                      mode={settings.starDisplayMode ?? "vertical"}
                      variant="row_badge"
                    />
                    <span className="text-[11px] tabular-nums text-slate-400">{lvl}★</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STAR_MODE_OPTIONS.map((opt) => {
                  const isSelected = (settings.starDisplayMode ?? "vertical") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ starDisplayMode: opt.id })}
                      aria-pressed={isSelected}
                      className={`flex-1 basis-[30%] cursor-pointer whitespace-nowrap rounded-lg border min-h-6 px-2 py-1.5 text-center transition ${
                        isSelected
                          ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                          : "border-white/8 bg-raised text-slate-300 hover:border-white/25"
                      }`}
                    >
                      <div className="text-[11px] font-semibold">{opt.label}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="text-[11px]">
              <ToggleRow
                title="Lines on the Essence bar"
                description="Marks 25%, 50% and 75% on the bar."
                checked={settings.showEssenceMilestones ?? false}
                onChange={(v) => onUpdateSettings({ showEssenceMilestones: v })}
              />
            </div>
          </div>

          <div
            role="tabpanel"
            id="settings-panel-lineups"
            aria-labelledby="settings-tab-lineups"
            hidden={activeTab !== "lineups"}
            className="space-y-3"
          >
            <label className={`${BOX} block`}>
              <span className="block text-xs font-semibold text-slate-100">Score prediction for lineups</span>
              <span className="mt-0.5 block text-slate-400">
                Used in the Pro, Solo and Squad builders. pjampjam Pro looks at recent form, minutes and how strong the
                opponent is, and prefers safer players.
              </span>
              <select
                value={settings.projectionSource}
                aria-label="Score prediction for lineups"
                onChange={(e) =>
                  onUpdateSettings({ projectionSource: e.target.value as ProjectionSource })
                }
                className="mt-2 w-full rounded-lg border border-white/10 bg-raised px-2 py-1.5 text-xs text-slate-100 focus:border-sky-400"
              >
                <option value="pjampjam_ref">pjampjam Pro (standard)</option>
                <option value="blended_smart">Smart Consensus (mix of sources)</option>
                <option value="sorare_projected">Sorare&apos;s own prediction</option>
                <option value="sorare_l10">Average of the last 10 games</option>
                <option value="sorare_l5">Average of the last 5 games</option>
                <option value="custom_csv">My own list (paste it in Lineups)</option>
              </select>
            </label>

            <label className={`${BOX} block`}>
              <span className="block text-xs font-semibold text-slate-100">Price collections for me</span>
              <span className="mt-0.5 block text-slate-400">
                Looks up prices for the collections you are closest to finishing. More takes longer to load.
              </span>
              <select
                value={settings.autoPriceTopN}
                aria-label="Price collections for me"
                onChange={(e) => onUpdateSettings({ autoPriceTopN: Number(e.target.value) })}
                className="mt-2 w-full rounded-lg border border-white/10 bg-raised px-2 py-1.5 text-xs text-slate-100 focus:border-sky-400"
              >
                <option value={0}>Off, I press the price button myself</option>
                <option value={2}>The 2 closest</option>
                <option value={4}>The 4 closest</option>
              </select>
            </label>

            <div className={BOX}>
              <div className="text-xs font-semibold text-slate-100">Your own Essence goals</div>
              <p className="mt-0.5 text-slate-400">
                Optional. Set your own steps for a promotion or a personal target on a collection.
              </p>
              <button
                type="button"
                onClick={() => {
                  dialogRef.current?.close();
                  onOpenTierEditor();
                }}
                className={`${GREY_BUTTON} mt-2`}
              >
                Edit goals
              </button>
            </div>
          </div>

          <div
            role="tabpanel"
            id="settings-panel-alerts"
            aria-labelledby="settings-tab-alerts"
            hidden={activeTab !== "alerts"}
          >
            <AlertSettingsSection settings={settings} onUpdateSettings={onUpdateSettings} />
          </div>

          <div
            role="tabpanel"
            id="settings-panel-sorare"
            aria-labelledby="settings-tab-sorare"
            hidden={activeTab !== "sorare"}
            className="space-y-3"
          >
            <div className={BOX}>
              <div className="text-xs font-semibold text-slate-100">Where the Essentials button sits</div>
              <p className="mb-2 mt-0.5 text-slate-400">The button on sorare.com that opens this panel.</p>
              <div className="grid h-28 grid-cols-3 grid-rows-3 gap-1.5 rounded-xl border border-white/10 bg-raised p-2">
                {LAUNCHER_POS_OPTIONS.map((pos) => {
                  const selected = (settings.launcherPosition ?? "bottom_left") === pos.id;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => onUpdateSettings({ launcherPosition: pos.id })}
                      aria-pressed={selected}
                      className={`${pos.gridArea} cursor-pointer rounded-md border text-[11px] font-semibold transition ${
                        selected
                          ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                          : "border-white/10 bg-inset/80 text-slate-400 hover:border-white/25 hover:text-slate-200"
                      }`}
                    >
                      {pos.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 text-[11px]">
              <ToggleRow
                title="Show badges on cards"
                description="Marks the cards you own and your tags on sorare.com."
                checked={settings.showCardOverlays ?? true}
                onChange={(v) => onUpdateSettings({ showCardOverlays: v })}
              />
              <ToggleRow
                title="Show live craft odds on Sorare's craft page"
                description="A small window with your chances while you craft."
                checked={settings.autoShowInPageWizards ?? true}
                onChange={(v) => onUpdateSettings({ autoShowInPageWizards: v })}
              />
              <ToggleRow
                title="Show the daily tasks bar"
                description="Free pack, Solo, daily pickers and missions you still have to do today."
                checked={settings.trackDailyTasks ?? true}
                onChange={(v) => onUpdateSettings({ trackDailyTasks: v })}
              />
              <ToggleRow
                title="Open this panel on Sorare"
                description="Opens with your first click on any sorare.com page."
                checked={settings.autoOpenOnSorare}
                onChange={(v) => onUpdateSettings({ autoOpenOnSorare: v })}
              />
              <ToggleRow
                title="Open the Craft tab on Sorare's craft page"
                description="Opens with your first click on that page."
                checked={settings.autoOpenOnCraft}
                onChange={(v) => onUpdateSettings({ autoOpenOnCraft: v })}
              />
            </div>
          </div>

          <div
            role="tabpanel"
            id="settings-panel-account"
            aria-labelledby="settings-tab-account"
            hidden={activeTab !== "account"}
            className="space-y-3"
          >
            {IS_WEB && (
              <div className={`${BOX} flex flex-wrap items-center justify-between gap-2`}>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-100">Sorare sign-in</div>
                  <div className="text-slate-400">
                    {webUser() ? `Signed in as ${webUser()?.nickname}.` : "Loads all your cards, and faster."}
                  </div>
                </div>
                {webUser() ? (
                  <button type="button" onClick={() => void webSignOut()} className={GREY_BUTTON}>
                    <LogOut className="h-3 w-3" />
                    Sign out
                  </button>
                ) : (
                  <a href="/auth/login" className={GREY_BUTTON}>
                    Sign in with Sorare
                  </a>
                )}
              </div>
            )}
            {!IS_WEB && (
              <>
            <div className={BOX}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <Cloud className="h-3.5 w-3.5 text-sky-300" />
                  Sync between devices
                </div>
                {settings.cloudSyncUsername && (
                  <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-px font-semibold text-emerald-200">
                    @{settings.cloudSyncUsername}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-slate-400">
                Sign in to use the same tags, settings, saved lineups and Game Week history on all your devices.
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
                          ? ` Restored ${res.restored.tags} tags, ${res.restored.rosters} saved lineups and ${res.restored.progress} Game Weeks.`
                          : "";
                        setCloudMsg(`Signed in as @${res.username}.${restored}`);
                      } catch (err) {
                        setCloudMsg(err instanceof Error ? err.message : "Sign-in with Sorare failed. Try again.");
                      } finally {
                        setCloudBusy(false);
                      }
                    }}
                    className="jam-btn-primary w-full cursor-pointer rounded-lg px-3 py-2 text-[11px] font-semibold text-slate-950 disabled:opacity-40"
                  >
                    {cloudBusy ? "Connecting to Sorare..." : "Sign in with Sorare"}
                  </button>

                  <details className="rounded-lg border border-white/8 bg-card/70 px-2.5 py-1.5 text-[11px] text-slate-400">
                    <summary className="cursor-pointer font-semibold text-slate-300 hover:text-white">
                      Other ways to sync
                    </summary>
                    <div className="mt-2 space-y-2">
                      <p>Use your own sync server, or sign in by placing a code in your Sorare profile.</p>
                      <div className="flex gap-1.5">
                        <input
                          type="url"
                          value={workerUrlDraft}
                          onChange={(e) => setWorkerUrlDraft(e.target.value)}
                          placeholder={DEFAULT_CLOUD_SYNC_WORKER_URL}
                          aria-label="Sync server address"
                          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-inset px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-400 focus:border-sky-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const trimmed = workerUrlDraft.trim();
                            if (!trimmed) {
                              setWorkerUrlDraft(DEFAULT_CLOUD_SYNC_WORKER_URL);
                              onUpdateSettings({ cloudSyncWorkerUrl: DEFAULT_CLOUD_SYNC_WORKER_URL });
                              setCloudMsg("Back to the standard sync server.");
                              return;
                            }
                            const normalized = normalizeCloudWorkerUrl(trimmed);
                            if (!normalized) {
                              setCloudMsg("Enter a server address that starts with https://.");
                              return;
                            }
                            setWorkerUrlDraft(normalized);
                            onUpdateSettings({ cloudSyncWorkerUrl: normalized });
                            setCloudMsg("Sync server changed.");
                          }}
                          className="rounded-lg border border-white/10 bg-inset px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-sky-400/40"
                        >
                          Use server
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
                            "Paste this code into your Sorare profile status, club name, or nickname, then press step 2.",
                          );
                        } catch (err) {
                          setCloudMsg(err instanceof Error ? err.message : "Challenge failed.");
                        } finally {
                          setCloudBusy(false);
                        }
                      }}
                      className="jam-btn-secondary rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40"
                    >
                      1. Get a code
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
                        className="jam-btn-secondary rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40"
                      >
                        2. Check my profile
                      </button>
                    )}
                  </div>

                  {cloudChallenge && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-400/30 bg-card px-2.5 py-1.5">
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
                        className="inline-flex items-center gap-1 min-h-6 rounded border border-white/10 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/10"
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
                            `Synced ${Object.keys(res.tags).length} tags, ${res.savedRosters.length} saved lineups and ${res.proProgressHistory.length} Game Weeks.`,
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
                      className="jam-btn-secondary rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40"
                    >
                      {cloudBusy ? "Syncing..." : "Sync now"}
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
                        setCloudMsg("Signed out. Your data stays on this device.");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-raised px-2 py-1 text-[11px] text-slate-300 hover:border-white/25"
                    >
                      <LogOut className="h-3 w-3" />
                      Sign out
                    </button>
                    <ConfirmAction
                      label="Delete cloud data"
                      question="Deletes your tags, settings, saved lineups and Game Week history from the sync server and signs you out. This device keeps its copy."
                      confirmLabel="Delete cloud data"
                      disabled={cloudBusy}
                      onConfirm={() => void handleDeleteCloudData()}
                    />
                  </div>
                  {settings.cloudLastSyncedAtIso && (
                    <div className="text-[11px] text-slate-400">
                      Last synced: {new Date(settings.cloudLastSyncedAtIso).toLocaleString()}
                    </div>
                  )}
                </div>
              )}

              {settings.cloudSyncError && !cloudMsg && (
                <div role="status" className="mt-1.5 text-[11px] text-amber-200">
                  Last sync failed: {settings.cloudSyncError}
                </div>
              )}
              {cloudMsg && (
                <div className="mt-1.5 text-[11px] text-sky-300">{cloudMsg}</div>
              )}
            </div>

            <div className={BOX}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <KeyRound className="h-3.5 w-3.5 text-sky-300" />
                  Faster loading with a Sorare API key
                </div>
                <span className={settings.sorareApiKey ? "font-semibold text-emerald-300" : "text-slate-400"}>
                  {settings.sorareApiKey ? "On" : "Optional"}
                </span>
              </div>
              <p className="mt-0.5 leading-relaxed text-slate-400">
                Allows {API_KEY_SPEEDUP}x more requests. You find it on Sorare under Settings, Account, Safety &amp;
                Legal, API key. It stays on this device and is only sent to Sorare.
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
                        ? "Saved. Paste a new key to replace it"
                        : "Paste your key"
                    }
                    className="w-full rounded-lg border border-white/10 bg-raised py-1.5 pl-2.5 pr-7 text-xs text-slate-100 placeholder-slate-400 focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    className="absolute right-0.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center text-slate-400 hover:text-slate-200"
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
                  className="rounded-lg jam-btn-primary px-2.5 py-1.5 text-xs font-semibold text-slate-950"
                >
                  {savedToast ? "Saved" : "Save"}
                </button>
              </div>
              {settings.sorareApiKey && (
                <div className="mt-2">
                  <ConfirmAction
                    label="Remove key"
                    question="Removes the key from this device. Loading gets slower until you paste one again."
                    confirmLabel="Remove key"
                    onConfirm={() => {
                      setApiKeyDraft("");
                      onUpdateSettings({ sorareApiKey: "" });
                    }}
                  />
                </div>
              )}
            </div>
              </>
            )}

            <div className={BOX}>
              <div className="text-xs font-semibold text-slate-100">Backup file</div>
              <p className="mt-0.5 text-slate-400">
                Your settings, card tags, saved lineups and watchlist in one file. Value history{IS_WEB ? " is" : " and your API key are"} not in it.
              </p>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                aria-label="Backup file"
                className="hidden"
                onChange={(e) => {
                  void handleChooseBackup(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button type="button" onClick={handleExportBackup} className={GREY_BUTTON}>
                  <Download className="h-3 w-3" />
                  Make a backup
                </button>
                <button type="button" onClick={() => backupInputRef.current?.click()} className={GREY_BUTTON}>
                  <Upload className="h-3 w-3" />
                  Restore a backup
                </button>
              </div>
              {pendingBackup && (
                <div className="mt-2 rounded-lg border border-amber-400/40 bg-amber-500/10 p-2 text-amber-100">
                  <p>
                    Restore {backupContents(pendingBackup)}? This replaces your current settings. Tags, lineups and
                    watchlist rules are added to yours.
                  </p>
                  <div className="mt-1.5 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        // Read again: tags or lineups may have changed (cloud sync) since the file was chosen.
                        const fresh = parseSettingsBackup(pendingBackup.text, settings) ?? pendingBackup;
                        onUpdateSettings(fresh.patch);
                        setBackupStatus({ ok: true, text: `Restored ${backupContents(fresh)}.` });
                        setPendingBackup(null);
                      }}
                      className="jam-btn-primary min-h-6 cursor-pointer rounded-lg px-2.5 py-1 font-semibold text-slate-950"
                    >
                      Restore
                    </button>
                    <button type="button" onClick={() => setPendingBackup(null)} className={GREY_BUTTON}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {backupStatus && (
                <div role="status" className={`mt-1.5 ${backupStatus.ok ? "text-emerald-300" : "text-rose-300"}`}>
                  {backupStatus.text}
                </div>
              )}
            </div>

            <div className={`${BOX} space-y-3`}>
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">Data on this device</span>
                  {storageUsage && (
                    <span className="tabular-nums text-slate-400">
                      {Math.round(storageUsage.bytesInUse / 1024)} KB of{" "}
                      {Math.round(storageUsage.quotaBytes / (1024 * 1024))} MB used
                    </span>
                  )}
                </div>
                <p className="mb-1.5 mt-0.5 text-slate-400">
                  Value history is your portfolio chart, activity log and Game Week history.
                </p>
                <ConfirmAction
                  label="Delete value history"
                  question="Deletes your portfolio chart, activity log and Game Week history on this device. This cannot be undone."
                  confirmLabel="Delete history"
                  disabled={resetBusy}
                  onConfirm={() => void handleDeleteHistory()}
                />
              </div>
              <div>
                <p className="mb-1.5 text-slate-400">
                  Something looks old? Cards load fresh next time, and you may need to load prices again.
                </p>
                <button type="button" onClick={() => void handleClearTemporaryData()} className={GREY_BUTTON}>
                  <RefreshCw className="h-3 w-3" />
                  Clear temporary data
                </button>
              </div>
              {!IS_WEB && (
                <div>
                  <p className="mb-1.5 text-slate-400">Panel stuck? A restart helps. Your data stays.</p>
                  <button type="button" onClick={onReloadExtension} className={GREY_BUTTON}>
                    <RefreshCw className="h-3 w-3" />
                    Restart extension
                  </button>
                </div>
              )}
              {dataStatus && (
                <div role="status" className={dataStatus.ok ? "text-emerald-300" : "text-rose-300"}>
                  {dataStatus.text}
                </div>
              )}
            </div>

            <div className="space-y-1.5 px-1 pb-1 text-[11px] leading-relaxed text-slate-400">
              <p>
                {IS_WEB
                  ? "Your settings, tags and saved lineups stay in this browser. The website asks Sorare for the public cards of the username you type. No tracking."
                  : "Your data stays on this device. If you sign in to sync, your tags, settings, saved lineups and Game Week history are also stored on the sync server. Your API key is never uploaded. No tracking."}
              </p>
              <p>
                Use at your own risk. Prices and predictions are estimates, not financial advice. Made by pjampjam,
                not affiliated with or endorsed by Sorare, the NBA or the NBPA. MIT License.
              </p>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
