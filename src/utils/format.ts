export function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return '0.00';
  if (price >= 1000) {
    return price.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (price >= 1) {
    return price.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    });
  }
  if (price >= 0.01) {
    return price.toFixed(5);
  }
  return price.toFixed(8);
}

export function formatQty(qty: number): string {
  if (!Number.isFinite(qty)) return '0.0000';
  if (qty >= 1000) {
    return qty.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (qty >= 1) {
    return qty.toFixed(4);
  }
  return qty.toFixed(6);
}

export function formatUsd(amount: number, showSign = false): string {
  if (!Number.isFinite(amount)) return '$0.00';
  const abs = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount < 0) return `-$${abs}`;
  if (showSign && amount > 0) return `+$${abs}`;
  return `$${abs}`;
}

export function formatQuoteAmount(
  amount: number,
  quoteAsset = 'USDT',
  showSign = false,
  decimals = 2
): string {
  const unit = quoteAsset || 'USDT';
  if (!Number.isFinite(amount)) return `${(0).toFixed(decimals)} ${unit}`;
  const abs = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (amount < 0) return `-${abs} ${unit}`;
  if (showSign && amount > 0) return `+${abs} ${unit}`;
  return `${abs} ${unit}`;
}

export function formatUsdt(amount: number, showSign = false, decimals = 2): string {
  return formatQuoteAmount(amount, 'USDT', showSign, decimals);
}

export function formatCompactUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '$0';
  if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(1)}K`;
  return `$${amount.toFixed(2)}`;
}

export function formatDateTime(isoOrMs: string | number): string {
  const date = new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatShortTime(isoOrMs: string | number): string {
  const date = new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
