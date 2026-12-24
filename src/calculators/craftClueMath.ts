/** One possible card behind a face-down slot. */
export interface ClueCandidate {
  prob: number;
  /** What the card is worth to you: its price, or the refund when that is more. */
  value: number;
  /** 0 = best star tier, 2 = 4 stars. */
  tierRank: number;
  division: string | null;
  positions: string[];
}

/** The clues used before the pick; `shuffle` = a free shuffle is ready after it. */
export interface ClueSet {
  fifty?: boolean;
  division?: boolean;
  position?: boolean;
  shuffle?: boolean;
}

export interface ClueBoard {
  slots: ClueCandidate[][];
  /** Best star tier on the board when Sorare showed it. */
  bestRank: number | null;
  /**
   * Special Star: one card, at an unknown place, comes from its own table. Per star tier: the share of the
   * chance in `slots` that comes from that card. You see only the mix, so the picks use the mix too.
   */
  sureShare?: number[];
}

export interface ClueOutcome {
  /** Average value of the card you end up with. */
  value: number;
  /** Chance (0..1) that it is a 4 star card or better. */
  fourStarPlus: number;
  /** Chance (0..1) that it is one of the best cards of the board. */
  best: number;
}

export interface ClueSimulation {
  /** One result per clue set. */
  outcomes: ClueOutcome[];
  /** The same, split by the best star tier on the board; the shares add up to 1. */
  byBest: Array<{ rank: number; share: number; outcomes: ClueOutcome[] }>;
}

const TIERS = 9;
const FOUR_STAR_RANK = 2;
/** Cells per tier: 7 divisions (0 = unknown) x 4 positions (0 = unknown). */
const POSITION_IDS = 4;
const CELLS = 7 * POSITION_IDS;
/** Boards per best star tier. Every tier gets the same number, so rare good boards are not guessed from a few cases. */
const BOARDS_PER_TIER = 300;

