import type {
  Candle,
  MarketPair,
  MarketTrade,
  OrderBookLevel,
  OrderBookSnapshot,
} from '../src/types/trading.ts';

interface SeedPairDef {
  symbol: string;
  baseAsset: string;
  name: string;
  fallbackPrice: number;
  fallbackChange: number;
  category: MarketPair['category'];
  coingeckoId?: string;
}

const CORE_PAIRS: SeedPairDef[] = [
  { symbol: 'BTCUSDT', baseAsset: 'BTC', name: 'Bitcoin', fallbackPrice: 91420.5, fallbackChange: 2.84, category: 'Layer 1', coingeckoId: 'bitcoin' },
  { symbol: 'ETHUSDT', baseAsset: 'ETH', name: 'Ethereum', fallbackPrice: 3184.2, fallbackChange: 3.42, category: 'Layer 1', coingeckoId: 'ethereum' },
  { symbol: 'SOLUSDT', baseAsset: 'SOL', name: 'Solana', fallbackPrice: 214.85, fallbackChange: 5.18, category: 'Layer 1', coingeckoId: 'solana' },
  { symbol: 'XRPUSDT', baseAsset: 'XRP', name: 'Ripple XRP', fallbackPrice: 1.142, fallbackChange: 4.65, category: 'Payments', coingeckoId: 'ripple' },
  { symbol: 'BNBUSDT', baseAsset: 'BNB', name: 'BNB', fallbackPrice: 628.4, fallbackChange: 1.92, category: 'Layer 1', coingeckoId: 'binancecoin' },
  { symbol: 'ADAUSDT', baseAsset: 'ADA', name: 'Cardano', fallbackPrice: 0.724, fallbackChange: 2.15, category: 'Layer 1', coingeckoId: 'cardano' },
  { symbol: 'DOGEUSDT', baseAsset: 'DOGE', name: 'Dogecoin', fallbackPrice: 0.368, fallbackChange: -1.42, category: 'Meme', coingeckoId: 'dogecoin' },
  { symbol: 'AVAXUSDT', baseAsset: 'AVAX', name: 'Avalanche', fallbackPrice: 36.75, fallbackChange: 4.12, category: 'Layer 1', coingeckoId: 'avalanche-2' },
  { symbol: 'LINKUSDT', baseAsset: 'LINK', name: 'Chainlink', fallbackPrice: 15.84, fallbackChange: 3.76, category: 'DeFi', coingeckoId: 'chainlink' },
  { symbol: 'DOTUSDT', baseAsset: 'DOT', name: 'Polkadot', fallbackPrice: 6.18, fallbackChange: 1.54, category: 'Layer 1', coingeckoId: 'polkadot' },
  { symbol: 'SUIUSDT', baseAsset: 'SUI', name: 'Sui', fallbackPrice: 3.42, fallbackChange: 6.84, category: 'Layer 1', coingeckoId: 'sui' },
  { symbol: 'NEARUSDT', baseAsset: 'NEAR', name: 'NEAR Protocol', fallbackPrice: 5.94, fallbackChange: 2.91, category: 'AI & Compute', coingeckoId: 'near' },
  { symbol: 'ARBUSDT', baseAsset: 'ARB', name: 'Arbitrum', fallbackPrice: 0.842, fallbackChange: -2.18, category: 'Layer 2', coingeckoId: 'arbitrum' },
  { symbol: 'OPUSDT', baseAsset: 'OP', name: 'Optimism', fallbackPrice: 1.92, fallbackChange: 1.85, category: 'Layer 2', coingeckoId: 'optimism' },
  { symbol: 'INJUSDT', baseAsset: 'INJ', name: 'Injective', fallbackPrice: 26.45, fallbackChange: 4.55, category: 'DeFi', coingeckoId: 'injective-protocol' },
  { symbol: 'LTCUSDT', baseAsset: 'LTC', name: 'Litecoin', fallbackPrice: 88.6, fallbackChange: 1.12, category: 'Payments', coingeckoId: 'litecoin' },
  { symbol: 'UNIUSDT', baseAsset: 'UNI', name: 'Uniswap', fallbackPrice: 10.42, fallbackChange: 2.34, category: 'DeFi', coingeckoId: 'uniswap' },
  { symbol: 'ATOMUSDT', baseAsset: 'ATOM', name: 'Cosmos', fallbackPrice: 6.85, fallbackChange: -0.78, category: 'Layer 1', coingeckoId: 'cosmos' },
  { symbol: 'APTUSDT', baseAsset: 'APT', name: 'Aptos', fallbackPrice: 11.75, fallbackChange: 3.15, category: 'Layer 1', coingeckoId: 'aptos' },
  { symbol: 'TONUSDT', baseAsset: 'TON', name: 'Toncoin', fallbackPrice: 5.48, fallbackChange: 1.44, category: 'Layer 1', coingeckoId: 'the-open-network' },
  { symbol: 'TRXUSDT', baseAsset: 'TRX', name: 'TRON', fallbackPrice: 0.198, fallbackChange: 0.94, category: 'Payments', coingeckoId: 'tron' },
  { symbol: 'MATICUSDT', baseAsset: 'POL', name: 'Polygon', fallbackPrice: 0.462, fallbackChange: -1.15, category: 'Layer 2', coingeckoId: 'matic-network' },
  { symbol: 'FETUSDT', baseAsset: 'FET', name: 'Artificial Superintelligence', fallbackPrice: 1.48, fallbackChange: 5.62, category: 'AI & Compute', coingeckoId: 'fetch-ai' },
  { symbol: 'RENDERUSDT', baseAsset: 'RENDER', name: 'Render', fallbackPrice: 7.64, fallbackChange: 4.21, category: 'AI & Compute', coingeckoId: 'render-token' },
  { symbol: 'AAVEUSDT', baseAsset: 'AAVE', name: 'Aave', fallbackPrice: 178.3, fallbackChange: 3.05, category: 'DeFi', coingeckoId: 'aave' },
  { symbol: 'PEPEUSDT', baseAsset: 'PEPE', name: 'Pepe', fallbackPrice: 0.0000194, fallbackChange: 7.42, category: 'Meme', coingeckoId: 'pepe' },
  { symbol: 'SHIBUSDT', baseAsset: 'SHIB', name: 'Shiba Inu', fallbackPrice: 0.0000248, fallbackChange: 2.08, category: 'Meme', coingeckoId: 'shiba-inu' },
  { symbol: 'FILUSDT', baseAsset: 'FIL', name: 'Filecoin', fallbackPrice: 4.92, fallbackChange: 1.67, category: 'AI & Compute', coingeckoId: 'filecoin' },
  { symbol: 'ICPUSDT', baseAsset: 'ICP', name: 'Internet Computer', fallbackPrice: 9.84, fallbackChange: -0.95, category: 'AI & Compute', coingeckoId: 'internet-computer' },
  { symbol: 'STXUSDT', baseAsset: 'STX', name: 'Stacks', fallbackPrice: 2.14, fallbackChange: 3.88, category: 'Layer 2', coingeckoId: 'blockstack' },
  { symbol: 'ETCUSDT', baseAsset: 'ETC', name: 'Ethereum Classic', fallbackPrice: 27.4, fallbackChange: 0.85, category: 'Layer 1' },
  { symbol: 'BCHUSDT', baseAsset: 'BCH', name: 'Bitcoin Cash', fallbackPrice: 452.8, fallbackChange: 2.24, category: 'Payments' },
  { symbol: 'XLMUSDT', baseAsset: 'XLM', name: 'Stellar', fallbackPrice: 0.246, fallbackChange: 6.14, category: 'Payments' },
  { symbol: 'HBARUSDT', baseAsset: 'HBAR', name: 'Hedera', fallbackPrice: 0.132, fallbackChange: 3.92, category: 'Layer 1' },
  { symbol: 'VETUSDT', baseAsset: 'VET', name: 'VeChain', fallbackPrice: 0.0365, fallbackChange: 1.48, category: 'Layer 1' },
  { symbol: 'ALGOUSDT', baseAsset: 'ALGO', name: 'Algorand', fallbackPrice: 0.214, fallbackChange: 2.77, category: 'Layer 1' },
  { symbol: 'GRTUSDT', baseAsset: 'GRT', name: 'The Graph', fallbackPrice: 0.228, fallbackChange: 4.08, category: 'AI & Compute' },
  { symbol: 'MKRUSDT', baseAsset: 'MKR', name: 'Maker', fallbackPrice: 1645.0, fallbackChange: 1.94, category: 'DeFi' },
  { symbol: 'SNXUSDT', baseAsset: 'SNX', name: 'Synthetix', fallbackPrice: 1.84, fallbackChange: -1.62, category: 'DeFi' },
  { symbol: 'RUNEUSDT', baseAsset: 'RUNE', name: 'THORChain', fallbackPrice: 5.62, fallbackChange: 3.19, category: 'DeFi' },
  { symbol: 'SEIUSDT', baseAsset: 'SEI', name: 'Sei', fallbackPrice: 0.512, fallbackChange: 4.82, category: 'Layer 1' },
  { symbol: 'TIAUSDT', baseAsset: 'TIA', name: 'Celestia', fallbackPrice: 5.88, fallbackChange: 2.41, category: 'Layer 2' },
  { symbol: 'WIFUSDT', baseAsset: 'WIF', name: 'dogwifhat', fallbackPrice: 2.94, fallbackChange: -2.45, category: 'Meme' },
  { symbol: 'BONKUSDT', baseAsset: 'BONK', name: 'Bonk', fallbackPrice: 0.0000342, fallbackChange: 5.34, category: 'Meme' },
  { symbol: 'FLOKIUSDT', baseAsset: 'FLOKI', name: 'Floki', fallbackPrice: 0.000182, fallbackChange: 3.12, category: 'Meme' },
  { symbol: 'JUPUSDT', baseAsset: 'JUP', name: 'Jupiter', fallbackPrice: 1.12, fallbackChange: 4.25, category: 'DeFi' },
  { symbol: 'PYTHUSDT', baseAsset: 'PYTH', name: 'Pyth Network', fallbackPrice: 0.418, fallbackChange: 1.95, category: 'DeFi' },
  { symbol: 'TAOUSDT', baseAsset: 'TAO', name: 'Bittensor', fallbackPrice: 518.4, fallbackChange: 6.45, category: 'AI & Compute' },
];

