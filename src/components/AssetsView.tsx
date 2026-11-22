import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  History,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  getHighestPreviousInvestmentUsdt,
  getMinRequiredSmartYieldUsdt,
  hasActiveSmartYieldPlan,
} from '../data/businessPlan';
import type {
  AppRoute,
  BscPublicDepositConfig,
  DepositAddressRecord,
  DepositGateway,
  FixedInvestmentOrder,
  MarketPair,
  NetworkTreeStats,
  TradingState,
  UserProfile,
  WalletAsset,
  WalletTransaction,
  WithdrawGateway,
} from '../types/trading';
import { useBackNavigation } from '../context/NavigationContext';
import { apiFetch } from '../utils/api';
import { formatDateTime, formatPrice, formatQty, formatUsd } from '../utils/format';
import { QrCodeCanvas } from './QrCodeCanvas';

interface AssetsViewProps {
  user: UserProfile;
  wallets: WalletAsset[];
  tickers: MarketPair[];
  depositAddresses: DepositAddressRecord[];
  transactions: WalletTransaction[];
  fixedInvestments?: FixedInvestmentOrder[];
  networkStats?: NetworkTreeStats;
  bscDepositConfig?: BscPublicDepositConfig;
  verifiedOriginBep20Wallet?: string;
  initialActionMode?: 'DEPOSIT' | 'WITHDRAW' | 'HISTORY';
  onWalletAction: (payload: {
    asset: string;
    action: 'DEPOSIT' | 'WITHDRAW';
    amount: number;
    gateway?: string;
    network?: string;
    destinationAddress?: string;
  }) => Promise<void>;
  onStateUpdated?: (state: TradingState) => void;
  onNavigate?: (route: AppRoute) => void;
}

const DEPOSIT_GATEWAYS: Array<{
  id: DepositGateway;
  title: string;
  subtitle: string;
  badge: string;
  mode: 'CRYPTO' | 'GATEWAY';
  enabled: boolean;
}> = [
  { id: 'USDT', title: '1. USDT', subtitle: 'Tether · BEP20 (Active)', badge: 'BEP20 Active', mode: 'CRYPTO', enabled: true },
  { id: 'USDC', title: '2. USDC', subtitle: 'Temporarily Disabled', badge: 'Disabled', mode: 'CRYPTO', enabled: false },
  { id: 'BTC', title: '3. BTC', subtitle: 'Temporarily Disabled', badge: 'Disabled', mode: 'CRYPTO', enabled: false },
  { id: 'ETH', title: '4. ETH', subtitle: 'Temporarily Disabled', badge: 'Disabled', mode: 'CRYPTO', enabled: false },
  { id: 'PAYPAL', title: '5. PayPal', subtitle: 'Temporarily Disabled', badge: 'Disabled', mode: 'GATEWAY', enabled: false },
  { id: 'BANK_WIRE', title: '6. Bank Wire', subtitle: 'Temporarily Disabled', badge: 'Disabled', mode: 'GATEWAY', enabled: false },
];

const WITHDRAW_GATEWAYS: Array<{
  id: WithdrawGateway;
  title: string;
  subtitle: string;
  enabled: boolean;
}> = [
  { id: 'CRYPTO', title: 'Crypto Mode', subtitle: 'USDT (BEP20 Only)', enabled: true },
  { id: 'BANK_WIRE', title: 'Bank Wire', subtitle: 'Temporarily Disabled', enabled: false },
  { id: 'PAYPAL', title: 'PayPal', subtitle: 'Temporarily Disabled', enabled: false },
  { id: 'WISE', title: 'Wise', subtitle: 'Temporarily Disabled', enabled: false },
  { id: 'REVOLUT', title: 'Revolut', subtitle: 'Temporarily Disabled', enabled: false },
  { id: 'SEPA', title: 'SEPA Instant', subtitle: 'Temporarily Disabled', enabled: false },
  { id: 'CARD', title: 'Debit / Visa Card', subtitle: 'Temporarily Disabled', enabled: false },
];

