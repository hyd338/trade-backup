import React from 'react';

interface TradeEngineLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export const TradeEngineLogo: React.FC<TradeEngineLogoProps> = ({
  size = 'md',
  showWordmark = true,
}) => {
  const iconDim = size === 'sm' ? 28 : size === 'lg' ? 42 : 32;
  const textClass =
    size === 'sm'
      ? 'text-[13px] sm:text-base font-bold tracking-tight'
      : size === 'lg'
      ? 'text-2xl font-extrabold tracking-tight'
      : 'text-lg font-bold tracking-tight';

  return (
    <div
      className={`inline-flex items-center select-none shrink-0 ${
        size === 'sm' ? 'gap-1.5 sm:gap-2.5' : 'gap-2.5'
      }`}
    >
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${size === 'sm' ? 'w-[22px] h-[22px] sm:w-[28px] sm:h-[28px]' : ''}`}
      >
        <defs>
          <linearGradient id="teGoldPrimary" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFE169" />
            <stop offset="50%" stopColor="#F0B90B" />
            <stop offset="100%" stopColor="#C98A00" />
          </linearGradient>
          <linearGradient id="teGoldEdge" x1="24" y1="2" x2="24" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFF0A8" />
            <stop offset="100%" stopColor="#A67100" />
          </linearGradient>
          <linearGradient id="teCoreDark" x1="14" y1="14" x2="34" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E2329" />
            <stop offset="100%" stopColor="#0B0E11" />
          </linearGradient>
        </defs>

        {/* Outer Faceted Octa-Shield */}
        <path
          d="M24 2L42.5 12.8V35.2L24 46L5.5 35.2V12.8L24 2Z"
          fill="url(#teCoreDark)"
          stroke="url(#teGoldEdge)"
          strokeWidth="2"
        />

        {/* Upper Interlocking Precision Chevron */}
        <path
          d="M24 7.5L36.5 14.8L32.2 18.2L24 13.4L15.8 18.2L11.5 14.8L24 7.5Z"
          fill="url(#teGoldPrimary)"
        />

        {/* Lower Interlocking Precision Chevron */}
        <path
          d="M24 40.5L11.5 33.2L15.8 29.8L24 34.6L32.2 29.8L36.5 33.2L24 40.5Z"
          fill="url(#teGoldPrimary)"
        />

        {/* Left & Right Turbine Wings */}
        <path
          d="M9.5 18.2L15.5 21.8V26.2L9.5 29.8V18.2Z"
          fill="#F0B90B"
          fillOpacity="0.9"
        />
        <path
          d="M38.5 18.2L32.5 21.8V26.2L38.5 29.8V18.2Z"
          fill="#F0B90B"
          fillOpacity="0.9"
        />

        {/* Center Diamond Engine Core */}
        <path
          d="M24 17.5L30.5 24L24 30.5L17.5 24L24 17.5Z"
          fill="url(#teGoldPrimary)"
        />
        <path
          d="M24 21.2L26.8 24L24 26.8L21.2 24L24 21.2Z"
          fill="#0B0E11"
        />
      </svg>

      {showWordmark && (
        <span className={`${textClass} text-[#EAECEF] whitespace-nowrap`}>
          Trade <span className="text-[#F0B90B]">Engine</span>
        </span>
      )}
    </div>
  );
};
