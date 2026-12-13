/**
 * Pure, deterministic 2,000-sample Monte Carlo simulator for Sorare NBA lineups.
 *
 * Models Sorare NBA's real peak-game scoring rule: each player plays `k` games (0..4)
 * in a Game Week and contributes their single highest game score `max(G_1, ..., G_k)`
 * multiplied by card power/XP boosts, with log-normal positive skew, teammate game-script
 * correlation, and injury/GTD DNP risk.
 */

export interface MonteCarloSlotInput {
  slug: string;
  teamSlug?: string | null;
  /** Expected single-game Sorare score before card power/boost multiplier. */
  singleGameMean: number;
  /** Coefficient of variation (default ~0.34 for typical NBA fantasy scoring). */
  cv?: number;
  /** Number of NBA games this player's team plays in the Game Week window (0..4). */
  gamesInWindow: number;
  /** Card power multiplier (e.g. 1.15 for +15% total bonus). Default 1.0. */
  multiplier?: number;
  /** Probability the player suits up in a given game (1.0 healthy, ~0.55 GTD, 0.0 OUT). */
  playProbability?: number;
}

export interface MonteCarloTargets {
  rewardCutoff?: number | null;
  cashCutoff?: number | null;
  topTenCutoff?: number | null;
}

export interface MonteCarloLineupResult {
  samples: number;
  mean: number;
  p10Floor: number;
  p50Median: number;
  p90Ceiling: number;
  p95Moonshot: number;
  rewardOddsPct: number | null;
  cashOddsPct: number | null;
  topTenOddsPct: number | null;
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextStandardNormal(rand: () => number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Calibrates a peak-of-GW projected mean back to the underlying single-game mean
 * so `simulateLineupMonteCarlo`'s `max(G_1..G_k)` matches the expected peak projection
 * instead of over-inflating 2G-4G or high-CV cards.
 *
 * Expected max of k standard normals: E[M_1]=0, E[M_2]=0.5642, E[M_3]=0.8463, E[M_4]=1.0294.
 */
export function calibrateSingleGameMeanForPeakMc(
  peakMeanBeforePower: number,
  gamesInWindow: number,
  cv = 0.34,
): number {
  if (!(peakMeanBeforePower > 0) || gamesInWindow <= 0) return 0;
  const k = Math.max(1, Math.min(5, Math.floor(gamesInWindow)));
  if (k === 1) return peakMeanBeforePower;
  const safeCv = Math.max(0.12, Math.min(0.85, Number.isFinite(cv) ? cv : 0.34));
  const sigma = Math.sqrt(Math.log(1 + safeCv * safeCv));
  const expectedMaxZ = k === 2 ? 0.5642 : k === 3 ? 0.8463 : k === 4 ? 1.0294 : 1.163;
  // For LogNormal(mu, sigma^2), E[max(G_1..G_k)] / E[G_1] ~= exp(expectedMaxZ * sigma - 0.5 * sigma^2)
  // clamped slightly above 1.0 so higher-game slates still have higher expected peak.
  const ratio = Math.max(1.04, Math.min(1.65, Math.exp(expectedMaxZ * sigma - 0.35 * sigma * sigma)));
  return peakMeanBeforePower / ratio;
}

function percentile(sorted: Float64Array, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1))));
  return sorted[idx];
}

/**
 * Runs a fast deterministic Monte Carlo simulation (default 2,000 samples) for a Sorare NBA lineup.
 * Typical runtime: < 2ms for 5 slots x 2,000 samples.
 */
