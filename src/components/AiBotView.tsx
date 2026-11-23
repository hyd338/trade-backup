import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Calendar,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  Play,
  Power,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type {
  AppRoute,
  BotConfig,
  BusinessPlanAdminConfig,
  FixedInvestmentOrder,
  InvestmentCycleDays,
  MarketPair,
  OrderRecord,
} from '../types/trading';
import {
  CYCLE_MAX_ROI_CAPS,
  generateAiBotCycleSchedule,
  getCappedCycleRoiPct,
} from '../utils/aiBotYieldEngine';
import {
  formatCycleDurationLabel,
  getCycleDurationMs,
  getHighestPreviousInvestmentUsdt,
  getMinRequiredSmartYieldUsdt,
  isCycleUnlockedForUser,
} from '../data/businessPlan';
import { formatDateTime, formatPrice, formatQty, formatQuoteAmount, formatUsdt } from '../utils/format';

interface AiBotViewProps {
  userUid?: string;
  usdtAvailable?: number;
  botConfig: BotConfig;
  tickers: MarketPair[];
  orders: OrderRecord[];
  fixedInvestments?: FixedInvestmentOrder[];
  adminConfig?: BusinessPlanAdminConfig;
  onUpdateConfig: (patch: Partial<BotConfig>) => Promise<void>;
  onExecuteCycle: (symbol?: string) => Promise<OrderRecord>;
  onInvestPlan?: (
    cycleDays: InvestmentCycleDays,
    amountUsdt: number
  ) => Promise<{
    releasedPendingCommissionsUsdt?: number;
    releasedPendingCommissionsCount?: number;
  } | void>;
  onInspectOrder: (order: OrderRecord) => void;
  onNavigate?: (route: AppRoute) => void;
}

const STRATEGIES: BotConfig['strategy'][] = [
  'Adaptive AI Momentum',
  'Multi-Pair Grid Arbitrage',
  'Neural Mean Reversion',
  'Volatility Scalper',
];

