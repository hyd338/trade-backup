import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Fuel,
  Layers,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
  Zap,
} from 'lucide-react';
import type {
  AdminBackOfficeSnapshot,
  AdminLevelRoiPayoutRow,
  AdminYieldReportRow,
  BscNetworkMode,
  BscTreasuryConfig,
  BscTreasuryLiveBalances,
} from '../types/trading';
import { apiFetch } from '../utils/api';
import { formatDateTime } from '../utils/format';
import { QrCodeCanvas } from './QrCodeCanvas';

interface AdminBscTreasuryPanelProps {
  snapshot: AdminBackOfficeSnapshot;
  onSnapshotUpdated: (snapshot: AdminBackOfficeSnapshot) => void;
}

type QueueFilter = 'T1_AND_READY' | 'READY_NOW' | 'NEXT_72H' | 'ALL_ACTIVE' | 'ONCHAIN_PAID';
type LevelPayoutFilter = 'MANUAL_NEEDED' | 'AUTO_QUEUE' | 'PAID' | 'ALL';

function formatCountdown(maturesAtIso: string, nowMs: number): {
  text: string;
  msRemaining: number;
  matured: boolean;
  within24h: boolean;
  within72h: boolean;
} {
  const diff = new Date(maturesAtIso).getTime() - nowMs;
  if (diff <= 0) {
    return { text: 'MATURED · READY NOW', msRemaining: diff, matured: true, within24h: true, within72h: true };
  }
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    text: `${pad(days)}d : ${pad(hours)}h : ${pad(minutes)}m : ${pad(seconds)}s`,
    msRemaining: diff,
    matured: false,
    within24h: diff <= 86_400_000,
    within72h: diff <= 3 * 86_400_000,
  };
}

function shortAddr(addr: string | undefined): string {
  if (!addr) return '—';
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
}