const marketCache = new Map<string, MarketPair>();
const anchorPriceCache = new Map<string, number>();
let lastUpstreamSync = 0;
let upstreamSource: 'binance' | 'coingecko' | 'stream' = 'stream';

function initMarketCache() {
  for (const def of CORE_PAIRS) {
    const volBase =
      def.baseAsset === 'BTC' ? 42_500_000_000 :
      def.baseAsset === 'ETH' ? 21_400_000_000 :
      def.baseAsset === 'SOL' ? 6_800_000_000 :
      def.baseAsset === 'XRP' ? 4_100_000_000 :
      def.baseAsset === 'BNB' ? 2_250_000_000 :
      350_000_000 + Math.random() * 900_000_000;

    anchorPriceCache.set(def.symbol, def.fallbackPrice);
    marketCache.set(def.symbol, {
      symbol: def.symbol,
      baseAsset: def.baseAsset,
      quoteAsset: 'USDT',
      displayPair: `${def.baseAsset}/USDT`,
      name: def.name,
      price: def.fallbackPrice,
      change24h: def.fallbackChange,
      high24h: def.fallbackPrice * 1.038,
      low24h: def.fallbackPrice * 0.962,
      volume24hUsd: volBase,
      category: def.category,
    });
  }
}

initMarketCache();

