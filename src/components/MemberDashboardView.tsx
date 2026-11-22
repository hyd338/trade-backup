import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpFromLine,
  ArrowUpRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Link2,
  Lock,
  TrendingUp,
  Unlock,
  Users,
  Wallet,
} from 'lucide-react';
import {
  FIXED_INVESTMENT_PLANS,
  LEVEL_COMMISSION_RULES,
  LEVEL_UNLOCK_MILESTONES,
  RANK_HOT_WALLET_ADDRESS,
  RANK_REWARD_TIERS,
  computeUnlockedLevels,
  formatCycleDurationLabel,
  getRankPeriodicBonusStatus,
  hasActiveSmartYieldPlan,
  isRankQualified,
} from '../data/businessPlan';
import { copyTextToClipboard } from '../utils/clipboard';
import type {
  AppRoute,
  BusinessPlanAdminConfig,
  FixedInvestmentOrder,
  MemberReferralTreeSnapshot,
  NetworkTreeStats,
  UserProfile,
  WalletAsset,
  WalletTransaction,
} from '../types/trading';
import { formatDateTime } from '../utils/format';

interface MemberDashboardViewProps {
  user: UserProfile;
  wallets: WalletAsset[];
  fixedInvestments: FixedInvestmentOrder[];
  walletTransactions: WalletTransaction[];
  networkStats: NetworkTreeStats;
  adminConfig: BusinessPlanAdminConfig;
  referralEarningsUsd: number;
  referralTree?: MemberReferralTreeSnapshot | null;
  referralTreeLoading?: boolean;
  referralTreeError?: string | null;
  onRefreshReferralTree?: () => void;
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
  onNavigate: (route: AppRoute) => void;
  onOpenAssets?: (mode: 'DEPOSIT' | 'WITHDRAW') => void;
}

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