export const AdminBscTreasuryPanel: React.FC<AdminBscTreasuryPanelProps> = ({
  snapshot,
  onSnapshotUpdated,
}) => {
  const initialConfig: BscTreasuryConfig = snapshot.bscTreasuryConfig || {
    enabled: false,
    network: 'BSC_MAINNET',
    rpcUrl: 'https://bsc-dataseed1.binance.org',
    usdtContractAddress: '0x55d398326f99059fF775485246999027B3197955',
    usdtDecimals: 18,
    companyDepositAddress: '',
    hotWalletAddress: snapshot.bscSignerAddress || '',
    minConfirmations: 3,
    autoPayoutOnMaturity: false,
    updatedAt: new Date().toISOString(),
  };

  const [configDraft, setConfigDraft] = useState<BscTreasuryConfig>(initialConfig);
  const [liveBalances, setLiveBalances] = useState<BscTreasuryLiveBalances | null>(null);
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('T1_AND_READY');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [manualTxOrderId, setManualTxOrderId] = useState<string | null>(null);
  const [manualTxHashInput, setManualTxHashInput] = useState('');
  const [allowEarlyPayout, setAllowEarlyPayout] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Level-Wise ROI-on-ROI Automatic & Manual Payout Queue State
  const [levelFilter, setLevelFilter] = useState<LevelPayoutFilter>('MANUAL_NEEDED');
  const [busyLevelCommId, setBusyLevelCommId] = useState<string | null>(null);
  const [openManualLevelId, setOpenManualLevelId] = useState<string | null>(null);
  const [levelManualWalletInput, setLevelManualWalletInput] = useState('');
  const [levelManualTxHashInput, setLevelManualTxHashInput] = useState('');
  const [levelManualNoteInput, setLevelManualNoteInput] = useState('');

  useEffect(() => {
    if (snapshot.bscTreasuryConfig) {
      setConfigDraft(snapshot.bscTreasuryConfig);
    }
  }, [snapshot.bscTreasuryConfig]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const refreshLiveBalances = useCallback(async () => {
    setBalancesLoading(true);
    try {
      const res = await apiFetch<{ config: BscTreasuryConfig; balances: BscTreasuryLiveBalances }>(
        '/api/admin/bsc/status'
      );
      setLiveBalances(res.balances);
      setConfigDraft(res.config);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to fetch live BSC balances.',
      });
    } finally {
      setBalancesLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshLiveBalances().catch(() => undefined);
  }, [refreshLiveBalances]);

  const explorerBase =
    configDraft.network === 'BSC_TESTNET' ? 'https://testnet.bscscan.com' : 'https://bscscan.com';

  // Compute T-1 Day (Next 24h), Overdue Ready Now, Next 72h, and All Active Liquidity Requirements
  const liquidityMetrics = useMemo(() => {
    const rows = snapshot.yieldAllReport || [];
    const activeOrders = rows.filter((r) => r.status === 'ACTIVE');
    const paidOnChainOrders = rows.filter((r) => r.payoutStatus === 'ONCHAIN_PAID' && r.payoutTxHash);

    let readyNowCount = 0;
    let readyNowCapital = 0;
    let readyNowProfit = 0;
    let readyNowTotal = 0;

    let next24hCount = 0;
    let next24hCapital = 0;
    let next24hProfit = 0;
    let next24hTotal = 0;

    let next72hCount = 0;
    let next72hTotal = 0;

    let allActiveCapital = 0;
    let allActiveProfit = 0;
    let allActiveTotal = 0;

    for (const r of activeOrders) {
      const diff = new Date(r.maturesAt).getTime() - nowMs;
      const netProfit = Math.max(0, Number((r.netReturnUsdt - r.principalUsdt).toFixed(2)));
      allActiveCapital += r.principalUsdt;
      allActiveProfit += netProfit;
      allActiveTotal += r.netReturnUsdt;

      if (diff <= 0) {
        readyNowCount += 1;
        readyNowCapital += r.principalUsdt;
        readyNowProfit += netProfit;
        readyNowTotal += r.netReturnUsdt;
      } else if (diff <= 86_400_000) {
        next24hCount += 1;
        next24hCapital += r.principalUsdt;
        next24hProfit += netProfit;
        next24hTotal += r.netReturnUsdt;
      }

      if (diff <= 3 * 86_400_000) {
        next72hCount += 1;
        next72hTotal += r.netReturnUsdt;
      }
    }

    const t1RequiredUsdt = Number((readyNowTotal + next24hTotal).toFixed(2));
    const hotUsdt = liveBalances?.hotWalletUsdtBalance ?? 0;
    const shortfallUsdt = Math.max(0, Number((t1RequiredUsdt - hotUsdt).toFixed(2)));
    const isShortfall = t1RequiredUsdt > 0 && shortfallUsdt > 0.01;
    const lowGasBnb = Boolean(
      liveBalances?.rpcConnected &&
        liveBalances.hotWalletAddress &&
        liveBalances.hotWalletBnbBalance < 0.00005
    );

    return {
      activeOrders,
      paidOnChainOrders,
      readyNowCount,
      readyNowCapital: Number(readyNowCapital.toFixed(2)),
      readyNowProfit: Number(readyNowProfit.toFixed(2)),
      readyNowTotal: Number(readyNowTotal.toFixed(2)),
      next24hCount,
      next24hCapital: Number(next24hCapital.toFixed(2)),
      next24hProfit: Number(next24hProfit.toFixed(2)),
      next24hTotal: Number(next24hTotal.toFixed(2)),
      t1Count: readyNowCount + next24hCount,
      t1RequiredUsdt,
      next72hCount,
      next72hTotal: Number(next72hTotal.toFixed(2)),
      allActiveCapital: Number(allActiveCapital.toFixed(2)),
      allActiveProfit: Number(allActiveProfit.toFixed(2)),
      allActiveTotal: Number(allActiveTotal.toFixed(2)),
      hotUsdt,
      shortfallUsdt,
      isShortfall,
      lowGasBnb,
    };
  }, [snapshot.yieldAllReport, nowMs, liveBalances]);

  const queueRows: AdminYieldReportRow[] = useMemo(() => {
    const all = snapshot.yieldAllReport || [];
    const sortedActive = all
      .filter((r) => r.status === 'ACTIVE')
      .sort((a, b) => new Date(a.maturesAt).getTime() - new Date(b.maturesAt).getTime());

    if (queueFilter === 'READY_NOW') {
      return sortedActive.filter((r) => new Date(r.maturesAt).getTime() <= nowMs);
    }
    if (queueFilter === 'T1_AND_READY') {
      return sortedActive.filter((r) => new Date(r.maturesAt).getTime() - nowMs <= 86_400_000);
    }
    if (queueFilter === 'NEXT_72H') {
      return sortedActive.filter((r) => new Date(r.maturesAt).getTime() - nowMs <= 3 * 86_400_000);
    }
    if (queueFilter === 'ONCHAIN_PAID') {
      return all
        .filter((r) => r.payoutStatus === 'ONCHAIN_PAID' && r.payoutTxHash)
        .sort(
          (a, b) =>
            new Date(b.payoutPaidAt || b.settledAt || 0).getTime() -
            new Date(a.payoutPaidAt || a.settledAt || 0).getTime()
        );
    }
    return sortedActive;
  }, [snapshot.yieldAllReport, queueFilter, nowMs]);

  const levelPayoutMetrics = useMemo(() => {
    const all = snapshot.levelRoiPayoutReport || [];
    const manualNeeded = all.filter((r) => r.status === 'PENDING_WALLET');
    const autoQueue = all.filter((r) => r.status === 'PENDING_PAYOUT');
    const paidOnChain = all.filter(
      (r) => r.status === 'CREDITED' && r.payoutStatus === 'ONCHAIN_PAID'
    );
    const paidManual = all.filter(
      (r) => r.status === 'CREDITED' && r.payoutStatus === 'MANUAL_PAID'
    );
    const sumUsdt = (rows: AdminLevelRoiPayoutRow[]) =>
      Number(rows.reduce((s, r) => s + (r.netCommissionUsdt || 0), 0).toFixed(2));
    return {
      all,
      manualNeededCount: manualNeeded.length,
      manualNeededUsdt: sumUsdt(manualNeeded),
      autoQueueCount: autoQueue.length,
      autoQueueUsdt: sumUsdt(autoQueue),
      paidOnChainCount: paidOnChain.length,
      paidOnChainUsdt: sumUsdt(paidOnChain),
      paidManualCount: paidManual.length,
      paidManualUsdt: sumUsdt(paidManual),
    };
  }, [snapshot.levelRoiPayoutReport]);

  const filteredLevelPayoutRows: AdminLevelRoiPayoutRow[] = useMemo(() => {
    const all = snapshot.levelRoiPayoutReport || [];
    if (levelFilter === 'MANUAL_NEEDED') {
      return all.filter((r) => r.status === 'PENDING_WALLET');
    }
    if (levelFilter === 'AUTO_QUEUE') {
      return all.filter((r) => r.status === 'PENDING_PAYOUT');
    }
    if (levelFilter === 'PAID') {
      return all.filter(
        (r) =>
          r.status === 'CREDITED' &&
          (r.payoutStatus === 'ONCHAIN_PAID' || r.payoutStatus === 'MANUAL_PAID')
      );
    }
    return all;
  }, [snapshot.levelRoiPayoutReport, levelFilter]);

  const handleExecuteLevelPayout = async (
    row: AdminLevelRoiPayoutRow,
    mode: 'HOT_WALLET_AUTO' | 'MANUAL_TXHASH' | 'MANUAL_MARK_PAID',
    opts?: { targetWalletAddress?: string; manualTxHash?: string; manualNote?: string }
  ) => {
    setBusyLevelCommId(row.id);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        payout: {
          mode: string;
          txHash?: string;
          destinationAddress?: string;
          amountUsdt: number;
        };
        snapshot: AdminBackOfficeSnapshot;
        balances?: BscTreasuryLiveBalances;
      }>('/api/admin/bsc/level-payout', {
        method: 'POST',
        body: JSON.stringify({
          recipientUserId: row.recipientUserId,
          commissionId: row.id,
          mode,
          targetWalletAddress: opts?.targetWalletAddress?.trim() || undefined,
          manualTxHash: opts?.manualTxHash?.trim() || undefined,
          manualNote: opts?.manualNote?.trim() || undefined,
        }),
      });
      onSnapshotUpdated(res.snapshot);
      if (res.balances) {
        setLiveBalances(res.balances);
      }
      setOpenManualLevelId(null);
      setLevelManualWalletInput('');
      setLevelManualTxHashInput('');
      setLevelManualNoteInput('');
      setFeedback({
        type: 'ok',
        text:
          mode === 'MANUAL_MARK_PAID'
            ? `Marked Level ${row.level} ROI-on-ROI (${row.netCommissionUsdt.toFixed(2)} USDT) as Admin Manual Paid for ${row.recipientUid}.`
            : mode === 'MANUAL_TXHASH'
            ? `Verified on-chain BEP20 payout (${res.payout.amountUsdt.toFixed(2)} USDT) for ${row.recipientUid} (Tx: ${res.payout.txHash?.slice(0, 14)}...).`
            : `Sent ${res.payout.amountUsdt.toFixed(2)} USDT Level ${row.level} ROI-on-ROI via Hot Wallet to ${row.recipientUid} (${shortAddr(res.payout.destinationAddress)}) Tx: ${res.payout.txHash?.slice(0, 14)}...`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to execute Level ROI-on-ROI payout.',
      });
    } finally {
      setBusyLevelCommId(null);
    }
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        config: BscTreasuryConfig;
        balances: BscTreasuryLiveBalances;
        snapshot: AdminBackOfficeSnapshot;
      }>('/api/admin/bsc/config', {
        method: 'POST',
        body: JSON.stringify({
          ...configDraft,
          rootUid: snapshot.selectedRootUid,
        }),
      });
      setConfigDraft(res.config);
      setLiveBalances(res.balances);
      onSnapshotUpdated(res.snapshot);
      setFeedback({
        type: 'ok',
        text: res.config.enabled
          ? `Live BEP20 Treasury Saved! All member Deposit pages now show Real Company BEP20 Address ${res.config.companyDepositAddress}.`
          : 'BSC Treasury configuration saved.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save BSC Treasury config.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleExecutePayout = async (
    row: AdminYieldReportRow,
    manualTxHash?: string
  ) => {
    setBusyOrderId(row.id);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        payout: {
          txHash: string;
          destinationAddress: string;
          amountUsdt: number;
          mode: 'HOT_WALLET_AUTO' | 'MANUAL_VERIFIED';
        };
        snapshot: AdminBackOfficeSnapshot;
        balances?: BscTreasuryLiveBalances;
      }>('/api/admin/bsc/payout', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: row.userId,
          orderId: row.id,
          manualTxHash: manualTxHash?.trim() || undefined,
          forceBeforeMaturity: allowEarlyPayout,
          rootUid: snapshot.selectedRootUid,
        }),
      });
      onSnapshotUpdated(res.snapshot);
      if (res.balances) {
        setLiveBalances(res.balances);
      }
      setManualTxOrderId(null);
      setManualTxHashInput('');
      setFeedback({
        type: 'ok',
        text: `${
          res.payout.mode === 'HOT_WALLET_AUTO'
            ? 'Automated Hot Wallet Payout Sent!'
            : 'Manual BEP20 Payout Verified On-Chain!'
        } ${res.payout.amountUsdt.toFixed(2)} USDT sent to ${res.payout.destinationAddress} (Tx: ${res.payout.txHash.slice(0, 14)}...).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'On-chain payout failed.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/35 text-[#0ECB81]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/35 text-[#F6465D]'
          }`}
        >
          <span className="break-all">{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* STEP 3: T-1 DAY PRE-FUNDING LIQUIDITY ALERT BANNER */}
      {liquidityMetrics.isShortfall ? (
        <div className="rounded-2xl border-2 border-[#F6465D] bg-gradient-to-r from-[#F6465D]/15 via-[#181A20] to-[#181A20] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-[#F6465D] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs sm:text-sm font-extrabold text-[#F6465D] uppercase tracking-wide">
                T-1 Day Pre-Funding Deficit Alert — Load Hot Wallet Before Maturity
              </div>
              <div className="text-xs text-[#EAECEF]">
                <strong>{liquidityMetrics.t1Count}</strong> investment contract(s) mature within 24 hours (or are ready now), requiring{' '}
                <strong className="font-mono text-[#F0B90B]">
                  {liquidityMetrics.t1RequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </strong>{' '}
                (Capital + Profit). Live Hot Wallet balance is{' '}
                <strong className="font-mono text-[#EAECEF]">
                  {liquidityMetrics.hotUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </strong>
                .
              </div>
              <div className="text-xs font-bold text-[#F6465D] font-mono">
                Required Top-Up Today: +{liquidityMetrics.shortfallUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT (BEP20)
                {liveBalances?.hotWalletAddress && ` → ${liveBalances.hotWalletAddress}`}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={refreshLiveBalances}
            disabled={balancesLoading}
            className="h-9 px-4 rounded-xl bg-[#F6465D] hover:bg-[#F6465D]/90 text-white font-bold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${balancesLoading ? 'animate-spin' : ''}`} />
            Re-Check Hot Wallet Balance
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#0ECB81]/40 bg-gradient-to-r from-[#0ECB81]/10 via-[#181A20] to-[#181A20] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-6 h-6 text-[#0ECB81] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="text-xs sm:text-sm font-extrabold text-[#0ECB81] uppercase tracking-wide">
                T-1 Day Liquidity Status: Covered ({liquidityMetrics.t1Count} Due Within 24h)
              </div>
              <div className="text-xs text-[#EAECEF]">
                Tomorrow&apos;s T-1 payout obligation is{' '}
                <strong className="font-mono text-[#F0B90B]">
                  {liquidityMetrics.t1RequiredUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </strong>{' '}
                vs. live Hot Wallet balance{' '}
                <strong className="font-mono text-[#0ECB81]">
                  {liquidityMetrics.hotUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </strong>
                .
                {liquidityMetrics.lowGasBnb && (
                  <span className="ml-2 text-[#F0B90B] font-bold">
                    Warning: Low BNB Gas ({liveBalances?.hotWalletBnbBalance.toFixed(6)} BNB) — load 0.001+ BNB for BEP20 transfer fees.
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={refreshLiveBalances}
            disabled={balancesLoading}
            className="h-9 px-4 rounded-xl bg-[#0B0E11] border border-[#2B3139] hover:border-[#0ECB81] text-xs font-bold text-[#0ECB81] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${balancesLoading ? 'animate-spin' : ''}`} />
            Refresh Live BSC Balances
          </button>
        </div>
      )}

      {/* LIVE TREASURY & T-1 LIQUIDITY KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
        <div className="bg-[#181A20] border border-[#0ECB81]/35 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-sans text-[#848E9C]">
            <span>Payout Hot Wallet (Live BSC)</span>
            <Fuel className="w-3.5 h-3.5 text-[#F0B90B]" />
          </div>
          <div className="text-xl font-extrabold text-[#0ECB81]">
            {(liveBalances?.hotWalletUsdtBalance ?? 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[11px] text-[#848E9C]">
            Gas: <strong className="text-[#EAECEF]">{(liveBalances?.hotWalletBnbBalance ?? 0).toFixed(6)} BNB</strong>
            {' · '}
            {liveBalances?.rpcConnected ? (
              <span className="text-[#0ECB81]">Block #{liveBalances.blockNumber?.toLocaleString()}</span>
            ) : (
              <span className="text-[#F0B90B]">Set wallet address</span>
            )}
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#F0B90B]/40 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-sans text-[#848E9C]">
            <span>T-1 Day Required (Next 24h + Due)</span>
            <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
          </div>
          <div className="text-xl font-extrabold text-[#F0B90B]">
            {liquidityMetrics.t1RequiredUsdt.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[11px] text-[#848E9C]">
            Ready Now: <strong className="text-[#F6465D]">{liquidityMetrics.readyNowCount}</strong> · Next 24h:{' '}
            <strong className="text-[#F0B90B]">{liquidityMetrics.next24hCount}</strong>
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-sans text-[#848E9C]">
            <span>Company Deposit Vault (Live BSC)</span>
            <Wallet className="w-3.5 h-3.5 text-[#0ECB81]" />
          </div>
          <div className="text-xl font-extrabold text-[#EAECEF]">
            {(liveBalances?.companyDepositUsdtBalance ?? 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[11px] text-[#848E9C]">
            BNB: <strong className="text-[#EAECEF]">{(liveBalances?.companyDepositBnbBalance ?? 0).toFixed(4)}</strong> ·{' '}
            {shortAddr(liveBalances?.companyDepositAddress || configDraft.companyDepositAddress)}
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-sans text-[#848E9C]">
            <span>Total Active Capital + Profit</span>
            <Zap className="w-3.5 h-3.5 text-[#3B82F6]" />
          </div>
          <div className="text-xl font-extrabold text-[#EAECEF]">
            {liquidityMetrics.allActiveTotal.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            USDT
          </div>
          <div className="text-[11px] text-[#848E9C]">
            72h Forecast: <strong className="text-[#F0B90B]">{liquidityMetrics.next72hTotal.toLocaleString()} USDT</strong> ({liquidityMetrics.next72hCount})
          </div>
        </div>
      </div>

      {/* STEP 3 & 4: T-1 DAY MATURITY & LIQUIDITY PAYOUT QUEUE */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#2B3139] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#EAECEF]">
              T-1 Day Maturity &amp; Liquidity Queue (Capital + Profit Return to Origin Deposit Wallet)
            </h2>
            <p className="text-xs text-[#848E9C] mt-0.5">
              Pre-fund your Hot Wallet 1 day before maturity. Execute 1-Click Automated Hot Wallet BEP20 payout or verify a manual payout TxHash on-chain.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#EAECEF] bg-[#0B0E11] border border-[#2B3139] px-3 py-1.5 rounded-lg cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={allowEarlyPayout}
              onChange={(e) => setAllowEarlyPayout(e.target.checked)}
              className="accent-[#F0B90B]"
            />
            <span>Allow Early Payout Before Maturity</span>
          </label>
        </div>

        {/* Queue Filters */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#0B0E11]/60 border-b border-[#2B3139] flex flex-wrap items-center gap-1.5">
          {[
            { id: 'T1_AND_READY' as QueueFilter, label: `T-1 Day & Ready Now (${liquidityMetrics.t1Count})` },
            { id: 'READY_NOW' as QueueFilter, label: `Matured / Ready Now (${liquidityMetrics.readyNowCount})` },
            { id: 'NEXT_72H' as QueueFilter, label: `Next 72 Hours (${liquidityMetrics.next72hCount})` },
            { id: 'ALL_ACTIVE' as QueueFilter, label: `All Active Cycles (${liquidityMetrics.activeOrders.length})` },
            { id: 'ONCHAIN_PAID' as QueueFilter, label: `Paid On-Chain (${liquidityMetrics.paidOnChainOrders.length})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setQueueFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                queueFilter === f.id
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#181A20] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Member / Contract</th>
                <th className="text-left px-3 py-3 font-medium">Cycle &amp; Maturity</th>
                <th className="text-right px-3 py-3 font-medium">Capital</th>
                <th className="text-right px-3 py-3 font-medium">Net Profit</th>
                <th className="text-right px-3 py-3 font-medium">Total Payout</th>
                <th className="text-left px-3 py-3 font-medium">Return Destination Wallet</th>
                <th className="text-right px-4 py-3 font-medium">On-Chain BEP20 Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
              {queueRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center font-sans text-xs text-[#848E9C]">
                    No investment contracts in this maturity window right now. Switch to &ldquo;All Active Cycles&rdquo; to inspect upcoming maturities.
                  </td>
                </tr>
              ) : (
                queueRows.map((row) => {
                  const cd = formatCountdown(row.maturesAt, nowMs);
                  const netProfit = Math.max(0, Number((row.netReturnUsdt - row.principalUsdt).toFixed(2)));
                  const returnWallet =
                    row.originDepositWalletAddress ||
                    row.autoPayoutWalletAddress ||
                    row.initiatorWalletAddress;
                  const isPaidOnChain = row.payoutStatus === 'ONCHAIN_PAID' && Boolean(row.payoutTxHash);
                  const isBusy = busyOrderId === row.id;
                  const canPay = !isPaidOnChain && (cd.matured || allowEarlyPayout);

                  return (
                    <React.Fragment key={row.id}>
                      <tr className="hover:bg-[#2B3139]/20">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-[#F0B90B]">{row.userUid}</div>
                          <div className="font-sans text-[11px] text-[#EAECEF]">{row.userName}</div>
                          <div className="text-[10px] text-[#848E9C]">{row.contractNumber}</div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-[#2B3139] text-[#EAECEF] text-[10px] font-bold">
                              {row.cycleDays}D · {row.roiPct}%
                            </span>
                            {isPaidOnChain ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold">
                                PAID ON-CHAIN
                              </span>
                            ) : cd.matured ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold">
                                DUE NOW
                              </span>
                            ) : cd.within24h ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold">
                                T-1 DAY (&lt;24H)
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-[#EAECEF] mt-1">
                            {isPaidOnChain
                              ? `Paid ${formatDateTime(row.payoutPaidAt || row.settledAt || row.maturesAt)}`
                              : cd.text}
                          </div>
                          <div className="text-[10px] text-[#848E9C]">
                            Matures: {formatDateTime(row.maturesAt)}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                          {row.principalUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-[#F0B90B] whitespace-nowrap">
                          +{netProfit.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-3 py-3 text-right font-extrabold text-[#0ECB81] whitespace-nowrap">
                          {row.netReturnUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#EAECEF] font-semibold" title={returnWallet}>
                              {shortAddr(returnWallet)}
                            </span>
                            {returnWallet && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => copyText(`w-${row.id}`, returnWallet)}
                                  className="p-1 rounded bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[#848E9C] hover:text-[#F0B90B] cursor-pointer"
                                  title="Copy Return Destination Wallet"
                                >
                                  {copiedKey === `w-${row.id}` ? (
                                    <Check className="w-3 h-3 text-[#0ECB81]" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                                {returnWallet.startsWith('0x') && (
                                  <a
                                    href={`${explorerBase}/address/${returnWallet}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1 rounded bg-[#0B0E11] border border-[#2B3139] hover:border-[#0ECB81] text-[#848E9C] hover:text-[#0ECB81]"
                                    title="View on BscScan"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </>
                            )}
                          </div>
                          <div className="mt-1">
                            {row.originWalletSource === 'ONCHAIN_DEPOSIT' ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] font-sans text-[10px] font-bold">
                                Captured On-Chain Origin
                              </span>
                            ) : row.originWalletSource === 'KYC_BEP20' ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/15 text-[#60A5FA] font-sans text-[10px] font-bold">
                                KYC BEP20 Wallet
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-[#2B3139] text-[#848E9C] font-sans text-[10px]">
                                Default Wallet
                              </span>
                            )}
                          </div>
                          {row.payoutError && !isPaidOnChain && (
                            <div className="font-sans text-[10px] text-[#F6465D] max-w-[240px] truncate mt-1" title={row.payoutError}>
                              Last Error: {row.payoutError}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {isPaidOnChain && row.payoutTxHash ? (
                            <a
                              href={`${explorerBase}/tx/${row.payoutTxHash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-[#0ECB81] font-bold text-[11px] hover:bg-[#0ECB81]/25"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{row.payoutTxHash.slice(0, 10)}...</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!canPay || isBusy}
                                onClick={() => handleExecutePayout(row)}
                                title={
                                  !canPay
                                    ? 'Contract has not matured yet (enable "Allow Early Payout" to override)'
                                    : 'Broadcast BEP20 USDT Capital + Profit from Server Hot Wallet'
                                }
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-sans font-bold inline-flex items-center gap-1 transition-colors ${
                                  canPay && !isBusy
                                    ? 'bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] cursor-pointer'
                                    : 'bg-[#2B3139] text-[#848E9C] cursor-not-allowed'
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Send className="w-3.5 h-3.5" />
                                )}
                                <span>Pay On-Chain</span>
                              </button>
                              <button
                                type="button"
                                disabled={!canPay || isBusy}
                                onClick={() => {
                                  setManualTxOrderId(manualTxOrderId === row.id ? null : row.id);
                                  setManualTxHashInput('');
                                }}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-sans font-bold border transition-colors ${
                                  canPay && !isBusy
                                    ? 'bg-[#0B0E11] border-[#F0B90B]/50 text-[#F0B90B] hover:bg-[#F0B90B]/15 cursor-pointer'
                                    : 'bg-[#0B0E11] border-[#2B3139] text-[#474D57] cursor-not-allowed'
                                }`}
                              >
                                Record TxHash
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>

                      {manualTxOrderId === row.id && (
                        <tr className="bg-[#0B0E11]">
                          <td colSpan={7} className="px-4 py-3 border-t border-[#F0B90B]/30">
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                              <span className="font-sans text-xs font-bold text-[#F0B90B] shrink-0">
                                Verify Manual BEP20 Payout to {shortAddr(returnWallet)} ({row.netReturnUsdt.toFixed(2)} USDT):
                              </span>
                              <input
                                type="text"
                                value={manualTxHashInput}
                                onChange={(e) => setManualTxHashInput(e.target.value)}
                                placeholder="Paste 0x... BNB Smart Chain Payout TxHash"
                                className="flex-1 h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] text-xs font-mono text-[#EAECEF] outline-none"
                              />
                              <button
                                type="button"
                                disabled={isBusy || !manualTxHashInput.trim()}
                                onClick={() => handleExecutePayout(row, manualTxHashInput)}
                                className="h-9 px-4 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-50 text-[#0B0E11] font-sans font-bold text-xs cursor-pointer"
                              >
                                {isBusy ? 'Verifying on BSC...' : 'Verify & Mark Paid'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setManualTxOrderId(null)}
                                className="h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] text-xs font-sans text-[#848E9C] hover:text-[#EAECEF] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* LEVEL-WISE ROI-ON-ROI AUTOMATIC & ADMIN MANUAL PAYOUT QUEUE */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#F0B90B]" />
              <h2 className="text-sm sm:text-base font-bold text-[#EAECEF]">
                Level-Wise ROI-on-ROI Automatic &amp; Admin Manual Payout Queue (Levels 1–12)
              </h2>
            </div>
            <p className="text-xs text-[#848E9C] mt-0.5">
              When any member invests in Smart Yield Returns, upline Levels 1–12 with a BEP20 wallet receive automatic BEP20 USDT payouts. Members without an updated BEP20 wallet stay Pending here for Admin manual payment.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span className="px-2.5 py-1 rounded-lg bg-[#F6465D]/15 border border-[#F6465D]/40 text-[#F6465D] font-bold">
              Manual Needed: {levelPayoutMetrics.manualNeededCount} ({levelPayoutMetrics.manualNeededUsdt.toFixed(2)} USDT)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#3B82F6]/15 border border-[#3B82F6]/40 text-[#60A5FA] font-bold">
              Auto Queue: {levelPayoutMetrics.autoQueueCount} ({levelPayoutMetrics.autoQueueUsdt.toFixed(2)} USDT)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-[#0ECB81] font-bold">
              Paid: {levelPayoutMetrics.paidOnChainCount + levelPayoutMetrics.paidManualCount} ({(levelPayoutMetrics.paidOnChainUsdt + levelPayoutMetrics.paidManualUsdt).toFixed(2)} USDT)
            </span>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-5 py-2.5 bg-[#0B0E11]/60 border-b border-[#2B3139] flex flex-wrap items-center gap-2">
          {(
            [
              {
                id: 'MANUAL_NEEDED',
                label: `Missing Wallet · Manual Needed (${levelPayoutMetrics.manualNeededCount})`,
              },
              {
                id: 'AUTO_QUEUE',
                label: `Auto-Pay Queue / Retry (${levelPayoutMetrics.autoQueueCount})`,
              },
              {
                id: 'PAID',
                label: `Paid On-Chain & Manual (${levelPayoutMetrics.paidOnChainCount + levelPayoutMetrics.paidManualCount})`,
              },
              {
                id: 'ALL',
                label: `All Level Payouts (${levelPayoutMetrics.all.length})`,
              },
            ] as { id: LevelPayoutFilter; label: string }[]
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setLevelFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                levelFilter === f.id
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#181A20] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Upline Recipient</th>
                <th className="text-left px-3 py-3 font-medium">Source Investor &amp; Level</th>
                <th className="text-right px-3 py-3 font-medium">Net Payout</th>
                <th className="text-left px-3 py-3 font-medium">BEP20 Destination Wallet</th>
                <th className="text-left px-3 py-3 font-medium">Payout Status</th>
                <th className="text-right px-4 py-3 font-medium">Admin Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
              {filteredLevelPayoutRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center font-sans text-xs text-[#848E9C]">
                    No Level-Wise ROI-on-ROI commissions in this queue right now.
                  </td>
                </tr>
              ) : (
                filteredLevelPayoutRows.slice(0, 100).map((row) => {
                  const destWallet = row.payoutWalletAddress || row.recipientCurrentBep20Wallet || '';
                  const isPaidOnChain =
                    row.status === 'CREDITED' && row.payoutStatus === 'ONCHAIN_PAID' && Boolean(row.payoutTxHash);
                  const isPaidManual = row.status === 'CREDITED' && row.payoutStatus === 'MANUAL_PAID';
                  const isAlreadySettled = row.status === 'CREDITED';
                  const isBusy = busyLevelCommId === row.id;
                  const drawerOpen = openManualLevelId === row.id;

                  return (
                    <React.Fragment key={row.id}>
                      <tr className="hover:bg-[#2B3139]/20">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-[#F0B90B]">{row.recipientUid}</div>
                          <div className="font-sans text-[11px] text-[#EAECEF]">{row.recipientName}</div>
                          <div className="text-[10px] text-[#848E9C]">{formatDateTime(row.createdAt)}</div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold">
                              L{row.level} ({row.commissionPct}%)
                            </span>
                            <span className="text-[#EAECEF] font-bold">{row.fromUid}</span>
                          </div>
                          <div className="font-sans text-[10px] text-[#848E9C] mt-0.5">
                            {row.contractNumber} · {row.cycleDays}D · {row.investedPrincipalUsdt.toFixed(2)} USDT
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="font-extrabold text-[#0ECB81]">
                            +{row.netCommissionUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                          </div>
                          <div className="text-[10px] text-[#848E9C]">
                            Gross +{row.grossCommissionUsdt.toFixed(2)} · Fee -{row.adminFeeUsdt.toFixed(2)}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {destWallet ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[#EAECEF] font-semibold" title={destWallet}>
                                {shortAddr(destWallet)}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyText(`lw-${row.id}`, destWallet)}
                                className="p-1 rounded bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[#848E9C] hover:text-[#F0B90B] cursor-pointer"
                                title="Copy BEP20 Wallet"
                              >
                                {copiedKey === `lw-${row.id}` ? (
                                  <Check className="w-3 h-3 text-[#0ECB81]" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                              <a
                                href={`${explorerBase}/address/${destWallet}`}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1 rounded bg-[#0B0E11] border border-[#2B3139] hover:border-[#0ECB81] text-[#848E9C] hover:text-[#0ECB81]"
                                title="View on BscScan"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F6465D]/15 text-[#F6465D] font-sans text-[10px] font-bold">
                              <AlertTriangle className="w-3 h-3" />
                              No BEP20 Wallet Updated
                            </span>
                          )}
                          {row.payoutError && !isAlreadySettled && (
                            <div
                              className="font-sans text-[10px] text-[#F6465D] max-w-[220px] truncate mt-1"
                              title={row.payoutError}
                            >
                              Error: {row.payoutError}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {isPaidOnChain && row.payoutTxHash ? (
                            <a
                              href={`${explorerBase}/tx/${row.payoutTxHash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-[#0ECB81] text-[10px] font-bold hover:bg-[#0ECB81]/25"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>AUTO/TX PAID · {row.payoutTxHash.slice(0, 8)}...</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ) : isPaidManual ? (
                            <div>
                              <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold">
                                ADMIN MANUAL PAID
                              </span>
                              {row.manualPaymentRef && (
                                <div className="text-[10px] text-[#848E9C] mt-0.5 max-w-[180px] truncate" title={row.manualPaymentRef}>
                                  Ref: {row.manualPaymentRef}
                                </div>
                              )}
                            </div>
                          ) : row.status === 'PENDING_WALLET' ? (
                            <span className="px-2 py-0.5 rounded bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold">
                              PENDING · MANUAL PAY
                            </span>
                          ) : row.status === 'PENDING_PAYOUT' ? (
                            <span className="px-2 py-0.5 rounded bg-[#3B82F6]/15 text-[#60A5FA] text-[10px] font-bold">
                              {row.payoutStatus === 'PAYOUT_FAILED' ? 'AUTO-PAY FAILED' : 'QUEUED AUTO-PAY'}
                            </span>
                          ) : row.status === 'PENDING_REINVESTMENT' ? (
                            <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold">
                              HELD · INACTIVE PLAN
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold">
                              WALLET CREDITED
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {isAlreadySettled ? (
                            <span className="text-[11px] font-sans text-[#0ECB81] font-semibold">
                              Settled {row.payoutPaidAt ? formatDateTime(row.payoutPaidAt) : ''}
                            </span>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              {destWallet && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleExecuteLevelPayout(row, 'HOT_WALLET_AUTO', {
                                      targetWalletAddress: destWallet,
                                    })
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-[#0ECB81] hover:bg-[#0ECB81]/90 disabled:opacity-50 text-[#0B0E11] font-sans font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Send className="w-3.5 h-3.5" />
                                  )}
                                  <span>Auto-Pay BEP20</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  if (drawerOpen) {
                                    setOpenManualLevelId(null);
                                  } else {
                                    setOpenManualLevelId(row.id);
                                    setLevelManualWalletInput(destWallet);
                                    setLevelManualTxHashInput('');
                                    setLevelManualNoteInput('');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#0B0E11] border border-[#F0B90B]/50 text-[#F0B90B] hover:bg-[#F0B90B]/15 font-sans font-bold text-[11px] cursor-pointer"
                              >
                                {drawerOpen ? 'Close' : 'Manual Pay'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>

                      {drawerOpen && (
                        <tr className="bg-[#0B0E11]">
                          <td colSpan={6} className="px-4 py-3.5 border-t border-[#F0B90B]/30">
                            <div className="space-y-2.5">
                              <div className="font-sans text-xs font-bold text-[#F0B90B]">
                                Settle Level {row.level} ROI-on-ROI ({row.netCommissionUsdt.toFixed(2)} USDT) for {row.recipientUid} ({row.recipientName})
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                <input
                                  type="text"
                                  value={levelManualWalletInput}
                                  onChange={(e) => setLevelManualWalletInput(e.target.value)}
                                  placeholder="Optional 0x... BEP20 Destination Wallet"
                                  className="h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] text-xs font-mono text-[#EAECEF] outline-none"
                                />
                                <input
                                  type="text"
                                  value={levelManualNoteInput}
                                  onChange={(e) => setLevelManualNoteInput(e.target.value)}
                                  placeholder="Manual Payment Ref / Note (UPI / Bank / Cash / Off-chain)"
                                  className="h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] text-xs font-sans text-[#EAECEF] outline-none"
                                />
                                <input
                                  type="text"
                                  value={levelManualTxHashInput}
                                  onChange={(e) => setLevelManualTxHashInput(e.target.value)}
                                  placeholder="Optional 0x... BSC TxHash (for On-Chain Verify)"
                                  className="h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] text-xs font-mono text-[#EAECEF] outline-none"
                                />
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleExecuteLevelPayout(row, 'MANUAL_MARK_PAID', {
                                      targetWalletAddress: levelManualWalletInput,
                                      manualNote: levelManualNoteInput,
                                    })
                                  }
                                  className="h-9 px-4 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-50 text-[#0B0E11] font-sans font-extrabold text-xs cursor-pointer"
                                >
                                  {isBusy ? 'Processing...' : 'Mark Manual Paid'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || !levelManualTxHashInput.trim()}
                                  onClick={() =>
                                    handleExecuteLevelPayout(row, 'MANUAL_TXHASH', {
                                      targetWalletAddress: levelManualWalletInput,
                                      manualTxHash: levelManualTxHashInput,
                                    })
                                  }
                                  className="h-9 px-4 rounded-lg bg-[#181A20] border border-[#0ECB81]/50 text-[#0ECB81] hover:bg-[#0ECB81]/15 disabled:opacity-40 font-sans font-bold text-xs cursor-pointer"
                                >
                                  Verify BSC TxHash &amp; Mark Paid
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || !levelManualWalletInput.trim()}
                                  onClick={() =>
                                    handleExecuteLevelPayout(row, 'HOT_WALLET_AUTO', {
                                      targetWalletAddress: levelManualWalletInput,
                                    })
                                  }
                                  className="h-9 px-4 rounded-lg bg-[#0ECB81] hover:bg-[#0ECB81]/90 disabled:opacity-40 text-[#0B0E11] font-sans font-bold text-xs cursor-pointer"
                                >
                                  Send via Hot Wallet
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOpenManualLevelId(null)}
                                  className="h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] text-xs font-sans text-[#848E9C] hover:text-[#EAECEF] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* STEP 1 & 4: REAL COMPANY DEPOSIT ADDRESS & PAYOUT HOT WALLET CONFIGURATION */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#2B3139]">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#EAECEF]">
              Step 1 &amp; Step 4 — Real Company BEP20 Deposit Address &amp; Hot Wallet Setup
            </h2>
            <p className="text-xs text-[#848E9C] mt-0.5">
              Enter your real BNB Smart Chain (BEP20) Company Deposit Address below. Every member&apos;s Deposit QR Code immediately switches to this real address and captures their Origin Sender Wallet on-chain.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                liveBalances?.signerConfigured || snapshot.bscSignerConfigured
                  ? 'bg-[#0ECB81]/15 border-[#0ECB81]/40 text-[#0ECB81]'
                  : 'bg-[#F0B90B]/15 border-[#F0B90B]/40 text-[#F0B90B]'
              }`}
            >
              {liveBalances?.signerConfigured || snapshot.bscSignerConfigured
                ? `Server Signer Armed (${shortAddr(liveBalances?.signerAddress || snapshot.bscSignerAddress || '')})`
                : 'Manual TxHash Mode (Server Signer Env Not Set)'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSaveConfig} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#F0B90B] mb-1.5">
                  1. Real Company BEP20 Deposit Address (0x...) — Shown on User Deposit QR
                </label>
                <input
                  type="text"
                  value={configDraft.companyDepositAddress}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({ ...prev, companyDepositAddress: e.target.value }))
                  }
                  placeholder="0xYourRealCompanyBep20WalletAddress..."
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-xs font-mono text-[#EAECEF] outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#0ECB81] mb-1.5">
                  2. Dedicated Payout Hot Wallet Address (0x...) — Monitored for T-1 Day Liquidity
                </label>
                <input
                  type="text"
                  value={configDraft.hotWalletAddress}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({ ...prev, hotWalletAddress: e.target.value }))
                  }
                  placeholder="0xYourDedicatedPayoutHotWalletAddress..."
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#0ECB81] rounded-xl text-xs font-mono text-[#EAECEF] outline-none"
                />
                <div className="text-[11px] text-[#848E9C] mt-1">
                  Keep only a T-1 day payout float + 0.05 BNB gas here. For automated/1-click server payouts, set{' '}
                  <code className="text-[#F0B90B]">BSC_HOT_WALLET_PRIVATE_KEY</code> in server Secrets (never entered in browser UI).
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#848E9C] mb-1.5">BNB Smart Chain Network</label>
                <select
                  value={configDraft.network}
                  onChange={(e) => {
                    const net = e.target.value as BscNetworkMode;
                    setConfigDraft((prev) => ({
                      ...prev,
                      network: net,
                      usdtContractAddress:
                        net === 'BSC_TESTNET'
                          ? '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd'
                          : '0x55d398326f99059fF775485246999027B3197955',
                      rpcUrl:
                        net === 'BSC_TESTNET'
                          ? 'https://data-seed-prebsc-1-s1.binance.org:8545'
                          : 'https://bsc-dataseed1.binance.org',
                    }));
                  }}
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-xl text-xs text-[#EAECEF] outline-none"
                >
                  <option value="BSC_MAINNET">BSC Mainnet (Chain ID 56 · Production USDT)</option>
                  <option value="BSC_TESTNET">BSC Testnet (Chain ID 97 · Testing)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#848E9C] mb-1.5">
                  Min Block Confirmations
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={configDraft.minConfirmations}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({
                      ...prev,
                      minConfirmations: Math.max(1, Number(e.target.value) || 3),
                    }))
                  }
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-xl text-xs font-mono text-[#EAECEF] outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs text-[#848E9C] mb-1.5">
                  BSC JSON-RPC Endpoint (Public Binance / QuickNode / Alchemy / Ankr)
                </label>
                <input
                  type="url"
                  value={configDraft.rpcUrl}
                  onChange={(e) => setConfigDraft((prev) => ({ ...prev, rpcUrl: e.target.value }))}
                  placeholder="https://bsc-dataseed1.binance.org"
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-xl text-xs font-mono text-[#EAECEF] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <input
                  type="checkbox"
                  checked={configDraft.enabled}
                  onChange={(e) => setConfigDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="mt-0.5 accent-[#0ECB81]"
                />
                <div className="text-xs">
                  <div className="font-bold text-[#EAECEF]">Enable Real BEP20 Deposit Mode</div>
                  <div className="text-[11px] text-[#848E9C]">
                    Replaces demo USDT BEP20 address with your real Company Deposit Address &amp; requires on-chain TxHash verification.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <input
                  type="checkbox"
                  checked={configDraft.autoPayoutOnMaturity}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({ ...prev, autoPayoutOnMaturity: e.target.checked }))
                  }
                  className="mt-0.5 accent-[#F0B90B]"
                />
                <div className="text-xs">
                  <div className="font-bold text-[#EAECEF]">Auto-Payout Worker on Maturity</div>
                  <div className="text-[11px] text-[#848E9C]">
                    Automatically broadcasts Capital + Profit from Hot Wallet to user&apos;s Origin Deposit Wallet when cycle matures (requires server signer secret).
                  </div>
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={savingConfig}
                className="h-10 px-5 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-extrabold text-xs inline-flex items-center gap-2 cursor-pointer"
              >
                {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>{savingConfig ? 'Saving & Checking BSC...' : 'Save Live BSC Treasury Settings'}</span>
              </button>
              <span className="text-[11px] text-[#848E9C]">
                USDT Contract: <code className="font-mono text-[#EAECEF]">{shortAddr(configDraft.usdtContractAddress)}</code>
              </span>
            </div>
          </div>

          {/* Live Company QR Preview */}
          <div className="lg:col-span-4 bg-[#0B0E11] border border-[#2B3139] rounded-2xl p-4 flex flex-col items-center text-center space-y-3">
            <div className="text-xs font-bold text-[#F0B90B]">
              Live Member Deposit QR Preview
            </div>
            {configDraft.companyDepositAddress && configDraft.companyDepositAddress.startsWith('0x') ? (
              <>
                <QrCodeCanvas
                  value={configDraft.companyDepositAddress}
                  size={168}
                  label={`USDT · BEP20 (${configDraft.network === 'BSC_TESTNET' ? 'Testnet' : 'Mainnet'})`}
                />
                <div className="text-[11px] font-mono text-[#EAECEF] break-all px-2">
                  {configDraft.companyDepositAddress}
                </div>
                <a
                  href={`${explorerBase}/address/${configDraft.companyDepositAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-[#0ECB81] hover:underline inline-flex items-center gap-1"
                >
                  <span>Verify Company Address on BscScan</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </>
            ) : (
              <div className="py-10 px-4 text-xs text-[#848E9C]">
                Enter your real Company BEP20 Deposit Address (`0x...`) on the left to preview the scannable QR code shown to all Trade Engine members.
              </div>
            )}
          </div>
        </form>
      </section>
    </div>
  );
};