export const AssetsView: React.FC<AssetsViewProps> = ({
  user,
  wallets,
  tickers,
  depositAddresses,
  transactions,
  fixedInvestments = [],
  networkStats,
  bscDepositConfig,
  verifiedOriginBep20Wallet,
  initialActionMode = 'DEPOSIT',
  onWalletAction,
  onStateUpdated,
  onNavigate,
}) => {
  const [actionMode, setActionMode] = useState<'DEPOSIT' | 'WITHDRAW' | 'HISTORY'>(initialActionMode);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'DEPOSIT' | 'WITHDRAW'>('ALL');
  const [historyAssetFilter, setHistoryAssetFilter] = useState<string>('ALL');
  const [historySearch, setHistorySearch] = useState<string>('');

  const navCtx = useBackNavigation();
  const handleBack = () => {
    if (navCtx?.canGoBack) {
      navCtx.goBack();
    } else {
      onNavigate?.('dashboard');
    }
  };

  useEffect(() => {
    setActionMode(initialActionMode);
  }, [initialActionMode]);

  const isRealBep20Enabled = Boolean(
    bscDepositConfig?.enabled && bscDepositConfig?.companyDepositAddress
  );

  // Active Smart Yield Returns enforcement for withdrawals across every ID
  const hasActiveYieldPlan = useMemo(
    () => hasActiveSmartYieldPlan(fixedInvestments),
    [fixedInvestments]
  );
  const highestPreviousPrincipal = useMemo(
    () => getHighestPreviousInvestmentUsdt(fixedInvestments),
    [fixedInvestments]
  );
  const minRequiredReinvestUsdt = useMemo(
    () => getMinRequiredSmartYieldUsdt(fixedInvestments, 10),
    [fixedInvestments]
  );
  const pendingCommissionUsdt = Number((networkStats?.pendingLevelCommissionUsdt || 0).toFixed(2));

  // Deposit state — locked exclusively to USDT (BEP20)
  const [depositGateway, setDepositGateway] = useState<DepositGateway>('USDT');
  const [depositNetwork, setDepositNetwork] = useState<string>('BEP20');
  const [depositAmountInput, setDepositAmountInput] = useState('');
  const [bep20TxHashInput, setBep20TxHashInput] = useState('');
  const [verifyingOnChain, setVerifyingOnChain] = useState(false);
  const [web3Paying, setWeb3Paying] = useState(false);
  const [fiatTargetAsset, setFiatTargetAsset] = useState<'USDT' | 'USDC'>('USDT');
  const [paypalEmail, setPaypalEmail] = useState(user.email);
  const [wireSenderBank, setWireSenderBank] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);

  // Withdraw state — locked exclusively to Crypto Mode · USDT (BEP20)
  const [withdrawGateway, setWithdrawGateway] = useState<WithdrawGateway>('CRYPTO');
  const [, setWithdrawAsset] = useState('USDT');
  const [, setWithdrawNetwork] = useState('BEP20');
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('');
  const [withdrawDestAddress, setWithdrawDestAddress] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [onChainSuccessModal, setOnChainSuccessModal] = useState<{
    txHash: string;
    creditedUsdt: number;
    capturedOriginWallet: string;
    confirmations: number;
    explorerUrl: string;
    companyAddress: string;
    verifiedAt: string;
  } | null>(null);

  const sortedTransactions = useMemo(() => {
    return [...transactions].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [transactions]);

  const historyAssetOptions = useMemo(() => {
    const set = new Set<string>();
    for (const tx of sortedTransactions) {
      if (tx.asset) set.add(tx.asset);
    }
    return Array.from(set).sort();
  }, [sortedTransactions]);

  const historySummary = useMemo(() => {
    let depositCount = 0;
    let withdrawCount = 0;
    let depositUsdTotal = 0;
    let withdrawUsdTotal = 0;
    let totalFeesUsd = 0;

    const priceMap = new Map<string, number>();
    for (const t of tickers) {
      priceMap.set(t.baseAsset, t.price);
    }
    const toUsd = (asset: string, qty: number) => {
      if (asset === 'USDT' || asset === 'USDC') return qty;
      return qty * (priceMap.get(asset) || 0);
    };

    for (const tx of sortedTransactions) {
      if (tx.action === 'DEPOSIT') {
        depositCount += 1;
        depositUsdTotal += toUsd(tx.asset, tx.amount);
      } else if (tx.action === 'WITHDRAW') {
        withdrawCount += 1;
        withdrawUsdTotal += toUsd(tx.asset, tx.amount);
      }
      totalFeesUsd += toUsd(tx.asset, tx.fee || 0);
    }

    return {
      totalCount: sortedTransactions.length,
      depositCount,
      withdrawCount,
      depositUsdTotal,
      withdrawUsdTotal,
      totalFeesUsd,
    };
  }, [sortedTransactions, tickers]);

  const filteredTransactions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sortedTransactions.filter((tx) => {
      if (historyFilter !== 'ALL' && tx.action !== historyFilter) return false;
      if (historyAssetFilter !== 'ALL' && tx.asset !== historyAssetFilter) return false;
      if (!q) return true;
      return (
        tx.txNumber.toLowerCase().includes(q) ||
        tx.gateway.toLowerCase().includes(q) ||
        tx.networkOrMethod.toLowerCase().includes(q) ||
        tx.destinationAddress.toLowerCase().includes(q) ||
        tx.txHashOrRef.toLowerCase().includes(q) ||
        tx.asset.toLowerCase().includes(q)
      );
    });
  }, [sortedTransactions, historyFilter, historyAssetFilter, historySearch]);

  const enrichedWallets = useMemo(() => {
    return wallets.map((w) => {
      const isStable = w.asset === 'USDT' || w.asset === 'USDC';
      const ticker = isStable ? null : tickers.find((t) => t.baseAsset === w.asset);
      const livePrice = isStable ? 1 : ticker?.price ?? w.avgBuyPrice;
      const totalUnits = w.free + w.locked;
      const valueUsd = totalUnits * livePrice;
      const unrealizedPnlUsd = isStable ? 0 : (livePrice - (w.avgBuyPrice || livePrice)) * totalUnits;
      return {
        ...w,
        livePrice,
        totalUnits,
        valueUsd,
        unrealizedPnlUsd,
        change24h: ticker?.change24h ?? 0,
      };
    });
  }, [wallets, tickers]);

  const totalUsd = useMemo(
    () => enrichedWallets.reduce((acc, w) => acc + w.valueUsd, 0),
    [enrichedWallets]
  );
  const btcPrice = tickers.find((t) => t.symbol === 'BTCUSDT')?.price || 90000;
  const totalBtc = btcPrice > 0 ? totalUsd / btcPrice : 0;
  const totalUnrealized = enrichedWallets.reduce((acc, w) => acc + w.unrealizedPnlUsd, 0);

  // Available networks for selected crypto deposit gateway
  const depositNetworkOptions = useMemo(() => {
    if (
      depositGateway !== 'USDT' &&
      depositGateway !== 'USDC' &&
      depositGateway !== 'BTC' &&
      depositGateway !== 'ETH'
    ) {
      return [];
    }
    const baseOptions = depositAddresses.filter((d) => d.asset === depositGateway);
    if (
      depositGateway === 'USDT' &&
      isRealBep20Enabled &&
      bscDepositConfig?.companyDepositAddress
    ) {
      const liveBepRecord: DepositAddressRecord = {
        asset: 'USDT',
        network: 'BEP20',
        networkLabel:
          bscDepositConfig.network === 'BSC_TESTNET'
            ? 'BNB Smart Chain Testnet (BEP20 · Live)'
            : 'BNB Smart Chain (BEP20 · Real Treasury)',
        address: bscDepositConfig.companyDepositAddress,
        minDeposit: 5,
        confirmations: bscDepositConfig.minConfirmations || 3,
        estArrival: '~15–45 secs',
      };
      const hasBep = baseOptions.some((d) => d.network === 'BEP20');
      return hasBep
        ? baseOptions.map((d) => (d.network === 'BEP20' ? { ...d, ...liveBepRecord } : d))
        : [liveBepRecord, ...baseOptions];
    }
    return baseOptions;
  }, [depositAddresses, depositGateway, isRealBep20Enabled, bscDepositConfig]);

  const activeDepositRecord = useMemo(() => {
    return (
      depositNetworkOptions.find((d) => d.network === depositNetwork) ||
      depositNetworkOptions[0] ||
      null
    );
  }, [depositNetworkOptions, depositNetwork]);

  const handleSelectDepositGateway = (gw: DepositGateway) => {
    if (gw !== 'USDT') return;
    setDepositGateway('USDT');
    setDepositNetwork('BEP20');
    setFeedback(null);
    setDepositAmountInput('');
  };

  const qrPayload = useMemo(() => {
    if (!activeDepositRecord) return '';
    const amount = Number.parseFloat(depositAmountInput);
    const amtStr = Number.isFinite(amount) && amount > 0 ? `?amount=${amount}` : '';
    if (activeDepositRecord.asset === 'BTC') {
      return `bitcoin:${activeDepositRecord.address}${amtStr}`;
    }
    if (activeDepositRecord.asset === 'ETH') {
      return `ethereum:${activeDepositRecord.address}`;
    }
    if (activeDepositRecord.network === 'TRC20') {
      return `tron:${activeDepositRecord.address}`;
    }
    return activeDepositRecord.address;
  }, [activeDepositRecord, depositAmountInput]);

  const handleCopyAddress = () => {
    if (!activeDepositRecord) return;
    navigator.clipboard?.writeText(activeDepositRecord.address).catch(() => undefined);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  };

  const verifyBep20TxHashOnServer = async (rawHash: string) => {
    const clean = rawHash.trim();
    if (!clean) {
      setFeedback({ type: 'err', text: 'Please paste your 0x... BNB Smart Chain Transaction Hash.' });
      return;
    }
    setVerifyingOnChain(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        state: TradingState;
        capturedOriginWallet: string;
        creditedUsdt: number;
        confirmations: number;
        explorerUrl: string;
      }>('/api/wallet/verify-bep20-deposit', {
        method: 'POST',
        body: JSON.stringify({ txHash: clean }),
      });
      if (onStateUpdated) {
        onStateUpdated(res.state);
      }
      setBep20TxHashInput('');
      setDepositAmountInput('');
      setOnChainSuccessModal({
        txHash: clean,
        creditedUsdt: res.creditedUsdt,
        capturedOriginWallet: res.capturedOriginWallet,
        confirmations: res.confirmations,
        explorerUrl: res.explorerUrl,
        companyAddress: bscDepositConfig?.companyDepositAddress || '',
        verifiedAt: new Date().toISOString(),
      });
      setFeedback({
        type: 'ok',
        text: `On-Chain Verified! Credited ${res.creditedUsdt.toFixed(2)} USDT (${res.confirmations} BSC confirmations). Your Origin Deposit Wallet ${res.capturedOriginWallet} is now saved as your Return Destination Wallet for Capital + Profit payouts.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to verify BSC transaction.',
      });
    } finally {
      setVerifyingOnChain(false);
    }
  };

  const handleMetaMaskBep20Pay = async () => {
    if (!bscDepositConfig?.enabled || !bscDepositConfig.companyDepositAddress) return;
    const amount = Number.parseFloat(depositAmountInput);
    if (!Number.isFinite(amount) || amount < 5) {
      setFeedback({ type: 'err', text: 'Enter a valid USDT amount (minimum 5 USDT) to pay via MetaMask / Web3.' });
      return;
    }

    let eth:
      | {
          request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
        }
      | undefined;
    try {
      eth = (window as unknown as {
        ethereum?: {
          request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
        };
      }).ethereum;
    } catch {
      eth = undefined;
    }

    if (!eth) {
      setFeedback({
        type: 'err',
        text: 'No Web3 wallet (MetaMask / Trust Wallet / Binance Web3) detected in this browser frame. Open the app in a standalone browser tab for 1-click Web3 pay, or send USDT BEP20 via QR code and paste the TxHash in Option B below.',
      });
      return;
    }

    setWeb3Paying(true);
    setFeedback(null);
    try {
      const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
      const fromAccount = accounts?.[0];
      if (!fromAccount) {
        throw new Error('Wallet connection cancelled.');
      }

      const targetChainHex = bscDepositConfig.chainId === 97 ? '0x61' : '0x38';
      try {
        await eth.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: targetChainHex }],
        });
      } catch (switchErr: unknown) {
        const code = (switchErr as { code?: number })?.code;
        if (code === 4902) {
          await eth.request({
            method: 'wallet_addEthereumChain',
            params: [
              bscDepositConfig.chainId === 97
                ? {
                    chainId: '0x61',
                    chainName: 'BNB Smart Chain Testnet',
                    nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
                    rpcUrls: ['https://data-seed-prebsc-1-s1.binance.org:8545'],
                    blockExplorerUrls: ['https://testnet.bscscan.com'],
                  }
                : {
                    chainId: '0x38',
                    chainName: 'BNB Smart Chain Mainnet',
                    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
                    rpcUrls: ['https://bsc-dataseed1.binance.org'],
                    blockExplorerUrls: ['https://bscscan.com'],
                  },
            ],
          });
        } else {
          throw switchErr;
        }
      }

      // Encode ERC-20 transfer(address to, uint256 value) -> 0xa9059cbb + 32-byte addr + 32-byte amount
      const decimals = BigInt(bscDepositConfig.usdtDecimals || 18);
      const scaled = BigInt(Math.round(amount * 1_000_000)) * 10n ** (decimals - 6n);
      const paddedTo = bscDepositConfig.companyDepositAddress
        .toLowerCase()
        .replace(/^0x/, '')
        .padStart(64, '0');
      const paddedVal = scaled.toString(16).padStart(64, '0');
      const data = `0xa9059cbb${paddedTo}${paddedVal}`;

      const txHash = (await eth.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: fromAccount,
            to: bscDepositConfig.usdtContractAddress,
            data,
          },
        ],
      })) as string;

      if (!txHash) {
        throw new Error('Transaction was not broadcast.');
      }

      setBep20TxHashInput(txHash);
      setFeedback({
        type: 'ok',
        text: `Transaction broadcast (${txHash.slice(0, 14)}...)! Waiting ~10 seconds for BNB Smart Chain block confirmations before auto-verifying...`,
      });

      // Wait briefly for BSC block inclusion, then verify on-chain automatically
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      await verifyBep20TxHashOnServer(txHash);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'MetaMask / Web3 payment failed.';
      const isCrossOriginBlock = /Blocked a frame with origin|SecurityError/i.test(msg);
      setFeedback({
        type: 'err',
        text: isCrossOriginBlock
          ? 'Your browser wallet extension is blocked inside the embedded preview frame. Open Trade Engine in a standalone browser tab for 1-click Web3 pay, or send USDT BEP20 via QR code and paste the TxHash in Option B below.'
          : msg,
      });
    } finally {
      setWeb3Paying(false);
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      activeDepositRecord?.asset === 'USDT' &&
      activeDepositRecord.network === 'BEP20' &&
      isRealBep20Enabled
    ) {
      await verifyBep20TxHashOnServer(bep20TxHashInput);
      return;
    }
    setFeedback(null);
    setSubmitting(true);
    try {
      const amount = Number.parseFloat(depositAmountInput);
      const targetAsset =
        depositGateway === 'PAYPAL' || depositGateway === 'BANK_WIRE'
          ? fiatTargetAsset
          : depositGateway;
      const networkOrMethod =
        depositGateway === 'PAYPAL'
          ? 'PayPal Express'
          : depositGateway === 'BANK_WIRE'
          ? 'SWIFT / Fedwire'
          : activeDepositRecord?.network || depositNetwork;
      const destAddr =
        depositGateway === 'PAYPAL'
          ? paypalEmail
          : depositGateway === 'BANK_WIRE'
          ? `${wireSenderBank} · Ref ${user.tradeEngineUid}`
          : activeDepositRecord?.address || '';

      await onWalletAction({
        asset: targetAsset,
        action: 'DEPOSIT',
        amount,
        gateway: depositGateway,
        network: networkOrMethod,
        destinationAddress: destAddr,
      });

      setFeedback({
        type: 'ok',
        text: `Deposited ${amount} ${targetAsset} via ${depositGateway} (${networkOrMethod}) into ${
          activeDepositRecord ? activeDepositRecord.address : destAddr
        }.`,
      });
      setDepositAmountInput('');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Deposit failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasActiveYieldPlan) {
      setFeedback({
        type: 'err',
        text: `Withdrawals are locked while your Smart Yield Returns plan is inactive. Reinvest at least ${minRequiredReinvestUsdt.toFixed(2)} USDT to activate your ID and unlock withdrawals.`,
      });
      return;
    }
    setFeedback(null);
    setSubmitting(true);
    try {
      const amount = Number.parseFloat(withdrawAmountInput);
      const asset = 'USDT';
      const network = 'BEP20';
      const dest = withdrawDestAddress.trim();

      await onWalletAction({
        asset,
        action: 'WITHDRAW',
        amount,
        gateway: 'CRYPTO',
        network,
        destinationAddress: dest,
      });

      setFeedback({
        type: 'ok',
        text: `Withdrawal of ${amount} USDT via BEP20 (BNB Smart Chain) submitted to ${dest}.`,
      });
      setWithdrawAmountInput('');
      setWithdrawDestAddress('');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Withdrawal failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const focusMode = (mode: 'DEPOSIT' | 'WITHDRAW' | 'HISTORY', preferredAsset?: string) => {
    setActionMode(mode);
    setFeedback(null);
    if (mode === 'DEPOSIT') {
      setDepositGateway('USDT');
      setDepositNetwork('BEP20');
    }
    if (mode === 'WITHDRAW') {
      setWithdrawGateway('CRYPTO');
      setWithdrawAsset(preferredAsset === 'USDT' ? 'USDT' : 'USDT');
      setWithdrawNetwork('BEP20');
    }
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3 pb-6 sm:pt-4 sm:pb-6 space-y-3 sm:space-y-5">
      {/* Header with Back Button & Quick Deposit, Withdraw & History Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back to previous page"
            className="h-8 px-2.5 sm:px-3 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] hover:text-[#F0B90B] text-[#EAECEF] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Back</span>
          </button>
        </div>
        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => focusMode('DEPOSIT')}
            className={`h-9 sm:h-10 px-2 sm:px-4 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] font-bold text-[11px] sm:text-xs inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-all ${
              actionMode === 'DEPOSIT' ? 'ring-2 ring-[#0ECB81]/50 shadow-lg shadow-[#0ECB81]/15' : 'opacity-90'
            }`}
          >
            <ArrowDownToLine className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>Deposit</span>
          </button>
          <button
            type="button"
            onClick={() => focusMode('WITHDRAW')}
            className={`h-9 sm:h-10 px-2 sm:px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-[11px] sm:text-xs inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-all ${
              actionMode === 'WITHDRAW' ? 'ring-2 ring-[#F0B90B]/50 shadow-lg shadow-[#F0B90B]/15' : 'opacity-90'
            }`}
          >
            <ArrowUpFromLine className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>Withdraw</span>
          </button>
          <button
            type="button"
            onClick={() => focusMode('HISTORY')}
            className={`h-9 sm:h-10 px-2 sm:px-4 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-bold text-[11px] sm:text-xs inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-all ${
              actionMode === 'HISTORY' ? 'ring-2 ring-[#60A5FA]/60 shadow-lg shadow-[#3B82F6]/25' : 'opacity-95'
            }`}
          >
            <History className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>History</span>
            <span className="px-1 sm:px-1.5 py-0.5 rounded bg-white/15 text-[9px] sm:text-[10px] font-mono tabular-nums">
              {sortedTransactions.length}
            </span>
          </button>
        </div>
      </div>

      {/* Portfolio Valuation + Multi-Gateway Deposit/Withdraw Console / Full History Mode */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-5 items-start">
        {/* Portfolio Card (in DEPOSIT/WITHDRAW show compact 3/9 split; in HISTORY show full-width 12 cols) */}
        {actionMode !== 'HISTORY' && (
          <div className="lg:col-span-3 bg-[#181A20] border border-[#2B3139] rounded-lg sm:rounded-xl p-2.5 sm:p-4 space-y-2 sm:space-y-3">
            <div className="flex items-center justify-between gap-2 sm:block">
              <div className="flex items-center gap-1 text-[10px] sm:text-[11px] text-[#848E9C]">
                <Wallet className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#F0B90B] shrink-0" />
                <span>Estimated Total Balance</span>
              </div>
              <div className="text-right sm:text-left">
                <div className="text-base sm:text-2xl font-extrabold font-mono tabular-nums text-[#EAECEF] sm:mt-1 leading-tight">
                  {formatUsd(totalUsd)}
                </div>
                <div className="text-[10px] sm:text-[11px] font-mono text-[#848E9C] sm:mt-0.5 leading-tight">
                  ≈ {totalBtc.toFixed(6)} BTC
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:gap-3 pt-2 sm:pt-3 border-t border-[#2B3139]">
              <div>
                <div className="text-[10px] sm:text-[11px] leading-tight text-[#848E9C]">Spot Unrealized PnL</div>
                <div
                  className={`text-xs sm:text-sm font-bold font-mono tabular-nums mt-0.5 ${
                    totalUnrealized >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                  }`}
                >
                  {formatUsd(totalUnrealized, true)}
                </div>
              </div>
              <div>
                <div className="text-[10px] sm:text-[11px] leading-tight text-[#848E9C]">Available USDT Liquidity</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#0ECB81] mt-0.5">
                  {(wallets.find((w) => w.asset === 'USDT')?.free ?? 0).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  USDT
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Multi-Gateway Deposit / Withdraw / History Panel */}
        <div
          ref={panelRef}
          className={`${
            actionMode === 'HISTORY' ? 'lg:col-span-12' : 'lg:col-span-9'
          } bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 sm:p-6 space-y-5`}
        >
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setActionMode('DEPOSIT');
                setFeedback(null);
              }}
              className={`py-2.5 px-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                actionMode === 'DEPOSIT'
                  ? 'bg-[#0ECB81] text-[#0B0E11]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              <ArrowDownToLine className="w-4 h-4 shrink-0" />
              <span className="truncate">Deposit (6 Gateways)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActionMode('WITHDRAW');
                setFeedback(null);
              }}
              className={`py-2.5 px-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                actionMode === 'WITHDRAW'
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              <ArrowUpFromLine className="w-4 h-4 shrink-0" />
              <span className="truncate">Withdraw (Multi-Rail)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActionMode('HISTORY');
                setFeedback(null);
              }}
              className={`py-2.5 px-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                actionMode === 'HISTORY'
                  ? 'bg-[#3B82F6] text-white'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              <History className="w-4 h-4 shrink-0" />
              <span className="truncate">History ({sortedTransactions.length})</span>
            </button>
          </div>

          {actionMode === 'HISTORY' ? (
            <div className="space-y-4">
              {/* History KPI Summary */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#848E9C]">Total Transactions</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-[#EAECEF] mt-0.5">
                    {historySummary.totalCount}
                  </div>
                  <div className="text-[11px] text-[#3B82F6] mt-0.5">UID {user.tradeEngineUid}</div>
                </div>
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#848E9C]">Deposits ({historySummary.depositCount})</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-[#0ECB81] mt-0.5">
                    {formatUsd(historySummary.depositUsdTotal)}
                  </div>
                  <div className="text-[11px] text-[#848E9C] mt-0.5">Total credited volume</div>
                </div>
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#848E9C]">Withdrawals ({historySummary.withdrawCount})</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-[#F0B90B] mt-0.5">
                    {formatUsd(historySummary.withdrawUsdTotal)}
                  </div>
                  <div className="text-[11px] text-[#848E9C] mt-0.5">Total withdrawn volume</div>
                </div>
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#848E9C]">Gateway / Network Fees</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-[#EAECEF] mt-0.5">
                    {formatUsd(historySummary.totalFeesUsd)}
                  </div>
                  <div className="text-[11px] text-[#848E9C] mt-0.5">Permanent account ledger</div>
                </div>
              </div>

              {/* Filter & Search Bar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('ALL')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      historyFilter === 'ALL'
                        ? 'bg-[#3B82F6] text-white'
                        : 'bg-[#181A20] text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    All ({historySummary.totalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('DEPOSIT')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      historyFilter === 'DEPOSIT'
                        ? 'bg-[#0ECB81] text-[#0B0E11]'
                        : 'bg-[#181A20] text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    Deposits ({historySummary.depositCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('WITHDRAW')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      historyFilter === 'WITHDRAW'
                        ? 'bg-[#F0B90B] text-[#0B0E11]'
                        : 'bg-[#181A20] text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    Withdrawals ({historySummary.withdrawCount})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={historyAssetFilter}
                    onChange={(e) => setHistoryAssetFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg bg-[#181A20] border border-[#2B3139] text-xs text-[#EAECEF] outline-none"
                  >
                    <option value="ALL">All Assets</option>
                    {historyAssetOptions.map((asset) => (
                      <option key={asset} value={asset}>
                        {asset}
                      </option>
                    ))}
                  </select>
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-3.5 h-3.5 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Search Tx #, gateway, wallet..."
                      className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#181A20] border border-[#2B3139] focus:border-[#3B82F6] text-xs text-[#EAECEF] outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Complete Deposit & Withdraw Transaction History Table */}
              {filteredTransactions.length === 0 ? (
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-8 text-center space-y-1.5">
                  <div className="text-sm font-semibold text-[#EAECEF]">
                    {sortedTransactions.length === 0
                      ? 'No deposit or withdrawal transactions recorded yet.'
                      : 'No transactions match your current filter.'}
                  </div>
                  <div className="text-xs text-[#848E9C]">
                    Every deposit, withdrawal, yield payout, and level reward is permanently logged here.
                  </div>
                </div>
              ) : (
                <>
                  <div className="hidden md:block overflow-x-auto bg-[#0B0E11] border border-[#2B3139] rounded-xl">
                    <table className="w-full text-xs">
                      <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#181A20]/70">
                        <tr>
                          <th className="text-left px-4 py-3 font-medium">Tx #</th>
                          <th className="text-left px-4 py-3 font-medium">Date & Time</th>
                          <th className="text-left px-4 py-3 font-medium">Type</th>
                          <th className="text-left px-4 py-3 font-medium">Gateway / Network</th>
                          <th className="text-left px-4 py-3 font-medium">Address / Destination</th>
                          <th className="text-left px-4 py-3 font-medium">Ref / Hash</th>
                          <th className="text-right px-4 py-3 font-medium">Amount</th>
                          <th className="text-right px-4 py-3 font-medium">Fee</th>
                          <th className="text-right px-4 py-3 font-medium">Net Amount</th>
                          <th className="text-right px-4 py-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                        {filteredTransactions.map((tx) => (
                          <tr key={tx.id} className="hover:bg-[#2B3139]/25">
                            <td className="px-4 py-3 text-[#EAECEF] whitespace-nowrap">{tx.txNumber}</td>
                            <td className="px-4 py-3 text-[#848E9C] whitespace-nowrap">
                              {formatDateTime(tx.createdAt)}
                            </td>
                            <td className="px-4 py-3 font-sans whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                                  tx.action === 'DEPOSIT'
                                    ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                                    : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                                }`}
                              >
                                {tx.action}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-sans text-[#EAECEF]">
                              {tx.gateway} · {tx.networkOrMethod}
                            </td>
                            <td className="px-4 py-3 text-[#848E9C] max-w-[210px]" title={tx.destinationAddress}>
                              <div className="truncate">{tx.destinationAddress}</div>
                              {tx.senderWalletAddress && (
                                <div className="text-[10px] text-[#0ECB81] truncate" title={`Origin Sender: ${tx.senderWalletAddress}`}>
                                  From: {tx.senderWalletAddress}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-[#848E9C] max-w-[150px] truncate" title={tx.txHashOrRef}>
                              {tx.onChainVerified && tx.txHashOrRef.startsWith('0x') ? (
                                <a
                                  href={`${bscDepositConfig?.explorerBaseUrl || 'https://bscscan.com'}/tx/${tx.txHashOrRef}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[#F0B90B] hover:underline inline-flex items-center gap-1"
                                >
                                  <span>{tx.txHashOrRef.slice(0, 12)}...</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ) : (
                                tx.txHashOrRef
                              )}
                            </td>
                            <td className="px-4 py-3 text-right text-[#EAECEF] whitespace-nowrap">
                              {tx.amount} {tx.asset}
                            </td>
                            <td className="px-4 py-3 text-right text-[#F0B90B] whitespace-nowrap">
                              {tx.fee} {tx.asset}
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                              {tx.netAmount} {tx.asset}
                            </td>
                            <td className="px-4 py-3 text-right text-[#0ECB81] font-sans font-semibold whitespace-nowrap">
                              {tx.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Transaction Cards */}
                  <div className="md:hidden space-y-2.5">
                    {filteredTransactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#EAECEF]">{tx.txNumber}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              tx.action === 'DEPOSIT'
                                ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                                : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                            }`}
                          >
                            {tx.action}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 font-mono">
                          <span className="text-[#EAECEF] font-bold">
                            {tx.amount} {tx.asset} (Net: {tx.netAmount} {tx.asset})
                          </span>
                          <span className="text-[#0ECB81] font-sans font-semibold">{tx.status}</span>
                        </div>
                        <div className="text-[11px] text-[#848E9C]">
                          {tx.gateway} · {tx.networkOrMethod} · Fee: {tx.fee} {tx.asset}
                        </div>
                        <div className="text-[11px] font-mono text-[#848E9C] break-all">
                          {tx.destinationAddress}
                        </div>
                        <div className="text-[11px] font-mono text-[#848E9C] flex items-center justify-between gap-2 pt-1 border-t border-[#2B3139]/60">
                          <span className="truncate">{tx.txHashOrRef}</span>
                          <span className="shrink-0">{formatDateTime(tx.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : actionMode === 'DEPOSIT' ? (
            <form onSubmit={handleDepositSubmit} className="space-y-4">
              {/* 6 Payment Gateway Options — USDT BEP20 Only Active */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-semibold text-[#848E9C]">
                    Select Deposit Payment Gateway (USDT BEP20 Mode Active)
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 border border-[#0ECB81]/30 text-[10px] font-bold text-[#0ECB81]">
                    USDT (BEP20) Only · Other Gateways Temporarily Disabled
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DEPOSIT_GATEWAYS.map((gw) => {
                    const active = depositGateway === gw.id && gw.enabled;
                    return (
                      <button
                        key={gw.id}
                        type="button"
                        disabled={!gw.enabled}
                        title={
                          gw.enabled
                            ? 'USDT BEP20 Deposit Enabled'
                            : `${gw.title} is temporarily disabled. Only USDT (BEP20) deposits are active.`
                        }
                        onClick={() => gw.enabled && handleSelectDepositGateway(gw.id)}
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          !gw.enabled
                            ? 'border-[#2B3139]/70 bg-[#0B0E11]/40 opacity-45 cursor-not-allowed'
                            : active
                            ? 'border-[#0ECB81] bg-[#0ECB81]/10 cursor-pointer'
                            : 'border-[#2B3139] bg-[#0B0E11] hover:border-[#474D57] cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-[#EAECEF] inline-flex items-center gap-1">
                            {!gw.enabled && <Lock className="w-3 h-3 text-[#848E9C] shrink-0" />}
                            <span>{gw.title}</span>
                          </span>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                              gw.enabled
                                ? 'bg-[#0ECB81]/20 text-[#0ECB81] font-bold'
                                : 'bg-[#2B3139] text-[#848E9C]'
                            }`}
                          >
                            {gw.badge}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#848E9C] mt-1 truncate">{gw.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* CRYPTO MODE: USDT (BEP20 ONLY) with Real Scannable QR Code & Wallet Address */}
              {activeDepositRecord ? (
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl p-4 space-y-4">
                  {/* Network Selector — BEP20 Only Active */}
                  <div>
                    <label className="block text-xs text-[#848E9C] mb-1.5">
                      Select {depositGateway} Network (BEP20 Only)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {depositNetworkOptions.map((net) => {
                        const isBep20 = net.network === 'BEP20';
                        return (
                          <button
                            key={net.network}
                            type="button"
                            disabled={!isBep20}
                            title={
                              isBep20
                                ? 'BNB Smart Chain (BEP20) Active'
                                : `${net.networkLabel} is temporarily disabled. Use BEP20 only.`
                            }
                            onClick={() => isBep20 && setDepositNetwork('BEP20')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                              !isBep20
                                ? 'bg-[#181A20]/50 border-[#2B3139]/60 text-[#5E6673] opacity-50 cursor-not-allowed'
                                : activeDepositRecord.network === net.network
                                ? 'bg-[#F0B90B]/15 border-[#F0B90B] text-[#F0B90B] cursor-pointer'
                                : 'bg-[#181A20] border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF] cursor-pointer'
                            }`}
                          >
                            {!isBep20 && <Lock className="w-3 h-3" />}
                            <span>{net.networkLabel}</span>
                            {!isBep20 && <span className="text-[9px] uppercase">(Disabled)</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* QR Code + Wallet Address Side by Side */}
                  <div className="flex flex-col sm:flex-row items-center gap-5 pt-2">
                    <div className="shrink-0">
                      <QrCodeCanvas
                        value={qrPayload}
                        size={156}
                        label={`${activeDepositRecord.asset} · ${activeDepositRecord.network}`}
                      />
                    </div>

                    <div className="flex-1 w-full space-y-3 min-w-0">
                      <div>
                        <div className="text-[11px] text-[#848E9C] mb-1">
                          {activeDepositRecord.asset === 'USDT' &&
                          activeDepositRecord.network === 'BEP20' &&
                          isRealBep20Enabled
                            ? 'Official Trade Engine Company USDT (BEP20 · BNB Smart Chain) Deposit Address'
                            : `Your ${activeDepositRecord.asset} (${activeDepositRecord.network}) Deposit Wallet Address`}
                        </div>
                        <div className="flex items-center gap-2 bg-[#181A20] border border-[#2B3139] rounded-xl px-3 py-2.5">
                          <span className="text-xs font-mono text-[#EAECEF] break-all flex-1">
                            {activeDepositRecord.address}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyAddress}
                            className="px-2.5 py-1.5 rounded-lg bg-[#2B3139] hover:bg-[#474D57] text-xs font-semibold text-[#F0B90B] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            {copiedAddr ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedAddr ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
                        <div className="bg-[#181A20] rounded-lg px-2.5 py-1.5">
                          <div className="text-[#848E9C] font-sans">Min Deposit</div>
                          <div className="text-[#EAECEF]">
                            {activeDepositRecord.minDeposit} {activeDepositRecord.asset}
                          </div>
                        </div>
                        <div className="bg-[#181A20] rounded-lg px-2.5 py-1.5">
                          <div className="text-[#848E9C] font-sans">Confirmations</div>
                          <div className="text-[#EAECEF]">{activeDepositRecord.confirmations} blocks</div>
                        </div>
                        <div className="bg-[#181A20] rounded-lg px-2.5 py-1.5">
                          <div className="text-[#848E9C] font-sans">Est. Arrival</div>
                          <div className="text-[#0ECB81]">{activeDepositRecord.estArrival}</div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* STEP 2: REAL ON-CHAIN BEP20 VERIFICATION & ORIGIN SENDER WALLET CAPTURE */}
                  {activeDepositRecord.asset === 'USDT' &&
                  activeDepositRecord.network === 'BEP20' &&
                  isRealBep20Enabled ? (
                    <div className="pt-3 border-t border-[#2B3139] space-y-3.5">
                      {/* Captured Origin Return Destination Wallet Banner */}
                      <div className="rounded-xl bg-[#181A20] border border-[#0ECB81]/35 p-3 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-[#0ECB81]">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>Automatic Origin Return Wallet Protection (BEP20)</span>
                        </div>
                        <p className="text-[11px] text-[#848E9C] leading-relaxed">
                          When your BEP20 USDT deposit is verified on BNB Smart Chain, Trade Engine automatically captures your exact <strong className="text-[#EAECEF]">From Sender Wallet Address</strong> and locks it as your <strong className="text-[#F0B90B]">Return Destination Wallet</strong> so your Capital + Profit return directly to the same wallet on maturity.
                        </p>
                        {verifiedOriginBep20Wallet && (
                          <div className="pt-1 flex items-center gap-2 text-[11px] font-mono text-[#EAECEF]">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#0ECB81] shrink-0" />
                            <span className="text-[#848E9C] font-sans">Saved Return Wallet:</span>
                            <span className="text-[#0ECB81] font-bold break-all">
                              {verifiedOriginBep20Wallet}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Method A: 1-Click Pay via MetaMask / Web3 Wallet */}
                      <div className="rounded-xl bg-[#181A20] border border-[#2B3139] p-3.5 space-y-2.5">
                        <div className="text-xs font-bold text-[#F0B90B] flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5" />
                          <span>Option A: Pay Directly with MetaMask / Web3 Wallet (BEP20)</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                          <div>
                            <label className="block text-[11px] text-[#848E9C] mb-1">
                              Deposit Amount (USDT BEP20)
                            </label>
                            <input
                              type="number"
                              step="any"
                              min="5"
                              placeholder="Enter USDT amount (min 5)"
                              value={depositAmountInput}
                              onChange={(e) => setDepositAmountInput(e.target.value)}
                              className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={web3Paying || verifyingOnChain}
                            onClick={handleMetaMaskBep20Pay}
                            className="h-10 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {web3Paying ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Wallet className="w-4 h-4" />
                            )}
                            <span>{web3Paying ? 'Sending via Web3...' : 'Pay via MetaMask / Web3'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Method B: Paste BSC TxHash & Verify On-Chain */}
                      <div className="rounded-xl bg-[#181A20] border border-[#0ECB81]/30 p-3.5 space-y-2.5">
                        <div className="text-xs font-bold text-[#0ECB81]">
                          Option B: Already Sent USDT (BEP20)? Paste BSC TxHash to Verify &amp; Credit
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] text-[#848E9C] mb-1">
                              BNB Smart Chain Transaction Hash (0x...)
                            </label>
                            <input
                              type="text"
                              value={bep20TxHashInput}
                              onChange={(e) => setBep20TxHashInput(e.target.value)}
                              placeholder="0x... (Paste 66-character BSC TxHash from Binance / Trust Wallet / MetaMask)"
                              className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#0ECB81] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={verifyingOnChain || web3Paying || !bep20TxHashInput.trim()}
                            className="h-10 px-4 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 disabled:opacity-60 text-[#0B0E11] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {verifyingOnChain ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <ShieldCheck className="w-4 h-4" />
                            )}
                            <span>{verifyingOnChain ? 'Checking BSC...' : 'Verify On-Chain & Credit'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Standard Deposit Amount & Credit to Respective Wallet Address */
                    <div className="pt-3 border-t border-[#2B3139] grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <div>
                        <label className="block text-xs text-[#848E9C] mb-1">
                          Deposit Amount ({activeDepositRecord.asset})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.0001"
                          required
                          placeholder="Enter deposit amount"
                          value={depositAmountInput}
                          onChange={(e) => setDepositAmountInput(e.target.value)}
                          className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] focus:border-[#0ECB81] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="h-10 px-4 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] font-bold text-xs transition-colors"
                      >
                        {submitting
                          ? 'Confirming On-Chain...'
                          : `Confirm ${activeDepositRecord.asset} Deposit to Wallet`}
                      </button>
                    </div>
                  )}
                </div>
              ) : depositGateway === 'PAYPAL' ? (
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#EAECEF]">
                    <CreditCard className="w-4 h-4 text-[#F0B90B]" />
                    <span>PayPal Instant Crypto Deposit</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-[#848E9C] mb-1">PayPal Account Email</label>
                      <input
                        type="email"
                        required
                        value={paypalEmail}
                        onChange={(e) => setPaypalEmail(e.target.value)}
                        className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#848E9C] mb-1">Credit Wallet Asset</label>
                      <select
                        value={fiatTargetAsset}
                        onChange={(e) => setFiatTargetAsset(e.target.value as 'USDT' | 'USDC')}
                        className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF]"
                      >
                        <option value="USDT">USDT (Tether)</option>
                        <option value="USDC">USDC (USD Coin)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#848E9C] mb-1">Amount (USD)</label>
                      <input
                        type="number"
                        step="any"
                        min="10"
                        required
                        placeholder="Enter deposit amount"
                        value={depositAmountInput}
                        onChange={(e) => setDepositAmountInput(e.target.value)}
                        className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#848E9C]">
                    <span>Gateway Fee: 1.50% · Instant credit to your {fiatTargetAsset} wallet</span>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="h-10 px-5 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] font-bold text-xs"
                    >
                      {submitting ? 'Authorizing PayPal...' : `Deposit via PayPal`}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#EAECEF]">
                    <Building2 className="w-4 h-4 text-[#F0B90B]" />
                    <span>Bank Wire Deposit (SWIFT / Fedwire / SEPA)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono bg-[#181A20] border border-[#2B3139] rounded-xl p-3">
                    <div>
                      <span className="text-[#848E9C] font-sans">Beneficiary:</span>{' '}
                      <span className="text-[#EAECEF]">Trade Engine Custody Ltd.</span>
                    </div>
                    <div>
                      <span className="text-[#848E9C] font-sans">SWIFT / BIC:</span>{' '}
                      <span className="text-[#EAECEF]">TEUSUS33XXX</span>
                    </div>
                    <div>
                      <span className="text-[#848E9C] font-sans">Account / IBAN:</span>{' '}
                      <span className="text-[#EAECEF]">US89 0210 0002 8841 9012</span>
                    </div>
                    <div>
                      <span className="text-[#848E9C] font-sans">Required Memo:</span>{' '}
                      <span className="text-[#F0B90B] font-bold">{user.tradeEngineUid}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-[#848E9C] mb-1">Sending Bank Name</label>
                      <input
                        type="text"
                        required
                        placeholder="Enter sending bank name"
                        value={wireSenderBank}
                        onChange={(e) => setWireSenderBank(e.target.value)}
                        className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#848E9C] mb-1">Credit Wallet Asset</label>
                      <select
                        value={fiatTargetAsset}
                        onChange={(e) => setFiatTargetAsset(e.target.value as 'USDT' | 'USDC')}
                        className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF]"
                      >
                        <option value="USDT">USDT (1:1 USD)</option>
                        <option value="USDC">USDC (1:1 USD)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#848E9C] mb-1">Wire Amount (USD)</label>
                      <input
                        type="number"
                        step="any"
                        min="50"
                        required
                        placeholder="Enter wire amount"
                        value={depositAmountInput}
                        onChange={(e) => setDepositAmountInput(e.target.value)}
                        className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#848E9C]">
                    <span>0% Wire Deposit Fee · Credited directly to {fiatTargetAsset} wallet</span>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="h-10 px-5 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] font-bold text-xs"
                    >
                      {submitting ? 'Confirming Wire...' : `Submit Bank Wire Deposit`}
                    </button>
                  </div>
                </div>
              )}
            </form>
          ) : (
            /* WITHDRAWAL FORM — USDT BEP20 ONLY + ACTIVE SMART YIELD PLAN LOCK */
            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              {!hasActiveYieldPlan && (
                <div className="rounded-2xl border border-[#F6465D]/40 bg-[#F6465D]/10 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-[#F6465D] shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="text-xs sm:text-sm font-extrabold text-[#F6465D]">
                          Withdrawals Locked — Active Smart Yield Returns Plan Required
                        </div>
                        <p className="text-[11px] sm:text-xs text-[#EAECEF]/90 leading-relaxed">
                          Your ID currently has no active running Smart Yield Returns cycle. To withdraw funds or team commissions, reinvest at least{' '}
                          <strong className="text-[#F0B90B] font-mono">
                            {minRequiredReinvestUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                          </strong>
                          {highestPreviousPrincipal > 0
                            ? ` (equal to or higher than your previous ${highestPreviousPrincipal.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT investment)`
                            : ''}{' '}
                          in Smart Yield Returns.
                        </p>
                        {pendingCommissionUsdt > 0 && (
                          <div className="text-[11px] font-semibold text-[#F0B90B]">
                            Pending Held Team Commissions Ready to Auto-Release on Reinvestment:{' '}
                            <span className="font-mono font-extrabold">
                              +{pendingCommissionUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('business_plan')}
                        className="h-9 px-4 rounded-xl bg-[#0ECB81] hover:bg-[#10D88B] text-[#0B0E11] font-extrabold text-xs shrink-0 cursor-pointer transition-colors"
                      >
                        Reinvest Now to Unlock →
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-semibold text-[#848E9C]">
                    Select Withdrawal Mode / Payment Gateway (USDT BEP20 Only)
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 border border-[#F0B90B]/30 text-[10px] font-bold text-[#F0B90B]">
                    USDT (BEP20) Only · Other Gateways Disabled
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {WITHDRAW_GATEWAYS.map((gw) => {
                    const active = withdrawGateway === gw.id && gw.enabled;
                    return (
                      <button
                        key={gw.id}
                        type="button"
                        disabled={!gw.enabled}
                        title={
                          gw.enabled
                            ? 'USDT (BEP20) Withdrawal Enabled'
                            : `${gw.title} is temporarily disabled. Only USDT (BEP20) withdrawals are active.`
                        }
                        onClick={() => {
                          if (!gw.enabled) return;
                          setWithdrawGateway('CRYPTO');
                          setWithdrawAsset('USDT');
                          setWithdrawNetwork('BEP20');
                          setFeedback(null);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-colors ${
                          !gw.enabled
                            ? 'border-[#2B3139]/70 bg-[#0B0E11]/40 opacity-45 cursor-not-allowed'
                            : active
                            ? 'border-[#F0B90B] bg-[#F0B90B]/10 cursor-pointer'
                            : 'border-[#2B3139] bg-[#0B0E11] hover:border-[#474D57] cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-[#EAECEF] inline-flex items-center gap-1">
                            {!gw.enabled && <Lock className="w-3 h-3 text-[#848E9C] shrink-0" />}
                            <span>{gw.title}</span>
                          </span>
                          {!gw.enabled && (
                            <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-[#2B3139] text-[#848E9C]">
                              Disabled
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#848E9C] mt-0.5 truncate">{gw.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[#848E9C] mb-1">Crypto Asset (USDT Only)</label>
                    <select
                      value="USDT"
                      onChange={() => {
                        setWithdrawAsset('USDT');
                        setWithdrawNetwork('BEP20');
                      }}
                      className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-xs font-semibold text-[#EAECEF]"
                    >
                      {wallets.map((w) => (
                        <option key={w.asset} value={w.asset} disabled={w.asset !== 'USDT'}>
                          {w.asset === 'USDT'
                            ? `USDT (Avail: ${w.free.toFixed(2)})`
                            : `${w.asset} — Temporarily Disabled`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#848E9C] mb-1">Network (BEP20 Only)</label>
                    <select
                      value="BEP20"
                      onChange={() => setWithdrawNetwork('BEP20')}
                      className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF]"
                    >
                      <option value="BEP20">BNB Smart Chain (BEP20) — Active</option>
                      <option value="TRC20" disabled>Tron (TRC20) — Temporarily Disabled</option>
                      <option value="ERC20" disabled>Ethereum (ERC20) — Temporarily Disabled</option>
                      <option value="SOL" disabled>Solana (SPL) — Temporarily Disabled</option>
                      <option value="BTC" disabled>Bitcoin (SegWit) — Temporarily Disabled</option>
                      <option value="ARBITRUM" disabled>Arbitrum One — Temporarily Disabled</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#848E9C] mb-1">Amount (USDT)</label>
                    <input
                      type="number"
                      step="any"
                      min="2"
                      required
                      disabled={!hasActiveYieldPlan}
                      placeholder="Enter withdrawal amount"
                      value={withdrawAmountInput}
                      onChange={(e) => setWithdrawAmountInput(e.target.value)}
                      className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] disabled:opacity-50 rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1">
                    Destination External USDT (BEP20 · 0x...) Wallet Address
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!hasActiveYieldPlan}
                    value={withdrawDestAddress}
                    onChange={(e) => setWithdrawDestAddress(e.target.value)}
                    placeholder="Enter 0x... BNB Smart Chain (BEP20) destination address"
                    className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] disabled:opacity-50 rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!hasActiveYieldPlan || submitting}
                className={`w-full h-11 rounded-xl font-bold text-xs transition-colors inline-flex items-center justify-center gap-2 ${
                  !hasActiveYieldPlan
                    ? 'bg-[#2B3139] text-[#848E9C] border border-[#F6465D]/40 cursor-not-allowed'
                    : 'bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-50 text-[#0B0E11] cursor-pointer'
                }`}
              >
                {!hasActiveYieldPlan && <Lock className="w-4 h-4 text-[#F6465D]" />}
                <span>
                  {!hasActiveYieldPlan
                    ? 'Withdraw Locked — Active Smart Yield Returns Plan Required'
                    : submitting
                    ? 'Processing BEP20 Withdrawal...'
                    : 'Withdraw USDT via BEP20 (BNB Smart Chain)'}
                </span>
              </button>
            </form>
          )}

          {feedback && (
            <div
              className={`text-xs px-3.5 py-2.5 rounded-xl border flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                  : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>

      {/* Asset Holdings Table */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#EAECEF]">Spot Balances</h2>
          <span className="text-xs text-[#848E9C]">Tap Deposit / Withdraw on any coin</span>
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Coin</th>
                <th className="text-right px-5 py-3 font-medium">Available</th>
                <th className="text-right px-5 py-3 font-medium">In Order / Escrow</th>
                <th className="text-right px-5 py-3 font-medium">Live Price</th>
                <th className="text-right px-5 py-3 font-medium">Total Value USD</th>
                <th className="text-right px-5 py-3 font-medium">Unrealized PnL</th>
                <th className="text-right px-5 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
              {enrichedWallets.map((w) => {
                const pnlUp = w.unrealizedPnlUsd >= 0;
                const isStable = w.asset === 'USDT' || w.asset === 'USDC';
                return (
                  <tr key={w.asset} className="hover:bg-[#2B3139]/30">
                    <td className="px-5 py-3 font-sans">
                      <div className="font-bold text-[#EAECEF]">{w.asset}</div>
                      <div className="text-[11px] text-[#848E9C]">{w.name}</div>
                    </td>
                    <td className="px-5 py-3 text-right text-[#EAECEF]">
                      {isStable ? w.free.toFixed(2) : formatQty(w.free)}
                    </td>
                    <td className="px-5 py-3 text-right text-[#848E9C]">
                      {isStable ? w.locked.toFixed(2) : formatQty(w.locked)}
                    </td>
                    <td className="px-5 py-3 text-right text-[#EAECEF]">${formatPrice(w.livePrice)}</td>
                    <td className="px-5 py-3 text-right font-semibold text-[#EAECEF]">{formatUsd(w.valueUsd)}</td>
                    <td
                      className={`px-5 py-3 text-right font-bold ${
                        isStable ? 'text-[#848E9C]' : pnlUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                      }`}
                    >
                      {isStable ? '—' : formatUsd(w.unrealizedPnlUsd, true)}
                    </td>
                    <td className="px-5 py-3 text-right space-x-2 font-sans">
                      {w.asset === 'USDT' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => focusMode('DEPOSIT', 'USDT')}
                            className="text-[#0ECB81] hover:underline font-semibold cursor-pointer"
                          >
                            Deposit (BEP20)
                          </button>
                          <button
                            type="button"
                            onClick={() => focusMode('WITHDRAW', 'USDT')}
                            className="text-[#F0B90B] hover:underline font-semibold cursor-pointer"
                          >
                            Withdraw (BEP20)
                          </button>
                        </>
                      ) : (
                        <span
                          title="Only USDT (BEP20) deposits & withdrawals are currently enabled"
                          className="text-[11px] text-[#5E6673] inline-flex items-center gap-1"
                        >
                          <Lock className="w-3 h-3" />
                          USDT BEP20 Only
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="md:hidden divide-y divide-[#2B3139]">
          {enrichedWallets.map((w) => {
            const pnlUp = w.unrealizedPnlUsd >= 0;
            const isStable = w.asset === 'USDT' || w.asset === 'USDC';
            return (
              <div key={w.asset} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-[#EAECEF]">{w.asset}</div>
                  <div className="text-xs text-[#848E9C]">
                    {isStable ? w.free.toFixed(2) : formatQty(w.free)} available
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-sm font-bold text-[#EAECEF]">{formatUsd(w.valueUsd)}</div>
                  {!isStable && (
                    <div className={`text-xs font-semibold ${pnlUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {formatUsd(w.unrealizedPnlUsd, true)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Deposit & Withdrawal Gateway Transaction History (quick bottom ledger when in Deposit / Withdraw mode) */}
      {actionMode !== 'HISTORY' && (
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#EAECEF]">
                Deposit & Withdrawal History ({sortedTransactions.length})
              </h2>
              <span className="text-xs text-[#848E9C]">On-chain & Gateway Settlement Receipts</span>
            </div>
            <button
              type="button"
              onClick={() => focusMode('HISTORY')}
              className="h-8 px-3 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <History className="w-3.5 h-3.5" />
              Open Full History
            </button>
          </div>

          {sortedTransactions.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#848E9C]">No deposits or withdrawals recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Tx #</th>
                    <th className="text-left px-4 py-3 font-medium">Type</th>
                    <th className="text-left px-4 py-3 font-medium">Gateway / Network</th>
                    <th className="text-left px-4 py-3 font-medium">Wallet Address / Destination</th>
                    <th className="text-right px-4 py-3 font-medium">Amount</th>
                    <th className="text-right px-4 py-3 font-medium">Fee</th>
                    <th className="text-right px-4 py-3 font-medium">Net</th>
                    <th className="text-right px-4 py-3 font-medium">Status</th>
                    <th className="text-right px-4 py-3 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                  {sortedTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#2B3139]/25">
                      <td className="px-4 py-3 text-[#EAECEF]">{tx.txNumber}</td>
                      <td
                        className={`px-4 py-3 font-sans font-bold ${
                          tx.action === 'DEPOSIT' ? 'text-[#0ECB81]' : 'text-[#F0B90B]'
                        }`}
                      >
                        {tx.action}
                      </td>
                      <td className="px-4 py-3 font-sans text-[#EAECEF]">
                        {tx.gateway} · {tx.networkOrMethod}
                      </td>
                      <td className="px-4 py-3 text-[#848E9C] max-w-[220px] truncate">
                        {tx.destinationAddress}
                      </td>
                      <td className="px-4 py-3 text-right text-[#EAECEF]">
                        {tx.amount} {tx.asset}
                      </td>
                      <td className="px-4 py-3 text-right text-[#F0B90B]">
                        {tx.fee} {tx.asset}
                      </td>
                      <td className="px-4 py-3 text-right text-[#EAECEF] font-semibold">
                        {tx.netAmount} {tx.asset}
                      </td>
                      <td className="px-4 py-3 text-right text-[#0ECB81] font-sans font-semibold">
                        {tx.status}
                      </td>
                      <td className="px-4 py-3 text-right text-[#848E9C]">{formatDateTime(tx.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ON-CHAIN VERIFICATION SUCCESSFULLY POP-UP DETAILS */}
      {onChainSuccessModal && (
        <div
          className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setOnChainSuccessModal(null)}
          role="dialog"
          aria-modal="true"
          aria-label="On-Chain Verification Successfully"
        >
          <div
            className="w-full max-w-lg bg-[#181A20] border border-[#0ECB81]/50 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#0B0E11] border-b border-[#2B3139] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0ECB81]/15 border border-[#0ECB81]/40 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-[#0ECB81]" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-[#0ECB81]">
                    On-Chain Verification Successfully
                  </h3>
                  <p className="text-[11px] text-[#848E9C]">
                    BNB Smart Chain (BEP20) transaction confirmed &amp; credited
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOnChainSuccessModal(null)}
                className="w-8 h-8 rounded-lg bg-[#181A20] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF] flex items-center justify-center cursor-pointer"
                aria-label="Close popup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl border border-[#2B3139] bg-[#0B0E11] overflow-hidden">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-[#2B3139]">
                    <tr className="bg-[#0ECB81]/10">
                      <td className="px-3.5 py-2.5 text-[#EAECEF] font-bold">Amount Credited</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-extrabold text-[#0ECB81] text-sm">
                        +{onChainSuccessModal.creditedUsdt.toFixed(2)} USDT (BEP20)
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">BSC Confirmations</td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#EAECEF]">
                        {onChainSuccessModal.confirmations} Blocks Verified
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Transaction Hash</td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-[11px] text-[#F0B90B]">
                        <div className="truncate max-w-[230px] ml-auto">{onChainSuccessModal.txHash}</div>
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Captured Origin / Return Wallet</td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-[11px] text-[#0ECB81]">
                        <div className="truncate max-w-[230px] ml-auto">
                          {onChainSuccessModal.capturedOriginWallet}
                        </div>
                      </td>
                    </tr>
                    {onChainSuccessModal.companyAddress && (
                      <tr>
                        <td className="px-3.5 py-2.5 text-[#848E9C]">Treasury Deposit Address</td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-[11px] text-[#EAECEF]">
                          <div className="truncate max-w-[230px] ml-auto">
                            {onChainSuccessModal.companyAddress}
                          </div>
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td className="px-3.5 py-2.5 text-[#848E9C]">Verified Timestamp</td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-[11px] text-[#EAECEF]">
                        {formatDateTime(onChainSuccessModal.verifiedAt)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="flex items-center gap-2.5">
                {onChainSuccessModal.explorerUrl && (
                  <a
                    href={onChainSuccessModal.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 h-10 rounded-xl bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-xs font-bold text-[#F0B90B] inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View on BscScan</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setOnChainSuccessModal(null)}
                  className="flex-1 h-10 rounded-xl bg-[#0ECB81] hover:bg-[#34D399] text-[#0B0E11] text-xs font-extrabold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
