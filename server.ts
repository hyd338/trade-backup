import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  getAllTickers,
  getKlines,
  getOrderBook,
  getRecentMarketTrades,
  setMarketUpdateListener,
  syncLiveMarkets,
} from './server/marketService.ts';
import {
  attachRealtimeHub,
  broadcastStoreMutation,
  broadcastSupportCaseChange,
  broadcastTickers,
} from './server/realtimeHub.ts';
import {
  PLATFORM_COACHES,
  SUPER_ADMIN_UID,
  actionP2POrder,
  adminExecuteLevelRoiPayout,
  adminExecuteOnChainYieldPayout,
  adminForceSettleYieldOrder,
  adminGetBscTreasuryStatus,
  adminManageUser,
  adminPerformDataReset,
  adminUpdateBscTreasuryConfig,
  adminUpdateGlobalBusinessPlan,
  adminUpdateGoogleAuthenticatorToggle,
  authenticateWithFirebaseUser,
  cancelUserOrder,
  claimRankPeriodicBonus,
  claimRankReward,
  claimReward,
  closeFuturesPosition,
  closeOptionPosition,
  confirmKycAuthenticator,
  createApiKey,
  createP2PAd,
  createP2POrder,
  executeAiBotCycle,
  getAdminBackOfficeSnapshot,
  getAdminMemberByUid,
  getAdminMemberKycDocuments,
  getAiBotYieldLedger,
  getBep20WalletBalances,
  getLeenaPublicUidStatus,
  getLeenaUserAccountSnapshot,
  getMemberReferralTree,
  getOptionsChain,
  getPlatformDataResetStatus,
  getStoreRevision,
  getSuperAdminPasswordControlStatus,
  getUserBlockedError,
  getUserKycDocuments,
  getUserStateById,
  invalidateAdminSnapshotCache,
  investInFixedPlan,
  investInFixedPlanFromOnChainDeposit,
  joinPricePool,
  loginPublicUser,
  placeFuturesOrder,
  placeOptionOrder,
  placeUserOrder,
  recoverAccountOrResetPassword,
  registerPublicUser,
  resetMemberAccountData,
  resetSuperAdminPassword,
  revokeApiKey,
  revokeSessionToken,
  runAutoOnChainLevelRoiPayoutWorker,
  runAutoOnChainMaturityPayoutWorker,
  setStoreMutationListener,
  settleFixedInvestment,
  setupKycAuthenticator,
  stripKycDocumentBlobs,
  submitKyc,
  toggleFollowCoach,
  updateBotConfig,
  updateBusinessPlanAdmin,
  updateFuturesSettings,
  updateInvestmentControls,
  updateMemberBep20PayoutWallet,
  verifyAndCreditBep20Deposit,
  verifyAndSaveKycWallets,
  verifySessionToken,
  walletTransfer,
  warmStoreCache,
} from './server/store.ts';
import { askLeenaAssistant, askPublicLeenaAssistant } from './server/leenaService.ts';
import {
  createSupportCaseRecord,
  listSupportCasesByUser,
  resolveSupportCase,
} from './src/db/supportCasesRepo.ts';
import { getOrCreateUser } from './src/db/users.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import type {
  SupportCaseStatus,
  SupportChatMessage,
  TradingState,
  UserProfile,
} from './src/types/trading.ts';
import {
  FIXED_INVESTMENT_PLANS,
  LEVEL_COMMISSION_RULES,
  LEVEL_UNLOCK_MILESTONES,
  RANK_REWARD_TIERS,
} from './src/data/businessPlan.ts';

function sanitizeUserForClient(user: UserProfile): UserProfile {
  if (user.role === 'SUPER_ADMIN' || user.tradeEngineUid === SUPER_ADMIN_UID) {
    return user;
  }
  const { referredByUserId: _id, ...safeUser } = user;
  return safeUser;
}

function sanitizeStateForClient(state: TradingState): TradingState {
  const cleanState: TradingState = {
    ...state,
    kyc: stripKycDocumentBlobs(state.kyc),
  };
  delete (cleanState as TradingState & { kycSecurity?: unknown }).kycSecurity;
  if (cleanState.user.role === 'SUPER_ADMIN' || cleanState.user.tradeEngineUid === SUPER_ADMIN_UID) {
    return cleanState;
  }
  return {
    ...cleanState,
    user: sanitizeUserForClient(cleanState.user),
  };
}

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function extractToken(req: express.Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const [key, ...rest] = part.trim().split('=');
      if (key === 'te_session') {
        return decodeURIComponent(rest.join('='));
      }
    }
  }
  return undefined;
}

function setSessionCookie(res: express.Response, token: string): void {
  const secure = process.env.APP_URL?.startsWith('https://') || isProduction;
  const flags = secure
    ? 'HttpOnly; Path=/; SameSite=None; Secure; Max-Age=604800'
    : 'HttpOnly; Path=/; SameSite=Lax; Max-Age=604800';
  res.setHeader('Set-Cookie', `te_session=${encodeURIComponent(token)}; ${flags}`);
}

function clearSessionCookie(res: express.Response): void {
  res.setHeader('Set-Cookie', 'te_session=; HttpOnly; Path=/; Max-Age=0');
}

async function requireUserId(req: express.Request, res: express.Response): Promise<string | null> {
  const token = extractToken(req);
  const userId = await verifySessionToken(token);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return null;
  }
  return userId;
}

async function requireUnblockedUserId(
  req: express.Request,
  res: express.Response
): Promise<string | null> {
  const userId = await requireUserId(req, res);
  if (!userId) return null;
  const blockedError = await getUserBlockedError(userId);
  if (blockedError) {
    res.status(403).json({ error: blockedError, accountBlocked: true });
    return null;
  }
  return userId;
}

function sanitizeUntrustedValue(val: unknown, depth = 0): unknown {
  if (depth > 8 || val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 250).map((item) => sanitizeUntrustedValue(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = sanitizeUntrustedValue(v, depth + 1);
  }
  return clean;
}

function createSlidingRateLimiter(maxRequests: number, windowMs: number, message: string) {
  const buckets = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = forwarded || req.ip || 'local';
    const now = Date.now();
    const prev = buckets.get(ip) || [];
    const active = prev.filter((ts) => now - ts < windowMs);
    if (active.length >= maxRequests) {
      res.status(429).json({ error: message });
      return;
    }
    active.push(now);
    buckets.set(ip, active);
    if (buckets.size > 4000) {
      for (const [key, list] of buckets.entries()) {
        if (list.every((ts) => now - ts >= windowMs)) buckets.delete(key);
      }
    }
    next();
  };
}

const authRateLimiter = createSlidingRateLimiter(
  15,
  5 * 60 * 1000,
  'Too many authentication attempts. Please wait a few minutes and try again.'
);

const sensitiveActionLimiter = createSlidingRateLimiter(
  20,
  5 * 60 * 1000,
  'Too many verification attempts. Please wait a few minutes before trying again.'
);

const rpcReadLimiter = createSlidingRateLimiter(
  30,
  60 * 1000,
  'Too many blockchain balance lookups. Please wait a moment.'
);

const aiChatRateLimiter = createSlidingRateLimiter(
  25,
  5 * 60 * 1000,
  'Too many chat requests. Please wait a minute before sending another message.'
);

const mutationRateLimiter = createSlidingRateLimiter(
  180,
  60 * 1000,
  'Rate limit exceeded. Please slow down your requests.'
);

function isSameOriginHeader(req: express.Request): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader) return true;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (requestHost && originHost === requestHost) {
      return true;
    }
    if (process.env.APP_URL) {
      try {
        if (new URL(process.env.APP_URL).host.toLowerCase() === originHost) {
          return true;
        }
      } catch {
        // ignore invalid APP_URL
      }
    }
    return false;
  } catch {
    return false;
  }
}

