import React, { useEffect, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import {
  FIXED_INVESTMENT_PLANS,
  LEVEL_COMMISSION_RULES,
  formatCycleDurationLabel,
} from '../data/businessPlan';
import type { BusinessPlanAdminConfig, InvestmentCycleDays } from '../types/trading';

interface RoiCalculatorModalProps {
  open: boolean;
  onClose: () => void;
  adminConfig: BusinessPlanAdminConfig;
}

export const RoiCalculatorModal: React.FC<RoiCalculatorModalProps> = ({
  open,
  onClose,
  adminConfig,
}) => {
  const [amountInput, setAmountInput] = useState<string>('1000');
  const [selectedCycle, setSelectedCycle] = useState<InvestmentCycleDays>(56);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const principalNum = Math.max(10, Number(amountInput) || 1000);
  const plan =
    FIXED_INVESTMENT_PLANS.find((p) => p.cycleDays === selectedCycle) ||
    FIXED_INVESTMENT_PLANS[0];
  const tradingProfitUsdt = Number(((principalNum * plan.roiPct) / 100).toFixed(2));
  const totalPoolGrossUsdt = Number((tradingProfitUsdt * 0.5).toFixed(2));
  const feePct = adminConfig.adminDeductionEnabled ? adminConfig.adminDeductionPct : 0;
  const totalPoolNetUsdt = Number((totalPoolGrossUsdt * (1 - feePct / 100)).toFixed(2));

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="roi-calc-modal-title"
    >
      <div
        className="w-full max-w-lg bg-[#181A20] border border-[#2B3139] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-[#0B0E11] border-b border-[#2B3139] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#F0B90B]/15 border border-[#F0B90B]/40 flex items-center justify-center shrink-0">
              <Calculator className="w-4 h-4 text-[#F0B90B]" />
            </div>
            <div className="min-w-0">
              <h2 id="roi-calc-modal-title" className="text-sm font-bold text-[#EAECEF] truncate">
                ROI on ROI Calculator
              </h2>
              <p className="text-[11px] text-[#848E9C] truncate">
                12-Level ROI-on-ROI Payout Estimator
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ROI on ROI calculator"
            className="w-8 h-8 rounded-lg bg-[#F6465D] hover:bg-[#E0394E] border border-[#F6465D] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#848E9C] mb-1.5">
                Member Investment (USDT)
              </label>
              <input
                type="number"
                min={10}
                step={50}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full h-9 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs font-mono font-bold text-[#EAECEF] outline-none"
              />
              <div className="flex items-center gap-1.5 mt-1.5">
                {[100, 500, 1000, 5000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(String(preset))}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
                      principalNum === preset
                        ? 'bg-[#F0B90B]/20 border-[#F0B90B] text-[#F0B90B]'
                        : 'bg-[#0B0E11] border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    ${preset.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#848E9C] mb-1.5">
                Smart Yield Cycle
              </label>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                {([56, 28, 14, 7] as InvestmentCycleDays[]).map((cy) => {
                  const p = FIXED_INVESTMENT_PLANS.find((x) => x.cycleDays === cy);
                  return (
                    <button
                      key={cy}
                      type="button"
                      onClick={() => setSelectedCycle(cy)}
                      className={`h-9 px-2 rounded-lg font-bold border transition-colors cursor-pointer flex items-center justify-between ${
                        selectedCycle === cy
                          ? 'bg-[#F0B90B] border-[#F0B90B] text-[#0B0E11]'
                          : 'bg-[#0B0E11] border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B]/60'
                      }`}
                    >
                      <span>{formatCycleDurationLabel(cy, 'short')}</span>
                      <span className="text-[10px] opacity-85">{p?.roiPct}%</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
            <div className="rounded-xl bg-[#0B0E11] border border-[#2B3139] p-2.5">
              <div className="text-[10px] font-sans text-[#848E9C]">Trading ROI ({plan.roiPct}%)</div>
              <div className="text-xs sm:text-sm font-extrabold text-[#0ECB81] mt-0.5">
                +${tradingProfitUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="rounded-xl bg-[#0B0E11] border border-[#2B3139] p-2.5">
              <div className="text-[10px] font-sans text-[#848E9C]">50% Upline Pool</div>
              <div className="text-xs sm:text-sm font-extrabold text-[#F0B90B] mt-0.5">
                ${totalPoolGrossUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="rounded-xl bg-[#0B0E11] border border-[#2B3139] p-2.5">
              <div className="text-[10px] font-sans text-[#848E9C]">
                Net Pool {feePct > 0 ? `(-${feePct}%)` : ''}
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-[#EAECEF] mt-0.5">
                ${totalPoolNetUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          {/* 12-Level Breakdown Grid */}
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 font-mono tabular-nums">
            {LEVEL_COMMISSION_RULES.map((r) => {
              const grossShare = Number(((tradingProfitUsdt * r.commissionPct) / 100).toFixed(2));
              const netShare = Number((grossShare * (1 - feePct / 100)).toFixed(2));
              return (
                <div
                  key={r.level}
                  className="rounded-lg bg-[#0B0E11] border border-[#2B3139] px-2.5 py-2"
                >
                  <div className="flex items-center justify-between text-[10px] text-[#848E9C]">
                    <span>L{r.level}</span>
                    <span className="text-[#F0B90B] font-bold">{r.commissionPct}%</span>
                  </div>
                  <div className="text-xs font-bold text-[#0ECB81] mt-0.5">
                    +${grossShare.toFixed(2)}
                  </div>
                  {feePct > 0 && (
                    <div className="text-[9px] text-[#848E9C]">Net ${netShare.toFixed(2)}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
