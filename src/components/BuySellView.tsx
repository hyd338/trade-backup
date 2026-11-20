import React, { useMemo, useState } from 'react';
import { ArrowDownUp, CheckCircle2, CreditCard, ShieldCheck } from 'lucide-react';
import type { MarketPair, OrderRecord, OrderSide, WalletAsset } from '../types/trading';
import { formatPrice, formatQty, formatQuoteAmount, formatUsd } from '../utils/format';

interface BuySellViewProps {
  tickers: MarketPair[];
  wallets: WalletAsset[];
  orders: OrderRecord[];
  onPlaceOrder: (payload: {
    symbol: string;
    side: OrderSide;
    orderType: 'MARKET';
    source: 'BUY_SELL';
    totalUsd?: number;
    qty?: number;
  }) => Promise<OrderRecord>;
  onInspectOrder: (order: OrderRecord) => void;
}

export const BuySellView: React.FC<BuySellViewProps> = ({
  tickers,
  wallets,
  orders,
  onPlaceOrder,
  onInspectOrder,
}) => {
  const [side, setSide] = useState<OrderSide>('BUY');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [usdInput, setUsdInput] = useState('100');
  const [paymentMethod, setPaymentMethod] = useState<'Spot USDT Wallet' | 'Instant Bank / Card' | 'Apple Pay'>(
    'Spot USDT Wallet'
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedPair = useMemo(
    () => tickers.find((t) => t.symbol === symbol) || tickers[0],
    [tickers, symbol]
  );

  const usdtFree = wallets.find((w) => w.asset === 'USDT')?.free ?? 0;
  const baseFree = selectedPair ? wallets.find((w) => w.asset === selectedPair.baseAsset)?.free ?? 0 : 0;

  const usdAmount = Math.max(0, Number.parseFloat(usdInput) || 0);
  const estCoinQty = selectedPair && selectedPair.price > 0 ? usdAmount / selectedPair.price : 0;
  const estFeeUsd = usdAmount * 0.001;

  const recentQuickOrders = useMemo(
    () => orders.filter((o) => o.source === 'BUY_SELL' || o.orderType === 'MARKET').slice(0, 6),
    [orders]
  );

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPair) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const order = await onPlaceOrder({
        symbol: selectedPair.symbol,
        side,
        orderType: 'MARKET',
        source: 'BUY_SELL',
        totalUsd: side === 'BUY' ? usdAmount : undefined,
        qty: side === 'SELL' ? estCoinQty : undefined,
      });
      setFeedback({
        type: 'ok',
        text: `Executed ${side} ${formatQty(order.filledQty)} ${order.baseAsset} (${order.orderNumber}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to execute trade.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!selectedPair) return null;

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#EAECEF]">Buy & Sell Crypto</h1>
          <p className="text-sm text-[#848E9C] mt-0.5">
            Instant spot conversion with live market quotes and transparent fee separation.
          </p>
        </div>
        <div className="text-xs font-mono text-[#848E9C]">
          Available USDT: <span className="text-[#EAECEF] font-semibold">{formatUsd(usdtFree)}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Instant Order Ticket */}
        <div className="lg:col-span-5 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 sm:p-6">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl mb-5">
            <button
              type="button"
              onClick={() => {
                setSide('BUY');
                setFeedback(null);
              }}
              className={`py-2.5 text-sm font-bold rounded-lg transition-colors ${
                side === 'BUY' ? 'bg-[#0ECB81] text-[#0B0E11]' : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Buy Crypto
            </button>
            <button
              type="button"
              onClick={() => {
                setSide('SELL');
                setFeedback(null);
              }}
              className={`py-2.5 text-sm font-bold rounded-lg transition-colors ${
                side === 'SELL' ? 'bg-[#F6465D] text-white' : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Sell Crypto
            </button>
          </div>

          <form onSubmit={handleExecute} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#848E9C] mb-1.5">Cryptocurrency</label>
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-sm font-semibold text-[#EAECEF] outline-none"
              >
                {tickers.map((pair) => (
                  <option key={pair.symbol} value={pair.symbol}>
                    {pair.displayPair} — {pair.name} (${formatPrice(pair.price)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label className="text-[#848E9C]">
                  {side === 'BUY' ? 'Spend Amount (USD)' : `Sell Value (USD eq. of ${selectedPair.baseAsset})`}
                </label>
                <span className="font-mono text-[#848E9C]">
                  Bal:{' '}
                  {side === 'BUY'
                    ? `${usdtFree.toFixed(2)} USDT`
                    : `${formatQty(baseFree)} ${selectedPair.baseAsset}`}
                </span>
              </div>
              <input
                type="number"
                step="any"
                min="5"
                required
                value={usdInput}
                onChange={(e) => setUsdInput(e.target.value)}
                className="w-full h-12 px-4 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-lg font-mono font-bold text-[#EAECEF] outline-none"
              />
              <div className="grid grid-cols-5 gap-1.5 mt-2">
                {[50, 100, 250, 500, 1000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setUsdInput(String(amt))}
                    className="py-1.5 text-xs font-mono rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[#848E9C] hover:text-[#EAECEF] transition-colors"
                  >
                    ${amt}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-center py-1">
              <div className="inline-flex items-center gap-2 text-xs text-[#848E9C] font-mono">
                <ArrowDownUp className="w-3.5 h-3.5 text-[#F0B90B]" />
                <span>
                  1 {selectedPair.baseAsset} = ${formatPrice(selectedPair.price)}
                </span>
              </div>
            </div>

            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5 space-y-2 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#848E9C] font-sans">
                  {side === 'BUY' ? 'You Receive (Est.)' : 'You Sell'}
                </span>
                <span className="text-[#EAECEF] font-bold">
                  {formatQty(estCoinQty)} {selectedPair.baseAsset}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C] font-sans">Execution Price</span>
                <span className="text-[#EAECEF]">${formatPrice(selectedPair.price)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C] font-sans">Trading Fee (Separate)</span>
                <span className="text-[#F0B90B]">${estFeeUsd.toFixed(4)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#2B3139]">
                <span className="text-[#848E9C] font-sans">Total Amount USD</span>
                <span className="text-[#EAECEF] font-bold">{formatUsd(usdAmount)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#848E9C] mb-1.5">Settlement Method</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(['Spot USDT Wallet', 'Instant Bank / Card', 'Apple Pay'] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      paymentMethod === method
                        ? 'border-[#F0B90B] bg-[#F0B90B]/10 text-[#F0B90B]'
                        : 'border-[#2B3139] bg-[#0B0E11] text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{method}</span>
                  </button>
                ))}
              </div>
            </div>

            {feedback && (
              <div
                className={`p-3 rounded-xl text-xs border flex items-center gap-2 ${
                  feedback.type === 'ok'
                    ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                    : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{feedback.text}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || usdAmount < 5}
              className={`w-full h-12 rounded-xl font-bold text-sm transition-colors disabled:opacity-50 ${
                side === 'BUY'
                  ? 'bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11]'
                  : 'bg-[#F6465D] hover:bg-[#F6465D]/90 text-white'
              }`}
            >
              {submitting
                ? 'Processing...'
                : `${side === 'BUY' ? 'Buy' : 'Sell'} ${selectedPair.baseAsset} Now`}
            </button>
          </form>
        </div>

        {/* Right Side: Live Market Grid + Recent Instant Executions */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-[#EAECEF]">Live Crypto Rates</h2>
              <div className="flex items-center gap-1.5 text-xs text-[#848E9C]">
                <ShieldCheck className="w-4 h-4 text-[#0ECB81]" />
                <span>Zero-slippage spot routing</span>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {tickers.slice(0, 8).map((pair) => {
                const up = pair.change24h >= 0;
                return (
                  <button
                    key={pair.symbol}
                    type="button"
                    onClick={() => setSymbol(pair.symbol)}
                    className={`p-3.5 rounded-xl border text-left flex items-center justify-between transition-colors ${
                      pair.symbol === symbol
                        ? 'border-[#F0B90B] bg-[#0B0E11]'
                        : 'border-[#2B3139] bg-[#0B0E11]/60 hover:border-[#474D57]'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-bold text-[#EAECEF]">{pair.displayPair}</div>
                      <div className="text-xs text-[#848E9C]">{pair.name}</div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-semibold text-[#EAECEF]">${formatPrice(pair.price)}</div>
                      <div className={`text-xs font-semibold ${up ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {up ? '+' : ''}
                        {pair.change24h.toFixed(2)}%
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#EAECEF]">Recent Instant Fills</h2>
              <span className="text-xs text-[#848E9C]">Tap any order for full execution receipt</span>
            </div>
            <div className="divide-y divide-[#2B3139]">
              {recentQuickOrders.map((ord) => {
                const isProfit = ord.netProfitUsd >= 0;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => onInspectOrder(ord)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#2B3139]/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#EAECEF]">{ord.displayPair}</span>
                        <span className={`text-xs font-bold ${ord.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                          {ord.side}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-[#848E9C] mt-0.5 truncate">
                        {ord.orderNumber} · {formatQty(ord.filledQty)} {ord.baseAsset} @ {formatPrice(ord.avgPrice)} {ord.quoteAsset}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className={`text-sm font-bold ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}
                      </div>
                      <div className="text-[11px] text-[#848E9C]">
                        Fee {formatQuoteAmount(ord.feeUsd, ord.feeAsset, false, 4)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