export function simulateLineupMonteCarlo(
  slots: MonteCarloSlotInput[],
  targets: MonteCarloTargets = {},
  options: { samples?: number; teamCorrelation?: number } = {},
): MonteCarloLineupResult {
  const samples = Math.max(200, Math.min(5000, Math.floor(options.samples ?? 2000)));
  const rho = Math.max(-0.25, Math.min(0.45, options.teamCorrelation ?? -0.05));

  if (slots.length === 0) {
    return {
      samples,
      mean: 0,
      p10Floor: 0,
      p50Median: 0,
      p90Ceiling: 0,
      p95Moonshot: 0,
      rewardOddsPct: targets.rewardCutoff ? 0 : null,
      cashOddsPct: targets.cashCutoff ? 0 : null,
      topTenOddsPct: targets.topTenCutoff ? 0 : null,
    };
  }

  const seedKey = slots
    .map(
      (s) =>
        `${s.slug}:${Math.round(s.singleGameMean * 10)}:${s.gamesInWindow}:${Math.round((s.multiplier ?? 1) * 100)}`,
    )
    .join("|");
  const rand = createMulberry32(hashSeed(seedKey));

  // Precompute log-normal parameters per slot:
  // If X ~ LogNormal(mu, sigma^2), E[X] = exp(mu + sigma^2 / 2) = mean, CV^2 = exp(sigma^2) - 1.
  const prepped = slots.map((slot, idx) => {
    const mean = Math.max(0, Number.isFinite(slot.singleGameMean) ? slot.singleGameMean : 0);
    const cv = Math.max(0.12, Math.min(0.85, slot.cv ?? 0.34));
    const sigma = Math.sqrt(Math.log(1 + cv * cv));
    const mu = mean > 0 ? Math.log(mean) - 0.5 * sigma * sigma : 0;
    const games = Math.max(0, Math.min(5, Math.floor(slot.gamesInWindow)));
    const mult = Math.max(0.5, Math.min(2.5, slot.multiplier ?? 1));
    const playProb = Math.max(0, Math.min(1, slot.playProbability ?? 1));
    const teamKey = (slot.teamSlug ?? "").trim().toLowerCase();
    return { idx, mean, sigma, mu, games, mult, playProb, teamKey };
  });

  // Group active slots by NBA team so teammates playing the same game g share exact equicorrelation.
  const teamGroupsMap = new Map<string, number[]>();
  const soloIndices: number[] = [];
  let maxGames = 0;
  for (const p of prepped) {
    if (p.mean <= 0 || p.games <= 0 || p.playProb <= 0) continue;
    if (p.games > maxGames) maxGames = p.games;
    if (p.teamKey) {
      const list = teamGroupsMap.get(p.teamKey) ?? [];
      list.push(p.idx);
      teamGroupsMap.set(p.teamKey, list);
    } else {
      soloIndices.push(p.idx);
    }
  }
  const teamGroups = Array.from(teamGroupsMap.values());

  const totals = new Float64Array(samples);
  let sumTotals = 0;
  let rewardHits = 0;
  let cashHits = 0;
  let topTenHits = 0;

  const rewardCutoff =
    typeof targets.rewardCutoff === "number" && targets.rewardCutoff > 0
      ? targets.rewardCutoff
      : null;
  const cashCutoff =
    typeof targets.cashCutoff === "number" && targets.cashCutoff > 0 ? targets.cashCutoff : null;
  const topTenCutoff =
    typeof targets.topTenCutoff === "number" && targets.topTenCutoff > 0
      ? targets.topTenCutoff
      : null;

  const bestGameBySlot = new Float64Array(prepped.length);
  const groupU: number[] = [];

  for (let i = 0; i < samples; i += 1) {
    bestGameBySlot.fill(0);

    for (let g = 0; g < maxGames; g += 1) {
      // Independent non-grouped slots
      for (let k = 0; k < soloIndices.length; k += 1) {
        const idx = soloIndices[k];
        const p = prepped[idx];
        if (g >= p.games) continue;
        if (p.playProb < 1 && rand() > p.playProb) continue;
        const z = nextStandardNormal(rand);
        const gameScore = Math.exp(p.mu + p.sigma * z);
        if (gameScore > bestGameBySlot[idx]) bestGameBySlot[idx] = gameScore;
      }

      // Teammates on the same NBA team: exact closed-form Gaussian equicorrelation per game g
      for (let gi = 0; gi < teamGroups.length; gi += 1) {
        const grp = teamGroups[gi];
        groupU.length = 0;
        let uSum = 0;
        for (let k = 0; k < grp.length; k += 1) {
          const idx = grp[k];
          const p = prepped[idx];
          if (g >= p.games) continue;
          const u = nextStandardNormal(rand);
          groupU.push(u);
          uSum += u;
        }
        const m = groupU.length;
        if (m === 0) continue;

        let a = 1;
        let b = 0;
        if (m > 1 && rho !== 0) {
          const effRho = Math.max(-1 / (m - 1) + 1e-4, rho);
          a = Math.sqrt(1 - effRho);
          b = -a + Math.sqrt(Math.max(0, a * a + m * effRho));
        }
        const uMean = uSum / m;

        let uPos = 0;
        for (let k = 0; k < grp.length; k += 1) {
          const idx = grp[k];
          const p = prepped[idx];
          if (g >= p.games) continue;
          const z = a * groupU[uPos] + b * uMean;
          uPos += 1;
          if (p.playProb < 1 && rand() > p.playProb) continue;
          const gameScore = Math.exp(p.mu + p.sigma * z);
          if (gameScore > bestGameBySlot[idx]) bestGameBySlot[idx] = gameScore;
        }
      }
    }

    let lineupScore = 0;
    for (let s = 0; s < prepped.length; s += 1) {
      lineupScore += bestGameBySlot[s] * prepped[s].mult;
    }

    totals[i] = lineupScore;
    sumTotals += lineupScore;
    if (rewardCutoff !== null && lineupScore >= rewardCutoff) rewardHits += 1;
    if (cashCutoff !== null && lineupScore >= cashCutoff) cashHits += 1;
    if (topTenCutoff !== null && lineupScore >= topTenCutoff) topTenHits += 1;
  }

  totals.sort();

  return {
    samples,
    mean: round1(sumTotals / samples),
    p10Floor: round1(percentile(totals, 0.1)),
    p50Median: round1(percentile(totals, 0.5)),
    p90Ceiling: round1(percentile(totals, 0.9)),
    p95Moonshot: round1(percentile(totals, 0.95)),
    rewardOddsPct: rewardCutoff !== null ? round1((rewardHits / samples) * 100) : null,
    cashOddsPct: cashCutoff !== null ? round1((cashHits / samples) * 100) : null,
    topTenOddsPct: topTenCutoff !== null ? round1((topTenHits / samples) * 100) : null,
  };
}
