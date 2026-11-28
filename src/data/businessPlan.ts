import type {
  BusinessPlanAdminConfig,
  FixedInvestmentPlan,
  InvestmentCycleDays,
  LevelCommissionRule,
  RankRewardTier,
} from '../types/trading.ts';

/**
 * TEMPORARY LIVE TESTING MODE:
 * Maps 56 Days -> 10 Minutes, 28 Days -> 6 Minutes, 14 Days -> 4 Minutes, 7 Days -> 2 Minutes.
 * Set FAST_CYCLE_TEST_MODE = false after testing to restore 56, 28, 14, and 7 days.
 */
export const FAST_CYCLE_TEST_MODE = false;

export const FAST_TEST_CYCLE_MINUTES: Record<InvestmentCycleDays, number> = {
  56: 10,
  28: 6,
  14: 4,
  7: 2,
};

export function getCycleDurationMs(cycleDays: InvestmentCycleDays): number {
  if (FAST_CYCLE_TEST_MODE) {
    const mins = FAST_TEST_CYCLE_MINUTES[cycleDays] ?? 10;
    return mins * 60_000;
  }
  return cycleDays * 86_400_000;
}

export function formatCycleDurationLabel(
  cycleDays: InvestmentCycleDays,
  style: 'short' | 'button' | 'full' = 'button'
): string {
  if (FAST_CYCLE_TEST_MODE) {
    const mins = FAST_TEST_CYCLE_MINUTES[cycleDays] ?? 10;
    if (style === 'short') return `${mins}m`;
    if (style === 'button') return `${mins} Min`;
    return `${mins} Min (${cycleDays}D)`;
  }
  if (style === 'short') return `${cycleDays}D`;
  return `${cycleDays} Days`;
}

export const FIXED_INVESTMENT_PLANS: FixedInvestmentPlan[] = [
  {
    cycleDays: 56,
    title: FAST_CYCLE_TEST_MODE
      ? '10-Minute Smart Yield Returns Cycle (56D Plan)'
      : '56-Day Smart Yield Returns Cycle',
    minInvestmentUsdt: 10,
    roiPct: 54,
    bonusPct: 0,
    totalReturnPct: 154,
    exampleInvestmentUsdt: 100,
    exampleReturnUsdt: 154,
    summary: FAST_CYCLE_TEST_MODE
      ? 'Live Test Mode (10 Minutes = 56D Plan): Commit a minimum of 10 USDT. Smart Yield Returns pays 54% fixed yield (154% total payout) and automatically returns funds to your USDT wallet after 10 minutes.'
      : 'In the 56-day cycle, commit a minimum of 10 USDT. Smart Yield Returns pays 54% fixed yield (154% total payout) and automatically returns funds to your initiator wallet address upon expiry.',
    exampleText: FAST_CYCLE_TEST_MODE
      ? 'Invest 100 USDT → Receive 154.00 USDT gross return after 10 minutes (+54.00 USDT yield).'
      : 'Invest 100 USDT → Receive 154.00 USDT total return after 56 days (+54.00 USDT yield).',
  },
  {
    cycleDays: 28,
    title: FAST_CYCLE_TEST_MODE
      ? '6-Minute Accelerated Yield Cycle (28D Plan)'
      : '28-Day Accelerated Yield Cycle',
    minInvestmentUsdt: 10,
    roiPct: 24,
    bonusPct: 0,
    totalReturnPct: 124,
    exampleInvestmentUsdt: 100,
    exampleReturnUsdt: 124,
    summary: FAST_CYCLE_TEST_MODE
      ? 'Live Test Mode (6 Minutes = 28D Plan): Invest a minimum of 10 USDT for 6 minutes and Smart Yield Returns automatically returns 24% profit plus principal (124% total) to your USDT wallet.'
      : 'In the 28-day cycle, invest for 28 days (minimum 10 USDT) and Smart Yield Returns automatically returns 24% profit plus principal (124% total) directly to your initiator wallet address.',
    exampleText: FAST_CYCLE_TEST_MODE
      ? 'Invest 100 USDT → Receive 124.00 USDT gross return after 6 minutes (+24.00 USDT yield).'
      : 'Invest 100 USDT → Receive 124.00 USDT total return after 28 days (+24.00 USDT yield).',
  },
  {
    cycleDays: 14,
    title: FAST_CYCLE_TEST_MODE
      ? '4-Minute Momentum Yield Cycle (14D Plan)'
      : '14-Day Momentum Yield Cycle',
    minInvestmentUsdt: 10,
    roiPct: 10,
    bonusPct: 0,
    totalReturnPct: 110,
    exampleInvestmentUsdt: 100,
    exampleReturnUsdt: 110,
    summary: FAST_CYCLE_TEST_MODE
      ? 'Live Test Mode (4 Minutes = 14D Plan): Commit a minimum of 10 USDT for 4 minutes; Smart Yield Returns settlement returns 10% yield plus principal (110% total) upon maturity.'
      : 'In the 14-day cycle, commit a minimum of 10 USDT for 14 days; Smart Yield Returns settlement returns 10% yield plus principal (110% total) after maturity.',
    exampleText: FAST_CYCLE_TEST_MODE
      ? 'Invest 100 USDT → Receive 110.00 USDT gross return after 4 minutes (+10.00 USDT yield).'
      : 'Invest 100 USDT → Receive 110.00 USDT total return after 14 days (+10.00 USDT yield).',
  },
  {
    cycleDays: 7,
    title: FAST_CYCLE_TEST_MODE
      ? '2-Minute Rapid Yield Cycle (7D Plan)'
      : '7-Day Rapid Yield Cycle',
    minInvestmentUsdt: 10,
    roiPct: 4,
    bonusPct: 0,
    totalReturnPct: 104,
    exampleInvestmentUsdt: 100,
    exampleReturnUsdt: 104,
    summary: FAST_CYCLE_TEST_MODE
      ? 'Live Test Mode (2 Minutes = 7D Plan): Commit a minimum of 10 USDT for 2 minutes and Smart Yield Returns automatically routes 104% gross return back to your USDT wallet.'
      : 'In the 7-day cycle, commit a minimum of 10 USDT for 7 days and Smart Yield Returns automatically routes 104% total return back to your initiator wallet address.',
    exampleText: FAST_CYCLE_TEST_MODE
      ? 'Invest 100 USDT → Receive 104.00 USDT gross return after 2 minutes (+4.00 USDT yield).'
      : 'Invest 100 USDT → Receive 104.00 USDT total return after 7 days (+4.00 USDT yield).',
  },
];

