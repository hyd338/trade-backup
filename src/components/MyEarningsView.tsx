import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Crown,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  TrendingUp,
  Unlock,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useBackNavigation } from '../context/NavigationContext';
import {
  FIXED_INVESTMENT_PLANS,
  LEVEL_COMMISSION_RULES,
  LEVEL_UNLOCK_MILESTONES,
  RANK_REWARD_TIERS,
  computeFreshRankLegVolumes,
  computeUnlockedLevels,
  formatCycleDurationLabel,
  getMinRequiredSmartYieldUsdt,
  getPreviousVolumeRankId,
  hasActiveSmartYieldPlan,
  isRankQualified,
} from '../data/businessPlan';
import type {
  AppRoute,
  BusinessPlanAdminConfig,
  FixedInvestmentOrder,
  KycDetails,
  LevelRoiCommissionRecord,
  MemberReferralTreeSnapshot,
  NetworkTreeStats,
  TradingState,
  UserProfile,
  WalletTransaction,
} from '../types/trading';
import { apiFetch } from '../utils/api';
import { formatDateTime } from '../utils/format';
import { UidInput } from './UidInput';

export type MyEarningsSection = 'all' | 'direct' | 'level_roi' | 'rank' | 'self_investment';

interface MyEarningsViewProps {
  user: UserProfile;
  kyc?: KycDetails;
  verifiedOriginBep20Wallet?: string;
  fixedInvestments: FixedInvestmentOrder[];
  walletTransactions: WalletTransaction[];
  levelCommissions?: LevelRoiCommissionRecord[];
  networkStats: NetworkTreeStats;
  adminConfig: BusinessPlanAdminConfig;
  referralEarningsUsd: number;
  referralTree: MemberReferralTreeSnapshot | null;
  referralTreeLoading?: boolean;
  section?: MyEarningsSection;
  onRefreshReferralTree?: () => void;
  onStateUpdated?: (nextState: TradingState) => void;
  onClaimRank: (rankId: string) => Promise<void>;
  onSettleOrder?: (orderId: string, simulateMaturity?: boolean) => Promise<void>;
  onNavigate: (route: AppRoute) => void;
  onOpenRoiCalculator?: () => void;
}