function seededRandom(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SlotModel {
  tierMass: Float64Array;
  /** Mass and value per tier and visible cell; index 0-3 = which clues are shown (1 = division, 2 = position). */
  mass: Float64Array[];
  value: Float64Array[];
}

const visibleCell = (cell: number, shown: number): number =>
  (shown & 1 ? Math.floor(cell / POSITION_IDS) * POSITION_IDS : 0) + (shown & 2 ? cell % POSITION_IDS : 0);

function buildSlotModel(slot: ClueCandidate[], idOf: (kind: "d" | "p", name: string | null) => number): SlotModel {
  const model: SlotModel = {
    tierMass: new Float64Array(TIERS),
    mass: [0, 1, 2, 3].map(() => new Float64Array(TIERS * CELLS)),
    value: [0, 1, 2, 3].map(() => new Float64Array(TIERS * CELLS)),
  };
  const total = slot.reduce((s, c) => s + c.prob, 0);
  for (const c of slot) {
    // Sorare shows one position per card; a player with two can show either.
    const positions = c.positions.length > 0 ? c.positions : [null];
    const p = c.prob / total / positions.length;
    for (const pos of positions) {
      const cell = idOf("d", c.division) * POSITION_IDS + idOf("p", pos);
      model.tierMass[c.tierRank] += p;
      for (let shown = 0; shown < 4; shown += 1) {
        const at = c.tierRank * CELLS + visibleCell(cell, shown);
        model.mass[shown][at] += p;
        model.value[shown][at] += p * c.value;
      }
    }
  }
  return model;
}

interface SampledBoard {
  tiers: number[];
  cells: number[];
  topFive: number[];
}

/**
 * Plays many boards that fit everything known so far and measures the card you end up with, for each set of
 * clues. It only uses the odds: nothing about the real hidden cards is known or read.
 * `knowsBest` = you see the best star tier before you pick.
 */
export function simulateClues(board: ClueBoard, sets: ClueSet[], knowsBest: boolean): ClueSimulation | null {
  const filled = board.slots.filter((s) => s.length > 0);
  if (filled.length === 0) return null;
  const ids = { d: new Map<string, number>(), p: new Map<string, number>() };
  const idOf = (kind: "d" | "p", name: string | null): number => {
    if (!name) return 0;
    const map = ids[kind];
    if (!map.has(name)) map.set(name, map.size + 1);
    return map.get(name) ?? 0;
  };
  const models = new Map<ClueCandidate[], SlotModel>();
  const slots = filled.map((s) => {
    const model = models.get(s) ?? buildSlotModel(s, idOf);
    models.set(s, model);
    return model;
  });
  const all = slots.map((_, i) => i);
  const rand = seededRandom(20261224 + slots.length);

  // Without a sure card there is one layout; with one, it can be behind every slot.
  const { sureShare } = board;
  const layouts = (sureShare ? all : [-1]).map((sure) =>
    slots.map((s, i) => (sureShare ? s.tierMass.map((m, t) => m * (i === sure ? sureShare[t] : 1 - sureShare[t])) : s.tierMass)),
  );
  const tail = (mass: Float64Array, rank: number): number => mass.subarray(rank).reduce((a, b) => a + b, 0);
  /** Weight of a layout where every card is of tier `rank` or worse; the difference of two gives that best tier. */
  const noneBetter = (layout: Float64Array[], rank: number): number => layout.reduce((prod, mass) => prod * tail(mass, rank), 1);
  const layoutWeights = (rank: number): number[] => layouts.map((l) => Math.max(0, noneBetter(l, rank) - noneBetter(l, rank + 1)));
  const ranks = (board.bestRank !== null ? [board.bestRank] : Array.from({ length: TIERS }, (_, r) => r)).map((rank) => ({
    rank,
    share: layoutWeights(rank).reduce((a, b) => a + b, 0),
  }));
  const shareSum = ranks.reduce((s, r) => s + r.share, 0);
  if (shareSum <= 0) return null;
  ranks.forEach((r) => (r.share /= shareSum));

  /** Boards whose best card has exactly this tier. */
  const sampleBoards = (rank: number): SampledBoard[] => {
    const weights = layoutWeights(rank);
    const plans = layouts.map((layout) => {
      const hit = layout.map((mass) => (tail(mass, rank) > 0 ? mass[rank] / tail(mass, rank) : 0));
      /** Chance that none of the slots from i on is the best tier. */
      const missFrom = new Array<number>(slots.length + 1).fill(1);
      for (let i = slots.length - 1; i >= 0; i -= 1) missFrom[i] = missFrom[i + 1] * (1 - hit[i]);
      return { layout, hit, missFrom };
    });
    const weightSum = weights.reduce((a, b) => a + b, 0);
    return Array.from({ length: BOARDS_PER_TIER }, () => {
      let at = 0;
      for (let left = rand() * weightSum - weights[0]; left > 0 && at < weights.length - 1; left -= weights[at]) at += 1;
      const { layout, hit, missFrom } = plans[at];
      let found = false;
      const tiers: number[] = [];
      const cells: number[] = [];
      slots.forEach((s, i) => {
        const isBest = rand() < (found ? hit[i] : hit[i] / Math.max(1e-12, 1 - missFrom[i]));
        let tier = rank;
        if (isBest) found = true;
        else {
          let left = rand() * tail(layout[i], rank + 1);
          tier = TIERS - 1;
          for (let t = rank + 1; t < TIERS; t += 1) {
            if (layout[i][t] <= 0) continue;
            tier = t;
            left -= layout[i][t];
            if (left < 0) break;
          }
        }
        let left = rand() * s.tierMass[tier];
        let cell = 0;
        for (let c = 0; c < CELLS; c += 1) {
          const m = s.mass[3][tier * CELLS + c];
          if (m <= 0) continue;
          cell = c;
          left -= m;
          if (left < 0) break;
        }
        tiers.push(tier);
        cells.push(cell);
      });
      const order = tiers.map((t, i) => ({ i, key: t + rand() * 0.5 })).sort((a, b) => a.key - b.key);
      return { tiers, cells, topFive: order.slice(0, 5).map((x) => x.i) };
    });
  };
  const sampled = ranks.filter((r) => r.share > 1e-9).map((r) => ({ ...r, boards: sampleBoards(r.rank) }));

  /** How much more often a card of each tier is among the best 5 than on the whole board. */
  const keptRatio = (classes: typeof sampled): number[] => {
    const kept = new Array<number>(TIERS).fill(0);
    const seen = new Array<number>(TIERS).fill(0);
    for (const c of classes) {
      for (const b of c.boards) {
        b.tiers.forEach((t) => (seen[t] += c.share));
        b.topFive.forEach((i) => (kept[b.tiers[i]] += c.share));
      }
    }
    return seen.map((n, t) => (n > 0 ? kept[t] / n : 0));
  };
  const ratioAll = keptRatio(sampled);

  /** The slots with the highest expected value from what you see; identical ones share the pick. */
  const bestPicks = (b: SampledBoard, pool: number[], shown: number, ratio: number[] | null, bestRank: number | null): number[] => {
    const seen = pool.map((i) => {
      const from = visibleCell(b.cells[i], shown);
      let weight = 0;
      let value = 0;
      let bestWeight = 0;
      let bestValue = 0;
      for (let t = bestRank ?? 0; t < TIERS; t += 1) {
        const at = t * CELLS + from;
        const factor = ratio ? ratio[t] : 1;
        const w = slots[i].mass[shown][at] * factor;
        if (w <= 0) continue;
        const v = slots[i].value[shown][at] * factor;
        weight += w;
        value += v;
        if (t === bestRank) {
          bestWeight = w;
          bestValue = v;
        }
      }
      return weight > 0
        ? { expected: value / weight, rest: (value - bestValue) / weight, miss: 1 - bestWeight / weight }
        : { expected: 0, rest: 0, miss: 1 };
    });
    // At least one of these cards is the best tier: that makes the likely ones more likely.
    const score = seen.map((s, k) => {
      if (bestRank === null) return s.expected;
      const othersMiss = seen.reduce((prod, o, j) => (j === k ? prod : prod * o.miss), 1);
      const someHit = 1 - othersMiss * s.miss;
      return someHit > 1e-12 ? (s.expected - s.rest * othersMiss) / someHit : s.expected;
    });
    const top = Math.max(...score);
    return pool.filter((_, k) => score[k] >= top - 1e-9 * Math.max(1, Math.abs(top)));
  };

  const byBest = sampled.map((c) => {
    const ratioKnown = keptRatio([c]);
    const outcomes = sets.map((set): ClueOutcome => {
      const shown = (set.division ? 1 : 0) + (set.position ? 2 : 0);
      const cut = Boolean(set.fifty) && slots.length > 5;
      const ratio = cut ? (knowsBest ? ratioKnown : ratioAll) : null;
      const sum: ClueOutcome = { value: 0, fourStarPlus: 0, best: 0 };
      for (const b of c.boards) {
        const pool = cut ? b.topFive : all;
        const picks = bestPicks(b, pool, shown, ratio, knowsBest ? c.rank : null);
        // The average card of this tier and cell instead of one player: same result, less noise.
        const worth = (i: number): number => {
          const at = b.tiers[i] * CELLS + b.cells[i];
          return slots[i].value[3][at] / slots[i].mass[3][at];
        };
        const mean = (list: number[], f: (i: number) => number): number => list.reduce((s, i) => s + f(i), 0) / list.length;
        const isFour = (i: number): number => Number(b.tiers[i] <= FOUR_STAR_RANK);
        const isBest = (i: number): number => Number(b.tiers[i] === c.rank);
        if (!set.shuffle) {
          sum.value += mean(picks, worth);
          sum.fourStarPlus += mean(picks, isFour);
          sum.best += mean(picks, isBest);
          continue;
        }
        // After the pick every card is shown: shuffle when the average of the board beats the picked card.
        const average = mean(pool, worth);
        const orShuffle = (f: (i: number) => number) => (i: number): number => (worth(i) >= average ? f(i) : mean(pool, f));
        sum.value += mean(picks, orShuffle(worth));
        sum.fourStarPlus += mean(picks, orShuffle(isFour));
        sum.best += mean(picks, orShuffle(isBest));
      }
      const n = c.boards.length;
      return { value: sum.value / n, fourStarPlus: sum.fourStarPlus / n, best: sum.best / n };
    });
    return { rank: c.rank, share: c.share, outcomes };
  });

  const mix = (k: number, key: keyof ClueOutcome): number => byBest.reduce((s, c) => s + c.share * c.outcomes[k][key], 0);
  return {
    outcomes: sets.map((_, k) => ({ value: mix(k, "value"), fourStarPlus: mix(k, "fourStarPlus"), best: mix(k, "best") })),
    byBest,
  };
}
