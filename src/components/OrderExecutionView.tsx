import React from 'react';
import { Activity, ArrowUpRight, Layers, ShieldAlert } from 'lucide-react';
import type { OrderRecord } from '../types/trading';
import { formatDateTime, formatPrice, formatQty, formatQuoteAmount, formatUsdt } from '../utils/format';

interface OrderExecutionViewProps {
  orders: OrderRecord[];
  onCancelOrder: (orderId: string) => Promise<void>;
  onInspectOrder: (order: OrderRecord) => void;
}

export const OrderExecutionView: React.FC<OrderExecutionViewProps> = ({
  orders,
  onCancelOrder,
  onInspectOrder,
}) => {
  const openOrders = orders.filter((o) => o.status === 'OPEN');
  const filledOrders = orders.filter((o) => o.status === 'FILLED');
  const totalVolume = filledOrders.reduce((acc, o) => acc + o.totalUsd, 0);
  const totalGrossProfit = filledOrders.reduce((acc, o) => acc + o.grossProfitUsd, 0);
  const totalFees = filledOrders.reduce((acc, o) => acc + o.feeUsd, 0);

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#EAECEF]">Order Execution Desk</h1>
        <p className="text-sm text-[#848E9C] mt-0.5">
          Real-time matching engine fills, active resting limit orders, and separated profit and fee metrics. Click any execution for full fill legs.
        </p>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#848E9C]">
            <span>Total Executions</span>
            <Activity className="w-4 h-4 text-[#F0B90B]" />
          </div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#EAECEF] mt-2">
            {filledOrders.length}
          </div>
          <div className="text-xs text-[#848E9C] mt-1">{openOrders.length} active open orders</div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#848E9C]">
            <span>Executed Volume</span>
            <Layers className="w-4 h-4 text-[#F0B90B]" />
          </div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#EAECEF] mt-2">
            {formatUsdt(totalVolume)}
          </div>
          <div className="text-xs text-[#848E9C] mt-1">Across all spot & AI pairs</div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#848E9C]">
            <span>Gross Trading Profit</span>
            <ArrowUpRight className="w-4 h-4 text-[#0ECB81]" />
          </div>
          <div
            className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-2 ${
              totalGrossProfit >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
            }`}
          >
            {formatUsdt(totalGrossProfit, true)}
          </div>
          <div className="text-xs text-[#848E9C] mt-1">Before fees</div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#848E9C]">
            <span>Total Fees (Separate)</span>
            <ShieldAlert className="w-4 h-4 text-[#F0B90B]" />
          </div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#F0B90B] mt-2">
            {formatUsdt(totalFees, false, 2)}
          </div>
          <div className="text-xs text-[#848E9C] mt-1">0.10% maker/taker schedule</div>
        </div>
      </div>

      {/* Active Open Orders */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#EAECEF]">Active Open Orders ({openOrders.length})</h2>
        </div>
        {openOrders.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#848E9C]">
            No resting open orders. Place a Limit order below market price in the Terminal to monitor resting depth.
          </div>
        ) : (
          <div className="divide-y divide-[#2B3139]">
            {openOrders.map((ord) => (
              <div
                key={ord.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#2B3139]/25"
              >
                <button
                  type="button"
                  onClick={() => onInspectOrder(ord)}
                  className="text-left flex-1 min-w-[220px]"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#EAECEF]">{ord.displayPair}</span>
                    <span className={`text-xs font-bold ${ord.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {ord.side} · {ord.orderType}
                    </span>
                    <span className="text-xs font-mono text-[#848E9C]">{ord.orderNumber}</span>
                  </div>
                  <div className="text-xs font-mono text-[#848E9C] mt-1">
                    Limit {formatPrice(ord.limitPrice)} {ord.quoteAsset} · Qty {formatQty(ord.requestedQty)} {ord.baseAsset} · Total{' '}
                    {formatQuoteAmount(ord.totalUsd, ord.quoteAsset)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onCancelOrder(ord.id)}
                  className="px-3.5 py-2 rounded-lg bg-[#F6465D]/15 hover:bg-[#F6465D]/25 text-[#F6465D] text-xs font-semibold"
                >
                  Cancel Order
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Execution Feed */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#EAECEF]">Executed Fills Stream</h2>
          <span className="text-xs text-[#848E9C]">Click any execution row for full Buy/Sell &amp; fee details</span>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
              <tr>
                <th className="text-left px-3.5 py-3 font-medium">Order Number</th>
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
              {filledOrders.slice(0, 80).map((ord) => {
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
                    <td className="px-3.5 py-3 text-[#EAECEF] font-semibold">{ord.orderNumber}</td>
                    <td className="px-3 py-3 text-[#848E9C] whitespace-nowrap">
                      {formatDateTime(ord.executedAt || ord.createdAt)}
                    </td>
                    <td className="px-3 py-3 font-sans font-bold text-[#EAECEF]">{ord.displayPair}</td>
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
                      <div className="text-[10px] text-[#848E9C]">T:{tFee.toFixed(3)} · P:{pFee.toFixed(3)}</div>
                    </td>
                    <td className={`px-3.5 py-3 text-right font-bold whitespace-nowrap ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Execution Cards */}
        <div className="md:hidden divide-y divide-[#2B3139]">
          {filledOrders.slice(0, 80).map((ord) => {
            const isProfit = ord.netProfitUsd >= 0;
            const buyP = ord.buyPrice || ord.avgPrice;
            const sellP = ord.sellPrice || ord.avgPrice;
            return (
              <button
                key={ord.id}
                type="button"
                onClick={() => onInspectOrder(ord)}
                className="w-full text-left p-4 hover:bg-[#2B3139]/30 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#EAECEF]">{ord.displayPair}</span>
                      <span className={`text-xs font-bold ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {isProfit ? 'PROFIT' : 'LOSS'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#848E9C] mt-0.5">{ord.orderNumber}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className={`text-sm font-bold ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}
                    </div>
                    <div className={`text-[11px] ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {ord.pnlPct >= 0 ? '+' : ''}
                      {ord.pnlPct.toFixed(2)}%
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-2.5 text-xs font-mono tabular-nums text-[#848E9C]">
                  <div>
                    <div>Buy Price</div>
                    <div className="text-[#0ECB81]">{formatPrice(buyP)}</div>
                  </div>
                  <div>
                    <div>Sell Price</div>
                    <div className={sellP >= buyP ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>{formatPrice(sellP)}</div>
                  </div>
                  <div className="text-right">
                    <div>Trade+Plat Fee</div>
                    <div className="text-[#F0B90B]">{formatQuoteAmount(ord.feeUsd, ord.feeAsset, false, 4)}</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