function formatCountdown(maturesAtIso: string, nowMs: number): {
  text: string;
  matured: boolean;
} {
  const diff = new Date(maturesAtIso).getTime() - nowMs;
  if (diff <= 0) {
    return { text: 'Matured · Ready to Settle', matured: true };
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  return {
    text: `${pad(days)}d : ${pad(hours)}h : ${pad(minutes)}m : ${pad(seconds)}s`,
    matured: false,
  };
}

export const MyEarningsView: React.FC<MyEarningsViewProps> = ({
  user,
  kyc,
  verifiedOriginBep20Wallet,
  fixedInvestments,
  walletTransactions,
  levelCommissions = [],
  networkStats,
  adminConfig,
  referralEarningsUsd,
  referralTree,
  referralTreeLoading = false,
  section = 'all',
  onRefreshReferralTree,
  onStateUpdated,
  onClaimRank,
  onSettleOrder,
  onNavigate,
  onOpenRoiCalculator,
}) => {
  const navCtx = useBackNavigation();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [directFilter, setDirectFilter] = useState<'ALL' | 'ACTIVE' | 'UNINVESTED'>('ALL');
  const [directSearch, setDirectSearch] = useState('');
  const [directSearchMode, setDirectSearchMode] = useState<'uid' | 'name'>('uid');
  const [expandedReportLevel, setExpandedReportLevel] = useState<number | null>(null);
  const [reportMemberUidFilter, setReportMemberUidFilter] = useState<string>('ALL');
  const [ledgerLevelFilter, setLedgerLevelFilter] = useState<number | 'ALL'>('ALL');

  const isEvmAddr = (v?: string) => Boolean(v && /^0x[a-fA-F0-9]{40}$/.test(v.trim()));
  const currentBep20Wallet = useMemo(() => {
    const candidates = [
      verifiedOriginBep20Wallet,
      kyc?.bep20WalletAddress,
      kyc?.selfCryptoWalletAddress,
    ];
    for (const c of candidates) {
      if (isEvmAddr(c)) return c!.trim();
    }
    return '';
  }, [verifiedOriginBep20Wallet, kyc?.bep20WalletAddress, kyc?.selfCryptoWalletAddress]);

  const [bep20WalletInput, setBep20WalletInput] = useState(currentBep20Wallet);
  const [savingBep20Wallet, setSavingBep20Wallet] = useState(false);

  useEffect(() => {
    if (currentBep20Wallet && !bep20WalletInput) {
      setBep20WalletInput(currentBep20Wallet);
    }
  }, [currentBep20Wallet, bep20WalletInput]);

  const handleSaveBep20PayoutWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = bep20WalletInput.trim();
    if (!isEvmAddr(cleaned)) {
      setFeedback({
        type: 'err',
        text: 'Please enter a valid BNB Smart Chain (BEP20) wallet address starting with 0x (42 characters).',
      });
      return;
    }
    setSavingBep20Wallet(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ bep20WalletAddress: string; state: TradingState }>(
        '/api/wallet/bep20-payout-wallet',
        {
          method: 'POST',
          body: JSON.stringify({ bep20WalletAddress: cleaned }),
        }
      );
      if (onStateUpdated && res.state) {
        onStateUpdated(res.state);
      }
      setBep20WalletInput(res.bep20WalletAddress);
      setFeedback({
        type: 'ok',
        text: `BEP20 automatic payout wallet saved (${res.bep20WalletAddress.slice(0, 8)}...${res.bep20WalletAddress.slice(-6)}). Future Level-Wise ROI-on-ROI commissions will auto-pay directly to this address.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save BEP20 wallet address.',
      });
    } finally {
      setSavingBep20Wallet(false);
    }
  };

  useEffect(() => {
    if (section !== 'all' && section !== 'self_investment') return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [section]);

  // Effective volumes combine live 12-level tree with configured network stats
  const effectiveStrongLegUsdt = Math.max(
    networkStats.strongLegVolumeUsdt || 0,
    referralTree?.strongLegVolumeUsdt || 0
  );
  const effectiveWeakerLegUsdt = Math.max(
    networkStats.weakerLegVolumeUsdt || 0,
    referralTree?.weakerLegVolumeUsdt || 0
  );
  const effectiveDirectRefs = Math.max(
    networkStats.directReferrals || 0,
    referralTree?.directReferralsCount || 0
  );

  const hasActiveYieldPlan = useMemo(
    () => hasActiveSmartYieldPlan(fixedInvestments, nowMs),
    [fixedInvestments, nowMs]
  );
  const minRequiredReinvestUsdt = useMemo(
    () => getMinRequiredSmartYieldUsdt(fixedInvestments, 10),
    [fixedInvestments]
  );
  const pendingCommEntries = useMemo(
    () => levelCommissions.filter((c) => c.status === 'PENDING_REINVESTMENT'),
    [levelCommissions]
  );
  const pendingWalletEntries = useMemo(
    () => levelCommissions.filter((c) => c.status === 'PENDING_WALLET'),
    [levelCommissions]
  );
  const pendingAutoPayEntries = useMemo(
    () => levelCommissions.filter((c) => c.status === 'PENDING_PAYOUT'),
    [levelCommissions]
  );
  const pendingCommUsdt = useMemo(() => {
    return Number(
      pendingCommEntries.reduce((s, c) => s + (c.netCommissionUsdt || 0), 0).toFixed(2)
    );
  }, [pendingCommEntries]);
  const pendingWalletUsdt = useMemo(() => {
    return Number(
      pendingWalletEntries.reduce((s, c) => s + (c.netCommissionUsdt || 0), 0).toFixed(2)
    );
  }, [pendingWalletEntries]);
  const pendingAutoPayUsdt = useMemo(() => {
    return Number(
      pendingAutoPayEntries.reduce((s, c) => s + (c.netCommissionUsdt || 0), 0).toFixed(2)
    );
  }, [pendingAutoPayEntries]);

  // Self-investment summary & metrics
  const selfStats = useMemo(() => {
    let totalPrincipal = 0;
    let activePrincipal = 0;
    let settledPrincipal = 0;
    let totalGrossReturn = 0;
    let totalNetReturn = 0;
    let totalGrossProfit = 0;
    let totalNetProfit = 0;
    let totalAdminFees = 0;
    let realizedNetProfit = 0;
    let projectedActiveNetProfit = 0;

    for (const inv of fixedInvestments) {
      const grossProfit = Math.max(0, inv.grossReturnUsdt - inv.principalUsdt);
      const netProfit = Math.max(0, inv.netReturnUsdt - inv.principalUsdt);
      const fee = Math.max(0, inv.grossReturnUsdt - inv.netReturnUsdt);

      totalPrincipal += inv.principalUsdt;
      totalGrossReturn += inv.grossReturnUsdt;
      totalNetReturn += inv.netReturnUsdt;
      totalGrossProfit += grossProfit;
      totalNetProfit += netProfit;
      totalAdminFees += fee;

      if (inv.status === 'ACTIVE') {
        activePrincipal += inv.principalUsdt;
        projectedActiveNetProfit += netProfit;
      } else {
        settledPrincipal += inv.principalUsdt;
        realizedNetProfit += netProfit;
      }
    }

    const weightedAvgRoiPct =
      totalPrincipal > 0 ? (totalGrossProfit / totalPrincipal) * 100 : 0;

    return {
      totalPrincipal: Number(totalPrincipal.toFixed(2)),
      activePrincipal: Number(activePrincipal.toFixed(2)),
      settledPrincipal: Number(settledPrincipal.toFixed(2)),
      totalGrossReturn: Number(totalGrossReturn.toFixed(2)),
      totalNetReturn: Number(totalNetReturn.toFixed(2)),
      totalGrossProfit: Number(totalGrossProfit.toFixed(2)),
      totalNetProfit: Number(totalNetProfit.toFixed(2)),
      totalAdminFees: Number(totalAdminFees.toFixed(2)),
      realizedNetProfit: Number(realizedNetProfit.toFixed(2)),
      projectedActiveNetProfit: Number(projectedActiveNetProfit.toFixed(2)),
      weightedAvgRoiPct: Number(weightedAvgRoiPct.toFixed(2)),
    };
  }, [fixedInvestments]);

  // Level-wise ROI-on-ROI income details across Levels 1 to 12
  const unlockedLevels =
    user.role === 'SUPER_ADMIN'
      ? 12
      : computeUnlockedLevels(effectiveDirectRefs, networkStats.selfInvestmentUsdt);

  const downlineNodes = useMemo(() => {
    if (!referralTree) return [];
    return referralTree.nodes.filter(
      (n) => n.level >= 1 && n.level <= 12 && n.uid !== user.tradeEngineUid
    );
  }, [referralTree, user.tradeEngineUid]);

  // Direct Referrals (Level 1) complete breakdown
  const directNodes = useMemo(() => {
    return downlineNodes
      .filter((n) => n.level === 1)
      .sort((a, b) => {
        if (b.subtreeVolumeUsdt !== a.subtreeVolumeUsdt) {
          return b.subtreeVolumeUsdt - a.subtreeVolumeUsdt;
        }
        return new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime();
      });
  }, [downlineNodes]);

  const directSummary = useMemo(() => {
    const totalDirects = Math.max(effectiveDirectRefs, directNodes.length);
    const activeDirects = directNodes.filter((n) => n.selfInvestmentUsdt > 0).length;
    const uninvestedDirects = Math.max(0, totalDirects - activeDirects);
    const kycVerifiedDirects = directNodes.filter((n) => n.kycStatus === 'VERIFIED').length;
    const totalDirectSelfVolumeUsdt = Number(
      directNodes.reduce((s, n) => s + n.selfInvestmentUsdt, 0).toFixed(2)
    );
    const totalDirect56DayUsdt = Number(
      directNodes.reduce((s, n) => s + n.active56DayUsdt, 0).toFixed(2)
    );
    const totalSubtreeVolumeUsdt = Number(
      directNodes.reduce((s, n) => s + n.subtreeVolumeUsdt, 0).toFixed(2)
    );
    const totalDownlineUnderDirects = directNodes.reduce(
      (s, n) => s + Math.max(0, n.subtreeTeamCount - 1),
      0
    );
    const level1Unlocked = unlockedLevels >= 1;
    const estLevel1RoiUsdt = level1Unlocked
      ? Number((totalDirectSelfVolumeUsdt * 0.54 * 0.2).toFixed(2))
      : 0;

    return {
      totalDirects,
      activeDirects,
      uninvestedDirects,
      kycVerifiedDirects,
      totalDirectSelfVolumeUsdt,
      totalDirect56DayUsdt,
      totalSubtreeVolumeUsdt,
      totalDownlineUnderDirects,
      level1Unlocked,
      estLevel1RoiUsdt,
    };
  }, [directNodes, effectiveDirectRefs, unlockedLevels]);

  const filteredDirectNodes = useMemo(() => {
    const q = directSearch.trim().toLowerCase();
    return directNodes.filter((n) => {
      if (directFilter === 'ACTIVE' && n.selfInvestmentUsdt <= 0) return false;
      if (directFilter === 'UNINVESTED' && n.selfInvestmentUsdt > 0) return false;
      if (!q) return true;
      if (directSearchMode === 'uid') {
        return n.uid.toLowerCase().includes(q) || (q === '0001' && n.uid.toUpperCase() === 'TE-ADMIN-0001');
      }
      return n.fullName.toLowerCase().includes(q) || n.uid.toLowerCase().includes(q);
    });
  }, [directNodes, directFilter, directSearch, directSearchMode]);

  const levelRoiRows = useMemo(() => {
    const levelNodesMap = new Map<
      number,
      {
        count: number;
        volumeUsdt: number;
        active56Usdt: number;
        nodes: typeof downlineNodes;
      }
    >();
    for (let lvl = 1; lvl <= 12; lvl += 1) {
      levelNodesMap.set(lvl, { count: 0, volumeUsdt: 0, active56Usdt: 0, nodes: [] });
    }

    for (const node of downlineNodes) {
      const entry = levelNodesMap.get(node.level);
      if (entry) {
        entry.count += 1;
        entry.volumeUsdt = Number((entry.volumeUsdt + node.selfInvestmentUsdt).toFixed(2));
        entry.active56Usdt = Number((entry.active56Usdt + node.active56DayUsdt).toFixed(2));
        entry.nodes.push(node);
      }
    }

    const paidByLevelMap = new Map<number, number>();
    const grossByLevelMap = new Map<number, number>();
    const entriesByLevelMap = new Map<number, LevelRoiCommissionRecord[]>();
    for (let lvl = 1; lvl <= 12; lvl += 1) {
      entriesByLevelMap.set(lvl, []);
    }

    for (const rec of levelCommissions) {
      const list = entriesByLevelMap.get(rec.level);
      if (list) list.push(rec);
      if (rec.status === 'CREDITED') {
        paidByLevelMap.set(
          rec.level,
          Number(((paidByLevelMap.get(rec.level) || 0) + rec.netCommissionUsdt).toFixed(4))
        );
        grossByLevelMap.set(
          rec.level,
          Number(((grossByLevelMap.get(rec.level) || 0) + rec.grossCommissionUsdt).toFixed(4))
        );
      }
    }

    for (const list of entriesByLevelMap.values()) {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    return LEVEL_COMMISSION_RULES.map((rule) => {
      const stats = levelNodesMap.get(rule.level) || {
        count: 0,
        volumeUsdt: 0,
        active56Usdt: 0,
        nodes: [],
      };
      const levelEntries = entriesByLevelMap.get(rule.level) || [];
      const unlocked = rule.level <= unlockedLevels;
      // 54% benchmark cycle yield on level investment volume, then user's level ROI-on-ROI %
      const benchmarkMemberRoiUsdt = Number((stats.volumeUsdt * 0.54).toFixed(2));
      const estimatedRoiOnRoiUsdt = unlocked
        ? Number((benchmarkMemberRoiUsdt * (rule.commissionPct / 100)).toFixed(2))
        : 0;
      const lockedPotentialUsdt = !unlocked
        ? Number((benchmarkMemberRoiUsdt * (rule.commissionPct / 100)).toFixed(2))
        : 0;
      const grossActualUsdt = Number((grossByLevelMap.get(rule.level) || 0).toFixed(2));
      const paidActualUsdt = Number((paidByLevelMap.get(rule.level) || 0).toFixed(2));
      const entriesBusinessUsdt = Number(
        levelEntries.reduce((sum, e) => sum + e.investedPrincipalUsdt, 0).toFixed(2)
      );
      const displayBusinessUsdt = stats.volumeUsdt > 0 ? stats.volumeUsdt : entriesBusinessUsdt;
      const displayRoiOnRoiUsdt = grossActualUsdt > 0 ? grossActualUsdt : estimatedRoiOnRoiUsdt;

      // Combine joined downline members with any UID present in commission entries
      const joinedMembersMap = new Map<
        string,
        {
          uid: string;
          fullName: string;
          legType?: 'STRONGER_LEG' | 'WEAKER_LEG';
          joinedAt?: string;
          selfInvestmentUsdt: number;
          entryCount: number;
          entriesBusinessUsdt: number;
          roiOnRoiUsdt: number;
          paidCreditUsdt: number;
        }
      >();

      for (const n of stats.nodes) {
        joinedMembersMap.set(n.uid.toUpperCase(), {
          uid: n.uid,
          fullName: n.fullName,
          legType: n.legType,
          joinedAt: n.joinedAt,
          selfInvestmentUsdt: n.selfInvestmentUsdt,
          entryCount: 0,
          entriesBusinessUsdt: 0,
          roiOnRoiUsdt: 0,
          paidCreditUsdt: 0,
        });
      }

      for (const e of levelEntries) {
        const key = e.fromUid.toUpperCase();
        const existing = joinedMembersMap.get(key) || {
          uid: e.fromUid,
          fullName: e.fromName,
          selfInvestmentUsdt: 0,
          entryCount: 0,
          entriesBusinessUsdt: 0,
          roiOnRoiUsdt: 0,
          paidCreditUsdt: 0,
        };
        existing.entryCount += 1;
        existing.entriesBusinessUsdt = Number(
          (existing.entriesBusinessUsdt + e.investedPrincipalUsdt).toFixed(2)
        );
        if (e.status === 'CREDITED') {
          existing.roiOnRoiUsdt = Number((existing.roiOnRoiUsdt + e.grossCommissionUsdt).toFixed(2));
          existing.paidCreditUsdt = Number((existing.paidCreditUsdt + e.netCommissionUsdt).toFixed(2));
        }
        joinedMembersMap.set(key, existing);
      }

      const joinedMembers = Array.from(joinedMembersMap.values());

      return {
        ...rule,
        unlocked,
        membersCount: Math.max(stats.count, joinedMembers.length),
        volumeUsdt: displayBusinessUsdt,
        entriesBusinessUsdt,
        active56Usdt: stats.active56Usdt,
        downlineNodes: stats.nodes,
        levelEntries,
        joinedMembers,
        benchmarkMemberRoiUsdt,
        estimatedRoiOnRoiUsdt,
        grossActualUsdt,
        displayRoiOnRoiUsdt,
        lockedPotentialUsdt,
        paidActualUsdt,
      };
    });
  }, [downlineNodes, unlockedLevels, levelCommissions]);

  const totalEstimatedLevelRoiUsdt = useMemo(
    () =>
      Number(
        levelRoiRows.reduce((sum, r) => sum + r.displayRoiOnRoiUsdt, 0).toFixed(2)
      ),
    [levelRoiRows]
  );

  const totalPaidLevelRoiUsdt = useMemo(
    () =>
      Number(
        levelRoiRows.reduce((sum, r) => sum + r.paidActualUsdt, 0).toFixed(2)
      ),
    [levelRoiRows]
  );

  const toggleLevelReport = (lvl: number) => {
    setReportMemberUidFilter('ALL');
    setExpandedReportLevel((prev) => (prev === lvl ? null : lvl));
  };

  const filteredLedgerCommissions = useMemo(() => {
    if (ledgerLevelFilter === 'ALL') return levelCommissions;
    return levelCommissions.filter((c) => c.level === ledgerLevelFilter);
  }, [levelCommissions, ledgerLevelFilter]);

  const promoReferralTxTotal = useMemo(
    () =>
      Number(
        walletTransactions
          .filter((tx) => tx.gateway === 'REFERRAL_PROMO')
          .reduce((sum, tx) => sum + tx.netAmount, 0)
          .toFixed(2)
      ),
    [walletTransactions]
  );

  const recordedLevelCommissionUsdt = Math.max(
    networkStats.totalLevelCommissionUsdt || 0,
    referralEarningsUsd || 0
  );

  const freshVolumes = computeFreshRankLegVolumes({
    strongLegVolumeUsdt: effectiveStrongLegUsdt,
    weakerLegVolumeUsdt: effectiveWeakerLegUsdt,
    rankConsumedVolumeUsdt: networkStats.rankConsumedVolumeUsdt,
    claimedRankIds: networkStats.claimedRankIds,
  });

  // Rank achievement summary
  const rankRows = useMemo(() => {
    return RANK_REWARD_TIERS.map((tier) => {
      const effectiveInstant =
        tier.id === 'silver' ? adminConfig.silverInstantUsdt : tier.instantRewardUsdt;
      const effectiveWeekly =
        tier.id === 'silver' ? adminConfig.silverWeeklyUsdt : tier.weeklyRewardUsdt;
      const effectiveWeeks =
        tier.id === 'silver' ? adminConfig.silverWeeks : tier.weeklyDurationWeeks;
      const totalPackage = Number((effectiveInstant + effectiveWeekly * effectiveWeeks).toFixed(2));

      const claimed = networkStats.claimedRankIds.includes(tier.id);
      const qualified = isRankQualified(tier, {
        selfInvestmentUsdt: networkStats.selfInvestmentUsdt,
        strongLegVolumeUsdt: effectiveStrongLegUsdt,
        weakerLegVolumeUsdt: effectiveWeakerLegUsdt,
        strongLegAchievers: networkStats.strongLegAchievers,
        weakerLegAchievers: networkStats.weakerLegAchievers,
        admin: adminConfig,
        claimedRankIds: networkStats.claimedRankIds,
        rankConsumedVolumeUsdt: networkStats.rankConsumedVolumeUsdt,
      });

      const prevRankId = tier.requirementType === 'VOLUME' ? getPreviousVolumeRankId(tier.id) : null;
      const prevClaimed = !prevRankId || networkStats.claimedRankIds.includes(prevRankId);

      let progressPct = 0;
      if (claimed || qualified) {
        progressPct = 100;
      } else if (tier.requirementType === 'VOLUME' && tier.requiredVolumeUsdt) {
        if (!prevClaimed) {
          progressPct = 0;
        } else {
          const strongRatio = Math.min(1, freshVolumes.freshStrongLegUsdt / tier.requiredVolumeUsdt);
          const weakRatio = Math.min(1, freshVolumes.freshWeakerLegUsdt / tier.requiredVolumeUsdt);
          progressPct = Math.round(((strongRatio + weakRatio) / 2) * 100);
        }
      } else if (tier.requiredAchieverRankId && tier.requiredAchieverCount) {
        const sc = networkStats.strongLegAchievers[tier.requiredAchieverRankId] || 0;
        const wc = networkStats.weakerLegAchievers[tier.requiredAchieverRankId] || 0;
        const req = tier.requiredAchieverCount;
        progressPct = Math.round(
          ((Math.min(1, sc / req) + Math.min(1, wc / req)) / 2) * 100
        );
      }

      return {
        tier,
        effectiveInstant,
        effectiveWeekly,
        effectiveWeeks,
        totalPackage,
        claimed,
        qualified,
        progressPct,
      };
    });
  }, [networkStats, adminConfig, effectiveStrongLegUsdt, effectiveWeakerLegUsdt, freshVolumes]);

  const claimedRanksCount = rankRows.filter((r) => r.claimed).length;
  const qualifiedUnclaimedCount = rankRows.filter((r) => r.qualified && !r.claimed).length;
  const highestRank =
    [...rankRows].reverse().find((r) => r.claimed || r.qualified)?.tier.name ||
    'Not Qualified Yet';

  const totalCombinedYieldEarningsUsdt = Number(
    (
      selfStats.totalNetProfit +
      recordedLevelCommissionUsdt +
      (networkStats.totalRankRewardsUsdt || 0)
    ).toFixed(2)
  );

  const handleClaim = async (rankId: string) => {
    setBusyKey(`rank-${rankId}`);
    setFeedback(null);
    try {
      await onClaimRank(rankId);
      setFeedback({
        type: 'ok',
        text: 'Rank achievement instant reward credited to your USDT wallet.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to claim rank reward.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSettle = async (orderId: string, simulateMaturity = false) => {
    if (!onSettleOrder) return;
    setBusyKey(`settle-${orderId}`);
    setFeedback(null);
    try {
      await onSettleOrder(orderId, simulateMaturity);
      setFeedback({
        type: 'ok',
        text: 'Cycle settled — principal and net ROI profit credited to your USDT wallet.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to settle cycle.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 py-3 sm:py-5 space-y-3 sm:space-y-6">
      {/* Top Header */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl px-3 py-2 sm:p-5 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          {navCtx && (
            <button
              type="button"
              onClick={navCtx.goBack}
              disabled={!navCtx.canGoBack}
              className={`h-7 sm:h-9 px-2 sm:px-3 rounded-lg sm:rounded-xl border text-[10px] sm:text-xs font-semibold inline-flex items-center gap-1 sm:gap-1.5 transition-colors shrink-0 ${
                navCtx.canGoBack
                  ? 'bg-[#0B0E11] border-[#2B3139] hover:border-[#F0B90B] hover:text-[#F0B90B] text-[#EAECEF] cursor-pointer'
                  : 'bg-[#0B0E11]/40 border-[#2B3139]/60 text-[#474D57] cursor-not-allowed'
              }`}
            >
              <ArrowLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>Back</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <Coins className="w-4 h-4 sm:w-6 sm:h-6 text-[#F0B90B] shrink-0" />
            <div className="min-w-0">
              <h1 className="text-[11px] leading-snug sm:text-lg md:text-xl font-bold sm:font-extrabold text-[#EAECEF]">
                My Earnings — Complete Yield, Level ROI-on-ROI &amp; Rank Details
              </h1>
            </div>
          </div>
        </div>

        {onRefreshReferralTree && (
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefreshReferralTree}
              disabled={referralTreeLoading}
              className="h-7 sm:h-9 px-2 sm:px-3 rounded-lg sm:rounded-xl bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[10px] sm:text-xs font-semibold text-[#EAECEF] inline-flex items-center gap-1 sm:gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${referralTreeLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        )}
      </div>

      {/* My Earnings Sub-Buttons (1. My Direct first, followed by Level ROI, Rank, Self-Investment & All) */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl p-1.5 sm:p-2.5 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => onNavigate('my_earnings_direct')}
          className={`sm:flex-1 h-7 sm:h-10 px-2 sm:px-3.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-2 transition-colors cursor-pointer ${
            section === 'direct'
              ? 'bg-[#F0B90B] text-[#0B0E11]'
              : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B] hover:text-[#F0B90B]'
          }`}
        >
          <Users className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
          <span className="truncate">1. My Direct ({directSummary.totalDirects})</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('my_earnings_level_roi')}
          className={`sm:flex-1 h-7 sm:h-10 px-2 sm:px-3.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-2 transition-colors cursor-pointer ${
            section === 'level_roi'
              ? 'bg-[#F0B90B] text-[#0B0E11]'
              : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B] hover:text-[#F0B90B]'
          }`}
        >
          <Layers className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
          <span className="truncate">2. Level-Wise ROI on ROI</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('my_earnings_rank')}
          className={`sm:flex-1 h-7 sm:h-10 px-2 sm:px-3.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-2 transition-colors cursor-pointer ${
            section === 'rank'
              ? 'bg-[#F0B90B] text-[#0B0E11]'
              : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B] hover:text-[#F0B90B]'
          }`}
        >
          <Crown className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
          <span className="truncate">3. Rank Achievement Details</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('my_earnings_self_investment')}
          className={`sm:flex-1 h-7 sm:h-10 px-2 sm:px-3.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-2 transition-colors cursor-pointer ${
            section === 'self_investment'
              ? 'bg-[#F0B90B] text-[#0B0E11]'
              : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B] hover:text-[#F0B90B]'
          }`}
        >
          <TrendingUp className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
          <span className="truncate">4. Self-Investment &amp; ROI</span>
        </button>

        {onOpenRoiCalculator && (
          <button
            type="button"
            onClick={onOpenRoiCalculator}
            className="sm:flex-1 h-7 sm:h-10 px-2 sm:px-3.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-2 transition-colors cursor-pointer bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B] hover:text-[#F0B90B]"
          >
            <Calculator className="w-3 h-3 sm:w-4 sm:h-4 shrink-0 text-[#F0B90B]" />
            <span className="truncate">5. ROI on ROI calculator</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate('my_earnings')}
          className={`col-span-2 sm:col-span-1 h-7 sm:h-10 px-2 sm:px-3.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer ${
            section === 'all'
              ? 'bg-[#0ECB81] text-[#0B0E11]'
              : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:border-[#0ECB81] hover:text-[#0ECB81]'
          }`}
        >
          <Coins className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span className="truncate">All 4 Sections</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* TOP SUMMARY KPI CARDS (Highlighted Hero Section) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-[#1E232B] via-[#181A20] to-[#13171D] border-2 border-[#F0B90B]/60 rounded-2xl p-4 sm:p-5 shadow-[0_8px_28px_rgba(240,185,11,0.12)]">
          <div className="text-xs sm:text-xs font-bold uppercase tracking-wide text-[#F0B90B]">
            Total Yield &amp; Plan Earnings
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#0ECB81] mt-1.5">
            {totalCombinedYieldEarningsUsdt.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[11px] font-mono text-[#EAECEF]/80 mt-1.5">
            Self ROI + Level ROI-on-ROI + Rank Rewards
          </div>
        </div>

        <div className="bg-gradient-to-br from-[#1C2128] to-[#181A20] border border-[#3B4350] rounded-2xl p-3.5 sm:p-5 shadow-md">
          <div className="text-[11px] sm:text-xs font-semibold text-[#EAECEF]">Self-Investment Net ROI</div>
          <div className="text-lg sm:text-2xl font-extrabold font-mono tabular-nums text-[#EAECEF] mt-1.5">
            +{selfStats.totalNetProfit.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[10px] sm:text-[11px] font-mono text-[#0ECB81] mt-1.5">
            Principal: {selfStats.totalPrincipal.toLocaleString()} USDT · Avg {selfStats.weightedAvgRoiPct}% ROI
          </div>
        </div>

        <div className="bg-gradient-to-br from-[#1C2128] to-[#181A20] border border-[#F0B90B]/40 rounded-2xl p-3.5 sm:p-5 shadow-md">
          <div className="text-[11px] sm:text-xs font-semibold text-[#EAECEF]">Level ROI-on-ROI Income</div>
          <div className="text-lg sm:text-2xl font-extrabold font-mono tabular-nums text-[#F0B90B] mt-1.5">
            {recordedLevelCommissionUsdt.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[10px] sm:text-[11px] font-mono text-[#848E9C] mt-1.5">
            {unlockedLevels} / 12 Levels Open · Pool: {totalEstimatedLevelRoiUsdt.toFixed(2)} USDT
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-[#15241F] via-[#181A20] to-[#14181D] border-2 border-[#0ECB81]/50 rounded-2xl p-4 sm:p-5 shadow-[0_8px_24px_rgba(14,203,129,0.1)]">
          <div className="text-xs font-bold uppercase tracking-wide text-[#0ECB81]">
            Rank Achievement Income
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#0ECB81] mt-1.5">
            {(networkStats.totalRankRewardsUsdt || 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[11px] text-[#EAECEF] mt-1.5 truncate">
            Current Rank: <strong className="text-[#F0B90B]">{highestRank}</strong>
            {qualifiedUnclaimedCount > 0 && ` · ${qualifiedUnclaimedCount} ready to claim`}
          </div>
        </div>
      </section>

      {/* SECTION 1: MY DIRECT — COMPLETE DIRECT REFERRALS INFORMATION */}
      {(section === 'all' || section === 'direct') && (
      <section className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 sm:px-5 sm:py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-[#F0B90B] shrink-0" />
            <div>
              <h2 className="text-xs sm:text-base font-bold text-[#EAECEF]">
                1. My Direct — Complete Direct Referrals Information (Sponsor UID: {user.tradeEngineUid})
              </h2>
              <p className="text-[10px] sm:text-xs text-[#848E9C] mt-0.5">
                Complete count, investment status, Stronger vs Weaker leg placement, team volume, and Level 1 (20%) ROI-on-ROI earnings from every member you referred directly.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('invite_friends')}
            className="px-2.5 py-1.5 rounded-lg bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 border border-[#F0B90B]/40 text-[#F0B90B] text-[10px] sm:text-xs font-bold cursor-pointer shrink-0"
          >
            Share My Referral Link
          </button>
        </div>

        {/* Direct Referrals Summary KPI Cards */}
        <div className="p-3 sm:p-5 bg-[#0B0E11]/55 border-b border-[#2B3139] grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5 font-mono tabular-nums">
          <div className="rounded-xl bg-[#181A20] border border-[#F0B90B]/45 p-3 sm:p-4">
            <div className="font-sans text-[10px] sm:text-xs font-semibold text-[#848E9C]">
              Total Direct Referrals
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#F0B90B] mt-1">
              {directSummary.totalDirects} Direct{directSummary.totalDirects === 1 ? '' : 's'}
            </div>
            <div className="text-[10px] sm:text-[11px] font-sans text-[#EAECEF] mt-1">
              <span className="text-[#0ECB81] font-bold">{directSummary.activeDirects} Active</span>
              {' · '}
              <span className="text-[#848E9C]">{directSummary.uninvestedDirects} Uninvested</span>
              {' · '}
              <span className="text-[#EAECEF]">{directSummary.kycVerifiedDirects} KYC</span>
            </div>
          </div>

          <div className="rounded-xl bg-[#181A20] border border-[#2B3139] p-3 sm:p-4">
            <div className="font-sans text-[10px] sm:text-xs font-semibold text-[#848E9C]">
              Direct Self-Investment Volume
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0ECB81] mt-1">
              {directSummary.totalDirectSelfVolumeUsdt.toLocaleString(undefined, {
                minimumFractionDigits: 2,
              })}{' '}
              USDT
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#848E9C] mt-1">
              Active 56D Pool:{' '}
              <strong className="text-[#EAECEF]">
                {directSummary.totalDirect56DayUsdt.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                })}{' '}
                USDT
              </strong>
            </div>
          </div>

          <div className="rounded-xl bg-[#181A20] border border-[#2B3139] p-3 sm:p-4">
            <div className="font-sans text-[10px] sm:text-xs font-semibold text-[#848E9C]">
              Team &amp; Leg Volume Under Directs
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#EAECEF] mt-1">
              {directSummary.totalSubtreeVolumeUsdt.toLocaleString(undefined, {
                minimumFractionDigits: 2,
              })}{' '}
              USDT
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#848E9C] mt-1">
              Sub-Team Under Directs:{' '}
              <strong className="text-[#F0B90B]">{directSummary.totalDownlineUnderDirects} Members</strong>
            </div>
          </div>

          <div className="rounded-xl bg-[#181A20] border border-[#0ECB81]/40 p-3 sm:p-4">
            <div className="font-sans text-[10px] sm:text-xs font-semibold text-[#848E9C]">
              Direct Promo &amp; L1 (20%) ROI-on-ROI
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0ECB81] mt-1">
              +{(promoReferralTxTotal + directSummary.estLevel1RoiUsdt).toLocaleString(undefined, {
                minimumFractionDigits: 2,
              })}{' '}
              USDT
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#848E9C] mt-1">
              Promo: <strong className="text-[#F0B90B]">{promoReferralTxTotal.toFixed(2)}</strong> · L1 ROI:{' '}
              <strong className="text-[#0ECB81]">{directSummary.estLevel1RoiUsdt.toFixed(2)} USDT</strong>
            </div>
          </div>
        </div>

        {/* Filter & Search Bar for Direct Referrals */}
        <div className="px-3 py-2.5 sm:px-5 sm:py-3 bg-[#0B0E11]/35 border-b border-[#2B3139] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `All Directs (${directNodes.length})` },
                { id: 'ACTIVE', label: `Active Investors (${directSummary.activeDirects})` },
                { id: 'UNINVESTED', label: `Uninvested (${directNodes.length - directSummary.activeDirects})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDirectFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[10px] sm:text-xs font-bold transition-colors cursor-pointer ${
                  directFilter === f.id
                    ? 'bg-[#F0B90B] text-[#0B0E11]'
                    : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <div className="flex items-center p-0.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDirectSearchMode('uid');
                  setDirectSearch('');
                }}
                className={`px-2 py-1 rounded text-[11px] font-bold ${
                  directSearchMode === 'uid' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                }`}
              >
                UID
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirectSearchMode('name');
                  setDirectSearch('');
                }}
                className={`px-2 py-1 rounded text-[11px] font-bold ${
                  directSearchMode === 'name' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                }`}
              >
                Name
              </button>
            </div>
            {directSearchMode === 'uid' ? (
              <UidInput
                emitPrefix={false}
                value={directSearch}
                onChange={setDirectSearch}
                placeholder="71210731"
                className="flex-1 sm:w-48 h-8 sm:h-9"
              />
            ) : (
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={directSearch}
                  onChange={(e) => setDirectSearch(e.target.value)}
                  placeholder="Search direct member name..."
                  className="w-full h-8 sm:h-9 pl-8 pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs text-[#EAECEF] outline-none"
                />
              </div>
            )}
          </div>
        </div>

        {/* Complete Level-1 Direct Referrals Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-[10px] sm:text-xs">
            <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
              <tr>
                <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-medium">#</th>
                <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Direct Member &amp; UID</th>
                <th className="text-left px-2.5 py-2 sm:px-3 sm:py-3 font-medium">Leg Placement</th>
                <th className="text-center px-2 py-2 sm:px-3 sm:py-3 font-medium">KYC</th>
                <th className="text-center px-2 py-2 sm:px-3 sm:py-3 font-medium">Status</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Direct Self-Investment</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Active 56D Cycle</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Team &amp; Total Leg Volume</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Est. L1 ROI (20%)</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Joined Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
              {filteredDirectNodes.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-7 text-center font-sans text-xs text-[#848E9C]">
                    {directNodes.length === 0
                      ? `You have 0 direct referrals recorded yet. Share your Referral UID (${user.tradeEngineUid}) to start building your direct team.`
                      : 'No direct referrals match the selected filter or search query.'}
                  </td>
                </tr>
              ) : (
                filteredDirectNodes.map((n, index) => {
                  const isActiveInvestor = n.selfInvestmentUsdt > 0;
                  const subTeamSize = Math.max(0, n.subtreeTeamCount - 1);
                  const estL1Income = directSummary.level1Unlocked
                    ? Number((n.selfInvestmentUsdt * 0.54 * 0.2).toFixed(2))
                    : 0;
                  return (
                    <tr key={n.userId} className="hover:bg-[#2B3139]/20">
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-[#848E9C] font-bold">
                        {index + 1}
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 font-sans">
                        <div className="font-bold text-[#EAECEF]">{n.fullName}</div>
                        <div className="font-mono text-[10px] sm:text-[11px] text-[#F0B90B]">
                          {n.uid}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 sm:px-3 sm:py-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[9px] sm:text-[10px] font-bold border ${
                            n.legType === 'STRONGER_LEG'
                              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/35 text-[#0ECB81]'
                              : 'bg-[#F0B90B]/10 border-[#F0B90B]/35 text-[#F0B90B]'
                          }`}
                        >
                          {n.legType === 'STRONGER_LEG'
                            ? 'Stronger Leg (#1)'
                            : `Weaker Leg (#${n.legRankIndex})`}
                        </span>
                      </td>
                      <td className="px-2 py-2 sm:px-3 sm:py-3 text-center whitespace-nowrap">
                        <span
                          className={`font-bold text-[9px] sm:text-[10px] ${
                            n.kycStatus === 'VERIFIED'
                              ? 'text-[#0ECB81]'
                              : n.kycStatus === 'PENDING'
                              ? 'text-[#F0B90B]'
                              : 'text-[#848E9C]'
                          }`}
                        >
                          {n.kycStatus}
                        </span>
                      </td>
                      <td className="px-2 py-2 sm:px-3 sm:py-3 text-center whitespace-nowrap">
                        {isActiveInvestor ? (
                          <span className="px-1.5 py-0.5 sm:px-2 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[9px] sm:text-[10px] font-bold">
                            ACTIVE
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 sm:px-2 rounded bg-[#2B3139] text-[#848E9C] text-[9px] sm:text-[10px] font-bold">
                            UNINVESTED
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                        {n.selfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[#0ECB81] font-semibold whitespace-nowrap">
                        {n.active56DayUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right whitespace-nowrap">
                        <div className="font-bold text-[#EAECEF]">
                          {n.subtreeVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </div>
                        <div className="text-[9px] sm:text-[10px] font-sans text-[#848E9C]">
                          {n.directReferralsCount} Direct · {subTeamSize} Sub-team
                        </div>
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right whitespace-nowrap">
                        {directSummary.level1Unlocked ? (
                          <span className="font-bold text-[#0ECB81]">
                            +{estL1Income.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                          </span>
                        ) : (
                          <span className="text-[#848E9C]">Locked</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[#848E9C] whitespace-nowrap">
                        {formatDateTime(n.joinedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {directNodes.length > 0 && (
              <tfoot className="bg-[#0B0E11] border-t border-[#2B3139] font-mono text-[10px] sm:text-xs">
                <tr>
                  <td colSpan={5} className="px-2.5 py-2 sm:px-4 sm:py-3 font-bold text-[#EAECEF]">
                    Total Direct Referrals ({directNodes.length} Direct Members · {directSummary.activeDirects} Active)
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF]">
                    {directSummary.totalDirectSelfVolumeUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}{' '}
                    USDT
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#0ECB81]">
                    {directSummary.totalDirect56DayUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}{' '}
                    USDT
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF]">
                    {directSummary.totalSubtreeVolumeUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}{' '}
                    USDT
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-extrabold text-[#0ECB81]">
                    +{directSummary.estLevel1RoiUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-sans text-[#848E9C]">
                    Downline L1 Only
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
      )}

      {/* SECTION 2: LEVEL-WISE ROI ON ROI INCOME DETAILS */}
      {(section === 'all' || section === 'level_roi') && (
      <section className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 sm:px-5 sm:py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-[#F0B90B] shrink-0" />
            <div>
              <h2 className="text-xs sm:text-base font-bold text-[#EAECEF]">
                2. Level-Wise ROI on ROI Income Details (Levels 1–12 · 50% Total Distribution)
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-3 text-[10px] sm:text-xs font-mono">
            <div className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg bg-[#0B0E11] border border-[#2B3139]">
              Credited Level &amp; Promo: <strong className="text-[#0ECB81]">{recordedLevelCommissionUsdt.toFixed(2)} USDT</strong>
            </div>
            {promoReferralTxTotal > 0 && (
              <div className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg bg-[#0B0E11] border border-[#2B3139]">
                Direct Promo Bonus: <strong className="text-[#F0B90B]">{promoReferralTxTotal.toFixed(2)} USDT</strong>
              </div>
            )}
          </div>
        </div>

        {/* Instant Tier Overview Strip */}
        <div className="px-3 py-2 sm:px-5 sm:py-3 bg-[#0B0E11]/60 border-b border-[#2B3139] grid grid-cols-1 md:grid-cols-3 gap-1.5 sm:gap-3">
          {LEVEL_UNLOCK_MILESTONES.map((m) => (
            <div
              key={m.tier}
              className="rounded-lg sm:rounded-xl border px-2.5 py-1.5 sm:px-3.5 sm:py-2.5 flex items-start gap-2 bg-[#0ECB81]/10 border-[#0ECB81]/40"
            >
              <Unlock className="w-3 h-3 sm:w-4 sm:h-4 text-[#0ECB81] shrink-0 mt-0.5" />
              <div className="text-[10px] sm:text-[11px] leading-tight">
                <div className="font-bold text-[#0ECB81]">
                  {m.tier} · INSTANT ON DEPOSIT
                </div>
                <div className="text-[#848E9C] mt-0.5">
                  Instant credit across 56D, 28D, 14D &amp; 7D cycles
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* BEP20 Automatic Level ROI-on-ROI Payout Wallet Card */}
        <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 bg-[#0B0E11]/80 border-b border-[#2B3139]">
          <form
            onSubmit={handleSaveBep20PayoutWallet}
            className="flex flex-col lg:flex-row lg:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`p-2 rounded-xl border shrink-0 ${
                  currentBep20Wallet
                    ? 'bg-[#0ECB81]/10 border-[#0ECB81]/35 text-[#0ECB81]'
                    : 'bg-[#F6465D]/10 border-[#F6465D]/35 text-[#F6465D]'
                }`}
              >
                <Wallet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#EAECEF]">
                    Level-Wise Automatic BEP20 USDT Payout Wallet
                  </span>
                  {currentBep20Wallet ? (
                    <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold">
                      AUTO-PAY ACTIVE
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold">
                      WALLET NOT UPDATED · MANUAL ADMIN PAYMENT
                    </span>
                  )}
                </div>
                <p className="text-[10px] sm:text-[11px] text-[#848E9C] mt-0.5">
                  {currentBep20Wallet
                    ? `Whenever any downline partner activates Smart Yield Returns, your Level 1–12 ROI-on-ROI is automatically sent in USDT (BEP20) to ${currentBep20Wallet}.`
                    : 'Update your BNB Smart Chain (BEP20) 0x... wallet below to receive automatic Level-Wise ROI-on-ROI payouts. Without a wallet, commissions stay Pending for Admin manual payment.'}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:min-w-[430px]">
              <input
                type="text"
                value={bep20WalletInput}
                onChange={(e) => setBep20WalletInput(e.target.value)}
                placeholder="Enter your 0x... BEP20 (BNB Smart Chain) USDT address"
                className="flex-1 h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] text-xs font-mono text-[#EAECEF] outline-none"
              />
              <button
                type="submit"
                disabled={savingBep20Wallet}
                className="h-9 px-4 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                {savingBep20Wallet ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>{currentBep20Wallet ? 'Update BEP20 Wallet' : 'Save BEP20 Wallet'}</span>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Quick Level 1–12 Report Selector Strip */}
        <div className="px-3 py-2 sm:px-5 sm:py-2.5 bg-[#0B0E11]/40 border-b border-[#2B3139] flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[10px] sm:text-xs font-semibold text-[#848E9C] shrink-0 mr-1">
            Level Reports:
          </span>
          {levelRoiRows.map((r) => {
            const isOpen = expandedReportLevel === r.level;
            return (
              <button
                key={r.level}
                type="button"
                onClick={() => toggleLevelReport(r.level)}
                className={`px-2.5 py-1 rounded-lg text-[10px] sm:text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 border ${
                  isOpen
                    ? 'bg-[#F0B90B] text-[#0B0E11] border-[#F0B90B]'
                    : r.membersCount > 0 || r.levelEntries.length > 0
                    ? 'bg-[#0ECB81]/10 border-[#0ECB81]/35 text-[#0ECB81] hover:bg-[#0ECB81]/20'
                    : 'bg-[#0B0E11] border-[#2B3139] text-[#848E9C] hover:border-[#F0B90B]/50 hover:text-[#EAECEF]'
                }`}
              >
                L{r.level} ({r.membersCount})
              </button>
            );
          })}
        </div>

        {pendingWalletEntries.length > 0 && (
          <div className="mx-3.5 sm:mx-5 my-3 rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs">
              <AlertTriangle className="w-4 h-4 text-[#F6465D] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-extrabold text-[#F6465D]">
                  Pending Manual Admin Payment (Wallet Missing): +{pendingWalletUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT ({pendingWalletEntries.length}{' '}
                  {pendingWalletEntries.length === 1 ? 'entry' : 'entries'})
                </div>
                <p className="text-[11px] text-[#EAECEF]/90">
                  These Level-Wise ROI-on-ROI commissions were generated before a BEP20 wallet was updated. They are queued in the Admin BSC Treasury for manual settlement. Update your BEP20 wallet above so all upcoming payouts settle automatically.
                </p>
              </div>
            </div>
          </div>
        )}

        {pendingAutoPayEntries.length > 0 && (
          <div className="mx-3.5 sm:mx-5 my-3 rounded-xl border border-[#3B82F6]/40 bg-[#3B82F6]/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs">
              <Loader2 className="w-4 h-4 text-[#60A5FA] animate-spin shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-extrabold text-[#60A5FA]">
                  Automatic BEP20 Payout In Progress: +{pendingAutoPayUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT ({pendingAutoPayEntries.length}{' '}
                  {pendingAutoPayEntries.length === 1 ? 'entry' : 'entries'})
                </div>
                <p className="text-[11px] text-[#EAECEF]/90">
                  Your Level-Wise ROI-on-ROI USDT payout is being dispatched automatically on BNB Smart Chain (BEP20) to your registered wallet address.
                </p>
              </div>
            </div>
          </div>
        )}

        {(!hasActiveYieldPlan || pendingCommUsdt > 0) && (
          <div className="mx-3.5 sm:mx-5 my-3 rounded-xl border border-[#F0B90B]/40 bg-[#F0B90B]/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <div className="font-extrabold text-[#F0B90B]">
                {pendingCommUsdt > 0
                  ? `Pending Team ROI Commissions Held: +${pendingCommUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT (${pendingCommEntries.length} ${pendingCommEntries.length === 1 ? 'entry' : 'entries'})`
                  : 'Inactive ID — Active Smart Yield Returns Plan Required for Team ROI & Withdrawals'}
              </div>
              <p className="text-[11px] text-[#EAECEF]/90">
                To receive team ROI commissions, claim rank income, and unlock withdrawals, reinvest at least{' '}
                <strong className="font-mono text-[#F0B90B]">
                  {minRequiredReinvestUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </strong>{' '}
                in Smart Yield Returns. All pending commissions will auto-release immediately upon activation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('business_plan')}
              className="h-9 px-4 rounded-xl bg-[#0ECB81] hover:bg-[#10D88B] text-[#0B0E11] font-extrabold text-xs shrink-0 cursor-pointer"
            >
              Reinvest Now to Activate &amp; Release →
            </button>
          </div>
        )}

        {/* Single-Row Level-Wise Income Table (Click Any Level Row or Report Button to Inspect Full Member & Multi-Investment Breakdown) */}
        <div className="overflow-x-auto">
          <table className="w-full text-[10px] sm:text-xs">
            <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
              <tr>
                <th className="text-left px-2.5 py-2.5 sm:px-4 sm:py-3 font-medium">Level</th>
                <th className="text-center px-2 py-2.5 sm:px-3 sm:py-3 font-medium">ROI-on-ROI %</th>
                <th className="text-center px-2 py-2.5 sm:px-3 sm:py-3 font-medium">Members Joined</th>
                <th className="text-right px-2.5 py-2.5 sm:px-4 sm:py-3 font-medium">Total Level Business</th>
                <th className="text-right px-2.5 py-2.5 sm:px-4 sm:py-3 font-medium">ROI on ROI</th>
                <th className="text-right px-2.5 py-2.5 sm:px-4 sm:py-3 font-medium">Paid Credit</th>
                <th className="text-right px-2.5 py-2.5 sm:px-4 sm:py-3 font-medium">Level Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
              {levelRoiRows.map((row) => {
                const isExpanded = expandedReportLevel === row.level;
                const filteredEntries =
                  reportMemberUidFilter === 'ALL'
                    ? row.levelEntries
                    : row.levelEntries.filter(
                        (e) => e.fromUid.toUpperCase() === reportMemberUidFilter.toUpperCase()
                      );
                const membersWithoutEntries = row.joinedMembers.filter((m) => {
                  if (
                    reportMemberUidFilter !== 'ALL' &&
                    m.uid.toUpperCase() !== reportMemberUidFilter.toUpperCase()
                  ) {
                    return false;
                  }
                  return m.entryCount === 0;
                });

                const reportTotalBusiness = Number(
                  (
                    filteredEntries.reduce((s, e) => s + e.investedPrincipalUsdt, 0) +
                    membersWithoutEntries.reduce((s, m) => s + m.selfInvestmentUsdt, 0)
                  ).toFixed(2)
                );
                const reportTotalRoiOnRoi = Number(
                  filteredEntries
                    .filter((e) => e.status === 'CREDITED')
                    .reduce((s, e) => s + e.grossCommissionUsdt, 0)
                    .toFixed(2)
                );
                const reportTotalPaidCredit = Number(
                  filteredEntries
                    .filter((e) => e.status === 'CREDITED')
                    .reduce((s, e) => s + e.netCommissionUsdt, 0)
                    .toFixed(2)
                );

                return (
                  <React.Fragment key={row.level}>
                    <tr
                      onClick={() => toggleLevelReport(row.level)}
                      className={`cursor-pointer transition-colors ${
                        isExpanded
                          ? 'bg-[#F0B90B]/10 hover:bg-[#F0B90B]/15'
                          : 'hover:bg-[#2B3139]/30'
                      }`}
                    >
                      <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#F0B90B]">
                            Level {row.level}
                            {row.level === 1 ? ' (Direct)' : ''}
                          </span>
                          <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[9px] font-bold">
                            INSTANT
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 sm:px-3 sm:py-3 text-center font-extrabold text-[#EAECEF]">
                        {row.commissionPct}%
                      </td>
                      <td className="px-2 py-2.5 sm:px-3 sm:py-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold ${
                            row.membersCount > 0
                              ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                              : 'bg-[#2B3139]/60 text-[#848E9C]'
                          }`}
                        >
                          <Users className="w-3 h-3" />
                          {row.membersCount} {row.membersCount === 1 ? 'Member' : 'Members'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                        {row.volumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right font-semibold text-[#F0B90B] whitespace-nowrap">
                        +{row.displayRoiOnRoiUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right font-extrabold text-[#0ECB81] whitespace-nowrap">
                        +{row.paidActualUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleLevelReport(row.level);
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] sm:text-[11px] font-sans font-bold transition-colors cursor-pointer ${
                            isExpanded
                              ? 'bg-[#F0B90B] text-[#0B0E11]'
                              : 'bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[#EAECEF] hover:text-[#F0B90B]'
                          }`}
                        >
                          <FileText className="w-3 h-3" />
                          <span>
                            {isExpanded
                              ? `Hide L${row.level} Report`
                              : `Level ${row.level} Report`}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-[#0B0E11]/95">
                        <td colSpan={7} className="p-3 sm:p-5 border-t border-b border-[#F0B90B]/35">
                          <div className="space-y-3 sm:space-y-4">
                            {/* Level Report Header */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#2B3139]">
                              <div>
                                <div className="flex items-center gap-2 font-sans">
                                  <span className="px-2 py-0.5 rounded bg-[#F0B90B] text-[#0B0E11] text-[10px] font-extrabold uppercase">
                                    Level {row.level} Report
                                  </span>
                                  <h3 className="text-xs sm:text-sm font-bold text-[#EAECEF]">
                                    Member-Wise Business, ROI-on-ROI ({row.commissionPct}%) &amp; Paid Credit Breakdown
                                  </h3>
                                </div>
                                <p className="font-sans text-[10px] sm:text-xs text-[#848E9C] mt-1">
                                  Shows every joined ID at Level {row.level} and all individual dated investments (including multiple/repeat investments by the same ID).
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setExpandedReportLevel(null)}
                                className="h-7 px-2.5 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[11px] font-sans font-semibold text-[#EAECEF] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Close</span>
                              </button>
                            </div>

                            {/* Level X KPI Summary */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                              <div className="rounded-xl bg-[#181A20] border border-[#2B3139] p-2.5 sm:p-3">
                                <div className="font-sans text-[10px] text-[#848E9C]">Level {row.level} Members Joined</div>
                                <div className="text-sm sm:text-base font-extrabold text-[#EAECEF] mt-0.5">
                                  {row.membersCount} {row.membersCount === 1 ? 'ID' : 'IDs'}
                                </div>
                                <div className="font-sans text-[10px] text-[#848E9C]">
                                  {row.levelEntries.length} investment {row.levelEntries.length === 1 ? 'entry' : 'entries'}
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#181A20] border border-[#2B3139] p-2.5 sm:p-3">
                                <div className="font-sans text-[10px] text-[#848E9C]">Total Level {row.level} Business</div>
                                <div className="text-sm sm:text-base font-extrabold text-[#EAECEF] mt-0.5">
                                  {row.volumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                                </div>
                                <div className="font-sans text-[10px] text-[#848E9C]">
                                  Cumulative member volume
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#181A20] border border-[#F0B90B]/30 p-2.5 sm:p-3">
                                <div className="font-sans text-[10px] text-[#848E9C]">Level {row.level} ROI on ROI ({row.commissionPct}%)</div>
                                <div className="text-sm sm:text-base font-extrabold text-[#F0B90B] mt-0.5">
                                  +{row.displayRoiOnRoiUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                                </div>
                                <div className="font-sans text-[10px] text-[#848E9C]">
                                  Gross instant distribution
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#181A20] border border-[#0ECB81]/35 p-2.5 sm:p-3">
                                <div className="font-sans text-[10px] text-[#848E9C]">Level {row.level} Paid Credit</div>
                                <div className="text-sm sm:text-base font-extrabold text-[#0ECB81] mt-0.5">
                                  +{row.paidActualUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                                </div>
                                <div className="font-sans text-[10px] text-[#0ECB81]">
                                  Net credited to wallet
                                </div>
                              </div>
                            </div>

                            {/* Joined IDs at Level X (Clickable Filter Chips) */}
                            <div className="rounded-xl bg-[#181A20] border border-[#2B3139] p-3 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-sans text-[11px] font-bold text-[#EAECEF]">
                                  Joined IDs at Level {row.level} ({row.joinedMembers.length})
                                </span>
                                <span className="font-sans text-[10px] text-[#848E9C]">
                                  Click an ID to filter its individual investments &amp; timestamps
                                </span>
                              </div>
                              {row.joinedMembers.length === 0 ? (
                                <div className="font-sans text-xs text-[#848E9C] py-1">
                                  No members have joined at Level {row.level} yet.
                                </div>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setReportMemberUidFilter('ALL')}
                                    className={`px-2.5 py-1 rounded-lg text-[10px] sm:text-[11px] font-sans font-bold border transition-colors cursor-pointer ${
                                      reportMemberUidFilter === 'ALL'
                                        ? 'bg-[#F0B90B] text-[#0B0E11] border-[#F0B90B]'
                                        : 'bg-[#0B0E11] border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B]'
                                    }`}
                                  >
                                    All IDs ({row.joinedMembers.length})
                                  </button>
                                  {row.joinedMembers.map((m) => {
                                    const active =
                                      reportMemberUidFilter.toUpperCase() === m.uid.toUpperCase();
                                    return (
                                      <button
                                        key={m.uid}
                                        type="button"
                                        onClick={() =>
                                          setReportMemberUidFilter(active ? 'ALL' : m.uid)
                                        }
                                        className={`px-2.5 py-1 rounded-lg text-[10px] sm:text-[11px] font-mono border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                                          active
                                            ? 'bg-[#0ECB81] text-[#0B0E11] border-[#0ECB81] font-extrabold'
                                            : 'bg-[#0B0E11] border-[#2B3139] text-[#EAECEF] hover:border-[#0ECB81]/60'
                                        }`}
                                      >
                                        <span className={active ? 'text-[#0B0E11]' : 'text-[#F0B90B] font-bold'}>
                                          {m.uid}
                                        </span>
                                        <span className={active ? 'text-[#0B0E11]/85 font-sans' : 'text-[#848E9C] font-sans'}>
                                          {m.fullName}
                                        </span>
                                        <span
                                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                            active
                                              ? 'bg-[#0B0E11]/20 text-[#0B0E11]'
                                              : 'bg-[#181A20] text-[#0ECB81]'
                                          }`}
                                        >
                                          {m.entryCount} {m.entryCount === 1 ? 'entry' : 'entries'}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Member-Wise & Investment-Wise Detailed Table (Supports Multiple Repeat Entries with Date & Time) */}
                            <div className="rounded-xl bg-[#181A20] border border-[#2B3139] overflow-hidden">
                              <div className="overflow-x-auto">
                                <table className="w-full text-[10px] sm:text-xs">
                                  <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
                                    <tr>
                                      <th className="text-left px-3 py-2.5 font-medium">#</th>
                                      <th className="text-left px-3 py-2.5 font-medium">Date &amp; Time</th>
                                      <th className="text-left px-3 py-2.5 font-medium">1. ID Number</th>
                                      <th className="text-left px-3 py-2.5 font-medium">Cycle / Ref</th>
                                      <th className="text-right px-3 py-2.5 font-medium">2. Business (Investment)</th>
                                      <th className="text-right px-3 py-2.5 font-medium">3. ROI on ROI ({row.commissionPct}%)</th>
                                      <th className="text-right px-3 py-2.5 font-medium">4. Paid Credit</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                                    {filteredEntries.length === 0 && membersWithoutEntries.length === 0 ? (
                                      <tr>
                                        <td
                                          colSpan={7}
                                          className="px-4 py-6 text-center font-sans text-xs text-[#848E9C]"
                                        >
                                          No members or investment payouts recorded at Level {row.level} yet.
                                        </td>
                                      </tr>
                                    ) : (
                                      <>
                                        {filteredEntries.map((entry, idx) => (
                                          <tr key={entry.id} className="hover:bg-[#2B3139]/25">
                                            <td className="px-3 py-2.5 text-[#848E9C] font-bold">
                                              {idx + 1}
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                              <div className="text-[#EAECEF] font-semibold">
                                                {formatDateTime(entry.createdAt)}
                                              </div>
                                              <div className="text-[10px] text-[#848E9C]">
                                                {entry.txNumber}
                                              </div>
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                              <div className="font-bold text-[#F0B90B]">
                                                {entry.fromUid}
                                              </div>
                                              <div className="font-sans text-[10px] text-[#EAECEF]/85">
                                                {entry.fromName}
                                              </div>
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                              <span className="px-1.5 py-0.5 rounded bg-[#2B3139] text-[#EAECEF] text-[10px] font-bold">
                                                {formatCycleDurationLabel(entry.cycleDays, 'short')} · {entry.tradingRoiPct}%
                                              </span>
                                              <div className="text-[10px] text-[#848E9C] mt-0.5">
                                                {entry.contractNumber}
                                              </div>
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                                              {entry.investedPrincipalUsdt.toLocaleString(undefined, {
                                                minimumFractionDigits: 2,
                                              })}{' '}
                                              USDT
                                            </td>
                                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                              <div className="font-bold text-[#F0B90B]">
                                                +{entry.grossCommissionUsdt.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                })}{' '}
                                                USDT
                                              </div>
                                              <div className="text-[10px] text-[#848E9C]">
                                                {entry.commissionPct}% of ${entry.generatedTradingProfitUsdt.toFixed(2)} profit
                                              </div>
                                            </td>
                                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                              <div
                                                className={`font-extrabold ${
                                                  entry.status === 'PENDING_WALLET'
                                                    ? 'text-[#F6465D]'
                                                    : entry.status === 'PENDING_PAYOUT'
                                                    ? 'text-[#60A5FA]'
                                                    : entry.status === 'PENDING_REINVESTMENT'
                                                    ? 'text-[#F0B90B]'
                                                    : 'text-[#0ECB81]'
                                                }`}
                                              >
                                                +{entry.netCommissionUsdt.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                })}{' '}
                                                USDT
                                              </div>
                                              <div className="text-[10px] text-[#848E9C] flex items-center justify-end gap-1">
                                                {entry.status === 'CREDITED' &&
                                                entry.payoutStatus === 'ONCHAIN_PAID' &&
                                                entry.payoutTxHash ? (
                                                  <a
                                                    href={`https://bscscan.com/tx/${entry.payoutTxHash}`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 text-[#0ECB81] hover:underline font-semibold"
                                                  >
                                                    <span>Auto-Paid BEP20</span>
                                                    <ExternalLink className="w-2.5 h-2.5" />
                                                  </a>
                                                ) : entry.status === 'CREDITED' &&
                                                  entry.payoutStatus === 'MANUAL_PAID' ? (
                                                  <span className="text-[#0ECB81] font-semibold">
                                                    Admin Manual Paid
                                                  </span>
                                                ) : entry.status === 'PENDING_WALLET' ? (
                                                  <span className="text-[#F6465D] font-semibold">
                                                    Pending · No Wallet (Admin Manual)
                                                  </span>
                                                ) : entry.status === 'PENDING_PAYOUT' ? (
                                                  <span className="text-[#60A5FA] font-semibold">
                                                    {entry.payoutStatus === 'PAYOUT_FAILED'
                                                      ? 'Auto-Pay Retry Queued'
                                                      : 'Auto-Paying BEP20...'}
                                                  </span>
                                                ) : entry.status === 'PENDING_REINVESTMENT' ? (
                                                  <span className="text-[#F0B90B]">
                                                    Pending · Reinvest to release
                                                  </span>
                                                ) : entry.adminFeeUsdt > 0 ? (
                                                  `-${entry.adminFeeUsdt.toFixed(2)} fee (${entry.adminFeePct}%)`
                                                ) : (
                                                  '0% fee · Credited'
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        ))}

                                        {membersWithoutEntries.map((member, mIdx) => (
                                          <tr
                                            key={`joined-${member.uid}`}
                                            className="hover:bg-[#2B3139]/20 bg-[#0B0E11]/30"
                                          >
                                            <td className="px-3 py-2.5 text-[#848E9C] font-bold">
                                              {filteredEntries.length + mIdx + 1}
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                              <div className="text-[#848E9C]">
                                                {member.joinedAt
                                                  ? formatDateTime(member.joinedAt)
                                                  : '—'}
                                              </div>
                                              <div className="font-sans text-[10px] text-[#848E9C]">
                                                Joined Date
                                              </div>
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                              <div className="font-bold text-[#F0B90B]">
                                                {member.uid}
                                              </div>
                                              <div className="font-sans text-[10px] text-[#EAECEF]/85">
                                                {member.fullName}
                                              </div>
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                              <span className="px-1.5 py-0.5 rounded bg-[#2B3139] text-[#848E9C] text-[10px] font-sans font-semibold">
                                                {member.selfInvestmentUsdt > 0
                                                  ? 'Active Member'
                                                  : 'Joined · No Invest Yet'}
                                              </span>
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                                              {member.selfInvestmentUsdt.toLocaleString(undefined, {
                                                minimumFractionDigits: 2,
                                              })}{' '}
                                              USDT
                                            </td>
                                            <td className="px-3 py-2.5 text-right text-[#848E9C] whitespace-nowrap">
                                              +0.00 USDT
                                            </td>
                                            <td className="px-3 py-2.5 text-right text-[#848E9C] whitespace-nowrap">
                                              +0.00 USDT
                                            </td>
                                          </tr>
                                        ))}
                                      </>
                                    )}
                                  </tbody>
                                  {(filteredEntries.length > 0 || membersWithoutEntries.length > 0) && (
                                    <tfoot className="bg-[#0B0E11] border-t border-[#2B3139] font-mono text-[10px] sm:text-xs">
                                      <tr>
                                        <td colSpan={4} className="px-3 py-2.5 font-sans font-bold text-[#EAECEF]">
                                          Level {row.level} Report Total
                                          {reportMemberUidFilter !== 'ALL'
                                            ? ` (${reportMemberUidFilter})`
                                            : ''}{' '}
                                          · {filteredEntries.length} payout{' '}
                                          {filteredEntries.length === 1 ? 'entry' : 'entries'}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                                          {reportTotalBusiness.toLocaleString(undefined, {
                                            minimumFractionDigits: 2,
                                          })}{' '}
                                          USDT
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-bold text-[#F0B90B] whitespace-nowrap">
                                          +{reportTotalRoiOnRoi.toLocaleString(undefined, {
                                            minimumFractionDigits: 2,
                                          })}{' '}
                                          USDT
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-extrabold text-[#0ECB81] whitespace-nowrap">
                                          +{reportTotalPaidCredit.toLocaleString(undefined, {
                                            minimumFractionDigits: 2,
                                          })}{' '}
                                          USDT
                                        </td>
                                      </tr>
                                    </tfoot>
                                  )}
                                </table>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot className="bg-[#0B0E11] border-t border-[#2B3139] font-mono text-[10px] sm:text-xs">
              <tr>
                <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 font-bold text-[#EAECEF]">
                  Total 12-Level Structure
                </td>
                <td className="px-2 py-2.5 sm:px-3 sm:py-3 text-center font-bold text-[#F0B90B]">
                  50%
                </td>
                <td className="px-2 py-2.5 sm:px-3 sm:py-3 text-center font-bold text-[#EAECEF]">
                  {levelRoiRows.reduce((s, r) => s + r.membersCount, 0)} Members
                </td>
                <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF]">
                  {levelRoiRows
                    .reduce((s, r) => s + r.volumeUsdt, 0)
                    .toLocaleString(undefined, { minimumFractionDigits: 2 })}{' '}
                  USDT
                </td>
                <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right font-bold text-[#F0B90B]">
                  +{totalEstimatedLevelRoiUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </td>
                <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right font-extrabold text-[#0ECB81]">
                  +{totalPaidLevelRoiUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </td>
                <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-right font-sans text-[#848E9C]">
                  Click any level row
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Live Distributed ROI-on-ROI Payout History Table (All Levels or Filtered by Level) */}
        <div className="border-t border-[#2B3139]">
          <div className="px-3.5 py-3 sm:px-5 bg-[#0B0E11]/40 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-[#EAECEF]">
                Live Instant ROI-on-ROI Payout Ledger ({filteredLedgerCommissions.length})
              </h3>
              <p className="text-[10px] sm:text-xs text-[#848E9C]">
                Complete date &amp; time log of every instant ROI-on-ROI payout across Levels 1–12 (including repeat investments by the same ID).
              </p>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto">
              <button
                type="button"
                onClick={() => setLedgerLevelFilter('ALL')}
                className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                  ledgerLevelFilter === 'ALL'
                    ? 'bg-[#F0B90B] text-[#0B0E11]'
                    : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                All
              </button>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLedgerLevelFilter(lvl)}
                  className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                    ledgerLevelFilter === lvl
                      ? 'bg-[#F0B90B] text-[#0B0E11]'
                      : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  L{lvl}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[10px] sm:text-xs">
              <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
                <tr>
                  <th className="text-left px-3 py-2.5 font-medium">Tx # / Date &amp; Time</th>
                  <th className="text-left px-3 py-2.5 font-medium">ID Number</th>
                  <th className="text-left px-3 py-2.5 font-medium">Business (Investment)</th>
                  <th className="text-right px-3 py-2.5 font-medium">Trading Profit</th>
                  <th className="text-center px-3 py-2.5 font-medium">Level &amp; %</th>
                  <th className="text-right px-3 py-2.5 font-medium">ROI on ROI</th>
                  <th className="text-right px-3 py-2.5 font-medium">Admin Fee</th>
                  <th className="text-right px-3 py-2.5 font-medium">Paid Credit</th>
                  <th className="text-right px-3 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                {filteredLedgerCommissions.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-6 text-center font-sans text-xs text-[#848E9C]">
                      {ledgerLevelFilter === 'ALL'
                        ? 'No ROI-on-ROI payouts credited yet. Whenever any downline partner activates a 56D, 28D, 14D, or 7D Smart Yield cycle, your instant ROI-on-ROI payout appears here with date & time.'
                        : `No ROI-on-ROI payouts recorded for Level ${ledgerLevelFilter} yet.`}
                    </td>
                  </tr>
                ) : (
                  filteredLedgerCommissions.map((item) => (
                    <tr key={item.id} className="hover:bg-[#2B3139]/20">
                      <td className="px-3 py-2.5">
                        <div className="text-[#EAECEF] font-bold">{item.txNumber}</div>
                        <div className="text-[10px] text-[#848E9C]">{formatDateTime(item.createdAt)}</div>
                      </td>
                      <td className="px-3 py-2.5 font-sans">
                        <div className="font-mono font-bold text-[#F0B90B]">{item.fromUid}</div>
                        <div className="text-[10px] text-[#EAECEF]/85">{item.fromName}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="text-[#EAECEF] font-bold">
                          {item.investedPrincipalUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </div>
                        <div className="text-[10px] font-sans text-[#848E9C]">
                          {item.contractNumber} ({formatCycleDurationLabel(item.cycleDays, 'short')})
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#0ECB81] font-semibold whitespace-nowrap">
                        +{item.generatedTradingProfitUsdt.toFixed(2)} ({item.tradingRoiPct}%)
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-[#F0B90B] whitespace-nowrap">
                        L{item.level} ({item.commissionPct}%)
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-[#F0B90B] whitespace-nowrap">
                        +{item.grossCommissionUsdt.toFixed(2)} USDT
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#848E9C] whitespace-nowrap">
                        -{item.adminFeeUsdt.toFixed(2)} USDT
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-bold whitespace-nowrap ${
                          item.status === 'PENDING_WALLET'
                            ? 'text-[#F6465D]'
                            : item.status === 'PENDING_PAYOUT'
                            ? 'text-[#60A5FA]'
                            : item.status === 'PENDING_REINVESTMENT'
                            ? 'text-[#F0B90B]'
                            : 'text-[#0ECB81]'
                        }`}
                      >
                        +{item.netCommissionUsdt.toFixed(2)} USDT
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {item.status === 'CREDITED' && item.payoutStatus === 'ONCHAIN_PAID' && item.payoutTxHash ? (
                          <a
                            href={`https://bscscan.com/tx/${item.payoutTxHash}`}
                            target="_blank"
                            rel="noreferrer"
                            title={item.note}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold hover:bg-[#0ECB81]/25"
                          >
                            <span>AUTO-PAID BEP20</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : item.status === 'CREDITED' && item.payoutStatus === 'MANUAL_PAID' ? (
                          <span
                            title={item.note}
                            className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold"
                          >
                            ADMIN MANUAL PAID
                          </span>
                        ) : item.status === 'CREDITED' ? (
                          <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold">
                            CREDITED
                          </span>
                        ) : item.status === 'PENDING_WALLET' ? (
                          <span
                            title={item.note}
                            className="px-2 py-0.5 rounded bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold"
                          >
                            PENDING · NO WALLET (ADMIN MANUAL)
                          </span>
                        ) : item.status === 'PENDING_PAYOUT' ? (
                          <span
                            title={item.payoutError || item.note}
                            className="px-2 py-0.5 rounded bg-[#3B82F6]/15 text-[#60A5FA] text-[10px] font-bold"
                          >
                            {item.payoutStatus === 'PAYOUT_FAILED'
                              ? 'RETRYING AUTO-PAY'
                              : 'AUTO-PAYING BEP20'}
                          </span>
                        ) : item.status === 'PENDING_REINVESTMENT' ? (
                          <span
                            title={item.note}
                            className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold"
                          >
                            PENDING · REINVEST
                          </span>
                        ) : (
                          <span
                            title={item.note}
                            className="px-2 py-0.5 rounded bg-[#2B3139] text-[#848E9C] text-[10px] font-bold"
                          >
                            LEVEL LOCKED
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      )}

      {/* SECTION 3: RANK ACHIEVEMENT DETAILS */}
      {(section === 'all' || section === 'rank') && (
      <section className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 sm:px-5 sm:py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <Crown className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-[#F0B90B] shrink-0" />
            <div>
              <h2 className="text-xs sm:text-base font-bold text-[#EAECEF]">
                3. Rank Achievement Details &amp; Rewards Ledger (Silver → Elite Supreme)
              </h2>
              <p className="text-[10px] sm:text-xs text-[#848E9C] mt-0.5">
                Fresh Leg Vol: <strong className="text-[#0ECB81]">{freshVolumes.freshStrongLegUsdt.toLocaleString()} / {freshVolumes.freshWeakerLegUsdt.toLocaleString()} USDT</strong> ·{' '}
                Consumed: <strong className="text-[#F0B90B]">{freshVolumes.consumedVolumeUsdt.toLocaleString()} USDT</strong> ·{' '}
                Total Strong/Weak: <strong className="text-[#EAECEF]">{effectiveStrongLegUsdt.toLocaleString()} / {effectiveWeakerLegUsdt.toLocaleString()} USDT</strong> ·{' '}
                Min Self: <strong className="text-[#EAECEF]">${adminConfig.minSelfInvestmentForRankUsdt} USDT</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[10px] sm:text-xs font-mono">
            <span className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg bg-[#0B0E11] border border-[#2B3139]">
              Claimed Ranks: <strong className="text-[#0ECB81]">{claimedRanksCount} / {rankRows.length}</strong>
            </span>
            <span className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg bg-[#0B0E11] border border-[#2B3139]">
              Total Rank Earned:{' '}
              <strong className="text-[#F0B90B]">
                {(networkStats.totalRankRewardsUsdt || 0).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                })}{' '}
                USDT
              </strong>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[10px] sm:text-xs">
            <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
              <tr>
                <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Rank Tier</th>
                <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Stronger &amp; Weaker Leg Requirement</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Instant Reward</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Weekly / Daily Bonus</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Total Package</th>
                <th className="text-center px-2 py-2 sm:px-3 sm:py-3 font-medium">Progress</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Achievement Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
              {rankRows.map((row) => (
                <tr key={row.tier.id} className="hover:bg-[#2B3139]/20">
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 font-sans">
                    <div className="font-bold text-[#EAECEF] flex items-center gap-1">
                      <Award className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${row.claimed || row.qualified ? 'text-[#F0B90B]' : 'text-[#848E9C]'}`} />
                      <span>{row.tier.name}</span>
                    </div>
                    {row.tier.adminControlled && (
                      <div className="text-[9px] sm:text-[10px] text-[#848E9C]">
                        Admin option: {adminConfig.silverRankAdminOptionEnabled ? 'Enabled' : 'Disabled'}
                      </div>
                    )}
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 font-sans text-[#EAECEF]">
                    <div>{row.tier.strongLegLabel}</div>
                    <div className="text-[9px] sm:text-[11px] text-[#848E9C]">{row.tier.weakerLegLabel}</div>
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#0ECB81] whitespace-nowrap">
                    ${row.effectiveInstant.toLocaleString()}
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[#EAECEF] whitespace-nowrap">
                    {row.tier.dailyUnlimitedUsdt
                      ? `$${row.tier.dailyUnlimitedUsdt.toLocaleString()}/day + ${row.tier.companyTurnoverSharePct}% Turnover`
                      : `$${row.effectiveWeekly.toLocaleString()}/wk × ${row.effectiveWeeks} wks`}
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#F0B90B] whitespace-nowrap">
                    ${row.totalPackage.toLocaleString()}
                    {row.tier.dailyUnlimitedUsdt ? '+' : ''}
                  </td>
                  <td className="px-2 py-2 sm:px-3 sm:py-3 text-center">
                    <div className="w-16 sm:w-24 mx-auto">
                      <div className="text-[9px] sm:text-[10px] text-[#848E9C] mb-0.5 sm:mb-1">{row.progressPct}%</div>
                      <div className="h-1 sm:h-1.5 w-full rounded-full bg-[#0B0E11] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            row.claimed || row.qualified ? 'bg-[#0ECB81]' : 'bg-[#F0B90B]'
                          }`}
                          style={{ width: `${row.progressPct}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right whitespace-nowrap">
                    {row.claimed ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-[#0ECB81]/15 text-[#0ECB81] text-[9px] sm:text-[11px] font-bold">
                        <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        CLAIMED
                      </span>
                    ) : row.qualified ? (
                      <button
                        type="button"
                        disabled={!hasActiveYieldPlan || busyKey === `rank-${row.tier.id}`}
                        title={
                          !hasActiveYieldPlan
                            ? 'Active Smart Yield Returns investment required to claim Rank Income.'
                            : undefined
                        }
                        onClick={() => handleClaim(row.tier.id)}
                        className={`px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg text-[9px] sm:text-[11px] font-bold ${
                          !hasActiveYieldPlan
                            ? 'bg-[#2B3139] text-[#848E9C] cursor-not-allowed'
                            : 'bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-50 text-[#0B0E11] cursor-pointer'
                        }`}
                      >
                        {!hasActiveYieldPlan
                          ? 'Reinvest to Claim'
                          : busyKey === `rank-${row.tier.id}`
                          ? 'Claiming...'
                          : 'Claim Instant Reward'}
                      </button>
                    ) : (
                      <span className="text-[9px] sm:text-[11px] text-[#848E9C]">In Progress</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* SECTION 4: SELF-INVESTMENT DETAILS, RETURNS & ROI DETAILS */}
      {(section === 'all' || section === 'self_investment') && (
      <section className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 sm:px-5 sm:py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-[#0ECB81] shrink-0" />
            <div>
              <h2 className="text-xs sm:text-base font-bold text-[#EAECEF]">
                4. Self-Investment Details, Returns &amp; ROI Breakdown
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[10px] sm:text-xs font-mono">
            <span className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg bg-[#0B0E11] border border-[#2B3139]">
              Active Principal: <strong className="text-[#F0B90B]">{selfStats.activePrincipal.toFixed(2)} USDT</strong>
            </span>
            <span className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg bg-[#0B0E11] border border-[#2B3139]">
              Settled Profit: <strong className="text-[#0ECB81]">+{selfStats.realizedNetProfit.toFixed(2)} USDT</strong>
            </span>
            <span className="px-2 py-1 sm:px-3 sm:py-1.5 rounded-md sm:rounded-lg bg-[#0B0E11] border border-[#2B3139]">
              Active Pending ROI: <strong className="text-[#0ECB81]">+{selfStats.projectedActiveNetProfit.toFixed(2)} USDT</strong>
            </span>
          </div>
        </div>

        {/* Cycle Plan ROI Summary Strip */}
        <div className="px-3 py-2 sm:px-5 sm:py-4 bg-[#0B0E11]/50 border-b border-[#2B3139] grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          {FIXED_INVESTMENT_PLANS.map((plan) => {
            const matchingOrders = fixedInvestments.filter((f) => f.cycleDays === plan.cycleDays);
            const cyclePrincipal = matchingOrders.reduce((s, f) => s + f.principalUsdt, 0);
            const cycleNetProfit = matchingOrders.reduce(
              (s, f) => s + Math.max(0, f.netReturnUsdt - f.principalUsdt),
              0
            );
            return (
              <div
                key={plan.cycleDays}
                className="rounded-lg sm:rounded-xl bg-[#181A20] border border-[#2B3139] p-2 sm:p-3.5 space-y-1 sm:space-y-1.5 font-mono tabular-nums"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-sans font-bold text-[10px] sm:text-xs text-[#EAECEF]">
                    {formatCycleDurationLabel(plan.cycleDays, 'full')}
                  </span>
                  <span className="px-1.5 py-0.5 sm:px-2 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[9px] sm:text-[11px] font-extrabold">
                    +{plan.roiPct}% ROI
                  </span>
                </div>
                <div className="text-[10px] sm:text-xs text-[#848E9C]">
                  Invested: <strong className="text-[#EAECEF]">{cyclePrincipal.toFixed(2)}</strong> ({matchingOrders.length})
                </div>
                <div className="text-[10px] sm:text-xs text-[#0ECB81]">
                  Net Profit: <strong>+{cycleNetProfit.toFixed(2)} USDT</strong>
                </div>
              </div>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[10px] sm:text-xs">
            <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
              <tr>
                <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Contract &amp; Cycle</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Principal</th>
                <th className="text-center px-2 py-2 sm:px-3 sm:py-3 font-medium">Cycle ROI %</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Gross Return</th>
                <th className="text-right px-2 py-2 sm:px-3 sm:py-3 font-medium">Admin Fee</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Net Return</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Net ROI Profit</th>
                <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Countdown / Status</th>
                <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
              {fixedInvestments.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-5 sm:px-4 sm:py-8 text-center font-sans text-[11px] sm:text-xs text-[#848E9C]">
                    No self-investment yield cycles yet. Start a 56D, 28D, 14D, or 7D cycle to earn fixed ROI returns.
                  </td>
                </tr>
              ) : (
                fixedInvestments.map((inv) => {
                  const grossProfit = Math.max(0, inv.grossReturnUsdt - inv.principalUsdt);
                  const feeUsdt = Math.max(0, inv.grossReturnUsdt - inv.netReturnUsdt);
                  const netProfit = Math.max(0, inv.netReturnUsdt - inv.principalUsdt);
                  const countdown = formatCountdown(inv.maturesAt, nowMs);
                  const token = inv.token || 'USDT';

                  return (
                    <tr key={inv.id} className="hover:bg-[#2B3139]/20">
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3">
                        <div className="font-bold text-[#F0B90B]">{inv.contractNumber}</div>
                        <div className="font-sans text-[9px] sm:text-[11px] text-[#848E9C]">
                          {formatCycleDurationLabel(inv.cycleDays, 'full')} Yield · {token} · Started {formatDateTime(inv.startedAt)}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                        {inv.principalUsdt.toFixed(2)} {token}
                      </td>
                      <td className="px-2 py-2 sm:px-3 sm:py-3 text-center font-bold text-[#0ECB81]">
                        +{inv.roiPct}%
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[#EAECEF] whitespace-nowrap">
                        {inv.grossReturnUsdt.toFixed(2)} {token}
                        <div className="text-[9px] sm:text-[10px] text-[#848E9C]">(+{grossProfit.toFixed(2)})</div>
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[#848E9C] whitespace-nowrap">
                        -{feeUsdt.toFixed(2)} {token}
                        <div className="text-[9px] sm:text-[10px]">({inv.adminFeePct}%)</div>
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                        {inv.netReturnUsdt.toFixed(2)} {token}
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-extrabold text-[#0ECB81] whitespace-nowrap">
                        +{netProfit.toFixed(2)} {token}
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 whitespace-nowrap">
                        {inv.status === 'SETTLED' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 sm:px-2 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[9px] sm:text-[10px] font-bold">
                              <CheckCircle2 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                              SETTLED
                            </span>
                            {inv.settledAt && (
                              <div className="text-[9px] sm:text-[10px] text-[#848E9C] mt-0.5">
                                {formatDateTime(inv.settledAt)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] text-[#F0B90B] font-bold">
                              <Clock className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                              {countdown.text}
                            </span>
                            <div className="text-[9px] sm:text-[10px] text-[#848E9C] mt-0.5">
                              Matures {formatDateTime(inv.maturesAt)}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right whitespace-nowrap">
                        {inv.status === 'SETTLED' ? (
                          <span className="text-[10px] sm:text-[11px] text-[#0ECB81]">Paid to Wallet</span>
                        ) : countdown.matured && onSettleOrder ? (
                          <button
                            type="button"
                            disabled={busyKey === `settle-${inv.id}`}
                            onClick={() => handleSettle(inv.id, false)}
                            className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-[#0ECB81] text-[#0B0E11] text-[10px] sm:text-[11px] font-bold cursor-pointer"
                          >
                            {busyKey === `settle-${inv.id}` ? 'Settling...' : 'Settle Return'}
                          </button>
                        ) : (
                          <span className="text-[10px] sm:text-[11px] text-[#848E9C]">Auto-Return Locked</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {fixedInvestments.length > 0 && (
              <tfoot className="bg-[#0B0E11] border-t border-[#2B3139] font-mono text-[10px] sm:text-xs">
                <tr>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 font-bold text-[#EAECEF]">
                    Total ({fixedInvestments.length} Cycle{fixedInvestments.length === 1 ? '' : 's'})
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF]">
                    {selfStats.totalPrincipal.toFixed(2)} USDT
                  </td>
                  <td className="px-2 py-2 sm:px-3 sm:py-3 text-center font-bold text-[#0ECB81]">
                    {selfStats.weightedAvgRoiPct}%
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF]">
                    {selfStats.totalGrossReturn.toFixed(2)} USDT
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[#848E9C]">
                    -{selfStats.totalAdminFees.toFixed(2)} USDT
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF]">
                    {selfStats.totalNetReturn.toFixed(2)} USDT
                  </td>
                  <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-extrabold text-[#0ECB81]">
                    +{selfStats.totalNetProfit.toFixed(2)} USDT
                  </td>
                  <td colSpan={2} className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[10px] sm:text-[11px] text-[#848E9C]">
                    Auto-returns to initiator wallet
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
      )}
    </div>
  );
};
