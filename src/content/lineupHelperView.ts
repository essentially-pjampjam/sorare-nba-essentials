/** Why a planned card could not be picked: Sorare lists nothing of the player, only another copy, or the card greyed out. */
export type PickerMiss = "not_listed" | "other_copy" | "blocked";

export function pickerMissText(playerName: string, edition: string | null, miss: PickerMiss): string {
  if (miss === "not_listed") return `Sorare does not offer ${playerName} for this team right now.`;
  if (miss === "blocked") return `Sorare lists ${playerName} but does not let you pick the card.`;
  return `Sorare lists another copy of ${playerName}, not the ${edition ? `${edition} ` : ""}card from your plan.`;
}

/** The last message: which players are missing and what to do about it. */
export function lineupEndText(planned: number, misses: readonly string[], slotsMayDiffer: boolean): string {
  if (misses.length === 0) return "All slots filled! Review & Confirm manually on Sorare.";
  return [
    `${planned - misses.length} of ${planned} placed.`,
    ...misses,
    "Pick someone else on Sorare, or press Refresh in the panel and build the lineup again.",
    ...(slotsMayDiffer ? ["Check that every player is in the right slot."] : []),
  ].join(" ");
}