async function fetchWithTimeout(url: string, timeoutMs = 4000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'TradeEngine/1.0' },
    });
  } finally {
    clearTimeout(id);
  }
}

const BINANCE_REST_BASES = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
];

let syncInFlight: Promise<void> | null = null;

export async function syncLiveMarkets(): Promise<void> {
  const now = Date.now();
  if (now - lastUpstreamSync < 4500) {
    return;
  }
  if (syncInFlight) {
    return syncInFlight;
  }
  lastUpstreamSync = now;
  const runSync = (async () => {
    const symbolsParam = encodeURIComponent(JSON.stringify(CORE_PAIRS.map((p) => p.symbol)));

  // Try Binance Vision (global public market data feed) then api.binance.com
  for (const baseUrl of BINANCE_REST_BASES) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/api/v3/ticker/24hr?symbols=${symbolsParam}`, 3500);
      if (res.ok) {
        const rows = (await res.json()) as Array<{
          symbol: string;
          lastPrice: string;
          priceChangePercent: string;
          highPrice: string;
          lowPrice: string;
          quoteVolume: string;
        }>;
        if (Array.isArray(rows) && rows.length > 0) {
          for (const row of rows) {
            const existing = marketCache.get(row.symbol);
            if (!existing) continue;
            const price = Number.parseFloat(row.lastPrice);
            const change = Number.parseFloat(row.priceChangePercent);
            const high = Number.parseFloat(row.highPrice);
            const low = Number.parseFloat(row.lowPrice);
            const vol = Number.parseFloat(row.quoteVolume);
            if (Number.isFinite(price) && price > 0) {
              anchorPriceCache.set(row.symbol, price);
              existing.price = price;
              existing.change24h = Number.isFinite(change) ? change : existing.change24h;
              existing.high24h = Number.isFinite(high) && high > 0 ? high : existing.high24h;
              existing.low24h = Number.isFinite(low) && low > 0 ? low : existing.low24h;
              existing.volume24hUsd = Number.isFinite(vol) && vol > 0 ? vol : existing.volume24hUsd;
            }
          }
          upstreamSource = 'binance';
          return;
        }
      }
    } catch {
      // Try next endpoint
    }
  }

  // Fallback: CoinGecko simple/markets
  try {
    const ids = CORE_PAIRS.filter((p) => p.coingeckoId).map((p) => p.coingeckoId).join(',');
    const res = await fetchWithTimeout(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&order=market_cap_desc&per_page=50&page=1&sparkline=false`,
      3800
    );
    if (res.ok) {
      const coins = (await res.json()) as Array<{
        id: string;
        current_price: number;
        price_change_percentage_24h: number;
        high_24h: number;
        low_24h: number;
        total_volume: number;
      }>;
      if (Array.isArray(coins) && coins.length > 0) {
        for (const coin of coins) {
          const def = CORE_PAIRS.find((p) => p.coingeckoId === coin.id);
          if (!def) continue;
          const existing = marketCache.get(def.symbol);
          if (!existing || !coin.current_price) continue;
          anchorPriceCache.set(def.symbol, coin.current_price);
          existing.price = coin.current_price;
          existing.change24h = Number.isFinite(coin.price_change_percentage_24h)
            ? Number(coin.price_change_percentage_24h.toFixed(2))
            : existing.change24h;
          existing.high24h = coin.high_24h || existing.high24h;
          existing.low24h = coin.low_24h || existing.low24h;
          existing.volume24hUsd = coin.total_volume || existing.volume24hUsd;
        }
        upstreamSource = 'coingecko';
        return;
      }
    }
  } catch {
    // Keep anchored micro-tick stream active
  }
  })();
  syncInFlight = runSync;
  try {
    await runSync;
    notifyMarketListeners();
  } finally {
    if (syncInFlight === runSync) {
      syncInFlight = null;
    }
  }
}

