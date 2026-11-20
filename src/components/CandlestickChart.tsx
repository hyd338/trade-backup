import React, { useEffect, useRef, useState } from 'react';
import type { Candle } from '../types/trading';
import { formatPrice, formatShortTime } from '../utils/format';

interface CandlestickChartProps {
  symbol: string;
  candles: Candle[];
  interval: string;
  onIntervalChange: (interval: string) => void;
  livePrice: number;
}

const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'];

function computeMA(candles: Candle[], period: number): Array<number | null> {
  return candles.map((_, idx) => {
    if (idx < period - 1) return null;
    let sum = 0;
    for (let i = idx - period + 1; i <= idx; i++) {
      sum += candles[i].close;
    }
    return sum / period;
  });
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  symbol,
  candles,
  interval,
  onIntervalChange,
  livePrice,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showMA, setShowMA] = useState(true);
  const [dims, setDims] = useState({ width: 720, height: 340 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDims({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const displayCandles = candles.length > 0 ? candles : [];
  const visibleCandles = displayCandles.slice(-72);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const width = dims.width;
    const height = dims.height;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.fillStyle = '#0B0E11';
    ctx.fillRect(0, 0, width, height);

    const rightPad = width < 480 ? 64 : 78;
    const bottomPad = 24;
    const topPad = 14;
    const plotWidth = Math.max(120, width - rightPad);
    const totalPlotHeight = Math.max(120, height - topPad - bottomPad);
    const priceHeight = totalPlotHeight * 0.78;
    const volTop = topPad + priceHeight + 8;
    const volHeight = totalPlotHeight - priceHeight - 8;

    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 0;

    for (const c of visibleCandles) {
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
      if (c.volume > maxVol) maxVol = c.volume;
    }

    if (livePrice > 0) {
      if (livePrice < minPrice) minPrice = livePrice;
      if (livePrice > maxPrice) maxPrice = livePrice;
    }

    const priceSpan = Math.max(maxPrice - minPrice, maxPrice * 0.002 || 0.0001);
    const paddedMin = minPrice - priceSpan * 0.08;
    const paddedMax = maxPrice + priceSpan * 0.08;
    const paddedSpan = paddedMax - paddedMin;

    const yForPrice = (p: number) => topPad + ((paddedMax - p) / paddedSpan) * priceHeight;
    const step = plotWidth / visibleCandles.length;
    const bodyWidth = Math.max(2, Math.min(11, step * 0.65));

    // Horizontal grid lines & right price axis labels
    ctx.strokeStyle = '#1E2329';
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const gridRows = 5;
    for (let i = 0; i <= gridRows; i++) {
      const ratio = i / gridRows;
      const y = topPad + ratio * priceHeight;
      const pVal = paddedMax - ratio * paddedSpan;

      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotWidth, y);
      ctx.stroke();

      ctx.fillStyle = '#848E9C';
      ctx.fillText(formatPrice(pVal), plotWidth + 6, y);
    }

    // Vertical grid lines & time axis
    const timeStep = Math.max(8, Math.floor(visibleCandles.length / 5));
    for (let i = 0; i < visibleCandles.length; i += timeStep) {
      const x = i * step + step / 2;
      ctx.beginPath();
      ctx.moveTo(x, topPad);
      ctx.lineTo(x, topPad + totalPlotHeight);
      ctx.stroke();

      ctx.fillStyle = '#848E9C';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(formatShortTime(visibleCandles[i].time), x, height - 18);
    }

    // Volume bars + Candlesticks
    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      const xCenter = i * step + step / 2;
      const isUp = c.close >= c.open;
      const color = isUp ? '#0ECB81' : '#F6465D';

      // Volume
      if (maxVol > 0) {
        const vh = (c.volume / maxVol) * volHeight;
        ctx.fillStyle = isUp ? 'rgba(14, 203, 129, 0.28)' : 'rgba(246, 70, 93, 0.28)';
        ctx.fillRect(xCenter - bodyWidth / 2, volTop + volHeight - vh, bodyWidth, vh);
      }

      // Wick
      const yHigh = yForPrice(c.high);
      const yLow = yForPrice(c.low);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xCenter, yHigh);
      ctx.lineTo(xCenter, yLow);
      ctx.stroke();

      // Candle Body
      const yOpen = yForPrice(c.open);
      const yClose = yForPrice(c.close);
      const rectTop = Math.min(yOpen, yClose);
      const rectH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(xCenter - bodyWidth / 2, rectTop, bodyWidth, rectH);
    }

    // Moving Averages
    if (showMA) {
      const maDefs = [
        { period: 7, color: '#F0B90B' },
        { period: 25, color: '#A855F7' },
        { period: 99, color: '#38BDF8' },
      ];
      for (const ma of maDefs) {
        const values = computeMA(visibleCandles, ma.period);
        ctx.strokeStyle = ma.color;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < values.length; i++) {
          const val = values[i];
          if (val === null) continue;
          const x = i * step + step / 2;
          const y = yForPrice(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }
    }

    // Live Price Dashed Line + Badge
    if (livePrice > 0) {
      const yLive = Math.max(topPad, Math.min(topPad + priceHeight, yForPrice(livePrice)));
      const last = visibleCandles[visibleCandles.length - 1];
      const liveUp = last ? livePrice >= last.open : true;
      const lineColor = liveUp ? '#0ECB81' : '#F6465D';

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, yLive);
      ctx.lineTo(plotWidth, yLive);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = lineColor;
      ctx.fillRect(plotWidth + 2, yLive - 9, rightPad - 4, 18);
      ctx.fillStyle = '#0B0E11';
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPrice(livePrice), plotWidth + 5, yLive);
    }

    // Crosshair on Hover
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCandles.length) {
      const c = visibleCandles[hoverIdx];
      const x = hoverIdx * step + step / 2;
      const y = yForPrice(c.close);

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#474D57';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, topPad);
      ctx.lineTo(x, topPad + totalPlotHeight);
      ctx.moveTo(0, y);
      ctx.lineTo(plotWidth, y);
      ctx.stroke();
      ctx.restore();
    }
  }, [dims, visibleCandles, livePrice, hoverIdx, showMA]);

  const activeCandle =
    hoverIdx !== null && visibleCandles[hoverIdx]
      ? visibleCandles[hoverIdx]
      : visibleCandles[visibleCandles.length - 1];

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const rightPad = dims.width < 480 ? 64 : 78;
    const plotWidth = Math.max(120, dims.width - rightPad);
    const relX = e.clientX - rect.left;
    if (relX < 0 || relX > plotWidth) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.floor((relX / plotWidth) * visibleCandles.length);
    setHoverIdx(Math.max(0, Math.min(visibleCandles.length - 1, idx)));
  };

  return (
    <div className="bg-[#0B0E11] flex flex-col h-full">
      {/* Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#2B3139] bg-[#181A20]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {INTERVALS.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onIntervalChange(tf)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                interval === tf
                  ? 'bg-[#2B3139] text-[#F0B90B]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => setShowMA((prev) => !prev)}
            className={`px-2 py-1 rounded border text-xs transition-colors ${
              showMA
                ? 'border-[#F0B90B]/40 text-[#F0B90B] bg-[#F0B90B]/10'
                : 'border-[#2B3139] text-[#848E9C]'
            }`}
          >
            MA(7/25/99)
          </button>
        </div>
      </div>

      {/* OHLC Readout Strip */}
      {activeCandle && (
        <div className="px-3 py-1.5 border-b border-[#2B3139]/60 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-[#848E9C]">
          <span className="text-[#EAECEF] font-semibold">{symbol}</span>
          <span>
            O <span className="text-[#EAECEF]">{formatPrice(activeCandle.open)}</span>
          </span>
          <span>
            H <span className="text-[#0ECB81]">{formatPrice(activeCandle.high)}</span>
          </span>
          <span>
            L <span className="text-[#F6465D]">{formatPrice(activeCandle.low)}</span>
          </span>
          <span>
            C{' '}
            <span className={activeCandle.close >= activeCandle.open ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
              {formatPrice(activeCandle.close)}
            </span>
          </span>
          <span className="hidden sm:inline">
            Vol <span className="text-[#EAECEF]">{activeCandle.volume.toFixed(2)}</span>
          </span>
        </div>
      )}

      {/* Canvas Container */}
      <div ref={containerRef} className="relative w-full h-[260px] sm:h-[340px] lg:h-[380px]">
        <canvas
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIdx(null)}
          className="w-full h-full block cursor-crosshair touch-pan-y"
        />
      </div>
    </div>
  );
};
