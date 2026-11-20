import React, { useEffect, useMemo, useState } from 'react';
import { Layers, TrendingUp } from 'lucide-react';
import type {
  AppRoute,
  OptionContract,
  OptionKind,
  OptionOrderRecord,
  OptionPosition,
  OptionSide,
  WalletAsset,
} from '../types/trading';
import { apiFetch } from '../utils/api';
import { formatDateTime, formatPrice, formatQuoteAmount } from '../utils/format';
import { TradingSuiteBar } from './TradingSuiteBar';

interface OptionsViewProps {
  wallets: WalletAsset[];
  positions: OptionPosition[];
  optionOrders: OptionOrderRecord[];
  onPlaceOptionOrder: (payload: {
    underlying: string;
    expiryDays: number;
    strike: number;
    kind: OptionKind;
    side: OptionSide;
    contracts: number;
  }) => Promise<void>;
  onCloseOptionPosition: (positionId: string) => Promise<void>;
  onNavigate?: (route: AppRoute) => void;
}

interface ChainResponse {
  underlying: string;
  spotPrice: number;
  expiryDays: number;
  expiryDate: string;
  strikes: number[];
  contracts: OptionContract[];
}

const UNDERLYINGS = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB'];
const EXPIRIES = [1, 3, 7, 14, 30];