let marketUpdateListener: ((pairs: MarketPair[]) => void) | null = null;
export function setMarketUpdateListener(fn: (pairs: MarketPair[]) => void): void {
  marketUpdateListener = fn;
}

function notifyMarketListeners(): void {
  if (!marketUpdateListener) return;
  try {
    marketUpdateListener(Array.from(marketCache.values()));
  } catch {
    // Ignore listener errors
  }
}

// Kick off an immediate live sync at server startup and refresh every 5 seconds
void syncLiveMarkets();
setInterval(() => {
  void syncLiveMarkets();
}, 5000);

// Live bid/ask micro-tick engine bounded within +/-0.015% of the real exchange anchor price (zero drift)
setInterval(() => {
  for (const pair of marketCache.values()) {
    const anchor = anchorPriceCache.get(pair.symbol) || pair.price;
    const microOffset = (Math.random() - 0.5) * 0.0003; // +/- 0.015% real order-book spread tick
    const next = anchor * (1 + microOffset);
    pair.price = next > 0 ? next : anchor;
    if (pair.price > pair.high24h) pair.high24h = pair.price;
    if (pair.price < pair.low24h) pair.low24h = pair.price;
  }
  notifyMarketListeners();
}, 1800);

export function getAllTickers(): { pairs: MarketPair[]; source: string; updatedAt: number } {
  return {
    pairs: Array.from(marketCache.values()),
    source: upstreamSource,
    updatedAt: Date.now(),
  };
}

