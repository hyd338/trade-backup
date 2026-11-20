import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import type {
  AppRoute,
  Candle,
  MarketPair,
  MarketTrade,
  OrderBookSnapshot,
  OrderRecord,
  OrderSide,
  OrderType,
  TimeInForce,
  WalletAsset,
} from '../types/trading';
import { formatCompactUsd, formatDateTime, formatPrice, formatQty, formatQuoteAmount, formatShortTime, formatUsd } from '../utils/format';
import { CandlestickChart } from './CandlestickChart';
import { TradingSuiteBar } from './TradingSuiteBar';

interface TerminalViewProps {
  tickers: MarketPair[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  candles: Candle[];
  interval: string;
  onIntervalChange: (interval: string) => void;
  orderBook: OrderBookSnapshot | null;
  marketTrades: MarketTrade[];
  orders: OrderRecord[];
  wallets: WalletAsset[];
  onPlaceOrder: (payload: {
    symbol: string;
    side: OrderSide;
    orderType: OrderType;
    source: 'SPOT_TERMINAL';
    qty: number;
    limitPrice?: number;
    triggerPrice?: number;
    takeProfitPrice?: number;
    stopLossPrice?: number;
    trailingDeltaPct?: number;
    timeInForce?: TimeInForce;
    postOnly?: boolean;
  }) => Promise<void>;
  onCancelOrder: (orderId: string) => Promise<void>;
  onInspectOrder: (order: OrderRecord) => void;
  onNavigate?: (route: AppRoute) => void;
}

export const TerminalView: React.FC<TerminalViewProps> = ({
  tickers,
  selectedSymbol,
  onSelectSymbol,
  candles,
  interval,
  onIntervalChange,
  orderBook,
  marketTrades,
  orders,
  wallets,
  onPlaceOrder,
  onCancelOrder,
  onInspectOrder,
  onNavigate,
}) => {
  const activePair = useMemo(
    () => tickers.find((t) => t.symbol === selectedSymbol) || tickers[0],
    [tickers, selectedSymbol]
  );

  const [pairPickerOpen, setPairPickerOpen] = useState(false);
  const [pairQuery, setPairQuery] = useState('');
  const [side, setSide] = useState<OrderSide>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('LIMIT');
  const [limitPriceInput, setLimitPriceInput] = useState('');
  const [triggerPriceInput, setTriggerPriceInput] = useState('');
  const [takeProfitInput, setTakeProfitInput] = useState('');
  const [stopLossInput, setStopLossInput] = useState('');
  const [trailingDeltaInput, setTrailingDeltaInput] = useState('1.5');
  const [timeInForce, setTimeInForce] = useState<TimeInForce>('GTC');
  const [postOnly, setPostOnly] = useState(false);
  const [qtyInput, setQtyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [bottomTab, setBottomTab] = useState<'open' | 'history' | 'funds'>('history');
  const [bookTab, setBookTab] = useState<'book' | 'trades'>('book');

  // Sync default limit price when switching pairs
  useEffect(() => {
    if (activePair) {
      setLimitPriceInput(activePair.price.toString());
      setTriggerPriceInput((activePair.price * 0.99).toFixed(activePair.price >= 10 ? 2 : 5));
      setTakeProfitInput((activePair.price * 1.05).toFixed(activePair.price >= 10 ? 2 : 5));
      setStopLossInput((activePair.price * 0.95).toFixed(activePair.price >= 10 ? 2 : 5));
    }
  }, [selectedSymbol]);

  const usdtWallet = wallets.find((w) => w.asset === 'USDT');
  const baseWallet = activePair ? wallets.find((w) => w.asset === activePair.baseAsset) : undefined;
  const freeUsdt = usdtWallet?.free ?? 0;
  const freeBase = baseWallet?.free ?? 0;

  const effectivePrice =
    orderType === 'MARKET'
      ? activePair?.price || 0
      : Number.parseFloat(limitPriceInput) || activePair?.price || 0;
  const qtyNum = Number.parseFloat(qtyInput) || 0;
  const totalUsd = qtyNum * effectivePrice;
  const estFeeUsd = totalUsd * 0.001;

  const filteredPairs = useMemo(() => {
    const q = pairQuery.trim().toLowerCase();
    if (!q) return tickers;
    return tickers.filter(
      (p) =>
        p.displayPair.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.baseAsset.toLowerCase().includes(q)
    );
  }, [tickers, pairQuery]);

  const applyPct = (pct: number) => {
    if (!activePair || effectivePrice <= 0) return;
    if (side === 'BUY') {
      const spendUsd = freeUsdt * (pct / 100) * 0.998;
      const calcQty = spendUsd / effectivePrice;
      setQtyInput(calcQty > 0 ? calcQty.toFixed(5) : '');
    } else {
      const sellQty = freeBase * (pct / 100);
      setQtyInput(sellQty > 0 ? sellQty.toFixed(5) : '');
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePair) return;
    setOrderFeedback(null);
    setSubmitting(true);
    try {
      await onPlaceOrder({
        symbol: activePair.symbol,
        side,
        orderType,
        source: 'SPOT_TERMINAL',
        qty: qtyNum,
        limitPrice: orderType === 'MARKET' || orderType === 'TRAILING_STOP' ? undefined : effectivePrice,
        triggerPrice: orderType === 'STOP_LIMIT' ? Number.parseFloat(triggerPriceInput) || undefined : undefined,
        takeProfitPrice: orderType === 'OCO' ? Number.parseFloat(takeProfitInput) || undefined : undefined,
        stopLossPrice: orderType === 'OCO' ? Number.parseFloat(stopLossInput) || undefined : undefined,
        trailingDeltaPct: orderType === 'TRAILING_STOP' ? Number.parseFloat(trailingDeltaInput) || 1.5 : undefined,
        timeInForce,
        postOnly: orderType === 'LIMIT' ? postOnly : false,
      });
      setQtyInput('');
      setOrderFeedback({ type: 'ok', text: `${side} ${orderType.replace('_', '-')} ${activePair.displayPair} order submitted.` });
    } catch (err) {
      setOrderFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Order submission failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!activePair) {
    return (
      <div className="p-6 text-sm text-[#848E9C]">Loading live market feeds...</div>
    );
  }

  const isUp = activePair.change24h >= 0;
  const openOrders = orders.filter((o) => o.status === 'OPEN');

  return (
    <div className="flex flex-col gap-2 p-2 sm:p-3 max-w-[1600px] mx-auto w-full">
      {/* Trading Suite Mode Switcher */}
      {onNavigate && (
        <TradingSuiteBar
          active="terminal"
          onSelect={(tab) => onNavigate(tab)}
          rightMeta={
            <span className="text-[11px] font-mono text-[#848E9C]">
              Spot Options: Limit · Market · Stop-Limit · OCO · Trailing Stop
            </span>
          }
        />
      )}

      {/* Top Pair Ticker Strip */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 relative">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => setPairPickerOpen((prev) => !prev)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] transition-colors"
            >
              <span className="text-base sm:text-lg font-bold text-[#EAECEF] whitespace-nowrap">
                {activePair.displayPair}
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
                      placeholder="Search BTC, ETH, SOL, XRP..."
                      className="w-full h-9 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none focus:border-[#F0B90B]"
                    />
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#2B3139]/50">
                  {filteredPairs.map((pair) => {
                    const pairUp = pair.change24h >= 0;
                    return (
                      <button
                        key={pair.symbol}
                        type="button"
                        onClick={() => {
                          onSelectSymbol(pair.symbol);
                          setPairPickerOpen(false);
                        }}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#2B3139]/60 transition-colors ${
                          pair.symbol === activePair.symbol ? 'bg-[#2B3139]/40' : ''
                        }`}
                      >
                        <div>
                          <div className="text-xs font-semibold text-[#EAECEF]">{pair.displayPair}</div>
                          <div className="text-[11px] text-[#848E9C]">{pair.name}</div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-xs text-[#EAECEF]">${formatPrice(pair.price)}</div>
                          <div className={`text-[11px] ${pairUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                            {pairUp ? '+' : ''}
                            {pair.change24h.toFixed(2)}%
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="font-mono tabular-nums">
            <div className={`text-lg sm:text-xl font-bold ${isUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              ${formatPrice(activePair.price)}
            </div>
            <div className="text-[11px] text-[#848E9C]">Live Spot Index</div>
          </div>
        </div>

        {/* 24h Metrics */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-6 gap-y-2 text-xs font-mono tabular-nums w-full sm:w-auto">
          <div>
            <div className="text-[11px] text-[#848E9C]">24h Change</div>
            <div className={`font-semibold ${isUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              {isUp ? '+' : ''}
              {activePair.change24h.toFixed(2)}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#848E9C]">24h High</div>
            <div className="text-[#EAECEF]">${formatPrice(activePair.high24h)}</div>
          </div>
          <div>
            <div className="text-[11px] text-[#848E9C]">24h Low</div>
            <div className="text-[#EAECEF]">${formatPrice(activePair.low24h)}</div>
          </div>
          <div>
            <div className="text-[11px] text-[#848E9C]">24h Volume (USDT)</div>
            <div className="text-[#EAECEF]">{formatCompactUsd(activePair.volume24hUsd)}</div>
          </div>
        </div>
      </div>

      {/* Main Terminal Grid: Chart + Order Book + Spot Execution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
        {/* Chart Column */}
        <div className="lg:col-span-6 xl:col-span-7 bg-[#181A20] border border-[#2B3139] rounded-xl overflow-hidden">
          <CandlestickChart
            symbol={activePair.displayPair}
            candles={candles}
            interval={interval}
            onIntervalChange={onIntervalChange}
            livePrice={activePair.price}
          />
        </div>

        {/* Order Book & Market Trades */}
        <div className="lg:col-span-3 xl:col-span-2 bg-[#181A20] border border-[#2B3139] rounded-xl flex flex-col overflow-hidden">
          <div className="flex border-b border-[#2B3139]">
            <button
              type="button"
              onClick={() => setBookTab('book')}
              className={`flex-1 py-2.5 text-xs font-semibold transition-colors ${
                bookTab === 'book'
                  ? 'text-[#F0B90B] border-b-2 border-[#F0B90B]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Order Book
            </button>
            <button
              type="button"
              onClick={() => setBookTab('trades')}
              className={`flex-1 py-2.5 text-xs font-semibold transition-colors ${
                bookTab === 'trades'
                  ? 'text-[#F0B90B] border-b-2 border-[#F0B90B]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Market Trades
            </button>
          </div>

          {bookTab === 'book' ? (
            <div className="p-2.5 flex-1 flex flex-col justify-between text-[11px] font-mono tabular-nums">
              <div className="grid grid-cols-3 text-[#848E9C] pb-1.5 border-b border-[#2B3139]/60">
                <span>Price</span>
                <span className="text-right">Size</span>
                <span className="text-right">Total</span>
              </div>

              {/* Asks */}
              <div className="space-y-0.5 py-1">
                {(orderBook?.asks || []).slice(-8).map((lvl, idx) => (
                  <button
                    key={`ask-${idx}`}
                    type="button"
                    onClick={() => setLimitPriceInput(lvl.price.toString())}
                    className="w-full relative grid grid-cols-3 items-center py-0.5 px-1 hover:bg-[#2B3139]/40 rounded text-left"
                  >
                    <span
                      className="absolute right-0 top-0 bottom-0 bg-[#F6465D]/12 pointer-events-none"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="text-[#F6465D] relative z-10">{formatPrice(lvl.price)}</span>
                    <span className="text-right text-[#EAECEF] relative z-10">{formatQty(lvl.qty)}</span>
                    <span className="text-right text-[#848E9C] relative z-10">{formatCompactUsd(lvl.totalUsd)}</span>
                  </button>
                ))}
              </div>

              {/* Spread */}
              <div className="py-1.5 my-1 border-y border-[#2B3139] flex items-center justify-between px-1">
                <span className={`text-sm font-bold ${isUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                  ${formatPrice(activePair.price)}
                </span>
                <span className="text-[10px] text-[#848E9C]">
                  Spread {orderBook ? `${orderBook.spreadPct.toFixed(3)}%` : '0.02%'}
                </span>
              </div>

              {/* Bids */}
              <div className="space-y-0.5 py-1">
                {(orderBook?.bids || []).slice(0, 8).map((lvl, idx) => (
                  <button
                    key={`bid-${idx}`}
                    type="button"
                    onClick={() => setLimitPriceInput(lvl.price.toString())}
                    className="w-full relative grid grid-cols-3 items-center py-0.5 px-1 hover:bg-[#2B3139]/40 rounded text-left"
                  >
                    <span
                      className="absolute right-0 top-0 bottom-0 bg-[#0ECB81]/12 pointer-events-none"
                      style={{ width: `${lvl.depthPct}%` }}
                    />
                    <span className="text-[#0ECB81] relative z-10">{formatPrice(lvl.price)}</span>
                    <span className="text-right text-[#EAECEF] relative z-10">{formatQty(lvl.qty)}</span>
                    <span className="text-right text-[#848E9C] relative z-10">{formatCompactUsd(lvl.totalUsd)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-2.5 flex-1 text-[11px] font-mono tabular-nums overflow-y-auto max-h-[380px]">
              <div className="grid grid-cols-3 text-[#848E9C] pb-1.5 border-b border-[#2B3139]/60">
                <span>Price</span>
                <span className="text-right">Qty</span>
                <span className="text-right">Time</span>
              </div>
              <div className="divide-y divide-[#2B3139]/30">
                {marketTrades.map((t) => (
                  <div key={t.id} className="grid grid-cols-3 py-1">
                    <span className={t.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                      {formatPrice(t.price)}
                    </span>
                    <span className="text-right text-[#EAECEF]">{formatQty(t.qty)}</span>
                    <span className="text-right text-[#848E9C]">{formatShortTime(t.time)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Spot Order Ticket */}
        <div className="lg:col-span-3 bg-[#181A20] border border-[#2B3139] rounded-xl p-4 flex flex-col justify-between">
          <div>
            {/* Buy / Sell Segmented Toggle */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-lg mb-3">
              <button
                type="button"
                onClick={() => setSide('BUY')}
                className={`py-2 text-xs font-bold rounded-md transition-colors ${
                  side === 'BUY'
                    ? 'bg-[#0ECB81] text-[#0B0E11]'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Buy {activePair.baseAsset}
              </button>
              <button
                type="button"
                onClick={() => setSide('SELL')}
                className={`py-2 text-xs font-bold rounded-md transition-colors ${
                  side === 'SELL'
                    ? 'bg-[#F6465D] text-white'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Sell {activePair.baseAsset}
              </button>
            </div>

            {/* Spot Order Type Tabs */}
            <div className="flex items-center gap-2.5 border-b border-[#2B3139] pb-2 mb-3 text-[11px] overflow-x-auto">
              {(
                [
                  { id: 'LIMIT', label: 'Limit' },
                  { id: 'MARKET', label: 'Market' },
                  { id: 'STOP_LIMIT', label: 'Stop-Limit' },
                  { id: 'OCO', label: 'OCO' },
                  { id: 'TRAILING_STOP', label: 'Trailing' },
                ] as Array<{ id: OrderType; label: string }>
              ).map((type) => (
                <button
                  key={type.id}
                  type="button"
                  onClick={() => setOrderType(type.id)}
                  className={`font-semibold transition-colors whitespace-nowrap ${
                    orderType === type.id ? 'text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  {type.label}
                </button>
              ))}
            </div>

            {/* Available Balance */}
            <div className="flex items-center justify-between text-xs mb-3">
              <span className="text-[#848E9C]">Available</span>
              <span className="font-mono tabular-nums text-[#EAECEF]">
                {side === 'BUY'
                  ? `${freeUsdt.toFixed(2)} USDT`
                  : `${formatQty(freeBase)} ${activePair.baseAsset}`}
              </span>
            </div>

            <form onSubmit={handleSubmitOrder} className="space-y-2.5">
              {orderType === 'STOP_LIMIT' && (
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">
                    Stop Trigger Price (USDT)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={triggerPriceInput}
                    onChange={(e) => setTriggerPriceInput(e.target.value)}
                    className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              )}

              {orderType === 'OCO' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#0ECB81] mb-1">TP Limit (USDT)</label>
                    <input
                      type="number"
                      step="any"
                      value={takeProfitInput}
                      onChange={(e) => setTakeProfitInput(e.target.value)}
                      className="w-full h-9 px-2.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#0ECB81] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#F6465D] mb-1">SL Stop (USDT)</label>
                    <input
                      type="number"
                      step="any"
                      value={stopLossInput}
                      onChange={(e) => setStopLossInput(e.target.value)}
                      className="w-full h-9 px-2.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F6465D] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                    />
                  </div>
                </div>
              )}

              {orderType === 'TRAILING_STOP' && (
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">
                    Trailing Callback Delta (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="25"
                    value={trailingDeltaInput}
                    onChange={(e) => setTrailingDeltaInput(e.target.value)}
                    className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[#848E9C] mb-1">
                  {orderType === 'MARKET' || orderType === 'TRAILING_STOP'
                    ? 'Market Price (USDT)'
                    : 'Order Price (USDT)'}
                </label>
                <input
                  type="number"
                  step="any"
                  disabled={orderType === 'MARKET' || orderType === 'TRAILING_STOP'}
                  value={
                    orderType === 'MARKET' || orderType === 'TRAILING_STOP'
                      ? activePair.price.toFixed(4)
                      : limitPriceInput
                  }
                  onChange={(e) => setLimitPriceInput(e.target.value)}
                  className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] disabled:opacity-60 rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#848E9C] mb-1">
                  Amount ({activePair.baseAsset})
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

              {/* Percentage Quick Pills */}
              <div className="grid grid-cols-4 gap-1.5">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyPct(pct)}
                    className="py-1.5 text-[11px] font-mono bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] rounded text-[#848E9C] hover:text-[#EAECEF] transition-colors"
                  >
                    {pct}%
                  </button>
                ))}
              </div>

              {/* Spot Time-in-Force & Post-Only Options */}
              {orderType !== 'MARKET' && (
                <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#848E9C]">TIF</span>
                    <select
                      value={timeInForce}
                      onChange={(e) => setTimeInForce(e.target.value as TimeInForce)}
                      className="bg-[#0B0E11] border border-[#2B3139] rounded px-1.5 py-1 text-[11px] font-mono text-[#EAECEF] outline-none"
                    >
                      <option value="GTC">GTC</option>
                      <option value="IOC">IOC</option>
                      <option value="FOK">FOK</option>
                    </select>
                  </div>

                  {orderType === 'LIMIT' && (
                    <label className="inline-flex items-center gap-1.5 text-[#848E9C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={postOnly}
                        onChange={(e) => setPostOnly(e.target.checked)}
                        className="accent-[#F0B90B]"
                      />
                      <span>Post-Only</span>
                    </label>
                  )}
                </div>
              )}

              {/* Separated Total & Fee Breakdown */}
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-lg p-2.5 space-y-1 text-xs font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Total (USDT)</span>
                  <span className="text-[#EAECEF]">{formatQuoteAmount(totalUsd, 'USDT')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Est. Fee (0.10%)</span>
                  <span className="text-[#F0B90B]">{estFeeUsd.toFixed(4)} USDT</span>
                </div>
              </div>

              {orderFeedback && (
                <div
                  className={`text-xs px-3 py-2 rounded-lg border ${
                    orderFeedback.type === 'ok'
                      ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                      : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
                  }`}
                >
                  {orderFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || qtyNum <= 0}
                className={`w-full h-11 rounded-lg font-bold text-sm transition-colors disabled:opacity-50 ${
                  side === 'BUY'
                    ? 'bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11]'
                    : 'bg-[#F6465D] hover:bg-[#F6465D]/90 text-white'
                }`}
              >
                {submitting ? 'Executing...' : `${side === 'BUY' ? 'Buy' : 'Sell'} ${activePair.baseAsset}`}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Bottom Terminal Orders & Funds Panel */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl overflow-hidden">
        <div className="flex items-center gap-4 px-4 border-b border-[#2B3139] overflow-x-auto">
          <button
            type="button"
            onClick={() => setBottomTab('history')}
            className={`py-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
              bottomTab === 'history'
                ? 'border-[#F0B90B] text-[#F0B90B]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            Recent Executions ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('open')}
            className={`py-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
              bottomTab === 'open'
                ? 'border-[#F0B90B] text-[#F0B90B]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            Open Orders ({openOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('funds')}
            className={`py-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
              bottomTab === 'funds'
                ? 'border-[#F0B90B] text-[#F0B90B]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            Spot Funds
          </button>
        </div>

        {bottomTab === 'history' && (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Order #</th>
                    <th className="text-left px-4 py-2.5 font-medium">Pair</th>
                    <th className="text-left px-4 py-2.5 font-medium">Market</th>
                    <th className="text-right px-4 py-2.5 font-medium">Filled</th>
                    <th className="text-right px-4 py-2.5 font-medium">Avg Price</th>
                    <th className="text-right px-4 py-2.5 font-medium">Fees</th>
                    <th className="text-right px-4 py-2.5 font-medium">Total (USDT)</th>
                    <th className="text-right px-4 py-2.5 font-medium">Profit / Loss</th>
                    <th className="text-right px-4 py-2.5 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                  {orders.slice(0, 10).map((ord) => {
                    const isProfit = ord.netProfitUsd >= 0;
                    return (
                      <tr
                        key={ord.id}
                        onClick={() => onInspectOrder(ord)}
                        className="hover:bg-[#2B3139]/40 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-2.5 text-[#EAECEF]">{ord.orderNumber}</td>
                        <td className="px-4 py-2.5 font-sans font-semibold text-[#EAECEF]">{ord.displayPair}</td>
                        <td className={`px-4 py-2.5 font-sans font-semibold ${ord.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                          {ord.side} · {ord.orderType}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#EAECEF]">
                          {formatQty(ord.filledQty)} {ord.baseAsset}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#EAECEF]">
                          {formatPrice(ord.avgPrice)} {ord.quoteAsset}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#F0B90B]">
                          {formatQuoteAmount(ord.feeUsd, ord.feeAsset, false, 4)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#EAECEF]">
                          {formatQuoteAmount(ord.totalUsd, ord.quoteAsset)}
                        </td>
                        <td className={`px-4 py-2.5 text-right font-bold ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                          {formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#848E9C]">{formatDateTime(ord.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards (Profit clearly shown!) */}
            <div className="md:hidden divide-y divide-[#2B3139]">
              {orders.slice(0, 8).map((ord) => {
                const isProfit = ord.netProfitUsd >= 0;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => onInspectOrder(ord)}
                    className="w-full text-left p-3.5 hover:bg-[#2B3139]/30 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#EAECEF]">{ord.displayPair}</span>
                        <span className={`text-xs font-bold ${ord.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                          {ord.side}
                        </span>
                      </div>
                      <span className={`text-sm font-bold font-mono tabular-nums ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mt-2 text-xs font-mono tabular-nums text-[#848E9C]">
                      <div>
                        <div>Price</div>
                        <div className="text-[#EAECEF]">{formatPrice(ord.avgPrice)} {ord.quoteAsset}</div>
                      </div>
                      <div>
                        <div>Total</div>
                        <div className="text-[#EAECEF]">{formatQuoteAmount(ord.totalUsd, ord.quoteAsset)}</div>
                      </div>
                      <div className="text-right">
                        <div>Fee</div>
                        <div className="text-[#F0B90B]">{formatQuoteAmount(ord.feeUsd, ord.feeAsset, false, 4)}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {bottomTab === 'open' && (
          <div className="p-4">
            {openOrders.length === 0 ? (
              <div className="text-xs text-[#848E9C] py-4 text-center">No resting open limit orders.</div>
            ) : (
              <div className="space-y-2">
                {openOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs"
                  >
                    <div>
                      <span className="font-bold text-[#EAECEF]">{ord.displayPair}</span>{' '}
                      <span className={ord.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                        {ord.side} {ord.orderType}
                      </span>{' '}
                      <span className="font-mono text-[#848E9C]">@{formatPrice(ord.limitPrice)}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[#EAECEF]">{formatUsd(ord.totalUsd)}</span>
                      <button
                        type="button"
                        onClick={() => onCancelOrder(ord.id)}
                        className="px-3 py-1 rounded bg-[#F6465D]/15 text-[#F6465D] hover:bg-[#F6465D]/25 font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {bottomTab === 'funds' && (
          <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {wallets.map((w) => (
              <div key={w.asset} className="bg-[#0B0E11] border border-[#2B3139] rounded-lg p-3">
                <div className="text-xs font-bold text-[#EAECEF]">{w.asset}</div>
                <div className="text-[11px] text-[#848E9C]">{w.name}</div>
                <div className="text-sm font-mono tabular-nums font-semibold text-[#EAECEF] mt-1.5">
                  {w.asset === 'USDT' ? w.free.toFixed(2) : formatQty(w.free)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
