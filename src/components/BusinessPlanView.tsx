import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  Lock,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  FAST_CYCLE_TEST_MODE,
  FIXED_INVESTMENT_PLANS,
  formatCycleDurationLabel,
  getCycleDurationMs,
  getHighestPreviousInvestmentUsdt,
  getMinRequiredSmartYieldUsdt,
  hasActiveSmartYieldPlan,
  isCycleUnlockedForUser,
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
  onClaimRank?: (rankId: string) => Promise<{
    netInstantUsdt?: number;
    txHash?: string;
    fromHotWallet?: string;
    explorerUrl?: string;
  } | void>;
  onClaimRankBonus?: (
    rankId: string,
    bonusType: 'WEEKLY' | 'DAILY'
  ) => Promise<{
    netBonusUsdt?: number;
    txHash?: string;
    fromHotWallet?: string;
    explorerUrl?: string;
    cycleIndex?: number;
  } | void>;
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
  onInvest,
  onSettle,
  onUpdateAdmin,
  onRequireAuth,
  onNavigate,
}) => {
  const isPreview = mode === 'preview';
  const isSuperAdminUser = Boolean(
    user && (user.role === 'SUPER_ADMIN' || user.tradeEngineUid === 'TE-ADMIN-0001')
  );
  const [selectedCycle, setSelectedCycle] = useState<InvestmentCycleDays>(56);
  const [investAmount, setInvestAmount] = useState('100');
  const [investConfirmOpen, setInvestConfirmOpen] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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

  useEffect(() => {
    if (!isPreview && !isCycleUnlockedForUser(selectedCycle, fixedInvestments)) {
      setSelectedCycle(56);
    }
  }, [isPreview, selectedCycle, fixedInvestments]);

  const usdtFree = wallets.find((w) => w.asset === 'USDT')?.free ?? 0;

  const kycPayoutWallet = kyc?.bep20WalletAddress || '';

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
    if (!Number.isFinite(amountNum) || amountNum < 10) {
      setFeedback({
        type: 'err',
        text: 'Minimum AI BOT investment amount is 10.00 USDT.',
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
    setFeedback(null);
    setInvestConfirmOpen(true);
  };

  const handleConfirmInvestToAiBot = async () => {
    if (!onInvest) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await onInvest(selectedCycle, amountNum, 'USDT');
      setInvestConfirmOpen(false);
      const releasedUsdt = res && typeof res === 'object' ? Number(res.releasedPendingCommissionsUsdt || 0) : 0;
      const releasedCount = res && typeof res === 'object' ? Number(res.releasedPendingCommissionsCount || 0) : 0;
      setFeedback({
        type: 'ok',
        text:
          releasedUsdt > 0
            ? `AI BOT locked ${amountNum.toFixed(2)} USDT in the ${selectedCycle}-Day Cycle (+${effectiveRoiPct}%). Your ID is now ACTIVE and +${releasedUsdt.toFixed(2)} USDT (${releasedCount} pending team commissions) has been automatically released to your USDT wallet!`
            : `AI BOT locked ${amountNum.toFixed(2)} USDT in the ${selectedCycle}-Day Cycle (+${effectiveRoiPct}%). Maturity payout will auto-return to ${initiatorWalletAddress.slice(0, 14)}...`,
      });
    } catch (err) {
      setInvestConfirmOpen(false);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to initiate AI BOT Smart Yield Returns cycle position.',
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
            <div className="rounded-lg sm:rounded-xl bg-[#F0B90B]/10 border border-[#F0B90B]/35 px-2.5 py-1.5 sm:p-3 space-y-0.5 sm:space-y-1">
              <div className="text-[11px] sm:text-xs font-bold text-[#F0B90B] leading-tight">
                <span className="sm:hidden">ID Inactive — Reinvest to Activate</span>
                <span className="hidden sm:inline">
                  ID Status: Inactive — Reinvest to Activate Team ROI, Rank Income &amp; Withdrawals
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-[#EAECEF]/90 leading-tight sm:leading-relaxed">
                {pendingCommUsdt > 0 ? (
                  <>
                    <span className="sm:hidden">
                      +{pendingCommUsdt.toFixed(2)} USDT pending. Invest ≥{' '}
                      {minRequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT to
                      release &amp; activate.
                    </span>
                    <span className="hidden sm:inline">
                      You have +{pendingCommUsdt.toFixed(2)} USDT in pending team commissions held on
                      your ID. Invest at least{' '}
                      {minRequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      below to become active and automatically release all pending commissions.
                    </span>
                  </>
                ) : (
                  <>
                    <span className="sm:hidden">
                      Invest min {minRequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })}{' '}
                      USDT for Team ROI, Rank Income &amp; withdrawals.
                    </span>
                    <span className="hidden sm:inline">
                      Start or renew a Smart Yield Returns plan (minimum{' '}
                      {minRequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT)
                      to activate your ID for team commissions, rank income, and withdrawals.
                    </span>
                  </>
                )}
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

          {/* Primary CTA: Invest to AI BOT */}
          <button
            type="submit"
            disabled={
              submitting ||
              (!isPreview && !isCycleUnlockedForUser(selectedCycle, fixedInvestments)) ||
              isBelowReinvestmentFloor
            }
            className="w-full h-12 rounded-full bg-gradient-to-r from-[#0ECB81] via-[#34D399] to-[#A7F3D0] hover:brightness-105 disabled:opacity-50 text-[#0B0E11] font-extrabold text-base tracking-tight transition-all shadow-lg shadow-[#0ECB81]/15 cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <Bot className="w-5 h-5" />
            <span>
              {submitting
                ? 'Investing to AI BOT...'
                : isBelowReinvestmentFloor
                ? `Minimum ${minRequiredUsdt.toLocaleString()} USDT Required`
                : !isPreview && !hasActiveYieldPlan && pendingCommUsdt > 0
                ? `Invest to AI BOT (+${pendingCommUsdt.toFixed(2)} USDT Pending Release)`
                : 'Invest to AI BOT'}
            </span>
          </button>
        </form>
      </section>

      {/* CONFIRMATION POP-UP SMALL TABLE FOR INVEST TO AI BOT */}
      {investConfirmOpen && (
        <div
          className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !submitting && setInvestConfirmOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Invest to AI BOT"
        >
          <div
            className="w-full max-w-md bg-[#181A20] border border-[#2B3139] rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#0B0E11] border-b border-[#2B3139] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#0ECB81]/15 border border-[#0ECB81]/40 flex items-center justify-center">
                  <Bot className="w-4 h-4 text-[#0ECB81]" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#EAECEF]">
                    Confirm Invest to AI BOT
                  </h3>
                  <p className="text-[11px] text-[#848E9C]">
                    Review your AI BOT Wealth Plan summary before confirming
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setInvestConfirmOpen(false)}
                className="w-7 h-7 rounded-lg bg-[#181A20] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF] flex items-center justify-center cursor-pointer"
                aria-label="Close confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="rounded-xl border border-[#2B3139] overflow-hidden bg-[#0B0E11]">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-[#2B3139]">
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">AI BOT Cycle Plan</td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-[#EAECEF]">
                        {formatCycleDurationLabel(selectedCycle, 'full')}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Asset Token</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#0ECB81]">
                        USDT (BEP20)
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Investment Amount</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-extrabold text-[#F0B90B]">
                        {amountNum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Fixed ROI Yield</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#0ECB81]">
                        +{effectiveRoiPct}% (+{estGrossProfit.toFixed(2)} USDT)
                      </td>
                    </tr>
                    {adminConfig.adminDeductionEnabled && (
                      <tr>
                        <td className="px-3.5 py-2.5 text-[#848E9C]">Admin Fee ({deductionPct}%)</td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-[#EAECEF]">
                          -{estAdminFee.toFixed(2)} USDT
                        </td>
                      </tr>
                    )}
                    <tr className="bg-[#0ECB81]/10">
                      <td className="px-3.5 py-2.5 font-bold text-[#EAECEF]">Net Auto-Return</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-extrabold text-[#0ECB81] text-sm">
                        {estNetReturn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Maturity Date</td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-[#EAECEF]">
                        {maturityDateLabel}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Auto-Payout Wallet</td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-[11px] text-[#EAECEF] truncate max-w-[180px]">
                        {initiatorWalletAddress}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {!hasActiveYieldPlan && pendingCommUsdt > 0 && (
                <div className="p-2.5 rounded-lg bg-[#0ECB81]/10 border border-[#0ECB81]/30 text-[11px] text-[#0ECB81]">
                  Confirming will also release <strong>+{pendingCommUsdt.toFixed(2)} USDT</strong> in pending team commissions immediately.
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setInvestConfirmOpen(false)}
                  className="flex-1 h-10 rounded-xl bg-[#0B0E11] border border-[#2B3139] hover:border-[#848E9C] text-xs font-bold text-[#EAECEF] cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmInvestToAiBot}
                  className="flex-[1.6] h-10 rounded-xl bg-[#0ECB81] hover:bg-[#34D399] text-[#0B0E11] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-lg shadow-[#0ECB81]/20"
                >
                  <Bot className="w-4 h-4" />
                  <span>{submitting ? 'Processing...' : 'Confirm Invest to AI BOT'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SMART YIELD RETURNS HISTORY (ORIGINAL DARK THEME) */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden shadow-xl">
        <div className="px-6 py-5 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#F0B90B]" />
            <h2 className="text-lg sm:text-xl font-extrabold text-[#EAECEF]">
              Smart Yield Returns History
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLedgerFilter('56D')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                ledgerFilter === '56D'
                  ? 'bg-[#F0B90B] text-[#0B0E11] shadow-sm'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              56-Day Cycle Report ({fixedInvestments.filter((f) => f.cycleDays === 56).length})
            </button>
            <button
              type="button"
              onClick={() => setLedgerFilter('ALL')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                ledgerFilter === 'ALL'
                  ? 'bg-[#F0B90B] text-[#0B0E11] shadow-sm'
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
                : 'No Smart Yield Returns deposits recorded yet. Use the Trade Engine Yield Plan panel above to invest to AI BOT.'}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139] text-xs">
                <tr>
                  <th className="text-left px-5 py-4 font-bold">Ledger ID &amp; Wallet</th>
                  <th className="text-left px-4 py-4 font-bold">User &amp; Referral UID</th>
                  <th className="text-center px-3 py-4 font-bold">Cycle Plan</th>
                  <th className="text-right px-4 py-4 font-bold">Deposited USDT</th>
                  <th className="text-right px-4 py-4 font-bold">Net Auto-Return</th>
                  <th className="text-left px-4 py-4 font-bold">Deposit Date &amp; Maturity Date</th>
                  <th className="text-left px-4 py-4 font-bold">Live Return Run Countdown</th>
                  <th className="text-right px-5 py-4 font-bold">Settlement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                {(ledgerFilter === '56D'
                  ? fixedInvestments.filter((f) => f.cycleDays === 56)
                  : fixedInvestments
                ).map((ord) => {
                  const isSettled = ord.status === 'SETTLED';
                  const cd = formatCountdown(ord.maturesAt, nowMs);
                  return (
                    <tr
                      key={ord.id}
                      className={
                        isSettled
                          ? 'opacity-80 hover:bg-[#2B3139]/20'
                          : 'hover:bg-[#2B3139]/25'
                      }
                    >
                      <td className="px-5 py-4">
                        <div className="font-extrabold text-[#EAECEF]">{ord.contractNumber}</div>
                        <div className="text-[11px] text-[#848E9C] truncate max-w-[175px]">
                          {ord.initiatorWalletAddress}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-sans">
                        <div className="font-bold text-[#EAECEF]">
                          {user?.fullName || 'Trade Engine User'}
                        </div>
                        <div className="text-xs font-mono font-bold text-[#F0B90B]">
                          UID: {userReferralUid}
                        </div>
                      </td>
                      <td className="px-3 py-4 text-center font-bold text-[#EAECEF]">
                        {formatCycleDurationLabel(ord.cycleDays, 'full')} (+{ord.roiPct}%)
                      </td>
                      <td className="px-4 py-4 text-right font-bold text-[#EAECEF]">
                        {ord.principalUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-4 py-4 text-right font-extrabold text-[#0ECB81]">
                        {ord.netReturnUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-4 py-4 text-xs">
                        <div className="text-[#848E9C]">
                          Deposit: {formatDateTime(ord.startedAt)}
                        </div>
                        <div className="text-[#EAECEF] font-bold mt-0.5">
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
                            <div className="text-[11px] text-[#848E9C] flex items-center gap-1 font-semibold">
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
                            className="px-3.5 py-2 rounded-lg bg-[#0ECB81] hover:bg-[#34D399] text-[#0B0E11] text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                          >
                            {busyId === ord.id ? 'Returning...' : 'Settle Matured Return'}
                          </button>
                        ) : isSuperAdminUser && onSettle ? (
                          <button
                            type="button"
                            disabled={busyId === ord.id}
                            onClick={() => handleSettleOrder(ord.id, true)}
                            className="px-3.5 py-2 rounded-lg bg-[#2B3139] hover:bg-[#363C45] border border-[#F0B90B]/40 text-[#F0B90B] text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                          >
                            {busyId === ord.id ? 'Returning...' : 'Admin Force Return'}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#848E9C]">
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

      {/* SUPER ADMIN OPTIONS (ONLY FOR SUPER ADMIN) */}
      {!isPreview && isSuperAdminUser && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-[#2B3139]">
            <div className="px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border-b-2 border-[#F0B90B] text-[#F0B90B] bg-[#181A20]">
              <Settings2 className="w-4 h-4" />
              <span>Admin Options &amp; Deduction</span>
            </div>
          </div>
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
        </div>
      )}
    </div>
  );
};