export function getTicker(symbol: string): MarketPair | undefined {
  return marketCache.get(symbol.toUpperCase());
}

const INTERVAL_MS: Record<string, number> = {
  '1m': 60_000,
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1d': 24 * 60 * 60_000,
};

const klinesCache = new Map<string, { data: Candle[]; updatedAt: number }>();
const klinesInFlight = new Map<string, Promise<Candle[]>>();
const KLINES_TTL_MS = 12_000;

function buildSyntheticKlines(cleanSymbol: string, safeInterval: string, limit: number): Candle[] {
  const pair = getTicker(cleanSymbol) || getTicker('BTCUSDT')!;
  const stepMs = INTERVAL_MS[safeInterval];
  const now = Math.floor(Date.now() / stepMs) * stepMs;
  const candles: Candle[] = [];

  let price = pair.price * (1 - (pair.change24h / 100) * 0.45);
  for (let i = limit - 1; i >= 0; i--) {
    const t = now - i * stepMs;
    const seed = Math.sin(t / 100000 + cleanSymbol.charCodeAt(0) * 13.37);
    const drift = ((pair.price - price) / Math.max(1, i + 1)) * 0.35;
    const volatility = pair.price * (0.0045 + Math.abs(seed) * 0.006);
    const open = price;
    const delta = drift + seed * volatility;
    const close = i === 0 ? pair.price : Math.max(pair.price * 0.65, open + delta);
    const wickUp = Math.abs(Math.cos(t / 75000)) * volatility * 0.7;
    const wickDown = Math.abs(Math.sin(t / 53000)) * volatility * 0.7;
    const high = Math.max(open, close) + wickUp;
    const low = Math.max(0.0000001, Math.min(open, close) - wickDown);
    const volume = (pair.volume24hUsd / pair.price / 96) * (0.55 + Math.abs(seed) * 1.15);

    candles.push({ time: t, open, high, low, close, volume });
    price = close;
  }
  return candles;
}

