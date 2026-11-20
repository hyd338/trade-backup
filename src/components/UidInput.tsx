import React from 'react';

interface UidInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  /**
   * When true (default), `value` & `onChange` carry `'TE-12345678'` (or `''` when empty).
   * When false, `value` & `onChange` carry only the numeric digits `'12345678'` (useful for live filter queries).
   */
  emitPrefix?: boolean;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  name?: string;
  autoComplete?: string;
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  prefixClassName?: string;
}

export function extractUidDigits(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === 'TE-ADMIN-0001' || trimmed === 'ADMIN-0001') {
    return '0001';
  }
  return trimmed.replace(/^TE[-–—\s]*/i, '').replace(/\D/g, '');
}

export function formatUidWithPrefix(raw: string): string {
  const digits = extractUidDigits(raw);
  return digits ? `TE-${digits}` : '';
}

export const UidInput: React.FC<UidInputProps> = ({
  value,
  onChange,
  emitPrefix = true,
  placeholder = '71210731',
  required = false,
  maxLength = 12,
  name,
  autoComplete,
  ariaLabel,
  className = '',
  inputClassName = '',
  prefixClassName = '',
}) => {
  const digits = extractUidDigits(value);

  const commitDigits = (nextDigits: string) => {
    const clean = nextDigits.replace(/\D/g, '').slice(0, maxLength);
    onChange(emitPrefix ? (clean ? `TE-${clean}` : '') : clean);
  };

  return (
    <div
      className={`flex items-center bg-[#0B0E11] border border-[#2B3139] focus-within:border-[#F0B90B] rounded-lg overflow-hidden transition-colors ${className}`}
    >
      <span
        aria-hidden="true"
        className={`h-full px-3 flex items-center justify-center bg-[#181A20] border-r border-[#2B3139] font-mono font-extrabold text-sm text-[#F0B90B] select-none shrink-0 ${prefixClassName}`}
      >
        TE-
      </span>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        name={name}
        autoComplete={autoComplete}
        required={required}
        maxLength={maxLength}
        aria-label={ariaLabel || 'Trade Engine User ID digits'}
        value={digits}
        placeholder={placeholder}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          if (
            [
              'Backspace',
              'Delete',
              'ArrowLeft',
              'ArrowRight',
              'ArrowUp',
              'ArrowDown',
              'Home',
              'End',
              'Tab',
              'Enter',
            ].includes(e.key)
          ) {
            return;
          }
          if (!/^\d$/.test(e.key)) {
            e.preventDefault();
          }
        }}
        onPaste={(e) => {
          const pasted = e.clipboardData?.getData('text') || '';
          if (pasted) {
            e.preventDefault();
            commitDigits(extractUidDigits(pasted));
          }
        }}
        onChange={(e) => commitDigits(e.target.value)}
        className={`flex-1 min-w-0 h-full px-3 bg-transparent text-sm font-mono text-[#EAECEF] placeholder-[#848E9C]/70 outline-none ${inputClassName}`}
      />
    </div>
  );
};
