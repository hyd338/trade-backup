import React, { useState } from 'react';
import { ArrowRight, Check, Copy, ShieldCheck, X } from 'lucide-react';
import type { OrderRecord } from '../types/trading';
import { formatDateTime, formatPrice, formatQty, formatQuoteAmount } from '../utils/format';

interface OrderDetailModalProps {
  order: OrderRecord | null;
  onClose: () => void;
}

function formatExactDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({ order, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!order) return null;

  const isBuy = order.side === 'BUY';
  const isProfit = order.netProfitUsd >= 0;
  const isGrossProfit = order.grossProfitUsd >= 0;

  const buyPrice =
    typeof order.buyPrice === 'number' && order.buyPrice > 0 ? order.buyPrice : order.avgPrice;
  const sellPrice =
    typeof order.sellPrice === 'number' && order.sellPrice > 0 ? order.sellPrice : order.avgPrice;

  const tradingFeeUsd =
    typeof order.tradingFeeUsd === 'number'
      ? order.tradingFeeUsd
      : Number((order.feeUsd * 0.6).toFixed(4));
  const platformFeeUsd =
    typeof order.platformFeeUsd === 'number'
      ? order.platformFeeUsd
      : Number(Math.max(0, order.feeUsd - tradingFeeUsd).toFixed(4));

  const priceSpread = sellPrice - buyPrice;
  const priceMovePct = buyPrice > 0 ? (priceSpread / buyPrice) * 100 : 0;

  const copyOrderNumber = () => {
    navigator.clipboard?.writeText(order.orderNumber).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Order details for ${order.orderNumber}`}
    >
      <div
        className="w-full sm:max-w-2xl bg-[#181A20] border border-[#2B3139] rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-10 bg-[#181A20] border-b border-[#2B3139] px-5 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base sm:text-lg font-bold text-[#EAECEF] whitespace-nowrap">
                {order.displayPair}
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                  isProfit
                    ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                    : 'bg-[#F6465D]/15 text-[#F6465D]'
                }`}
              >
                {isProfit ? 'PROFIT EXECUTED' : 'STOP-LOSS EXECUTED'}
              </span>
              <span className="text-xs font-medium text-[#F0B90B]">
                {order.source === 'AI_BOT'
                  ? 'AI Quant Bot'
                  : order.source === 'BUY_SELL'
                  ? 'Buy & Sell'
                  : 'Spot Terminal'}
              </span>
              {order.cycleContractNumber && (
                <span className="text-[11px] font-mono text-[#848E9C]">
                  · {order.cycleContractNumber}
                  {order.cycleDay ? ` (Day ${order.cycleDay}/${order.cycleTotalDays || 56})` : ''}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-[#848E9C] font-mono flex-wrap">
              <span className="text-[#EAECEF] font-semibold">Order #{order.orderNumber}</span>
              <button
                type="button"
                onClick={copyOrderNumber}
                className="inline-flex items-center gap-1 text-[#848E9C] hover:text-[#EAECEF] cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#0ECB81]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <span>·</span>
              <span>{formatExactDateTime(order.executedAt)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#2B3139] transition-colors cursor-pointer"
            aria-label="Close order details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Live Market Buy Price vs Sell Price Card */}
          <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#EAECEF]">
                <ShieldCheck className="w-4 h-4 text-[#0ECB81]" />
                <span>Live Market Buy &amp; Sell Price Execution</span>
              </div>
              <span
                className={`text-xs font-mono font-bold ${
                  priceMovePct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                }`}
              >
                Market Move: {priceMovePct >= 0 ? '+' : ''}
                {priceMovePct.toFixed(3)}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-11 gap-2.5 items-center font-mono tabular-nums">
              <div className="sm:col-span-5 rounded-lg bg-[#181A20] border border-[#2B3139] p-3">
                <div className="font-sans text-[11px] text-[#848E9C]">Buy Price (Entry)</div>
                <div className="text-base sm:text-lg font-bold text-[#0ECB81] mt-0.5">
                  {formatPrice(buyPrice)} {order.quoteAsset}
                </div>
                <div className="text-[11px] text-[#848E9C] mt-0.5">
                  {formatExactDateTime(order.createdAt)}
                </div>
              </div>

              <div className="sm:col-span-1 flex justify-center text-[#848E9C]">
                <ArrowRight className="w-4 h-4 rotate-90 sm:rotate-0" />
              </div>

              <div className="sm:col-span-5 rounded-lg bg-[#181A20] border border-[#2B3139] p-3">
                <div className="font-sans text-[11px] text-[#848E9C]">Sell Price (Exit)</div>
                <div
                  className={`text-base sm:text-lg font-bold mt-0.5 ${
                    sellPrice >= buyPrice ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                  }`}
                >
                  {formatPrice(sellPrice)} {order.quoteAsset}
                </div>
                <div className="text-[11px] text-[#848E9C] mt-0.5">
                  {formatExactDateTime(order.executedAt)}
                </div>
              </div>
            </div>
          </div>

          {/* Highlight PnL & Itemized Fees Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
              <div className="text-xs text-[#848E9C]">Net Trading Profit / Loss</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                  isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                }`}
              >
                {formatQuoteAmount(order.netProfitUsd, order.quoteAsset, true)}
              </div>
              <div
                className={`text-xs font-mono tabular-nums mt-0.5 ${
                  isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                }`}
              >
                {order.pnlPct >= 0 ? '+' : ''}
                {order.pnlPct.toFixed(2)}% on Trade Capital
              </div>
            </div>

            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
              <div className="text-xs text-[#848E9C]">Gross PnL (Sell − Buy)</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                  isGrossProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                }`}
              >
                {formatQuoteAmount(order.grossProfitUsd, order.quoteAsset, true)}
              </div>
              <div className="text-[11px] text-[#848E9C] font-mono mt-0.5">
                Qty {formatQty(order.filledQty)} {order.baseAsset}
              </div>
            </div>

            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
              <div className="text-xs text-[#848E9C]">Trading + Platform Fees</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#F0B90B] mt-1">
                {formatQuoteAmount(order.feeUsd, order.feeAsset, false, 4)}
              </div>
              <div className="text-[11px] text-[#848E9C] font-mono mt-0.5">
                Trade {tradingFeeUsd.toFixed(4)} + Plat {platformFeeUsd.toFixed(4)}
              </div>
            </div>
          </div>

          {/* Complete Execution Information Ledger */}
          <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl divide-y divide-[#2B3139]">
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">1. Order Number</span>
              <span className="text-right font-mono font-bold text-[#EAECEF]">{order.orderNumber}</span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">2. Entry Date &amp; Time (Buy)</span>
              <span className="text-right font-mono text-[#EAECEF]">
                {formatExactDateTime(order.createdAt)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">2b. Exit Date &amp; Time (Sell)</span>
              <span className="text-right font-mono text-[#EAECEF]">
                {formatExactDateTime(order.executedAt)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">3a. Live Market Buy Price</span>
              <span className="text-right font-mono tabular-nums font-semibold text-[#0ECB81]">
                {formatPrice(buyPrice)} {order.quoteAsset}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">3b. Live Market Sell Price</span>
              <span
                className={`text-right font-mono tabular-nums font-semibold ${
                  sellPrice >= buyPrice ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                }`}
              >
                {formatPrice(sellPrice)} {order.quoteAsset}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">Executed Quantity &amp; Capital</span>
              <span className="text-right font-mono tabular-nums text-[#EAECEF]">
                {formatQty(order.filledQty)} {order.baseAsset} ({formatQuoteAmount(order.totalUsd, order.quoteAsset)})
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">4a. Trading Fee (Exchange 0.06%)</span>
              <span className="text-right font-mono tabular-nums text-[#F0B90B]">
                {formatQuoteAmount(tradingFeeUsd, order.feeAsset, false, 4)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">4b. Platform Fee (Service 0.04%)</span>
              <span className="text-right font-mono tabular-nums text-[#F0B90B]">
                {formatQuoteAmount(platformFeeUsd, order.feeAsset, false, 4)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">Total Combined Fees</span>
              <span className="text-right font-mono tabular-nums font-semibold text-[#F0B90B]">
                {formatQuoteAmount(order.feeUsd, order.feeAsset, false, 4)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">Order Type &amp; Status</span>
              <span className={`text-right font-semibold ${isBuy ? 'text-[#0ECB81]' : 'text-[#EAECEF]'}`}>
                {order.orderType} · {order.status} ({order.filledPct}%)
              </span>
            </div>
            {order.strategyName && (
              <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
                <span className="text-[#848E9C]">AI Execution Strategy</span>
                <span className="text-right text-[#F0B90B] font-medium">{order.strategyName}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4 px-4 py-2.5 text-xs sm:text-sm">
              <span className="text-[#848E9C]">Execution Venue</span>
              <span className="text-right text-[#EAECEF] text-xs">{order.executionVenue}</span>
            </div>
          </div>

          {/* Individual Fill Breakdown */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#848E9C] mb-2">
              Buy &amp; Sell Fill Legs ({order.fills.length})
            </h4>
            {order.fills.length === 0 ? (
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-4 text-xs text-[#848E9C]">
                Order is currently resting on the order book awaiting fill.
              </div>
            ) : (
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="border-b border-[#2B3139] text-[#848E9C]">
                      <tr>
                        <th className="text-left px-3 py-2.5 font-medium">Leg / Fill ID</th>
                        <th className="text-right px-3 py-2.5 font-medium">Exec Price</th>
                        <th className="text-right px-3 py-2.5 font-medium">Qty</th>
                        <th className="text-right px-3 py-2.5 font-medium">Trading Fee</th>
                        <th className="text-right px-3 py-2.5 font-medium">Platform Fee</th>
                        <th className="text-right px-3 py-2.5 font-medium">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2B3139] font-mono tabular-nums">
                      {order.fills.map((fill) => {
                        const legTradeFee =
                          typeof fill.tradingFeeUsd === 'number'
                            ? fill.tradingFeeUsd
                            : Number((fill.feeUsd * 0.6).toFixed(4));
                        const legPlatFee =
                          typeof fill.platformFeeUsd === 'number'
                            ? fill.platformFeeUsd
                            : Number(Math.max(0, fill.feeUsd - legTradeFee).toFixed(4));
                        return (
                          <tr key={fill.fillId}>
                            <td className="px-3 py-2.5">
                              <div className="font-sans font-semibold text-[#EAECEF]">
                                {fill.legLabel || fill.fillId}
                              </div>
                              <div className="text-[10px] text-[#848E9C]">{fill.fillId} · {fill.liquidity}</div>
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-semibold ${
                                fill.side === 'SELL' ? 'text-[#F0B90B]' : 'text-[#0ECB81]'
                              }`}
                            >
                              {formatPrice(fill.price)} {order.quoteAsset}
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#EAECEF]">
                              {formatQty(fill.qty)} {order.baseAsset}
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#F0B90B]">
                              {legTradeFee.toFixed(4)}
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#F0B90B]">
                              {legPlatFee.toFixed(4)}
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#848E9C] whitespace-nowrap">
                              {formatDateTime(fill.timestamp)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