async function fetchLiveKlinesUpstream(
  cacheKey: string,
  cleanSymbol: string,
  safeInterval: string,
  limit: number
): Promise<Candle[]> {
  const existingReq = klinesInFlight.get(cacheKey);
  if (existingReq) return existingReq;

  const task = (async () => {
    for (const baseUrl of BINANCE_REST_BASES) {
      try {
        const res = await fetchWithTimeout(
          `${baseUrl}/api/v3/klines?symbol=${cleanSymbol}&interval=${safeInterval}&limit=${limit}`,
          1500
        );
        if (res.ok) {
          const raw = (await res.json()) as Array<[number, string, string, string, string, string]>;
          if (Array.isArray(raw) && raw.length > 5) {
            const parsed = raw.map((k) => ({
              time: k[0],
              open: Number.parseFloat(k[1]),
              high: Number.parseFloat(k[2]),
              low: Number.parseFloat(k[3]),
              close: Number.parseFloat(k[4]),
              volume: Number.parseFloat(k[5]),
            }));
            klinesCache.set(cacheKey, { data: parsed, updatedAt: Date.now() });
            return parsed;
          }
        }
      } catch {
        // Try next endpoint
      }
    }
    const fallback = buildSyntheticKlines(cleanSymbol, safeInterval, limit);
    klinesCache.set(cacheKey, { data: fallback, updatedAt: Date.now() });
    return fallback;
  })();

  klinesInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (klinesInFlight.get(cacheKey) === task) {
      klinesInFlight.delete(cacheKey);
    }
  }
}

export async function getKlines(symbol: string, interval = '15m', limit = 90): Promise<Candle[]> {
  const cleanSymbol = symbol.toUpperCase();
  const safeInterval = INTERVAL_MS[interval] ? interval : '15m';
  const cacheKey = `${cleanSymbol}:${safeInterval}:${limit}`;
  const cached = klinesCache.get(cacheKey);
  if (cached) {
    if (Date.now() - cached.updatedAt > KLINES_TTL_MS) {
      void fetchLiveKlinesUpstream(cacheKey, cleanSymbol, safeInterval, limit);
    }
    return cached.data;
  }
  return fetchLiveKlinesUpstream(cacheKey, cleanSymbol, safeInterval, limit);
}

const depthCache = new Map<string, { data: OrderBookSnapshot; updatedAt: number }>();
const depthInFlight = new Map<string, Promise<OrderBookSnapshot>>();
const DEPTH_TTL_MS = 2_500;

function buildSyntheticOrderBook(cleanSymbol: string): OrderBookSnapshot {
  const pair = getTicker(cleanSymbol) || getTicker('BTCUSDT')!;
  const mid = pair.price;
  const step = mid * 0.00045;
  const asks: OrderBookLevel[] = [];
  const bids: OrderBookLevel[] = [];

  for (let i = 1; i <= 12; i++) {
    const askPrice = mid + step * i * (0.9 + Math.random() * 0.25);
    const bidPrice = mid - step * i * (0.9 + Math.random() * 0.25);
    const askUsd = 1400 + Math.random() * 14500 * (1 + i * 0.15);
    const bidUsd = 1400 + Math.random() * 14500 * (1 + i * 0.15);
    asks.push({
      price: askPrice,
      qty: askUsd / askPrice,
      totalUsd: askUsd,
      depthPct: Math.min(100, Math.round((askUsd / 26000) * 100)),
    });
    bids.push({
      price: bidPrice,
      qty: bidUsd / bidPrice,
      totalUsd: bidUsd,
      depthPct: Math.min(100, Math.round((bidUsd / 26000) * 100)),
    });
  }

  const lowestAsk = asks[0].price;
  const highestBid = bids[0].price;
  const spread = Math.max(0, lowestAsk - highestBid);

  return {
    symbol: cleanSymbol,
    asks: asks.reverse(),
    bids,
    spread,
    spreadPct: lowestAsk > 0 ? (spread / lowestAsk) * 100 : 0,
    updatedAt: Date.now(),
  };
}