export const MemberDashboardView: React.FC<MemberDashboardViewProps> = ({
  user,
  wallets,
  fixedInvestments,
  walletTransactions,
  networkStats,
  adminConfig,
  referralEarningsUsd,
  referralTree = null,
  referralTreeLoading = false,
  referralTreeError = null,
  onRefreshReferralTree,
  onClaimRank,
  onClaimRankBonus,
  onNavigate,
  onOpenAssets,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedKey, setCopiedKey] = useState<'uid' | 'link' | null>(null);
  const [rankBusyKey, setRankBusyKey] = useState<string | null>(null);
  const [rankFeedback, setRankFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const hasActiveYieldPlan = useMemo(
    () => hasActiveSmartYieldPlan(fixedInvestments, nowMs),
    [fixedInvestments, nowMs]
  );

  const formatCooldownShort = (ms: number) => {
    if (ms <= 0) return 'Ready';
    const d = Math.floor(ms / 86_400_000);
    const h = Math.floor((ms % 86_400_000) / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    if (d > 0) return `${d}d ${h}h`;
    return `${h}h ${m}m`;
  };

  const handleDashboardClaimInstant = async (rankId: string, rankName: string) => {
    if (!onClaimRank) {
      onNavigate('business_plan');
      return;
    }
    setRankBusyKey(`INSTANT:${rankId}`);
    setRankFeedback(null);
    try {
      const res = await onClaimRank(rankId);
      const txHash = res && typeof res === 'object' ? res.txHash : undefined;
      const netAmt = res && typeof res === 'object' ? res.netInstantUsdt : undefined;
      setRankFeedback({
        type: 'ok',
        text: txHash
          ? `${rankName} Instant Reward (${netAmt ? `$${netAmt.toFixed(2)} ` : ''}USDT) sent on-chain from Hot Wallet ${RANK_HOT_WALLET_ADDRESS}! Tx: ${txHash}`
          : `${rankName} Instant Reward claimed from Hot Wallet ${RANK_HOT_WALLET_ADDRESS}.`,
      });
    } catch (err) {
      setRankFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to claim instant rank reward.',
      });
    } finally {
      setRankBusyKey(null);
    }
  };

  const handleDashboardClaimBonus = async (
    rankId: string,
    rankName: string,
    bonusType: 'WEEKLY' | 'DAILY'
  ) => {
    if (!onClaimRankBonus) return;
    setRankBusyKey(`${bonusType}:${rankId}`);
    setRankFeedback(null);
    try {
      const res = await onClaimRankBonus(rankId, bonusType);
      const txHash = res && typeof res === 'object' ? res.txHash : undefined;
      const netAmt = res && typeof res === 'object' ? res.netBonusUsdt : undefined;
      setRankFeedback({
        type: 'ok',
        text: txHash
          ? `${rankName} ${bonusType === 'WEEKLY' ? 'Weekly' : 'Daily'} Bonus (${netAmt ? `$${netAmt.toFixed(2)} ` : ''}USDT) sent on-chain from Hot Wallet ${RANK_HOT_WALLET_ADDRESS}! Tx: ${txHash}`
          : `${rankName} ${bonusType === 'WEEKLY' ? 'Weekly' : 'Daily'} Bonus claimed from Hot Wallet ${RANK_HOT_WALLET_ADDRESS}.`,
      });
    } catch (err) {
      setRankFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to claim rank bonus from Hot Wallet.',
      });
    } finally {
      setRankBusyKey(null);
    }
  };

  const usdtFree = wallets.find((w) => w.asset === 'USDT')?.free ?? 0;

  const activeCycles = useMemo(
    () =>
      fixedInvestments
        .filter((f) => f.status === 'ACTIVE')
        .sort((a, b) => new Date(a.maturesAt).getTime() - new Date(b.maturesAt).getTime()),
    [fixedInvestments]
  );

  const settledCycles = useMemo(
    () => fixedInvestments.filter((f) => f.status === 'SETTLED'),
    [fixedInvestments]
  );

  const totalInvestedFromOrders = useMemo(
    () => fixedInvestments.reduce((sum, item) => sum + item.principalUsdt, 0),
    [fixedInvestments]
  );

  const totalInvestedUsdt = Math.max(totalInvestedFromOrders, networkStats.selfInvestmentUsdt || 0);
  const activePrincipalUsdt = useMemo(
    () => activeCycles.reduce((sum, item) => sum + item.principalUsdt, 0),
    [activeCycles]
  );
  const settledPrincipalUsdt = useMemo(
    () => settledCycles.reduce((sum, item) => sum + item.principalUsdt, 0),
    [settledCycles]
  );

  const runningCycleLabels = useMemo(() => {
    const counts = new Map<number, number>();
    for (const ord of activeCycles) {
      counts.set(ord.cycleDays, (counts.get(ord.cycleDays) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([days, count]) => (count > 1 ? `${days}-Day (×${count})` : `${days}-Day`));
  }, [activeCycles]);

  const nextMaturingCycle = activeCycles[0] || null;
  const nextCountdown = nextMaturingCycle
    ? formatCountdown(nextMaturingCycle.maturesAt, nowMs)
    : null;

  const withdrawals = useMemo(
    () => walletTransactions.filter((t) => t.action === 'WITHDRAW'),
    [walletTransactions]
  );

  const totalWithdrawnAmount = useMemo(
    () => withdrawals.reduce((sum, t) => sum + t.amount, 0),
    [withdrawals]
  );

  const latestWithdrawal = withdrawals[0] || null;

  const unlockedLevels = computeUnlockedLevels(
    networkStats.directReferrals,
    networkStats.selfInvestmentUsdt
  );

  const deductionPct = adminConfig.adminDeductionEnabled ? adminConfig.adminDeductionPct : 0;

  const referralLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/register?ref=${user.tradeEngineUid}`
      : `https://tradeengine.io/register?ref=${user.tradeEngineUid}`;

  const handleCopy = (type: 'uid' | 'link', text: string) => {
    void copyTextToClipboard(text);
    setCopiedKey(type);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const downlineByLevel = useMemo(() => {
    const map = new Map<number, NonNullable<MemberReferralTreeSnapshot['nodes']>>();
    for (let lvl = 1; lvl <= 12; lvl += 1) map.set(lvl, []);
    if (!referralTree) return map;
    for (const node of referralTree.nodes) {
      if (node.level >= 1 && node.level <= 12 && node.uid !== user.tradeEngineUid) {
        map.get(node.level)?.push(node);
      }
    }
    return map;
  }, [referralTree, user.tradeEngineUid]);

  const totalDownlineCount = useMemo(() => {
    let total = 0;
    downlineByLevel.forEach((arr) => {
      total += arr.length;
    });
    return total;
  }, [downlineByLevel]);

  return (
    <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 py-5 space-y-6">

      {/* Dashboard Action Strip */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#2B3139] pb-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#848E9C]">
          <span className="font-semibold text-[#F0B90B]">Member Panel Dashboard</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[#EAECEF]">UID {user.tradeEngineUid}</span>
          <span className="px-1.5 py-0.5 rounded bg-[#0ECB81]/15 border border-[#0ECB81]/30 text-[#0ECB81] text-[10px] font-bold">
            Permanent Account
          </span>
          {user.referredByUid && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[#848E9C]">
                Sponsor: <strong className="text-[#EAECEF]">{user.referredByUid}</strong>
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>KYC {user.kycStatus}</span>
        </div>

        <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2.5 w-full md:w-auto shrink-0">
          <button
            type="button"
            onClick={() => (onOpenAssets ? onOpenAssets('DEPOSIT') : onNavigate('assets'))}
            className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-[#181A20] border border-[#2B3139] hover:border-[#0ECB81] text-[#EAECEF] font-semibold text-[11px] sm:text-xs inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wallet className="w-3.5 h-3.5 text-[#0ECB81] shrink-0" />
            <span>Asset</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('business_plan')}
            className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[#EAECEF] font-semibold text-[11px] sm:text-xs inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <TrendingUp className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
            <span>Wealth Plan</span>
          </button>
          <button
            type="button"
            onClick={() => (onOpenAssets ? onOpenAssets('WITHDRAW') : onNavigate('assets'))}
            className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-lg sm:rounded-xl bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[#EAECEF] font-semibold text-[11px] sm:text-xs inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowUpFromLine className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
            <span>Withdraw</span>
          </button>
        </div>
      </section>

      {/* BIRD'S-EYE KPI SUMMARY: 1. TOTAL INVESTED, 2. CURRENTLY RUNNING CYCLE, 3. TOTAL WITHDRAWN */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. How much the member has invested */}
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#848E9C]">1. Total Member Invested</div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#0ECB81]">
              {totalInvestedUsdt.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              USDT
            </div>
            <div className="text-xs font-mono tabular-nums text-[#EAECEF]">
              Active Principal: {activePrincipalUsdt.toFixed(2)} USDT · Settled: {settledPrincipalUsdt.toFixed(2)} USDT
            </div>
          </div>

          <div className="pt-3 border-t border-[#2B3139] flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#848E9C]">
            <span>Available Wallet: {usdtFree.toFixed(2)} USDT</span>
            <button
              type="button"
              onClick={() => onNavigate('business_plan')}
              className="text-[#F0B90B] hover:underline font-sans font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Add Deposit</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 2. Which cycle is currently running */}
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#848E9C]">2. Currently Running Cycle</div>
            {activeCycles.length > 0 ? (
              <>
                <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#F0B90B]">
                  {runningCycleLabels.join(' · ')}
                </div>
                {nextCountdown && nextMaturingCycle && (
                  <div className="text-xs font-mono tabular-nums text-[#EAECEF]">
                    Next Return ({nextMaturingCycle.contractNumber}):{' '}
                    <span className="text-[#0ECB81] font-bold">
                      {nextCountdown.matured
                        ? 'Ready to Settle'
                        : `${nextCountdown.days}d : ${nextCountdown.hours}h : ${nextCountdown.minutes}m : ${nextCountdown.seconds}s`}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#EAECEF]">
                  No Active Cycle
                </div>
                <div className="text-xs text-[#848E9C]">
                  Start a 56D (+54%), 28D (+24%), 14D (+10%), or 7D (+4%) cycle.
                </div>
              </>
            )}
          </div>

          <div className="pt-3 border-t border-[#2B3139] flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#848E9C]">
            <span>
              {activeCycles.length} Active · {settledCycles.length} Completed
            </span>
            <button
              type="button"
              onClick={() => onNavigate('business_plan')}
              className="text-[#F0B90B] hover:underline font-sans font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Manage Cycles</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 3. How much they have withdrawn so far */}
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#848E9C]">3. Total Withdrawn So Far</div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#EAECEF]">
              {totalWithdrawnAmount.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              USDT
            </div>
            <div className="text-xs font-mono tabular-nums text-[#848E9C]">
              {latestWithdrawal
                ? `Last Withdrawal: ${latestWithdrawal.amount.toFixed(2)} ${latestWithdrawal.asset} (${formatDateTime(latestWithdrawal.createdAt)})`
                : 'No withdrawals submitted yet'}
            </div>
          </div>

          <div className="pt-3 border-t border-[#2B3139] flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#848E9C]">
            <span>{withdrawals.length} Withdrawal Request{withdrawals.length === 1 ? '' : 's'}</span>
            <button
              type="button"
              onClick={() => onNavigate('assets')}
              className="text-[#F0B90B] hover:underline font-sans font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Withdraw Funds</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* ACTIVE RUNNING CYCLES TABLE + REFERRAL LINK CARD */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Active Running Cycles Detail Table */}
        <div className="lg:col-span-7 bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#EAECEF]">Running Yield Cycles Overview</h2>
              <p className="text-xs text-[#848E9C]">
                Live maturity countdowns for every active Smart Yield Returns position.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('business_plan')}
              className="text-xs font-semibold text-[#F0B90B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Full Ledger →
            </button>
          </div>

          {activeCycles.length === 0 ? (
            <div className="p-6 flex-1 flex flex-col items-center justify-center text-center gap-3">
              <div className="text-sm font-semibold text-[#EAECEF]">No Yield Cycle Currently Running</div>
              <p className="text-xs text-[#848E9C] max-w-md">
                Commit at least 10 USDT into the 56-Day (+54%), 28-Day (+24%), 14-Day (+10%), or 7-Day (+4%) Smart Yield Returns plan to start earning automated returns.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('business_plan')}
                className="h-9 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs transition-colors cursor-pointer"
              >
                Start Yield Cycle
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Contract</th>
                    <th className="text-left px-3 py-3 font-medium">Cycle</th>
                    <th className="text-right px-3 py-3 font-medium">Invested</th>
                    <th className="text-right px-3 py-3 font-medium">Net Auto-Return</th>
                    <th className="text-left px-4 py-3 font-medium">Return Run Countdown</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
                  {activeCycles.map((ord) => {
                    const cd = formatCountdown(ord.maturesAt, nowMs);
                    return (
                      <tr key={ord.id} className="hover:bg-[#2B3139]/20">
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#F0B90B]">{ord.contractNumber}</div>
                          <div className="text-[11px] text-[#848E9C]">
                            Started {formatDateTime(ord.startedAt)}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-bold text-[#EAECEF] whitespace-nowrap">
                          {formatCycleDurationLabel(ord.cycleDays, 'full')} (+{ord.roiPct}%)
                        </td>
                        <td className="px-3 py-3 text-right text-[#EAECEF]">
                          {ord.principalUsdt.toFixed(2)} USDT
                        </td>
                        <td className="px-3 py-3 text-right font-bold text-[#0ECB81]">
                          {ord.netReturnUsdt.toFixed(2)} USDT
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-[#F0B90B]">
                            {cd.days}d : {cd.hours}h : {cd.minutes}m : {cd.seconds}s
                          </div>
                          <div className="text-[11px] text-[#848E9C] flex items-center gap-1">
                            <Clock className="w-3 h-3 text-[#0ECB81]" />
                            <span>Matures {formatDateTime(ord.maturesAt)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Referral Link & UID Section */}
        <div className="lg:col-span-5 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#2B3139] pb-3.5">
              <div>
                <h2 className="text-base font-bold text-[#EAECEF]">Your Referral Link &amp; UID</h2>
                <p className="text-xs text-[#848E9C] mt-0.5">
                  Share your link to build your 12-level network and earn +10.00 USDT promotion bonus per direct referral.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#848E9C]">Referral UID</div>
                  <div className="text-sm font-mono font-extrabold text-[#F0B90B] truncate">
                    {user.tradeEngineUid}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('uid', user.tradeEngineUid)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#2B3139] hover:bg-[#363C45] text-[#EAECEF] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'uid' ? (
                    <Check className="w-3 h-3 text-[#0ECB81]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedKey === 'uid' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139]">
                <div className="text-[11px] text-[#848E9C]">Downline IDs (L1–L12)</div>
                <div className="text-sm font-mono font-bold text-[#0ECB81] truncate mt-0.5">
                  {totalDownlineCount} Partner{totalDownlineCount === 1 ? '' : 's'} ({networkStats.directReferrals} Direct)
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#EAECEF] mb-1.5 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#0ECB81]" />
                <span>Direct Referral Promotion Link</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  readOnly
                  value={referralLink}
                  aria-label="Member referral link"
                  className="flex-1 h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-xl text-xs font-mono text-[#EAECEF] outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCopy('link', referralLink)}
                  className="h-10 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === 'link' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedKey === 'link' ? 'Copied Link' : 'Copy Link'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#2B3139] text-xs font-mono tabular-nums">
            <div>
              <div className="text-[11px] font-sans text-[#848E9C]">Direct Refs</div>
              <div className="text-sm font-bold text-[#EAECEF] mt-0.5">{networkStats.directReferrals}</div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-[#848E9C]">Levels Open</div>
              <div className="text-sm font-bold text-[#F0B90B] mt-0.5">{unlockedLevels} / 12</div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-[#848E9C]">Referral Earnings</div>
              <div className="text-sm font-bold text-[#0ECB81] mt-0.5">
                {referralEarningsUsd.toFixed(2)} USDT
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* COMPLETE BUSINESS PLAN AT THE BOTTOM OF DASHBOARD */}
      <section className="space-y-6 pt-4 border-t border-[#2B3139]">
        {/* Part A: All 4 Fixed Return Yield Cycles */}
        <div className="space-y-3">
          <h3 className="text-base font-bold text-[#EAECEF]">
            Part 1 · Smart Yield Returns Cycles (56D · 28D · 14D · 7D)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {FIXED_INVESTMENT_PLANS.map((plan) => (
              <div
                key={plan.cycleDays}
                className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F0B90B]">
                      {formatCycleDurationLabel(plan.cycleDays, 'full')} Cycle
                    </span>
                    <span className="font-mono text-[#848E9C]">Min {plan.minInvestmentUsdt} USDT</span>
                  </div>
                  <div className="text-3xl font-extrabold font-mono tabular-nums text-[#0ECB81]">
                    +{plan.roiPct + plan.bonusPct}%
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#848E9C]">
                    Total Return: {plan.totalReturnPct}% ({plan.exampleInvestmentUsdt} → {plan.exampleReturnUsdt} USDT)
                  </div>
                  <div className="text-sm font-bold text-[#EAECEF]">{plan.title}</div>
                  <p className="text-xs text-[#848E9C] leading-relaxed">{plan.summary}</p>
                </div>

                <div className="pt-3 border-t border-[#2B3139] flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-[#EAECEF] truncate">{plan.exampleText}</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('business_plan')}
                    className="text-[#0ECB81] font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Invest →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Part B: 12-Level Referral Sharing Commission (ROI on ROI) */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#F0B90B]" />
              <h3 className="text-base font-bold text-[#EAECEF]">
                Part 2 · 12-Level Referral Commission (50% Total ROI-on-ROI Pool)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
              <span className="text-[#848E9C]">
                Your ID: <strong className="text-[#F0B90B]">{user.tradeEngineUid}</strong>
              </span>
              <span className="text-[#F0B90B]">
                Your Unlocked Levels: {unlockedLevels} / 12
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {LEVEL_UNLOCK_MILESTONES.map((m) => {
              const unlocked =
                networkStats.directReferrals >= m.directReferrals &&
                networkStats.selfInvestmentUsdt >= m.selfVolumeUsdt;
              return (
                <div
                  key={m.tier}
                  className={`bg-[#181A20] border rounded-2xl p-4 space-y-2 ${
                    unlocked ? 'border-[#0ECB81]/50' : 'border-[#2B3139]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#F0B90B]">{m.tier}</span>
                    {unlocked ? (
                      <span className="text-[#0ECB81] font-semibold inline-flex items-center gap-1">
                        <Unlock className="w-3.5 h-3.5" /> Unlocked
                      </span>
                    ) : (
                      <span className="text-[#848E9C] font-semibold inline-flex items-center gap-1">
                        <Lock className="w-3.5 h-3.5" /> Locked
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-extrabold font-mono tabular-nums text-[#EAECEF]">
                    {m.directReferrals} Direct Refs + {m.selfVolumeUsdt.toLocaleString()} USDT Self
                  </div>
                  <p className="text-xs text-[#848E9C] leading-relaxed">{m.description}</p>
                </div>
              );
            })}
          </div>

          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-5 py-3 font-medium">Level</th>
                    <th className="text-right px-4 py-3 font-medium">ROI-on-ROI Share</th>
                    <th className="text-right px-4 py-3 font-medium">Qualification Rule</th>
                    <th className="text-left px-4 py-3 font-medium">Downline Member IDs</th>
                    <th className="text-right px-5 py-3 font-medium">Your Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                  {LEVEL_COMMISSION_RULES.map((rule) => {
                    const isOpen = rule.level <= unlockedLevels;
                    const lvlMembers = downlineByLevel.get(rule.level) || [];
                    return (
                      <tr key={rule.level} className="hover:bg-[#2B3139]/25">
                        <td className="px-5 py-2.5 font-bold text-[#EAECEF]">Level {rule.level}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-[#F0B90B]">
                          {rule.commissionPct}%
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#848E9C] font-sans">
                          {rule.minDirectReferrals} Direct Refs + {rule.minSelfVolumeUsdt} USDT Self
                        </td>
                        <td className="px-4 py-2.5">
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
                        <td className="px-5 py-2.5 text-right">
                          <span className={`font-bold ${isOpen ? 'text-[#0ECB81]' : 'text-[#848E9C]'}`}>
                            {isOpen ? 'OPEN' : 'LOCKED'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Part C: 10 Achievement Rank Rewards */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-[#F0B90B]" />
              <h3 className="text-base font-bold text-[#EAECEF]">
                Part 3 · Binary Matching Rank Rewards
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-[#848E9C]">
              <span>
                Strong Leg:{' '}
                <strong className="text-[#EAECEF]">${networkStats.strongLegVolumeUsdt.toLocaleString()}</strong>
              </span>
              <span>
                Weaker Leg:{' '}
                <strong className="text-[#F0B90B]">${networkStats.weakerLegVolumeUsdt.toLocaleString()}</strong>
              </span>
              <span>
                Min Self:{' '}
                <strong className="text-[#EAECEF]">{adminConfig.minSelfInvestmentForRankUsdt} USDT</strong>
              </span>
            </div>
          </div>

          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-5 py-3 font-medium">Rank</th>
                    <th className="text-left px-4 py-3 font-medium">
                      Stronger Leg ({adminConfig.equalOrHigherMatching ? '≥' : '>'})
                    </th>
                    <th className="text-left px-4 py-3 font-medium">
                      Weaker Leg ({adminConfig.equalOrHigherMatching ? '≥' : '>'})
                    </th>
                    <th className="text-right px-4 py-3 font-medium">Instant Reward</th>
                    <th className="text-right px-4 py-3 font-medium">Weekly / Turnover Share</th>
                    <th className="text-right px-4 py-3 font-medium">Net After {deductionPct}% Admin</th>
                    <th className="text-right px-5 py-3 font-medium">Status</th>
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
                    const qualified = isRankQualified(tier, {
                      selfInvestmentUsdt: networkStats.selfInvestmentUsdt,
                      strongLegVolumeUsdt: networkStats.strongLegVolumeUsdt,
                      weakerLegVolumeUsdt: networkStats.weakerLegVolumeUsdt,
                      strongLegAchievers: networkStats.strongLegAchievers,
                      weakerLegAchievers: networkStats.weakerLegAchievers,
                      admin: adminConfig,
                      claimedRankIds: networkStats.claimedRankIds,
                      rankConsumedVolumeUsdt: networkStats.rankConsumedVolumeUsdt,
                    });
                    const claimed = networkStats.claimedRankIds.includes(tier.id);
                    const bonusStatus = getRankPeriodicBonusStatus({
                      tier,
                      admin: adminConfig,
                      claimedRankIds: networkStats.claimedRankIds,
                      rankBonusProgress: networkStats.rankBonusProgress,
                      nowMs,
                    });
                    const latestTx = (networkStats.rankBonusClaims || []).find(
                      (c) => c.rankId === tier.id
                    );

                    return (
                      <tr key={tier.id} className="hover:bg-[#2B3139]/25">
                        <td className="px-5 py-3">
                          <div className="font-bold text-[#EAECEF] flex items-center gap-2">
                            <Award className="w-4 h-4 text-[#F0B90B] shrink-0" />
                            <span>{tier.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#EAECEF]">{tier.strongLegLabel}</td>
                        <td className="px-4 py-3 font-mono text-[#EAECEF]">{tier.weakerLegLabel}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#0ECB81]">
                          ${instantGross.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EAECEF]">
                          {tier.dailyUnlimitedUsdt
                            ? `$${tier.dailyUnlimitedUsdt.toLocaleString()} / Day Unlimited + ${tier.companyTurnoverSharePct}% Turnover`
                            : `$${weeklyGross.toLocaleString()} × ${weeks} Weeks`}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F0B90B] font-semibold">
                          ${netInstant.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {claimed ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <span className="inline-flex items-center gap-1 font-bold text-[#0ECB81]">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Instant Claimed
                                {latestTx?.explorerUrl && (
                                  <a
                                    href={latestTx.explorerUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#F0B90B] hover:underline ml-1 inline-flex items-center gap-0.5"
                                    title="View on BscScan"
                                  >
                                    Tx <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </span>

                              {bonusStatus.hasWeeklyProgram && onClaimRankBonus && (
                                bonusStatus.weeklyCompleted ? (
                                  <span className="text-[10px] font-mono text-[#0ECB81]">
                                    Weekly {bonusStatus.weeklyClaimedCount}/{bonusStatus.maxWeeks} Done
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={
                                      !hasActiveYieldPlan ||
                                      !bonusStatus.canClaimWeekly ||
                                      rankBusyKey === `WEEKLY:${tier.id}`
                                    }
                                    onClick={() => handleDashboardClaimBonus(tier.id, tier.name, 'WEEKLY')}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap ${
                                      hasActiveYieldPlan && bonusStatus.canClaimWeekly
                                        ? 'bg-[#0ECB81] hover:bg-[#34D399] text-[#0B0E11] cursor-pointer'
                                        : 'bg-[#2B3139] text-[#848E9C] cursor-not-allowed'
                                    }`}
                                    title={`Claim Weekly Bonus ($${bonusStatus.netWeekly}) from Hot Wallet ${RANK_HOT_WALLET_ADDRESS}`}
                                  >
                                    {rankBusyKey === `WEEKLY:${tier.id}`
                                      ? 'Sending...'
                                      : bonusStatus.canClaimWeekly
                                      ? `Claim Weekly $${bonusStatus.netWeekly} (${bonusStatus.weeklyClaimedCount}/${bonusStatus.maxWeeks})`
                                      : `Weekly ${bonusStatus.weeklyClaimedCount}/${bonusStatus.maxWeeks} · ${formatCooldownShort(bonusStatus.weeklyRemainingMs)}`}
                                  </button>
                                )
                              )}

                              {bonusStatus.hasDailyProgram && onClaimRankBonus && (
                                <button
                                  type="button"
                                  disabled={
                                    !hasActiveYieldPlan ||
                                    !bonusStatus.canClaimDaily ||
                                    rankBusyKey === `DAILY:${tier.id}`
                                  }
                                  onClick={() => handleDashboardClaimBonus(tier.id, tier.name, 'DAILY')}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap ${
                                    hasActiveYieldPlan && bonusStatus.canClaimDaily
                                      ? 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] cursor-pointer'
                                      : 'bg-[#2B3139] text-[#848E9C] cursor-not-allowed'
                                  }`}
                                  title={`Claim Daily Bonus ($${bonusStatus.netDaily}) from Hot Wallet ${RANK_HOT_WALLET_ADDRESS}`}
                                >
                                  {rankBusyKey === `DAILY:${tier.id}`
                                    ? 'Sending...'
                                    : bonusStatus.canClaimDaily
                                    ? `Claim Daily $${bonusStatus.netDaily} (#${bonusStatus.dailyClaimedCount + 1})`
                                    : `Daily (#${bonusStatus.dailyClaimedCount}) · ${formatCooldownShort(bonusStatus.dailyRemainingMs)}`}
                                </button>
                              )}
                            </div>
                          ) : qualified ? (
                            <button
                              type="button"
                              disabled={!hasActiveYieldPlan || rankBusyKey === `INSTANT:${tier.id}`}
                              onClick={() => handleDashboardClaimInstant(tier.id, tier.name)}
                              className={`px-3 py-1 rounded-lg font-bold whitespace-nowrap ${
                                !hasActiveYieldPlan
                                  ? 'bg-[#2B3139] text-[#848E9C] cursor-not-allowed'
                                  : 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] cursor-pointer'
                              }`}
                              title={`Claim Instant Reward directly from Hot Wallet ${RANK_HOT_WALLET_ADDRESS}`}
                            >
                              {!hasActiveYieldPlan
                                ? 'Reinvest to Claim'
                                : rankBusyKey === `INSTANT:${tier.id}`
                                ? 'Sending...'
                                : 'Claim Instant'}
                            </button>
                          ) : (
                            <span className="text-[#848E9C]">In Progress</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rankFeedback && (
              <div
                className={`mx-4 my-3 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
                  rankFeedback.type === 'ok'
                    ? 'bg-[#0ECB81]/10 border-[#0ECB81]/40 text-[#0ECB81]'
                    : 'bg-[#F6465D]/10 border-[#F6465D]/40 text-[#F6465D]'
                }`}
              >
                {rankFeedback.text}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
