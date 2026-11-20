import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { OrderRecord } from '../types/trading';
import { formatDateTime, formatPrice, formatQty, formatQuoteAmount, formatUsdt } from '../utils/format';

interface OrderHistoryViewProps {
  orders: OrderRecord[];
  onInspectOrder: (order: OrderRecord) => void;
}

const PAGE_SIZE = 50;

export const OrderHistoryView: React.FC<OrderHistoryViewProps> = ({ orders, onInspectOrder }) => {
  const [pairFilter, setPairFilter] = useState<string>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'AI_BOT' | 'SPOT_TERMINAL' | 'BUY_SELL'>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'PROFIT' | 'LOSS'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const availablePairs = useMemo(() => {
    const set = new Set(orders.map((o) => o.displayPair));
    return ['ALL', ...Array.from(set)];
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (pairFilter !== 'ALL' && o.displayPair !== pairFilter) return false;
      if (sideFilter !== 'ALL' && o.side !== sideFilter) return false;
      if (sourceFilter !== 'ALL' && o.source !== sourceFilter) return false;
      if (outcomeFilter === 'PROFIT' && o.netProfitUsd < 0) return false;
      if (outcomeFilter === 'LOSS' && o.netProfitUsd >= 0) return false;
      if (
        q &&
        !o.orderNumber.toLowerCase().includes(q) &&
        !o.displayPair.toLowerCase().includes(q) &&
        !o.symbol.toLowerCase().includes(q) &&
        !(o.cycleContractNumber || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [orders, pairFilter, sideFilter, sourceFilter, outcomeFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = useMemo(
    () => filteredOrders.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredOrders, safePage]
  );

  const stats = useMemo(() => {
    const totalGrossProfit = filteredOrders.reduce((s, o) => s + o.grossProfitUsd, 0);
    const totalTradingFees = filteredOrders.reduce(
      (s, o) => s + (typeof o.tradingFeeUsd === 'number' ? o.tradingFeeUsd : o.feeUsd * 0.6),
      0
    );
    const totalPlatformFees = filteredOrders.reduce(
      (s, o) => s + (typeof o.platformFeeUsd === 'number' ? o.platformFeeUsd : o.feeUsd * 0.4),
      0
    );
    const totalFees = filteredOrders.reduce((s, o) => s + o.feeUsd, 0);
    const netProfit = filteredOrders.reduce((s, o) => s + o.netProfitUsd, 0);
    const wins = filteredOrders.filter((o) => o.netProfitUsd >= 0).length;
    const losses = filteredOrders.filter((o) => o.netProfitUsd < 0).length;
    return { totalGrossProfit, totalTradingFees, totalPlatformFees, totalFees, netProfit, wins, losses };
  }, [filteredOrders]);

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#EAECEF]">Order History</h1>
        <p className="text-sm text-[#848E9C] mt-0.5">
          Live-market trade execution ledger with Order #, Date &amp; Time, Buy &amp; Sell Prices, and itemized Trading &amp; Platform Fees. Click any order for full details.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-3.5">
          <div className="text-xs text-[#848E9C]">Orders Executed</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#EAECEF] mt-1">
            {filteredOrders.length}
          </div>
          <div className="text-xs font-mono mt-0.5">
            <span className="text-[#0ECB81]">{stats.wins} Profit</span>
            <span className="text-[#848E9C]"> · </span>
            <span className="text-[#F6465D]">{stats.losses} Loss</span>
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-3.5">
          <div className="text-xs text-[#848E9C]">Gross Profit (Before Fees)</div>
          <div
            className={`text-lg sm:text-xl font-bold font-mono tabular-nums mt-1 ${
              stats.totalGrossProfit >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
            }`}
          >
            {formatUsdt(stats.totalGrossProfit, true)}
          </div>
          <div className="text-xs text-[#848E9C] mt-0.5">Live Buy/Sell spread PnL</div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-3.5">
          <div className="text-xs text-[#848E9C]">Trading &amp; Platform Fees</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#F0B90B] mt-1">
            {formatUsdt(stats.totalFees, false, 4)}
          </div>
          <div className="text-[11px] font-mono text-[#848E9C] mt-0.5">
            Trade {stats.totalTradingFees.toFixed(2)} · Plat {stats.totalPlatformFees.toFixed(2)}
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-3.5">
          <div className="text-xs text-[#848E9C]">Net Profit / Loss</div>
          <div
            className={`text-lg sm:text-xl font-bold font-mono tabular-nums mt-1 ${
              stats.netProfit >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
            }`}
          >
            {formatUsdt(stats.netProfit, true)}
          </div>
          <div className="text-xs text-[#848E9C] mt-0.5">After Trading &amp; Platform fees</div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search order #, cycle, or pair..."
            className="w-full h-10 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs text-[#EAECEF] outline-none"
          />
        </div>

        <select
          value={pairFilter}
          onChange={(e) => {
            setPairFilter(e.target.value);
            setPage(1);
          }}
          className="h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
        >
          {availablePairs.map((pair) => (
            <option key={pair} value={pair}>
              {pair === 'ALL' ? 'All Pairs' : pair}
            </option>
          ))}
        </select>

        <select
          value={sideFilter}
          onChange={(e) => {
            setSideFilter(e.target.value as 'ALL' | 'BUY' | 'SELL');
            setPage(1);
          }}
          className="h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
        >
          <option value="ALL">All Sides (Buy &amp; Sell)</option>
          <option value="BUY">Buy Orders</option>
          <option value="SELL">Sell Orders</option>
        </select>

        <select
          value={sourceFilter}
          onChange={(e) => {
            setSourceFilter(e.target.value as typeof sourceFilter);
            setPage(1);
          }}
          className="h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
        >
          <option value="ALL">All Sources</option>
          <option value="AI_BOT">AI Trading Bot</option>
          <option value="SPOT_TERMINAL">Spot Terminal</option>
          <option value="BUY_SELL">Quick Buy &amp; Sell</option>
        </select>

        <select
          value={outcomeFilter}
          onChange={(e) => {
            setOutcomeFilter(e.target.value as typeof outcomeFilter);
            setPage(1);
          }}
          className="h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
        >
          <option value="ALL">All Outcomes (Profit &amp; Loss)</option>
          <option value="PROFIT">Profitable Trades Only</option>
          <option value="LOSS">Loss Trades Only (2–3/Day)</option>
        </select>
      </div>

      {/* Order History Ledger */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        {/* Desktop Full Table */}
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
                <th className="text-right px-3 py-3 font-medium">Trading + Platform Fee</th>
                <th className="text-right px-3.5 py-3 font-medium">Profit / Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
              {pagedOrders.map((ord) => {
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
                      <div className="text-[10px] font-sans text-[#848E9C]">
                        {ord.cycleContractNumber
                          ? `${ord.cycleContractNumber} · Day ${ord.cycleDay}`
                          : ord.source === 'AI_BOT'
                          ? 'AI Bot'
                          : 'Spot'}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-[#848E9C] whitespace-nowrap">
                      {formatDateTime(ord.executedAt || ord.createdAt)}
                    </td>
                    <td className="px-3 py-3 font-sans">
                      <div className="font-bold text-[#EAECEF]">{ord.displayPair}</div>
                      <div className={`text-[10px] font-semibold ${ord.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F0B90B]'}`}>
                        {ord.orderType}
                      </div>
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
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-[#2B3139]">
          {pagedOrders.map((ord) => {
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
                className="w-full text-left p-4 hover:bg-[#2B3139]/30 active:bg-[#2B3139]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-bold text-[#EAECEF]">{ord.displayPair}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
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

                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className={`text-base font-bold ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                      {formatQuoteAmount(ord.netProfitUsd, ord.quoteAsset, true)}
                    </div>
                    <div className={`text-[11px] font-semibold ${isProfit ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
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

                <div className="flex items-center justify-between mt-2.5 text-[11px] text-[#848E9C]">
                  <span className="font-mono">{formatDateTime(ord.executedAt || ord.createdAt)}</span>
                  <span className="inline-flex items-center gap-0.5 text-[#F0B90B] font-medium">
                    Execution Details <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {filteredOrders.length === 0 && (
          <div className="p-8 text-center text-sm text-[#848E9C]">
            No executed orders match your current filters yet.
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#2B3139] bg-[#0B0E11]/50 flex items-center justify-between text-xs">
            <span className="text-[#848E9C] font-mono">
              Page {safePage} of {totalPages} ({filteredOrders.length} orders)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181A20] border border-[#2B3139] text-[#EAECEF] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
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