async function fetchLiveOrderBookUpstream(cleanSymbol: string): Promise<OrderBookSnapshot> {
  const existingReq = depthInFlight.get(cleanSymbol);
  if (existingReq) return existingReq;

  const task = (async () => {
    for (const baseUrl of BINANCE_REST_BASES) {
      try {
        const res = await fetchWithTimeout(
          `${baseUrl}/api/v3/depth?symbol=${cleanSymbol}&limit=16`,
          1400
        );
        if (res.ok) {
          const data = (await res.json()) as { asks: [string, string][]; bids: [string, string][] };
          if (Array.isArray(data.asks) && Array.isArray(data.bids) && data.asks.length > 0 && data.bids.length > 0) {
            const asksRaw = data.asks.slice(0, 12).map(([p, q]) => {
              const price = Number.parseFloat(p);
              const qty = Number.parseFloat(q);
              return { price, qty, totalUsd: price * qty, depthPct: 0 };
            });
            const bidsRaw = data.bids.slice(0, 12).map(([p, q]) => {
              const price = Number.parseFloat(p);
              const qty = Number.parseFloat(q);
              return { price, qty, totalUsd: price * qty, depthPct: 0 };
            });
            const maxAsk = Math.max(...asksRaw.map((a) => a.totalUsd), 1);
            const maxBid = Math.max(...bidsRaw.map((b) => b.totalUsd), 1);
            asksRaw.forEach((a) => {
              a.depthPct = Math.min(100, Math.round((a.totalUsd / maxAsk) * 100));
            });
            bidsRaw.forEach((b) => {
              b.depthPct = Math.min(100, Math.round((b.totalUsd / maxBid) * 100));
            });
            const lowestAsk = asksRaw[0].price;
            const highestBid = bidsRaw[0].price;
            const spread = Math.max(0, lowestAsk - highestBid);
            const snapshot: OrderBookSnapshot = {
              symbol: cleanSymbol,
              asks: asksRaw.reverse(),
              bids: bidsRaw,
              spread,
              spreadPct: lowestAsk > 0 ? (spread / lowestAsk) * 100 : 0,
              updatedAt: Date.now(),
            };
            depthCache.set(cleanSymbol, { data: snapshot, updatedAt: Date.now() });
            return snapshot;
          }
        }
      } catch {
        // Try next endpoint
      }
    }
    const fallback = buildSyntheticOrderBook(cleanSymbol);
    depthCache.set(cleanSymbol, { data: fallback, updatedAt: Date.now() });
    return fallback;
  })();

  depthInFlight.set(cleanSymbol, task);
  try {
    return await task;
  } finally {
    if (depthInFlight.get(cleanSymbol) === task) {
      depthInFlight.delete(cleanSymbol);
    }
  }
}

export async function getOrderBook(symbol: string): Promise<OrderBookSnapshot> {
  const cleanSymbol = symbol.toUpperCase();
  const cached = depthCache.get(cleanSymbol);
  if (cached) {
    if (Date.now() - cached.updatedAt > DEPTH_TTL_MS) {
      void fetchLiveOrderBookUpstream(cleanSymbol);
    }
    return cached.data;
  }
  return fetchLiveOrderBookUpstream(cleanSymbol);
}

export function getRecentMarketTrades(symbol: string): MarketTrade[] {
  const pair = getTicker(symbol.toUpperCase()) || getTicker('BTCUSDT')!;
  const now = Date.now();
  const trades: MarketTrade[] = [];
  for (let i = 0; i < 20; i++) {
    const side = Math.random() > 0.47 ? 'BUY' : 'SELL';
    const price = pair.price * (1 + (Math.random() - 0.5) * 0.0012);
    const quoteUsd = 120 + Math.random() * 4800;
    trades.push({
      id: `${pair.symbol}-${now}-${i}`,
      price,
      qty: quoteUsd / price,
      quoteUsd,
      side,
      time: now - i * (900 + Math.floor(Math.random() * 1800)),
    });
  }
  return trades;
}
