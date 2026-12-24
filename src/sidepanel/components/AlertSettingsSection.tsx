import { Send } from "lucide-react";
import { useEffect, useState } from "react";
import type { AlertPreferences, TrackedAlertEvent, UserSettings } from "../../shared/types";
import { getAlertFeed, runAlertCheck, sendTestAlertNotification } from "../api";

/** Mirrors DEFAULT_ALERT_PREFERENCES in src/background/alertTracker.ts (UI can't import background). */
const UI_DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  priceSurgeEnabled: true,
  priceSurgePctThreshold: 25,
  injuryRiskEnabled: true,
  injuryLineupsOnly: false,
  bargainAlertEnabled: true,
  cutoffAlertEnabled: true,
  dailyResetAlertEnabled: true,
  browserNotificationsEnabled: true,
  cooldownMinutes: 60,
};

interface AlertSettingsSectionProps {
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
}

interface ToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function ToggleRow({ title, description, checked, disabled, onChange }: ToggleRowProps) {
  return (
    <label
      className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/6 bg-card px-2.5 py-2 ${disabled ? "opacity-50" : ""}`}
    >
      <div>
        <div className="font-medium text-slate-100">{title}</div>
        <div className="text-[11px] text-slate-400">{description}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={title}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-sky-400"
      />
    </label>
  );
}

function formatAgo(ms: number, nowMs: number): string {
  const mins = Math.max(0, Math.round((nowMs - ms) / 60_000));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

/** Alerts tab of Settings (background check every 15 min, no extra Sorare calls). */
export function AlertSettingsSection({ settings, onUpdateSettings }: AlertSettingsSectionProps) {
  const prefs: AlertPreferences = {
    ...UI_DEFAULT_ALERT_PREFERENCES,
    ...(settings.alertPreferences ?? {}),
  };
  const alertsOn = settings.alertsEnabled === true;
  // The cutoff reminder also works on its own, and it uses the same notifications.
  const anyOn = alertsOn || settings.cutoffReminderEnabled === true;
  const [feed, setFeed] = useState<TrackedAlertEvent[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAlertFeed()
      .then((events) => {
        if (!cancelled && Array.isArray(events)) setFeed(events);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const setPref = (patch: Partial<AlertPreferences>) =>
    onUpdateSettings({ alertPreferences: { ...prefs, ...patch } });

  const handleTest = async () => {
    try {
      const sent = await sendTestAlertNotification();
      setStatus(
        sent
          ? "Test notification sent."
          : "Not sent: turn on Alerts and Browser notifications first.",
      );
    } catch {
      setStatus("Could not send the test notification.");
    }
  };

  const handleCheck = async () => {
    try {
      const events = await runAlertCheck();
      setStatus(events.length === 0 ? "Checked. Nothing new." : `Checked. New alerts: ${events.length}.`);
      setFeed(await getAlertFeed());
    } catch {
      setStatus("The check failed. Try again.");
    }
  };

  const nowMs = Date.now();

  return (
    <div className="space-y-1.5 text-[11px]">
      <ToggleRow
        title="Alerts"
        description="Checks every 15 minutes with the prices and injuries from your last visit. Open the panel to refresh them."
        checked={alertsOn}
        onChange={(v) => onUpdateSettings({ alertsEnabled: v })}
      />

      <ToggleRow
        title="A card of mine went up in price"
        description="The lowest Instant Buy price rose by the amount below."
        checked={prefs.priceSurgeEnabled}
        disabled={!alertsOn}
        onChange={(v) => setPref({ priceSurgeEnabled: v })}
      />
      <div className={`flex items-center justify-between gap-3 px-2.5 ${alertsOn ? "" : "opacity-50"}`}>
        <span className="text-slate-300">Tell me from</span>
        <select
          value={prefs.priceSurgePctThreshold}
          disabled={!alertsOn}
          aria-label="Price rise that sends an alert"
          onChange={(e) => setPref({ priceSurgePctThreshold: Number(e.target.value) })}
          className="rounded-lg border border-white/10 bg-raised px-2 py-1 text-xs text-slate-100 focus:border-sky-400"
        >
          {[10, 15, 25, 40, 60].map((p) => (
            <option key={p} value={p}>
              +{p}%
            </option>
          ))}
        </select>
      </div>
      <ToggleRow
        title="Injury to one of my players"
        description="His status got worse, for example from Questionable to Out."
        checked={prefs.injuryRiskEnabled}
        disabled={!alertsOn}
        onChange={(v) => setPref({ injuryRiskEnabled: v })}
      />
      <ToggleRow
        title="Injuries only for my lineups"
        description="Leaves out players who are not in an open or submitted lineup."
        checked={prefs.injuryLineupsOnly === true}
        disabled={!alertsOn || !prefs.injuryRiskEnabled}
        onChange={(v) => setPref({ injuryLineupsOnly: v })}
      />
      <ToggleRow
        title="Watchlist bargains"
        description="Instant Buy listing matches a watchlist rule."
        checked={prefs.bargainAlertEnabled}
        disabled={!alertsOn}
        onChange={(v) => setPref({ bargainAlertEnabled: v })}
      />
      <ToggleRow
        title="Game Week cutoff reminder"
        description="Reminds you before lock and flags OUT, Doubtful, or 0G starters in your lineups."
        checked={settings.cutoffReminderEnabled === true}
        onChange={(v) =>
          onUpdateSettings({
            cutoffReminderEnabled: v,
            alertPreferences: { ...prefs, cutoffAlertEnabled: v || prefs.cutoffAlertEnabled },
          })
        }
      />
      <div className="flex items-center justify-between gap-3 px-2.5">
        <span className="text-slate-300">Remind me</span>
        <select
          value={settings.cutoffReminderMinutesBefore ?? 60}
          aria-label="Cutoff reminder minutes before lock"
          onChange={(e) => onUpdateSettings({ cutoffReminderMinutesBefore: Number(e.target.value) })}
          className="rounded-lg border border-white/10 bg-raised px-2 py-1 text-xs text-slate-100 focus:border-sky-400"
        >
          {[30, 60, 120, 240].map((m) => (
            <option key={m} value={m}>
              {m >= 60 ? `${m / 60}h` : `${m} min`} before
            </option>
          ))}
        </select>
      </div>
      <ToggleRow
        title="Daily reset reminder"
        description="30 minutes before 07:00 UTC, for the free pack, daily picks and missions."
        checked={prefs.dailyResetAlertEnabled}
        disabled={!alertsOn}
        onChange={(v) => setPref({ dailyResetAlertEnabled: v })}
      />
      <ToggleRow
        title="Browser notifications"
        description="Shows a message on your computer. When off, alerts only appear in the list below."
        checked={prefs.browserNotificationsEnabled}
        disabled={!anyOn}
        onChange={(v) => setPref({ browserNotificationsEnabled: v })}
      />
      <div className={`flex items-center justify-between gap-3 px-2.5 ${alertsOn ? "" : "opacity-50"}`}>
        <span className="text-slate-300">Repeat the same alert after</span>
        <select
          value={prefs.cooldownMinutes}
          disabled={!alertsOn}
          aria-label="Alert cooldown minutes"
          onChange={(e) => setPref({ cooldownMinutes: Number(e.target.value) })}
          className="rounded-lg border border-white/10 bg-raised px-2 py-1 text-xs text-slate-100 focus:border-sky-400"
        >
          {[30, 60, 180, 720, 1440].map((m) => (
            <option key={m} value={m}>
              {m >= 60 ? `${m / 60}h` : `${m} min`}
            </option>
          ))}
        </select>
      </div>

      <div className="flex gap-1.5 pt-1">
        <button
          type="button"
          onClick={handleTest}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg jam-btn-secondary px-2 py-1.5 font-semibold text-sky-100 hover:border-sky-300"
        >
          <Send className="h-3 w-3" />
          Send test notification
        </button>
        <button
          type="button"
          onClick={handleCheck}
          disabled={!anyOn}
          className="flex-1 rounded-lg border border-white/10 bg-raised px-2 py-1.5 font-semibold text-slate-200 hover:border-white/25 disabled:opacity-50"
        >
          Check now
        </button>
      </div>
      {status && <div className="text-[11px] text-amber-200">{status}</div>}

      <div className="pt-1">
        <div className="mb-1 font-semibold text-slate-300">Recent alerts</div>
        {feed.length === 0 ? (
          <div className="text-[11px] text-slate-400">No alerts yet.</div>
        ) : (
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {feed.slice(0, 10).map((ev) => (
              <li key={ev.id} className="rounded-md border border-white/6 bg-card px-2 py-1">
                <div className="flex justify-between gap-2">
                  {ev.targetUrl ? (
                    <a
                      href={ev.targetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-slate-100 hover:text-amber-300"
                    >
                      {ev.title}
                    </a>
                  ) : (
                    <span className="font-medium text-slate-100">{ev.title}</span>
                  )}
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {formatAgo(ev.createdAtMs, nowMs)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">{ev.message}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
