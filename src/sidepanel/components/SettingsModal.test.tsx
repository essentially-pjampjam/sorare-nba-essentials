import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { UserSettings } from "../../shared/types";
import { SettingsModal } from "./SettingsModal";

const render = (settings: Partial<UserSettings> = {}, focusApiKey = false) =>
  renderToStaticMarkup(
    React.createElement(SettingsModal, {
      version: "3.1.4",
      settings: { ...DEFAULT_SETTINGS, ...settings },
      focusApiKey,
      onUpdateSettings: () => {},
      onOpenTierEditor: () => {},
      onClearCache: () => {},
      onReloadExtension: () => {},
      onClose: () => {},
    }),
  );
const panel = (html: string, id: string) =>
  html.split(/(?=<div[^>]* id="settings-panel-)/).find((p) => p.includes(`id="settings-panel-${id}"`)) ?? "";

describe("SettingsModal", () => {
  it("shows five groups and keeps every setting in the group its name promises", () => {
    const html = render();
    expect(html.match(/role="tab"/g)).toHaveLength(5);
    expect(panel(html, "look")).toContain("Star ratings on cards");
    expect(panel(html, "lineups")).toContain("Score prediction for lineups");
    expect(panel(html, "alerts")).toContain("Game Week cutoff reminder");
    const sorare = panel(html, "sorare");
    expect(sorare).toContain("Where the Essentials button sits");
    expect(sorare).toContain("Show live craft odds on Sorare&#x27;s craft page");
    expect(sorare).toContain("Show badges on cards");
    expect(panel(html, "account")).toContain("Delete value history");
  });

  it("opens on Look, or on Account when the API key is asked for", () => {
    expect(render()).toMatch(/id="settings-tab-look"[^>]*aria-selected="true"/);
    expect(render({}, true)).toMatch(/id="settings-tab-account"[^>]*aria-selected="true"/);
  });

  it("tells the truth about what is stored online and promises nothing it cannot do", () => {
    const html = render();
    expect(html).toContain("also stored on the sync server");
    expect(html).not.toMatch(/DvP|strictly local|betting/i);
  });

  it("asks before it deletes anything", () => {
    const html = render({ cloudSyncUsername: "someone", sorareApiKey: "••••1234" });
    for (const label of ["Delete cloud data", "Remove key", "Delete value history"]) expect(html).toContain(label);
    expect(html).not.toContain("This cannot be undone");
  });

  it("lets a reminder-only user switch notifications back on", () => {
    const row = (html: string) => html.match(/<input[^>]*aria-label="Browser notifications"[^>]*>/)?.[0] ?? "";
    expect(row(render({ alertsEnabled: false, cutoffReminderEnabled: true }))).not.toContain("disabled");
    expect(row(render({ alertsEnabled: false, cutoffReminderEnabled: false }))).toContain("disabled");
  });
});
