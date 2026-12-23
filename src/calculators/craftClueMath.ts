import type { LiveCraftClueType } from "../shared/types";

/** One possible card behind a face-down slot. */
export interface ClueCandidate {
  prob: number;
  /** What the card is worth to you: its price, or the refund when that is more. */
  value: number;
  /** 0 = best star tier. */
  tierRank: number;
  isFourStarPlus: boolean;
  division: string | null;
  positions: string[];
}

export interface ClueOutcome {
  /** Average value of the card you end up with. */
  value: number;
  /** Chance (0..1) that it is a 4★ or better. */
  fourStarPlus: number;
}

export interface ClueSimulation {
  /** Picking the best card with what is known now. */
  now: ClueOutcome;
  /** After one more clue. */
  after: Partial<Record<LiveCraftClueType, ClueOutcome>>;
  /** All clues in `plan` together, in the best order. */
  plan: ClueOutcome;
  /** Share of boards where the best card has 2.5★ or less: there a 50/50 is wasted. */
  weakBoardShare: number;
}

interface SlotStats {
  value: number;
  fourStarPlus: number;
}

const SAMPLES = 2500;

function seededRandom(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Average card per value of a clue ("SOUTHWEST", "basketball_guard", both, or "" for no clue). */
function statsByKey(slot: ClueCandidate[], useDivision: boolean, usePosition: boolean): Map<string, SlotStats> {
  const acc = new Map<string, { p: number; value: number; four: number }>();
  for (const c of slot) {
    // Sorare shows one position per card; a player with two can show either.
    const positions = usePosition && c.positions.length > 0 ? c.positions : [""];
    for (const pos of positions) {
      const p = c.prob / positions.length;
      const key = `${useDivision ? (c.division ?? "") : ""}|${pos}`;
      const rec = acc.get(key) ?? { p: 0, value: 0, four: 0 };
      rec.p += p;
      rec.value += p * c.value;
      if (c.isFourStarPlus) rec.four += p;
      acc.set(key, rec);
    }
  }
  return new Map(Array.from(acc, ([k, r]) => [k, { value: r.value / r.p, fourStarPlus: r.four / r.p }]));
}

/**
 * Plays many boards that fit everything known so far and measures the card you end up with, with and
 * without each clue. It only uses the odds: nothing about the real hidden cards is known or read.
 */
export function simulateClues(slots: ClueCandidate[][], plan: Set<LiveCraftClueType>): ClueSimulation | null {
  const board = slots.filter((s) => s.length > 0);
  if (board.length === 0) return null;
  const rand = seededRandom(20261223 + board.length);
  const cumulative = board.map((slot) => {
    let c = 0;
    return slot.map((x) => (c += x.prob));
  });
  const none = board.map((s) => statsByKey(s, false, false));
  const byDivision = board.map((s) => statsByKey(s, true, false));
  const byPosition = board.map((s) => statsByKey(s, false, true));
  const planDivision = plan.has("DIVISION");
  const planPosition = plan.has("POSITION");
  const byPlan = board.map((s) => statsByKey(s, planDivision, planPosition));

  const zero = (): { value: number; four: number } => ({ value: 0, four: 0 });
  const sum = { now: zero(), DIVISION: zero(), POSITION: zero(), FIFTY_FIFTY: zero(), RESHUFFLE: zero(), plan: zero() };
  let weakBoards = 0;

  /** Slots with the highest expected value; identical ones share the pick. */
  const bestSlots = (candidates: number[], expected: (i: number) => number): number[] => {
    const top = Math.max(...candidates.map(expected));
    return candidates.filter((i) => expected(i) >= top - 1e-9);
  };

  const all = board.map((_, i) => i);
  for (let s = 0; s < SAMPLES; s += 1) {
    const cards = board.map((slot, i) => {
      const r = rand() * cumulative[i][slot.length - 1];
      let lo = 0;
      let hi = slot.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cumulative[i][mid] < r) lo = mid + 1;
        else hi = mid;
      }
      const card = slot[lo];
      return { card, position: card.positions.length > 0 ? card.positions[Math.floor(rand() * card.positions.length)] : "", tie: rand() };
    });
    const add = (into: { value: number; four: number }, picks: number[]) => {
      into.value += picks.reduce((t, i) => t + cards[i].card.value, 0) / picks.length;
      into.four += picks.filter((i) => cards[i].card.isFourStarPlus).length / picks.length;
    };
    /** After the pick every card is shown: shuffle when the average of the board beats the picked card. */
    const addWithShuffle = (into: { value: number; four: number }, picks: number[], pool: number[]) => {
      const avg = pool.reduce((t, i) => t + cards[i].card.value, 0) / pool.length;
      const four = pool.filter((i) => cards[i].card.isFourStarPlus).length / pool.length;
      for (const i of picks) {
        const keep = cards[i].card.value >= avg;
        into.value += (keep ? cards[i].card.value : avg) / picks.length;
        into.four += (keep ? Number(cards[i].card.isFourStarPlus) : four) / picks.length;
      }
    };
    const statsAt = (stats: Map<string, SlotStats>[], i: number, division: boolean, position: boolean): SlotStats =>
      stats[i].get(`${division ? (cards[i].card.division ?? "") : ""}|${position ? cards[i].position : ""}`) ?? { value: 0, fourStarPlus: 0 };
    const at = (...args: Parameters<typeof statsAt>): number => statsAt(...args).value;
    /** The average card behind the chosen slot instead of the drawn one: same result, far less noise. */
    const addExpected = (into: { value: number; four: number }, stats: Map<string, SlotStats>[], division: boolean, position: boolean) => {
      const picks = bestSlots(all, (i) => at(stats, i, division, position));
      for (const i of picks) {
        const st = statsAt(stats, i, division, position);
        into.value += st.value / picks.length;
        into.four += st.fourStarPlus / picks.length;
      }
    };

    const topFive = [...all].sort((a, b) => cards[a].card.tierRank - cards[b].card.tierRank || cards[a].tie - cards[b].tie).slice(0, 5);
    // Tier rank 5 is 2.5 stars.
    if (Math.min(...cards.map((c) => c.card.tierRank)) >= 5) weakBoards += 1;

    const nowPick = bestSlots(all, (i) => at(none, i, false, false));
    addExpected(sum.now, none, false, false);
    addExpected(sum.DIVISION, byDivision, true, false);
    addExpected(sum.POSITION, byPosition, false, true);
    add(sum.FIFTY_FIFTY, bestSlots(topFive, (i) => at(none, i, false, false)));
    addWithShuffle(sum.RESHUFFLE, nowPick, all);

    const pool = plan.has("FIFTY_FIFTY") ? topFive : all;
    const planPick = bestSlots(pool, (i) => at(byPlan, i, planDivision, planPosition));
    if (plan.has("RESHUFFLE")) addWithShuffle(sum.plan, planPick, pool);
    else add(sum.plan, planPick);
  }

  const out = (x: { value: number; four: number }): ClueOutcome => ({ value: x.value / SAMPLES, fourStarPlus: x.four / SAMPLES });
  return {
    now: out(sum.now),
    after: {
      DIVISION: out(sum.DIVISION),
      POSITION: out(sum.POSITION),
      ...(board.length > 5 ? { FIFTY_FIFTY: out(sum.FIFTY_FIFTY) } : {}),
      RESHUFFLE: out(sum.RESHUFFLE),
    },
    plan: out(sum.plan),
    weakBoardShare: weakBoards / SAMPLES,
  };
}