export const LEVEL_COMMISSION_RULES: LevelCommissionRule[] = [
  { level: 1, commissionPct: 20, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 2, commissionPct: 10, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 3, commissionPct: 6, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 4, commissionPct: 4, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 5, commissionPct: 2, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 6, commissionPct: 2, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 7, commissionPct: 1, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 8, commissionPct: 1, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 9, commissionPct: 1, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 10, commissionPct: 1, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 11, commissionPct: 1, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
  { level: 12, commissionPct: 1, minDirectReferrals: 0, minSelfVolumeUsdt: 0 },
];

export const LEVEL_UNLOCK_MILESTONES = [
  {
    tier: 'Tier 1 Instant (Levels 1 – 4)',
    directReferrals: 0,
    selfVolumeUsdt: 0,
    levelsOpened: 4,
    description: 'Levels 1 to 4 (40% combined ROI-on-ROI) credit INSTANTLY upon partner investment across all cycle timeframes.',
  },
  {
    tier: 'Tier 2 Instant (Levels 5 – 8)',
    directReferrals: 0,
    selfVolumeUsdt: 0,
    levelsOpened: 8,
    description: 'Levels 5 to 8 (6% combined ROI-on-ROI) credit INSTANTLY across all cycle timeframes with zero gatekeeping.',
  },
  {
    tier: 'Tier 3 Instant (Levels 9 – 12)',
    directReferrals: 0,
    selfVolumeUsdt: 0,
    levelsOpened: 12,
    description: 'All 12 Levels (50% total ROI-on-ROI) are active immediately for instant USDT payout on every referral investment.',
  },
];

export const RANK_REWARD_TIERS: RankRewardTier[] = [
  {
    id: 'silver',
    name: 'Silver Rank',
    requirementType: 'VOLUME',
    strongLegLabel: '$5,000 Fresh Strong Leg',
    weakerLegLabel: '$5,000 Fresh Weaker Leg',
    requiredVolumeUsdt: 5000,
    instantRewardUsdt: 100,
    weeklyRewardUsdt: 25,
    weeklyDurationWeeks: 10,
    adminControlled: true,
  },
  {
    id: 'gold',
    name: 'Gold Rank',
    requirementType: 'VOLUME',
    strongLegLabel: '$10,000 Fresh Strong Leg',
    weakerLegLabel: '$10,000 Fresh Weaker Leg',
    requiredVolumeUsdt: 10000,
    instantRewardUsdt: 200,
    weeklyRewardUsdt: 40,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'diamond',
    name: 'Diamond Rank',
    requirementType: 'VOLUME',
    strongLegLabel: '$25,000 Fresh Strong Leg',
    weakerLegLabel: '$25,000 Fresh Weaker Leg',
    requiredVolumeUsdt: 25000,
    instantRewardUsdt: 400,
    weeklyRewardUsdt: 80,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'platinum',
    name: 'Platinum Rank',
    requirementType: 'VOLUME',
    strongLegLabel: '$50,000 Fresh Strong Leg',
    weakerLegLabel: '$50,000 Fresh Weaker Leg',
    requiredVolumeUsdt: 50000,
    instantRewardUsdt: 1000,
    weeklyRewardUsdt: 200,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'ruby',
    name: 'Ruby Rank',
    requirementType: 'VOLUME',
    strongLegLabel: '$100,000 Fresh Strong Leg',
    weakerLegLabel: '$100,000 Fresh Weaker Leg',
    requiredVolumeUsdt: 100000,
    instantRewardUsdt: 2500,
    weeklyRewardUsdt: 500,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'emerald',
    name: 'Emerald Rank',
    requirementType: 'ACHIEVER',
    strongLegLabel: '1 Ruby Achiever',
    weakerLegLabel: '1 Ruby Achiever',
    requiredAchieverRankId: 'ruby',
    requiredAchieverCount: 1,
    instantRewardUsdt: 5000,
    weeklyRewardUsdt: 1000,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'sapphire',
    name: 'Sapphire Rank',
    requirementType: 'ACHIEVER',
    strongLegLabel: '1 Emerald Achiever',
    weakerLegLabel: '1 Emerald Achiever',
    requiredAchieverRankId: 'emerald',
    requiredAchieverCount: 1,
    instantRewardUsdt: 15000,
    weeklyRewardUsdt: 2500,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'titanium',
    name: 'Titanium Rank',
    requirementType: 'ACHIEVER',
    strongLegLabel: '1 Sapphire Achiever',
    weakerLegLabel: '1 Sapphire Achiever',
    requiredAchieverRankId: 'sapphire',
    requiredAchieverCount: 1,
    instantRewardUsdt: 30000,
    weeklyRewardUsdt: 5000,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'crown',
    name: 'Crown Rank',
    requirementType: 'ACHIEVER',
    strongLegLabel: '1 Titanium Achiever',
    weakerLegLabel: '1 Titanium Achiever',
    requiredAchieverRankId: 'titanium',
    requiredAchieverCount: 1,
    instantRewardUsdt: 70000,
    weeklyRewardUsdt: 12000,
    weeklyDurationWeeks: 10,
  },
  {
    id: 'elite_supreme',
    name: 'Elite Supreme Rank',
    requirementType: 'ACHIEVER',
    strongLegLabel: '1 Crown Achiever',
    weakerLegLabel: '1 Crown Achiever',
    requiredAchieverRankId: 'crown',
    requiredAchieverCount: 1,
    instantRewardUsdt: 200000,
    weeklyRewardUsdt: 0,
    weeklyDurationWeeks: 0,
    dailyUnlimitedUsdt: 2000,
    companyTurnoverSharePct: 5,
  },
];

export function getCycleUnlockStatus(
  fixedInvestments: Array<{ cycleDays: InvestmentCycleDays; status: string }>
): {
  unlocked56: boolean;
  unlocked28: boolean;
  unlocked14: boolean;
  unlocked7: boolean;
  hasSettledBaseCycle: boolean;
  hasSettled14Cycle: boolean;
} {
  const hasSettledBaseCycle = fixedInvestments.some(
    (inv) => inv.status === 'SETTLED' && (inv.cycleDays === 56 || inv.cycleDays === 28)
  );
  const hasSettled14Cycle = fixedInvestments.some(
    (inv) => inv.status === 'SETTLED' && inv.cycleDays === 14
  );
  return {
    unlocked56: true,
    unlocked28: true,
    unlocked14: hasSettledBaseCycle,
    unlocked7: hasSettledBaseCycle && hasSettled14Cycle,
    hasSettledBaseCycle,
    hasSettled14Cycle,
  };
}

export function isCycleUnlockedForUser(
  cycleDays: InvestmentCycleDays,
  fixedInvestments: Array<{ cycleDays: InvestmentCycleDays; status: string }>
): boolean {
  const status = getCycleUnlockStatus(fixedInvestments);
  if (cycleDays === 56) return status.unlocked56;
  if (cycleDays === 28) return status.unlocked28;
  if (cycleDays === 14) return status.unlocked14;
  return status.unlocked7;
}

export function computeUnlockedLevels(_directReferrals: number, _selfVolumeUsdt: number): number {
  return 12;
}

export const VOLUME_RANK_SEQUENCE = ['silver', 'gold', 'diamond', 'platinum', 'ruby'] as const;

export function getPreviousVolumeRankId(rankId: string): string | null {
  const idx = VOLUME_RANK_SEQUENCE.indexOf(rankId as (typeof VOLUME_RANK_SEQUENCE)[number]);
  if (idx <= 0) return null;
  return VOLUME_RANK_SEQUENCE[idx - 1];
}

export function computeFreshRankLegVolumes(params: {
  strongLegVolumeUsdt: number;
  weakerLegVolumeUsdt: number;
  rankConsumedVolumeUsdt?: number;
  claimedRankIds?: string[];
}): {
  consumedVolumeUsdt: number;
  freshStrongLegUsdt: number;
  freshWeakerLegUsdt: number;
} {
  let consumed = Math.max(0, Number(params.rankConsumedVolumeUsdt) || 0);
  if (consumed === 0 && Array.isArray(params.claimedRankIds) && params.claimedRankIds.length > 0) {
    for (const tier of RANK_REWARD_TIERS) {
      if (tier.requirementType === 'VOLUME' && params.claimedRankIds.includes(tier.id)) {
        consumed += tier.requiredVolumeUsdt || 0;
      }
    }
  }
  return {
    consumedVolumeUsdt: Number(consumed.toFixed(2)),
    freshStrongLegUsdt: Number(Math.max(0, params.strongLegVolumeUsdt - consumed).toFixed(2)),
    freshWeakerLegUsdt: Number(Math.max(0, params.weakerLegVolumeUsdt - consumed).toFixed(2)),
  };
}

export function isRankQualified(
  tier: RankRewardTier,
  params: {
    selfInvestmentUsdt: number;
    strongLegVolumeUsdt: number;
    weakerLegVolumeUsdt: number;
    strongLegAchievers: Record<string, number>;
    weakerLegAchievers: Record<string, number>;
    admin: BusinessPlanAdminConfig;
    claimedRankIds?: string[];
    rankConsumedVolumeUsdt?: number;
  }
): boolean {
  if (Array.isArray(params.claimedRankIds) && params.claimedRankIds.includes(tier.id)) {
    return false;
  }
  if (params.selfInvestmentUsdt < params.admin.minSelfInvestmentForRankUsdt) {
    return false;
  }
  if (tier.id === 'silver' && !params.admin.silverRankAdminOptionEnabled) {
    return false;
  }

  const eq = params.admin.equalOrHigherMatching;
  if (tier.requirementType === 'VOLUME') {
    const prevRankId = getPreviousVolumeRankId(tier.id);
    if (prevRankId && (!params.claimedRankIds || !params.claimedRankIds.includes(prevRankId))) {
      return false;
    }
    const { freshStrongLegUsdt, freshWeakerLegUsdt } = computeFreshRankLegVolumes({
      strongLegVolumeUsdt: params.strongLegVolumeUsdt,
      weakerLegVolumeUsdt: params.weakerLegVolumeUsdt,
      rankConsumedVolumeUsdt: params.rankConsumedVolumeUsdt,
      claimedRankIds: params.claimedRankIds,
    });
    const req = tier.requiredVolumeUsdt || 0;
    return eq
      ? freshStrongLegUsdt >= req && freshWeakerLegUsdt >= req
      : freshStrongLegUsdt > req && freshWeakerLegUsdt > req;
  }

  const rankId = tier.requiredAchieverRankId || '';
  const reqCount = tier.requiredAchieverCount || 1;
  const strongCount = params.strongLegAchievers[rankId] || 0;
  const weakCount = params.weakerLegAchievers[rankId] || 0;
  return eq
    ? strongCount >= reqCount && weakCount >= reqCount
    : strongCount > reqCount && weakCount > reqCount;
}

/**
 * Returns true if the member currently has at least one running (unexpired)
 * Smart Yield Returns cycle. Once the term ends (settled or matured), returns false.
 */
export function hasActiveSmartYieldPlan(
  fixedInvestments: Array<{ status: string; maturesAt: string }> | undefined | null,
  nowMs = Date.now()
): boolean {
  if (!Array.isArray(fixedInvestments) || fixedInvestments.length === 0) return false;
  return fixedInvestments.some(
    (inv) => inv.status === 'ACTIVE' && new Date(inv.maturesAt).getTime() > nowMs
  );
}

/**
 * Returns the highest previous Smart Yield Returns principal (USDT) invested by the member.
 * Any subsequent investment must be equal to or greater than this amount.
 */
export function getHighestPreviousInvestmentUsdt(
  fixedInvestments: Array<{ principalUsdt: number }> | undefined | null
): number {
  if (!Array.isArray(fixedInvestments) || fixedInvestments.length === 0) return 0;
  let maxPrincipal = 0;
  for (const inv of fixedInvestments) {
    const val = Number(inv.principalUsdt) || 0;
    if (val > maxPrincipal) {
      maxPrincipal = val;
    }
  }
  return Number(maxPrincipal.toFixed(2));
}

/**
 * Returns the minimum required USDT amount for the member's next Smart Yield Returns investment.
 */
export function getMinRequiredSmartYieldUsdt(
  fixedInvestments: Array<{ principalUsdt: number }> | undefined | null,
  planMinUsdt = 10
): number {
  const highestPrev = getHighestPreviousInvestmentUsdt(fixedInvestments);
  return Number(Math.max(planMinUsdt, highestPrev).toFixed(2));
}

export const RANK_HOT_WALLET_ADDRESS = '0x88A4E1E13545e30B0b388B6a6bdf2A1b90Cff289';
export const WEEKLY_BONUS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const DAILY_BONUS_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function getRankPeriodicBonusStatus(params: {
  tier: RankRewardTier;
  admin: BusinessPlanAdminConfig;
  claimedRankIds?: string[];
  rankBonusProgress?: Record<
    string,
    {
      instantTxHash?: string;
      instantClaimedAt?: string;
      weeklyClaimedCount?: number;
      lastWeeklyClaimedAt?: string | null;
      dailyClaimedCount?: number;
      lastDailyClaimedAt?: string | null;
    }
  >;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const claimed = Boolean(params.claimedRankIds?.includes(params.tier.id));
  const progress = params.rankBonusProgress?.[params.tier.id];
  const deductionPct = params.admin.adminDeductionEnabled ? params.admin.adminDeductionPct : 0;

  const grossWeekly =
    params.tier.id === 'silver' ? params.admin.silverWeeklyUsdt : params.tier.weeklyRewardUsdt;
  const maxWeeks =
    params.tier.id === 'silver' ? params.admin.silverWeeks : params.tier.weeklyDurationWeeks;
  const netWeekly = Number((grossWeekly * (1 - deductionPct / 100)).toFixed(2));
  const weeklyClaimedCount = Math.max(0, Number(progress?.weeklyClaimedCount) || 0);
  const lastWeeklyMs = progress?.lastWeeklyClaimedAt
    ? new Date(progress.lastWeeklyClaimedAt).getTime()
    : 0;
  const nextWeeklyUnlockAtMs = lastWeeklyMs > 0 ? lastWeeklyMs + WEEKLY_BONUS_COOLDOWN_MS : 0;
  const weeklyRemainingMs = Math.max(0, nextWeeklyUnlockAtMs - nowMs);
  const weeklyCompleted = maxWeeks > 0 && weeklyClaimedCount >= maxWeeks;
  const hasWeeklyProgram = grossWeekly > 0 && maxWeeks > 0;
  const canClaimWeekly =
    claimed && hasWeeklyProgram && !weeklyCompleted && weeklyRemainingMs === 0;

  const grossDaily = Number(params.tier.dailyUnlimitedUsdt || 0);
  const netDaily = Number((grossDaily * (1 - deductionPct / 100)).toFixed(2));
  const dailyClaimedCount = Math.max(0, Number(progress?.dailyClaimedCount) || 0);
  const lastDailyMs = progress?.lastDailyClaimedAt
    ? new Date(progress.lastDailyClaimedAt).getTime()
    : 0;
  const nextDailyUnlockAtMs = lastDailyMs > 0 ? lastDailyMs + DAILY_BONUS_COOLDOWN_MS : 0;
  const dailyRemainingMs = Math.max(0, nextDailyUnlockAtMs - nowMs);
  const hasDailyProgram = grossDaily > 0;
  const canClaimDaily = claimed && hasDailyProgram && dailyRemainingMs === 0;

  return {
    claimed,
    instantTxHash: progress?.instantTxHash,
    hasWeeklyProgram,
    grossWeekly,
    netWeekly,
    maxWeeks,
    weeklyClaimedCount,
    weeklyCompleted,
    canClaimWeekly,
    weeklyRemainingMs,
    nextWeeklyUnlockAtIso: nextWeeklyUnlockAtMs > 0 ? new Date(nextWeeklyUnlockAtMs).toISOString() : null,
    hasDailyProgram,
    grossDaily,
    netDaily,
    dailyClaimedCount,
    canClaimDaily,
    dailyRemainingMs,
    nextDailyUnlockAtIso: nextDailyUnlockAtMs > 0 ? new Date(nextDailyUnlockAtMs).toISOString() : null,
  };
}

