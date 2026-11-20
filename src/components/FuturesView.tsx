import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Flame, Search, Shield } from 'lucide-react';
import type {
  AppRoute,
  Candle,
  FuturesMarginMode,
  FuturesOrderRecord,
  FuturesOrderType,
  FuturesPosition,
  FuturesPositionSide,
  MarketPair,
  OrderBookSnapshot,
  WalletAsset,
} from '../types/trading';
import { formatCompactUsd, formatDateTime, formatPrice, formatQty, formatQuoteAmount } from '../utils/format';
import { CandlestickChart } from './CandlestickChart';
import { TradingSuiteBar } from './TradingSuiteBar';

interface FuturesViewProps {
  tickers: MarketPair[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  candles: Candle[];
  interval: string;
  onIntervalChange: (interval: string) => void;
  orderBook: OrderBookSnapshot | null;
  wallets: WalletAsset[];
  marginMode: FuturesMarginMode;
  leverageBySymbol: Record<string, number>;
  positions: FuturesPosition[];
  futuresOrders: FuturesOrderRecord[];
  onUpdateSettings: (payload: {
    symbol?: string;
    leverage?: number;
    marginMode?: FuturesMarginMode;
  }) => Promise<void>;
  onPlaceFuturesOrder: (payload: {
    symbol: string;
    side: FuturesPositionSide;
    orderType: FuturesOrderType;
    marginMode: FuturesMarginMode;
    leverage: number;
    qty: number;
    limitPrice?: number;
    takeProfitPrice?: number;
    stopLossPrice?: number;
  }) => Promise<void>;
  onClosePosition: (positionId: string, closePct?: number) => Promise<void>;
  onNavigate?: (route: AppRoute) => void;
}

const LEVERAGE_PRESETS = [1, 3, 5, 10, 20, 50, 75, 100, 125];

export const FuturesView: React.FC<FuturesViewProps> = ({
  tickers,
  selectedSymbol,
  onSelectSymbol,
  candles,
  interval,
  onIntervalChange,
  orderBook,
  wallets,
  marginMode,
  leverageBySymbol,
  positions,
  futuresOrders,
  onUpdateSettings,
  onPlaceFuturesOrder,
  onClosePosition,
  onNavigate,
}) => {
  const activePair = useMemo(
    () => tickers.find((t) => t.symbol === selectedSymbol) || tickers[0],
    [tickers, selectedSymbol]
  );

  const [pairPickerOpen, setPairPickerOpen] = useState(false);
  const [pairQuery, setPairQuery] = useState('');
  const [side, setSide] = useState<FuturesPositionSide>('LONG');
  const [orderType, setOrderType] = useState<FuturesOrderType>('MARKET');
  const [localMode, setLocalMode] = useState<FuturesMarginMode>(marginMode);
  const [leverage, setLeverage] = useState<number>(leverageBySymbol[selectedSymbol] || 10);
  const [qtyInput, setQtyInput] = useState('');
  const [limitPriceInput, setLimitPriceInput] = useState('');
  const [enableTpSl, setEnableTpSl] = useState(false);
  const [tpInput, setTpInput] = useState('');
  const [slInput, setSlInput] = useState('');
  const [bottomTab, setBottomTab] = useState<'positions' | 'history'>('positions');
  const [submitting, setSubmitting] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLocalMode(marginMode);
  }, [marginMode]);

  useEffect(() => {
    setLeverage(leverageBySymbol[selectedSymbol] || 10);
    if (activePair) {
      setLimitPriceInput(activePair.price.toString());
      setTpInput((activePair.price * 1.04).toFixed(activePair.price >= 10 ? 2 : 5));
      setSlInput((activePair.price * 0.97).toFixed(activePair.price >= 10 ? 2 : 5));
    }
  }, [selectedSymbol]);

  const freeUsdt = wallets.find((w) => w.asset === 'USDT')?.free ?? 0;

  const filteredPairs = useMemo(() => {
    const q = pairQuery.trim().toLowerCase();
    if (!q) return tickers.slice(0, 30);
    return tickers.filter(
      (p) =>
        p.symbol.toLowerCase().includes(q) ||
        p.displayPair.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q)
    );
  }, [tickers, pairQuery]);

  if (!activePair) {
    return <div className="p-6 text-sm text-[#848E9C]">Loading Futures contracts...</div>;
  }

  const markPrice = activePair.price * 1.0002;
  const indexPrice = activePair.price * 0.9999;
  const fundingRatePct = activePair.change24h >= 0 ? 0.0124 : -0.0086;
  const execPrice =
    orderType === 'MARKET'
      ? markPrice
      : Number.parseFloat(limitPriceInput) || markPrice;
  const qtyNum = Number.parseFloat(qtyInput) || 0;
  const notionalUsdt = qtyNum * execPrice;
  const estMarginUsdt = leverage > 0 ? notionalUsdt / leverage : notionalUsdt;
  const estFeeUsdt = notionalUsdt * 0.0005;

  const applyMarginPct = (pct: number) => {
    if (execPrice <= 0) return;
    const allocMargin = freeUsdt * (pct / 100) * 0.98;
    const targetNotional = allocMargin * leverage;
    const calcQty = targetNotional / execPrice;
    setQtyInput(calcQty > 0 ? calcQty.toFixed(4) : '');
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      await onPlaceFuturesOrder({
        symbol: activePair.symbol,
        side,
        orderType,
        marginMode: localMode,
        leverage,
        qty: qtyNum,
        limitPrice: orderType === 'MARKET' ? undefined : execPrice,
        takeProfitPrice: enableTpSl ? Number.parseFloat(tpInput) || undefined : undefined,
        stopLossPrice: enableTpSl ? Number.parseFloat(slInput) || undefined : undefined,
      });
      setQtyInput('');
      setFeedback({
        type: 'ok',
        text: `${side} ${leverage}x ${activePair.symbol}-PERP order executed (${notionalUsdt.toFixed(2)} USDT notional).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Futures order failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = async (posId: string, pct: number) => {
    setClosingId(posId);
    setFeedback(null);
    try {
      await onClosePosition(posId, pct);
      setFeedback({ type: 'ok', text: `Position settled (${pct}%) in USDT.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to close position.',
      });
    } finally {
      setClosingId(null);
    }
  };

  const totalUnrealizedPnl = positions.reduce((acc, p) => {
    const live = tickers.find((t) => t.symbol === p.symbol)?.price || p.entryPrice;
    const delta = p.side === 'LONG' ? live - p.entryPrice : p.entryPrice - live;
    return acc + delta * p.qty;
  }, 0);

  return (
    <div className="flex flex-col gap-2 p-2 sm:p-3 max-w-[1600px] mx-auto w-full">
      {/* Trading Suite Mode Switcher */}
      {onNavigate && (
        <TradingSuiteBar
          active="futures"
          onSelect={(tab) => onNavigate(tab)}
          rightMeta={
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="text-[#848E9C]">Unrealized PnL:</span>
              <span className={`font-bold ${totalUnrealizedPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                {formatQuoteAmount(totalUnrealizedPnl, 'USDT', true)}
              </span>
            </div>
          }
        />
      )}

      {/* Perpetual Contract Header Strip */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 relative">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => setPairPickerOpen((prev) => !prev)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] transition-colors"
            >
              <Flame className="w-4 h-4 text-[#F0B90B]" />
              <span className="text-base sm:text-lg font-bold text-[#EAECEF] whitespace-nowrap">
                {activePair.symbol}-PERP
              </span>
              <ChevronDown className="w-4 h-4 text-[#848E9C]" />
            </button>

            {pairPickerOpen && (
              <div className="absolute left-0 top-12 z-40 w-[300px] sm:w-[340px] bg-[#1E2329] border border-[#2B3139] rounded-xl shadow-2xl overflow-hidden">
                <div className="p-2.5 border-b border-[#2B3139]">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={pairQuery}
                      onChange={(e) => setPairQuery(e.target.value)}
                      placeholder="Search perpetual contracts..."
                      className="w-full h-9 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none focus:border-[#F0B90B]"
                    />
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#2B3139]/50">
                  {filteredPairs.map((pair) => (
                    <button
                      key={pair.symbol}
                      type="button"
                      onClick={() => {
                        onSelectSymbol(pair.symbol);
                        setPairPickerOpen(false);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#2B3139]/60"
                    >
                      <div>
                        <div className="text-xs font-bold text-[#EAECEF]">{pair.symbol}-PERP</div>
                        <div className="text-[11px] text-[#848E9C]">USDT-M Perpetual · Up to 125x</div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs text-[#EAECEF]">{formatPrice(pair.price)} USDT</div>
                        <div className={`text-[11px] ${pair.change24h >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                          {pair.change24h >= 0 ? '+' : ''}
                          {pair.change24h.toFixed(2)}%
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="font-mono tabular-nums">
            <div className={`text-lg sm:text-xl font-bold ${activePair.change24h >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              {formatPrice(markPrice)} USDT
            </div>
            <div className="text-[11px] text-[#848E9C]">Mark Price</div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-6 gap-y-2 text-xs font-mono tabular-nums w-full sm:w-auto">
          <div>
            <div className="text-[11px] text-[#848E9C]">Index Price</div>
            <div className="text-[#EAECEF]">{formatPrice(indexPrice)}</div>
          </div>
          <div>
            <div className="text-[11px] text-[#848E9C]">Funding / 8h</div>
            <div className="text-[#F0B90B]">
              {fundingRatePct >= 0 ? '+' : ''}
              {fundingRatePct.toFixed(4)}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#848E9C]">24h Change</div>
            <div className={activePair.change24h >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
              {activePair.change24h >= 0 ? '+' : ''}
              {activePair.change24h.toFixed(2)}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#848E9C]">Open Interest</div>
            <div className="text-[#EAECEF]">{formatCompactUsd(activePair.volume24hUsd * 0.18)}</div>
          </div>
        </div>
      </div>

      {/* Main Futures Terminal Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
        {/* Chart */}
        <div className="lg:col-span-6 xl:col-span-7 bg-[#181A20] border border-[#2B3139] rounded-xl overflow-hidden">
          <CandlestickChart
            symbol={`${activePair.symbol}-PERP`}
            candles={candles}
            interval={interval}
            onIntervalChange={onIntervalChange}
            livePrice={markPrice}
          />
        </div>

        {/* Order Book */}
        <div className="lg:col-span-3 xl:col-span-2 bg-[#181A20] border border-[#2B3139] rounded-xl p-2.5 flex flex-col justify-between text-[11px] font-mono tabular-nums">
          <div className="text-xs font-sans font-bold text-[#EAECEF] pb-2 border-b border-[#2B3139]">
            Perpetual Depth
          </div>
          <div className="space-y-0.5 py-1.5">
            {(orderBook?.asks || []).slice(-7).map((lvl, idx) => (
              <button
                key={`fa-${idx}`}
                type="button"
                onClick={() => setLimitPriceInput(lvl.price.toString())}
                className="w-full relative grid grid-cols-2 py-0.5 px-1 hover:bg-[#2B3139]/40 rounded text-left"
              >
                <span className="text-[#F6465D]">{formatPrice(lvl.price)}</span>
                <span className="text-right text-[#EAECEF]">{formatQty(lvl.qty)}</span>
              </button>
            ))}
          </div>
          <div className="py-1.5 border-y border-[#2B3139] text-center font-bold text-sm text-[#EAECEF]">
            {formatPrice(markPrice)} USDT
          </div>
          <div className="space-y-0.5 py-1.5">
            {(orderBook?.bids || []).slice(0, 7).map((lvl, idx) => (
              <button
                key={`fb-${idx}`}
                type="button"
                onClick={() => setLimitPriceInput(lvl.price.toString())}
                className="w-full relative grid grid-cols-2 py-0.5 px-1 hover:bg-[#2B3139]/40 rounded text-left"
              >
                <span className="text-[#0ECB81]">{formatPrice(lvl.price)}</span>
                <span className="text-right text-[#EAECEF]">{formatQty(lvl.qty)}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Futures Margin & Execution Ticket */}
        <div className="lg:col-span-3 bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-3">
          {/* Margin Mode + Leverage Controls */}
          <div className="grid grid-cols-2 gap-2">
            <select
              value={localMode}
              onChange={(e) => {
                const mode = e.target.value as FuturesMarginMode;
                setLocalMode(mode);
                onUpdateSettings({ marginMode: mode }).catch(() => undefined);
              }}
              className="h-9 px-2.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-bold text-[#EAECEF] outline-none"
            >
              <option value="CROSS">Cross Margin</option>
              <option value="ISOLATED">Isolated Margin</option>
            </select>

            <select
              value={leverage}
              onChange={(e) => {
                const lev = Number(e.target.value);
                setLeverage(lev);
                onUpdateSettings({ symbol: activePair.symbol, leverage: lev }).catch(() => undefined);
              }}
              className="h-9 px-2.5 bg-[#0B0E11] border border-[#F0B90B]/50 rounded-lg text-xs font-mono font-bold text-[#F0B90B] outline-none"
            >
              {LEVERAGE_PRESETS.map((lev) => (
                <option key={lev} value={lev}>
                  {lev}x Leverage
                </option>
              ))}
            </select>
          </div>

          {/* Long / Short Toggle */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-lg">
            <button
              type="button"
              onClick={() => setSide('LONG')}
              className={`py-2 text-xs font-bold rounded-md transition-colors ${
                side === 'LONG' ? 'bg-[#0ECB81] text-[#0B0E11]' : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Open Long
            </button>
            <button
              type="button"
              onClick={() => setSide('SHORT')}
              className={`py-2 text-xs font-bold rounded-md transition-colors ${
                side === 'SHORT' ? 'bg-[#F6465D] text-white' : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Open Short
            </button>
          </div>

          {/* Order Type */}
          <div className="flex items-center gap-3 border-b border-[#2B3139] pb-2 text-xs">
            {(['MARKET', 'LIMIT', 'STOP_MARKET'] as FuturesOrderType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrderType(t)}
                className={`font-semibold ${
                  orderType === t ? 'text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {t === 'STOP_MARKET' ? 'Stop-Market' : t === 'LIMIT' ? 'Limit' : 'Market'}
              </button>
            ))}
          </div>

          <div className="flex justify-between text-xs">
            <span className="text-[#848E9C]">Available Margin</span>
            <span className="font-mono text-[#EAECEF]">{freeUsdt.toFixed(2)} USDT</span>
          </div>

          <form onSubmit={handlePlaceOrder} className="space-y-2.5">
            {orderType !== 'MARKET' && (
              <div>
                <label className="block text-[11px] text-[#848E9C] mb-1">
                  {orderType === 'STOP_MARKET' ? 'Trigger Price (USDT)' : 'Limit Price (USDT)'}
                </label>
                <input
                  type="number"
                  step="any"
                  value={limitPriceInput}
                  onChange={(e) => setLimitPriceInput(e.target.value)}
                  className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-[#848E9C] mb-1">
                Size ({activePair.baseAsset})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                placeholder={`0.00 ${activePair.baseAsset}`}
                className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[10, 25, 50, 75].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyMarginPct(pct)}
                  className="py-1 text-[11px] font-mono bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] rounded text-[#848E9C] hover:text-[#EAECEF]"
                >
                  {pct}%
                </button>
              ))}
            </div>

            {/* TP / SL Toggle */}
            <label className="flex items-center gap-2 text-xs text-[#EAECEF] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={enableTpSl}
                onChange={(e) => setEnableTpSl(e.target.checked)}
                className="accent-[#F0B90B]"
              />
              <span>Attach TP / SL</span>
            </label>

            {enableTpSl && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[#0ECB81] mb-1">Take Profit</label>
                  <input
                    type="number"
                    step="any"
                    value={tpInput}
                    onChange={(e) => setTpInput(e.target.value)}
                    className="w-full h-8 px-2 bg-[#0B0E11] border border-[#2B3139] rounded text-xs font-mono text-[#EAECEF] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#F6465D] mb-1">Stop Loss</label>
                  <input
                    type="number"
                    step="any"
                    value={slInput}
                    onChange={(e) => setSlInput(e.target.value)}
                    className="w-full h-8 px-2 bg-[#0B0E11] border border-[#2B3139] rounded text-xs font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              </div>
            )}

            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-lg p-2.5 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Position Notional</span>
                <span className="text-[#EAECEF]">{formatQuoteAmount(notionalUsdt, 'USDT')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Initial Margin ({leverage}x)</span>
                <span className="text-[#EAECEF]">{formatQuoteAmount(estMarginUsdt, 'USDT')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Est. Fee (0.05%)</span>
                <span className="text-[#F0B90B]">{estFeeUsdt.toFixed(4)} USDT</span>
              </div>
            </div>

            {feedback && (
              <div
                className={`text-xs px-3 py-2 rounded-lg border ${
                  feedback.type === 'ok'
                    ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                    : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || qtyNum <= 0}
              className={`w-full h-11 rounded-lg font-bold text-sm transition-colors disabled:opacity-50 ${
                side === 'LONG'
                  ? 'bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11]'
                  : 'bg-[#F6465D] hover:bg-[#F6465D]/90 text-white'
              }`}
            >
              {submitting
                ? 'Executing...'
                : `${side === 'LONG' ? 'Buy / Long' : 'Sell / Short'} ${activePair.baseAsset} (${leverage}x)`}
            </button>
          </form>
        </div>
      </div>

      {/* Positions & Futures History Ledger */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl overflow-hidden">
        <div className="flex items-center gap-5 px-4 border-b border-[#2B3139]">
          <button
            type="button"
            onClick={() => setBottomTab('positions')}
            className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
              bottomTab === 'positions'
                ? 'border-[#F0B90B] text-[#F0B90B]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            Open Positions ({positions.length})
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('history')}
            className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
              bottomTab === 'history'
                ? 'border-[#F0B90B] text-[#F0B90B]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            Futures Order History ({futuresOrders.length})
          </button>
        </div>

        {bottomTab === 'positions' ? (
          positions.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#848E9C]">
              No active perpetual positions. Open a Long or Short position above.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Contract</th>
                    <th className="text-left px-4 py-3 font-medium">Mode</th>
                    <th className="text-right px-4 py-3 font-medium">Size</th>
                    <th className="text-right px-4 py-3 font-medium">Entry Price</th>
                    <th className="text-right px-4 py-3 font-medium">Mark Price</th>
                    <th className="text-right px-4 py-3 font-medium">Liq. Price</th>
                    <th className="text-right px-4 py-3 font-medium">Margin</th>
                    <th className="text-right px-4 py-3 font-medium">Unrealized PnL (ROE)</th>
                    <th className="text-right px-4 py-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                  {positions.map((pos) => {
                    const mark = tickers.find((t) => t.symbol === pos.symbol)?.price || pos.entryPrice;
                    const delta = pos.side === 'LONG' ? mark - pos.entryPrice : pos.entryPrice - mark;
                    const unrealized = delta * pos.qty;
                    const roePct = pos.marginUsdt > 0 ? (unrealized / pos.marginUsdt) * 100 : 0;
                    const up = unrealized >= 0;
                    return (
                      <tr key={pos.id} className="hover:bg-[#2B3139]/30">
                        <td className="px-4 py-3 font-sans">
                          <div className="font-bold text-[#EAECEF]">{pos.contract}</div>
                          <div className={`text-[11px] font-bold ${pos.side === 'LONG' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                            {pos.side} · {pos.leverage}x
                          </div>
                        </td>
                        <td className="px-4 py-3 font-sans text-[#848E9C]">
                          <span className="inline-flex items-center gap-1">
                            <Shield className="w-3 h-3 text-[#F0B90B]" />
                            {pos.marginMode}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">
                          {formatQty(pos.qty)} {pos.baseAsset}
                        </td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">{formatPrice(pos.entryPrice)}</td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">{formatPrice(mark)}</td>
                        <td className="px-4 py-3 text-right text-[#F0B90B]">{formatPrice(pos.liquidationPrice)}</td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">{pos.marginUsdt.toFixed(2)} USDT</td>
                        <td className={`px-4 py-3 text-right font-bold ${up ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                          {formatQuoteAmount(unrealized, 'USDT', true)} ({roePct >= 0 ? '+' : ''}
                          {roePct.toFixed(2)}%)
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5">
                          <button
                            type="button"
                            disabled={closingId === pos.id}
                            onClick={() => handleClose(pos.id, 50)}
                            className="px-2.5 py-1 rounded bg-[#2B3139] hover:bg-[#474D57] text-[#EAECEF] font-sans text-[11px] font-semibold"
                          >
                            Close 50%
                          </button>
                          <button
                            type="button"
                            disabled={closingId === pos.id}
                            onClick={() => handleClose(pos.id, 100)}
                            className="px-2.5 py-1 rounded bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-sans text-[11px] font-bold"
                          >
                            Market Close
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : futuresOrders.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#848E9C]">No futures execution history yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Order #</th>
                  <th className="text-left px-4 py-3 font-medium">Contract</th>
                  <th className="text-left px-4 py-3 font-medium">Action</th>
                  <th className="text-right px-4 py-3 font-medium">Qty</th>
                  <th className="text-right px-4 py-3 font-medium">Exec Price</th>
                  <th className="text-right px-4 py-3 font-medium">Fee</th>
                  <th className="text-right px-4 py-3 font-medium">Realized PnL</th>
                  <th className="text-right px-4 py-3 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                {futuresOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-[#2B3139]/30">
                    <td className="px-4 py-3 text-[#EAECEF]">{ord.orderNumber}</td>
                    <td className="px-4 py-3 font-sans font-bold text-[#EAECEF]">
                      {ord.contract} ({ord.leverage}x)
                    </td>
                    <td className={`px-4 py-3 font-sans font-semibold ${ord.side === 'LONG' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {ord.action} {ord.side}
                    </td>
                    <td className="px-4 py-3 text-right text-[#EAECEF]">{formatQty(ord.qty)}</td>
                    <td className="px-4 py-3 text-right text-[#EAECEF]">{formatPrice(ord.execPrice)} USDT</td>
                    <td className="px-4 py-3 text-right text-[#F0B90B]">{ord.feeUsdt.toFixed(4)} USDT</td>
                    <td className={`px-4 py-3 text-right font-bold ${ord.realizedPnlUsdt >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {ord.action === 'OPEN' || ord.action === 'ADD'
                        ? '—'
                        : formatQuoteAmount(ord.realizedPnlUsdt, 'USDT', true)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#848E9C]">{formatDateTime(ord.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
