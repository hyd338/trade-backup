import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useBackNavigation } from '../context/NavigationContext';

export type TradingSuiteTab = 'terminal' | 'futures' | 'options' | 'p2p' | 'business_plan';

interface TradingSuiteBarProps {
  active?: TradingSuiteTab | null;
  onSelect?: (tab: TradingSuiteTab) => void;
  title?: React.ReactNode;
  rightMeta?: React.ReactNode;
  showRightMetaOnMobile?: boolean;
  onBack?: () => void;
  canGoBack?: boolean;
}

export const TradingSuiteBar: React.FC<TradingSuiteBarProps> = ({
  title,
  rightMeta,
  showRightMetaOnMobile = false,
  onBack,
  canGoBack,
}) => {
  const navCtx = useBackNavigation();
  const handleBack = onBack ?? navCtx?.goBack;
  const backEnabled = canGoBack ?? navCtx?.canGoBack ?? false;

  if (!handleBack && !rightMeta && !title) {
    return null;
  }

  return (
    <div className="bg-[#181A20] border border-[#2B3139] rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
        {handleBack && (
          <button
            type="button"
            onClick={handleBack}
            disabled={!backEnabled}
            title={backEnabled ? 'Return to previous page' : 'At home page'}
            aria-label="Go back to previous page"
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              backEnabled
                ? 'bg-[#0B0E11] border-[#2B3139] hover:border-[#F0B90B] hover:text-[#F0B90B] text-[#EAECEF] cursor-pointer'
                : 'bg-[#0B0E11]/40 border-[#2B3139]/60 text-[#474D57] cursor-not-allowed'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Back</span>
          </button>
        )}
        {title && <div className="min-w-0 flex items-center">{title}</div>}
      </div>

      {rightMeta && (
        <div
          className={`${
            showRightMetaOnMobile ? 'flex' : 'hidden sm:flex'
          } items-center flex-wrap gap-2 shrink-0`}
        >
          {rightMeta}
        </div>
      )}
    </div>
  );
};
