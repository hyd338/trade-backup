import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Calculator,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  RefreshCw,
  Settings2,
  ShieldCheck,
  TrendingUp,
  Unlock,
  Users,
  Wallet,
} from 'lucide-react';
import {
  FAST_CYCLE_TEST_MODE,
  FIXED_INVESTMENT_PLANS,
  LEVEL_COMMISSION_RULES,
  LEVEL_UNLOCK_MILESTONES,
  RANK_REWARD_TIERS,
  computeFreshRankLegVolumes,
  computeUnlockedLevels,
  formatCycleDurationLabel,
  getCycleDurationMs,
  getCycleUnlockStatus,
  getHighestPreviousInvestmentUsdt,
  getMinRequiredSmartYieldUsdt,
  hasActiveSmartYieldPlan,
  isCycleUnlockedForUser,
  isRankQualified,
} from '../data/businessPlan';
import type {
  AppRoute,
  BusinessPlanAdminConfig,
  DepositAddressRecord,
  FixedInvestmentOrder,
  InvestmentCycleDays,
  KycDetails,
  MemberReferralTreeSnapshot,
  NetworkTreeStats,
  UserProfile,
  WalletAsset,
} from '../types/trading';
import { formatDateTime } from '../utils/format';
import { TradingSuiteBar } from './TradingSuiteBar';

interface BusinessPlanViewProps {
  mode?: 'interactive' | 'preview';
  user?: UserProfile;
  kyc?: KycDetails;
  wallets?: WalletAsset[];
  depositAddresses?: DepositAddressRecord[];
  fixedInvestments?: FixedInvestmentOrder[];
  adminConfig?: BusinessPlanAdminConfig;
  networkStats?: NetworkTreeStats;
  referralTree?: MemberReferralTreeSnapshot | null;
  referralTreeLoading?: boolean;
  referralTreeError?: string | null;
  onRefreshReferralTree?: () => void;
  onInvest?: (
    cycleDays: InvestmentCycleDays,
    amountUsdt: number,
    token?: 'USDT'
  ) => Promise<{
    releasedPendingCommissionsUsdt?: number;
    releasedPendingCommissionsCount?: number;
  } | void>;
  onSettle?: (orderId: string, simulateMaturity?: boolean) => Promise<void>;
  onClaimRank?: (rankId: string) => Promise<void>;
  onUpdateAdmin?: (payload: {
    admin?: Partial<BusinessPlanAdminConfig>;
    network?: Partial<NetworkTreeStats>;
  }) => Promise<void>;
  onRequireAuth?: () => void;
  onNavigate?: (route: AppRoute) => void;
}

const DEFAULT_PREVIEW_ADMIN: BusinessPlanAdminConfig = {
  adminDeductionEnabled: true,
  adminDeductionPct: 10,
  equalOrHigherMatching: true,
  minSelfInvestmentForRankUsdt: 200,
  silverRankAdminOptionEnabled: true,
  silverInstantUsdt: 100,
  silverWeeklyUsdt: 25,
  silverWeeks: 10,
  planUpdatedAt: new Date().toISOString(),
};

const DEFAULT_PREVIEW_NETWORK: NetworkTreeStats = {
  directReferrals: 0,
  selfInvestmentUsdt: 0,
  strongLegVolumeUsdt: 0,
  weakerLegVolumeUsdt: 0,
  strongLegAchievers: {},
  weakerLegAchievers: {},
  claimedRankIds: [],
  totalRankRewardsUsdt: 0,
  totalLevelCommissionUsdt: 0,
};

type PlanTab = 'cycles' | 'commissions' | 'ranks' | 'admin';
type LedgerFilter = '56D' | 'ALL';

const CYCLE_ORDER: InvestmentCycleDays[] = [56, 28, 14, 7];

function formatCountdown(maturesAtIso: string, nowMs: number): {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
  matured: boolean;
} {
  const diff = new Date(maturesAtIso).getTime() - nowMs;
  if (diff <= 0) {
    return { days: '00', hours: '00', minutes: '00', seconds: '00', matured: true };
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    days: pad(Math.floor(diff / 86_400_000)),
    hours: pad(Math.floor((diff % 86_400_000) / 3_600_000)),
    minutes: pad(Math.floor((diff % 3_600_000) / 60_000)),
    seconds: pad(Math.floor((diff % 60_000) / 1000)),
    matured: false,
  };
}