function isSafeKycDataUrl(raw: unknown): boolean {
  if (raw === undefined || raw === null || raw === '') return true;
  if (typeof raw !== 'string') return false;
  if (raw.length > 2_800_000) return false;
  return /^data:(image\/(png|jpeg|jpg|webp)|application\/pdf);base64,[A-Za-z0-9+/=\s]+$/i.test(raw);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible for AI Studio preview, popup-compatible for Firebase OAuth)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // Allow larger JSON payload strictly for KYC base64 uploads; tighten all other endpoints to 128kb
  app.use('/api/kyc/submit', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '128kb' }));

  // Adaptive Brotli / Gzip compression for JSON payloads (> 1 KB)
  app.use((req, res, next) => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const useBrotli = /\bbr\b/i.test(acceptEncoding);
    const useGzip = /\bgzip\b/i.test(acceptEncoding);
    if (!useBrotli && !useGzip) {
      next();
      return;
    }

    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent) return origJson(body);
      const raw = JSON.stringify(body);
      if (raw.length < 1024) {
        return origJson(body);
      }
      const encoding = useBrotli ? 'br' : 'gzip';
      const compressed = useBrotli
        ? zlib.brotliCompressSync(raw, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
          })
        : zlib.gzipSync(raw, { level: 4 });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      return res.end(compressed);
    }) as typeof res.json;

    next();
  });

  // Strip prototype-pollution vectors from untrusted payloads
  app.use((req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizeUntrustedValue(req.body) as Record<string, unknown>;
    }
    next();
  });

  // Cookie-CSRF origin check & rate limiting on mutating API endpoints
  app.use('/api', (req, res, next) => {
    if (
      req.method === 'POST' ||
      req.method === 'PUT' ||
      req.method === 'DELETE' ||
      req.method === 'PATCH'
    ) {
      const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
      if (!hasBearer && req.headers.origin && !isSameOriginHeader(req)) {
        res.status(403).json({ error: 'Cross-origin request rejected.' });
        return;
      }
      mutationRateLimiter(req, res, next);
      return;
    }
    next();
  });

  // Wire real-time WebSocket push listeners for instant market & state updates
  setMarketUpdateListener((pairs) => broadcastTickers(pairs));
  setStoreMutationListener((revision, affectedUserIds, reason) => {
    broadcastStoreMutation(revision, affectedUserIds, reason);
  });

  // Pre-warm DB cache & live market feed non-blocking on startup
  setTimeout(() => {
    warmStoreCache().catch(() => undefined);
    syncLiveMarkets().catch(() => undefined);
  }, 50);
  setInterval(() => {
    syncLiveMarkets().catch(() => undefined);
  }, 6000);
  // Step 4: Automated Maturity & Level-Wise ROI-on-ROI Payout Workers (runs after boot & every 15s)
  setTimeout(() => {
    runAutoOnChainMaturityPayoutWorker().catch((err) => {
      console.error('Startup auto BSC maturity payout worker error:', err);
    });
  }, 3_000);
  setTimeout(() => {
    runAutoOnChainLevelRoiPayoutWorker().catch((err) => {
      console.error('Startup auto BSC level ROI payout worker error:', err);
    });
  }, 5_000);
  setInterval(() => {
    runAutoOnChainMaturityPayoutWorker().catch((err) => {
      console.error('Auto BSC maturity payout worker error:', err);
    });
    runAutoOnChainLevelRoiPayoutWorker().catch((err) => {
      console.error('Auto BSC level ROI payout worker error:', err);
    });
  }, 15_000);
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'Trade Engine' });
  });

  // --- Public Auth Routes ---
  app.post('/api/auth/register', authRateLimiter, async (req, res) => {
    try {
      const {
        fullName,
        email,
        countryCode,
        mobileNumber,
        password,
        confirmPassword,
        referralCode,
      } = req.body ?? {};
      const result = await registerPublicUser({
        fullName: String(fullName ?? ''),
        email: String(email ?? ''),
        countryCode: countryCode ? String(countryCode) : '+1',
        mobileNumber: mobileNumber ? String(mobileNumber) : '',
        password: String(password ?? ''),
        confirmPassword: confirmPassword !== undefined ? String(confirmPassword) : undefined,
        referralCode: referralCode ? String(referralCode) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      setSessionCookie(res, result.token);
      res.json({
        user: sanitizeUserForClient(result.user),
        token: result.token,
        state: sanitizeStateForClient(result.state),
      });
    } catch (error) {
      console.error('Register route error:', error);
      res.status(500).json({ error: 'Unable to complete registration right now. Please try again.' });
    }
  });

  app.post('/api/auth/login', authRateLimiter, async (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      const result = await loginPublicUser({
        email: String(email ?? ''),
        password: String(password ?? ''),
      });
      if ('error' in result) {
        res.status(401).json({ error: result.error });
        return;
      }
      setSessionCookie(res, result.token);
      res.json({
        user: sanitizeUserForClient(result.user),
        token: result.token,
        state: sanitizeStateForClient(result.state),
      });
    } catch (error) {
      console.error('Login route error:', error);
      res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
    }
  });

  app.post('/api/auth/firebase', authRateLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      const firebaseUid = req.user?.uid || '';
      const firebaseEmail = req.user?.email || '';
      if (!firebaseUid || !firebaseEmail) {
        res.status(400).json({ error: 'Google account email is required to sign in.' });
        return;
      }
      await getOrCreateUser(firebaseUid, firebaseEmail);
      const referralCode = req.body?.referralCode ? String(req.body.referralCode) : undefined;
      const result = await authenticateWithFirebaseUser({
        firebaseUid,
        email: firebaseEmail,
        displayName: typeof req.user?.name === 'string' ? req.user.name : undefined,
        referralCode,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      setSessionCookie(res, result.token);
      res.json({
        user: sanitizeUserForClient(result.user),
        token: result.token,
        state: sanitizeStateForClient(result.state),
      });
    } catch (error) {
      console.error('Firebase auth route error:', error);
      res.status(500).json({ error: 'Unable to sign in with Google right now. Please try again.' });
    }
  });

  app.post('/api/auth/recover', authRateLimiter, async (req, res) => {
    try {
      const { identifier, email, mobile, action, newPassword, confirmPassword } = req.body ?? {};
      const result = await recoverAccountOrResetPassword({
        identifier: identifier !== undefined ? String(identifier) : undefined,
        email: email !== undefined ? String(email) : undefined,
        mobile: mobile !== undefined ? String(mobile) : undefined,
        action: action === 'RESET' ? 'RESET' : 'LOOKUP',
        newPassword: newPassword !== undefined ? String(newPassword) : undefined,
        confirmPassword: confirmPassword !== undefined ? String(confirmPassword) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (error) {
      console.error('Recover route error:', error);
      res.status(500).json({ error: 'Unable to recover account right now. Please try again.' });
    }
  });

  app.get('/api/auth/admin-reset/status', (_req, res) => {
    res.json(getSuperAdminPasswordControlStatus());
  });

  app.post('/api/auth/admin-reset', authRateLimiter, sensitiveActionLimiter, async (req, res) => {
    try {
      const { resetKey, newPassword, confirmPassword } = req.body ?? {};
      const result = await resetSuperAdminPassword({
        method: 'RESET_KEY',
        resetKey: resetKey !== undefined ? String(resetKey) : '',
        newPassword: String(newPassword ?? ''),
        confirmPassword: String(confirmPassword ?? ''),
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      clearSessionCookie(res);
      res.json(result);
    } catch (error) {
      console.error('Admin password reset route error:', error);
      res.status(500).json({ error: 'Unable to reset Super Admin password right now.' });
    }
  });

  app.post('/api/admin/password/reset', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const callerState = await getUserStateById(userId);
      if (
        !callerState ||
        (callerState.user.role !== 'SUPER_ADMIN' &&
          callerState.user.tradeEngineUid !== SUPER_ADMIN_UID)
      ) {
        res.status(403).json({ error: 'Super Admin UID authorization required.' });
        return;
      }
      const { method, resetKey, currentPassword, newPassword, confirmPassword } = req.body ?? {};
      const useResetKey = method === 'RESET_KEY';
      const result = await resetSuperAdminPassword({
        method: useResetKey ? 'RESET_KEY' : 'CURRENT_PASSWORD',
        resetKey: resetKey !== undefined ? String(resetKey) : undefined,
        currentPassword: currentPassword !== undefined ? String(currentPassword) : undefined,
        callerUserId: userId,
        newPassword: String(newPassword ?? ''),
        confirmPassword: String(confirmPassword ?? ''),
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      clearSessionCookie(res);
      res.json(result);
    } catch (error) {
      console.error('Authenticated admin password reset route error:', error);
      res.status(500).json({ error: 'Unable to update Super Admin password right now.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractToken(req);
    revokeSessionToken(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const state = await getUserStateById(userId);
      if (!state) {
        res.status(401).json({ error: 'Session expired. Please sign in again.' });
        return;
      }
      res.json({ user: sanitizeUserForClient(state.user) });
    } catch (error) {
      console.error('Auth me route error:', error);
      res.status(500).json({ error: 'Unable to verify session. Please try again.' });
    }
  });

  // --- Live Market Data Routes (instant in-memory / SWR cached) ---
  app.get('/api/market/tickers', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=2, stale-while-revalidate=4');
    res.json(getAllTickers());
  });

  app.get('/api/market/klines', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'BTCUSDT');
      const interval = String(req.query.interval || '15m');
      const candles = await getKlines(symbol, interval, 96);
      res.setHeader('Cache-Control', 'public, max-age=5, stale-while-revalidate=10');
      res.json({ symbol: symbol.toUpperCase(), interval, candles });
    } catch (error) {
      console.error('Market klines error:', error);
      res.status(500).json({ error: 'Unable to fetch chart data.' });
    }
  });

  app.get('/api/market/depth', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'BTCUSDT');
      const book = await getOrderBook(symbol);
      res.setHeader('Cache-Control', 'public, max-age=2, stale-while-revalidate=4');
      res.json(book);
    } catch (error) {
      console.error('Market depth error:', error);
      res.status(500).json({ error: 'Unable to fetch order book.' });
    }
  });

  app.get('/api/market/trades', (req, res) => {
    const symbol = String(req.query.symbol || 'BTCUSDT');
    res.setHeader('Cache-Control', 'public, max-age=2, stale-while-revalidate=4');
    res.json({ symbol: symbol.toUpperCase(), trades: getRecentMarketTrades(symbol) });
  });

  app.get('/api/coaches', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ coaches: PLATFORM_COACHES });
  });

  // --- User Trading State & Actions ---
  app.get('/api/user/state', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      const state = await getUserStateById(userId);
      if (!state) {
        res.status(404).json({ error: 'Account state not found.' });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('User state route error:', error);
      res.status(500).json({ error: 'Unable to load account state. Please try again.' });
    }
  });

  app.get('/api/user/referral-tree', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      const result = await getMemberReferralTree(userId);
      if ('error' in result) {
        res.status(404).json({ error: result.error });
        return;
      }
      res.json({ tree: result.tree });
    } catch (error) {
      console.error('Referral tree route error:', error);
      res.status(500).json({ error: 'Unable to load referral genealogy. Please try again.' });
    }
  });

  app.get('/api/kyc/documents', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const docs = await getUserKycDocuments(userId);
      if (!docs) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.json(docs);
    } catch (error) {
      console.error('KYC documents route error:', error);
      res.status(500).json({ error: 'Unable to load KYC documents.' });
    }
  });

  app.post('/api/orders/place', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const {
        symbol,
        side,
        orderType,
        source,
        qty,
        totalUsd,
        limitPrice,
        triggerPrice,
        takeProfitPrice,
        stopLossPrice,
        trailingDeltaPct,
        timeInForce,
        postOnly,
      } = req.body ?? {};
      const validType =
        orderType === 'MARKET' ||
        orderType === 'STOP_LIMIT' ||
        orderType === 'OCO' ||
        orderType === 'TRAILING_STOP'
          ? orderType
          : 'LIMIT';
      const result = await placeUserOrder(userId, {
        symbol: String(symbol ?? 'BTCUSDT'),
        side: side === 'SELL' ? 'SELL' : 'BUY',
        orderType: validType,
        source: source === 'BUY_SELL' || source === 'AI_BOT' ? source : 'SPOT_TERMINAL',
        qty: qty !== undefined ? Number(qty) : undefined,
        totalUsd: totalUsd !== undefined ? Number(totalUsd) : undefined,
        limitPrice: limitPrice !== undefined ? Number(limitPrice) : undefined,
        triggerPrice: triggerPrice !== undefined ? Number(triggerPrice) : undefined,
        takeProfitPrice: takeProfitPrice !== undefined ? Number(takeProfitPrice) : undefined,
        stopLossPrice: stopLossPrice !== undefined ? Number(stopLossPrice) : undefined,
        trailingDeltaPct: trailingDeltaPct !== undefined ? Number(trailingDeltaPct) : undefined,
        timeInForce: timeInForce === 'IOC' || timeInForce === 'FOK' ? timeInForce : 'GTC',
        postOnly: Boolean(postOnly),
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Place order route error:', error);
      res.status(500).json({ error: 'Unable to place order right now. Please try again.' });
    }
  });

  app.post('/api/orders/cancel', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const result = await cancelUserOrder(userId, String(req.body?.orderId ?? ''));
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Cancel order route error:', error);
      res.status(500).json({ error: 'Unable to cancel order right now. Please try again.' });
    }
  });

  app.post('/api/bot/config', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const state = await updateBotConfig(userId, req.body ?? {});
      if (!state) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('Bot config route error:', error);
      res.status(500).json({ error: 'Unable to update bot config.' });
    }
  });

  app.post('/api/bot/execute', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const preferredSymbol = req.body?.symbol ? String(req.body.symbol) : undefined;
      const result = await executeAiBotCycle(userId, preferredSymbol);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Bot execute route error:', error);
      res.status(500).json({ error: 'Unable to execute bot cycle.' });
    }
  });

  app.get('/api/bot/yield-ledger', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const ledger = await getAiBotYieldLedger(userId);
      if (!ledger) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ ledger });
    } catch (error) {
      console.error('Yield ledger route error:', error);
      res.status(500).json({ error: 'Unable to load yield ledger.' });
    }
  });

  app.post('/api/controls/update', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const state = await updateInvestmentControls(userId, req.body ?? {});
      if (!state) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if ('error' in state) {
        res.status(403).json({ error: state.error });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('Update controls route error:', error);
      res.status(500).json({ error: 'Unable to update investment controls.' });
    }
  });

  app.post('/api/kyc/submit', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const {
        country,
        documentType,
        documentNumber,
        frontDocumentName,
        frontDocumentDataUrl,
        backDocumentName,
        backDocumentDataUrl,
      } = req.body ?? {};
      if (!isSafeKycDataUrl(frontDocumentDataUrl) || !isSafeKycDataUrl(backDocumentDataUrl)) {
        res.status(400).json({
          error: 'Invalid identity document format or size. Upload PNG, JPG, WEBP, or PDF under 2 MB.',
        });
        return;
      }
      const result = await submitKyc(userId, {
        country: String(country ?? 'United States'),
        documentType:
          documentType === 'National ID' || documentType === 'Driver License' ? documentType : 'Passport',
        documentNumber: String(documentNumber ?? ''),
        frontDocumentName: frontDocumentName ? String(frontDocumentName) : undefined,
        frontDocumentDataUrl: frontDocumentDataUrl ? String(frontDocumentDataUrl) : undefined,
        backDocumentName: backDocumentName ? String(backDocumentName) : undefined,
        backDocumentDataUrl: backDocumentDataUrl ? String(backDocumentDataUrl) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('KYC submit route error:', error);
      res.status(500).json({ error: 'Unable to submit KYC.' });
    }
  });

  app.post('/api/kyc/authenticator/setup', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const result = await setupKycAuthenticator(userId);
      if ('error' in result) {
        const status = result.error.includes('disabled by Platform Administrator') ? 403 : 400;
        res.status(status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (error) {
      console.error('KYC authenticator setup route error:', error);
      res.status(500).json({ error: 'Unable to initialize Google Authenticator setup.' });
    }
  });

  app.post('/api/kyc/authenticator/confirm', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const result = await confirmKycAuthenticator(userId, String(req.body?.totpCode ?? ''));
      if ('error' in result) {
        const status = result.error.includes('disabled by Platform Administrator') ? 403 : 400;
        res.status(status).json({ error: result.error });
        return;
      }
      res.json({ state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('KYC authenticator confirm route error:', error);
      res.status(500).json({ error: 'Unable to verify Google Authenticator code.' });
    }
  });

  app.post('/api/kyc/wallet/verify', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { bep20WalletAddress, totpCode } = req.body ?? {};
      const result = await verifyAndSaveKycWallets(userId, {
        bep20WalletAddress:
          bep20WalletAddress !== undefined ? String(bep20WalletAddress) : undefined,
        totpCode: String(totpCode ?? ''),
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('KYC wallet verify route error:', error);
      res.status(500).json({ error: 'Unable to verify Authenticator code and save payout wallets.' });
    }
  });

  app.post('/api/rewards/claim', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const result = await claimReward(userId, String(req.body?.rewardId ?? ''));
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Claim reward route error:', error);
      res.status(500).json({ error: 'Unable to claim reward.' });
    }
  });

  app.post('/api/apikeys/create', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { label, permissions, ipWhitelist } = req.body ?? {};
      const result = await createApiKey(userId, {
        label: String(label ?? 'Trade Engine API'),
        permissions: Array.isArray(permissions) ? permissions : ['READ'],
        ipWhitelist: String(ipWhitelist ?? ''),
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Create API key route error:', error);
      res.status(500).json({ error: 'Unable to create API key.' });
    }
  });

  app.delete('/api/apikeys/:id', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const state = await revokeApiKey(userId, req.params.id);
      if (!state) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('Revoke API key route error:', error);
      res.status(500).json({ error: 'Unable to revoke API key.' });
    }
  });

  app.post('/api/coaches/toggle', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const state = await toggleFollowCoach(userId, String(req.body?.coachId ?? ''));
      if (!state) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('Toggle coach route error:', error);
      res.status(500).json({ error: 'Unable to update coach status.' });
    }
  });

  app.post('/api/pool/join', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const state = await joinPricePool(userId);
      if (!state) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('Join pool route error:', error);
      res.status(500).json({ error: 'Unable to join price pool.' });
    }
  });

  // --- Futures Trading Routes ---
  app.post('/api/futures/settings', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { symbol, leverage, marginMode } = req.body ?? {};
      const state = await updateFuturesSettings(userId, {
        symbol: symbol ? String(symbol) : undefined,
        leverage: leverage !== undefined ? Number(leverage) : undefined,
        marginMode: marginMode === 'ISOLATED' || marginMode === 'CROSS' ? marginMode : undefined,
      });
      if (!state) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('Futures settings route error:', error);
      res.status(500).json({ error: 'Unable to update futures settings.' });
    }
  });

  app.post('/api/futures/order', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const {
        symbol,
        side,
        orderType,
        marginMode,
        leverage,
        qty,
        limitPrice,
        takeProfitPrice,
        stopLossPrice,
      } = req.body ?? {};
      const result = await placeFuturesOrder(userId, {
        symbol: String(symbol ?? 'BTCUSDT'),
        side: side === 'SHORT' ? 'SHORT' : 'LONG',
        orderType: orderType === 'LIMIT' || orderType === 'STOP_MARKET' ? orderType : 'MARKET',
        marginMode: marginMode === 'ISOLATED' ? 'ISOLATED' : 'CROSS',
        leverage: Number(leverage ?? 10),
        qty: Number(qty ?? 0),
        limitPrice: limitPrice !== undefined ? Number(limitPrice) : undefined,
        takeProfitPrice: takeProfitPrice !== undefined ? Number(takeProfitPrice) : undefined,
        stopLossPrice: stopLossPrice !== undefined ? Number(stopLossPrice) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Futures order route error:', error);
      res.status(500).json({ error: 'Unable to place futures order.' });
    }
  });

  app.post('/api/futures/close', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { positionId, closePct } = req.body ?? {};
      const result = await closeFuturesPosition(
        userId,
        String(positionId ?? ''),
        closePct !== undefined ? Number(closePct) : 100
      );
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Futures close route error:', error);
      res.status(500).json({ error: 'Unable to close futures position.' });
    }
  });

  // --- Options Trading Routes ---
  app.get('/api/options/chain', (req, res) => {
    const underlying = String(req.query.underlying || 'BTC');
    const expiryDays = Number(req.query.expiryDays || 7);
    res.json(getOptionsChain(underlying, Number.isFinite(expiryDays) ? expiryDays : 7));
  });

  app.post('/api/options/order', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { underlying, expiryDays, strike, kind, side, contracts } = req.body ?? {};
      const result = await placeOptionOrder(userId, {
        underlying: String(underlying ?? 'BTC'),
        expiryDays: Number(expiryDays ?? 7),
        strike: Number(strike ?? 0),
        kind: kind === 'PUT' ? 'PUT' : 'CALL',
        side: side === 'SELL' ? 'SELL' : 'BUY',
        contracts: Number(contracts ?? 1),
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Options order route error:', error);
      res.status(500).json({ error: 'Unable to place option order.' });
    }
  });

  app.post('/api/options/close', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const result = await closeOptionPosition(userId, String(req.body?.positionId ?? ''));
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Options close route error:', error);
      res.status(500).json({ error: 'Unable to close option position.' });
    }
  });

  // --- P2P Marketplace Routes ---
  app.post('/api/p2p/ads', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { side, asset, fiat, pricePerUnit, availableCrypto, minFiat, maxFiat, paymentMethods, terms } =
        req.body ?? {};
      const result = await createP2PAd(userId, {
        side: side === 'BUY' ? 'BUY' : 'SELL',
        asset: asset ?? 'USDT',
        fiat: fiat ?? 'USD',
        pricePerUnit: Number(pricePerUnit ?? 0),
        availableCrypto: Number(availableCrypto ?? 0),
        minFiat: Number(minFiat ?? 50),
        maxFiat: Number(maxFiat ?? 5000),
        paymentMethods: Array.isArray(paymentMethods) ? paymentMethods : ['Bank Wire'],
        terms: terms ? String(terms) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('P2P create ad route error:', error);
      res.status(500).json({ error: 'Unable to create P2P ad.' });
    }
  });

  app.post('/api/p2p/orders', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { adId, fiatAmount, paymentMethod } = req.body ?? {};
      const result = await createP2POrder(userId, {
        adId: String(adId ?? ''),
        fiatAmount: Number(fiatAmount ?? 0),
        paymentMethod: paymentMethod ?? 'Bank Wire',
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('P2P create order route error:', error);
      res.status(500).json({ error: 'Unable to create P2P order.' });
    }
  });

  app.post('/api/p2p/orders/action', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { orderId, action } = req.body ?? {};
      const validAction = action === 'MARK_PAID' || action === 'RELEASE' ? action : 'CANCEL';
      const result = await actionP2POrder(userId, String(orderId ?? ''), validAction);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('P2P order action route error:', error);
      res.status(500).json({ error: 'Unable to process P2P order action.' });
    }
  });

  app.post('/api/wallet/action', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { asset, action, amount, gateway, network, destinationAddress } = req.body ?? {};
      const result = await walletTransfer(userId, {
        asset: String(asset ?? 'USDT'),
        action: action === 'WITHDRAW' ? 'WITHDRAW' : 'DEPOSIT',
        amount: Number(amount ?? 0),
        gateway: gateway ? String(gateway) : undefined,
        network: network ? String(network) : undefined,
        destinationAddress: destinationAddress ? String(destinationAddress) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Wallet action route error:', error);
      res.status(500).json({ error: 'Unable to complete wallet transaction. Please try again.' });
    }
  });

  // Step 2: Real On-Chain BEP20 USDT Deposit Verification & Sender Origin Wallet Capture
  app.post('/api/wallet/verify-bep20-deposit', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const txHash = String(req.body?.txHash ?? '').trim();
      const result = await verifyAndCreditBep20Deposit(userId, txHash);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        state: sanitizeStateForClient(result.state),
        transaction: result.transaction,
        capturedOriginWallet: result.capturedOriginWallet,
        creditedUsdt: result.creditedUsdt,
        confirmations: result.confirmations,
        explorerUrl: result.explorerUrl,
      });
    } catch (error) {
      console.error('Verify BEP20 deposit route error:', error);
      res.status(500).json({ error: 'Unable to verify BEP20 transaction on BNB Smart Chain right now.' });
    }
  });

  app.get('/api/wallet/bep20-balance', rpcReadLimiter, async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const address = String(req.query.address ?? '').trim();
      const result = await getBep20WalletBalances(address);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (error) {
      console.error('Fetch BEP20 wallet balance route error:', error);
      res.status(500).json({ error: 'Unable to fetch live BEP20 wallet balance right now.' });
    }
  });

  // --- Fixed Returns Business Plan, Level Commissions & Rank Rewards ---
  app.get('/api/business-plan/metadata', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      plans: FIXED_INVESTMENT_PLANS,
      levelCommissions: LEVEL_COMMISSION_RULES,
      levelMilestones: LEVEL_UNLOCK_MILESTONES,
      rankTiers: RANK_REWARD_TIERS,
    });
  });

  app.post('/api/business-plan/invest', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { cycleDays, amountUsdt, token } = req.body ?? {};
      if (token !== undefined && String(token).toUpperCase() !== 'USDT') {
        res.status(400).json({ error: 'Trade Engine Yield Plan exclusively supports USDT deposits. USDC is disabled.' });
        return;
      }
      const validCycle = cycleDays === 7 || cycleDays === 14 || cycleDays === 28 || cycleDays === 56 ? cycleDays : 56;
      const result = await investInFixedPlan(userId, {
        cycleDays: validCycle,
        amountUsdt: Number(amountUsdt ?? 0),
        token: 'USDT',
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Business plan invest route error:', error);
      res.status(500).json({ error: 'Unable to activate investment plan. Please try again.' });
    }
  });

  app.post('/api/business-plan/invest-onchain', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { cycleDays, txHash } = req.body ?? {};
      const validCycle = cycleDays === 7 || cycleDays === 14 || cycleDays === 28 || cycleDays === 56 ? cycleDays : 56;
      const result = await investInFixedPlanFromOnChainDeposit(userId, {
        cycleDays: validCycle,
        txHash: String(txHash ?? '').trim(),
      });
      if ('error' in result) {
        res.status(result.pendingConfirmations ? 202 : 400).json({
          error: result.error,
          pendingConfirmations: Boolean(result.pendingConfirmations),
        });
        return;
      }
      res.json({
        ...result,
        state: sanitizeStateForClient(result.state),
      });
    } catch (error) {
      console.error('Business plan on-chain invest route error:', error);
      res.status(500).json({ error: 'Unable to verify BEP20 investment transaction right now.' });
    }
  });

  app.post('/api/business-plan/settle', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { orderId, simulateMaturity } = req.body ?? {};
      const result = await settleFixedInvestment(userId, String(orderId ?? ''), Boolean(simulateMaturity));
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Business plan settle route error:', error);
      res.status(500).json({ error: 'Unable to settle investment plan.' });
    }
  });

  app.post('/api/business-plan/rank/claim', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const result = await claimRankReward(userId, String(req.body?.rankId ?? ''));
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Rank claim route error:', error);
      res.status(500).json({ error: 'Unable to claim rank reward.' });
    }
  });

  app.post('/api/business-plan/rank/claim-bonus', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const rankId = String(req.body?.rankId ?? '').trim();
      const rawBonusType = String(req.body?.bonusType ?? 'WEEKLY').trim().toUpperCase();
      if (!rankId) {
        res.status(400).json({ error: 'Rank ID is required.' });
        return;
      }
      if (rawBonusType !== 'WEEKLY' && rawBonusType !== 'DAILY') {
        res.status(400).json({ error: 'Invalid bonusType. Must be WEEKLY or DAILY.' });
        return;
      }
      const result = await claimRankPeriodicBonus(userId, rankId, rawBonusType);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ...result, state: sanitizeStateForClient(result.state) });
    } catch (error) {
      console.error('Rank periodic bonus claim route error:', error);
      res.status(500).json({ error: 'Unable to claim rank periodic bonus from Hot Wallet.' });
    }
  });

  app.post('/api/business-plan/admin', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { admin, network } = req.body ?? {};
      const state = await updateBusinessPlanAdmin(userId, { admin, network });
      if (!state) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if ('error' in state) {
        res.status(403).json({ error: state.error });
        return;
      }
      res.json({ state: sanitizeStateForClient(state) });
    } catch (error) {
      console.error('Business plan admin route error:', error);
      res.status(500).json({ error: 'Unable to update business plan settings.' });
    }
  });

  // --- Super Admin Back Office Infrastructure Routes (UID: TE-ADMIN-0001) ---
  app.get('/api/admin/overview', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const rootUid = req.query.rootUid ? String(req.query.rootUid) : undefined;
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      const snapshot = await getAdminBackOfficeSnapshot(userId, rootUid);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({ snapshot });
    } catch (error) {
      console.error('Admin overview route error:', error);
      res.status(500).json({ error: 'Unable to load Admin Back Office snapshot.' });
    }
  });

  app.get('/api/admin/member/:uid', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const result = await getAdminMemberByUid(userId, String(req.params.uid ?? ''));
      if ('error' in result) {
        res.status(result.error.includes('authorization') ? 403 : 404).json({ error: result.error });
        return;
      }
      res.json({ member: result.member });
    } catch (error) {
      console.error('Admin member detail route error:', error);
      res.status(500).json({ error: 'Unable to load member details.' });
    }
  });

  app.get('/api/admin/member/:uid/kyc-documents', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const result = await getAdminMemberKycDocuments(userId, String(req.params.uid ?? ''));
      if ('error' in result) {
        res.status(result.error.includes('authorization') ? 403 : 404).json({ error: result.error });
        return;
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.json(result);
    } catch (error) {
      console.error('Admin member KYC documents route error:', error);
      res.status(500).json({ error: 'Unable to load member KYC documents.' });
    }
  });

  app.post('/api/admin/users/manage', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { targetUserId, action, amount, reason, newPassword, rootUid } = req.body ?? {};
      const validAction =
        action === 'CREDIT_USDT' ||
        action === 'DEBIT_USDT' ||
        action === 'REJECT_KYC' ||
        action === 'SET_PASSWORD' ||
        action === 'BLOCK_USER' ||
        action === 'UNBLOCK_USER'
          ? action
          : 'APPROVE_KYC';
      const result = await adminManageUser(userId, {
        targetUserId: String(targetUserId ?? ''),
        action: validAction,
        amount: amount !== undefined ? Number(amount) : undefined,
        reason: reason ? String(reason) : undefined,
        newPassword: newPassword !== undefined ? String(newPassword) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      const snapshot = await getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({ snapshot });
    } catch (error) {
      console.error('Admin manage user route error:', error);
      res.status(500).json({ error: 'Unable to update member account.' });
    }
  });

  app.post('/api/admin/yield/settle', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { targetUserId, orderId, rootUid } = req.body ?? {};
      const result = await adminForceSettleYieldOrder(
        userId,
        String(targetUserId ?? ''),
        String(orderId ?? '')
      );
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      const snapshot = await getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({ snapshot });
    } catch (error) {
      console.error('Admin settle yield route error:', error);
      res.status(500).json({ error: 'Unable to settle yield order.' });
    }
  });

  app.post('/api/admin/business-plan', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { admin, rootUid } = req.body ?? {};
      const result = await adminUpdateGlobalBusinessPlan(userId, admin || {});
      if ('error' in result) {
        res.status(403).json({ error: result.error });
        return;
      }
      const snapshot = await getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({ snapshot });
    } catch (error) {
      console.error('Admin business plan route error:', error);
      res.status(500).json({ error: 'Unable to update global business plan.' });
    }
  });

  app.post('/api/admin/security/authenticator-toggle', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { enabled, rootUid } = req.body ?? {};
      if (typeof enabled !== 'boolean') {
        res.status(400).json({ error: 'Boolean "enabled" value is required.' });
        return;
      }
      const result = await adminUpdateGoogleAuthenticatorToggle(userId, enabled);
      if ('error' in result) {
        res.status(403).json({ error: result.error });
        return;
      }
      const snapshot = await getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({ googleAuthenticatorEnabled: result.enabled, snapshot });
    } catch (error) {
      console.error('Admin authenticator toggle route error:', error);
      res.status(500).json({ error: 'Unable to update Google Authenticator visibility.' });
    }
  });

  app.get('/api/data-reset/status', async (req, res) => {
    const userId = await requireUserId(req, res);
    if (!userId) return;
    res.json(getPlatformDataResetStatus());
  });

  app.post('/api/member/data-reset', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { resetKey, mode, confirmText } = req.body ?? {};
      if (String(confirmText ?? '').trim().toUpperCase() !== 'RESET') {
        res.status(400).json({ error: 'Please type RESET to confirm clearing your account data.' });
        return;
      }
      const normalizedMode =
        mode === 'FULL_MEMBER_DATA' ? 'FULL_MEMBER_DATA' : 'TRADING_AND_ACTIVITY';
      const result = await resetMemberAccountData({
        userId,
        resetKey: String(resetKey ?? ''),
        mode: normalizedMode,
      });
      if ('error' in result) {
        res.status(403).json({ error: result.error });
        return;
      }
      res.json({
        mode: result.mode,
        state: sanitizeStateForClient(result.state),
      });
    } catch (error) {
      console.error('Member data reset route error:', error);
      res.status(500).json({ error: 'Unable to reset member account data.' });
    }
  });

  app.post('/api/admin/data-reset', sensitiveActionLimiter, async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { resetKey, mode, targetUid, resetPlatformConfigs, confirmText } = req.body ?? {};
      const validModes = [
        'RESET_MEMBER_DATA',
        'DELETE_MEMBER_ACCOUNT',
        'COMPLETE_PLATFORM_RESET',
      ] as const;
      if (!validModes.includes(mode)) {
        res.status(400).json({ error: 'Select a valid Admin data reset option.' });
        return;
      }
      const expectedConfirm =
        mode === 'COMPLETE_PLATFORM_RESET'
          ? 'COMPLETE RESET'
          : mode === 'DELETE_MEMBER_ACCOUNT'
          ? 'DELETE ACCOUNT'
          : 'RESET MEMBER';
      if (String(confirmText ?? '').trim().toUpperCase() !== expectedConfirm) {
        res.status(400).json({
          error: `Please type "${expectedConfirm}" to authorize this reset.`,
        });
        return;
      }
      const result = await adminPerformDataReset({
        adminUserId: userId,
        resetKey: String(resetKey ?? ''),
        mode,
        targetUid: targetUid ? String(targetUid) : undefined,
        resetPlatformConfigs: Boolean(resetPlatformConfigs),
      });
      if ('error' in result) {
        const status = result.error.includes('not found') ? 404 : 403;
        res.status(status).json({ error: result.error });
        return;
      }
      const snapshot = await getAdminBackOfficeSnapshot(userId);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({
        mode: result.mode,
        summary: result.summary,
        affectedAccounts: result.affectedAccounts,
        snapshot,
      });
    } catch (error) {
      console.error('Admin data reset route error:', error);
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Unable to execute admin data reset.';
      res.status(500).json({ error: message });
    }
  });

  // --- Super Admin BSC (BEP20) Treasury, T-1 Day Liquidity & Automated Payout Routes ---
  app.get('/api/admin/bsc/status', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const result = await adminGetBscTreasuryStatus(userId);
      if ('error' in result) {
        res.status(403).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (error) {
      console.error('Admin BSC status route error:', error);
      res.status(500).json({ error: 'Unable to fetch live BNB Smart Chain treasury balances.' });
    }
  });

  app.post('/api/admin/bsc/config', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { rootUid, ...patch } = req.body ?? {};
      const result = await adminUpdateBscTreasuryConfig(userId, patch);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      const snapshot = await getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({ config: result.config, balances: result.balances, snapshot });
    } catch (error) {
      console.error('Admin BSC config route error:', error);
      res.status(500).json({ error: 'Unable to save BSC treasury configuration.' });
    }
  });

  app.post('/api/admin/bsc/payout', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const { targetUserId, orderId, manualTxHash, forceBeforeMaturity, rootUid } = req.body ?? {};
      const result = await adminExecuteOnChainYieldPayout(userId, {
        targetUserId: String(targetUserId ?? ''),
        orderId: String(orderId ?? ''),
        manualTxHash: manualTxHash ? String(manualTxHash) : undefined,
        forceBeforeMaturity: Boolean(forceBeforeMaturity),
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      const [snapshot, status] = await Promise.all([
        getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined),
        adminGetBscTreasuryStatus(userId),
      ]);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({
        payout: result,
        snapshot,
        balances: 'error' in status ? undefined : status.balances,
      });
    } catch (error) {
      console.error('Admin BSC payout route error:', error);
      res.status(500).json({ error: 'Unable to execute BEP20 on-chain payout.' });
    }
  });

  app.post('/api/wallet/bep20-payout-wallet', async (req, res) => {
    try {
      const userId = await requireUnblockedUserId(req, res);
      if (!userId) return;
      const { bep20WalletAddress } = req.body ?? {};
      const result = await updateMemberBep20PayoutWallet(userId, String(bep20WalletAddress ?? ''));
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        bep20WalletAddress: result.bep20WalletAddress,
        state: {
          ...result.state,
          kyc: stripKycDocumentBlobs(result.state.kyc),
        },
      });
    } catch (error) {
      console.error('Member BEP20 payout wallet route error:', error);
      res.status(500).json({ error: 'Unable to update BEP20 payout wallet address.' });
    }
  });

  app.post('/api/admin/bsc/level-payout', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const {
        recipientUserId,
        commissionId,
        mode,
        targetWalletAddress,
        manualTxHash,
        manualNote,
        rootUid,
      } = req.body ?? {};
      const cleanMode =
        mode === 'HOT_WALLET_AUTO' || mode === 'MANUAL_TXHASH' || mode === 'MANUAL_MARK_PAID'
          ? mode
          : 'MANUAL_MARK_PAID';
      const result = await adminExecuteLevelRoiPayout(userId, {
        recipientUserId: String(recipientUserId ?? ''),
        commissionId: String(commissionId ?? ''),
        mode: cleanMode,
        targetWalletAddress: targetWalletAddress ? String(targetWalletAddress) : undefined,
        manualTxHash: manualTxHash ? String(manualTxHash) : undefined,
        manualNote: manualNote ? String(manualNote) : undefined,
      });
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      const [snapshot, status] = await Promise.all([
        getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined),
        adminGetBscTreasuryStatus(userId),
      ]);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({
        payout: result,
        snapshot,
        balances: 'error' in status ? undefined : status.balances,
      });
    } catch (error) {
      console.error('Admin BSC level ROI payout route error:', error);
      res.status(500).json({ error: 'Unable to process Level-Wise ROI-on-ROI payout.' });
    }
  });

  // --- Lucia Chatbot & Persistent Admin Support Cases ---
  app.get('/api/chat/cases', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const cases = await listSupportCasesByUser(userId);
      res.json({ cases });
    } catch (error) {
      console.error('Load user support cases route error:', error);
      res.status(500).json({ error: 'Unable to load support cases.' });
    }
  });

  const handleMemberLuciaChat = async (req: express.Request, res: express.Response) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const question = String(req.body?.question ?? '').trim();
      if (!question) {
        res.status(400).json({ error: 'Please enter a message for Lucia.' });
        return;
      }
      const snapshot = await getLeenaUserAccountSnapshot(userId);
      if (!snapshot) {
        res.status(404).json({ error: 'Account snapshot not found.' });
        return;
      }

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history: SupportChatMessage[] = rawHistory
        .slice(-12)
        .map((m: Record<string, unknown>) => ({
          role: m?.role === 'assistant' ? 'assistant' : 'user',
          text: String(m?.text ?? '').slice(0, 2000),
          timestamp: typeof m?.timestamp === 'string' ? m.timestamp : new Date().toISOString(),
        }));

      const lucia = await askLeenaAssistant({
        question,
        history,
        accountSnapshot: snapshot,
      });

      const nowIso = new Date().toISOString();
      let createdCase = null;
      let finalReply = lucia.reply;

      if (lucia.needsEscalation || !lucia.canAnswer) {
        const transcript: SupportChatMessage[] = [
          ...history,
          { role: 'user', text: question, timestamp: nowIso },
        ];
        const {
          userId: _uid,
          unlockedCycles: _u,
          lockedCycles: _l,
          totalLevelCommissionUsdt: _t,
          rankConsumedVolumeUsdt: _c,
          freshStrongLegUsdt: _fs,
          freshWeakerLegUsdt: _fw,
          ...accountSnap
        } = snapshot;

        createdCase = await createSupportCaseRecord({
          userId,
          userUid: snapshot.uid,
          userName: snapshot.fullName,
          userEmail: snapshot.email,
          category: lucia.caseCategory,
          subject: lucia.caseSubject,
          question,
          transcript: [
            ...transcript,
            {
              role: 'assistant',
              text: `${lucia.reply} Case Reference: Pending Assignment`,
              timestamp: nowIso,
            },
          ],
          accountSnapshot: accountSnap,
        });

        finalReply = `${lucia.reply}\n\nCase Number Assigned: ${createdCase.caseNumber}. Our Super Admin Back Office (${SUPER_ADMIN_UID}) can now view your account status and resolve this inquiry.`;
        createdCase.transcript[createdCase.transcript.length - 1].text = finalReply;
        createdCase.transcript[createdCase.transcript.length - 1].caseNumber = createdCase.caseNumber;
        invalidateAdminSnapshotCache('support_case');
        broadcastSupportCaseChange(userId);
      }

      res.json({
        reply: finalReply,
        escalated: Boolean(createdCase),
        caseRecord: createdCase,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unable to reach Lucia right now.';
      console.error('Lucia chat route error:', error);
      res.status(502).json({ error: msg });
    }
  };

  app.post('/api/chat/lucia', aiChatRateLimiter, handleMemberLuciaChat);
  app.post('/api/chat/leena', aiChatRateLimiter, handleMemberLuciaChat);

  app.post('/api/chat/escalate', aiChatRateLimiter, async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const question = String(req.body?.question ?? '').trim();
      const subject = String(req.body?.subject ?? 'Manual Member Escalation').trim();
      if (!question) {
        res.status(400).json({ error: 'Please describe the issue to escalate to Admin.' });
        return;
      }
      const snapshot = await getLeenaUserAccountSnapshot(userId);
      if (!snapshot) {
        res.status(404).json({ error: 'Account snapshot not found.' });
        return;
      }
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history: SupportChatMessage[] = rawHistory
        .slice(-12)
        .map((m: Record<string, unknown>) => ({
          role: m?.role === 'assistant' ? 'assistant' : 'user',
          text: String(m?.text ?? '').slice(0, 2000),
          timestamp: typeof m?.timestamp === 'string' ? m.timestamp : new Date().toISOString(),
        }));

      const {
        userId: _uid,
        unlockedCycles: _u,
        lockedCycles: _l,
        totalLevelCommissionUsdt: _t,
        rankConsumedVolumeUsdt: _c,
        freshStrongLegUsdt: _fs,
        freshWeakerLegUsdt: _fw,
        ...accountSnap
      } = snapshot;

      const createdCase = await createSupportCaseRecord({
        userId,
        userUid: snapshot.uid,
        userName: snapshot.fullName,
        userEmail: snapshot.email,
        category: String(req.body?.category ?? 'MEMBER_ESCALATION').toUpperCase(),
        subject: subject.slice(0, 120),
        question,
        transcript: [
          ...history,
          { role: 'user', text: question, timestamp: new Date().toISOString() },
        ],
        accountSnapshot: accountSnap,
      });

      invalidateAdminSnapshotCache('support_case');
      broadcastSupportCaseChange(userId);
      res.json({ caseRecord: createdCase });
    } catch (error) {
      console.error('Manual escalate route error:', error);
      res.status(500).json({ error: 'Unable to create support case.' });
    }
  });

  const handlePublicLuciaChat = async (req: express.Request, res: express.Response) => {
    try {
      const question = String(req.body?.question ?? '').trim();
      const lookupUid = String(req.body?.lookupUid ?? '').trim();
      const contactEmail = String(req.body?.contactEmail ?? '').trim();
      if (!question) {
        res.status(400).json({ error: 'Please enter a message for Lucia.' });
        return;
      }

      const uidLookup = lookupUid ? await getLeenaPublicUidStatus(lookupUid) : null;
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history: SupportChatMessage[] = rawHistory
        .slice(-12)
        .map((m: Record<string, unknown>) => ({
          role: m?.role === 'assistant' ? 'assistant' : 'user',
          text: String(m?.text ?? '').slice(0, 2000),
          timestamp: typeof m?.timestamp === 'string' ? m.timestamp : new Date().toISOString(),
        }));

      const lucia = await askPublicLeenaAssistant({
        question,
        history,
        uidLookup,
      });

      const nowIso = new Date().toISOString();
      let createdCase = null;
      let finalReply = lucia.reply;

      if (lucia.needsEscalation || !lucia.canAnswer) {
        const accountSnap =
          uidLookup?.found && uidLookup.userId
            ? await getLeenaUserAccountSnapshot(uidLookup.userId)
            : null;
        const fallbackSnapshot = accountSnap
          ? {
              uid: accountSnap.uid,
              fullName: accountSnap.fullName,
              email: accountSnap.email,
              kycStatus: accountSnap.kycStatus,
              usdtFree: accountSnap.usdtFree,
              activeCyclesCount: accountSnap.activeCyclesCount,
              settledCyclesCount: accountSnap.settledCyclesCount,
              selfInvestmentUsdt: accountSnap.selfInvestmentUsdt,
              strongLegVolumeUsdt: accountSnap.strongLegVolumeUsdt,
              weakerLegVolumeUsdt: accountSnap.weakerLegVolumeUsdt,
              claimedRankIds: accountSnap.claimedRankIds,
              bep20WalletAddress: accountSnap.bep20WalletAddress,
              selfCryptoWalletAddress: accountSnap.selfCryptoWalletAddress,
              authenticatorEnabled: accountSnap.authenticatorEnabled,
            }
          : {
              uid: uidLookup?.uidEntered || 'PUBLIC-VISITOR',
              fullName: 'Public Visitor',
              email: contactEmail || 'public-visitor@tradeengine.io',
              kycStatus: 'UNVERIFIED' as const,
              usdtFree: 0,
              activeCyclesCount: 0,
              settledCyclesCount: 0,
              selfInvestmentUsdt: 0,
              strongLegVolumeUsdt: 0,
              weakerLegVolumeUsdt: 0,
              claimedRankIds: [],
              bep20WalletAddress: '',
              selfCryptoWalletAddress: '',
              authenticatorEnabled: false,
            };

        createdCase = await createSupportCaseRecord({
          userId: uidLookup?.found && uidLookup.userId ? uidLookup.userId : 'PUBLIC-VISITOR',
          userUid: fallbackSnapshot.uid,
          userName: fallbackSnapshot.fullName,
          userEmail: fallbackSnapshot.email,
          category: lucia.caseCategory,
          subject: lucia.caseSubject,
          question,
          transcript: [
            ...history,
            { role: 'user', text: question, timestamp: nowIso },
            { role: 'assistant', text: lucia.reply, timestamp: nowIso },
          ],
          accountSnapshot: fallbackSnapshot,
        });

        finalReply = `${lucia.reply}\n\nCase Number Assigned: ${createdCase.caseNumber}. Our Super Admin Back Office (${SUPER_ADMIN_UID}) can now inspect this case and resolve your inquiry.`;
        createdCase.transcript[createdCase.transcript.length - 1].text = finalReply;
        createdCase.transcript[createdCase.transcript.length - 1].caseNumber = createdCase.caseNumber;
        invalidateAdminSnapshotCache('support_case');
        broadcastSupportCaseChange(uidLookup?.userId);
      }

      res.json({
        reply: finalReply,
        escalated: Boolean(createdCase),
        caseRecord: createdCase,
        uidStatus: uidLookup,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unable to reach Lucia right now.';
      console.error('Public Lucia chat route error:', error);
      res.status(502).json({ error: msg });
    }
  };

  app.post('/api/chat/public-lucia', aiChatRateLimiter, handlePublicLuciaChat);
  app.post('/api/chat/public-leena', aiChatRateLimiter, handlePublicLuciaChat);

  app.post('/api/chat/public-escalate', aiChatRateLimiter, async (req, res) => {
    try {
      const question = String(req.body?.question ?? '').trim();
      const lookupUid = String(req.body?.lookupUid ?? '').trim();
      const contactEmail = String(req.body?.contactEmail ?? '').trim();
      const subject = String(req.body?.subject ?? 'Public Portal Escalation').trim();
      if (!question) {
        res.status(400).json({ error: 'Please describe your issue to generate a Case Number.' });
        return;
      }
      const uidLookup = lookupUid ? await getLeenaPublicUidStatus(lookupUid) : null;
      const accountSnap =
        uidLookup?.found && uidLookup.userId
          ? await getLeenaUserAccountSnapshot(uidLookup.userId)
          : null;

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history: SupportChatMessage[] = rawHistory
        .slice(-12)
        .map((m: Record<string, unknown>) => ({
          role: m?.role === 'assistant' ? 'assistant' : 'user',
          text: String(m?.text ?? '').slice(0, 2000),
          timestamp: typeof m?.timestamp === 'string' ? m.timestamp : new Date().toISOString(),
        }));

      const fallbackSnapshot = accountSnap
        ? {
            uid: accountSnap.uid,
            fullName: accountSnap.fullName,
            email: accountSnap.email,
            kycStatus: accountSnap.kycStatus,
            usdtFree: accountSnap.usdtFree,
            activeCyclesCount: accountSnap.activeCyclesCount,
            settledCyclesCount: accountSnap.settledCyclesCount,
            selfInvestmentUsdt: accountSnap.selfInvestmentUsdt,
            strongLegVolumeUsdt: accountSnap.strongLegVolumeUsdt,
            weakerLegVolumeUsdt: accountSnap.weakerLegVolumeUsdt,
            claimedRankIds: accountSnap.claimedRankIds,
            bep20WalletAddress: accountSnap.bep20WalletAddress,
            selfCryptoWalletAddress: accountSnap.selfCryptoWalletAddress,
            authenticatorEnabled: accountSnap.authenticatorEnabled,
          }
        : {
            uid: uidLookup?.uidEntered || 'PUBLIC-VISITOR',
            fullName: 'Public Visitor',
            email: contactEmail || 'public-visitor@tradeengine.io',
            kycStatus: 'UNVERIFIED' as const,
            usdtFree: 0,
            activeCyclesCount: 0,
            settledCyclesCount: 0,
            selfInvestmentUsdt: 0,
            strongLegVolumeUsdt: 0,
            weakerLegVolumeUsdt: 0,
            claimedRankIds: [],
            bep20WalletAddress: '',
            selfCryptoWalletAddress: '',
            authenticatorEnabled: false,
          };

      const createdCase = await createSupportCaseRecord({
        userId: uidLookup?.found && uidLookup.userId ? uidLookup.userId : 'PUBLIC-VISITOR',
        userUid: fallbackSnapshot.uid,
        userName: fallbackSnapshot.fullName,
        userEmail: fallbackSnapshot.email,
        category: String(req.body?.category ?? 'PUBLIC_ESCALATION').toUpperCase(),
        subject: subject.slice(0, 120),
        question,
        transcript: [
          ...history,
          { role: 'user', text: question, timestamp: new Date().toISOString() },
        ],
        accountSnapshot: fallbackSnapshot,
      });

      invalidateAdminSnapshotCache('support_case');
      broadcastSupportCaseChange(uidLookup?.userId);
      res.json({ caseRecord: createdCase });
    } catch (error) {
      console.error('Public escalate route error:', error);
      res.status(500).json({ error: 'Unable to create support case.' });
    }
  });

  app.post('/api/admin/cases/resolve', async (req, res) => {
    try {
      const userId = await requireUserId(req, res);
      if (!userId) return;
      const callerState = await getUserStateById(userId);
      if (
        !callerState ||
        (callerState.user.role !== 'SUPER_ADMIN' &&
          callerState.user.tradeEngineUid !== SUPER_ADMIN_UID)
      ) {
        res.status(403).json({ error: 'Super Admin UID authorization required.' });
        return;
      }

      const { caseNumber, status, resolutionNote, rootUid } = req.body ?? {};
      const validStatus: SupportCaseStatus =
        status === 'IN_REVIEW' || status === 'OPEN' ? status : 'RESOLVED';
      const updated = await resolveSupportCase({
        caseNumber: String(caseNumber ?? ''),
        status: validStatus,
        adminResolutionNote: String(resolutionNote ?? ''),
        resolvedByUid: callerState.user.tradeEngineUid,
      });
      if (!updated) {
        res.status(404).json({ error: `Case ${String(caseNumber ?? '')} not found.` });
        return;
      }
      invalidateAdminSnapshotCache('support_case');
      broadcastSupportCaseChange(updated.userId);
      const snapshot = await getAdminBackOfficeSnapshot(userId, rootUid ? String(rootUid) : undefined);
      if ('error' in snapshot) {
        res.status(403).json({ error: snapshot.error });
        return;
      }
      res.json({ caseRecord: updated, snapshot });
    } catch (error) {
      console.error('Admin resolve case route error:', error);
      res.status(500).json({ error: 'Unable to resolve support case.' });
    }
  });

  // --- Vite / Static Frontend Serving ---
  if (!isProduction) {
    let viteMiddlewares: express.RequestHandler | null = null;
    const viteReady = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddlewares = vite.middlewares;
        return vite;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite middleware:', err);
        throw err;
      });

    app.use((req, res, next) => {
      if (viteMiddlewares) {
        viteMiddlewares(req, res, next);
        return;
      }
      viteReady
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const distAssetsDir = path.join(distDir, 'assets');
    const staticCompressedCache = new Map<string, { buf: Buffer; mime: string; encoding: 'br' | 'gzip' }>();
    const indexHtmlPath = path.join(distDir, 'index.html');
    const indexHtmlCache: { raw?: Buffer; br?: Buffer; gzip?: Buffer } = {};
    if (fs.existsSync(indexHtmlPath)) {
      const rawIndex = fs.readFileSync(indexHtmlPath);
      indexHtmlCache.raw = rawIndex;
      indexHtmlCache.br = zlib.brotliCompressSync(rawIndex, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
      });
      indexHtmlCache.gzip = zlib.gzipSync(rawIndex, { level: 6 });
    }

    app.use('/assets', (req, res, next) => {
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      const encoding: 'br' | 'gzip' | null = /\bbr\b/i.test(acceptEncoding)
        ? 'br'
        : /\bgzip\b/i.test(acceptEncoding)
        ? 'gzip'
        : null;
      if (encoding && /\.(js|css|svg|json)$/i.test(req.path)) {
        const baseName = path.basename(req.path);
        const cacheKey = `${encoding}:${baseName}`;
        const cached = staticCompressedCache.get(cacheKey);
        if (cached) {
          res.setHeader('Content-Type', cached.mime);
          res.setHeader('Content-Encoding', cached.encoding);
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.setHeader('Content-Length', String(cached.buf.length));
          res.end(cached.buf);
          return;
        }
        const filePath = path.resolve(distAssetsDir, baseName);
        if (filePath.startsWith(distAssetsDir + path.sep) && fs.existsSync(filePath)) {
          const ext = path.extname(filePath).toLowerCase();
          const mime =
            ext === '.js'
              ? 'application/javascript; charset=utf-8'
              : ext === '.css'
              ? 'text/css; charset=utf-8'
              : ext === '.svg'
              ? 'image/svg+xml'
              : 'application/json; charset=utf-8';
          const rawBuf = fs.readFileSync(filePath);
          const compressed =
            encoding === 'br'
              ? zlib.brotliCompressSync(rawBuf, {
                  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
                })
              : zlib.gzipSync(rawBuf, { level: 6 });
          staticCompressedCache.set(cacheKey, { buf: compressed, mime, encoding });
          res.setHeader('Content-Type', mime);
          res.setHeader('Content-Encoding', encoding);
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.setHeader('Content-Length', String(compressed.length));
          res.end(compressed);
          return;
        }
      }
      next();
    });
    app.use(
      '/assets',
      express.static(distAssetsDir, { maxAge: '1y', immutable: true })
    );
    app.use(express.static(distDir, { maxAge: '1h', index: false }));
    app.get('*', (req, res) => {
      if (indexHtmlCache.raw) {
        const acceptEncoding = String(req.headers['accept-encoding'] || '');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Vary', 'Accept-Encoding');
        if (/\bbr\b/i.test(acceptEncoding) && indexHtmlCache.br) {
          res.setHeader('Content-Encoding', 'br');
          res.setHeader('Content-Length', String(indexHtmlCache.br.length));
          res.end(indexHtmlCache.br);
          return;
        }
        if (/\bgzip\b/i.test(acceptEncoding) && indexHtmlCache.gzip) {
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Length', String(indexHtmlCache.gzip.length));
          res.end(indexHtmlCache.gzip);
          return;
        }
        res.setHeader('Content-Length', String(indexHtmlCache.raw.length));
        res.end(indexHtmlCache.raw);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  // Safe error middleware so malformed payloads or unexpected exceptions never leak stack traces
  app.use(
    (
      err: { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload exceeds size limit.' });
        return;
      }
      if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        res.status(400).json({ error: 'Invalid JSON request payload.' });
        return;
      }
      console.error('Unhandled Express error:', err);
      res.status(500).json({ error: 'Internal server error.' });
    }
  );

  const httpServer = http.createServer(app);
  attachRealtimeHub(httpServer);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Trade Engine terminal server (HTTP + WS) running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Trade Engine server:', err);
  process.exit(1);
});