export const OptionsView: React.FC<OptionsViewProps> = ({
  wallets,
  positions,
  optionOrders,
  onPlaceOptionOrder,
  onCloseOptionPosition,
  onNavigate,
}) => {
  const [underlying, setUnderlying] = useState('BTC');
  const [expiryDays, setExpiryDays] = useState(7);
  const [chain, setChain] = useState<ChainResponse | null>(null);
  const [selectedStrike, setSelectedStrike] = useState<number>(0);
  const [kind, setKind] = useState<OptionKind>('CALL');
  const [side, setSide] = useState<OptionSide>('BUY');
  const [contractsInput, setContractsInput] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    const loadChain = async () => {
      try {
        const res = await apiFetch<ChainResponse>(
          `/api/options/chain?underlying=${underlying}&expiryDays=${expiryDays}`
        );
        if (!active) return;
        setChain(res);
        setSelectedStrike((prev) => {
          if (res.strikes.includes(prev)) return prev;
          return res.strikes[Math.floor(res.strikes.length / 2)] || res.strikes[0] || 0;
        });
      } catch {
        // Ignore transient chain error
      }
    };
    loadChain();
    const id = setInterval(loadChain, 3000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [underlying, expiryDays]);

  const freeUsdt = wallets.find((w) => w.asset === 'USDT')?.free ?? 0;

  const selectedContract = useMemo(() => {
    if (!chain) return null;
    return chain.contracts.find((c) => c.strike === selectedStrike && c.kind === kind) || null;
  }, [chain, selectedStrike, kind]);

  const count = Math.max(0, Number.parseFloat(contractsInput) || 0);
  const unitPremium = selectedContract
    ? side === 'BUY'
      ? selectedContract.askUsdt
      : selectedContract.bidUsdt
    : 0;
  const totalPremiumUsdt = unitPremium * count;
  const estFeeUsdt = totalPremiumUsdt * 0.002;
  const breakeven = selectedContract
    ? kind === 'CALL'
      ? selectedContract.strike + unitPremium
      : Math.max(0, selectedContract.strike - unitPremium)
    : 0;

  const handlePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContract) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await onPlaceOptionOrder({
        underlying,
        expiryDays,
        strike: selectedContract.strike,
        kind,
        side,
        contracts: count,
      });
      setFeedback({
        type: 'ok',
        text: `${side} ${count}x ${selectedContract.contractId} executed (${totalPremiumUsdt.toFixed(2)} USDT premium).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Options order failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = async (posId: string) => {
    setClosingId(posId);
    setFeedback(null);
    try {
      await onCloseOptionPosition(posId);
      setFeedback({ type: 'ok', text: 'Option position settled in USDT.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to settle option.',
      });
    } finally {
      setClosingId(null);
    }
  };

  // Build payoff curve points for selected contract
  const payoffSvg = useMemo(() => {
    if (!selectedContract || !chain) return null;
    const spot = chain.spotPrice;
    const minP = spot * 0.8;
    const maxP = spot * 1.2;
    const samples = 24;
    const points: Array<{ price: number; pnl: number }> = [];
    for (let i = 0; i <= samples; i++) {
      const p = minP + ((maxP - minP) * i) / samples;
      const intrinsic =
        kind === 'CALL'
          ? Math.max(0, p - selectedContract.strike)
          : Math.max(0, selectedContract.strike - p);
      const pnl =
        side === 'BUY'
          ? (intrinsic - unitPremium) * Math.max(1, count)
          : (unitPremium - intrinsic) * Math.max(1, count);
      points.push({ price: p, pnl });
    }
    const maxAbs = Math.max(...points.map((pt) => Math.abs(pt.pnl)), 1);
    const w = 260;
    const h = 84;
    const midY = h / 2;
    const coords = points
      .map((pt, idx) => {
        const x = (idx / samples) * w;
        const y = midY - (pt.pnl / maxAbs) * (h * 0.38);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return { w, h, midY, coords };
  }, [selectedContract, chain, kind, side, unitPremium, count]);

  return (
    <div className="max-w-[1600px] mx-auto w-full px-3 sm:px-5 py-4 space-y-4">
      {/* Mode Switcher */}
      {onNavigate && (
        <TradingSuiteBar
          active="options"
          onSelect={(tab) => onNavigate(tab)}
          rightMeta={
            <span className="text-xs font-mono text-[#848E9C]">
              European USDT-Settled Calls & Puts
            </span>
          }
        />
      )}

      {/* Underlying & Expiry Toolbar */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#F0B90B]" />
            <span className="text-base font-bold text-[#EAECEF]">Crypto Options Desk</span>
          </div>

          <div className="flex items-center gap-1 bg-[#0B0E11] border border-[#2B3139] rounded-lg p-1">
            {UNDERLYINGS.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnderlying(u)}
                className={`px-3 py-1 rounded text-xs font-bold transition-colors ${
                  underlying === u ? 'bg-[#F0B90B] text-[#0B0E11]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-[#0B0E11] border border-[#2B3139] rounded-lg p-1">
            {EXPIRIES.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setExpiryDays(d)}
                className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors ${
                  expiryDays === d ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {d}D
              </button>
            ))}
          </div>
        </div>

        {chain && (
          <div className="flex items-center gap-5 text-xs font-mono tabular-nums">
            <div>
              <span className="text-[#848E9C]">Spot Index: </span>
              <span className="text-[#EAECEF] font-bold">{formatPrice(chain.spotPrice)} USDT</span>
            </div>
            <div>
              <span className="text-[#848E9C]">Expiry: </span>
              <span className="text-[#F0B90B] font-bold">{chain.expiryDate}</span>
            </div>
          </div>
        )}
      </div>

      {/* Main Options Chain + Ticket */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* T-Table Options Chain */}
        <div className="lg:col-span-8 bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#2B3139] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#EAECEF]">
              {underlying}-USDT Options Chain (Calls | Strike | Puts)
            </h2>
            <span className="text-xs text-[#848E9C]">Click any Call or Put row to load ticket</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead className="text-[11px] text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/50">
                <tr>
                  <th className="px-2.5 py-2.5 text-left text-[#0ECB81]">Call IV</th>
                  <th className="px-2.5 py-2.5 text-right text-[#0ECB81]">Delta</th>
                  <th className="px-2.5 py-2.5 text-right text-[#0ECB81]">Bid / Ask</th>
                  <th className="px-2.5 py-2.5 text-right text-[#0ECB81]">Mark</th>
                  <th className="px-3 py-2.5 text-center bg-[#2B3139]/40 text-[#F0B90B] font-bold">
                    Strike (USDT)
                  </th>
                  <th className="px-2.5 py-2.5 text-left text-[#F6465D]">Mark</th>
                  <th className="px-2.5 py-2.5 text-left text-[#F6465D]">Bid / Ask</th>
                  <th className="px-2.5 py-2.5 text-right text-[#F6465D]">Delta</th>
                  <th className="px-2.5 py-2.5 text-right text-[#F6465D]">Put IV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/60">
                {(chain?.strikes || []).map((strike) => {
                  const call = chain?.contracts.find((c) => c.strike === strike && c.kind === 'CALL');
                  const put = chain?.contracts.find((c) => c.strike === strike && c.kind === 'PUT');
                  if (!call || !put) return null;
                  const isCallSelected = selectedStrike === strike && kind === 'CALL';
                  const isPutSelected = selectedStrike === strike && kind === 'PUT';
                  const isAtm =
                    chain && Math.abs(strike - chain.spotPrice) / chain.spotPrice < 0.015;

                  return (
                    <tr key={strike} className={isAtm ? 'bg-[#F0B90B]/5' : ''}>
                      {/* Call Side */}
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('CALL');
                        }}
                        className={`px-2.5 py-2.5 cursor-pointer hover:bg-[#0ECB81]/10 ${
                          isCallSelected ? 'bg-[#0ECB81]/15' : ''
                        }`}
                      >
                        {call.ivPct}%
                      </td>
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('CALL');
                        }}
                        className={`px-2.5 py-2.5 text-right cursor-pointer hover:bg-[#0ECB81]/10 ${
                          isCallSelected ? 'bg-[#0ECB81]/15' : ''
                        }`}
                      >
                        {call.delta.toFixed(2)}
                      </td>
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('CALL');
                        }}
                        className={`px-2.5 py-2.5 text-right cursor-pointer hover:bg-[#0ECB81]/10 ${
                          isCallSelected ? 'bg-[#0ECB81]/15' : ''
                        }`}
                      >
                        <span className="text-[#0ECB81]">{call.bidUsdt}</span>
                        <span className="text-[#848E9C]"> / </span>
                        <span className="text-[#EAECEF]">{call.askUsdt}</span>
                      </td>
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('CALL');
                        }}
                        className={`px-2.5 py-2.5 text-right font-bold text-[#0ECB81] cursor-pointer hover:bg-[#0ECB81]/10 ${
                          isCallSelected ? 'bg-[#0ECB81]/15' : ''
                        }`}
                      >
                        {call.markPriceUsdt}
                      </td>

                      {/* Center Strike */}
                      <td className="px-3 py-2.5 text-center font-bold bg-[#2B3139]/40 text-[#EAECEF]">
                        {strike.toLocaleString()}
                      </td>

                      {/* Put Side */}
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('PUT');
                        }}
                        className={`px-2.5 py-2.5 font-bold text-[#F6465D] cursor-pointer hover:bg-[#F6465D]/10 ${
                          isPutSelected ? 'bg-[#F6465D]/15' : ''
                        }`}
                      >
                        {put.markPriceUsdt}
                      </td>
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('PUT');
                        }}
                        className={`px-2.5 py-2.5 cursor-pointer hover:bg-[#F6465D]/10 ${
                          isPutSelected ? 'bg-[#F6465D]/15' : ''
                        }`}
                      >
                        <span className="text-[#EAECEF]">{put.bidUsdt}</span>
                        <span className="text-[#848E9C]"> / </span>
                        <span className="text-[#F6465D]">{put.askUsdt}</span>
                      </td>
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('PUT');
                        }}
                        className={`px-2.5 py-2.5 text-right cursor-pointer hover:bg-[#F6465D]/10 ${
                          isPutSelected ? 'bg-[#F6465D]/15' : ''
                        }`}
                      >
                        {put.delta.toFixed(2)}
                      </td>
                      <td
                        onClick={() => {
                          setSelectedStrike(strike);
                          setKind('PUT');
                        }}
                        className={`px-2.5 py-2.5 text-right cursor-pointer hover:bg-[#F6465D]/10 ${
                          isPutSelected ? 'bg-[#F6465D]/15' : ''
                        }`}
                      >
                        {put.ivPct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Options Contract Ticket */}
        <div className="lg:col-span-4 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-[#848E9C]">Selected Contract</div>
              <div className="text-base font-mono font-bold text-[#F0B90B] mt-0.5">
                {selectedContract ? selectedContract.contractId : 'Select Strike'}
              </div>
            </div>
            <div className="text-right text-xs font-mono">
              <div className="text-[#848E9C]">Available</div>
              <div className="text-[#EAECEF] font-bold">{freeUsdt.toFixed(2)} USDT</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKind('CALL')}
              className={`py-2 rounded-lg text-xs font-bold border transition-colors ${
                kind === 'CALL'
                  ? 'bg-[#0ECB81]/15 border-[#0ECB81] text-[#0ECB81]'
                  : 'bg-[#0B0E11] border-[#2B3139] text-[#848E9C]'
              }`}
            >
              CALL (Bullish)
            </button>
            <button
              type="button"
              onClick={() => setKind('PUT')}
              className={`py-2 rounded-lg text-xs font-bold border transition-colors ${
                kind === 'PUT'
                  ? 'bg-[#F6465D]/15 border-[#F6465D] text-[#F6465D]'
                  : 'bg-[#0B0E11] border-[#2B3139] text-[#848E9C]'
              }`}
            >
              PUT (Bearish)
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-lg">
            <button
              type="button"
              onClick={() => setSide('BUY')}
              className={`py-2 rounded-md text-xs font-bold ${
                side === 'BUY' ? 'bg-[#0ECB81] text-[#0B0E11]' : 'text-[#848E9C]'
              }`}
            >
              Buy Option
            </button>
            <button
              type="button"
              onClick={() => setSide('SELL')}
              className={`py-2 rounded-md text-xs font-bold ${
                side === 'SELL' ? 'bg-[#F6465D] text-white' : 'text-[#848E9C]'
              }`}
            >
              Write / Sell
            </button>
          </div>

          {selectedContract && (
            <div className="grid grid-cols-4 gap-2 bg-[#0B0E11] border border-[#2B3139] rounded-xl p-2.5 text-center font-mono text-[11px]">
              <div>
                <div className="text-[#848E9C]">Delta</div>
                <div className="text-[#EAECEF] font-bold">{selectedContract.delta}</div>
              </div>
              <div>
                <div className="text-[#848E9C]">Gamma</div>
                <div className="text-[#EAECEF] font-bold">{selectedContract.gamma}</div>
              </div>
              <div>
                <div className="text-[#848E9C]">Theta</div>
                <div className="text-[#F6465D] font-bold">{selectedContract.theta}</div>
              </div>
              <div>
                <div className="text-[#848E9C]">Vega</div>
                <div className="text-[#0ECB81] font-bold">{selectedContract.vega}</div>
              </div>
            </div>
          )}

          {/* Payoff Diagram */}
          {payoffSvg && (
            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3">
              <div className="flex items-center justify-between text-[11px] text-[#848E9C] mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-[#F0B90B]" /> Payoff at Expiry
                </span>
                <span className="font-mono">BE: {formatPrice(breakeven)} USDT</span>
              </div>
              <svg viewBox={`0 0 ${payoffSvg.w} ${payoffSvg.h}`} className="w-full h-20 overflow-visible">
                <line
                  x1={0}
                  y1={payoffSvg.midY}
                  x2={payoffSvg.w}
                  y2={payoffSvg.midY}
                  stroke="#2B3139"
                  strokeDasharray="3 3"
                />
                <polyline
                  fill="none"
                  stroke={side === 'BUY' ? '#0ECB81' : '#F0B90B'}
                  strokeWidth={2}
                  points={payoffSvg.coords}
                />
              </svg>
            </div>
          )}

          <form onSubmit={handlePlace} className="space-y-3">
            <div>
              <label className="block text-xs text-[#848E9C] mb-1">Contracts Quantity</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                value={contractsInput}
                onChange={(e) => setContractsInput(e.target.value)}
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
              />
            </div>

            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Option Premium</span>
                <span className="text-[#EAECEF]">{unitPremium.toFixed(2)} USDT / contract</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Total Value</span>
                <span className="text-[#EAECEF] font-bold">{totalPremiumUsdt.toFixed(2)} USDT</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Est. Fee (0.20%)</span>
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
              disabled={submitting || !selectedContract || count <= 0}
              className="w-full h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-50 text-[#0B0E11] font-bold text-sm transition-colors"
            >
              {submitting ? 'Executing...' : `${side} ${count} ${underlying} ${kind}`}
            </button>
          </form>
        </div>
      </div>

      {/* Active Options Positions & History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#2B3139]">
            <h3 className="text-sm font-bold text-[#EAECEF]">Active Option Positions ({positions.length})</h3>
          </div>
          {positions.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#848E9C]">
              No active option contracts. Select a strike from the Options Chain to open a position.
            </div>
          ) : (
            <div className="divide-y divide-[#2B3139]">
              {positions.map((pos) => (
                <div key={pos.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono font-bold text-[#EAECEF]">{pos.contractId}</div>
                    <div className="text-[#848E9C] mt-0.5">
                      <span className={pos.side === 'BUY' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>{pos.side}</span>{' '}
                      {pos.contracts}x @ {pos.entryPremiumUsdt.toFixed(2)} USDT · IV {pos.ivPct}%
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={closingId === pos.id}
                    onClick={() => handleClose(pos.id)}
                    className="px-3 py-1.5 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold"
                  >
                    {closingId === pos.id ? 'Settling...' : 'Settle / Close'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#2B3139]">
            <h3 className="text-sm font-bold text-[#EAECEF]">Options Settlement History ({optionOrders.length})</h3>
          </div>
          {optionOrders.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#848E9C]">No option executions yet.</div>
          ) : (
            <div className="divide-y divide-[#2B3139] max-h-64 overflow-y-auto">
              {optionOrders.map((ord) => (
                <div key={ord.id} className="p-3.5 flex items-center justify-between gap-3 text-xs font-mono">
                  <div>
                    <div className="font-bold text-[#EAECEF]">{ord.contractId}</div>
                    <div className="text-[#848E9C]">
                      {ord.action} · {ord.side} {ord.contracts}x · {formatDateTime(ord.createdAt)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#EAECEF]">{ord.totalUsdt.toFixed(2)} USDT</div>
                    {ord.action === 'SETTLE' && (
                      <div className={ord.realizedPnlUsdt >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                        {formatQuoteAmount(ord.realizedPnlUsdt, 'USDT', true)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