export const BusinessPlanView: React.FC<BusinessPlanViewProps> = ({
  mode = 'interactive',
  user,
  kyc,
  wallets = [],
  depositAddresses = [],
  fixedInvestments = [],
  adminConfig = DEFAULT_PREVIEW_ADMIN,
  networkStats = DEFAULT_PREVIEW_NETWORK,
  referralTree = null,
  referralTreeLoading = false,
  referralTreeError = null,
  onRefreshReferralTree,
  onInvest,
  onSettle,
  onClaimRank,
  onUpdateAdmin,
  onRequireAuth,
  onNavigate,
}) => {
  const isPreview = mode === 'preview';
  const isSuperAdminUser = Boolean(
    user && (user.role === 'SUPER_ADMIN' || user.tradeEngineUid === 'TE-ADMIN-0001')
  );
  const [activeTab, setActiveTab] = useState<PlanTab>('cycles');
  const [selectedCycle, setSelectedCycle] = useState<InvestmentCycleDays>(56);
  const [investAmount, setInvestAmount] = useState('100');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncingPlan, setSyncingPlan] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Interactive ROI-on-ROI simulator state
  const [simDownlineInvestment, setSimDownlineInvestment] = useState('1000');
  const [simCycleDays, setSimCycleDays] = useState<InvestmentCycleDays>(56);

  // Admin form local draft
  const [adminDraft, setAdminDraft] = useState<BusinessPlanAdminConfig>(adminConfig);
  const [networkDraft, setNetworkDraft] = useState<NetworkTreeStats>(networkStats);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  React.useEffect(() => {
    setAdminDraft(adminConfig);
  }, [adminConfig]);

  React.useEffect(() => {
    setNetworkDraft(networkStats);
  }, [networkStats]);

  const cycleUnlock = useMemo(
    () => getCycleUnlockStatus(fixedInvestments),
    [fixedInvestments]
  );

  useEffect(() => {
    if (!isPreview && !isCycleUnlockedForUser(selectedCycle, fixedInvestments)) {
      setSelectedCycle(56);
    }
  }, [isPreview, selectedCycle, fixedInvestments]);

  const usdtFree = wallets.find((w) => w.asset === 'USDT')?.free ?? 0;

  const kycPayoutWallet = kyc?.bep20WalletAddress || '';
  const kycPayoutLabel = kyc?.bep20WalletAddress
    ? 'Verified KYC BP20 (BEP20) Wallet'
    : 'Trade Engine Spot USDT Initiator Wallet (Set BP20 Wallet in KYC)';

  const initiatorWalletAddress =
    kycPayoutWallet ||
    depositAddresses.find((d) => d.asset === 'USDT' && (d.network === 'BEP20' || d.network === 'ERC20'))?.address ||
    depositAddresses.find((d) => d.asset === 'USDT')?.address ||
    'Your Trade Engine USDT Initiator Wallet';

  const activePlan = useMemo(
    () =>
      FIXED_INVESTMENT_PLANS.find((p) => p.cycleDays === selectedCycle) || FIXED_INVESTMENT_PLANS[0],
    [selectedCycle]
  );

  const amountNum = Number.parseFloat(investAmount) || 0;
  const effectiveRoiPct = activePlan.roiPct + activePlan.bonusPct;
  const estGrossProfit = (amountNum * effectiveRoiPct) / 100;
  const estGrossReturn = amountNum + estGrossProfit;
  const deductionPct = adminConfig.adminDeductionEnabled ? adminConfig.adminDeductionPct : 0;
  const estAdminFee = (estGrossProfit * deductionPct) / 100;
  const estNetReturn = estGrossReturn - estAdminFee;

  const maturityDateLabel = useMemo(() => {
    const dt = new Date(nowMs + getCycleDurationMs(activePlan.cycleDays));
    if (FAST_CYCLE_TEST_MODE) {
      return dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }, [activePlan.cycleDays, nowMs]);

  const userReferralUid = user?.tradeEngineUid || '';

  const effectiveDirectRefs = Math.max(
    networkStats.directReferrals || 0,
    referralTree?.directReferralsCount || 0
  );
  const effectiveStrongLegUsdt = Math.max(
    networkStats.strongLegVolumeUsdt || 0,
    referralTree?.strongLegVolumeUsdt || 0
  );
  const effectiveWeakerLegUsdt = Math.max(
    networkStats.weakerLegVolumeUsdt || 0,
    referralTree?.weakerLegVolumeUsdt || 0
  );

  const unlockedLevels = computeUnlockedLevels(
    effectiveDirectRefs,
    networkStats.selfInvestmentUsdt
  );

  const freshVolumes = computeFreshRankLegVolumes({
    strongLegVolumeUsdt: effectiveStrongLegUsdt,
    weakerLegVolumeUsdt: effectiveWeakerLegUsdt,
    rankConsumedVolumeUsdt: networkStats.rankConsumedVolumeUsdt,
    claimedRankIds: networkStats.claimedRankIds,
  });

  const downlineByLevel = useMemo(() => {
    const map = new Map<number, NonNullable<MemberReferralTreeSnapshot['nodes']>>();
    for (let lvl = 1; lvl <= 12; lvl += 1) map.set(lvl, []);
    if (!referralTree) return map;
    for (const node of referralTree.nodes) {
      if (node.level >= 1 && node.level <= 12 && node.uid !== userReferralUid) {
        map.get(node.level)?.push(node);
      }
    }
    return map;
  }, [referralTree, userReferralUid]);

  const simCyclePlan =
    FIXED_INVESTMENT_PLANS.find((p) => p.cycleDays === simCycleDays) || FIXED_INVESTMENT_PLANS[0];
  const simPartnerPrincipal = Number.parseFloat(simDownlineInvestment) || 0;
  const simPartnerRoiUsdt =
    (simPartnerPrincipal * (simCyclePlan.roiPct + simCyclePlan.bonusPct)) / 100;

  const totalInvestedPrincipal = fixedInvestments.reduce((sum, i) => sum + i.principalUsdt, 0);
  const activePositionsCount = fixedInvestments.filter((i) => i.status === 'ACTIVE').length;
  const hasActiveYieldPlan = useMemo(
    () => hasActiveSmartYieldPlan(fixedInvestments),
    [fixedInvestments]
  );
  const highestPreviousPrincipal = useMemo(
    () => getHighestPreviousInvestmentUsdt(fixedInvestments),
    [fixedInvestments]
  );
  const minRequiredUsdt = useMemo(
    () => getMinRequiredSmartYieldUsdt(fixedInvestments, 10),
    [fixedInvestments]
  );
  const pendingCommUsdt = Number((networkStats.pendingLevelCommissionUsdt || 0).toFixed(2));
  const isBelowReinvestmentFloor =
    !isPreview && highestPreviousPrincipal > 0 && amountNum > 0 && amountNum < minRequiredUsdt;

  useEffect(() => {
    if (!isPreview && highestPreviousPrincipal > 0) {
      const currentVal = Number.parseFloat(investAmount);
      if (!Number.isFinite(currentVal) || currentVal < highestPreviousPrincipal) {
        setInvestAmount(String(highestPreviousPrincipal));
      }
    }
  }, [highestPreviousPrincipal, isPreview]);

  const handleSetMax = () => {
    if (isPreview) {
      setInvestAmount('1000');
      return;
    }
    const maxVal = Math.floor(usdtFree * 100) / 100;
    setInvestAmount(maxVal > 0 ? String(maxVal) : String(minRequiredUsdt));
  };

  const handleSyncAndRefreshPlan = async () => {
    if (isPreview) {
      onRequireAuth?.();
      return;
    }
    if (!onUpdateAdmin) return;
    setSyncingPlan(true);
    setFeedback(null);
    try {
      await onUpdateAdmin({});
      onRefreshReferralTree?.();
      setFeedback({
        type: 'ok',
        text: 'Trade Engine Fixed Yield Rank Plan synced with live network & Smart Yield Returns metrics.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update business plan.',
      });
    } finally {
      setSyncingPlan(false);
    }
  };

  const handleInvestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreview) {
      onRequireAuth?.();
      return;
    }
    if (!isCycleUnlockedForUser(selectedCycle, fixedInvestments)) {
      setFeedback({
        type: 'err',
        text:
          selectedCycle === 14
            ? '14 Days cycle is locked. Complete a 56 Days or 28 Days timeframe first.'
            : '7 Days cycle is locked. Complete a 14 Days timeframe first.',
      });
      return;
    }
    if (highestPreviousPrincipal > 0 && amountNum < minRequiredUsdt) {
      setFeedback({
        type: 'err',
        text: `Next Smart Yield Returns investment cannot be lower than your previous investment (${highestPreviousPrincipal.toFixed(2)} USDT). Please invest at least ${minRequiredUsdt.toFixed(2)} USDT.`,
      });
      return;
    }
    if (!onInvest) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await onInvest(selectedCycle, amountNum, 'USDT');
      const releasedUsdt = res && typeof res === 'object' ? Number(res.releasedPendingCommissionsUsdt || 0) : 0;
      const releasedCount = res && typeof res === 'object' ? Number(res.releasedPendingCommissionsCount || 0) : 0;
      setFeedback({
        type: 'ok',
        text:
          releasedUsdt > 0
            ? `Smart Yield Returns locked ${amountNum.toFixed(2)} USDT in the ${selectedCycle}-Day Cycle (+${effectiveRoiPct}%). Your ID is now ACTIVE and +${releasedUsdt.toFixed(2)} USDT (${releasedCount} pending team commissions) has been automatically released to your USDT wallet!`
            : `Smart Yield Returns locked ${amountNum.toFixed(2)} USDT in the ${selectedCycle}-Day Cycle (+${effectiveRoiPct}%). Maturity payout will auto-return to ${initiatorWalletAddress.slice(0, 14)}...`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to initiate Smart Yield Returns cycle position.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettleOrder = async (orderId: string, simulateMaturity = false) => {
    if (!onSettle) return;
    setBusyId(orderId);
    setFeedback(null);
    try {
      await onSettle(orderId, simulateMaturity);
      setFeedback({
        type: 'ok',
        text: 'Smart Yield Returns cycle matured and automatically returned principal + fixed yield to your initiator wallet.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Smart Yield Returns settlement failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimRank = async (rankId: string, rankName: string) => {
    if (isPreview) {
      onRequireAuth?.();
      return;
    }
    if (!onClaimRank) return;
    setBusyId(rankId);
    setFeedback(null);
    try {
      await onClaimRank(rankId);
      setFeedback({
        type: 'ok',
        text: `${rankName} instant reward credited to your USDT wallet.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to claim rank reward.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateAdmin) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await onUpdateAdmin({ admin: adminDraft, network: networkDraft });
      setFeedback({
        type: 'ok',
        text: 'Admin controls, Silver Rank option, 10% deduction setting, and leg matching state saved.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update Admin settings.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 py-4 space-y-5">
      {onNavigate && (
        <TradingSuiteBar
          active="business_plan"
          onSelect={(tab) => onNavigate(tab)}
          title={
            <h1 className="text-base sm:text-xl font-extrabold tracking-tight text-[#F0B90B] truncate">
              Trade Engine Yield Plan
            </h1>
          }
          rightMeta={
            <span className="text-xs font-mono text-[#F0B90B]">
              {user?.tradeEngineUid ? `UID: ${user.tradeEngineUid} · ` : ''}
              56D (54%) · 28D (24%) · 14D (10%) · 7D (4%) · Smart Yield Returns
            </span>
          }
        />
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TOP ROW: TRADE ENGINE YIELD PLAN (USDT ONLY) */}
      <section className="max-w-2xl mx-auto w-full">
        {/* Trade Engine Yield Plan Card (USDT Only) */}
        <form
          onSubmit={handleInvestSubmit}
          className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-xl"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              {!onNavigate && (
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#F0B90B]">
                  Trade Engine Yield Plan
                </h1>
              )}
              <p className="text-xs font-semibold text-[#848E9C]">
                Smart Yield Returns · Min {isPreview ? '10' : minRequiredUsdt.toLocaleString()} USDT (USDT BEP20 Only)
              </p>
            </div>
            <div className="text-right font-mono tabular-nums text-xs text-[#848E9C]">
              <div>Balance</div>
              <div className="text-sm font-bold text-[#0ECB81]">
                {isPreview
                  ? '-- USDT'
                  : `${usdtFree.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`}
              </div>
            </div>
          </div>

          {!isPreview && !hasActiveYieldPlan && (
            <div className="rounded-xl bg-[#F0B90B]/10 border border-[#F0B90B]/35 p-3 text-xs space-y-1">
              <div className="font-bold text-[#F0B90B]">
                ID Status: Inactive — Reinvest to Activate Team ROI, Rank Income &amp; Withdrawals
              </div>
              <p className="text-[11px] text-[#EAECEF]/90 leading-relaxed">
                {pendingCommUsdt > 0
                  ? `You have +${pendingCommUsdt.toFixed(2)} USDT in pending team commissions held on your ID. Invest at least ${minRequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT below to become active and automatically release all pending commissions.`
                  : `Start or renew a Smart Yield Returns plan (minimum ${minRequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT) to activate your ID for team commissions, rank income, and withdrawals.`}
              </p>
            </div>
          )}

          {/* Amount Input + Inline Max Button */}
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-[#EAECEF] mb-2">
              <label htmlFor="syr-amount-input">Amount (USDT)</label>
              <span className="text-[11px] font-mono text-[#848E9C]">
                Available: {isPreview ? '--' : usdtFree.toFixed(2)} USDT
              </span>
            </div>
            <div
              className={`flex items-center gap-2 bg-[#2B3139]/60 border rounded-xl px-3.5 h-12 transition-colors ${
                isBelowReinvestmentFloor
                  ? 'border-[#F6465D]'
                  : 'border-[#363C45] focus-within:border-[#0ECB81]'
              }`}
            >
              <input
                id="syr-amount-input"
                type="number"
                min={isPreview ? 10 : minRequiredUsdt}
                step="any"
                required
                placeholder={String(isPreview ? 100 : minRequiredUsdt)}
                value={investAmount}
                onChange={(e) => setInvestAmount(e.target.value)}
                className="w-full bg-transparent text-base font-mono font-bold tabular-nums text-[#EAECEF] placeholder-[#848E9C] outline-none"
              />
              <button
                type="button"
                onClick={handleSetMax}
                className="px-3.5 py-1.5 rounded-lg bg-[#EAECEF] hover:bg-white text-[#0B0E11] font-bold text-xs shrink-0 transition-colors cursor-pointer"
              >
                Max
              </button>
            </div>
            {!isPreview && highestPreviousPrincipal > 0 && (
              <div
                className={`mt-1.5 text-[11px] flex items-center justify-between gap-2 ${
                  isBelowReinvestmentFloor ? 'text-[#F6465D] font-semibold' : 'text-[#848E9C]'
                }`}
              >
                <span>
                  Equal-or-Higher Rule: Next investment must be{' '}
                  <strong className="font-mono text-[#F0B90B]">
                    ≥ {minRequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                  </strong>{' '}
                  (previous highest: {highestPreviousPrincipal.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT)
                </span>
              </div>
            )}
          </div>

          {/* Duration Selector Row: 56 Days, 28 Days, 14 Days, 7 Days */}
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-[#EAECEF] mb-2">
              <span>Duration</span>
              <span className="text-[11px] font-mono text-[#0ECB81]">
                +{effectiveRoiPct}% Fixed Yield
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {CYCLE_ORDER.map((cycle) => {
                const plan = FIXED_INVESTMENT_PLANS.find((p) => p.cycleDays === cycle);
                const selected = selectedCycle === cycle;
                const unlocked = isPreview
                  ? cycle === 56 || cycle === 28
                  : isCycleUnlockedForUser(cycle, fixedInvestments);
                return (
                  <button
                    key={cycle}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => unlocked && setSelectedCycle(cycle)}
                    title={
                      unlocked
                        ? `Select ${cycle}-day cycle`
                        : cycle === 14
                        ? 'Locked: Complete 56 Days or 28 Days first to unlock 14 Days'
                        : 'Locked: Complete 14 Days first to unlock 7 Days'
                    }
                    className={`py-2.5 px-1.5 rounded-full border text-center transition-all whitespace-nowrap relative ${
                      !unlocked
                        ? 'border-[#2B3139] bg-[#0B0E11]/40 text-[#474D57] opacity-60 cursor-not-allowed'
                        : selected
                        ? 'border-[#0ECB81] bg-[#0ECB81]/15 text-[#EAECEF] shadow-[0_0_0_1px_rgba(14,203,129,0.35)] cursor-pointer'
                        : 'border-[#363C45] bg-[#0B0E11]/60 text-[#848E9C] hover:border-[#848E9C] hover:text-[#EAECEF] cursor-pointer'
                    }`}
                  >
                    <div className="text-xs font-bold leading-tight inline-flex items-center justify-center gap-1">
                      {!unlocked && <Lock className="w-3 h-3 shrink-0" />}
                      <span>{formatCycleDurationLabel(cycle, 'button')}</span>
                    </div>
                    <div
                      className={`text-[10px] font-mono font-semibold mt-0.5 ${
                        !unlocked ? 'text-[#474D57]' : selected ? 'text-[#0ECB81]' : 'text-[#848E9C]'
                      }`}
                    >
                      {unlocked ? `+${plan?.roiPct ?? 0}%` : 'Locked'}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="mt-2 px-3 py-2 rounded-lg bg-[#0B0E11]/80 border border-[#2B3139] text-[11px] text-[#848E9C] flex flex-wrap items-center justify-between gap-2">
              <span>
                Progression: <strong className="text-[#0ECB81]">56D &amp; 28D Open</strong> →{' '}
                <strong className={cycleUnlock.unlocked14 && !isPreview ? 'text-[#0ECB81]' : 'text-[#F0B90B]'}>
                  14D {cycleUnlock.unlocked14 && !isPreview ? 'Unlocked' : '(After 56D/28D)'}
                </strong>{' '}
                →{' '}
                <strong className={cycleUnlock.unlocked7 && !isPreview ? 'text-[#0ECB81]' : 'text-[#F0B90B]'}>
                  7D {cycleUnlock.unlocked7 && !isPreview ? 'Unlocked' : '(After 14D)'}
                </strong>
              </span>
            </div>
          </div>

          {/* Settlement Token (USDT BEP20 Only) */}
          <div className="p-3.5 rounded-xl bg-[#0B0E11]/70 border border-[#2B3139] flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-[#EAECEF]">Settlement Token &amp; Mode</div>
              <div className="text-[11px] text-[#848E9C]">BNB Smart Chain (BEP20 Only)</div>
            </div>
            <span className="px-4 py-1.5 rounded-full border border-[#0ECB81] bg-[#0ECB81]/15 text-xs font-mono font-bold text-[#0ECB81]">
              USDT · BEP20
            </span>
          </div>

          {/* Selected Cycle Return Summary Line */}
          <div className="pt-2 border-t border-[#2B3139] space-y-2">
            <div className="flex items-center justify-between text-sm font-bold font-mono tabular-nums">
              <span className="text-[#EAECEF]">
                {formatCycleDurationLabel(selectedCycle, 'full')} (+{effectiveRoiPct}%)
              </span>
              <span className="text-[#0ECB81]">
                {amountNum > 0 ? `${estNetReturn.toFixed(2)} USDT` : '- USDT'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#848E9C]">
              <span>
                Gross: {amountNum > 0 ? estGrossReturn.toFixed(2) : '0.00'} USDT
                {adminConfig.adminDeductionEnabled
                  ? ` · Admin ${deductionPct}% (-${estAdminFee.toFixed(2)})`
                  : ''}
              </span>
              <span>Matures {maturityDateLabel}</span>
            </div>
          </div>

          {/* Primary CTA: Invest */}
          <button
            type="submit"
            disabled={
              submitting ||
              (!isPreview && !isCycleUnlockedForUser(selectedCycle, fixedInvestments)) ||
              isBelowReinvestmentFloor
            }
            className="w-full h-12 rounded-full bg-gradient-to-r from-[#0ECB81] via-[#34D399] to-[#A7F3D0] hover:brightness-105 disabled:opacity-50 text-[#0B0E11] font-extrabold text-base tracking-tight transition-all shadow-lg shadow-[#0ECB81]/15 cursor-pointer"
          >
            {submitting
              ? 'Investing...'
              : isBelowReinvestmentFloor
              ? `Minimum ${minRequiredUsdt.toLocaleString()} USDT Required`
              : !isPreview && !hasActiveYieldPlan && pendingCommUsdt > 0
              ? `Reinvest & Release +${pendingCommUsdt.toFixed(2)} USDT Pending`
              : 'Invest'}
          </button>

          <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139] text-[11px] space-y-1">
            <div className="text-[#848E9C] flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-[#0ECB81]" />
                <span>Auto-Return Target: <strong className="text-[#EAECEF]">{kycPayoutLabel}</strong></span>
              </span>
              {!isPreview && !kycPayoutWallet && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('kyc')}
                  className="text-[#F0B90B] hover:underline font-semibold cursor-pointer"
                >
                  Set in KYC →
                </button>
              )}
            </div>
            <div className="font-mono text-[#EAECEF] break-all">{initiatorWalletAddress}</div>
          </div>
        </form>
      </section>

      {/* EXPANDED FULL-WIDTH SMART YIELD RETURNS AUTO-RETURN LEDGER & 56-DAY CYCLE REPORT */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0ECB81]" />
              <h2 className="text-lg sm:text-xl font-extrabold text-[#EAECEF]">
                Smart Yield Returns Auto-Return Ledger — Continuous Lifetime Contract History
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#848E9C]">
              Live return run countdown showing exact Maturity Date, Days, Hours, Minutes, and Seconds. Only individual package timelines expire — your Trade Engine UID, referral lineage, and complete investment history remain permanent and continuous so you can invest in any next duration (56D, 28D, 14D, or 7D).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLedgerFilter('56D')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                ledgerFilter === '56D'
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              56-Day Cycle Report ({fixedInvestments.filter((f) => f.cycleDays === 56).length})
            </button>
            <button
              type="button"
              onClick={() => setLedgerFilter('ALL')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                ledgerFilter === 'ALL'
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              All Yield Cycles ({fixedInvestments.length})
            </button>
          </div>
        </div>

        {isPreview || fixedInvestments.length === 0 ? (
          <div className="p-8 text-sm text-[#848E9C] text-center space-y-2">
            <div>
              {isPreview
                ? 'Sign in or register to view live 56-Day Smart Yield Returns countdowns (Date, Days, Hours, Minutes, Seconds) and deposit ledger entries.'
                : 'No Smart Yield Returns deposits recorded yet. Use the Trade Engine Yield Plan panel above to deposit USDT.'}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[#0B0E11]/70 text-[#848E9C] border-b border-[#2B3139] text-xs">
                <tr>
                  <th className="text-left px-5 py-4 font-medium">Ledger ID & Wallet</th>
                  <th className="text-left px-4 py-4 font-medium">User & Referral UID</th>
                  <th className="text-center px-3 py-4 font-medium">Cycle Plan</th>
                  <th className="text-right px-4 py-4 font-medium">Deposited USDT</th>
                  <th className="text-right px-4 py-4 font-medium">Net Auto-Return</th>
                  <th className="text-left px-4 py-4 font-medium">Deposit Date & Maturity Date</th>
                  <th className="text-left px-4 py-4 font-medium">Live Return Run Countdown</th>
                  <th className="text-right px-5 py-4 font-medium">Settlement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
                {(ledgerFilter === '56D'
                  ? fixedInvestments.filter((f) => f.cycleDays === 56)
                  : fixedInvestments
                ).map((ord) => {
                  const isSettled = ord.status === 'SETTLED';
                  const cd = formatCountdown(ord.maturesAt, nowMs);
                  return (
                    <tr key={ord.id} className="hover:bg-[#2B3139]/25">
                      <td className="px-5 py-4">
                        <div className="font-bold text-[#F0B90B]">{ord.contractNumber}</div>
                        <div className="text-[11px] text-[#848E9C] truncate max-w-[175px]">
                          {ord.initiatorWalletAddress}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-sans">
                        <div className="font-bold text-[#EAECEF]">
                          {user?.fullName || 'Trade Engine User'}
                        </div>
                        <div className="text-xs font-mono text-[#0ECB81]">
                          UID: {userReferralUid}
                        </div>
                      </td>
                      <td className="px-3 py-4 text-center font-bold text-[#EAECEF]">
                        {formatCycleDurationLabel(ord.cycleDays, 'full')} (+{ord.roiPct}%)
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-[#EAECEF]">
                        {ord.principalUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-4 py-4 text-right font-extrabold text-[#0ECB81]">
                        {ord.netReturnUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-4 py-4 text-xs">
                        <div className="text-[#848E9C]">
                          Deposit: {formatDateTime(ord.startedAt)}
                        </div>
                        <div className="text-[#EAECEF] font-semibold mt-0.5">
                          Maturity: {formatDateTime(ord.maturesAt)}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        {isSettled ? (
                          <span className="text-xs font-bold text-[#0ECB81]">
                            RETURNED ({formatDateTime(ord.settledAt || ord.maturesAt)})
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="text-sm sm:text-base font-extrabold text-[#F0B90B] tracking-tight">
                              {cd.days}d : {cd.hours}h : {cd.minutes}m : {cd.seconds}s
                            </div>
                            <div className="text-[11px] text-[#848E9C] flex items-center gap-1">
                              <Clock className="w-3 h-3 text-[#0ECB81]" />
                              <span>
                                {cd.matured ? 'Cycle Matured — Auto-Return Ready' : `Ends ${formatDateTime(ord.maturesAt)}`}
                              </span>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {isSettled ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0ECB81]">
                            <CheckCircle2 className="w-4 h-4" /> Settled
                          </span>
                        ) : cd.matured && onSettle ? (
                          <button
                            type="button"
                            disabled={busyId === ord.id}
                            onClick={() => handleSettleOrder(ord.id, false)}
                            className="px-3.5 py-2 rounded-lg bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] text-xs font-bold whitespace-nowrap transition-colors"
                          >
                            {busyId === ord.id ? 'Returning...' : 'Settle Matured Return'}
                          </button>
                        ) : isSuperAdminUser && onSettle ? (
                          <button
                            type="button"
                            disabled={busyId === ord.id}
                            onClick={() => handleSettleOrder(ord.id, true)}
                            className="px-3.5 py-2 rounded-lg bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 text-[#F0B90B] text-xs font-bold whitespace-nowrap transition-colors"
                          >
                            {busyId === ord.id ? 'Returning...' : 'Admin Force Return'}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#848E9C]">
                            <Lock className="w-3.5 h-3.5" /> Auto-Return Locked
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Header Banner */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#F0B90B] font-semibold">
            <span>Trade Engine Fixed Yield & Network Blueprint</span>
            <span className="text-[#474D57]">·</span>
            <span className="text-[#848E9C] font-normal">
              Smart Yield Returns Auto-Return · 12-Level ROI-on-ROI · 10 Achievement Ranks
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#EAECEF] text-balance">
            Fixed Yield Rank Plan & Smart Yield Returns
          </h2>
          <p className="text-sm text-[#848E9C] leading-relaxed">
            Commit a minimum of 10 USDT across 56-day (54%), 28-day (24%), 14-day (10%), or 7-day (4%) Smart Yield Returns cycles. Principal and fixed returns automatically route back to the initiator’s USDT wallet address upon expiry.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-[#848E9C] pt-1">
            <span>
              Admin Deduction:{' '}
              <strong className="text-[#EAECEF]">
                {adminConfig.adminDeductionEnabled ? `${adminConfig.adminDeductionPct}% Active` : 'Disabled (0%)'}
              </strong>
            </span>
            <span>·</span>
            <span>
              Leg Matching:{' '}
              <strong className="text-[#EAECEF]">
                {adminConfig.equalOrHigherMatching ? 'Equal or Higher' : 'Strictly Greater'}
              </strong>
            </span>
            <span>·</span>
            <span>
              Updated: <strong className="text-[#EAECEF]">{formatDateTime(adminConfig.planUpdatedAt)}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {!isPreview && (
            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl px-4 py-2.5 text-right font-mono tabular-nums">
              <div className="text-[11px] text-[#848E9C]">Available USDT Balance</div>
              <div className="text-base font-bold text-[#0ECB81]">{usdtFree.toFixed(2)} USDT</div>
            </div>
          )}
          <button
            type="button"
            disabled={syncingPlan}
            onClick={handleSyncAndRefreshPlan}
            className="h-11 px-5 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${syncingPlan ? 'animate-spin' : ''}`} />
            <span>{isPreview ? 'Activate Fixed Yield Plan' : syncingPlan ? 'Updating Plan...' : 'Update Business Plan'}</span>
          </button>
        </div>
      </section>

      {/* Summary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Fixed Return Range</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#0ECB81] mt-1">
            4% – 54% ROI
          </div>
          <div className="text-[11px] text-[#848E9C] mt-1">56D · 28D · 14D · 7D cycles · Min 10 USDT</div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Unlocked ROI-on-ROI Levels</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#F0B90B] mt-1">
            {isPreview ? 'Up to 12 Levels' : `${unlockedLevels} / 12 Open`}
          </div>
          <div className="text-[11px] text-[#848E9C] mt-1 font-mono tabular-nums">
            {effectiveDirectRefs} Direct Refs · {networkStats.selfInvestmentUsdt.toFixed(0)} USDT Vol
          </div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Active Smart Yield Returns</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#EAECEF] mt-1">
            {isPreview ? 'Auto-Settled' : `${activePositionsCount} Active`}
          </div>
          <div className="text-[11px] text-[#848E9C] mt-1 font-mono tabular-nums">
            {totalInvestedPrincipal.toFixed(2)} USDT Total Committed
          </div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 flex flex-col justify-between gap-2">
          <div>
            <div className="text-xs text-[#848E9C]">Rank Leg Matching (Strong / Weak)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#EAECEF] mt-1">
              ${effectiveStrongLegUsdt.toLocaleString()} / ${effectiveWeakerLegUsdt.toLocaleString()}
            </div>
          </div>
          <div className="text-[11px] text-[#848E9C]">
            Min {adminConfig.minSelfInvestmentForRankUsdt} USDT self investment
          </div>
        </div>
      </section>

      {/* Segmented Workspace Tabs */}
      <nav className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-[#2B3139]">
        {[
          { id: 'cycles' as PlanTab, label: 'Fixed Return Cycles (56D · 28D · 14D · 7D)', icon: TrendingUp },
          { id: 'commissions' as PlanTab, label: '12-Level Commission (ROI on ROI)', icon: Users },
          { id: 'ranks' as PlanTab, label: 'Rank Rewards (Silver – Elite Supreme)', icon: Crown },
          ...(!isPreview && isSuperAdminUser
            ? [{ id: 'admin' as PlanTab, label: 'Admin Options & Deduction', icon: Settings2 }]
            : []),
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-[#F0B90B] text-[#F0B90B] bg-[#181A20]'
                  : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* TAB 1: FIXED RETURN CYCLES OVERVIEW CARDS */}
      {activeTab === 'cycles' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {FIXED_INVESTMENT_PLANS.map((plan) => {
            const selected = selectedCycle === plan.cycleDays;
            const unlocked = isPreview
              ? plan.cycleDays === 56 || plan.cycleDays === 28
              : isCycleUnlockedForUser(plan.cycleDays, fixedInvestments);
            return (
              <button
                key={plan.cycleDays}
                type="button"
                disabled={!unlocked}
                onClick={() => unlocked && setSelectedCycle(plan.cycleDays)}
                className={`text-left bg-[#181A20] border rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                  !unlocked
                    ? 'border-[#2B3139] opacity-60 cursor-not-allowed'
                    : selected
                    ? 'border-[#0ECB81] bg-[#181A20] cursor-pointer'
                    : 'border-[#2B3139] hover:border-[#474D57] cursor-pointer'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F0B90B] inline-flex items-center gap-1">
                      {!unlocked && <Lock className="w-3.5 h-3.5" />}
                      {formatCycleDurationLabel(plan.cycleDays, 'full')} Cycle
                    </span>
                    <span className="text-xs font-mono text-[#848E9C]">
                      Min {plan.minInvestmentUsdt} USDT
                    </span>
                  </div>

                  <div>
                    <div className="text-3xl font-extrabold font-mono tabular-nums text-[#0ECB81]">
                      +{plan.roiPct + plan.bonusPct}%
                    </div>
                    <div className="text-xs text-[#848E9C] mt-0.5 font-mono tabular-nums">
                      Total Return: {plan.totalReturnPct}% ({plan.exampleInvestmentUsdt} → {plan.exampleReturnUsdt} USDT)
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-[#EAECEF]">{plan.title}</h3>
                  <p className="text-xs text-[#848E9C] leading-relaxed">{plan.summary}</p>
                </div>

                <div className="pt-3 border-t border-[#2B3139] space-y-1.5 w-full">
                  <div className="text-[11px] font-mono text-[#EAECEF]">{plan.exampleText}</div>
                  <div className={`text-[11px] font-semibold flex items-center justify-between ${unlocked ? 'text-[#0ECB81]' : 'text-[#F0B90B]'}`}>
                    <span>
                      {!unlocked
                        ? plan.cycleDays === 14
                          ? 'Complete 56D or 28D Cycle to Unlock'
                          : 'Complete 14D Cycle to Unlock'
                        : selected
                        ? 'Selected in Trade Engine Yield Plan'
                        : 'Select in Trade Engine Yield Plan'}
                    </span>
                    {unlocked ? <ArrowUpRight className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* TAB 2: 12-LEVEL COMMISSION (INSTANT ROI ON ROI) */}
      {activeTab === 'commissions' && (
        <div className="space-y-6">
          {/* Instant Tier Overview */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {LEVEL_UNLOCK_MILESTONES.map((m) => (
              <div
                key={m.tier}
                className="bg-[#181A20] border border-[#0ECB81]/50 rounded-2xl p-5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#F0B90B]">{m.tier}</span>
                  <span className="text-xs font-semibold text-[#0ECB81] inline-flex items-center gap-1">
                    <Unlock className="w-3.5 h-3.5" /> Instant Active
                  </span>
                </div>
                <div className="text-lg font-extrabold font-mono tabular-nums text-[#EAECEF]">
                  Credited Immediately on Deposit
                </div>
                <p className="text-xs text-[#848E9C] leading-relaxed">{m.description}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* 12-Level Schedule Table */}
            <div className="lg:col-span-8 bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#EAECEF]">
                    Instant 12-Level Sharing Rewards (ROI on ROI)
                  </h3>
                  <p className="text-xs text-[#848E9C]">
                    {isPreview
                      ? 'Every partner referral investment immediately distributes 12-level ROI-on-ROI rewards across 56D, 28D, 14D, and 7D timeframes.'
                      : `Showing Your ID (${userReferralUid}) and downline Member IDs across Levels 1–12. Rewards credit INSTANTLY upon deposit.`}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-[#F0B90B]">
                  50% Total Instant 12-Level Distribution
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#0B0E11]/50 text-[#848E9C] border-b border-[#2B3139]">
                    <tr>
                      <th className="text-left px-5 py-3 font-medium">Level</th>
                      <th className="text-right px-4 py-3 font-medium">ROI-on-ROI Share</th>
                      <th className="text-right px-4 py-3 font-medium">Payout Timing</th>
                      {!isPreview && (
                        <th className="text-left px-4 py-3 font-medium">Downline IDs</th>
                      )}
                      <th className="text-right px-4 py-3 font-medium">Net Payout (Sim)</th>
                      <th className="text-right px-5 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                    {LEVEL_COMMISSION_RULES.map((rule) => {
                      const lvlMembers = downlineByLevel.get(rule.level) || [];
                      const estLvlPayout = (simPartnerRoiUsdt * rule.commissionPct) / 100;
                      const netLvlPayout =
                        estLvlPayout *
                        (1 - (adminConfig.adminDeductionEnabled ? adminConfig.adminDeductionPct : 0) / 100);
                      return (
                        <tr key={rule.level} className="hover:bg-[#2B3139]/25">
                          <td className="px-5 py-3 font-bold text-[#EAECEF]">
                            Level {rule.level}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-[#F0B90B]">
                            {rule.commissionPct}%
                          </td>
                          <td className="px-4 py-3 text-right text-[#0ECB81] font-sans font-semibold">
                            Instant on Investment
                          </td>
                          {!isPreview && (
                            <td className="px-4 py-3">
                              {lvlMembers.length === 0 ? (
                                <span className="text-[#848E9C] font-sans">—</span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {lvlMembers.map((m) => (
                                    <span
                                      key={m.userId}
                                      title={`${m.fullName} (${m.uid}) · ${m.selfInvestmentUsdt.toFixed(2)} USDT`}
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                        m.legType === 'STRONGER_LEG'
                                          ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                                          : 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#F0B90B]'
                                      }`}
                                    >
                                      {m.uid}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right text-[#0ECB81] font-semibold">
                            +{netLvlPayout.toFixed(2)} USDT
                          </td>
                          <td className="px-5 py-3 text-right">
                            <span className="font-bold text-[#0ECB81]">
                              INSTANT OPEN
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Interactive ROI-on-ROI Calculator */}
            <div className="lg:col-span-4 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4 h-fit">
              <div className="flex items-center gap-2">
                <Calculator className="w-5 h-5 text-[#F0B90B]" />
                <h3 className="text-base font-bold text-[#EAECEF]">ROI-on-ROI Calculator</h3>
              </div>
              <p className="text-xs text-[#848E9C]">
                Estimate your sharing commission when a partner at any level invests in a Smart Yield Returns cycle.
              </p>

              <div>
                <label className="block text-xs text-[#848E9C] mb-1.5">
                  Downline Partner Investment (USDT)
                </label>
                <input
                  type="number"
                  min={10}
                  value={simDownlineInvestment}
                  onChange={(e) => setSimDownlineInvestment(e.target.value)}
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-[#848E9C] mb-1.5">Partner Cycle Duration</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {CYCLE_ORDER.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSimCycleDays(d)}
                      className={`h-9 rounded-lg text-xs font-mono font-bold transition-colors ${
                        simCycleDays === d
                          ? 'bg-[#F0B90B] text-[#0B0E11]'
                          : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF]'
                      }`}
                    >
                      {d}D
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-[#2B3139] space-y-2 text-xs font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Partner Gross Yield</span>
                  <span className="text-[#EAECEF]">{simPartnerRoiUsdt.toFixed(2)} USDT</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">L1 Commission (20%)</span>
                  <span className="text-[#0ECB81]">+{((simPartnerRoiUsdt * 20) / 100).toFixed(2)} USDT</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">L2 Commission (10%)</span>
                  <span className="text-[#0ECB81]">+{((simPartnerRoiUsdt * 10) / 100).toFixed(2)} USDT</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">L3 Commission (6%)</span>
                  <span className="text-[#0ECB81]">+{((simPartnerRoiUsdt * 6) / 100).toFixed(2)} USDT</span>
                </div>
                <div className="flex justify-between font-bold pt-2 border-t border-[#2B3139]">
                  <span className="text-[#EAECEF]">Total 12-Level Pool (50%)</span>
                  <span className="text-[#F0B90B]">+{(simPartnerRoiUsdt * 0.5).toFixed(2)} USDT</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RANK REWARDS */}
      {activeTab === 'ranks' && (
        <div className="space-y-5">
          {/* Qualification Summary Bar */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#EAECEF]">
                Binary Matching Rank Rewards (Fresh Leg Volume · Strong &amp; Weaker Leg)
              </h3>
              <p className="text-xs text-[#848E9C]">
                Requires min <strong className="text-[#EAECEF] font-mono">{adminConfig.minSelfInvestmentForRankUsdt} USDT</strong> self investment. Withdrawing matured funds subtracts from active volume. Previously claimed rank volumes are consumed so advancing ranks require <strong className="text-[#F0B90B]">fresh leg business volume</strong>, and claimed ranks cannot be re-achieved.
                {adminConfig.adminDeductionEnabled &&
                  ` (${adminConfig.adminDeductionPct}% Admin Deduction applies)`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums shrink-0">
              <div>
                <div className="text-[#848E9C]">Self Investment</div>
                <div
                  className={`font-bold ${
                    networkStats.selfInvestmentUsdt >= adminConfig.minSelfInvestmentForRankUsdt
                      ? 'text-[#0ECB81]'
                      : 'text-[#F6465D]'
                  }`}
                >
                  {networkStats.selfInvestmentUsdt.toFixed(2)} / {adminConfig.minSelfInvestmentForRankUsdt} USDT
                </div>
              </div>
              <div>
                <div className="text-[#848E9C]">Fresh Strong / Weak</div>
                <div className="font-bold text-[#0ECB81]">
                  ${freshVolumes.freshStrongLegUsdt.toLocaleString()} / ${freshVolumes.freshWeakerLegUsdt.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[#848E9C]">Total (Consumed ${freshVolumes.consumedVolumeUsdt.toLocaleString()})</div>
                <div className="font-bold text-[#F0B90B]">
                  ${effectiveStrongLegUsdt.toLocaleString()} / ${effectiveWeakerLegUsdt.toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          {/* 10 Rank Reward Matrix */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11]/50 text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-5 py-3.5 font-medium">Rank</th>
                    <th className="text-left px-4 py-3.5 font-medium">Stronger Leg ({adminConfig.equalOrHigherMatching ? '≥' : '>'})</th>
                    <th className="text-left px-4 py-3.5 font-medium">Weaker Leg ({adminConfig.equalOrHigherMatching ? '≥' : '>'})</th>
                    <th className="text-right px-4 py-3.5 font-medium">Instant Reward</th>
                    <th className="text-right px-4 py-3.5 font-medium">Recurring / Turnover Share</th>
                    <th className="text-right px-4 py-3.5 font-medium">Net After Admin ({deductionPct}%)</th>
                    <th className="text-right px-5 py-3.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60">
                  {RANK_REWARD_TIERS.map((tier) => {
                    const instantGross =
                      tier.id === 'silver' ? adminConfig.silverInstantUsdt : tier.instantRewardUsdt;
                    const weeklyGross =
                      tier.id === 'silver' ? adminConfig.silverWeeklyUsdt : tier.weeklyRewardUsdt;
                    const weeks =
                      tier.id === 'silver' ? adminConfig.silverWeeks : tier.weeklyDurationWeeks;

                    const netInstant = instantGross * (1 - deductionPct / 100);
                    const claimed = networkStats.claimedRankIds.includes(tier.id);
                    const qualified = isPreview
                      ? false
                      : isRankQualified(tier, {
                          selfInvestmentUsdt: networkStats.selfInvestmentUsdt,
                          strongLegVolumeUsdt: effectiveStrongLegUsdt,
                          weakerLegVolumeUsdt: effectiveWeakerLegUsdt,
                          strongLegAchievers: networkStats.strongLegAchievers,
                          weakerLegAchievers: networkStats.weakerLegAchievers,
                          admin: adminConfig,
                          claimedRankIds: networkStats.claimedRankIds,
                          rankConsumedVolumeUsdt: networkStats.rankConsumedVolumeUsdt,
                        });
                    const silverDisabled =
                      tier.id === 'silver' && !adminConfig.silverRankAdminOptionEnabled;

                    return (
                      <tr key={tier.id} className="hover:bg-[#2B3139]/25">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-[#EAECEF] flex items-center gap-2">
                            <Award className="w-4 h-4 text-[#F0B90B] shrink-0" />
                            <span>{tier.name}</span>
                          </div>
                          {tier.adminControlled && (
                            <div className="text-[10px] text-[#F0B90B] mt-0.5">
                              Admin Configurable Option
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[#EAECEF]">{tier.strongLegLabel}</td>
                        <td className="px-4 py-3.5 font-mono text-[#EAECEF]">{tier.weakerLegLabel}</td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums font-bold text-[#0ECB81]">
                          ${instantGross.toLocaleString()}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#EAECEF]">
                          {tier.dailyUnlimitedUsdt
                            ? `$${tier.dailyUnlimitedUsdt.toLocaleString()} / Day Unlimited + ${tier.companyTurnoverSharePct}% Turnover`
                            : `$${weeklyGross.toLocaleString()} × ${weeks} Weeks`}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#F0B90B] font-semibold">
                          ${netInstant.toLocaleString(undefined, { maximumFractionDigits: 2 })} Instant
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {isPreview ? (
                            <button
                              type="button"
                              onClick={() => onRequireAuth?.()}
                              className="px-3 py-1.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-xs font-semibold text-[#F0B90B]"
                            >
                              Join Plan
                            </button>
                          ) : claimed ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0ECB81]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Claimed
                            </span>
                          ) : silverDisabled ? (
                            <span className="text-xs text-[#848E9C]">Paused by Admin</span>
                          ) : qualified ? (
                            <button
                              type="button"
                              disabled={!hasActiveYieldPlan || busyId === tier.id}
                              title={
                                !hasActiveYieldPlan
                                  ? 'Active Smart Yield Returns investment required to claim Rank Income.'
                                  : undefined
                              }
                              onClick={() => handleClaimRank(tier.id, tier.name)}
                              className={`px-3.5 py-1.5 rounded-lg font-bold text-xs whitespace-nowrap ${
                                !hasActiveYieldPlan
                                  ? 'bg-[#2B3139] text-[#848E9C] cursor-not-allowed'
                                  : 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] cursor-pointer'
                              }`}
                            >
                              {!hasActiveYieldPlan
                                ? 'Reinvest to Claim'
                                : busyId === tier.id
                                ? 'Claiming...'
                                : 'Claim Instant'}
                            </button>
                          ) : (
                            <span className="text-xs text-[#848E9C]">In Progress</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ADMIN OPTIONS */}
      {activeTab === 'admin' && !isPreview && isSuperAdminUser && (
        <form onSubmit={handleSaveAdmin} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Global Admin Deduction & Silver Rank Control */}
          <div className="lg:col-span-6 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-5">
            <div>
              <h3 className="text-base font-bold text-[#EAECEF]">
                Admin Options: Silver Rank & 10% Deduction
              </h3>
              <p className="text-xs text-[#848E9C] mt-0.5">
                Configure Silver Rank payouts, global 10% Admin Deduction, and Equal-or-Higher leg matching.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#EAECEF]">
                    Admin Deduction Option (10%)
                  </div>
                  <div className="text-xs text-[#848E9C]">
                    Apply {adminDraft.adminDeductionPct}% deduction on Smart Yield Returns profits and rank payouts.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={adminDraft.adminDeductionEnabled}
                  onChange={(e) =>
                    setAdminDraft({ ...adminDraft, adminDeductionEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#F0B90B]"
                />
              </label>

              <div>
                <label className="block text-xs text-[#848E9C] mb-1.5">
                  Admin Deduction Rate (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={adminDraft.adminDeductionPct}
                  onChange={(e) =>
                    setAdminDraft({ ...adminDraft, adminDeductionPct: Number(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                />
              </div>

              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#EAECEF]">
                    Equal or Higher Leg Matching
                  </div>
                  <div className="text-xs text-[#848E9C]">
                    Require Strong Leg and Weaker Leg to be equal to or higher than rank target.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={adminDraft.equalOrHigherMatching}
                  onChange={(e) =>
                    setAdminDraft({ ...adminDraft, equalOrHigherMatching: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#F0B90B]"
                />
              </label>
            </div>

            <div className="pt-4 border-t border-[#2B3139] space-y-3">
              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#F0B90B]">
                    Silver Rank Admin Option ($5K Strong / $5K Weaker)
                  </div>
                  <div className="text-xs text-[#848E9C]">
                    Enable and customize $100 Instant + $25 × 10 Weeks Silver payout.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={adminDraft.silverRankAdminOptionEnabled}
                  onChange={(e) =>
                    setAdminDraft({
                      ...adminDraft,
                      silverRankAdminOptionEnabled: e.target.checked,
                    })
                  }
                  className="w-5 h-5 accent-[#F0B90B]"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Silver Instant ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={adminDraft.silverInstantUsdt}
                    onChange={(e) =>
                      setAdminDraft({ ...adminDraft, silverInstantUsdt: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Weekly ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={adminDraft.silverWeeklyUsdt}
                    onChange={(e) =>
                      setAdminDraft({ ...adminDraft, silverWeeklyUsdt: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Weeks</label>
                  <input
                    type="number"
                    min={1}
                    value={adminDraft.silverWeeks}
                    onChange={(e) =>
                      setAdminDraft({ ...adminDraft, silverWeeks: Number(e.target.value) || 10 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right: Network Volume & Achiever Qualification Controls */}
          <div className="lg:col-span-6 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#EAECEF]">
                  Team Leg Volume & Level Qualification Manager
                </h3>
                <p className="text-xs text-[#848E9C] mt-0.5">
                  Update referral counts, self business volume, and Strong/Weaker leg volumes to verify Level Unlocks (4 / 8 / 12) and Rank Rewards.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1.5">Direct Referrals</label>
                  <input
                    type="number"
                    min={0}
                    value={networkDraft.directReferrals}
                    onChange={(e) =>
                      setNetworkDraft({ ...networkDraft, directReferrals: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1.5">Self Investment Volume (USDT)</label>
                  <input
                    type="number"
                    min={0}
                    value={networkDraft.selfInvestmentUsdt}
                    onChange={(e) =>
                      setNetworkDraft({ ...networkDraft, selfInvestmentUsdt: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1.5">Strong Leg Volume ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={networkDraft.strongLegVolumeUsdt}
                    onChange={(e) =>
                      setNetworkDraft({ ...networkDraft, strongLegVolumeUsdt: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1.5">Weaker Leg Volume ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={networkDraft.weakerLegVolumeUsdt}
                    onChange={(e) =>
                      setNetworkDraft({ ...networkDraft, weakerLegVolumeUsdt: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-[#2B3139]">
                <div className="text-xs font-semibold text-[#EAECEF] mb-2">
                  Strong & Weaker Leg Rank Achievers (Emerald – Elite Supreme)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(['ruby', 'emerald', 'sapphire', 'titanium', 'crown'] as const).map((rankKey) => (
                    <div key={rankKey} className="bg-[#0B0E11] border border-[#2B3139] rounded-lg p-2.5 space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#F0B90B] capitalize">{rankKey}</div>
                      <input
                        type="number"
                        min={0}
                        aria-label={`Strong leg ${rankKey} achievers`}
                        value={networkDraft.strongLegAchievers[rankKey] || 0}
                        onChange={(e) =>
                          setNetworkDraft({
                            ...networkDraft,
                            strongLegAchievers: {
                              ...networkDraft.strongLegAchievers,
                              [rankKey]: Number(e.target.value) || 0,
                            },
                            weakerLegAchievers: {
                              ...networkDraft.weakerLegAchievers,
                              [rankKey]: Number(e.target.value) || 0,
                            },
                          })
                        }
                        className="w-full h-8 px-2 bg-[#181A20] border border-[#2B3139] rounded text-xs font-mono text-[#EAECEF] outline-none"
                      />
                      <div className="text-[10px] text-[#848E9C]">Each Leg</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-sm transition-colors"
            >
              {submitting ? 'Applying Admin Configuration...' : 'Save Admin Options & Update Plan'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
