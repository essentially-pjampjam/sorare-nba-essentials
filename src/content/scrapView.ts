/** Texts and small decisions of the Set scrap helper. No page access, so they can be tested alone. */

export type ScrapRowState = "todo" | "done" | "missing";

const cards = (n: number): string => `${n} card${n === 1 ? "" : "s"}`;

export function scrapRowText(state: ScrapRowState, picked: number, planned: number, essence: string): string {
  if (state === "missing") return `${picked}/${planned} • ${planned - picked} left`;
  return `${picked}/${planned} • ${essence}`;
}

/** The last message of a run. It never sounds finished while cards are missing. */
export function scrapEndText(rows: ReadonlyArray<{ picked: number; planned: number }>): string {
  const planned = rows.reduce((s, r) => s + r.planned, 0);
  const picked = rows.reduce((s, r) => s + r.picked, 0);
  if (picked >= planned) {
    return `All ${cards(planned)} selected. Check them on Sorare, then press Scrap there yourself.`;
  }
  const players = rows.filter((r) => r.picked < r.planned).length;
  return (
    `${picked} of ${cards(planned)} selected. ${cards(planned - picked)} of ${players} player${players === 1 ? "" : "s"} ` +
    `${planned - picked === 1 ? "was" : "were"} not found or not selectable on Sorare's page.`
  );
}

/** Time left from the pace of this run. Null until three players are measured. */
export function scrapTimeLeft(run: { ms: number; players: number; units: number; unitsLeft: number }): string | null {
  if (run.players < 3 || run.units <= 0 || run.unitsLeft <= 0) return null;
  const minutes = Math.ceil(((run.ms / run.units) * run.unitsLeft) / 60_000);
  return minutes <= 1 ? "about 1 min left" : `about ${minutes} min left`;
}

/** True for the short messages a site shows when a request failed or it wants fewer of them. */
export function isPageErrorText(raw: string): boolean {
  const text = raw.replace(/\s+/g, " ").trim();
  return (
    text.length > 0 &&
    text.length <= 200 &&
    /something went wrong|too many requests|try again later|an? (?:unexpected )?error (?:has )?occurred|unexpected error|network error|service unavailable|rate limit/i.test(text)
  );
}