const CYCLE_OPTIONS: InvestmentCycleDays[] = [56, 28, 14, 7];

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const AiBotView: React.FC<AiBotViewProps> = ({
  userUid = 'TE-MEMBER',
  usdtAvailable = 0,
  botConfig,
  tickers,
  orders,
  fixedInvestments = [],
  adminConfig,
  onUpdateConfig,
  onExecuteCycle,
  onInvestPlan,
  onInspectOrder,
  onNavigate,
}) => {
  const [executing, setExecuting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // AI Bot Cycle Revenue Module State
  const [yieldMode, setYieldMode] = useState<'LIVE' | 'SIMULATOR'>('LIVE');
  const [selectedContractId, setSelectedContractId] = useState<string>(() => fixedInvestments[0]?.id || '');
  const [dayFilter, setDayFilter] = useState<'ALL' | 'ACTIVE_DONE' | 'SCHEDULED'>('ALL');
  const [selectedDayFilter, setSelectedDayFilter] = useState<number | null>(null);
  const [botPage, setBotPage] = useState<number>(1);

  // Simulator state (defaults to 2,500 USDT · 28 Days = 24% -> 3,040 USDT example, with 1,000 USDT · 56 Days preset)
  const [simCycleDays, setSimCycleDays] = useState<InvestmentCycleDays>(28);
  const [simPrincipalStr, setSimPrincipalStr] = useState<string>('2500');
  const [simElapsedDay, setSimElapsedDay] = useState<number>(14);
  const [simJoinOffsetDays, setSimJoinOffsetDays] = useState<number>(0); // 0 = Today, 1 = Tomorrow, etc.
  const [investingSim, setInvestingSim] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (fixedInvestments.length === 0) {
      if (selectedContractId) setSelectedContractId('');
      if (selectedDayFilter !== null) setSelectedDayFilter(null);
      if (botPage !== 1) setBotPage(1);
    } else if (!fixedInvestments.some((f) => f.id === selectedContractId)) {
      setSelectedContractId(fixedInvestments[0].id);
    }
  }, [fixedInvestments, selectedContractId, selectedDayFilter, botPage]);

  const adminDeductionPct = adminConfig?.adminDeductionEnabled
    ? adminConfig.adminDeductionPct
    : 0;

  // Live account schedules derived from the member's actual 56/28/14/7-day contracts
  const liveSchedules = useMemo(() => {
    return fixedInvestments.map((inv) => ({
      order: inv,
      schedule: generateAiBotCycleSchedule({
        accountUid: userUid,
        contractNumber: inv.contractNumber,
        cycleDays: inv.cycleDays,
        principalUsdt: inv.principalUsdt,
        roiPct: getCappedCycleRoiPct(inv.cycleDays, inv.roiPct),
        adminFeePct: inv.adminFeePct,
        startedAtIso: inv.startedAt,
        strategyName: botConfig.strategy,
        activePairs: botConfig.activePairs,
        nowMs,
        isSettled: inv.status === 'SETTLED',
      }),
    }));
  }, [fixedInvestments, userUid, botConfig.strategy, botConfig.activePairs, nowMs]);

  const activeLiveItem = useMemo(
    () =>
      liveSchedules.find((item) => item.order.id === selectedContractId) ||
      liveSchedules[0] ||
      null,
    [liveSchedules, selectedContractId]
  );

  // Simulator schedule (works for 56, 28, 14, or 7 days and any join day: today, tomorrow, or any day)
  const simPrincipal = Math.max(10, Number(simPrincipalStr) || 0);
  const simStartIso = useMemo(() => {
    const d = new Date(nowMs + simJoinOffsetDays * 86_400_000);
    return d.toISOString();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simJoinOffsetDays, Math.floor(nowMs / 60_000)]);

  const simSchedule = useMemo(() => {
    const clampedElapsed = Math.max(0, Math.min(simCycleDays, simElapsedDay));
    const simStartMs = new Date(simStartIso).getTime();
    const simDurationMs = getCycleDurationMs(simCycleDays);
    return generateAiBotCycleSchedule({
      accountUid: userUid,
      contractNumber: `SIM-${simCycleDays}D-${simJoinOffsetDays >= 0 ? `D+${simJoinOffsetDays}` : `D${simJoinOffsetDays}`}`,
      cycleDays: simCycleDays,
      principalUsdt: simPrincipal,
      roiPct: CYCLE_MAX_ROI_CAPS[simCycleDays],
      adminFeePct: adminDeductionPct,
      startedAtIso: simStartIso,
      strategyName: botConfig.strategy,
      activePairs: botConfig.activePairs,
      nowMs: simStartMs + (clampedElapsed / Math.max(1, simCycleDays)) * simDurationMs,
      isSettled: clampedElapsed >= simCycleDays,
    });
  }, [
    userUid,
    simCycleDays,
    simPrincipal,
    adminDeductionPct,
    simStartIso,
    simElapsedDay,
    simJoinOffsetDays,
    botConfig.strategy,
    botConfig.activePairs,
  ]);

  const displayedSchedule =
    yieldMode === 'LIVE' && activeLiveItem ? activeLiveItem.schedule : simSchedule;

  const filteredDailyEntries = useMemo(() => {
    const entries = displayedSchedule.dailyEntries;
    if (dayFilter === 'ACTIVE_DONE') {
      return entries.filter((e) => e.status === 'COMPLETED' || e.status === 'TRADING_LIVE');
    }
    if (dayFilter === 'SCHEDULED') {
      return entries.filter((e) => e.status === 'SCHEDULED');
    }
    return entries;
  }, [displayedSchedule.dailyEntries, dayFilter]);

  const maxDailyNetInSchedule = useMemo(() => {
    let max = 0.01;
    for (const d of displayedSchedule.dailyEntries) {
      if (d.dailyNetProfitUsdt > max) max = d.dailyNetProfitUsdt;
    }
    return max;
  }, [displayedSchedule.dailyEntries]);

  const botOrders = useMemo(() => {
    const allBot = orders.filter((o) => o.source === 'AI_BOT');
    if (selectedDayFilter !== null && activeLiveItem) {
      return allBot.filter(
        (o) =>
          o.cycleContractNumber === activeLiveItem.order.contractNumber &&
          o.cycleDay === selectedDayFilter
      );
    }
    return allBot;
  }, [orders, selectedDayFilter, activeLiveItem]);

  const botTotalPages = Math.max(1, Math.ceil(botOrders.length / 50));
  const safeBotPage = Math.min(botPage, botTotalPages);
  const pagedBotOrders = useMemo(
    () => botOrders.slice((safeBotPage - 1) * 50, safeBotPage * 50),
    [botOrders, safeBotPage]
  );

  const metrics = useMemo(() => {
    const wins = botOrders.filter((o) => o.netProfitUsd >= 0).length;
    const losses = botOrders.filter((o) => o.netProfitUsd < 0).length;
    const grossProfit = botOrders.reduce((s, o) => s + o.grossProfitUsd, 0);
    const totalFees = botOrders.reduce((s, o) => s + o.feeUsd, 0);
    const netProfit = botOrders.reduce((s, o) => s + o.netProfitUsd, 0);
    const uniquePairs = new Set(botOrders.map((o) => o.displayPair)).size;
    return { wins, losses, grossProfit, totalFees, netProfit, uniquePairs };
  }, [botOrders]);

  const togglePair = async (symbol: string) => {
    const exists = botConfig.activePairs.includes(symbol);
    let nextPairs: string[];
    if (exists) {
      if (botConfig.activePairs.length <= 2) return; // keep multi-pair minimum
      nextPairs = botConfig.activePairs.filter((p) => p !== symbol);
    } else {
      nextPairs = [...botConfig.activePairs, symbol];
    }
    await onUpdateConfig({ activePairs: nextPairs });
  };

  const handleRunNow = async () => {
    setFeedback(null);
    setExecuting(true);
    try {
      const order = await onExecuteCycle();
      const isProfit = order.netProfitUsd >= 0;
      setFeedback({
        type: 'ok',
        text: `Executed ${order.displayPair} (${order.side} ${order.orderType}) ${order.orderNumber} — ${
          isProfit ? 'Profit' : 'Loss'
        } ${formatQuoteAmount(order.netProfitUsd, order.quoteAsset, true)} | Fee ${formatQuoteAmount(
          order.feeUsd,
          order.feeAsset,
          false,
          4
        )}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'AI Bot cycle failed.',
      });
    } finally {
      setExecuting(false);
    }
  };

  const handleApplyPreset = (days: InvestmentCycleDays, amount: number) => {
    setSimCycleDays(days);
    setSimPrincipalStr(String(amount));
    setSimElapsedDay(Math.max(1, Math.round(days / 2)));
    setYieldMode('SIMULATOR');
  };

  const highestPreviousPrincipal = useMemo(
    () => getHighestPreviousInvestmentUsdt(fixedInvestments),
    [fixedInvestments]
  );
  const minRequiredSmartYieldUsdt = useMemo(
    () => getMinRequiredSmartYieldUsdt(fixedInvestments, 10),
    [fixedInvestments]
  );

  const handleStartCycleFromBot = async () => {
    if (!onInvestPlan) return;
    if (!isCycleUnlockedForUser(simCycleDays, fixedInvestments)) {
      setFeedback({
        type: 'err',
        text:
          simCycleDays === 14
            ? '14 Days cycle is locked. Complete a 56 Days or 28 Days cycle first.'
            : '7 Days cycle is locked. Complete a 14 Days cycle first.',
      });
      return;
    }
    if (highestPreviousPrincipal > 0 && simPrincipal < minRequiredSmartYieldUsdt) {
      setFeedback({
        type: 'err',
        text: `Next Smart Yield Returns investment cannot be lower than your previous investment (${highestPreviousPrincipal.toFixed(2)} USDT). Minimum required: ${minRequiredSmartYieldUsdt.toFixed(2)} USDT.`,
      });
      return;
    }
    setFeedback(null);
    setInvestingSim(true);
    try {
      const res = await onInvestPlan(simCycleDays, simPrincipal);
      const releasedUsdt = res && typeof res === 'object' ? Number(res.releasedPendingCommissionsUsdt || 0) : 0;
      setYieldMode('LIVE');
      setFeedback({
        type: 'ok',
        text:
          releasedUsdt > 0
            ? `Started ${simCycleDays}-Day AI Bot Yield Cycle for ${simPrincipal.toFixed(2)} USDT and automatically released +${releasedUsdt.toFixed(2)} USDT in pending team commissions!`
            : `Started ${simCycleDays}-Day AI Bot Yield Cycle for ${simPrincipal.toFixed(2)} USDT (capped at ${CYCLE_MAX_ROI_CAPS[simCycleDays]}% max ROI). Multi-day AI trading schedule is now active on account ${userUid}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to start AI Bot yield cycle.',
      });
    } finally {
      setInvestingSim(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Bot className="w-6 h-6 text-[#F0B90B]" />
            <h1 className="text-2xl font-bold text-[#EAECEF]">AI Trading Bot &amp; Cycle Yield Engine</h1>
          </div>
          <p className="text-sm text-[#848E9C] mt-1">
            Automated multi-pair AI trading generating progressive daily returns across 56, 28, 14, and 7-day member cycles (capped at 54% / 24% / 10% / 4%).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onUpdateConfig({ enabled: !botConfig.enabled })}
            className={`h-10 px-4 rounded-xl font-semibold text-xs flex items-center gap-2 border transition-colors cursor-pointer ${
              botConfig.enabled
                ? 'bg-[#0ECB81]/15 border-[#0ECB81]/40 text-[#0ECB81]'
                : 'bg-[#181A20] border-[#2B3139] text-[#848E9C]'
            }`}
          >
            <Power className="w-4 h-4" />
            {botConfig.enabled ? 'Auto-Bot Active' : 'Auto-Bot Paused'}
          </button>

          <button
            type="button"
            disabled={executing}
            onClick={handleRunNow}
            className="h-10 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4" />
            {executing ? 'Executing Trade...' : 'Execute AI Trade Now'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl text-xs border font-mono ${
            feedback.type === 'ok'
              ? 'bg-[#181A20] border-[#F0B90B]/40 text-[#EAECEF]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Telemetry Cards (Profit in Green, Fees Separate) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Net AI Bot Spot Profit</div>
          <div
            className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1.5 ${
              metrics.netProfit >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
            }`}
          >
            {formatUsdt(metrics.netProfit, true)}
          </div>
          <div className="text-xs text-[#848E9C] mt-1">
            Gross:{' '}
            <span className={`font-mono ${metrics.grossProfit >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              {formatUsdt(metrics.grossProfit, true)}
            </span>
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Bot Fees (Separate)</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F0B90B] mt-1.5">
            {formatUsdt(metrics.totalFees, false, 4)}
          </div>
          <div className="text-xs text-[#848E9C] mt-1">Tracked independently from PnL</div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Win / Loss Order Mix</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1.5">
            <span className="text-[#0ECB81]">{metrics.wins}W</span>
            <span className="text-[#848E9C] mx-1.5">/</span>
            <span className="text-[#F6465D]">{metrics.losses}L</span>
          </div>
          <div className="text-xs text-[#848E9C] mt-1">
            70% Profit / 30% Loss target mix
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Active Cycle Vaults</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F0B90B] mt-1.5">
            {liveSchedules.length} Cycle{liveSchedules.length === 1 ? '' : 's'}
          </div>
          <div className="text-xs text-[#848E9C] mt-1">
            Account: <span className="font-mono text-[#EAECEF]">{userUid}</span>
          </div>
        </div>
      </div>

      {/* NEW MODULE: AI BOT CYCLE REVENUE GENERATION ENGINE (56D / 28D / 14D / 7D) */}
      <section className="bg-[#181A20] border border-[#F0B90B]/40 rounded-2xl overflow-hidden">
        {/* Module Header + Mode Switcher */}
        <div className="px-5 py-4 border-b border-[#2B3139] bg-[#0B0E11]/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F0B90B]/15 border border-[#F0B90B]/40 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5 text-[#F0B90B]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-[#EAECEF]">
                  AI Bot Multi-Day Cycle Revenue Generator
                </h2>
                <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold font-mono">
                  ACCOUNT {userUid}
                </span>
              </div>
              <p className="text-xs text-[#848E9C] mt-0.5">
                Revenue is traded and generated progressively across every day of the chosen plan — never paid out in a single day — strictly capped per cycle.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setYieldMode('LIVE')}
              className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                yieldMode === 'LIVE'
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>My Account Cycles ({liveSchedules.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setYieldMode('SIMULATOR')}
              className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                yieldMode === 'SIMULATOR'
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B]'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Cycle Calculator &amp; Simulator</span>
            </button>
          </div>
        </div>

        {/* Capped Maximum Returns Reference Strip (56D=54%, 28D=24%, 14D=10%, 7D=4%) */}
        <div className="px-5 py-3.5 border-b border-[#2B3139] bg-[#0B0E11]/40 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {CYCLE_OPTIONS.map((days) => {
            const capPct = CYCLE_MAX_ROI_CAPS[days];
            const isSelectedSim = yieldMode === 'SIMULATOR' && simCycleDays === days;
            const examplePrincipal = days === 28 ? 2500 : 1000;
            const exampleGross = Number(((examplePrincipal * capPct) / 100).toFixed(2));
            const exampleNet = Number(
              (exampleGross * (1 - adminDeductionPct / 100)).toFixed(2)
            );
            return (
              <button
                key={days}
                type="button"
                onClick={() => handleApplyPreset(days, examplePrincipal)}
                className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                  isSelectedSim
                    ? 'bg-[#F0B90B]/10 border-[#F0B90B]'
                    : 'bg-[#181A20] border-[#2B3139] hover:border-[#F0B90B]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#EAECEF]">{days}-Day Cycle</span>
                  <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-extrabold font-mono">
                    MAX {capPct}%
                  </span>
                </div>
                <div className="text-[11px] font-mono text-[#848E9C] mt-1.5">
                  Ex: ${examplePrincipal.toLocaleString()} →{' '}
                  <strong className="text-[#EAECEF]">
                    ${(examplePrincipal + exampleNet).toLocaleString()}
                  </strong>
                </div>
                <div className="text-[10px] font-mono text-[#F0B90B] mt-0.5">
                  Bot {capPct}% (+${exampleGross}) · Net +${exampleNet}
                </div>
              </button>
            );
          })}
        </div>

        {/* Account Cycle Selector OR Simulator Controls */}
        <div className="p-5 space-y-5">
          {yieldMode === 'LIVE' ? (
            liveSchedules.length === 0 ? (
              <div className="rounded-2xl bg-[#0B0E11] border border-[#2B3139] p-6 text-center space-y-3">
                <div className="text-sm font-bold text-[#EAECEF]">
                  No Active Cycle Contracts Found on Account {userUid}
                </div>
                <p className="text-xs text-[#848E9C] max-w-xl mx-auto">
                  Start a 56-day (54% max), 28-day (24% max), 14-day (10% max), or 7-day (4% max) investment plan to watch the AI bot trade and accrue revenue progressively day by day.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setYieldMode('SIMULATOR')}
                    className="h-9 px-4 rounded-xl bg-[#F0B90B] text-[#0B0E11] font-bold text-xs cursor-pointer"
                  >
                    Open Cycle Yield Simulator
                  </button>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('business_plan')}
                      className="h-9 px-4 rounded-xl bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[#EAECEF] font-bold text-xs cursor-pointer"
                    >
                      Go to Wealth Plan
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#848E9C]">Select Your Account Cycle:</span>
                  {liveSchedules.map(({ order, schedule }) => {
                    const selected = activeLiveItem?.order.id === order.id;
                    return (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => setSelectedContractId(order.id)}
                        className={`px-3 py-2 rounded-xl border text-xs font-mono transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#F0B90B]/15 border-[#F0B90B] text-[#F0B90B] font-bold'
                            : 'bg-[#0B0E11] border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B]/50'
                        }`}
                      >
                        {order.contractNumber} · {formatCycleDurationLabel(order.cycleDays, 'full')} ({schedule.cappedRoiPct}%) · $
                        {order.principalUsdt.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('my_earnings')}
                    className="text-xs font-bold text-[#F0B90B] hover:underline cursor-pointer"
                  >
                    View in My Earnings →
                  </button>
                )}
              </div>
            )
          ) : (
            /* Interactive Simulator Controls */
            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#EAECEF]">
                    Interactive AI Bot Revenue &amp; Day-by-Day Simulator
                  </h3>
                  <p className="text-[11px] text-[#848E9C]">
                    Test any deposit amount, join date (today, tomorrow, or any day), and scrub through trading days to inspect AI profit generation.
                  </p>
                </div>

                {/* Preset Example Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(56, 1000)}
                    className="px-2.5 py-1 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[11px] font-mono text-[#EAECEF] cursor-pointer"
                  >
                    Ex 1: $1,000 · 56D (54%)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(28, 2500)}
                    className="px-2.5 py-1 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[11px] font-mono text-[#0ECB81] cursor-pointer"
                  >
                    Ex 2: $2,500 · 28D ($3,040 Return)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(14, 1000)}
                    className="px-2.5 py-1 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[11px] font-mono text-[#EAECEF] cursor-pointer"
                  >
                    Ex 3: $1,000 · 14D (10%)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(7, 500)}
                    className="px-2.5 py-1 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[11px] font-mono text-[#EAECEF] cursor-pointer"
                  >
                    Ex 4: $500 · 7D (4%)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">
                    Investment Amount (USDT)
                  </label>
                  <input
                    type="number"
                    min={10}
                    step={10}
                    value={simPrincipalStr}
                    onChange={(e) => setSimPrincipalStr(e.target.value)}
                    className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-sm font-mono font-bold text-[#EAECEF] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">
                    Investment Plan (Capped ROI)
                  </label>
                  <select
                    value={simCycleDays}
                    onChange={(e) => {
                      const nextDays = Number(e.target.value) as InvestmentCycleDays;
                      setSimCycleDays(nextDays);
                      setSimElapsedDay((prev) => Math.min(nextDays, Math.max(1, prev)));
                    }}
                    className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-xs font-bold text-[#EAECEF] outline-none"
                  >
                    <option value={56}>56 Days — Max 54% AI Bot Return (Open)</option>
                    <option value={28}>28 Days — Max 24% AI Bot Return (Open)</option>
                    <option value={14}>
                      14 Days — Max 10% AI Bot Return {isCycleUnlockedForUser(14, fixedInvestments) ? '(Unlocked)' : '(Locked until 56D/28D settles)'}
                    </option>
                    <option value={7}>
                      7 Days — Max 4% AI Bot Return {isCycleUnlockedForUser(7, fixedInvestments) ? '(Unlocked)' : '(Locked until 14D settles)'}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">
                    Member Join Date (Any Day)
                  </label>
                  <select
                    value={simJoinOffsetDays}
                    onChange={(e) => setSimJoinOffsetDays(Number(e.target.value))}
                    className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-xs font-semibold text-[#EAECEF] outline-none"
                  >
                    <option value={0}>Joined Today ({formatShortDate(new Date(nowMs).toISOString())})</option>
                    <option value={1}>Joins Tomorrow (+1 Day)</option>
                    <option value={7}>Joins Next Week (+7 Days)</option>
                    <option value={30}>Joins Next Month (+30 Days)</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-[#848E9C]">Inspect Trading Day:</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#F0B90B]">
                        Day {Math.min(simCycleDays, simElapsedDay)} / {simCycleDays}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSimElapsedDay(simCycleDays)}
                        className="px-1.5 py-0.5 rounded bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold hover:bg-[#F6465D]/25 cursor-pointer"
                      >
                        Stop Day {simCycleDays}
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={simCycleDays}
                    step={1}
                    value={Math.min(simCycleDays, simElapsedDay)}
                    onChange={(e) => setSimElapsedDay(Number(e.target.value))}
                    className="w-full accent-[#F0B90B] cursor-pointer mt-2"
                  />
                </div>
              </div>

              {onInvestPlan && (
                <div className="pt-2 border-t border-[#2B3139]/70 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#848E9C] space-y-0.5">
                    <div>
                      Available Spot USDT:{' '}
                      <strong className="font-mono text-[#EAECEF]">
                        {usdtAvailable.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </strong>
                    </div>
                    {highestPreviousPrincipal > 0 && (
                      <div className="text-[11px] text-[#F0B90B]">
                        Equal-or-Higher Floor: Next Smart Yield investment must be ≥{' '}
                        <strong className="font-mono">{minRequiredSmartYieldUsdt.toLocaleString()} USDT</strong>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={
                      investingSim ||
                      simPrincipal < minRequiredSmartYieldUsdt ||
                      usdtAvailable < simPrincipal ||
                      !isCycleUnlockedForUser(simCycleDays, fixedInvestments)
                    }
                    onClick={handleStartCycleFromBot}
                    className="h-9 px-4 rounded-xl bg-[#0ECB81] hover:bg-[#10D88B] disabled:opacity-50 text-[#0B0E11] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {!isCycleUnlockedForUser(simCycleDays, fixedInvestments)
                        ? simCycleDays === 14
                          ? '14D Locked (Complete 56D/28D First)'
                          : '7D Locked (Complete 14D First)'
                        : highestPreviousPrincipal > 0 && simPrincipal < minRequiredSmartYieldUsdt
                        ? `Min ${minRequiredSmartYieldUsdt.toLocaleString()} USDT Required`
                        : investingSim
                        ? 'Activating AI Cycle...'
                        : `Start ${simCycleDays}-Day AI Cycle with ${simPrincipal.toLocaleString()} USDT`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Selected Cycle Summary KPI Strip & Auto-Stop Banner */}
          {(yieldMode === 'SIMULATOR' || activeLiveItem) && (
            <>
              <div
                className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                  displayedSchedule.tradingStopped
                    ? 'bg-[#F6465D]/10 border-[#F6465D]/40'
                    : 'bg-[#0ECB81]/10 border-[#0ECB81]/40'
                }`}
              >
                <div className="flex items-center gap-2.5 text-xs">
                  <span
                    className={`px-2.5 py-1 rounded-lg font-extrabold font-mono text-[11px] ${
                      displayedSchedule.tradingStopped
                        ? 'bg-[#F6465D] text-white'
                        : 'bg-[#0ECB81] text-[#0B0E11]'
                    }`}
                  >
                    {displayedSchedule.tradingStopped
                      ? `TRADING STOPPED · ${displayedSchedule.cappedRoiPct}% TARGET GENERATED`
                      : `AI BOT TRADING LIVE · AUTO-STOPS AT ${displayedSchedule.cappedRoiPct}%`}
                  </span>
                  <span className="text-[#EAECEF] font-medium">
                    {displayedSchedule.stopReason}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="px-2.5 py-1 rounded-lg bg-[#0B0E11] border border-[#2B3139] text-[#0ECB81]">
                    70% Profit Orders ({displayedSchedule.totalWinningTrades}): +$
                    {displayedSchedule.totalGrossWinsUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#0B0E11] border border-[#2B3139] text-[#F6465D]">
                    30% Loss Orders ({displayedSchedule.totalLosingTrades}): -$
                    {displayedSchedule.totalGrossLossesUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#848E9C]">Principal Invested</div>
                  <div className="text-lg font-extrabold font-mono text-[#EAECEF] mt-1">
                    {displayedSchedule.principalUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    USDT
                  </div>
                  <div className="text-[10px] font-mono text-[#848E9C] mt-0.5 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#F0B90B]" />
                    <span>Start: {formatShortDate(displayedSchedule.startedAt)}</span>
                  </div>
                </div>

                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#848E9C]">
                    Stop Target ({displayedSchedule.cycleDays}D)
                  </div>
                  <div className="text-lg font-extrabold font-mono text-[#F0B90B] mt-1">
                    {displayedSchedule.cappedRoiPct.toFixed(2)}% STOP
                  </div>
                  <div className="text-[10px] font-mono text-[#848E9C] mt-0.5">
                    Avg {displayedSchedule.avgDailyRoiPct.toFixed(3)}% / trading day
                  </div>
                </div>

                <div className="bg-[#0B0E11] border border-[#0ECB81]/40 rounded-xl p-3.5">
                  <div className="text-[11px] text-[#0ECB81]">
                    Generated So Far (Day {displayedSchedule.activeDay}/{displayedSchedule.cycleDays})
                  </div>
                  <div className="text-lg font-extrabold font-mono text-[#0ECB81] mt-1">
                    +{displayedSchedule.accruedNetProfitUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    USDT
                  </div>
                  <div className="text-[10px] font-mono text-[#EAECEF] mt-0.5">
                    {displayedSchedule.accruedRoiPct.toFixed(2)}% accrued ({displayedSchedule.accruedProgressPct}%)
                  </div>
                </div>

                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#848E9C]">Full Cycle Trading Profit</div>
                  <div className="text-lg font-extrabold font-mono text-[#0ECB81] mt-1">
                    +{displayedSchedule.totalNetProfitUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    USDT
                  </div>
                  <div className="text-[10px] font-mono text-[#848E9C] mt-0.5">
                    Gross +{displayedSchedule.totalGrossProfitUsdt.toFixed(2)}
                    {displayedSchedule.adminFeePct > 0
                      ? ` · Fee -${displayedSchedule.totalAdminFeeUsdt.toFixed(2)} (${displayedSchedule.adminFeePct}%)`
                      : ' · 0% Fee'}
                  </div>
                </div>

                <div className="bg-[#0B0E11] border border-[#F0B90B]/40 rounded-xl p-3.5 col-span-2 md:col-span-1">
                  <div className="text-[11px] text-[#F0B90B]">Total Cycle Payout</div>
                  <div className="text-lg font-extrabold font-mono text-[#EAECEF] mt-1">
                    {displayedSchedule.totalNetReturnUsdt.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    USDT
                  </div>
                  <div className="text-[10px] font-mono text-[#848E9C] mt-0.5">
                    Stops: {formatShortDate(displayedSchedule.maturesAt)}
                  </div>
                </div>
              </div>

              {/* Multi-Day Progressive Revenue Distribution Chart */}
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[#EAECEF]">
                      Progressive Multi-Day AI Trading Generation ({displayedSchedule.cycleDays} Days ·{' '}
                      {displayedSchedule.completedDays} Completed, {displayedSchedule.remainingDays} Remaining)
                    </div>
                    <div className="text-[11px] text-[#848E9C]">
                      Each bar represents one day of AI bot execution. Profit accrues gradually from Day 1 through Day{' '}
                      {displayedSchedule.cycleDays} until reaching the {displayedSchedule.cappedRoiPct}% cap.
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-[10px] font-mono">
                    <span className="inline-flex items-center gap-1 text-[#0ECB81]">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#0ECB81]" /> Completed
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#F0B90B]">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#F0B90B]" /> Trading Live
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#848E9C]">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#2B3139]" /> Scheduled
                    </span>
                  </div>
                </div>

                {/* Overall Progress Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-[#848E9C]">
                      Contract {displayedSchedule.contractNumber} · Elapsed {displayedSchedule.elapsedDays.toFixed(2)} /{' '}
                      {displayedSchedule.cycleDays} days
                    </span>
                    <span className="text-[#0ECB81] font-bold">
                      {displayedSchedule.accruedProgressPct}% of {displayedSchedule.cycleDays}-Day Cycle
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#181A20] border border-[#2B3139] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#0ECB81] to-[#F0B90B] transition-all duration-500"
                      style={{ width: `${displayedSchedule.accruedProgressPct}%` }}
                    />
                  </div>
                </div>

                {/* Day-by-Day Bar Chart */}
                <div className="flex items-end gap-[2px] sm:gap-1 h-24 pt-2 overflow-x-auto">
                  {displayedSchedule.dailyEntries.map((entry) => {
                    const heightPct = Math.max(
                      18,
                      Math.round((entry.dailyNetProfitUsdt / maxDailyNetInSchedule) * 100)
                    );
                    const barColor =
                      entry.status === 'COMPLETED'
                        ? 'bg-[#0ECB81]'
                        : entry.status === 'TRADING_LIVE'
                        ? 'bg-[#F0B90B]'
                        : 'bg-[#2B3139]';
                    return (
                      <div
                        key={entry.day}
                        title={`Day ${entry.day} (${formatShortDate(entry.dateIso)}): +${entry.dailyNetProfitUsdt.toFixed(
                          2
                        )} USDT net (+${entry.dailyRoiPct.toFixed(2)}%) · Cumulative: +${entry.cumulativeNetProfitUsdt.toFixed(
                          2
                        )} USDT (${entry.cumulativeRoiPct.toFixed(2)}%) [${entry.status}]`}
                        className="flex-1 min-w-[6px] h-full flex flex-col justify-end group"
                      >
                        <div
                          className={`w-full rounded-t-xs ${barColor} transition-all group-hover:opacity-80`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between text-[10px] font-mono text-[#848E9C]">
                  <span>Day 1 ({formatShortDate(displayedSchedule.startedAt)})</span>
                  <span>
                    Day {Math.ceil(displayedSchedule.cycleDays / 2)} (Mid-Cycle)
                  </span>
                  <span>
                    Day {displayedSchedule.cycleDays} ({formatShortDate(displayedSchedule.maturesAt)} · Max{' '}
                    {displayedSchedule.cappedRoiPct}%)
                  </span>
                </div>
              </div>

              {/* Day-by-Day AI Bot Trading Process Table */}
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#EAECEF]">
                      Day-by-Day AI Bot Trading Schedule ({displayedSchedule.dailyEntries.length} Trading Days)
                    </h3>
                    <p className="text-[11px] text-[#848E9C]">
                      8–10 live-market trades per day (2–3 loss trades, 6–8 profit trades) generating +{displayedSchedule.totalNetProfitUsdt.toFixed(2)}{' '}
                      USDT net (+{displayedSchedule.cappedRoiPct}% capped) over {displayedSchedule.cycleDays} days. Click any completed/live day to filter its executed orders below.
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(['ALL', 'ACTIVE_DONE', 'SCHEDULED'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setDayFilter(f)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                          dayFilter === f
                            ? 'bg-[#F0B90B] text-[#0B0E11]'
                            : 'bg-[#181A20] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
                        }`}
                      >
                        {f === 'ALL'
                          ? `All (${displayedSchedule.dailyEntries.length})`
                          : f === 'ACTIVE_DONE'
                          ? 'Completed & Live'
                          : 'Scheduled'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-[#181A20] text-[#848E9C] border-b border-[#2B3139] z-10">
                      <tr>
                        <th className="text-left px-3.5 py-2.5 font-medium">Day</th>
                        <th className="text-left px-3 py-2.5 font-medium">Date</th>
                        <th className="text-left px-3 py-2.5 font-medium">AI Pairs &amp; Strategy</th>
                        <th className="text-center px-2.5 py-2.5 font-medium">Trades (8–10/Day)</th>
                        <th className="text-right px-3 py-2.5 font-medium">Wins / Losses</th>
                        <th className="text-right px-3 py-2.5 font-medium">Daily %</th>
                        <th className="text-right px-3 py-2.5 font-medium">Daily Net</th>
                        <th className="text-right px-3 py-2.5 font-medium">Cumulative Net</th>
                        <th className="text-right px-3 py-2.5 font-medium">Cum. % / Stop</th>
                        <th className="text-right px-3.5 py-2.5 font-medium">Account Value</th>
                        <th className="text-right px-3.5 py-2.5 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                      {filteredDailyEntries.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="px-4 py-6 text-center font-sans text-[#848E9C]">
                            No trading days match this filter.
                          </td>
                        </tr>
                      ) : (
                        filteredDailyEntries.map((entry) => {
                          const isFinalStopDay =
                            entry.day === displayedSchedule.cycleDays &&
                            displayedSchedule.tradingStopped;
                          const isSelectedDay = selectedDayFilter === entry.day;
                          return (
                            <tr
                              key={entry.day}
                              onClick={() => {
                                if (yieldMode === 'LIVE' && entry.status !== 'SCHEDULED') {
                                  setSelectedDayFilter((prev) => (prev === entry.day ? null : entry.day));
                                  setBotPage(1);
                                }
                              }}
                              className={`cursor-pointer transition-colors ${
                                isSelectedDay
                                  ? 'bg-[#F0B90B]/20'
                                  : entry.status === 'TRADING_LIVE'
                                  ? 'bg-[#F0B90B]/10'
                                  : isFinalStopDay
                                  ? 'bg-[#F6465D]/5 hover:bg-[#181A20]'
                                  : entry.status === 'COMPLETED'
                                  ? 'hover:bg-[#181A20]'
                                  : 'opacity-75 hover:bg-[#181A20]'
                              }`}
                            >
                              <td className="px-3.5 py-2.5 font-bold text-[#F0B90B] whitespace-nowrap">
                                Day {entry.day}/{displayedSchedule.cycleDays}
                              </td>
                              <td className="px-3 py-2.5 text-[#848E9C] whitespace-nowrap">
                                {formatShortDate(entry.dateIso)}
                              </td>
                              <td className="px-3 py-2.5 font-sans">
                                <div className="font-semibold text-[#EAECEF]">
                                  {entry.pairsTraded.join(' · ')}
                                </div>
                                <div className="text-[10px] text-[#848E9C]">{entry.strategyName}</div>
                              </td>
                              <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                                <span className="text-[#0ECB81] font-bold">{entry.winningTrades}W</span>
                                <span className="text-[#848E9C] mx-1">/</span>
                                <span className="text-[#F6465D] font-bold">{entry.losingTrades}L</span>
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <span className="text-[#0ECB81]">+{entry.grossWinsUsdt.toFixed(2)}</span>
                                <span className="text-[#848E9C] mx-1">/</span>
                                <span className="text-[#F6465D]">-{entry.grossLossesUsdt.toFixed(2)}</span>
                              </td>
                              <td className="px-3 py-2.5 text-right text-[#0ECB81] font-bold">
                                +{entry.dailyRoiPct.toFixed(2)}%
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold text-[#0ECB81]">
                                +{entry.dailyNetProfitUsdt.toFixed(2)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold text-[#0ECB81]">
                                +{entry.cumulativeNetProfitUsdt.toFixed(2)} USDT
                              </td>
                              <td className="px-3 py-2.5 text-right text-[#F0B90B]">
                                {entry.cumulativeRoiPct.toFixed(2)}% / {displayedSchedule.cappedRoiPct}%
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                                {entry.cumulativeReturnUsdt.toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                USDT
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                {isFinalStopDay ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold">
                                    STOPPED ({displayedSchedule.cappedRoiPct}%)
                                  </span>
                                ) : entry.status === 'COMPLETED' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold">
                                    <CheckCircle2 className="w-3 h-3" />
                                    COMPLETED
                                  </span>
                                ) : entry.status === 'TRADING_LIVE' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F0B90B]/20 text-[#F0B90B] text-[10px] font-bold">
                                    <Clock className="w-3 h-3" />
                                    LIVE {Math.round(entry.progressRatio * 100)}%
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-[#2B3139] text-[#848E9C] text-[10px] font-bold">
                                    SCHEDULED
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Bot Parameters & Multi-Pair Basket */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#EAECEF]">Strategy Configuration</h2>

          <div>
            <label className="block text-xs text-[#848E9C] mb-1.5">AI Strategy Model</label>
            <select
              value={botConfig.strategy}
              onChange={(e) => onUpdateConfig({ strategy: e.target.value as BotConfig['strategy'] })}
              className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-semibold text-[#EAECEF] outline-none"
            >
              {STRATEGIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#848E9C] mb-1.5">Allocation / Trade (USDT)</label>
              <input
                type="number"
                min={25}
                max={2500}
                step={25}
                value={botConfig.allocationPerTradeUsd}
                onChange={(e) =>
                  onUpdateConfig({ allocationPerTradeUsd: Math.max(25, Number(e.target.value) || 100) })
                }
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-[#848E9C] mb-1.5">Risk Profile</label>
              <select
                value={botConfig.riskMode}
                onChange={(e) => onUpdateConfig({ riskMode: e.target.value as BotConfig['riskMode'] })}
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-semibold text-[#EAECEF] outline-none"
              >
                <option value="Conservative">Conservative</option>
                <option value="Balanced">Balanced</option>
                <option value="Aggressive">Aggressive</option>
              </select>
            </div>
          </div>

          <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5 text-xs text-[#848E9C] space-y-1">
            <div className="font-semibold text-[#EAECEF]">Live-Market Execution &amp; Auto-Stop Active</div>
            <p>
              Executes <strong className="text-[#EAECEF]">8–10 live-market trades per day</strong> (<strong className="text-[#0ECB81]">6–8 Profit</strong> / <strong className="text-[#F6465D]">2–3 Loss</strong>) at exact live market Buy &amp; Sell prices with itemized Trading &amp; Platform fees. Auto-stops at <strong className="text-[#F0B90B]">54% (56D)</strong>, <strong className="text-[#F0B90B]">24% (28D)</strong>, <strong className="text-[#F0B90B]">10% (14D)</strong>, or <strong className="text-[#F0B90B]">4% (7D)</strong>.
            </p>
          </div>
        </div>

        {/* Multi-Pair Rotation Basket */}
        <div className="lg:col-span-7 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-[#EAECEF]">
              Multi-Pair Execution Basket ({botConfig.activePairs.length} Active)
            </h2>
            <span className="text-xs text-[#848E9C]">Tap pairs to include/exclude</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-[250px] overflow-y-auto pr-1">
            {tickers.slice(0, 24).map((pair) => {
              const active = botConfig.activePairs.includes(pair.symbol);
              return (
                <button
                  key={pair.symbol}
                  type="button"
                  onClick={() => togglePair(pair.symbol)}
                  className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-[#F0B90B] bg-[#F0B90B]/10 text-[#EAECEF]'
                      : 'border-[#2B3139] bg-[#0B0E11] text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  <div className="text-xs font-bold">{pair.displayPair}</div>
                  <div className="text-[11px] font-mono text-[#848E9C]">
                    {formatPrice(pair.price)} {pair.quoteAsset}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* AI Bot Execution History */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#EAECEF]">
              AI Bot Live-Market Order History ({botOrders.length}
              {selectedDayFilter !== null ? ` · Day ${selectedDayFilter} Filter` : ''})
            </h2>
            <p className="text-xs text-[#848E9C]">
              Click any order to inspect Order #, Date &amp; Time, Live Buy &amp; Sell Prices, Trading Fee, and Platform Fee
            </p>
          </div>
          {selectedDayFilter !== null && (
            <button
              type="button"
              onClick={() => {
                setSelectedDayFilter(null);
                setBotPage(1);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#F0B90B] text-[#0B0E11] text-xs font-bold cursor-pointer"
            >
              Show All Cycle Days
            </button>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
              <tr>
                <th className="text-left px-3.5 py-3 font-medium">Order #</th>
                <th className="text-left px-3 py-3 font-medium">Date &amp; Time</th>
                <th className="text-left px-3 py-3 font-medium">Pair</th>
                <th className="text-right px-3 py-3 font-medium">Buy Price</th>
                <th className="text-right px-3 py-3 font-medium">Sell Price</th>
                <th className="text-right px-3 py-3 font-medium">Qty / Capital</th>
                <th className="text-right px-3 py-3 font-medium">Trade + Platform Fee</th>
                <th className="text-right px-3.5 py-3 font-medium">Profit / Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
              {pagedBotOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center font-sans text-xs text-[#848E9C]">
                    No executed AI Bot trades yet. Start a Smart Yield cycle or run an AI cycle to execute live-market trades.
                  </td>
                </tr>
              ) : (
                pagedBotOrders.map((ord) => {
                  const isProfit = ord.netProfitUsd >= 0;
                  const buyP = ord.buyPrice || ord.avgPrice;
                  const sellP = ord.sellPrice || ord.avgPrice;
                  const tFee = typeof ord.tradingFeeUsd === 'number' ? ord.tradingFeeUsd : ord.feeUsd * 0.6;
                  const pFee = typeof ord.platformFeeUsd === 'number' ? ord.platformFeeUsd : ord.feeUsd * 0.4;
                  return (
                    <tr
                      key={ord.id}
                      onClick={() => onInspectOrder(ord)}
                      className="hover:bg-[#2B3139]/40 cursor-pointer transition-colors"
                    >
                      <td className="px-3.5 py-3">
                        <div className="text-[#EAECEF] font-semibold">{ord.orderNumber}</div>
                        {ord.cycleContractNumber && (
                          <div className="text-[10px] font-sans text-[#848E9C]">
                            {ord.cycleContractNumber} · Day {ord.cycleDay}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[#848E9C] whitespace-nowrap">
                        {formatDateTime(ord.executedAt || ord.createdAt)}
                      </td>
                      <td className="px-3 py-3 font-sans">
                        <div className="font-bold text-[#EAECEF]">{ord.displayPair}</div>
                        <div className="text-[10px] text-[#848E9C]">{ord.orderType}</div>
                      </td>
                      <td className="px-3 py-3 text-right text-[#0ECB81] whitespace-nowrap">
                        {formatPrice(buyP)} {ord.quoteAsset}
                      </td>
                      <td className={`px-3 py-3 text-right whitespace-nowrap ${sellP >= buyP ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {formatPrice(sellP)} {ord.quoteAsset}
                      </td>
                      <td className="px-3 py-3 text-right text-[#EAECEF] whitespace-nowrap">
                        <div>{formatQty(ord.filledQty)} {ord.baseAsset}</div>
                        <div className="text-[10px] text-[#848E9C]">{formatQuoteAmount(ord.totalUsd, ord.quoteAsset)}</div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="text-[#F0B90B]">{formatQuoteAmount(ord.feeUsd, ord.feeAsset, false, 4)}</div>
                        <div className="text-[10px] text-[#848E9C]">
                          T:{tFee.toFixed(3)} · P:{pFee.toFixed(3)}
                        </div>
                      </td>
                      <td className={`px-3.5 py-3 text-right font-bold whitespace-nowrap ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        <div>{formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}</div>
                        <div className="text-[10px]">
                          {ord.pnlPct >= 0 ? '+' : ''}
                          {ord.pnlPct.toFixed(2)}%
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-[#2B3139]">
          {pagedBotOrders.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#848E9C]">
              No executed AI Bot trades yet.
            </div>
          ) : (
            pagedBotOrders.map((ord) => {
              const isProfit = ord.netProfitUsd >= 0;
              const buyP = ord.buyPrice || ord.avgPrice;
              const sellP = ord.sellPrice || ord.avgPrice;
              const tFee = typeof ord.tradingFeeUsd === 'number' ? ord.tradingFeeUsd : ord.feeUsd * 0.6;
              const pFee = typeof ord.platformFeeUsd === 'number' ? ord.platformFeeUsd : ord.feeUsd * 0.4;
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onInspectOrder(ord)}
                  className="w-full text-left p-4 hover:bg-[#2B3139]/30 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-[#EAECEF]">{ord.displayPair}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            isProfit ? 'bg-[#0ECB81]/15 text-[#0ECB81]' : 'bg-[#F6465D]/15 text-[#F6465D]'
                          }`}
                        >
                          {isProfit ? 'PROFIT' : 'LOSS'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[#848E9C] mt-0.5">
                        {ord.orderNumber}
                        {ord.cycleContractNumber ? ` · Day ${ord.cycleDay}` : ''}
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className={`text-base font-bold ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}
                      </div>
                      <div className={`text-[11px] ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {ord.pnlPct >= 0 ? '+' : ''}
                        {ord.pnlPct.toFixed(2)}%
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-3 pt-2.5 border-t border-[#2B3139]/60 text-xs font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-[#848E9C] font-sans">Buy Price</span>
                      <span className="text-[#0ECB81]">{formatPrice(buyP)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#848E9C] font-sans">Sell Price</span>
                      <span className={sellP >= buyP ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                        {formatPrice(sellP)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#848E9C] font-sans">Trade Fee</span>
                      <span className="text-[#F0B90B]">{tFee.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#848E9C] font-sans">Platform Fee</span>
                      <span className="text-[#F0B90B]">{pFee.toFixed(4)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between mt-2 text-[11px] text-[#848E9C]">
                    <span className="font-mono">{formatDateTime(ord.executedAt || ord.createdAt)}</span>
                    <span className="inline-flex items-center gap-0.5 text-[#F0B90B]">
                      Inspect <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {botTotalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#2B3139] bg-[#0B0E11]/50 flex items-center justify-between text-xs">
            <span className="text-[#848E9C] font-mono">
              Page {safeBotPage} of {botTotalPages} ({botOrders.length} trades)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeBotPage <= 1}
                onClick={() => setBotPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181A20] border border-[#2B3139] text-[#EAECEF] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={safeBotPage >= botTotalPages}
                onClick={() => setBotPage((p) => Math.min(botTotalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181A20] border border-[#2B3139] text-[#EAECEF] disabled:opacity-40 cursor-pointer"
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
