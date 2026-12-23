/**
 * Lets a value through only after it stopped changing. Sorare counts balances up step by step on
 * screen; without this every step would be reported as its own small gain.
 */
export function createSettleGate(quietMs: number) {
  let candidate = "";
  let since = 0;
  let accepted = "";
  return {
    /** "changed" = first sight of a new value, "moving" = still counting, "settled" = report it now. */
    check(value: string, nowMs: number): "same" | "changed" | "moving" | "settled" {
      if (value === accepted) {
        candidate = value;
        return "same";
      }
      if (value !== candidate) {
        const first = candidate === accepted;
        candidate = value;
        since = nowMs;
        return first ? "changed" : "moving";
      }
      if (nowMs - since < quietMs) return "moving";
      accepted = value;
      return "settled";
    },
  };
}
