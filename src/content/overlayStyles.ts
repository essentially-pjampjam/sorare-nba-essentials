/**
 * One look for every overlay on Sorare's pages (dock, dailies, lineup helper, scrap helper, live craft).
 * Same meaning colors as the side panel: blue = main action / selected, green = good or done,
 * amber = needs attention, rose = stop / out. Text is never below 11px and buttons never below 24px.
 */
export const OVERLAY_BASE_CSS = `
  :host { all: initial; }
  *, *::before, *::after { box-sizing: border-box; }
  button, input { font-family: inherit; }
  button:focus-visible, input:focus-visible, summary:focus-visible {
    outline: 2px solid #38bdf8;
    outline-offset: 2px;
  }
  .surface {
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: linear-gradient(180deg, rgba(26, 29, 35, 0.95) 0%, rgba(15, 17, 21, 0.98) 100%);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.14),
      0 20px 44px -10px rgba(0, 0, 0, 0.8);
    backdrop-filter: blur(16px) saturate(150%);
    -webkit-backdrop-filter: blur(16px) saturate(150%);
    color: #f1f5f9;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, ui-sans-serif, system-ui, "Segoe UI", sans-serif;
  }
  .ico {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: #cbd5e1;
    font-size: 15px;
    line-height: 1;
    padding: 0;
    cursor: pointer;
  }
  .ico:hover { color: #ffffff; background: rgba(255, 255, 255, 0.1); }
  .act {
    min-height: 26px;
    padding: 4px 10px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.07);
    color: #e2e8f0;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    flex-shrink: 0;
  }
  .act:hover:not(:disabled) { background: rgba(255, 255, 255, 0.14); color: #ffffff; }
  .act:disabled { opacity: 0.45; cursor: default; }
  .act.primary { background: #38bdf8; border-color: #7dd3fc; color: #020617; }
  .act.primary:hover:not(:disabled) { background: #7dd3fc; color: #020617; }
  .act.stop { background: #e11d48; border-color: #fb7185; color: #ffffff; }
  .act.stop:hover:not(:disabled) { background: #be123c; color: #ffffff; }
  @media (prefers-reduced-transparency: reduce) {
    .surface { background: #14161a; backdrop-filter: none; -webkit-backdrop-filter: none; }
  }
`;

type OverlayAction = "primary" | "stop" | "";

/** A button with an icon only: it always gets a name for screen readers and a tooltip. */
export function makeIconButton(icon: string, name: string, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ico";
  btn.textContent = icon;
  btn.title = name;
  btn.setAttribute("aria-label", name);
  btn.addEventListener("click", onClick);
  return btn;
}

export function setActionKind(btn: HTMLButtonElement, kind: OverlayAction): void {
  btn.classList.toggle("primary", kind === "primary");
  btn.classList.toggle("stop", kind === "stop");
}
