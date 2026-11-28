import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminBackOfficeSnapshot,
  AdminLevelRoiPayoutRow,
  AdminReferralEdge,
  AdminReferralNode,
  AdminUserSummary,
  AdminYieldReportRow,
  AiBotCycleScheduleSnapshot,
  ApiKeyRecord,
  BotConfig,
  BscNetworkMode,
  BscTreasuryConfig,
  BscTreasuryLiveBalances,
  BusinessPlanAdminConfig,
  CoachProfile,
  DepositAddressRecord,
  FixedInvestmentOrder,
  FuturesMarginMode,
  FuturesOrderRecord,
  FuturesOrderType,
  FuturesPosition,
  FuturesPositionSide,
  InvestmentControlConfig,
  InvestmentCycleDays,
  KycDetails,
  LevelRoiCommissionRecord,
  MemberReferralLegSummary,
  MemberReferralTreeNode,
  MemberReferralTreeSnapshot,
  NetworkTreeStats,
  OptionContract,
  OptionKind,
  OptionOrderRecord,
  OptionPosition,
  OptionSide,
  OrderRecord,
  OrderSide,
  OrderSource,
  OrderType,
  P2PAd,
  P2PAsset,
  P2PFiat,
  P2POrder,
  P2PPaymentMethod,
  P2PSide,
  RankBonusClaimRecord,
  RankBonusProgressEntry,
  RewardItem,
  SupportCaseAccountSnapshot,
  TimeInForce,
  TradingState,
  UserProfile,
  WalletAsset,
  WalletTransaction,
} from '../src/types/trading.ts';
import {
  FIXED_INVESTMENT_PLANS,
  LEVEL_COMMISSION_RULES,
  RANK_HOT_WALLET_ADDRESS,
  RANK_REWARD_TIERS,
  computeFreshRankLegVolumes,
  computeUnlockedLevels,
  formatCycleDurationLabel,
  getCycleDurationMs,
  getCycleUnlockStatus,
  getHighestPreviousInvestmentUsdt,
  getMinRequiredSmartYieldUsdt,
  getRankPeriodicBonusStatus,
  hasActiveSmartYieldPlan,
  isCycleUnlockedForUser,
  isRankQualified,
} from '../src/data/businessPlan.ts';
import {
  CYCLE_MAX_ROI_CAPS,
  type CycleTradeBlueprint,
  generateAiBotCycleSchedule,
  generateCycleTradeBlueprints,
  getCappedCycleRoiPct,
} from '../src/utils/aiBotYieldEngine.ts';
import { getTicker } from './marketService.ts';
import { isCloudSqlConfigured } from '../src/db/index.ts';
import {
  completePlatformResetInPg,
  deleteAccountFromPg,
  fetchAllAccountsFromPg,
  getOrCreatePersistentSessionSecretInPg,
  getSystemConfigValueInPg,
  resetAccountChildLedgersInPg,
  setSystemConfigValueInPg,
  upsertAccountsToPg,
  type StoredAccountRow,
} from '../src/db/tradeEngineRepo.ts';
import {
  deleteAllSupportCasesInStore,
  deleteSupportCasesByUserInStore,
  listAllSupportCases,
} from '../src/db/supportCasesRepo.ts';
import {
  buildOtpAuthUri,
  generateBase32Secret,
  verifyTotpCode,
} from './totpService.ts';
import {
  BSC_MAINNET_USDT_CONTRACT,
  BSC_TESTNET_USDT_CONTRACT,
  dispatchBep20UsdtPayoutFromHotWallet,
  fetchAddressBep20Balances,
  fetchBscTreasuryLiveBalances,
  getDefaultBscTreasuryConfig,
  getHotWalletSignerInfo,
  isValidEvmAddress,
  normalizeEvmAddress,
  toPublicBscDepositConfig,
  verifyBep20UsdtTransferOnChain,
} from './bscService.ts';

export const SUPER_ADMIN_UID = 'TE-ADMIN-0001';
export const SUPER_ADMIN_EMAIL = 'superadmin@tradeengine.io';
const ENV_SUPER_ADMIN_PASSWORD =
  process.env.SUPER_ADMIN_PASSWORD && process.env.SUPER_ADMIN_PASSWORD.trim().length >= 8
    ? process.env.SUPER_ADMIN_PASSWORD.trim()
    : null;
export const SUPER_ADMIN_PASSWORD = ENV_SUPER_ADMIN_PASSWORD || 'SuperAdmin@2026';

function getConfiguredAdminResetKey(): string | null {
  const raw = process.env.ADMIN_PASSWORD_RESET_KEY?.trim();
  return raw && raw.length >= 8 ? raw : null;
}

export function getSuperAdminPasswordControlStatus(): {
  envPasswordOverrideActive: boolean;
  resetKeyConfigured: boolean;
} {
  return {
    envPasswordOverrideActive: Boolean(ENV_SUPER_ADMIN_PASSWORD),
    resetKeyConfigured: Boolean(getConfiguredAdminResetKey()),
  };
}

function getConfiguredDataResetKey(): string | null {
  const raw = process.env.PLATFORM_DATA_RESET_KEY?.trim();
  return raw && raw.length >= 8 ? raw : null;
}

export function getPlatformDataResetStatus(): {
  resetKeyConfigured: boolean;
  variableName: string;
} {
  return {
    resetKeyConfigured: Boolean(getConfiguredDataResetKey()),
    variableName: 'PLATFORM_DATA_RESET_KEY',
  };
}

function verifyPlatformDataResetKey(
  providedKey: string,
  lockKey: string
): { ok: true } | { error: string } {
  const lockErr = checkTrackerLockout(authFailureTracker, lockKey);
  if (lockErr) return { error: lockErr };

  const configuredKey = getConfiguredDataResetKey();
  if (!configuredKey) {
    return {
      error:
        'PLATFORM_DATA_RESET_KEY is not configured in server Secrets (minimum 8 characters). Add PLATFORM_DATA_RESET_KEY in Secrets first.',
    };
  }
  const cleanProvided = String(providedKey ?? '').trim();
  if (!cleanProvided || cleanProvided.length > 256) {
    recordTrackerFailure(authFailureTracker, lockKey, 5);
    return { error: 'Invalid PLATFORM_DATA_RESET_KEY.' };
  }
  const a = crypto.createHash('sha256').update(cleanProvided).digest();
  const b = crypto.createHash('sha256').update(configuredKey).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    recordTrackerFailure(authFailureTracker, lockKey, 5);
    return { error: 'Invalid PLATFORM_DATA_RESET_KEY.' };
  }
  clearTrackerFailures(authFailureTracker, lockKey);
  return { ok: true };
}

interface InternalKycSecurityState {
  totpSecret?: string;
  totpEnabled?: boolean;
}

type InternalTradingState = TradingState & {
  kycSecurity?: InternalKycSecurityState;
};

interface StoredUserRecord {
  id: string;
  firebaseUid?: string;
  passwordHash: string;
  passwordSalt: string;
  adminVisiblePassword?: string;
  state: TradingState;
}

interface DatabaseSchema {
  usersByEmail: Record<string, StoredUserRecord>;
  emailById: Record<string, string>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'trade_engine_db.json');
const DB_BACKUP_PATH = path.join(DATA_DIR, 'trade_engine_db.backup.json');
const SESSION_SECRET_PATH = path.join(DATA_DIR, '.session_secret');
const BSC_CONFIG_PATH = path.join(DATA_DIR, 'bsc_treasury_config.json');
const BSC_CONFIG_DB_KEY = 'bsc_treasury_config';
const SECURITY_FEATURE_CONFIG_PATH = path.join(DATA_DIR, 'security_feature_config.json');
const GOOGLE_AUTH_CONFIG_DB_KEY = 'google_authenticator_enabled';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let cachedBscTreasuryConfig: BscTreasuryConfig | null = null;
let cachedGoogleAuthenticatorEnabled: boolean | null = null;
let googleAuthConfigLoadedAt = 0;
const inFlightPayoutOrderIds = new Set<string>();
const inFlightLevelPayoutIds = new Set<string>();
const lastFailedLevelPayoutAt = new Map<string, number>();

// Concurrency & anti-abuse security primitives
const inFlightTxHashes = new Set<string>();
const userMutationQueues = new Map<string, Promise<void>>();
const botExecutionCooldowns = new Map<string, number>();
const BOT_EXECUTION_COOLDOWN_MS = 14_000;

async function withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const key = userId || '__global__';
  const prev = userMutationQueues.get(key) || Promise.resolve();
  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = prev.catch(() => undefined).then(() => current);
  userMutationQueues.set(key, chained);
  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    releaseCurrent();
    if (userMutationQueues.get(key) === chained) {
      userMutationQueues.delete(key);
    }
  }
}

interface FailureWindowRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
}

const authFailureTracker = new Map<string, FailureWindowRecord>();
const totpFailureTracker = new Map<string, FailureWindowRecord>();

function checkTrackerLockout(
  tracker: Map<string, FailureWindowRecord>,
  key: string
): string | null {
  const rec = tracker.get(key);
  if (!rec) return null;
  const now = Date.now();
  if (rec.lockedUntil > now) {
    const mins = Math.max(1, Math.ceil((rec.lockedUntil - now) / 60_000));
    return `Too many failed verification attempts. Security lock active for ${mins} minute(s).`;
  }
  if (now - rec.firstAttemptAt > 10 * 60_000) {
    tracker.delete(key);
  }
  return null;
}

function recordTrackerFailure(
  tracker: Map<string, FailureWindowRecord>,
  key: string,
  maxAttempts: number,
  lockDurationMs = 10 * 60_000
): void {
  const now = Date.now();
  const prev = tracker.get(key);
  if (!prev || now - prev.firstAttemptAt > lockDurationMs) {
    tracker.set(key, { count: 1, firstAttemptAt: now, lockedUntil: 0 });
  } else {
    const nextCount = prev.count + 1;
    tracker.set(key, {
      count: nextCount,
      firstAttemptAt: prev.firstAttemptAt,
      lockedUntil: nextCount >= maxAttempts ? now + lockDurationMs : 0,
    });
  }
  if (tracker.size > 4000) {
    for (const [k, v] of tracker.entries()) {
      if (now - v.firstAttemptAt > lockDurationMs && v.lockedUntil <= now) {
        tracker.delete(k);
      }
    }
  }
}

function clearTrackerFailures(tracker: Map<string, FailureWindowRecord>, key: string): void {
  tracker.delete(key);
}

function resolveMemberRealBep20Wallet(state: TradingState): string {
  return (
    normalizeEvmAddress(state.verifiedOriginBep20Wallet) ||
    normalizeEvmAddress(state.kyc?.bep20WalletAddress) ||
    normalizeEvmAddress(state.kyc?.selfCryptoWalletAddress) ||
    ''
  );
}

async function ensureBscTreasuryConfigLoaded(): Promise<BscTreasuryConfig> {
  if (cachedBscTreasuryConfig) return cachedBscTreasuryConfig;
  const fallback = getDefaultBscTreasuryConfig();
  try {
    let rawJson: string | null = null;
    if (isCloudSqlConfigured()) {
      rawJson = await getSystemConfigValueInPg(BSC_CONFIG_DB_KEY);
    } else if (fs.existsSync(BSC_CONFIG_PATH)) {
      rawJson = fs.readFileSync(BSC_CONFIG_PATH, 'utf8');
    }
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as Partial<BscTreasuryConfig>;
      const network: BscNetworkMode =
        parsed.network === 'BSC_TESTNET' ? 'BSC_TESTNET' : 'BSC_MAINNET';
      const signer = getHotWalletSignerInfo();
      const parsedCompanyAddr = normalizeEvmAddress(parsed.companyDepositAddress);
      const companyDepositAddress = parsedCompanyAddr || fallback.companyDepositAddress;
      const enabled = parsedCompanyAddr
        ? typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : true
        : fallback.enabled;
      cachedBscTreasuryConfig = {
        ...fallback,
        ...parsed,
        enabled,
        network,
        usdtContractAddress:
          normalizeEvmAddress(parsed.usdtContractAddress) ||
          (network === 'BSC_TESTNET' ? BSC_TESTNET_USDT_CONTRACT : BSC_MAINNET_USDT_CONTRACT),
        companyDepositAddress,
        hotWalletAddress:
          normalizeEvmAddress(parsed.hotWalletAddress) ||
          signer.signerAddress ||
          fallback.hotWalletAddress,
        minConfirmations: Math.max(1, Math.min(30, Number(parsed.minConfirmations) || 3)),
        usdtDecimals: Number(parsed.usdtDecimals) || 18,
      };
      return cachedBscTreasuryConfig;
    }
  } catch (err) {
    console.error('Failed to load BSC treasury config, using defaults:', err);
  }
  cachedBscTreasuryConfig = fallback;
  return cachedBscTreasuryConfig;
}

async function saveBscTreasuryConfig(config: BscTreasuryConfig): Promise<void> {
  cachedBscTreasuryConfig = config;
  const serialized = JSON.stringify(config);
  if (isCloudSqlConfigured()) {
    await setSystemConfigValueInPg(BSC_CONFIG_DB_KEY, serialized);
  } else {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(BSC_CONFIG_PATH, serialized, 'utf8');
  }
  invalidateAdminSnapshotCache('bsc_treasury_config');
}

function getCurrentBscTreasuryConfigSync(): BscTreasuryConfig {
  return cachedBscTreasuryConfig || getDefaultBscTreasuryConfig();
}

async function ensureGoogleAuthenticatorConfigLoaded(forceRefresh = false): Promise<boolean> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedGoogleAuthenticatorEnabled !== null &&
    now - googleAuthConfigLoadedAt < 60_000
  ) {
    return cachedGoogleAuthenticatorEnabled;
  }
  try {
    let rawJson: string | null = null;
    if (isCloudSqlConfigured()) {
      rawJson = await getSystemConfigValueInPg(GOOGLE_AUTH_CONFIG_DB_KEY);
    } else if (fs.existsSync(SECURITY_FEATURE_CONFIG_PATH)) {
      rawJson = fs.readFileSync(SECURITY_FEATURE_CONFIG_PATH, 'utf8');
    }
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as { googleAuthenticatorEnabled?: unknown };
      cachedGoogleAuthenticatorEnabled = parsed?.googleAuthenticatorEnabled === true;
      googleAuthConfigLoadedAt = now;
      return cachedGoogleAuthenticatorEnabled;
    }
  } catch (err) {
    console.error('Failed to load Google Authenticator feature config, defaulting to disabled:', err);
  }
  cachedGoogleAuthenticatorEnabled = false;
  googleAuthConfigLoadedAt = now;
  return false;
}

async function saveGoogleAuthenticatorConfig(
  enabled: boolean,
  updatedByUid: string
): Promise<boolean> {
  const nextEnabled = Boolean(enabled);
  const serialized = JSON.stringify({
    googleAuthenticatorEnabled: nextEnabled,
    updatedAt: new Date().toISOString(),
    updatedByUid,
  });
  if (isCloudSqlConfigured()) {
    await setSystemConfigValueInPg(GOOGLE_AUTH_CONFIG_DB_KEY, serialized);
  } else {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SECURITY_FEATURE_CONFIG_PATH, serialized, 'utf8');
  }
  cachedGoogleAuthenticatorEnabled = nextEnabled;
  googleAuthConfigLoadedAt = Date.now();
  return nextEnabled;
}

function getCurrentGoogleAuthenticatorEnabledSync(): boolean {
  return cachedGoogleAuthenticatorEnabled === true;
}

function loadOrGenerateLocalSessionSecret(): string {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 64) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(64).toString('hex');
    fs.writeFileSync(SESSION_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(64).toString('hex');
  }
}

let cachedSessionSecret: string | null = null;
async function getSessionSecret(): Promise<string> {
  if (cachedSessionSecret) return cachedSessionSecret;
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 32) {
    cachedSessionSecret = process.env.SESSION_SECRET.trim();
    return cachedSessionSecret;
  }
  if (isCloudSqlConfigured()) {
    cachedSessionSecret = await getOrCreatePersistentSessionSecretInPg();
    return cachedSessionSecret;
  }
  cachedSessionSecret = loadOrGenerateLocalSessionSecret();
  return cachedSessionSecret;
}

const revokedSessionJtis = new Map<string, number>();

export const PLATFORM_COACHES: CoachProfile[] = [
  {
    id: 'coach-1',
    name: 'Elena Vance',
    handle: '@elena_quant',
    specialty: 'Multi-Pair Spot Momentum & Volatility Capture',
    roi30dPct: 48.6,
    winRatePct: 86.4,
    followers: 14820,
    aumUsd: 6420000,
    minCopyUsd: 100,
    bio: 'Former quantitative desk lead specializing in high-liquidity BTC, ETH, SOL, and XRP rotation.',
  },
  {
    id: 'coach-2',
    name: 'Marcus Chen',
    handle: '@chen_macro',
    specialty: 'Layer-1 Breakout & Mean Reversion',
    roi30dPct: 37.2,
    winRatePct: 84.1,
    followers: 9640,
    aumUsd: 4180000,
    minCopyUsd: 250,
    bio: 'Systematic spot trader enforcing strict 20-25% stop-loss circuit rules and multi-pair dispersion.',
  },
  {
    id: 'coach-3',
    name: 'Aria Patel',
    handle: '@aria_arb',
    specialty: 'AI Grid & DeFi Liquidity Spreads',
    roi30dPct: 31.9,
    winRatePct: 89.2,
    followers: 11210,
    aumUsd: 5290000,
    minCopyUsd: 100,
    bio: 'Automated basket rebalancing across LINK, AVAX, SUI, NEAR, and ARB with low drawdown.',
  },
  {
    id: 'coach-4',
    name: 'Viktor Soloviev',
    handle: '@viktor_delta',
    specialty: 'Institutional Order Flow & Scalping',
    roi30dPct: 42.1,
    winRatePct: 82.8,
    followers: 7390,
    aumUsd: 3850000,
    minCopyUsd: 500,
    bio: 'Order-book imbalance execution across top 20 USDT spot pairs.',
  },
];

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!password || typeof password !== 'string' || password.length > 128) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hash, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export async function createSessionToken(userId: string, passwordHash?: string): Promise<string> {
  let pvh = passwordHash ? passwordHash.slice(0, 16) : '';
  if (!pvh) {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    const rec = email ? db.usersByEmail[email] : undefined;
    pvh = rec ? rec.passwordHash.slice(0, 16) : '';
  }
  const secret = await getSessionSecret();
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      iat: now,
      exp: now + SESSION_TTL_MS,
      jti: crypto.randomBytes(12).toString('hex'),
      pvh,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function revokeSessionToken(token: string | undefined): void {
  if (!token || !token.includes('.')) return;
  const parts = token.split('.');
  if (parts.length !== 2) return;
  try {
    const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      jti?: string;
      exp?: number;
    };
    if (parsed.jti) {
      revokedSessionJtis.set(parsed.jti, parsed.exp || Date.now() + SESSION_TTL_MS);
    }
    if (revokedSessionJtis.size > 5000) {
      const now = Date.now();
      for (const [k, expMs] of revokedSessionJtis.entries()) {
        if (expMs <= now) revokedSessionJtis.delete(k);
      }
    }
  } catch {
    // Ignore malformed token
  }
}

export async function verifySessionToken(token: string | undefined): Promise<string | null> {
  if (!token || typeof token !== 'string' || token.length > 1024 || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const secret = await getSessionSecret();
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
      jti?: string;
      pvh?: string;
    };
    if (!parsed.uid || typeof parsed.uid !== 'string') return null;
    if (!parsed.exp || !Number.isFinite(parsed.exp) || Date.now() > parsed.exp) {
      return null;
    }
    if (parsed.jti && revokedSessionJtis.has(parsed.jti)) {
      return null;
    }
    let db = await ensureDbLoaded();
    let email = db.emailById[parsed.uid];
    let rec = email ? db.usersByEmail[email] : undefined;
    if (!rec && isCloudSqlConfigured()) {
      db = await ensureDbLoaded(true);
      email = db.emailById[parsed.uid];
      rec = email ? db.usersByEmail[email] : undefined;
    }
    if (!rec) return null;
    const expectedPvh = rec.passwordHash.slice(0, 16);
    if (!parsed.pvh || parsed.pvh !== expectedPvh) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

function generateOrderNumber(prefix = 'ORD'): string {
  return `${prefix}-${crypto.randomInt(10000000, 100000000)}`;
}

function deterministicHash(seed: string, length: number, alphabet: string): string {
  const digest = crypto.createHash('sha256').update(seed).digest();
  let out = '';
  for (let i = 0; i < length; i++) {
    const byte = digest[i % digest.length] ^ ((i * 31) & 0xff);
    out += alphabet[byte % alphabet.length];
  }
  return out;
}

export function buildUserDepositAddresses(userId: string): DepositAddressRecord[] {
  const hex = '0123456789abcdef';
  const base58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const bech32 = '023456789acdefghjklmnpqrstuvwxyz';

  const evmAddr = `0x${deterministicHash(`${userId}:evm`, 40, hex)}`;
  const tronAddr = `T${deterministicHash(`${userId}:tron`, 33, base58)}`;
  const solAddr = deterministicHash(`${userId}:sol`, 44, base58);
  const btcAddr = `bc1q${deterministicHash(`${userId}:btc`, 38, bech32)}`;

  return [
    {
      asset: 'USDT',
      network: 'TRC20',
      networkLabel: 'Tron (TRC20)',
      address: tronAddr,
      minDeposit: 10,
      confirmations: 1,
      estArrival: '~1 min',
    },
    {
      asset: 'USDT',
      network: 'ERC20',
      networkLabel: 'Ethereum (ERC20)',
      address: evmAddr,
      minDeposit: 10,
      confirmations: 12,
      estArrival: '~3 mins',
    },
    {
      asset: 'USDT',
      network: 'BEP20',
      networkLabel: 'BNB Smart Chain (BEP20)',
      address: evmAddr,
      minDeposit: 5,
      confirmations: 15,
      estArrival: '~1 min',
    },
    {
      asset: 'USDT',
      network: 'SOL',
      networkLabel: 'Solana (SPL)',
      address: solAddr,
      minDeposit: 5,
      confirmations: 32,
      estArrival: '~30 secs',
    },
    {
      asset: 'USDC',
      network: 'ERC20',
      networkLabel: 'Ethereum (ERC20)',
      address: evmAddr,
      minDeposit: 10,
      confirmations: 12,
      estArrival: '~3 mins',
    },
    {
      asset: 'USDC',
      network: 'SOL',
      networkLabel: 'Solana (SPL)',
      address: solAddr,
      minDeposit: 5,
      confirmations: 32,
      estArrival: '~30 secs',
    },
    {
      asset: 'USDC',
      network: 'BASE',
      networkLabel: 'Base Network',
      address: evmAddr,
      minDeposit: 5,
      confirmations: 10,
      estArrival: '~1 min',
    },
    {
      asset: 'BTC',
      network: 'BTC',
      networkLabel: 'Bitcoin (Native SegWit)',
      address: btcAddr,
      minDeposit: 0.0002,
      confirmations: 2,
      estArrival: '~20 mins',
    },
    {
      asset: 'BTC',
      network: 'BEP20',
      networkLabel: 'BNB Smart Chain (BTCB)',
      address: evmAddr,
      minDeposit: 0.0001,
      confirmations: 15,
      estArrival: '~2 mins',
    },
    {
      asset: 'ETH',
      network: 'ERC20',
      networkLabel: 'Ethereum (ERC20)',
      address: evmAddr,
      minDeposit: 0.005,
      confirmations: 12,
      estArrival: '~3 mins',
    },
    {
      asset: 'ETH',
      network: 'ARBITRUM',
      networkLabel: 'Arbitrum One',
      address: evmAddr,
      minDeposit: 0.002,
      confirmations: 20,
      estArrival: '~1 min',
    },
    {
      asset: 'ETH',
      network: 'OPTIMISM',
      networkLabel: 'Optimism',
      address: evmAddr,
      minDeposit: 0.002,
      confirmations: 20,
      estArrival: '~1 min',
    },
  ];
}

function buildSeededP2PAds(): P2PAd[] {
  const btc = getTicker('BTCUSDT')?.price || 91420;
  const eth = getTicker('ETHUSDT')?.price || 3184;
  return [
    {
      id: 'p2p-ad-1',
      merchantName: 'AlphaDesk Liquidity',
      merchantUid: 'TE-90214811',
      verified: true,
      completionRatePct: 99.6,
      completedOrders: 4820,
      side: 'SELL',
      asset: 'USDT',
      fiat: 'USD',
      pricePerUnit: 1.001,
      availableCrypto: 84500,
      minFiat: 100,
      maxFiat: 25000,
      paymentMethods: ['Bank Wire', 'Zelle', 'Wise'],
      paymentWindowMin: 15,
      terms: 'Instant escrow release upon wire/Zelle confirmation. No third-party accounts.',
    },
    {
      id: 'p2p-ad-2',
      merchantName: 'Meridian OTC',
      merchantUid: 'TE-77419023',
      verified: true,
      completionRatePct: 98.9,
      completedOrders: 2910,
      side: 'SELL',
      asset: 'USDT',
      fiat: 'USD',
      pricePerUnit: 1.004,
      availableCrypto: 42000,
      minFiat: 50,
      maxFiat: 10000,
      paymentMethods: ['PayPal', 'Revolut', 'Wise'],
      paymentWindowMin: 15,
      terms: 'PayPal Friends & Family or Wise instant transfer accepted.',
    },
    {
      id: 'p2p-ad-3',
      merchantName: 'EuroBridge Exchange',
      merchantUid: 'TE-64120987',
      verified: true,
      completionRatePct: 99.3,
      completedOrders: 3420,
      side: 'SELL',
      asset: 'USDT',
      fiat: 'EUR',
      pricePerUnit: 0.928,
      availableCrypto: 65000,
      minFiat: 100,
      maxFiat: 20000,
      paymentMethods: ['SEPA', 'Revolut', 'Wise'],
      paymentWindowMin: 20,
      terms: 'SEPA Instant supported 24/7. Include Trade Engine reference.',
    },
    {
      id: 'p2p-ad-4',
      merchantName: 'Apex Crypto Desk',
      merchantUid: 'TE-55182904',
      verified: true,
      completionRatePct: 99.1,
      completedOrders: 1890,
      side: 'BUY',
      asset: 'USDT',
      fiat: 'USD',
      pricePerUnit: 0.998,
      availableCrypto: 120000,
      minFiat: 100,
      maxFiat: 50000,
      paymentMethods: ['Bank Wire', 'PayPal', 'Wise', 'Zelle'],
      paymentWindowMin: 15,
      terms: 'Fast fiat payout via Bank Wire, PayPal, or Wise once USDT is escrowed.',
    },
    {
      id: 'p2p-ad-5',
      merchantName: 'CirclePrime OTC',
      merchantUid: 'TE-44109283',
      verified: true,
      completionRatePct: 99.4,
      completedOrders: 1650,
      side: 'SELL',
      asset: 'USDC',
      fiat: 'USD',
      pricePerUnit: 1.001,
      availableCrypto: 50000,
      minFiat: 100,
      maxFiat: 15000,
      paymentMethods: ['Bank Wire', 'Wise', 'PayPal'],
      paymentWindowMin: 15,
      terms: 'Zero-fee USDC escrow settlement.',
    },
    {
      id: 'p2p-ad-6',
      merchantName: 'NordicCoin Vault',
      merchantUid: 'TE-31849201',
      verified: true,
      completionRatePct: 98.7,
      completedOrders: 1120,
      side: 'SELL',
      asset: 'BTC',
      fiat: 'USD',
      pricePerUnit: Number((btc * 1.002).toFixed(2)),
      availableCrypto: 2.45,
      minFiat: 250,
      maxFiat: 50000,
      paymentMethods: ['Bank Wire', 'Wise'],
      paymentWindowMin: 30,
      terms: 'Institutional BTC spot block settlement.',
    },
    {
      id: 'p2p-ad-7',
      merchantName: 'EtherFlow Desk',
      merchantUid: 'TE-22841905',
      verified: true,
      completionRatePct: 99.0,
      completedOrders: 940,
      side: 'SELL',
      asset: 'ETH',
      fiat: 'USD',
      pricePerUnit: Number((eth * 1.002).toFixed(2)),
      availableCrypto: 34.0,
      minFiat: 150,
      maxFiat: 25000,
      paymentMethods: ['Bank Wire', 'PayPal', 'Revolut'],
      paymentWindowMin: 20,
      terms: 'Direct ETH escrow release after confirmation.',
    },
    {
      id: 'p2p-ad-8',
      merchantName: 'GlobalSettlement Hub',
      merchantUid: 'TE-19204811',
      verified: true,
      completionRatePct: 98.5,
      completedOrders: 2210,
      side: 'BUY',
      asset: 'BTC',
      fiat: 'USD',
      pricePerUnit: Number((btc * 0.997).toFixed(2)),
      availableCrypto: 5.0,
      minFiat: 500,
      maxFiat: 100000,
      paymentMethods: ['Bank Wire', 'PayPal', 'Wise'],
      paymentWindowMin: 30,
      terms: 'Instant USD wire or PayPal payout for BTC.',
    },
  ];
}


function createInitialUserState(user: UserProfile): TradingState {
  const wallets: WalletAsset[] = [
    { asset: 'USDT', name: 'Tether USD', free: 0.0, locked: 0, avgBuyPrice: 1.0 },
    { asset: 'USDC', name: 'USD Coin', free: 0.0, locked: 0, avgBuyPrice: 1.0 },
    { asset: 'BTC', name: 'Bitcoin', free: 0.0, locked: 0, avgBuyPrice: 0.0 },
    { asset: 'ETH', name: 'Ethereum', free: 0.0, locked: 0, avgBuyPrice: 0.0 },
    { asset: 'SOL', name: 'Solana', free: 0.0, locked: 0, avgBuyPrice: 0.0 },
    { asset: 'XRP', name: 'Ripple XRP', free: 0.0, locked: 0, avgBuyPrice: 0.0 },
    { asset: 'BNB', name: 'BNB', free: 0.0, locked: 0, avgBuyPrice: 0.0 },
    { asset: 'AVAX', name: 'Avalanche', free: 0.0, locked: 0, avgBuyPrice: 0.0 },
    { asset: 'LINK', name: 'Chainlink', free: 0.0, locked: 0, avgBuyPrice: 0.0 },
  ];

  const botConfig: BotConfig = {
    enabled: false,
    strategy: 'Adaptive AI Momentum',
    allocationPerTradeUsd: 100,
    maxConcurrentPairs: 10,
    riskMode: 'Balanced',
    activePairs: [
      'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'BNBUSDT',
      'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'ADAUSDT', 'SUIUSDT',
      'DOTUSDT', 'NEARUSDT', 'ARBUSDT', 'INJUSDT', 'LTCUSDT',
    ],
    tradeCycleCount: 0,
    lastExecutionAt: null,
  };

  const investmentControl: InvestmentControlConfig = {
    dailyLossLimitUsd: 500,
    maxSingleOrderUsd: 5000,
    maxPortfolioExposurePct: 75,
    autoStopLossPct: 25,
    autoTakeProfitPct: 18,
    circuitBreakerEnabled: true,
    confirmLargeOrders: false,
  };

  const kyc: KycDetails = {
    status: user.kycStatus,
    tier: user.kycTier,
    country: 'United States',
    documentType: 'Passport',
    documentLast4: '',
    submittedAt: user.kycStatus === 'VERIFIED' ? user.createdAt : null,
  };

  const rewards: RewardItem[] = [
    {
      id: 'rew-1',
      title: 'Trade Engine Welcome Bonus',
      description: 'Claim 50.00 USDT bonus after completing at least 100.00 USDT in verified BEP20 deposits.',
      rewardUsd: 50,
      type: 'Welcome Bonus',
      requirement: 'Verified BEP20 Deposit (>= 100 USDT)',
      claimed: false,
    },
    {
      id: 'rew-2',
      title: 'Spot Fee Cashback Voucher',
      description: '100% maker/taker fee rebate credit worth 25.00 USDT (requires verified USDT deposit).',
      rewardUsd: 25,
      type: 'Fee Rebate',
      requirement: 'Verified Deposit + 5+ Spot/AI Orders',
      claimed: false,
    },
    {
      id: 'rew-3',
      title: 'Multi-Pair AI Bot Milestone',
      description: '75.00 USDT reward for running automated AI trading across 5+ pairs on deposited capital.',
      rewardUsd: 75,
      type: 'USDT Voucher',
      requirement: 'Verified Deposit + Active Multi-Pair AI Bot',
      claimed: false,
    },
  ];

  const depositAddresses = buildUserDepositAddresses(user.id);

  const defaultAdminConfig: BusinessPlanAdminConfig = {
    adminDeductionEnabled: true,
    adminDeductionPct: 10,
    equalOrHigherMatching: true,
    minSelfInvestmentForRankUsdt: 200,
    silverRankAdminOptionEnabled: true,
    silverInstantUsdt: 100,
    silverWeeklyUsdt: 25,
    silverWeeks: 10,
    planUpdatedAt: new Date().toISOString(),
  };

  const defaultNetworkStats: NetworkTreeStats = {
    directReferrals: 0,
    selfInvestmentUsdt: 0,
    strongLegVolumeUsdt: 0,
    weakerLegVolumeUsdt: 0,
    strongLegAchievers: { ruby: 0, emerald: 0, sapphire: 0, titanium: 0, crown: 0 },
    weakerLegAchievers: { ruby: 0, emerald: 0, sapphire: 0, titanium: 0, crown: 0 },
    claimedRankIds: [],
    totalRankRewardsUsdt: 0,
    totalLevelCommissionUsdt: 0,
  };

  return {
    user,
    wallets,
    orders: [],
    botConfig,
    investmentControl,
    kyc,
    apiKeys: [],
    rewards,
    followedCoachIds: [],
    joinedPricePool: false,
    referralEarningsUsd: 0,
    invitedCount: 0,
    futuresMarginMode: 'CROSS',
    futuresLeverageBySymbol: { BTCUSDT: 10, ETHUSDT: 10, SOLUSDT: 10 },
    futuresPositions: [],
    futuresOrders: [],
    optionPositions: [],
    optionOrders: [],
    p2pAds: buildSeededP2PAds(),
    p2pOrders: [],
    depositAddresses,
    walletTransactions: [],
    fixedInvestments: [],
    levelCommissions: [],
    businessPlanAdmin: defaultAdminConfig,
    networkStats: defaultNetworkStats,
  };
}

function roundLivePrice(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (price >= 1000) return Number(price.toFixed(2));
  if (price >= 1) return Number(price.toFixed(4));
  if (price >= 0.01) return Number(price.toFixed(5));
  return Number(price.toFixed(8));
}

export function isUserAccountBlocked(state: TradingState | null | undefined): boolean {
  if (!state?.user) return false;
  if (state.user.role === 'SUPER_ADMIN' || state.user.tradeEngineUid === SUPER_ADMIN_UID) {
    return false;
  }
  return Boolean(state.user.isBlocked);
}

export function getAccountBlockedMessage(state?: TradingState | null): string {
  const reason = state?.user?.blockedReason?.trim();
  const base =
    'Your Trade Engine account is currently BLOCKED by Super Admin. All transactions, deposits, withdrawals, trading, and Wealth Plan auto-withdrawals are suspended.';
  return reason ? `${base} Reason: ${reason}` : base;
}

export async function getUserBlockedError(userId: string): Promise<string | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email || !db.usersByEmail[email]) return null;
  const state = hydrateUserState(db.usersByEmail[email].state);
  return isUserAccountBlocked(state) ? getAccountBlockedMessage(state) : null;
}

function hydrateUserState(state: TradingState): TradingState {
  if (!state.user.role) {
    state.user.role = state.user.tradeEngineUid === SUPER_ADMIN_UID ? 'SUPER_ADMIN' : 'USER';
  }
  if (state.user.role === 'SUPER_ADMIN' || state.user.tradeEngineUid === SUPER_ADMIN_UID) {
    state.user.isBlocked = false;
    state.user.blockedAt = null;
    state.user.blockedReason = null;
  } else if (typeof state.user.isBlocked !== 'boolean') {
    state.user.isBlocked = false;
  }
  if (!state.wallets.some((w) => w.asset === 'USDC')) {
    state.wallets.splice(1, 0, {
      asset: 'USDC',
      name: 'USD Coin',
      free: 0.0,
      locked: 0,
      avgBuyPrice: 1.0,
    });
  }
  if (!state.futuresMarginMode) state.futuresMarginMode = 'CROSS';
  if (!state.futuresLeverageBySymbol) state.futuresLeverageBySymbol = { BTCUSDT: 10, ETHUSDT: 10, SOLUSDT: 10 };
  if (!Array.isArray(state.futuresPositions)) state.futuresPositions = [];
  if (!Array.isArray(state.futuresOrders)) state.futuresOrders = [];
  if (!Array.isArray(state.optionPositions)) state.optionPositions = [];
  if (!Array.isArray(state.optionOrders)) state.optionOrders = [];
  if (!Array.isArray(state.p2pAds) || state.p2pAds.length === 0) state.p2pAds = buildSeededP2PAds();
  if (!Array.isArray(state.p2pOrders)) state.p2pOrders = [];
  if (!Array.isArray(state.depositAddresses) || state.depositAddresses.length === 0) {
    state.depositAddresses = buildUserDepositAddresses(state.user.id);
  }
  const bscConfig = getCurrentBscTreasuryConfigSync();
  const publicBsc = toPublicBscDepositConfig(bscConfig);
  state.bscDepositConfig = publicBsc;
  if (publicBsc.enabled && publicBsc.companyDepositAddress) {
    const bepIdx = state.depositAddresses.findIndex(
      (d) => d.asset === 'USDT' && d.network === 'BEP20'
    );
    const liveBepRecord: DepositAddressRecord = {
      asset: 'USDT',
      network: 'BEP20',
      networkLabel:
        publicBsc.network === 'BSC_TESTNET'
          ? 'BNB Smart Chain Testnet (BEP20 · Live)'
          : 'BNB Smart Chain (BEP20 · Real Treasury)',
      address: publicBsc.companyDepositAddress,
      minDeposit: 5,
      confirmations: publicBsc.minConfirmations,
      estArrival: '~15–45 secs',
    };
    if (bepIdx >= 0) {
      state.depositAddresses[bepIdx] = liveBepRecord;
    } else {
      state.depositAddresses.unshift(liveBepRecord);
    }
  }
  if (!Array.isArray(state.walletTransactions)) state.walletTransactions = [];
  if (!Array.isArray(state.orders)) state.orders = [];
  if (!Array.isArray(state.levelCommissions)) state.levelCommissions = [];

  // Reconcile & strip any legacy unbacked REFERRAL_PROMO (+10 USDT signup bonus) digital credits
  const promoTxs = state.walletTransactions.filter((tx) => tx.gateway === 'REFERRAL_PROMO');
  if (promoTxs.length > 0) {
    const promoTotal = Number(
      promoTxs
        .filter((tx) => tx.status === 'COMPLETED')
        .reduce((sum, tx) => sum + (Number(tx.netAmount ?? tx.amount) || 0), 0)
        .toFixed(4)
    );
    state.walletTransactions = state.walletTransactions.filter(
      (tx) => tx.gateway !== 'REFERRAL_PROMO'
    );
    if (promoTotal > 0) {
      const usdt = state.wallets.find((w) => w.asset === 'USDT');
      if (usdt) {
        usdt.free = Math.max(0, Number((usdt.free - promoTotal).toFixed(4)));
      }
      state.referralEarningsUsd = Math.max(
        0,
        Number(((state.referralEarningsUsd || 0) - promoTotal).toFixed(2))
      );
    }
  }

  // Reconcile unbacked REWARD_HUB digital credits if user has zero real USDT deposits
  const totalRealDepositedUsdt = state.walletTransactions
    .filter(
      (tx) =>
        tx.action === 'DEPOSIT' &&
        tx.asset === 'USDT' &&
        tx.status === 'COMPLETED' &&
        (tx.gateway === 'USDT_BEP20_ONCHAIN' ||
          tx.gateway === 'ONCHAIN_BEP20_YIELD_INVESTMENT' ||
          tx.gateway === 'SUPER_ADMIN_BACKOFFICE' ||
          Boolean(tx.onChainVerified))
    )
    .reduce((sum, tx) => sum + (Number(tx.netAmount ?? tx.amount) || 0), 0);

  if (totalRealDepositedUsdt <= 0) {
    const unbackedRewardTxs = state.walletTransactions.filter(
      (tx) => tx.gateway === 'REWARD_HUB'
    );
    if (unbackedRewardTxs.length > 0) {
      const rewardTotal = Number(
        unbackedRewardTxs
          .filter((tx) => tx.status === 'COMPLETED')
          .reduce((sum, tx) => sum + (Number(tx.netAmount ?? tx.amount) || 0), 0)
          .toFixed(4)
      );
      state.walletTransactions = state.walletTransactions.filter(
        (tx) => tx.gateway !== 'REWARD_HUB'
      );
      if (rewardTotal > 0) {
        const usdt = state.wallets.find((w) => w.asset === 'USDT');
        if (usdt) {
          usdt.free = Math.max(0, Number((usdt.free - rewardTotal).toFixed(4)));
        }
      }
      for (const r of state.rewards || []) {
        r.claimed = false;
      }
    }
  }

  if (Array.isArray(state.rewards)) {
    const rew1 = state.rewards.find((r) => r.id === 'rew-1');
    if (rew1 && !rew1.claimed && rew1.requirement === 'Account Registered') {
      rew1.requirement = 'Verified BEP20 Deposit (>= 100 USDT)';
      rew1.description =
        'Claim 50.00 USDT bonus after completing at least 100.00 USDT in verified BEP20 deposits.';
    }
  }

  if (!state.businessPlanAdmin) {
    state.businessPlanAdmin = {
      adminDeductionEnabled: true,
      adminDeductionPct: 10,
      equalOrHigherMatching: true,
      minSelfInvestmentForRankUsdt: 200,
      silverRankAdminOptionEnabled: true,
      silverInstantUsdt: 100,
      silverWeeklyUsdt: 25,
      silverWeeks: 10,
      planUpdatedAt: new Date().toISOString(),
    };
  }
  if (!state.networkStats) {
    state.networkStats = {
      directReferrals: 0,
      selfInvestmentUsdt: 0,
      strongLegVolumeUsdt: 0,
      weakerLegVolumeUsdt: 0,
      strongLegAchievers: { ruby: 0, emerald: 0, sapphire: 0, titanium: 0, crown: 0 },
      weakerLegAchievers: { ruby: 0, emerald: 0, sapphire: 0, titanium: 0, crown: 0 },
      claimedRankIds: [],
      totalRankRewardsUsdt: 0,
      totalLevelCommissionUsdt: 0,
      rankConsumedVolumeUsdt: 0,
      withdrawnPrincipalUsdt: 0,
      settledWithdrawablePoolUsdt: 0,
    };
  } else {
    if (typeof state.networkStats.rankConsumedVolumeUsdt !== 'number') {
      let seededConsumed = 0;
      for (const tier of RANK_REWARD_TIERS) {
        if (
          tier.requirementType === 'VOLUME' &&
          state.networkStats.claimedRankIds?.includes(tier.id)
        ) {
          seededConsumed += tier.requiredVolumeUsdt || 0;
        }
      }
      state.networkStats.rankConsumedVolumeUsdt = seededConsumed;
    }
    if (typeof state.networkStats.withdrawnPrincipalUsdt !== 'number') {
      state.networkStats.withdrawnPrincipalUsdt = 0;
    }
    if (typeof state.networkStats.settledWithdrawablePoolUsdt !== 'number') {
      state.networkStats.settledWithdrawablePoolUsdt = 0;
    }
    if (!state.networkStats.rankBonusProgress || typeof state.networkStats.rankBonusProgress !== 'object') {
      state.networkStats.rankBonusProgress = {};
    }
    if (!Array.isArray(state.networkStats.rankBonusClaims)) {
      state.networkStats.rankBonusClaims = [];
    }
  }
  const internalState = state as InternalTradingState;
  if (!state.kyc.selfCryptoNetwork) {
    state.kyc.selfCryptoNetwork = 'BEP20';
  }
  state.kyc.authenticatorEnabled = Boolean(
    internalState.kycSecurity?.totpEnabled && internalState.kycSecurity?.totpSecret
  );
  state.googleAuthenticatorEnabled = getCurrentGoogleAuthenticatorEnabledSync();
  if (!Array.isArray(state.fixedInvestments)) {
    state.fixedInvestments = [];
  }

  let migrated = false;
  for (const ord of state.orders) {
    if (typeof ord.tradingFeeUsd !== 'number' || typeof ord.platformFeeUsd !== 'number') {
      const totalFee = Number(ord.feeUsd) || 0;
      ord.tradingFeeUsd = Number((totalFee * 0.6).toFixed(4));
      ord.platformFeeUsd = Number(Math.max(0, totalFee - ord.tradingFeeUsd).toFixed(4));
      migrated = true;
    }
    if (typeof ord.buyPrice !== 'number' || typeof ord.sellPrice !== 'number') {
      const baseP = ord.avgPrice || ord.limitPrice || 0;
      if (ord.filledQty > 0 && baseP > 0) {
        const priceDelta = ord.grossProfitUsd / ord.filledQty;
        ord.buyPrice = roundLivePrice(baseP);
        ord.sellPrice = roundLivePrice(Math.max(0.00000001, baseP + priceDelta));
      } else {
        ord.buyPrice = roundLivePrice(baseP);
        ord.sellPrice = roundLivePrice(baseP);
      }
      migrated = true;
    }
  }

  // Normalize active 56-day Smart Yield Returns entries (settlement runs via autoSettleMaturedCycles)
  for (const inv of state.fixedInvestments) {
    if (!inv.token) {
      inv.token = 'USDT';
      migrated = true;
    }
    if (inv.status === 'ACTIVE' && inv.cycleDays === 56 && inv.roiPct === 56) {
      const grossProfit = Number(((inv.principalUsdt * 54) / 100).toFixed(2));
      const grossTotal = Number((inv.principalUsdt + grossProfit).toFixed(2));
      const feeUsdt = Number(((grossProfit * (inv.adminFeePct || 0)) / 100).toFixed(2));
      inv.roiPct = 54;
      inv.grossReturnUsdt = grossTotal;
      inv.netReturnUsdt = Number((grossTotal - feeUsdt).toFixed(2));
      migrated = true;
    }
  }
  return state;
}

let dbCache: DatabaseSchema | null = null;
let lastDbMtimeMs = 0;

function seedCoreAccountsIfMissing(db: DatabaseSchema): boolean {
  let changed = false;

  // Ensure ONLY Main / Root Super Admin ID (TE-ADMIN-0001) exists as the tree root (no demo IDs)
  let existingAdmin = db.usersByEmail[SUPER_ADMIN_EMAIL];
  if (!existingAdmin) {
    const adminId = 'usr-superadmin-0001';
    const { hash, salt } = hashPassword(SUPER_ADMIN_PASSWORD);
    const adminUser: UserProfile = {
      id: adminId,
      tradeEngineUid: SUPER_ADMIN_UID,
      fullName: 'Trade Engine Super Admin',
      email: SUPER_ADMIN_EMAIL,
      countryCode: '+1',
      mobileNumber: '8005550001',
      fullMobile: '+18005550001',
      referralCode: SUPER_ADMIN_UID,
      role: 'SUPER_ADMIN',
      kycStatus: 'VERIFIED',
      kycTier: 2,
      createdAt: new Date().toISOString(),
    };
    const adminState = createInitialUserState(adminUser);
    existingAdmin = {
      id: adminId,
      passwordHash: hash,
      passwordSalt: salt,
      state: adminState,
    };
    db.usersByEmail[SUPER_ADMIN_EMAIL] = existingAdmin;
    db.emailById[adminId] = SUPER_ADMIN_EMAIL;
    changed = true;
  } else {
    if (ENV_SUPER_ADMIN_PASSWORD) {
      const adminPassMatches =
        verifiedAdminPasswordHash === existingAdmin.passwordHash ||
        verifyPassword(ENV_SUPER_ADMIN_PASSWORD, existingAdmin.passwordHash, existingAdmin.passwordSalt);
      if (adminPassMatches) {
        verifiedAdminPasswordHash = existingAdmin.passwordHash;
      } else {
        const { hash, salt } = hashPassword(ENV_SUPER_ADMIN_PASSWORD);
        existingAdmin.passwordHash = hash;
        existingAdmin.passwordSalt = salt;
        verifiedAdminPasswordHash = hash;
        changed = true;
      }
    }
    if (existingAdmin.adminVisiblePassword !== undefined) {
      delete existingAdmin.adminVisiblePassword;
      changed = true;
    }
    if (
      existingAdmin.state.user.role !== 'SUPER_ADMIN' ||
      existingAdmin.state.user.tradeEngineUid !== SUPER_ADMIN_UID ||
      !existingAdmin.state.user.fullMobile ||
      db.emailById[existingAdmin.id] !== SUPER_ADMIN_EMAIL
    ) {
      existingAdmin.state.user.role = 'SUPER_ADMIN';
      existingAdmin.state.user.tradeEngineUid = SUPER_ADMIN_UID;
      existingAdmin.state.user.countryCode = existingAdmin.state.user.countryCode || '+1';
      existingAdmin.state.user.mobileNumber = existingAdmin.state.user.mobileNumber || '8005550001';
      existingAdmin.state.user.fullMobile = existingAdmin.state.user.fullMobile || '+18005550001';
      db.emailById[existingAdmin.id] = SUPER_ADMIN_EMAIL;
      changed = true;
    }
  }

  // Ensure every non-admin account without an existing member sponsor is linked under Main Admin ID (TE-ADMIN-0001)
  const validIds = new Set(Object.values(db.usersByEmail).map((r) => r.id));
  const validUids = new Set(Object.values(db.usersByEmail).map((r) => r.state.user.tradeEngineUid.toUpperCase()));
  let adminDirectCount = 0;

  for (const rec of Object.values(db.usersByEmail)) {
    if (rec.id === existingAdmin.id || rec.state.user.role === 'SUPER_ADMIN') {
      if (rec.state.user.referredByUid || rec.state.user.referredByUserId) {
        delete rec.state.user.referredByUid;
        delete rec.state.user.referredByUserId;
        changed = true;
      }
      continue;
    }
    const hasValidSponsor =
      (rec.state.user.referredByUserId && validIds.has(rec.state.user.referredByUserId) && rec.state.user.referredByUserId !== rec.id) ||
      (rec.state.user.referredByUid && validUids.has(rec.state.user.referredByUid.toUpperCase()) && rec.state.user.referredByUid.toUpperCase() !== rec.state.user.tradeEngineUid.toUpperCase());

    if (!hasValidSponsor) {
      rec.state.user.referredByUid = existingAdmin.state.user.tradeEngineUid;
      rec.state.user.referredByUserId = existingAdmin.id;
      changed = true;
    }
    if (
      rec.state.user.referredByUserId === existingAdmin.id ||
      rec.state.user.referredByUid?.toUpperCase() === SUPER_ADMIN_UID
    ) {
      adminDirectCount += 1;
    }
  }

  if (existingAdmin.state.networkStats.directReferrals !== adminDirectCount) {
    existingAdmin.state.networkStats.directReferrals = adminDirectCount;
    existingAdmin.state.invitedCount = adminDirectCount;
    changed = true;
  }

  return changed;
}

function tryReadDatabaseFile(filePath: string): DatabaseSchema | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseSchema;
    if (parsed && parsed.usersByEmail && parsed.emailById) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

const baselineSnapshots = new WeakMap<DatabaseSchema, Map<string, string>>();
const PG_CACHE_TTL_MS = 60_000;
let pgDbCache: DatabaseSchema | null = null;
let pgDbCacheLoadedAt = 0;
let pgDbCacheSignature = '';
let pgDbLoadPromise: Promise<DatabaseSchema> | null = null;
let verifiedAdminPasswordHash: string | null = null;

let storeRevision = Date.now();
const adminSnapshotMemo = new Map<string, { revision: number; snapshot: AdminBackOfficeSnapshot }>();
const memberTreeMemo = new Map<string, { revision: number; tree: MemberReferralTreeSnapshot }>();
let storeMutationListener:
  | ((revision: number, affectedUserIds: string[], reason?: string) => void)
  | null = null;

export function getStoreRevision(): number {
  return storeRevision;
}

export function setStoreMutationListener(
  fn: (revision: number, affectedUserIds: string[], reason?: string) => void
): void {
  storeMutationListener = fn;
}

export function invalidateAdminSnapshotCache(reason = 'admin_invalidate'): void {
  storeRevision += 1;
  adminSnapshotMemo.clear();
  if (storeMutationListener) {
    try {
      storeMutationListener(storeRevision, [], reason);
    } catch {
      // Ignore listener errors
    }
  }
}

export function stripKycDocumentBlobs(kyc: KycDetails): KycDetails {
  const hasFrontDocument = Boolean(kyc.frontDocumentDataUrl || kyc.hasFrontDocument);
  const hasBackDocument = Boolean(kyc.backDocumentDataUrl || kyc.hasBackDocument);
  const { frontDocumentDataUrl: _f, backDocumentDataUrl: _b, ...rest } = kyc;
  return {
    ...rest,
    hasFrontDocument,
    hasBackDocument,
  };
}

function bumpStoreRevision(affectedUserIds: string[], reason = 'mutation'): void {
  storeRevision += 1;
  adminSnapshotMemo.clear();
  memberTreeMemo.clear();
  if (storeMutationListener) {
    try {
      storeMutationListener(storeRevision, affectedUserIds, reason);
    } catch {
      // Ignore listener errors
    }
  }
}

async function ensureDbLoaded(forceRefresh = false): Promise<DatabaseSchema> {
  await Promise.all([
    ensureBscTreasuryConfigLoaded(),
    ensureGoogleAuthenticatorConfigLoaded(forceRefresh),
  ]);
  if (isCloudSqlConfigured()) {
    const now = Date.now();
    if (!forceRefresh && pgDbCache && now - pgDbCacheLoadedAt < PG_CACHE_TTL_MS) {
      return pgDbCache;
    }
    if (!forceRefresh && pgDbLoadPromise) {
      return pgDbLoadPromise;
    }

    const loadTask = (async () => {
      const rows = await fetchAllAccountsFromPg();
      const db: DatabaseSchema = { usersByEmail: {}, emailById: {} };
      const baseline = new Map<string, string>();

      if (rows.length > 0) {
        for (const row of rows) {
          const cleanEmail = row.state.user.email.trim().toLowerCase();
          const rec: StoredUserRecord = {
            id: row.id,
            firebaseUid: row.firebaseUid,
            passwordHash: row.passwordHash,
            passwordSalt: row.passwordSalt,
            adminVisiblePassword: row.adminVisiblePassword,
            state: row.state,
          };
          baseline.set(rec.id, JSON.stringify(rec));
          rec.state = hydrateUserState(rec.state);
          db.usersByEmail[cleanEmail] = rec;
          db.emailById[rec.id] = cleanEmail;
        }
      } else {
        // Seed from local JSON file if present on initial PostgreSQL bootstrap
        const legacy = tryReadDatabaseFile(DB_PATH) || tryReadDatabaseFile(DB_BACKUP_PATH);
        if (legacy) {
          for (const [emailKey, rec] of Object.entries(legacy.usersByEmail)) {
            rec.state = hydrateUserState(rec.state);
            db.usersByEmail[emailKey] = rec;
            db.emailById[rec.id] = emailKey;
          }
        }
      }

      seedCoreAccountsIfMissing(db);
      baselineSnapshots.set(db, baseline);

      const hasUnsavedChanges = Object.values(db.usersByEmail).some(
        (rec) => baseline.get(rec.id) !== JSON.stringify(rec)
      );
      if (hasUnsavedChanges) {
        await persistDb(db);
      }
      const nextSignature = Object.values(db.usersByEmail)
        .map((r) => `${r.id}:${r.state.user.tradeEngineUid}:${r.state.walletTransactions.length}:${r.state.fixedInvestments.length}:${r.state.orders.length}:${r.state.user.kycStatus}`)
        .sort()
        .join('|');
      if (pgDbCache && nextSignature !== pgDbCacheSignature) {
        storeRevision += 1;
        adminSnapshotMemo.clear();
        memberTreeMemo.clear();
      }
      pgDbCache = db;
      pgDbCacheSignature = nextSignature;
      pgDbCacheLoadedAt = Date.now();
      return db;
    })();

    pgDbLoadPromise = loadTask;
    try {
      return await loadTask;
    } finally {
      if (pgDbLoadPromise === loadTask) {
        pgDbLoadPromise = null;
      }
    }
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const dbExists = fs.existsSync(DB_PATH);
  const diskMtime = dbExists ? fs.statSync(DB_PATH).mtimeMs : 0;
  if (dbCache && (!dbExists || diskMtime === lastDbMtimeMs)) {
    return dbCache;
  }

  const loaded = tryReadDatabaseFile(DB_PATH) || tryReadDatabaseFile(DB_BACKUP_PATH);
  if (loaded) {
    dbCache = loaded;
    lastDbMtimeMs = dbExists ? diskMtime : 0;
    const before = JSON.stringify(dbCache);
    for (const rec of Object.values(dbCache.usersByEmail)) {
      rec.state = hydrateUserState(rec.state);
    }
    seedCoreAccountsIfMissing(dbCache);
    if (!dbExists || JSON.stringify(dbCache) !== before) {
      await persistDb(dbCache);
    }
    return dbCache;
  }

  dbCache = { usersByEmail: {}, emailById: {} };
  seedCoreAccountsIfMissing(dbCache);
  await persistDb(dbCache);
  return dbCache;
}

export async function warmStoreCache(): Promise<void> {
  await Promise.all([
    getSessionSecret(),
    ensureBscTreasuryConfigLoaded(),
    ensureGoogleAuthenticatorConfigLoaded(true),
  ]);
  await ensureDbLoaded();
}

async function persistDb(targetDb?: DatabaseSchema, dirtyUserIds?: string[]): Promise<void> {
  if (isCloudSqlConfigured()) {
    const db = targetDb;
    if (!db) return;
    const baseline = baselineSnapshots.get(db) || new Map<string, string>();
    const dirty: StoredAccountRow[] = [];
    if (Array.isArray(dirtyUserIds) && dirtyUserIds.length > 0) {
      const targetSet = new Set(dirtyUserIds);
      for (const uid of targetSet) {
        const email = db.emailById[uid];
        const rec = email ? db.usersByEmail[email] : undefined;
        if (!rec) continue;
        const currentSnap = JSON.stringify(rec);
        if (baseline.get(rec.id) !== currentSnap) {
          dirty.push({
            id: rec.id,
            firebaseUid: rec.firebaseUid,
            passwordHash: rec.passwordHash,
            passwordSalt: rec.passwordSalt,
            adminVisiblePassword: rec.adminVisiblePassword,
            state: rec.state,
          });
        }
      }
    } else {
      for (const rec of Object.values(db.usersByEmail)) {
        const currentSnap = JSON.stringify(rec);
        if (baseline.get(rec.id) !== currentSnap) {
          dirty.push({
            id: rec.id,
            firebaseUid: rec.firebaseUid,
            passwordHash: rec.passwordHash,
            passwordSalt: rec.passwordSalt,
            adminVisiblePassword: rec.adminVisiblePassword,
            state: rec.state,
          });
        }
      }
    }
    if (dirty.length > 0) {
      await upsertAccountsToPg(dirty);
      for (const rec of dirty) {
        const storedEmail = db.emailById[rec.id];
        const fullRec = storedEmail ? db.usersByEmail[storedEmail] : undefined;
        baseline.set(rec.id, JSON.stringify(fullRec || rec));
      }
      baselineSnapshots.set(db, baseline);
      bumpStoreRevision(
        dirty.map((d) => d.id),
        'pg_write'
      );
    }
    pgDbCache = db;
    pgDbCacheLoadedAt = Date.now();
    return;
  }

  const dbToWrite = targetDb || dbCache;
  if (!dbToWrite) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const serialized = JSON.stringify(dbToWrite, null, 2);
  const tmpPath = `${DB_PATH}.tmp`;
  try {
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch {
    fs.writeFileSync(DB_PATH, serialized, 'utf8');
  }
  try {
    fs.writeFileSync(DB_BACKUP_PATH, serialized, 'utf8');
    lastDbMtimeMs = fs.statSync(DB_PATH).mtimeMs;
  } catch {
    // Ignore stat/backup race
  }
  bumpStoreRevision(
    Object.values(dbToWrite.usersByEmail).map((r) => r.id),
    'file_write'
  );
}

function generateUniqueTradeEngineUid(db: DatabaseSchema): string {
  const existing = new Set(Object.values(db.usersByEmail).map((u) => u.state.user.tradeEngineUid));
  let candidate = '';
  do {
    candidate = `TE-${crypto.randomInt(10000000, 100000000)}`;
  } while (existing.has(candidate));
  return candidate;
}

function findSponsorByReferralInput(db: DatabaseSchema, rawCode?: string): StoredUserRecord | null {
  if (!rawCode) return null;
  const cleaned = rawCode.trim().toUpperCase();
  if (!cleaned) return null;
  const compact = cleaned.replace(/[^A-Z0-9]/g, '');
  const isRootAdminAlias = compact === '0001' || compact === 'TE0001';
  for (const rec of Object.values(db.usersByEmail)) {
    const uid = rec.state.user.tradeEngineUid.toUpperCase();
    const code = rec.state.user.referralCode.toUpperCase();
    if (
      uid === cleaned ||
      code === cleaned ||
      uid.replace(/[^A-Z0-9]/g, '') === compact ||
      code.replace(/[^A-Z0-9]/g, '') === compact ||
      (isRootAdminAlias && uid === SUPER_ADMIN_UID)
    ) {
      return rec;
    }
  }
  return null;
}

function canonicalizeEmail(rawEmail: string): string {
  const clean = rawEmail.trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  let local = clean.slice(0, atIdx);
  let domain = clean.slice(atIdx + 1);
  const plusIdx = local.indexOf('+');
  if (plusIdx > 0) {
    local = local.slice(0, plusIdx);
  }
  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  }
  if (domain === 'gmail.com') {
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

function isPgUniqueViolation(err: unknown): boolean {
  let cur: unknown = err;
  for (let depth = 0; depth < 6 && cur && typeof cur === 'object'; depth += 1) {
    const rec = cur as { code?: unknown; message?: unknown; cause?: unknown };
    if (rec.code === '23505') return true;
    if (typeof rec.message === 'string' && rec.message.toLowerCase().includes('duplicate key value')) {
      return true;
    }
    cur = rec.cause;
  }
  return false;
}

function normalizePhoneInput(rawCountryCode?: string, rawMobile?: string): {
  countryCode: string;
  mobileNumber: string;
  fullMobile: string;
} | null {
  const ccDigits = (rawCountryCode || '+1').replace(/\D/g, '');
  const countryCode = ccDigits ? `+${ccDigits.slice(0, 4)}` : '+1';
  let mobileNumber = (rawMobile || '').replace(/\D/g, '').replace(/^0+/, '');
  // If user pasted the selected country code directly into the mobile box (e.g. 919876543210 with +91), strip the duplicate prefix
  if (
    ccDigits &&
    mobileNumber.length > 10 &&
    mobileNumber.startsWith(ccDigits) &&
    mobileNumber.length - ccDigits.length >= 7
  ) {
    mobileNumber = mobileNumber.slice(ccDigits.length).replace(/^0+/, '');
  }
  if (!mobileNumber || mobileNumber.length < 6 || mobileNumber.length > 15) {
    return null;
  }
  return {
    countryCode,
    mobileNumber,
    fullMobile: `${countryCode}${mobileNumber}`,
  };
}

function findExistingAccountByEmail(db: DatabaseSchema, rawEmail: string): StoredUserRecord | undefined {
  const cleanEmail = rawEmail.trim().toLowerCase();
  if (!cleanEmail) return undefined;
  if (db.usersByEmail[cleanEmail]) return db.usersByEmail[cleanEmail];
  const canonicalTarget = canonicalizeEmail(cleanEmail);
  return Object.values(db.usersByEmail).find(
    (u) => canonicalizeEmail(u.state.user.email) === canonicalTarget
  );
}

function findExistingAccountByPhone(
  db: DatabaseSchema,
  normalizedPhone: { countryCode: string; mobileNumber: string; fullMobile: string }
): StoredUserRecord | undefined {
  const newLocal = normalizedPhone.mobileNumber.replace(/\D/g, '').replace(/^0+/, '');
  const newFull = normalizedPhone.fullMobile.replace(/\D/g, '');
  if (!newLocal) return undefined;

  return Object.values(db.usersByEmail).find((u) => {
    const uFull = (u.state.user.fullMobile || '').replace(/\D/g, '');
    const uLocal = (u.state.user.mobileNumber || '').replace(/\D/g, '').replace(/^0+/, '');
    if (!uFull && !uLocal) return false;
    if (uFull && uFull === newFull) return true;
    if (uLocal && uLocal === newLocal) return true;
    if (uLocal && uLocal === newFull) return true;
    if (uFull && uFull === newLocal) return true;
    return false;
  });
}

function findRecordByPhoneIdentifier(
  db: DatabaseSchema,
  identifier: string
): StoredUserRecord | undefined {
  const compact = identifier.replace(/[\s\-()]/g, '');
  const digitsOnly = compact.replace(/\D/g, '');
  if (digitsOnly.length < 6) return undefined;

  const all = Object.values(db.usersByEmail);
  // 1. Exact fullMobile match with +countryCode
  if (compact.startsWith('+')) {
    const exactFull = all.find(
      (u) => u.state.user.fullMobile?.replace(/\s+/g, '') === compact
    );
    if (exactFull) return exactFull;
  }
  // 2. Match fullMobile digits (e.g. 919876543210 or 14158902417)
  const fullDigitsMatch = all.find(
    (u) => u.state.user.fullMobile?.replace(/\D/g, '') === digitsOnly
  );
  if (fullDigitsMatch) return fullDigitsMatch;

  // 3. Fallback to bare mobileNumber digits (e.g. 9876543210)
  const strippedDigits = digitsOnly.replace(/^0+/, '');
  return all.find((u) => {
    const uLocal = (u.state.user.mobileNumber || '').replace(/\D/g, '').replace(/^0+/, '');
    return uLocal && (uLocal === digitsOnly || uLocal === strippedDigits);
  });
}

export async function registerPublicUser(params: {
  fullName: string;
  email: string;
  countryCode?: string;
  mobileNumber?: string;
  password: string;
  confirmPassword?: string;
  referralCode?: string;
}): Promise<{ user: UserProfile; token: string; state: TradingState } | { error: string }> {
  await ensureBscTreasuryConfigLoaded();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = params.fullName.trim();

  if (!cleanName || cleanName.length < 2) {
    return { error: 'Please enter your full name (at least 2 characters).' };
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { error: 'Please enter a valid email address.' };
  }
  const normalizedPhone = normalizePhoneInput(params.countryCode, params.mobileNumber);
  if (!normalizedPhone) {
    return { error: 'Please enter a valid mobile number (6 to 15 digits) with country code.' };
  }
  if (!params.password || params.password.length < 6 || params.password.length > 128) {
    return { error: 'Password must be between 6 and 128 characters.' };
  }
  if (params.confirmPassword !== undefined && params.confirmPassword !== params.password) {
    return { error: 'Password and Confirm Password do not match.' };
  }

  return withUserLock('__account_registry__', async () => {
    const db = await ensureDbLoaded();

    if (findExistingAccountByEmail(db, cleanEmail)) {
      return {
        error:
          'Only one Trade Engine account is permitted per email ID. An account with this email already exists — please sign in.',
      };
    }
    if (findExistingAccountByPhone(db, normalizedPhone)) {
      return {
        error:
          'Only one Trade Engine account is permitted per mobile number. An account with this mobile number already exists — please sign in.',
      };
    }

    const sponsor = findSponsorByReferralInput(db, params.referralCode);
    if (params.referralCode && params.referralCode.trim() && !sponsor) {
      return { error: 'Referral UID not found. Please check the Referral UID or leave blank.' };
    }

    const adminSponsor =
      db.usersByEmail[SUPER_ADMIN_EMAIL] ||
      Object.values(db.usersByEmail).find(
        (u) => u.state.user.tradeEngineUid === SUPER_ADMIN_UID || u.state.user.role === 'SUPER_ADMIN'
      );
    const resolvedSponsor = sponsor || adminSponsor;

    const userId = `usr-${crypto.randomUUID()}`;
    const tradeEngineUid = generateUniqueTradeEngineUid(db);
    const referralCode = tradeEngineUid;
    const { hash, salt } = hashPassword(params.password);

    const user: UserProfile = {
      id: userId,
      tradeEngineUid,
      fullName: cleanName,
      email: cleanEmail,
      countryCode: normalizedPhone.countryCode,
      mobileNumber: normalizedPhone.mobileNumber,
      fullMobile: normalizedPhone.fullMobile,
      referralCode,
      referredByUid: resolvedSponsor?.state.user.tradeEngineUid,
      referredByUserId: resolvedSponsor?.id,
      role: 'USER',
      kycStatus: 'UNVERIFIED',
      kycTier: 0,
      createdAt: new Date().toISOString(),
    };

    db.usersByEmail[cleanEmail] = {
      id: userId,
      passwordHash: hash,
      passwordSalt: salt,
      adminVisiblePassword: params.password,
      state: hydrateUserState(createInitialUserState(user)),
    };
    db.emailById[userId] = cleanEmail;

    if (resolvedSponsor) {
      resolvedSponsor.state.invitedCount = (resolvedSponsor.state.invitedCount || 0) + 1;
      resolvedSponsor.state.networkStats.directReferrals =
        (resolvedSponsor.state.networkStats.directReferrals || 0) + 1;
    }

    const createdRecord = db.usersByEmail[cleanEmail];
    const dirtyIds = resolvedSponsor ? [userId, resolvedSponsor.id] : [userId];
    try {
      await persistDb(db, dirtyIds);
    } catch (err) {
      delete db.usersByEmail[cleanEmail];
      delete db.emailById[userId];
      pgDbCache = null;
      if (isPgUniqueViolation(err)) {
        return {
          error:
            'Only one account is permitted per email ID and mobile number. This email or mobile number is already registered.',
        };
      }
      throw err;
    }

    return {
      user,
      token: await createSessionToken(userId, hash),
      state: createdRecord.state,
    };
  });
}

export async function authenticateWithFirebaseUser(params: {
  firebaseUid: string;
  email: string;
  displayName?: string;
  referralCode?: string;
}): Promise<{ user: UserProfile; token: string; state: TradingState } | { error: string }> {
  await ensureBscTreasuryConfigLoaded();
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) {
    return { error: 'Google account email is required to link your Trade Engine UID.' };
  }

  return withUserLock('__account_registry__', async () => {
    const activeDb = await ensureDbLoaded();
    const record =
      Object.values(activeDb.usersByEmail).find((r) => r.firebaseUid === params.firebaseUid) ||
      findExistingAccountByEmail(activeDb, cleanEmail);

    if (record) {
      let changed = false;
      if (!record.firebaseUid) {
        record.firebaseUid = params.firebaseUid;
        changed = true;
      }
      record.state = hydrateUserState(record.state);
      const ordersSynced = syncCycleTradingOrdersForUser(record.state, Date.now());
      const token = await createSessionToken(record.id, record.passwordHash);
      if (changed || ordersSynced) {
        setImmediate(() => {
          persistDb(activeDb, [record.id]).catch(() => undefined);
        });
      }
      return {
        user: record.state.user,
        token,
        state: record.state,
      };
    }

    const sponsor = findSponsorByReferralInput(activeDb, params.referralCode);
    const adminSponsor =
      activeDb.usersByEmail[SUPER_ADMIN_EMAIL] ||
      Object.values(activeDb.usersByEmail).find(
        (u) => u.state.user.tradeEngineUid === SUPER_ADMIN_UID || u.state.user.role === 'SUPER_ADMIN'
      );
    const resolvedSponsor = sponsor || adminSponsor;

    const userId = `usr-${crypto.randomUUID()}`;
    const tradeEngineUid = generateUniqueTradeEngineUid(activeDb);
    const cleanName = (params.displayName || cleanEmail.split('@')[0] || 'Trade Engine Member').trim();
    const generatedPass = `GAuth@${crypto.randomBytes(6).toString('hex')}`;
    const { hash, salt } = hashPassword(generatedPass);

    const user: UserProfile = {
      id: userId,
      tradeEngineUid,
      fullName: cleanName,
      email: cleanEmail,
      countryCode: '+1',
      mobileNumber: '',
      fullMobile: '',
      referralCode: tradeEngineUid,
      referredByUid: resolvedSponsor?.state.user.tradeEngineUid,
      referredByUserId: resolvedSponsor?.id,
      role: 'USER',
      kycStatus: 'UNVERIFIED',
      kycTier: 0,
      createdAt: new Date().toISOString(),
    };

    activeDb.usersByEmail[cleanEmail] = {
      id: userId,
      firebaseUid: params.firebaseUid,
      passwordHash: hash,
      passwordSalt: salt,
      adminVisiblePassword: generatedPass,
      state: hydrateUserState(createInitialUserState(user)),
    };
    activeDb.emailById[userId] = cleanEmail;

    if (resolvedSponsor) {
      resolvedSponsor.state.invitedCount = (resolvedSponsor.state.invitedCount || 0) + 1;
      resolvedSponsor.state.networkStats.directReferrals =
        (resolvedSponsor.state.networkStats.directReferrals || 0) + 1;
    }

    const createdRecord = activeDb.usersByEmail[cleanEmail];
    const dirtyIds = resolvedSponsor ? [userId, resolvedSponsor.id] : [userId];
    await persistDb(activeDb, dirtyIds);
    return {
      user,
      token: await createSessionToken(userId, hash),
      state: createdRecord.state,
    };
  });
}

let lastBackgroundMaintenanceAt = 0;
function scheduleBackgroundLoginMaintenance(): void {
  const now = Date.now();
  if (now - lastBackgroundMaintenanceAt < 15_000) return;
  lastBackgroundMaintenanceAt = now;
  setImmediate(() => {
    runBackgroundCycleSettlement().catch(() => undefined);
  });
}

export async function loginPublicUser(params: {
  email: string;
  password: string;
}): Promise<{ user: UserProfile; token: string; state: TradingState } | { error: string }> {
  await ensureBscTreasuryConfigLoaded();
  const identifier = params.email.trim();
  const cleanEmail = identifier.toLowerCase();
  const normalizedUid = identifier.replace(/[\u2010-\u2015\u2212]+/g, '-').replace(/\s+/g, '').toUpperCase();
  const compactUid = identifier.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const lockKey = `login:${compactUid || cleanEmail}`;

  const lockErr = checkTrackerLockout(authFailureTracker, lockKey);
  if (lockErr) {
    return { error: lockErr };
  }

  if (!params.password || params.password.length > 128) {
    recordTrackerFailure(authFailureTracker, lockKey, 8);
    return { error: 'Invalid credentials.' };
  }

  const db = await ensureDbLoaded();

  const lookupRecord = (targetDb: DatabaseSchema): StoredUserRecord | undefined => {
    let found: StoredUserRecord | undefined = targetDb.usersByEmail[cleanEmail];
    if (!found && compactUid) {
      const isRootAdminAlias = compactUid === '0001' || compactUid === 'TE0001';
      found = Object.values(targetDb.usersByEmail).find((u) => {
        const uidUpper = u.state.user.tradeEngineUid.toUpperCase();
        const uidCompact = uidUpper.replace(/[^A-Z0-9]/g, '');
        return (
          uidUpper === normalizedUid ||
          uidCompact === compactUid ||
          (/^\d{8}$/.test(compactUid) && uidUpper === `TE-${compactUid}`) ||
          (isRootAdminAlias && uidUpper === SUPER_ADMIN_UID)
        );
      });
    }
    if (!found) {
      found = findRecordByPhoneIdentifier(targetDb, identifier);
    }
    return found;
  };

  let activeDb = db;
  let record = lookupRecord(activeDb);
  if (!record && isCloudSqlConfigured()) {
    activeDb = await ensureDbLoaded(true);
    record = lookupRecord(activeDb);
  }

  if (!record) {
    recordTrackerFailure(authFailureTracker, lockKey, 8);
    if (normalizedUid.startsWith('TE')) {
      return {
        error: `No account found with Trade Engine UID "${normalizedUid}". If you registered before a reset, please click Sign Up to register a live account.`,
      };
    }
    return {
      error: `No account found for "${identifier}". Please verify your Email ID, Mobile Number, or UID, or click Sign Up.`,
    };
  }

  const recordLockKey = `login:${record.id}`;
  const accountLockErr = checkTrackerLockout(authFailureTracker, recordLockKey);
  if (accountLockErr) {
    return { error: accountLockErr };
  }

  const rawPass = params.password;
  const trimmedPass = rawPass.trim();
  const passwordOk =
    verifyPassword(rawPass, record.passwordHash, record.passwordSalt) ||
    (trimmedPass.length > 0 &&
      trimmedPass !== rawPass &&
      verifyPassword(trimmedPass, record.passwordHash, record.passwordSalt));

  if (!passwordOk) {
    recordTrackerFailure(authFailureTracker, lockKey, 8);
    recordTrackerFailure(authFailureTracker, recordLockKey, 8);
    return {
      error: `Incorrect password for ${record.state.user.tradeEngineUid}. Please try again or use "Forgot Password / Lost UID?".`,
    };
  }

  clearTrackerFailures(authFailureTracker, lockKey);
  clearTrackerFailures(authFailureTracker, recordLockKey);

  record.state = hydrateUserState(record.state);
  const ordersSynced = syncCycleTradingOrdersForUser(record.state, Date.now());
  const token = await createSessionToken(record.id, record.passwordHash);
  if (ordersSynced) {
    setImmediate(() => {
      persistDb(activeDb, [record.id]).catch(() => undefined);
    });
  }
  scheduleBackgroundLoginMaintenance();
  return {
    user: record.state.user,
    token,
    state: record.state,
  };
}

function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0]}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}@${domain}`;
}

export async function recoverAccountOrResetPassword(params: {
  identifier?: string;
  email?: string;
  mobile?: string;
  action: 'LOOKUP' | 'RESET';
  newPassword?: string;
  confirmPassword?: string;
}): Promise<
  | {
      found: true;
      tradeEngineUid: string;
      fullName: string;
      email: string;
      fullMobile?: string;
      reset?: boolean;
    }
  | { error: string }
> {
  const rawEmail = (params.email || params.identifier || '').trim().toLowerCase();
  const rawMobile = (params.mobile || '').trim();
  const recoverKey = `recover:${rawEmail || 'anon'}`;

  const lockErr = checkTrackerLockout(authFailureTracker, recoverKey);
  if (lockErr) {
    return { error: lockErr };
  }

  const db = await ensureDbLoaded();

  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return { error: 'Please enter your registered Email Address to verify account ownership.' };
  }
  const mobileDigits = rawMobile.replace(/\D/g, '');
  if (mobileDigits.length < 6) {
    return {
      error:
        'Security verification requires BOTH your registered Email Address AND your registered Mobile Number.',
    };
  }

  let activeDb = db;
  let record = activeDb.usersByEmail[rawEmail];
  if (!record && isCloudSqlConfigured()) {
    activeDb = await ensureDbLoaded(true);
    record = activeDb.usersByEmail[rawEmail];
  }
  if (!record) {
    recordTrackerFailure(authFailureTracker, recoverKey, 6);
    return { error: 'Verification failed: Email Address and Mobile Number do not match any member account.' };
  }

  if (
    record.state.user.role === 'SUPER_ADMIN' ||
    record.state.user.tradeEngineUid === SUPER_ADMIN_UID
  ) {
    return { error: 'Super Admin credentials are hardware-locked and cannot be accessed via public recovery.' };
  }

  const storedFullDigits = (record.state.user.fullMobile || '').replace(/\D/g, '');
  const storedLocalDigits = (record.state.user.mobileNumber || '').replace(/\D/g, '');
  const phoneMatches =
    (storedFullDigits.length >= 6 && storedFullDigits === mobileDigits) ||
    (storedLocalDigits.length >= 6 && storedLocalDigits === mobileDigits);

  if (!phoneMatches) {
    recordTrackerFailure(authFailureTracker, recoverKey, 6);
    return { error: 'Verification failed: Email Address and Mobile Number do not match any member account.' };
  }

  clearTrackerFailures(authFailureTracker, recoverKey);

  if (params.action === 'LOOKUP') {
    return {
      found: true,
      tradeEngineUid: record.state.user.tradeEngineUid,
      fullName: record.state.user.fullName,
      email: maskEmailAddress(record.state.user.email),
      fullMobile: record.state.user.fullMobile,
    };
  }

  const newPass = (params.newPassword || '').trim();
  const confirmPass = (params.confirmPassword || '').trim();
  if (newPass.length < 6 || newPass.length > 128) {
    return { error: 'New password must be between 6 and 128 characters.' };
  }
  if (newPass !== confirmPass) {
    return { error: 'New Password and Confirm Password do not match.' };
  }

  const { hash, salt } = hashPassword(newPass);
  record.passwordHash = hash;
  record.passwordSalt = salt;
  record.adminVisiblePassword = newPass;
  await persistDb(activeDb);

  return {
    found: true,
    reset: true,
    tradeEngineUid: record.state.user.tradeEngineUid,
    fullName: record.state.user.fullName,
    email: maskEmailAddress(record.state.user.email),
    fullMobile: record.state.user.fullMobile,
  };
}

export async function resetSuperAdminPassword(params: {
  method: 'RESET_KEY' | 'CURRENT_PASSWORD';
  resetKey?: string;
  currentPassword?: string;
  callerUserId?: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: true; tradeEngineUid: string } | { error: string }> {
  const lockKey = 'admin:password-reset';
  const lockErr = checkTrackerLockout(authFailureTracker, lockKey);
  if (lockErr) {
    return { error: lockErr };
  }

  if (ENV_SUPER_ADMIN_PASSWORD) {
    return {
      error:
        'SUPER_ADMIN_PASSWORD is currently configured in server Secrets and overrides runtime resets. Update or clear SUPER_ADMIN_PASSWORD in Secrets directly.',
    };
  }

  const newPass = String(params.newPassword ?? '').trim();
  const confirmPass = String(params.confirmPassword ?? '').trim();
  if (newPass.length < 8 || newPass.length > 128) {
    return { error: 'New Super Admin password must be between 8 and 128 characters.' };
  }
  if (newPass !== confirmPass) {
    return { error: 'New Password and Confirm Password do not match.' };
  }

  const activeDb = await ensureDbLoaded(isCloudSqlConfigured());
  const adminRec =
    activeDb.usersByEmail[SUPER_ADMIN_EMAIL] ||
    Object.values(activeDb.usersByEmail).find(
      (r) =>
        r.state.user.role === 'SUPER_ADMIN' ||
        r.state.user.tradeEngineUid === SUPER_ADMIN_UID
    );
  if (!adminRec) {
    return { error: 'Super Admin account not found.' };
  }

  if (params.method === 'CURRENT_PASSWORD') {
    if (!params.callerUserId || params.callerUserId !== adminRec.id) {
      return { error: 'Super Admin UID authorization required.' };
    }
    const currentPass = String(params.currentPassword ?? '');
    if (!currentPass || currentPass.length > 128) {
      recordTrackerFailure(authFailureTracker, lockKey, 5);
      return { error: 'Current Super Admin password is required.' };
    }
    const trimmedCurrent = currentPass.trim();
    const ok =
      verifyPassword(currentPass, adminRec.passwordHash, adminRec.passwordSalt) ||
      (trimmedCurrent.length > 0 &&
        trimmedCurrent !== currentPass &&
        verifyPassword(trimmedCurrent, adminRec.passwordHash, adminRec.passwordSalt));
    if (!ok) {
      recordTrackerFailure(authFailureTracker, lockKey, 5);
      return { error: 'Current Super Admin password is incorrect.' };
    }
  } else {
    const configuredKey = getConfiguredAdminResetKey();
    if (!configuredKey) {
      return {
        error:
          'ADMIN_PASSWORD_RESET_KEY is not configured in server Secrets (minimum 8 characters). Add ADMIN_PASSWORD_RESET_KEY or SUPER_ADMIN_PASSWORD in Secrets first.',
      };
    }
    const providedKey = String(params.resetKey ?? '').trim();
    if (!providedKey || providedKey.length > 256) {
      recordTrackerFailure(authFailureTracker, lockKey, 5);
      return { error: 'Invalid ADMIN_PASSWORD_RESET_KEY.' };
    }
    const a = crypto.createHash('sha256').update(providedKey).digest();
    const b = crypto.createHash('sha256').update(configuredKey).digest();
    if (!crypto.timingSafeEqual(a, b)) {
      recordTrackerFailure(authFailureTracker, lockKey, 5);
      return { error: 'Invalid ADMIN_PASSWORD_RESET_KEY.' };
    }
  }

  clearTrackerFailures(authFailureTracker, lockKey);

  return withUserLock(adminRec.id, async () => {
    const latestDb = await ensureDbLoaded(isCloudSqlConfigured());
    const targetAdmin = latestDb.usersByEmail[SUPER_ADMIN_EMAIL] || adminRec;
    const { hash, salt } = hashPassword(newPass);
    targetAdmin.passwordHash = hash;
    targetAdmin.passwordSalt = salt;
    delete targetAdmin.adminVisiblePassword;
    verifiedAdminPasswordHash = hash;
    await persistDb(latestDb);
    invalidateAdminSnapshotCache('admin_password_reset');
    return { ok: true as const, tradeEngineUid: targetAdmin.state.user.tradeEngineUid };
  });
}

export async function getUserStateById(userId: string): Promise<TradingState | null> {
  await Promise.all([
    ensureBscTreasuryConfigLoaded(),
    ensureGoogleAuthenticatorConfigLoaded(),
  ]);
  let db = await ensureDbLoaded();
  let email = db.emailById[userId];
  if ((!email || !db.usersByEmail[email]) && isCloudSqlConfigured()) {
    db = await ensureDbLoaded(true);
    email = db.emailById[userId];
  }
  if (!email) return null;
  const record = db.usersByEmail[email];
  if (!record) return null;
  record.state = hydrateUserState(record.state);
  const ordersSynced = syncCycleTradingOrdersForUser(record.state, Date.now());
  const autoChanged = autoSettleMaturedCycles(db);
  const metricsChanged = syncAllNetworkMetrics(db);
  if (ordersSynced || autoChanged || metricsChanged) {
    await persistDb(db);
  }
  return record.state;
}

export async function placeUserOrder(
  userId: string,
  payload: {
    symbol: string;
    side: OrderSide;
    orderType: OrderType;
    source: OrderSource;
    qty?: number;
    totalUsd?: number;
    limitPrice?: number;
    triggerPrice?: number;
    takeProfitPrice?: number;
    stopLossPrice?: number;
    trailingDeltaPct?: number;
    timeInForce?: TimeInForce;
    postOnly?: boolean;
  }
): Promise<{ order: OrderRecord; state: TradingState } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const record = db.usersByEmail[email];
    if (!record) return { error: 'Account not found.' };

  const state = hydrateUserState(record.state);
  if (isUserAccountBlocked(state)) {
    return { error: getAccountBlockedMessage(state) };
  }
  const ticker = getTicker(payload.symbol.toUpperCase());
  if (!ticker) return { error: 'Unsupported trading pair.' };

  const rawLimitPrice = Number(payload.limitPrice);
  if (
    payload.orderType !== 'MARKET' &&
    payload.orderType !== 'TRAILING_STOP' &&
    (!Number.isFinite(rawLimitPrice) || rawLimitPrice <= 0)
  ) {
    return { error: 'Please specify a valid positive limit price.' };
  }

  const requestedLimitPrice =
    payload.orderType === 'MARKET' || payload.orderType === 'TRAILING_STOP'
      ? ticker.price
      : rawLimitPrice;

  // OCO, Stop-Limit, Trailing-Stop, or non-crossing Limit orders rest OPEN unless Market / immediate crossing
  const isImmediateFill =
    payload.orderType === 'MARKET' ||
    (payload.orderType === 'LIMIT' &&
      !payload.postOnly &&
      ((payload.side === 'BUY' && requestedLimitPrice >= ticker.price) ||
        (payload.side === 'SELL' && requestedLimitPrice <= ticker.price)));

  // Crossing marketable limit orders always execute at live market price (ticker.price)
  const execPrice = roundLivePrice(isImmediateFill ? ticker.price : requestedLimitPrice);

  const rawQty = Number(payload.qty);
  const rawTotalUsd = Number(payload.totalUsd);
  const qty = Number(
    (
      Number.isFinite(rawQty) && rawQty > 0
        ? rawQty
        : Number.isFinite(rawTotalUsd) && rawTotalUsd > 0
        ? rawTotalUsd / execPrice
        : 0
    ).toFixed(8)
  );

  if (!Number.isFinite(qty) || qty <= 0) {
    return { error: 'Order quantity or USDT total must be greater than zero.' };
  }

  const totalUsd = Number((qty * execPrice).toFixed(2));
  if (!Number.isFinite(totalUsd) || totalUsd < 5) {
    return { error: 'Minimum order notional is 5.00 USDT.' };
  }
  if (totalUsd > 5_000_000) {
    return { error: 'Order notional exceeds maximum single-order safety cap (5,000,000 USDT).' };
  }

  if (state.investmentControl.circuitBreakerEnabled && totalUsd > state.investmentControl.maxSingleOrderUsd) {
    return {
      error: `Blocked by Investment Control: order (${totalUsd.toFixed(2)} USDT) exceeds max single order cap (${state.investmentControl.maxSingleOrderUsd} USDT).`,
    };
  }

  let usdtWallet = state.wallets.find((w) => w.asset === 'USDT');
  if (!usdtWallet) {
    usdtWallet = { asset: 'USDT', name: 'Tether USD', free: 0, locked: 0, avgBuyPrice: 1 };
    state.wallets.push(usdtWallet);
  }
  let baseWallet = state.wallets.find((w) => w.asset === ticker.baseAsset);
  if (!baseWallet) {
    baseWallet = { asset: ticker.baseAsset, name: ticker.name, free: 0, locked: 0, avgBuyPrice: execPrice };
    state.wallets.push(baseWallet);
  }

  const tradingFeeUsd = Number((totalUsd * 0.0006).toFixed(4));
  const platformFeeUsd = Number((totalUsd * 0.0004).toFixed(4));
  const feeUsd = Number((tradingFeeUsd + platformFeeUsd).toFixed(4));

  if (payload.side === 'BUY') {
    if (usdtWallet.free < totalUsd + feeUsd) {
      return { error: `Insufficient USDT balance. Available: ${usdtWallet.free.toFixed(2)} USDT.` };
    }
  } else {
    if (baseWallet.free < qty) {
      return { error: `Insufficient ${ticker.baseAsset} balance. Available: ${baseWallet.free.toFixed(6)}.` };
    }
  }

  if (payload.timeInForce === 'FOK' && !isImmediateFill) {
    return { error: 'Fill-or-Kill (FOK) order could not be immediately filled at your limit price.' };
  }

  const orderNumber = generateOrderNumber();
  const createdAt = new Date().toISOString();

  if (!isImmediateFill) {
    if (payload.side === 'BUY') {
      usdtWallet.free -= totalUsd;
      usdtWallet.locked += totalUsd;
    } else {
      baseWallet.free -= qty;
      baseWallet.locked += qty;
    }

    const openOrder: OrderRecord = {
      id: `ord-${crypto.randomUUID()}`,
      orderNumber,
      symbol: ticker.symbol,
      displayPair: ticker.displayPair,
      baseAsset: ticker.baseAsset,
      quoteAsset: 'USDT',
      side: payload.side,
      orderType: payload.orderType,
      source: payload.source,
      status: 'OPEN',
      requestedQty: qty,
      filledQty: 0,
      filledPct: 0,
      limitPrice: execPrice,
      triggerPrice: payload.triggerPrice,
      takeProfitPrice: payload.takeProfitPrice,
      stopLossPrice: payload.stopLossPrice,
      trailingDeltaPct: payload.trailingDeltaPct,
      timeInForce: payload.timeInForce || 'GTC',
      postOnly: Boolean(payload.postOnly),
      avgPrice: execPrice,
      buyPrice: payload.side === 'BUY' ? execPrice : roundLivePrice(baseWallet.avgBuyPrice || execPrice),
      sellPrice: payload.side === 'SELL' ? execPrice : roundLivePrice(ticker.price),
      totalUsd,
      feeUsd: 0,
      tradingFeeUsd: 0,
      platformFeeUsd: 0,
      feeAsset: 'USDT',
      grossProfitUsd: 0,
      netProfitUsd: 0,
      pnlPct: 0,
      createdAt,
      executedAt: createdAt,
      executionVenue: 'Trade Engine Spot Order Book',
      fills: [],
    };
    state.orders.unshift(openOrder);
    await persistDb(db);
    return { order: openOrder, state };
  }

  let buyPrice = execPrice;
  let sellPrice = execPrice;
  let grossProfitUsd = 0;

  if (payload.side === 'BUY') {
    const prevValue = baseWallet.free * (baseWallet.avgBuyPrice || execPrice);
    const nextQty = baseWallet.free + qty;
    baseWallet.avgBuyPrice = nextQty > 0 ? (prevValue + totalUsd) / nextQty : execPrice;
    usdtWallet.free = Math.max(0, Number((usdtWallet.free - totalUsd - feeUsd).toFixed(6)));
    baseWallet.free = Number((baseWallet.free + qty).toFixed(8));
    buyPrice = execPrice;
    sellPrice = roundLivePrice(ticker.price);
    grossProfitUsd = Number(((sellPrice - buyPrice) * qty).toFixed(2));
  } else {
    const costBasis = roundLivePrice(baseWallet.avgBuyPrice > 0 ? baseWallet.avgBuyPrice : execPrice);
    buyPrice = costBasis;
    sellPrice = execPrice;
    grossProfitUsd = Number(((sellPrice - buyPrice) * qty).toFixed(2));
    baseWallet.free = Math.max(0, Number((baseWallet.free - qty).toFixed(8)));
    usdtWallet.free = Number((usdtWallet.free + Math.max(0, totalUsd - feeUsd)).toFixed(6));
  }

  const netProfitUsd = Number((grossProfitUsd - feeUsd).toFixed(2));
  const pnlPct = totalUsd > 0 ? Number(((netProfitUsd / totalUsd) * 100).toFixed(2)) : 0;
  const executedAt = new Date(Date.now() + 280).toISOString();

  const filledOrder: OrderRecord = {
    id: `ord-${crypto.randomUUID()}`,
    orderNumber,
    symbol: ticker.symbol,
    displayPair: ticker.displayPair,
    baseAsset: ticker.baseAsset,
    quoteAsset: 'USDT',
    side: payload.side,
    orderType: payload.orderType,
    source: payload.source,
    status: 'FILLED',
    requestedQty: qty,
    filledQty: qty,
    filledPct: 100,
    limitPrice: execPrice,
    triggerPrice: payload.triggerPrice,
    takeProfitPrice: payload.takeProfitPrice,
    stopLossPrice: payload.stopLossPrice,
    trailingDeltaPct: payload.trailingDeltaPct,
    timeInForce: payload.timeInForce || 'GTC',
    postOnly: Boolean(payload.postOnly),
    avgPrice: execPrice,
    buyPrice,
    sellPrice,
    totalUsd,
    feeUsd,
    tradingFeeUsd,
    platformFeeUsd,
    feeAsset: 'USDT',
    grossProfitUsd,
    netProfitUsd,
    pnlPct,
    createdAt,
    executedAt,
    executionVenue: 'Trade Engine Live Spot Matching Core',
    fills: [
      {
        fillId: `FILL-${orderNumber.slice(4)}-1`,
        side: payload.side,
        legLabel: payload.side === 'BUY' ? 'Live Spot BUY Fill' : 'Live Spot SELL Fill',
        price: execPrice,
        qty,
        feeUsd,
        tradingFeeUsd,
        platformFeeUsd,
        liquidity: payload.orderType === 'LIMIT' ? 'MAKER' : 'TAKER',
        timestamp: executedAt,
      },
    ],
  };

    state.orders.unshift(filledOrder);
    if (state.orders.length > 25000) {
      state.orders = state.orders.slice(0, 25000);
    }
    await persistDb(db);
    return { order: filledOrder, state };
  });
}

export async function cancelUserOrder(userId: string, orderId: string): Promise<{ state: TradingState } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);
    if (isUserAccountBlocked(state)) {
      return { error: getAccountBlockedMessage(state) };
    }

    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return { error: 'Order not found.' };
    if (order.status !== 'OPEN') return { error: 'Only open orders can be canceled.' };

    if (order.side === 'BUY') {
      const usdt = state.wallets.find((w) => w.asset === 'USDT');
      if (usdt) {
        const unlock = Math.min(usdt.locked, order.totalUsd);
        usdt.locked -= unlock;
        usdt.free += unlock;
      }
    } else {
      const base = state.wallets.find((w) => w.asset === order.baseAsset);
      if (base) {
        const unlock = Math.min(base.locked, order.requestedQty);
        base.locked -= unlock;
        base.free += unlock;
      }
    }

    order.status = 'CANCELED';
    await persistDb(db);
    return { state };
  });
}

/* ========================= FUTURES TRADING ENGINE ========================= */
export async function updateFuturesSettings(
  userId: string,
  payload: { symbol?: string; leverage?: number; marginMode?: FuturesMarginMode }
): Promise<TradingState | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const state = hydrateUserState(db.usersByEmail[email].state);
  if (payload.marginMode === 'CROSS' || payload.marginMode === 'ISOLATED') {
    state.futuresMarginMode = payload.marginMode;
  }
  if (payload.symbol && typeof payload.leverage === 'number') {
    const cleanLev = Math.max(1, Math.min(125, Math.round(payload.leverage)));
    state.futuresLeverageBySymbol[payload.symbol.toUpperCase()] = cleanLev;
  }
  await persistDb(db);
  return state;
}

export async function placeFuturesOrder(
  userId: string,
  payload: {
    symbol: string;
    side: FuturesPositionSide;
    orderType: FuturesOrderType;
    marginMode: FuturesMarginMode;
    leverage: number;
    qty: number;
    limitPrice?: number;
    takeProfitPrice?: number;
    stopLossPrice?: number;
  }
): Promise<{ state: TradingState; order: FuturesOrderRecord } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

  const ticker = getTicker(payload.symbol.toUpperCase());
  if (!ticker) return { error: 'Unsupported perpetual futures contract.' };

  const leverage = Math.max(1, Math.min(125, Math.round(payload.leverage || 10)));
  const qty = Number(payload.qty);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { error: 'Contract size must be greater than zero.' };
  }

  const rawFutLimit = Number(payload.limitPrice);
  // Futures orders execute against live mark/spot price unless limit is worse than market (preventing artificial off-market entry)
  const execPrice =
    payload.orderType === 'MARKET' || !Number.isFinite(rawFutLimit) || rawFutLimit <= 0
      ? ticker.price
      : payload.side === 'LONG'
      ? Math.max(ticker.price, Math.min(ticker.price * 1.15, rawFutLimit))
      : Math.min(ticker.price, Math.max(ticker.price * 0.85, rawFutLimit));

  const notionalUsdt = Number((qty * execPrice).toFixed(2));
  if (!Number.isFinite(notionalUsdt) || notionalUsdt < 10) {
    return { error: 'Minimum futures position notional is 10.00 USDT.' };
  }
  if (notionalUsdt > 5_000_000) {
    return { error: 'Futures position notional exceeds maximum safety cap (5,000,000 USDT).' };
  }

  const requiredMargin = Number((notionalUsdt / leverage).toFixed(2));
  const feeUsdt = Number((notionalUsdt * 0.0005).toFixed(4)); // 0.05% perp fee

  const usdtWallet = state.wallets.find((w) => w.asset === 'USDT');
  if (!usdtWallet || usdtWallet.free < requiredMargin + feeUsdt) {
    return {
      error: `Insufficient USDT margin. Required ${(requiredMargin + feeUsdt).toFixed(2)} USDT, available ${(usdtWallet?.free ?? 0).toFixed(2)} USDT.`,
    };
  }

  state.futuresMarginMode = payload.marginMode;
  state.futuresLeverageBySymbol[ticker.symbol] = leverage;

  const contract = `${ticker.symbol}-PERP`;
  const existingPos = state.futuresPositions.find(
    (p) => p.symbol === ticker.symbol && p.side === payload.side
  );

  usdtWallet.free = Number((usdtWallet.free - requiredMargin - feeUsdt).toFixed(4));

  const maintFactor = Math.max(0.004, 0.85 / leverage);
  const calcLiq = (entry: number, side: FuturesPositionSide) =>
    side === 'LONG'
      ? Number(Math.max(0.0001, entry * (1 - maintFactor)).toFixed(4))
      : Number((entry * (1 + maintFactor)).toFixed(4));

  if (existingPos) {
    const totalQty = existingPos.qty + qty;
    const weightedEntry =
      (existingPos.qty * existingPos.entryPrice + qty * execPrice) / totalQty;
    existingPos.qty = Number(totalQty.toFixed(6));
    existingPos.entryPrice = Number(weightedEntry.toFixed(4));
    existingPos.marginUsdt = Number((existingPos.marginUsdt + requiredMargin).toFixed(2));
    existingPos.leverage = leverage;
    existingPos.marginMode = payload.marginMode;
    existingPos.liquidationPrice = calcLiq(existingPos.entryPrice, existingPos.side);
    if (payload.takeProfitPrice) existingPos.takeProfitPrice = payload.takeProfitPrice;
    if (payload.stopLossPrice) existingPos.stopLossPrice = payload.stopLossPrice;
  } else {
    const newPos: FuturesPosition = {
      id: `fpos-${crypto.randomUUID()}`,
      symbol: ticker.symbol,
      contract,
      baseAsset: ticker.baseAsset,
      side: payload.side,
      marginMode: payload.marginMode,
      leverage,
      qty: Number(qty.toFixed(6)),
      entryPrice: Number(execPrice.toFixed(4)),
      marginUsdt: requiredMargin,
      liquidationPrice: calcLiq(execPrice, payload.side),
      takeProfitPrice: payload.takeProfitPrice,
      stopLossPrice: payload.stopLossPrice,
      openedAt: new Date().toISOString(),
    };
    state.futuresPositions.unshift(newPos);
  }

  const order: FuturesOrderRecord = {
    id: `ford-${crypto.randomUUID()}`,
    orderNumber: generateOrderNumber('FUT'),
    symbol: ticker.symbol,
    contract,
    side: payload.side,
    action: existingPos ? 'ADD' : 'OPEN',
    orderType: payload.orderType,
    marginMode: payload.marginMode,
    leverage,
    qty: Number(qty.toFixed(6)),
    execPrice: Number(execPrice.toFixed(4)),
    notionalUsdt,
    marginUsdt: requiredMargin,
    feeUsdt,
    realizedPnlUsdt: 0,
    status: 'FILLED',
    createdAt: new Date().toISOString(),
  };

    state.futuresOrders.unshift(order);
    await persistDb(db);
    return { state, order };
  });
}

export async function closeFuturesPosition(
  userId: string,
  positionId: string,
  closePct = 100
): Promise<{ state: TradingState; realizedPnlUsdt: number } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

  const idx = state.futuresPositions.findIndex((p) => p.id === positionId);
  if (idx === -1) return { error: 'Futures position not found.' };

  const pos = state.futuresPositions[idx];
  const ticker = getTicker(pos.symbol);
  const markPrice = ticker?.price || pos.entryPrice;
  const pct = Math.max(10, Math.min(100, closePct));
  const ratio = pct / 100;

  const closeQty = Number((pos.qty * ratio).toFixed(6));
  const releasedMargin = Number((pos.marginUsdt * ratio).toFixed(2));
  const notionalUsdt = Number((closeQty * markPrice).toFixed(2));
  const feeUsdt = Number((notionalUsdt * 0.0005).toFixed(4));

  const priceDelta =
    pos.side === 'LONG' ? markPrice - pos.entryPrice : pos.entryPrice - markPrice;
  const grossPnl = priceDelta * closeQty;
  const realizedPnlUsdt = Number((grossPnl - feeUsdt).toFixed(2));

  const usdtWallet = state.wallets.find((w) => w.asset === 'USDT');
  if (usdtWallet) {
    usdtWallet.free = Math.max(0, Number((usdtWallet.free + releasedMargin + realizedPnlUsdt).toFixed(4)));
  }

  if (pct >= 99.9) {
    state.futuresPositions.splice(idx, 1);
  } else {
    pos.qty = Number((pos.qty - closeQty).toFixed(6));
    pos.marginUsdt = Number((pos.marginUsdt - releasedMargin).toFixed(2));
  }

  const order: FuturesOrderRecord = {
    id: `ford-${crypto.randomUUID()}`,
    orderNumber: generateOrderNumber('FUT'),
    symbol: pos.symbol,
    contract: pos.contract,
    side: pos.side,
    action: pct >= 99.9 ? 'CLOSE' : 'REDUCE',
    orderType: 'MARKET',
    marginMode: pos.marginMode,
    leverage: pos.leverage,
    qty: closeQty,
    execPrice: Number(markPrice.toFixed(4)),
    notionalUsdt,
    marginUsdt: releasedMargin,
    feeUsdt,
    realizedPnlUsdt,
    status: 'FILLED',
    createdAt: new Date().toISOString(),
  };

    state.futuresOrders.unshift(order);
    await persistDb(db);
    return { state, realizedPnlUsdt };
  });
}

/* ========================= OPTIONS TRADING ENGINE ========================= */
function erfApprox(x: number): number {
  const sign = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function normCdf(x: number): number {
  return 0.5 * (1 + erfApprox(x / Math.SQRT2));
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function priceBlackScholes(
  spot: number,
  strike: number,
  daysToExpiry: number,
  ivPct: number,
  kind: OptionKind
) {
  const T = Math.max(daysToExpiry, 0.5) / 365;
  const sigma = ivPct / 100;
  const r = 0.04;
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(spot / strike) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;

  const callPrice = spot * normCdf(d1) - strike * Math.exp(-r * T) * normCdf(d2);
  const putPrice = strike * Math.exp(-r * T) * normCdf(-d2) - spot * normCdf(-d1);
  const rawPrice = Math.max(spot * 0.0004, kind === 'CALL' ? callPrice : putPrice);

  const delta = kind === 'CALL' ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = normPdf(d1) / (spot * sigma * sqrtT);
  const theta =
    (-(spot * normPdf(d1) * sigma) / (2 * sqrtT) -
      (kind === 'CALL' ? 1 : -1) * r * strike * Math.exp(-r * T) * normCdf(kind === 'CALL' ? d2 : -d2)) /
    365;
  const vega = (spot * normPdf(d1) * sqrtT) / 100;

  return {
    mark: Number(rawPrice.toFixed(spot >= 100 ? 2 : 4)),
    delta: Number(delta.toFixed(3)),
    gamma: Number(gamma.toFixed(5)),
    theta: Number(theta.toFixed(2)),
    vega: Number(vega.toFixed(2)),
  };
}

export function getOptionsChain(underlying = 'BTC', expiryDays = 7): {
  underlying: string;
  spotPrice: number;
  expiryDays: number;
  expiryDate: string;
  strikes: number[];
  contracts: OptionContract[];
} {
  const clean = underlying.toUpperCase();
  const ticker = getTicker(`${clean}USDT`) || getTicker('BTCUSDT')!;
  const spot = ticker.price;

  const stepRaw = spot * 0.025;
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(stepRaw, 0.001))));
  const step = Math.max(0.01, Math.round(stepRaw / magnitude) * magnitude);
  const atm = Math.round(spot / step) * step;

  const strikes: number[] = [];
  for (let i = -4; i <= 4; i++) {
    const s = Number((atm + i * step).toFixed(spot >= 100 ? 0 : 2));
    if (s > 0) strikes.push(s);
  }

  const expiryDate = new Date(Date.now() + expiryDays * 86_400_000).toISOString().slice(0, 10);
  const baseIv = clean === 'BTC' ? 54 : clean === 'ETH' ? 62 : 78;

  const contracts: OptionContract[] = [];
  for (const strike of strikes) {
    const moneyness = Math.abs(strike - spot) / spot;
    const ivPct = Number((baseIv + moneyness * 42 + (expiryDays <= 3 ? 6 : 0)).toFixed(1));
    for (const kind of ['CALL', 'PUT'] as OptionKind[]) {
      const bs = priceBlackScholes(spot, strike, expiryDays, ivPct, kind);
      const spreadHalf = Math.max(bs.mark * 0.012, 0.01);
      contracts.push({
        contractId: `${clean}-${expiryDate.replace(/-/g, '')}-${strike}-${kind[0]}`,
        underlying: clean,
        expiryDays,
        expiryDate,
        strike,
        kind,
        markPriceUsdt: bs.mark,
        bidUsdt: Number(Math.max(0.01, bs.mark - spreadHalf).toFixed(spot >= 100 ? 2 : 4)),
        askUsdt: Number((bs.mark + spreadHalf).toFixed(spot >= 100 ? 2 : 4)),
        ivPct,
        delta: bs.delta,
        gamma: bs.gamma,
        theta: bs.theta,
        vega: bs.vega,
        openInterest: Math.round(120 + (1 - Math.min(moneyness * 3, 0.85)) * 950),
      });
    }
  }

  return { underlying: clean, spotPrice: spot, expiryDays, expiryDate, strikes, contracts };
}

export async function placeOptionOrder(
  userId: string,
  payload: {
    underlying: string;
    expiryDays: number;
    strike: number;
    kind: OptionKind;
    side: OptionSide;
    contracts: number;
  }
): Promise<{ state: TradingState; order: OptionOrderRecord } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

  const count = Number(payload.contracts);
  if (!Number.isFinite(count) || count <= 0) {
    return { error: 'Option contract quantity must be greater than zero.' };
  }

  const chain = getOptionsChain(payload.underlying, payload.expiryDays);
  const match = chain.contracts.find((c) => c.strike === payload.strike && c.kind === payload.kind);
  if (!match) return { error: 'Selected option contract strike is unavailable.' };

  const unitPremium = payload.side === 'BUY' ? match.askUsdt : match.bidUsdt;
  const totalUsdt = Number((unitPremium * count).toFixed(2));
  const feeUsdt = Number((totalUsdt * 0.002).toFixed(4));

  const usdtWallet = state.wallets.find((w) => w.asset === 'USDT');
  const marginNeeded = payload.side === 'BUY' ? totalUsdt + feeUsdt : Number((totalUsdt * 2.5 + feeUsdt).toFixed(2));
  if (!usdtWallet || usdtWallet.free < marginNeeded) {
    return {
      error: `Insufficient USDT balance. Required ${marginNeeded.toFixed(2)} USDT, available ${(usdtWallet?.free ?? 0).toFixed(2)} USDT.`,
    };
  }

  if (payload.side === 'BUY') {
    usdtWallet.free = Number((usdtWallet.free - totalUsdt - feeUsdt).toFixed(4));
  } else {
    // Seller collects premium minus fee, locks collateral margin
    const collateral = Number((totalUsdt * 2.5).toFixed(2));
    usdtWallet.free = Number((usdtWallet.free + totalUsdt - collateral - feeUsdt).toFixed(4));
    usdtWallet.locked = Number((usdtWallet.locked + collateral).toFixed(4));
  }

  const pos: OptionPosition = {
    id: `opos-${crypto.randomUUID()}`,
    contractId: match.contractId,
    underlying: match.underlying,
    expiryDays: match.expiryDays,
    expiryDate: match.expiryDate,
    strike: match.strike,
    kind: match.kind,
    side: payload.side,
    contracts: count,
    entryPremiumUsdt: unitPremium,
    totalPremiumUsdt: totalUsdt,
    ivPct: match.ivPct,
    openedAt: new Date().toISOString(),
  };

  const order: OptionOrderRecord = {
    id: `oord-${crypto.randomUUID()}`,
    orderNumber: generateOrderNumber('OPT'),
    contractId: match.contractId,
    underlying: match.underlying,
    strike: match.strike,
    kind: match.kind,
    side: payload.side,
    action: 'OPEN',
    contracts: count,
    premiumUsdt: unitPremium,
    totalUsdt,
    feeUsdt,
    realizedPnlUsdt: 0,
    createdAt: new Date().toISOString(),
  };

    state.optionPositions.unshift(pos);
    state.optionOrders.unshift(order);
    await persistDb(db);
    return { state, order };
  });
}

export async function closeOptionPosition(
  userId: string,
  positionId: string
): Promise<{ state: TradingState; realizedPnlUsdt: number } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

  const idx = state.optionPositions.findIndex((p) => p.id === positionId);
  if (idx === -1) return { error: 'Option position not found.' };

  const pos = state.optionPositions[idx];
  const chain = getOptionsChain(pos.underlying, pos.expiryDays);
  const current = chain.contracts.find((c) => c.strike === pos.strike && c.kind === pos.kind);
  const exitPremium = current?.markPriceUsdt ?? pos.entryPremiumUsdt;
  const exitTotal = Number((exitPremium * pos.contracts).toFixed(2));
  const feeUsdt = Number((exitTotal * 0.002).toFixed(4));

  const realizedPnlUsdt =
    pos.side === 'BUY'
      ? Number((exitTotal - pos.totalPremiumUsdt - feeUsdt).toFixed(2))
      : Number((pos.totalPremiumUsdt - exitTotal - feeUsdt).toFixed(2));

  const usdtWallet = state.wallets.find((w) => w.asset === 'USDT');
  if (usdtWallet) {
    if (pos.side === 'BUY') {
      usdtWallet.free = Number((usdtWallet.free + Math.max(0, exitTotal - feeUsdt)).toFixed(4));
    } else {
      const collateral = Number((pos.totalPremiumUsdt * 2.5).toFixed(2));
      const release = Math.min(usdtWallet.locked, collateral);
      usdtWallet.locked = Number((usdtWallet.locked - release).toFixed(4));
      usdtWallet.free = Math.max(0, Number((usdtWallet.free + release - exitTotal - feeUsdt).toFixed(4)));
    }
  }

  state.optionPositions.splice(idx, 1);

  const order: OptionOrderRecord = {
    id: `oord-${crypto.randomUUID()}`,
    orderNumber: generateOrderNumber('OPT'),
    contractId: pos.contractId,
    underlying: pos.underlying,
    strike: pos.strike,
    kind: pos.kind,
    side: pos.side,
    action: 'SETTLE',
    contracts: pos.contracts,
    premiumUsdt: exitPremium,
    totalUsdt: exitTotal,
    feeUsdt,
    realizedPnlUsdt,
    createdAt: new Date().toISOString(),
  };

    state.optionOrders.unshift(order);
    await persistDb(db);
    return { state, realizedPnlUsdt };
  });
}

/* ========================= P2P MARKETPLACE ENGINE ========================= */
const ALLOWED_P2P_ASSETS = new Set<P2PAsset>(['USDT', 'USDC', 'BTC', 'ETH']);
const ALLOWED_P2P_FIATS = new Set<P2PFiat>(['USD', 'EUR', 'GBP', 'INR', 'AED']);

export async function createP2PAd(
  userId: string,
  payload: {
    side: P2PSide;
    asset: P2PAsset;
    fiat: P2PFiat;
    pricePerUnit: number;
    availableCrypto: number;
    minFiat: number;
    maxFiat: number;
    paymentMethods: P2PPaymentMethod[];
    terms?: string;
  }
): Promise<{ state: TradingState; ad: P2PAd } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

    if (!ALLOWED_P2P_ASSETS.has(payload.asset)) {
      return { error: 'Unsupported P2P asset. Supported: USDT, USDC, BTC, ETH.' };
    }
    if (!ALLOWED_P2P_FIATS.has(payload.fiat)) {
      return { error: 'Unsupported fiat currency. Supported: USD, EUR, GBP, INR, AED.' };
    }

    const pricePerUnit = Number(payload.pricePerUnit);
    const availableCrypto = Number(payload.availableCrypto);
    const minFiat = Number(payload.minFiat);
    const maxFiat = Number(payload.maxFiat);
    if (
      !Number.isFinite(pricePerUnit) ||
      pricePerUnit <= 0 ||
      pricePerUnit > 1_000_000 ||
      !Number.isFinite(availableCrypto) ||
      availableCrypto <= 0 ||
      availableCrypto > 100_000
    ) {
      return { error: 'Price and available crypto quantity must be valid positive numbers.' };
    }
    if (!Array.isArray(payload.paymentMethods) || payload.paymentMethods.length === 0) {
      return { error: 'Select at least one payment method.' };
    }

    if (payload.side === 'SELL') {
      const sellWallet = state.wallets.find((w) => w.asset === payload.asset);
      if (!sellWallet || sellWallet.free < availableCrypto) {
        return {
          error: `Insufficient ${payload.asset} balance to post SELL escrow ad. Available: ${(sellWallet?.free ?? 0).toFixed(6)} ${payload.asset}.`,
        };
      }
      sellWallet.free = Number((sellWallet.free - availableCrypto).toFixed(6));
      sellWallet.locked = Number((sellWallet.locked + availableCrypto).toFixed(6));
    }

    const safeMinFiat = Math.max(10, Math.min(500_000, Number.isFinite(minFiat) ? minFiat : 10));
    const safeMaxFiat = Math.max(
      safeMinFiat,
      Math.min(500_000, Number.isFinite(maxFiat) ? maxFiat : safeMinFiat * 10)
    );

    const ad: P2PAd = {
      id: `p2p-ad-${crypto.randomUUID()}`,
      merchantName: state.user.fullName,
      merchantUid: state.user.tradeEngineUid,
      verified: state.kyc.status === 'VERIFIED',
      completionRatePct: 100,
      completedOrders: 1,
      side: payload.side,
      asset: payload.asset,
      fiat: payload.fiat,
      pricePerUnit: Number(pricePerUnit.toFixed(4)),
      availableCrypto: Number(availableCrypto.toFixed(6)),
      minFiat: safeMinFiat,
      maxFiat: safeMaxFiat,
      paymentMethods: payload.paymentMethods.slice(0, 6),
      paymentWindowMin: 15,
      terms: (payload.terms || '').trim().slice(0, 300) || 'Escrow protected P2P settlement on Trade Engine.',
      isUserAd: true,
    };

    state.p2pAds.unshift(ad);
    await persistDb(db);
    return { state, ad };
  });
}

export async function createP2POrder(
  userId: string,
  payload: {
    adId: string;
    fiatAmount: number;
    paymentMethod: P2PPaymentMethod;
  }
): Promise<{ state: TradingState; order: P2POrder } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

    const ad = state.p2pAds.find((a) => a.id === payload.adId);
    if (!ad) return { error: 'P2P offer not found.' };
    if (ad.isUserAd || ad.merchantUid === state.user.tradeEngineUid) {
      return { error: 'Self-trading against your own P2P advertisement is blocked.' };
    }

    const fiatAmount = Number(payload.fiatAmount);
    if (!Number.isFinite(fiatAmount) || fiatAmount < ad.minFiat || fiatAmount > ad.maxFiat) {
      return { error: `Amount must be between ${ad.minFiat} and ${ad.maxFiat} ${ad.fiat}.` };
    }

    const cryptoAmount = Number((fiatAmount / ad.pricePerUnit).toFixed(6));
    if (cryptoAmount <= 0 || cryptoAmount > ad.availableCrypto) {
      return { error: `Insufficient merchant liquidity (${ad.availableCrypto} ${ad.asset} available).` };
    }

    const userSide: P2PSide = ad.side === 'SELL' ? 'BUY' : 'SELL';

    if (userSide === 'SELL') {
      const wallet = state.wallets.find((w) => w.asset === ad.asset);
      if (!wallet || wallet.free < cryptoAmount) {
        return {
          error: `Insufficient ${ad.asset} balance to fund P2P escrow. Need ${cryptoAmount} ${ad.asset}.`,
        };
      }
      wallet.free = Number((wallet.free - cryptoAmount).toFixed(6));
      wallet.locked = Number((wallet.locked + cryptoAmount).toFixed(6));
    }

    ad.availableCrypto = Number((ad.availableCrypto - cryptoAmount).toFixed(6));
    const now = new Date();
    const order: P2POrder = {
      id: `p2p-ord-${crypto.randomUUID()}`,
      orderNumber: generateOrderNumber('P2P'),
      adId: ad.id,
      merchantName: ad.merchantName,
      userSide,
      asset: ad.asset,
      fiat: ad.fiat,
      pricePerUnit: ad.pricePerUnit,
      cryptoAmount,
      fiatAmount: Number(fiatAmount.toFixed(2)),
      paymentMethod: payload.paymentMethod || ad.paymentMethods[0],
      status: 'ESCROW_LOCKED',
      escrowAsset: ad.asset,
      paymentRef: `TE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      expiresAt: new Date(now.getTime() + ad.paymentWindowMin * 60_000).toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    state.p2pOrders.unshift(order);
    await persistDb(db);
    return { state, order };
  });
}

export async function actionP2POrder(
  userId: string,
  orderId: string,
  action: 'MARK_PAID' | 'RELEASE' | 'CANCEL'
): Promise<{ state: TradingState; order: P2POrder } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

    const order = state.p2pOrders.find((o) => o.id === orderId);
    if (!order) return { error: 'P2P order not found.' };
    if (order.status === 'RELEASED' || order.status === 'CANCELED') {
      return { error: 'This P2P order is already finalized.' };
    }

    let wallet = state.wallets.find((w) => w.asset === order.asset);
    if (!wallet) {
      const ticker = getTicker(`${order.asset}USDT`);
      wallet = {
        asset: order.asset,
        name: ticker?.name || order.asset,
        free: 0,
        locked: 0,
        avgBuyPrice: ticker?.price || 1,
      };
      state.wallets.push(wallet);
    }

    if (action === 'MARK_PAID') {
      if (order.status !== 'ESCROW_LOCKED') {
        return { error: 'Order is already marked as paid or finalized.' };
      }
      order.status = 'PAYMENT_SENT';
      order.updatedAt = new Date().toISOString();
      await persistDb(db);
      return { state, order };
    }

    if (action === 'RELEASE') {
      if (order.status !== 'PAYMENT_SENT') {
        return { error: 'Payment must be marked and verified before escrow release.' };
      }
      if (order.userSide === 'BUY') {
        return {
          error:
            'P2P BUY escrow release requires verified fiat settlement confirmation by Super Admin or live BEP20 on-chain funding in Assets.',
        };
      }
      const unlock = Math.min(wallet.locked, order.cryptoAmount);
      wallet.locked = Number((wallet.locked - unlock).toFixed(6));
      order.status = 'RELEASED';
      order.updatedAt = new Date().toISOString();
      await persistDb(db);
      return { state, order };
    }

    // CANCEL
    if (order.userSide === 'SELL') {
      const unlock = Math.min(wallet.locked, order.cryptoAmount);
      wallet.locked = Number((wallet.locked - unlock).toFixed(6));
      wallet.free = Number((wallet.free + unlock).toFixed(6));
    }
    const ad = state.p2pAds.find((a) => a.id === order.adId);
    if (ad) {
      ad.availableCrypto = Number((ad.availableCrypto + order.cryptoAmount).toFixed(6));
    }
    order.status = 'CANCELED';
    order.updatedAt = new Date().toISOString();
    await persistDb(db);
    return { state, order };
  });
}

export async function executeAiBotCycle(
  userId: string,
  preferredSymbol?: string
): Promise<{ order: OrderRecord; state: TradingState } | { error: string }> {
  return withUserLock(userId, async () => {
    const nowMs = Date.now();
    const lastBotRunAt = botExecutionCooldowns.get(userId) || 0;
    if (nowMs - lastBotRunAt < BOT_EXECUTION_COOLDOWN_MS) {
      const waitSecs = Math.max(1, Math.ceil((BOT_EXECUTION_COOLDOWN_MS - (nowMs - lastBotRunAt)) / 1000));
      return { error: `AI Bot cooldown active — wait ${waitSecs}s before executing the next cycle.` };
    }

    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);
    if (isUserAccountBlocked(state)) {
      state.botConfig.enabled = false;
      return { error: getAccountBlockedMessage(state) };
    }

    // Auto-stop cycle-backed trading once all active cycle targets (54%/56D, 24%/28D, 10%/14D, 4%/7D) are generated
    const existingCycles = state.fixedInvestments || [];
    if (existingCycles.length > 0) {
      const allTargetsCompleted = existingCycles.every((inv) => {
        if (inv.status === 'SETTLED') return true;
        const sched = generateAiBotCycleSchedule({
          accountUid: state.user.tradeEngineUid,
          contractNumber: inv.contractNumber,
          cycleDays: inv.cycleDays,
          principalUsdt: inv.principalUsdt,
          roiPct: inv.roiPct,
          adminFeePct: inv.adminFeePct,
          startedAtIso: inv.startedAt,
          nowMs,
          isSettled: false,
        });
        return sched.tradingStopped;
      });
      if (allTargetsCompleted) {
        state.botConfig.enabled = false;
        await persistDb(db);
        return {
          error:
            'Revenue target completed (54%/56D, 24%/28D, 10%/14D, or 4%/7D) — AI bot trading has automatically stopped. Start a new cycle to resume.',
        };
      }
    }

    const poolPairs =
      state.botConfig.activePairs.length > 0
        ? state.botConfig.activePairs
        : ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'BNBUSDT', 'AVAXUSDT', 'LINKUSDT', 'ADAUSDT', 'DOGEUSDT', 'SUIUSDT'];

    const nextCycle = state.botConfig.tradeCycleCount + 1;
    state.botConfig.tradeCycleCount = nextCycle;

    const chosenSymbol =
      preferredSymbol && poolPairs.includes(preferredSymbol)
        ? preferredSymbol
        : poolPairs[nextCycle % poolPairs.length];

    const ticker = getTicker(chosenSymbol) || getTicker('SOLUSDT')!;
    const notionalUsd = Math.max(25, Math.min(state.investmentControl.maxSingleOrderUsd, state.botConfig.allocationPerTradeUsd || 100));

    const usdtWallet = state.wallets.find((w) => w.asset === 'USDT');
    if (!usdtWallet || usdtWallet.free < notionalUsd) {
      return { error: 'Insufficient USDT balance in Spot Wallet for AI Bot allocation.' };
    }

    // Cryptographically randomized balanced spread outcome anchored to live market prices
    const isLossTrade = crypto.randomInt(0, 100) < 50;
    const magnitudePct = (15 + crypto.randomInt(0, 55)) / 100; // 0.15% to 0.70%
    const movePct = isLossTrade ? -magnitudePct : magnitudePct;

    const side: OrderSide = nextCycle % 2 === 0 ? 'SELL' : 'BUY';
    const orderType: OrderType = nextCycle % 3 === 0 ? 'MARKET' : 'LIMIT';

    const livePrice = ticker.price;
    const moveRatio = movePct / 100;
    const buyPrice = roundLivePrice(
      isLossTrade ? livePrice * (1 + Math.abs(moveRatio) / 2) : livePrice / (1 + moveRatio / 2)
    );
    const sellPrice = roundLivePrice(
      isLossTrade ? livePrice * (1 - Math.abs(moveRatio) / 2) : livePrice * (1 + moveRatio / 2)
    );
    const avgPrice = roundLivePrice((buyPrice + sellPrice) / 2);
    const filledQty = Number((notionalUsd / Math.max(0.00000001, buyPrice)).toFixed(8));
    const totalUsd = Number((buyPrice * filledQty).toFixed(2));
    const tradingFeeUsd = Number((totalUsd * 0.0006).toFixed(4));
    const platformFeeUsd = Number((totalUsd * 0.0004).toFixed(4));
    const feeUsd = Number((tradingFeeUsd + platformFeeUsd).toFixed(4));
    const grossProfitUsd = Number(((sellPrice - buyPrice) * filledQty).toFixed(2));
    const netProfitUsd = Number((grossProfitUsd - feeUsd).toFixed(2));
    const actualPnlPct = totalUsd > 0 ? Number(((netProfitUsd / totalUsd) * 100).toFixed(2)) : 0;

    usdtWallet.free = Math.max(0, Number((usdtWallet.free + netProfitUsd).toFixed(4)));

    const orderNumber = generateOrderNumber();
    const createdAt = new Date(Date.now() - 1800).toISOString();
    const executedAt = new Date().toISOString();
    const halfTradeFee = Number((tradingFeeUsd / 2).toFixed(4));
    const halfPlatFee = Number((platformFeeUsd / 2).toFixed(4));
    const halfFee = Number((halfTradeFee + halfPlatFee).toFixed(4));

    const order: OrderRecord = {
      id: `bot-${crypto.randomUUID()}`,
      orderNumber,
      symbol: ticker.symbol,
      displayPair: ticker.displayPair,
      baseAsset: ticker.baseAsset,
      quoteAsset: 'USDT',
      side,
      orderType,
      source: 'AI_BOT',
      status: 'FILLED',
      requestedQty: filledQty,
      filledQty,
      filledPct: 100,
      limitPrice: buyPrice,
      avgPrice,
      buyPrice,
      sellPrice,
      totalUsd,
      feeUsd,
      tradingFeeUsd,
      platformFeeUsd,
      feeAsset: 'USDT',
      grossProfitUsd,
      netProfitUsd,
      pnlPct: actualPnlPct,
      createdAt,
      executedAt,
      strategyName: state.botConfig.strategy,
      executionVenue: 'Trade Engine AI Quant Router (Live Market Feed)',
      fills: [
        {
          fillId: `FILL-${orderNumber.slice(4)}-BUY`,
          side: 'BUY',
          legLabel: 'Entry BUY Execution',
          price: buyPrice,
          qty: filledQty,
          feeUsd: halfFee,
          tradingFeeUsd: halfTradeFee,
          platformFeeUsd: halfPlatFee,
          liquidity: orderType === 'LIMIT' ? 'MAKER' : 'TAKER',
          timestamp: createdAt,
        },
        {
          fillId: `FILL-${orderNumber.slice(4)}-SELL`,
          side: 'SELL',
          legLabel: 'Exit SELL Execution',
          price: sellPrice,
          qty: filledQty,
          feeUsd: Number((feeUsd - halfFee).toFixed(4)),
          tradingFeeUsd: Number((tradingFeeUsd - halfTradeFee).toFixed(4)),
          platformFeeUsd: Number((platformFeeUsd - halfPlatFee).toFixed(4)),
          liquidity: 'TAKER',
          timestamp: executedAt,
        },
      ],
    };

    botExecutionCooldowns.set(userId, Date.now());
    state.botConfig.lastExecutionAt = executedAt;
    state.orders.unshift(order);
    if (state.orders.length > 25000) {
      state.orders = state.orders.slice(0, 25000);
    }
    await persistDb(db);
    return { order, state };
  });
}

export async function updateBotConfig(userId: string, patch: Partial<BotConfig>): Promise<TradingState | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const state = hydrateUserState(db.usersByEmail[email].state);
  const nextPairs =
    Array.isArray(patch.activePairs)
      ? patch.activePairs
          .filter((p): p is string => typeof p === 'string' && /^[A-Z0-9]{4,16}$/.test(p.toUpperCase()))
          .map((p) => p.toUpperCase())
          .slice(0, 45)
      : [];

  const allowedStrategies: BotConfig['strategy'][] = [
    'Adaptive AI Momentum',
    'Multi-Pair Grid Arbitrage',
    'Neural Mean Reversion',
    'Volatility Scalper',
  ];
  const allowedRiskModes: BotConfig['riskMode'][] = ['Balanced', 'Aggressive', 'Conservative'];

  state.botConfig = {
    ...state.botConfig,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : state.botConfig.enabled,
    strategy:
      typeof patch.strategy === 'string' && allowedStrategies.includes(patch.strategy as BotConfig['strategy'])
        ? (patch.strategy as BotConfig['strategy'])
        : state.botConfig.strategy,
    allocationPerTradeUsd:
      typeof patch.allocationPerTradeUsd === 'number' && Number.isFinite(patch.allocationPerTradeUsd)
        ? Math.max(25, Math.min(50_000, Number(patch.allocationPerTradeUsd.toFixed(2))))
        : state.botConfig.allocationPerTradeUsd,
    maxConcurrentPairs:
      typeof patch.maxConcurrentPairs === 'number' && Number.isFinite(patch.maxConcurrentPairs)
        ? Math.max(1, Math.min(45, Math.floor(patch.maxConcurrentPairs)))
        : state.botConfig.maxConcurrentPairs,
    riskMode:
      typeof patch.riskMode === 'string' && allowedRiskModes.includes(patch.riskMode as BotConfig['riskMode'])
        ? (patch.riskMode as BotConfig['riskMode'])
        : state.botConfig.riskMode,
    activePairs: nextPairs.length > 0 ? nextPairs : state.botConfig.activePairs,
  };
  await persistDb(db);
  return state;
}

export async function getAiBotYieldLedger(userId: string): Promise<{
  accountUid: string;
  caps: Record<InvestmentCycleDays, number>;
  schedules: AiBotCycleScheduleSnapshot[];
} | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const state = hydrateUserState(db.usersByEmail[email].state);
  const nowMs = Date.now();

  const schedules = (state.fixedInvestments || []).map((inv) =>
    generateAiBotCycleSchedule({
      accountUid: state.user.tradeEngineUid,
      contractNumber: inv.contractNumber,
      cycleDays: inv.cycleDays,
      principalUsdt: inv.principalUsdt,
      roiPct: inv.roiPct,
      adminFeePct: inv.adminFeePct,
      startedAtIso: inv.startedAt,
      strategyName: state.botConfig.strategy,
      activePairs: state.botConfig.activePairs,
      nowMs,
      isSettled: inv.status === 'SETTLED',
    })
  );

  return {
    accountUid: state.user.tradeEngineUid,
    caps: CYCLE_MAX_ROI_CAPS,
    schedules,
  };
}

export async function updateInvestmentControls(
  userId: string,
  patch: Partial<InvestmentControlConfig>
): Promise<TradingState | { error: string } | null> {
  const db = await ensureDbLoaded();
  if (!isSuperAdminInDb(db, userId)) {
    return { error: 'Super Admin authorization required to update Investment Control guardrails.' };
  }
  const email = db.emailById[userId];
  if (!email) return null;
  const state = hydrateUserState(db.usersByEmail[email].state);
  state.investmentControl = {
    maxSingleOrderUsd:
      typeof patch.maxSingleOrderUsd === 'number' && Number.isFinite(patch.maxSingleOrderUsd)
        ? Math.max(50, Math.min(10_000_000, patch.maxSingleOrderUsd))
        : state.investmentControl.maxSingleOrderUsd,
    dailyLossLimitUsd:
      typeof patch.dailyLossLimitUsd === 'number' && Number.isFinite(patch.dailyLossLimitUsd)
        ? Math.max(50, Math.min(10_000_000, patch.dailyLossLimitUsd))
        : state.investmentControl.dailyLossLimitUsd,
    maxPortfolioExposurePct:
      typeof patch.maxPortfolioExposurePct === 'number' && Number.isFinite(patch.maxPortfolioExposurePct)
        ? Math.max(5, Math.min(100, patch.maxPortfolioExposurePct))
        : state.investmentControl.maxPortfolioExposurePct,
    autoStopLossPct:
      typeof patch.autoStopLossPct === 'number' && Number.isFinite(patch.autoStopLossPct)
        ? Math.max(0.5, Math.min(50, patch.autoStopLossPct))
        : state.investmentControl.autoStopLossPct,
    autoTakeProfitPct:
      typeof patch.autoTakeProfitPct === 'number' && Number.isFinite(patch.autoTakeProfitPct)
        ? Math.max(0.5, Math.min(200, patch.autoTakeProfitPct))
        : state.investmentControl.autoTakeProfitPct,
    circuitBreakerEnabled:
      typeof patch.circuitBreakerEnabled === 'boolean'
        ? patch.circuitBreakerEnabled
        : state.investmentControl.circuitBreakerEnabled,
    confirmLargeOrders:
      typeof patch.confirmLargeOrders === 'boolean'
        ? patch.confirmLargeOrders
        : state.investmentControl.confirmLargeOrders,
  };
  await persistDb(db);
  return state;
}

export async function submitKyc(
  userId: string,
  payload: {
    country: string;
    documentType: KycDetails['documentType'];
    documentNumber: string;
    frontDocumentName?: string;
    frontDocumentDataUrl?: string;
    backDocumentName?: string;
    backDocumentDataUrl?: string;
  }
): Promise<{ state: TradingState } | { error: string }> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return { error: 'Account not found.' };
  const state = db.usersByEmail[email].state;

  const frontData = payload.frontDocumentDataUrl?.trim() || state.kyc.frontDocumentDataUrl;
  const frontName = payload.frontDocumentName?.trim() || state.kyc.frontDocumentName || 'identity-front';
  const backData = payload.backDocumentDataUrl?.trim() || state.kyc.backDocumentDataUrl;
  const backName = payload.backDocumentName?.trim() || state.kyc.backDocumentName || 'identity-back';

  if (!frontData || !backData) {
    return {
      error: 'Please upload both Front Page and Back Page images/documents of your identity proof.',
    };
  }

  const cleanDoc = payload.documentNumber.trim();
  const last4 = cleanDoc ? cleanDoc.slice(-4) : state.kyc.documentLast4 || '0000';
  const nowIso = new Date().toISOString();

  state.kyc = {
    ...state.kyc,
    status: 'PENDING',
    tier: 1,
    country: payload.country || state.kyc.country || 'United States',
    documentType: payload.documentType || state.kyc.documentType || 'Passport',
    documentLast4: last4,
    submittedAt: state.kyc.submittedAt || nowIso,
    updatedAt: nowIso,
    frontDocumentName: frontName,
    frontDocumentDataUrl: frontData,
    backDocumentName: backName,
    backDocumentDataUrl: backData,
    rejectionReason: null,
  };
  state.user.kycStatus = 'PENDING';
  state.user.kycTier = 1;
  await persistDb(db);
  return { state };
}

export async function setupKycAuthenticator(
  userId: string
): Promise<
  | {
      secret: string;
      otpauthUri: string;
      accountEmail: string;
      uid: string;
      alreadyEnabled: boolean;
    }
  | { error: string }
> {
  const authFeatureEnabled = await ensureGoogleAuthenticatorConfigLoaded();
  if (!authFeatureEnabled) {
    return {
      error: 'Google Authenticator is currently disabled by Platform Administrator.',
    };
  }
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const record = db.usersByEmail[email];
    const state = hydrateUserState(record.state) as InternalTradingState;

    if (!state.kycSecurity) {
      state.kycSecurity = {};
    }
    if (!state.kycSecurity.totpSecret) {
      state.kycSecurity.totpSecret = generateBase32Secret(20);
      state.kycSecurity.totpEnabled = false;
      await persistDb(db);
    }
    const alreadyEnabled = Boolean(state.kycSecurity.totpEnabled);
    // Never re-expose plaintext TOTP secret after 2FA has already been confirmed
    const secret = alreadyEnabled ? '' : state.kycSecurity.totpSecret;
    return {
      secret,
      otpauthUri: alreadyEnabled
        ? ''
        : buildOtpAuthUri({
            secret,
            accountEmail: state.user.email,
            uid: state.user.tradeEngineUid,
            issuer: 'Trade Engine',
          }),
      accountEmail: state.user.email,
      uid: state.user.tradeEngineUid,
      alreadyEnabled,
    };
  });
}

export async function confirmKycAuthenticator(
  userId: string,
  totpCode: string
): Promise<{ state: TradingState } | { error: string }> {
  const authFeatureEnabled = await ensureGoogleAuthenticatorConfigLoaded();
  if (!authFeatureEnabled) {
    return {
      error: 'Google Authenticator is currently disabled by Platform Administrator.',
    };
  }
  return withUserLock(userId, async () => {
    const totpKey = `totp:${userId}`;
    const lockErr = checkTrackerLockout(totpFailureTracker, totpKey);
    if (lockErr) return { error: lockErr };

    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state) as InternalTradingState;
    const secret = state.kycSecurity?.totpSecret;
    if (!secret) {
      return { error: 'Please generate your Google Authenticator setup key first.' };
    }
    if (!verifyTotpCode(secret, totpCode, 1)) {
      recordTrackerFailure(totpFailureTracker, totpKey, 5);
      return { error: 'Invalid 6-digit Google Authenticator code. Check your device clock and try again.' };
    }
    clearTrackerFailures(totpFailureTracker, totpKey);
    state.kycSecurity = {
      ...state.kycSecurity,
      totpSecret: secret,
      totpEnabled: true,
    };
    state.kyc.authenticatorEnabled = true;
    await persistDb(db);
    return { state };
  });
}

export async function verifyAndSaveKycWallets(
  userId: string,
  payload: {
    bep20WalletAddress?: string;
    totpCode: string;
  }
): Promise<{ state: TradingState } | { error: string }> {
  const authFeatureEnabled = await ensureGoogleAuthenticatorConfigLoaded();
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state) as InternalTradingState;

    const bep20Wallet = (payload.bep20WalletAddress ?? state.kyc.bep20WalletAddress ?? '').trim();

    if (!bep20Wallet) {
      return {
        error: 'Enter your BP20 (BEP20) Wallet Address before saving.',
      };
    }
    if (!isValidEvmAddress(bep20Wallet)) {
      return {
        error: 'BP20 (BEP20) Wallet Address must be a valid 42-character 0x... BSC/EVM address.',
      };
    }

    if (authFeatureEnabled) {
      const totpKey = `totp:${userId}`;
      const lockErr = checkTrackerLockout(totpFailureTracker, totpKey);
      if (lockErr) return { error: lockErr };

      const sec = state.kycSecurity;
      if (!sec?.totpEnabled || !sec?.totpSecret) {
        return { error: 'Please link and verify your Google Authenticator app first.' };
      }
      if (!verifyTotpCode(sec.totpSecret, payload.totpCode, 1)) {
        recordTrackerFailure(totpFailureTracker, totpKey, 5);
        return { error: 'Invalid 6-digit Google Authenticator OTP code.' };
      }
      clearTrackerFailures(totpFailureTracker, totpKey);
      state.kyc.authenticatorEnabled = true;
    }

    const normalizedWallet = normalizeEvmAddress(bep20Wallet);
    const nowIso = new Date().toISOString();
    state.kyc.bep20WalletAddress = normalizedWallet;
    state.kyc.walletUpdatedAt = nowIso;

    for (const entry of state.levelCommissions || []) {
      if (entry.status === 'PENDING_WALLET' && !entry.payoutWalletAddress) {
        entry.payoutWalletAddress = normalizedWallet;
      }
    }

    await persistDb(db);
    return { state };
  });
}

export async function claimReward(userId: string, rewardId: string): Promise<{ state: TradingState } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);

    if (state.user.role === 'SUPER_ADMIN' || state.user.tradeEngineUid === SUPER_ADMIN_UID) {
      return { error: 'Root Super Admin account cannot claim member rewards.' };
    }

    const reward = state.rewards.find((r) => r.id === rewardId);
    if (!reward) return { error: 'Reward not found.' };
    if (reward.claimed) return { error: 'Reward already claimed.' };

    const verifiedDepositedUsdt = state.walletTransactions
      .filter(
        (tx) =>
          tx.action === 'DEPOSIT' &&
          tx.asset === 'USDT' &&
          tx.status === 'COMPLETED' &&
          (tx.gateway === 'USDT_BEP20_ONCHAIN' ||
            tx.gateway === 'ONCHAIN_BEP20_YIELD_INVESTMENT' ||
            tx.gateway === 'SUPER_ADMIN_BACKOFFICE' ||
            Boolean(tx.onChainVerified))
      )
      .reduce((sum, tx) => sum + (Number(tx.netAmount ?? tx.amount) || 0), 0);

    if (verifiedDepositedUsdt < 100) {
      return {
        error: `Real verified BEP20 USDT deposit of at least 100.00 USDT is required before claiming USDT rewards (current verified deposits: ${verifiedDepositedUsdt.toFixed(2)} USDT).`,
      };
    }

    const filledOrdersCount = state.orders.filter((o) => o.status === 'FILLED').length;
    const aiBotOrdersCount = state.orders.filter(
      (o) => o.status === 'FILLED' && o.source === 'AI_BOT'
    ).length;

    if (reward.id === 'rew-2' && filledOrdersCount < 5) {
      return {
        error: `Requirement not met: execute at least 5 FILLED Spot or AI orders first (${filledOrdersCount}/5 completed).`,
      };
    }
    if (
      reward.id === 'rew-3' &&
      (state.botConfig.activePairs.length < 5 || aiBotOrdersCount < 1)
    ) {
      return {
        error: 'Requirement not met: activate Multi-Pair AI Bot across 5+ pairs and execute at least 1 AI Bot cycle first.',
      };
    }

    reward.claimed = true;
    const usdt = state.wallets.find((w) => w.asset === 'USDT');
    if (usdt) {
      usdt.free = Number((usdt.free + reward.rewardUsd).toFixed(2));
    }
    state.walletTransactions.unshift({
      id: `wtx-${crypto.randomUUID()}`,
      txNumber: generateOrderNumber('RWD'),
      action: 'DEPOSIT',
      gateway: 'REWARD_HUB',
      asset: 'USDT',
      networkOrMethod: reward.title,
      amount: reward.rewardUsd,
      fee: 0,
      netAmount: reward.rewardUsd,
      destinationAddress: state.user.tradeEngineUid,
      txHashOrRef: reward.id.toUpperCase(),
      status: 'COMPLETED',
      createdAt: new Date().toISOString(),
    });
    await persistDb(db);
    return { state };
  });
}

export async function createApiKey(
  userId: string,
  payload: { label: string; permissions: ('READ' | 'SPOT_TRADE' | 'AI_BOT')[]; ipWhitelist: string }
): Promise<{ state: TradingState; rawSecret: string } | { error: string }> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return { error: 'Account not found.' };
  const state = db.usersByEmail[email].state;

  const rawSecret = `te_sec_${crypto.randomBytes(20).toString('hex')}`;
  const key: ApiKeyRecord = {
    id: `key-${crypto.randomBytes(4).toString('hex')}`,
    label: payload.label.trim() || 'Trading API Key',
    apiKey: `te_live_${crypto.randomBytes(14).toString('hex')}`,
    secretPreview: `••••••••••••${rawSecret.slice(-4)}`,
    permissions: payload.permissions.length > 0 ? payload.permissions : ['READ'],
    ipWhitelist: payload.ipWhitelist.trim() || 'Any (Standard)',
    createdAt: new Date().toISOString(),
    lastUsedAt: 'Never',
  };
  state.apiKeys.unshift(key);
  await persistDb(db);
  return { state, rawSecret };
}

export async function revokeApiKey(userId: string, keyId: string): Promise<TradingState | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const state = db.usersByEmail[email].state;
  state.apiKeys = state.apiKeys.filter((k) => k.id !== keyId);
  await persistDb(db);
  return state;
}

export async function toggleFollowCoach(userId: string, coachId: string): Promise<TradingState | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const state = db.usersByEmail[email].state;
  if (state.followedCoachIds.includes(coachId)) {
    state.followedCoachIds = state.followedCoachIds.filter((id) => id !== coachId);
  } else {
    state.followedCoachIds.push(coachId);
  }
  await persistDb(db);
  return state;
}

export async function joinPricePool(userId: string): Promise<TradingState | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const state = db.usersByEmail[email].state;
  state.joinedPricePool = true;
  await persistDb(db);
  return state;
}

export async function walletTransfer(
  userId: string,
  payload: {
    asset: string;
    action: 'DEPOSIT' | 'WITHDRAW';
    amount: number;
    gateway?: string;
    network?: string;
    destinationAddress?: string;
  }
): Promise<{ state: TradingState; transaction: WalletTransaction } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const state = hydrateUserState(db.usersByEmail[email].state);
    if (isUserAccountBlocked(state)) {
      return { error: getAccountBlockedMessage(state) };
    }

    const cleanAsset = (payload.asset || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(cleanAsset)) {
      return { error: 'Invalid asset symbol.' };
    }
    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { error: 'Amount must be greater than zero.' };
    }
    if (amount > 1_000_000) {
      return { error: 'Maximum single wallet transfer limit is 1,000,000 units.' };
    }

    if (cleanAsset !== 'USDT') {
      return {
        error:
          'Only USDT (BEP20) mode is currently enabled for deposits and withdrawals. All other assets and payment gateways are temporarily disabled.',
      };
    }

    const gateway = (payload.gateway || cleanAsset).toUpperCase();
    const normalizedNetwork = (payload.network || '').trim().toUpperCase();
    const networkOrMethod = normalizedNetwork || 'BEP20';

    // Block unverified self-service deposits — deposits MUST be verified on-chain via BEP20 TxHash
    if (payload.action === 'DEPOSIT') {
      return {
        error:
          'Direct unverified deposits are blocked for security. Send USDT (BEP20) to the Company Deposit Address and submit your BNB Smart Chain TxHash for on-chain verification.',
      };
    }

    if (gateway !== 'CRYPTO' && gateway !== 'USDT') {
      return {
        error:
          'Only USDT (BEP20) crypto withdrawals are currently enabled. Other withdrawal gateways are temporarily disabled.',
      };
    }
    if (normalizedNetwork && normalizedNetwork !== 'BEP20') {
      return {
        error:
          'Only USDT BEP20 (BNB Smart Chain) mode is available for withdrawals. Other networks are temporarily disabled.',
      };
    }

    const wallet = state.wallets.find((w) => w.asset === cleanAsset);
    if (!wallet) {
      return { error: `Insufficient ${cleanAsset} balance.` };
    }

    // WITHDRAWAL — Active Smart Yield Returns plan is mandatory for EVERY ID across the system
    if (!hasActiveSmartYieldPlan(state.fixedInvestments)) {
      const minRequired = getMinRequiredSmartYieldUsdt(state.fixedInvestments, 10);
      const pendingComm = Number((state.networkStats.pendingLevelCommissionUsdt || 0).toFixed(2));
      return {
        error:
          pendingComm > 0
            ? `Withdrawals are locked because your Smart Yield Returns plan is inactive. Reinvest at least ${minRequired.toFixed(2)} USDT in Smart Yield Returns to reactivate your ID, release your ${pendingComm.toFixed(2)} USDT pending commissions, and unlock withdrawals.`
            : `Withdrawals are locked because your ID does not have an active Smart Yield Returns plan. Reinvest at least ${minRequired.toFixed(2)} USDT in Smart Yield Returns to reactivate your ID and unlock withdrawals.`,
      };
    }

    const rawDest = (payload.destinationAddress || '').trim();
    if (!rawDest || !isValidEvmAddress(rawDest)) {
      return { error: 'Please enter a valid 42-character 0x... USDT (BEP20) destination address.' };
    }
    const destinationAddress = normalizeEvmAddress(rawDest);

    const fee = 1.0;

    if (amount <= fee) {
      return { error: `Withdrawal amount must exceed the gateway/network fee (${fee} ${cleanAsset}).` };
    }
    if (wallet.free < amount) {
      return { error: `Insufficient ${cleanAsset} balance. Available: ${wallet.free.toFixed(6)} ${cleanAsset}.` };
    }

    wallet.free = Number((wallet.free - amount).toFixed(6));
    const netAmount = Number((amount - fee).toFixed(6));

    const pool = Math.max(0, Number(state.networkStats.settledWithdrawablePoolUsdt) || 0);
    if (pool > 0) {
      const deductedVolume = Number(Math.min(amount, pool).toFixed(2));
      state.networkStats.settledWithdrawablePoolUsdt = Number(
        Math.max(0, pool - deductedVolume).toFixed(2)
      );
      state.networkStats.withdrawnPrincipalUsdt = Number(
        ((state.networkStats.withdrawnPrincipalUsdt || 0) + deductedVolume).toFixed(2)
      );
    }

    const tx: WalletTransaction = {
      id: `wtx-${crypto.randomUUID()}`,
      txNumber: generateOrderNumber('TX'),
      action: 'WITHDRAW',
      gateway,
      asset: cleanAsset,
      networkOrMethod,
      amount,
      fee,
      netAmount,
      destinationAddress,
      txHashOrRef:
        gateway === 'CRYPTO'
          ? `0x${crypto.randomBytes(20).toString('hex')}`
          : `WD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      status: 'COMPLETED',
      createdAt: new Date().toISOString(),
    };

    state.walletTransactions.unshift(tx);
    syncAllNetworkMetrics(db);
    await persistDb(db);
    return { state, transaction: tx };
  });
}

/* ========================= FIXED RETURNS BUSINESS PLAN & NETWORK ENGINE ========================= */
const ACHIEVER_RANK_KEYS = ['ruby', 'emerald', 'sapphire', 'titanium', 'crown'] as const;

function syncAllNetworkMetrics(db: DatabaseSchema): boolean {
  const allRecords = Object.values(db.usersByEmail);
  if (allRecords.length === 0) return false;

  const byId = new Map<string, StoredUserRecord>();
  const byUid = new Map<string, StoredUserRecord>();
  const childrenMap = new Map<string, StoredUserRecord[]>();
  let changed = false;

  for (const r of allRecords) {
    r.state = hydrateUserState(r.state);
    byId.set(r.id, r);
    byUid.set(r.state.user.tradeEngineUid.toUpperCase(), r);
    const cyclePrincipalSum = Number(
      (r.state.fixedInvestments || [])
        .reduce((sum, inv) => sum + (Number.isFinite(inv.principalUsdt) ? inv.principalUsdt : 0), 0)
        .toFixed(2)
    );
    const withdrawnPrincipal = Math.max(0, Number(r.state.networkStats.withdrawnPrincipalUsdt) || 0);
    const liveSelfVol = Math.max(0, Number((cyclePrincipalSum - withdrawnPrincipal).toFixed(2)));
    if (r.state.networkStats.selfInvestmentUsdt !== liveSelfVol) {
      r.state.networkStats.selfInvestmentUsdt = liveSelfVol;
      changed = true;
    }
    const pendingLevelSum = Number(
      (r.state.levelCommissions || [])
        .filter(
          (c) =>
            c.status === 'PENDING_REINVESTMENT' ||
            c.status === 'PENDING_WALLET' ||
            c.status === 'PENDING_PAYOUT'
        )
        .reduce((sum, c) => sum + (Number.isFinite(c.netCommissionUsdt) ? c.netCommissionUsdt : 0), 0)
        .toFixed(2)
    );
    if ((r.state.networkStats.pendingLevelCommissionUsdt || 0) !== pendingLevelSum) {
      r.state.networkStats.pendingLevelCommissionUsdt = pendingLevelSum;
      changed = true;
    }
  }

  for (const r of allRecords) {
    const sponsorId =
      r.state.user.referredByUserId ||
      (r.state.user.referredByUid
        ? byUid.get(r.state.user.referredByUid.toUpperCase())?.id
        : undefined);
    if (!sponsorId || sponsorId === r.id || !byId.has(sponsorId)) continue;
    const arr = childrenMap.get(sponsorId) || [];
    arr.push(r);
    childrenMap.set(sponsorId, arr);
  }

  const collectLegSubtree = (
    legRoot: StoredUserRecord,
    rootOwnerId: string
  ): { volume: number; members: StoredUserRecord[] } => {
    const visited = new Set<string>([rootOwnerId, legRoot.id]);
    const queue: Array<{ rec: StoredUserRecord; depth: number }> = [{ rec: legRoot, depth: 1 }];
    const members: StoredUserRecord[] = [];
    let volume = 0;

    while (queue.length > 0) {
      const { rec, depth } = queue.shift()!;
      members.push(rec);
      volume += rec.state.networkStats.selfInvestmentUsdt || 0;
      if (depth < 12) {
        for (const child of childrenMap.get(rec.id) || []) {
          if (!visited.has(child.id)) {
            visited.add(child.id);
            queue.push({ rec: child, depth: depth + 1 });
          }
        }
      }
    }
    return { volume: Number(volume.toFixed(2)), members };
  };

  // Pass 1: Update direct referral counts & Strong/Weaker leg volumes dynamically (supports deductions)
  const legsByOwnerId = new Map<string, Array<{ volume: number; members: StoredUserRecord[] }>>();

  for (const owner of allRecords) {
    const directs = childrenMap.get(owner.id) || [];
    const legs = directs
      .map((d) => collectLegSubtree(d, owner.id))
      .sort((a, b) => b.volume - a.volume || b.members.length - a.members.length);
    legsByOwnerId.set(owner.id, legs);

    const liveDirectCount = directs.length;
    const liveStrongVol = legs[0]?.volume ?? 0;
    const liveWeakVol = Number(
      legs
        .slice(1)
        .reduce((s, l) => s + l.volume, 0)
        .toFixed(2)
    );

    if (liveDirectCount !== (owner.state.networkStats.directReferrals || 0) || (owner.state.invitedCount || 0) !== liveDirectCount) {
      owner.state.networkStats.directReferrals = liveDirectCount;
      owner.state.invitedCount = liveDirectCount;
      changed = true;
    }
    if (owner.state.networkStats.strongLegVolumeUsdt !== liveStrongVol) {
      owner.state.networkStats.strongLegVolumeUsdt = liveStrongVol;
      changed = true;
    }
    if (owner.state.networkStats.weakerLegVolumeUsdt !== liveWeakVol) {
      owner.state.networkStats.weakerLegVolumeUsdt = liveWeakVol;
      changed = true;
    }
  }

  // Pass 2: Propagate rank achievers (Ruby -> Crown) up Strong Leg vs Weaker Legs iteratively
  for (let pass = 0; pass < 5; pass += 1) {
    for (const owner of allRecords) {
      const legs = legsByOwnerId.get(owner.id) || [];
      const strongMembers = legs[0]?.members ?? [];
      const weakMembers = legs.slice(1).flatMap((l) => l.members);

      const hasRank = (m: StoredUserRecord, rankId: string): boolean => {
        if (m.state.networkStats.claimedRankIds.includes(rankId)) return true;
        const tier = RANK_REWARD_TIERS.find((t) => t.id === rankId);
        if (!tier) return false;
        return isRankQualified(tier, {
          selfInvestmentUsdt: m.state.networkStats.selfInvestmentUsdt,
          strongLegVolumeUsdt: m.state.networkStats.strongLegVolumeUsdt,
          weakerLegVolumeUsdt: m.state.networkStats.weakerLegVolumeUsdt,
          strongLegAchievers: m.state.networkStats.strongLegAchievers,
          weakerLegAchievers: m.state.networkStats.weakerLegAchievers,
          admin: m.state.businessPlanAdmin,
          claimedRankIds: m.state.networkStats.claimedRankIds,
          rankConsumedVolumeUsdt: m.state.networkStats.rankConsumedVolumeUsdt,
        });
      };

      for (const rk of ACHIEVER_RANK_KEYS) {
        const liveStrongCount = strongMembers.filter((m) => hasRank(m, rk)).length;
        const liveWeakCount = weakMembers.filter((m) => hasRank(m, rk)).length;
        if (liveStrongCount > (owner.state.networkStats.strongLegAchievers[rk] || 0)) {
          owner.state.networkStats.strongLegAchievers[rk] = liveStrongCount;
          changed = true;
        }
        if (liveWeakCount > (owner.state.networkStats.weakerLegAchievers[rk] || 0)) {
          owner.state.networkStats.weakerLegAchievers[rk] = liveWeakCount;
          changed = true;
        }
      }
    }
  }

  return changed;
}

function materializeCycleOrderFromBlueprint(
  bp: CycleTradeBlueprint,
  cycleId: string,
  principalUsdt: number
): OrderRecord {
  const ticker = getTicker(bp.symbol) || getTicker('BTCUSDT')!;
  const liveSpotPrice = ticker.price > 0 ? ticker.price : 100;
  const absMoveRatio = Math.max(0.0038, Math.abs(bp.priceMovePct) / 100);

  let buyPrice: number;
  let sellPrice: number;

  if (bp.isLoss) {
    buyPrice = roundLivePrice(liveSpotPrice * (1 + absMoveRatio / 2));
    sellPrice = roundLivePrice(liveSpotPrice * (1 - absMoveRatio / 2));
    if (sellPrice >= buyPrice) {
      sellPrice = roundLivePrice(buyPrice * 0.995);
    }
  } else {
    buyPrice = roundLivePrice(liveSpotPrice / (1 + absMoveRatio / 2));
    sellPrice = roundLivePrice(liveSpotPrice * (1 + absMoveRatio / 2));
    if (sellPrice <= buyPrice) {
      sellPrice = roundLivePrice(buyPrice * 1.005);
    }
  }

  // Clamp within realistic live 24h market range if available while keeping exact directional spread
  const priceDiff = Math.abs(sellPrice - buyPrice);
  const feeRateCombined = 0.001; // 0.06% trading fee + 0.04% platform fee = 0.10%

  const targetNet = bp.targetNetProfitUsd;
  const minSpotNotional = Math.max(5, Number((principalUsdt * 0.14).toFixed(2)));
  const estNotional = bp.isLoss
    ? Math.max(minSpotNotional, Math.abs(targetNet) / (absMoveRatio + feeRateCombined))
    : Math.max(minSpotNotional, Math.abs(targetNet) / Math.max(0.0025, absMoveRatio - feeRateCombined));

  const tradingFeeUsd = Number((estNotional * 0.0006).toFixed(4));
  const platformFeeUsd = Number((estNotional * 0.0004).toFixed(4));
  const feeUsd = Number((tradingFeeUsd + platformFeeUsd).toFixed(4));

  const desiredGross = bp.isLoss
    ? Math.min(-0.01, Number((targetNet + feeUsd).toFixed(4)))
    : Math.max(0.01, Number((targetNet + feeUsd).toFixed(4)));

  const filledQty = Number(
    (Math.abs(desiredGross) / Math.max(0.00000001, priceDiff)).toFixed(8)
  );
  const totalUsd = Number(Math.max(5, buyPrice * filledQty).toFixed(2));
  const grossProfitUsd = Number(((sellPrice - buyPrice) * filledQty).toFixed(2));
  const netProfitUsd = Number((grossProfitUsd - feeUsd).toFixed(2));
  const pnlPct = totalUsd > 0 ? Number(((netProfitUsd / totalUsd) * 100).toFixed(2)) : 0;
  const avgPrice = roundLivePrice((buyPrice + sellPrice) / 2);

  const createdAt = new Date(bp.entryAtMs).toISOString();
  const executedAt = new Date(bp.exitAtMs).toISOString();
  const halfTradeFee = Number((tradingFeeUsd / 2).toFixed(4));
  const halfPlatFee = Number((platformFeeUsd / 2).toFixed(4));
  const halfFee = Number((halfTradeFee + halfPlatFee).toFixed(4));

  return {
    id: bp.id,
    orderNumber: bp.orderNumber,
    symbol: ticker.symbol,
    displayPair: ticker.displayPair,
    baseAsset: ticker.baseAsset,
    quoteAsset: 'USDT',
    side: bp.side,
    orderType: bp.orderType,
    source: 'AI_BOT',
    status: 'FILLED',
    requestedQty: filledQty,
    filledQty,
    filledPct: 100,
    limitPrice: buyPrice,
    avgPrice,
    buyPrice,
    sellPrice,
    totalUsd,
    feeUsd,
    tradingFeeUsd,
    platformFeeUsd,
    feeAsset: 'USDT',
    grossProfitUsd,
    netProfitUsd,
    pnlPct,
    createdAt,
    executedAt,
    strategyName: bp.strategyName,
    executionVenue: `Trade Engine Live Market Router · Cycle ${bp.cycleContractNumber} (Day ${bp.day}/${bp.cycleDays})`,
    cycleId,
    cycleContractNumber: bp.cycleContractNumber,
    cycleDay: bp.day,
    cycleTotalDays: bp.cycleDays,
    fills: [
      {
        fillId: `FILL-${bp.orderNumber.slice(4)}-BUY`,
        side: 'BUY',
        legLabel: 'Entry BUY (Live Market)',
        price: buyPrice,
        qty: filledQty,
        feeUsd: halfFee,
        tradingFeeUsd: halfTradeFee,
        platformFeeUsd: halfPlatFee,
        liquidity: bp.orderType === 'LIMIT' ? 'MAKER' : 'TAKER',
        timestamp: createdAt,
      },
      {
        fillId: `FILL-${bp.orderNumber.slice(4)}-SELL`,
        side: 'SELL',
        legLabel: 'Exit SELL (Live Market)',
        price: sellPrice,
        qty: filledQty,
        feeUsd: Number((feeUsd - halfFee).toFixed(4)),
        tradingFeeUsd: Number((tradingFeeUsd - halfTradeFee).toFixed(4)),
        platformFeeUsd: Number((platformFeeUsd - halfPlatFee).toFixed(4)),
        liquidity: 'TAKER',
        timestamp: executedAt,
      },
    ],
  };
}

function syncCycleTradingOrdersForUser(state: TradingState, nowMs = Date.now()): boolean {
  const cycles = state.fixedInvestments || [];
  if (cycles.length === 0) return false;

  const existingIds = new Set(state.orders.map((o) => o.id));
  const newlyExecuted: OrderRecord[] = [];

  for (const inv of cycles) {
    const isSettled = inv.status === 'SETTLED';
    const blueprints = generateCycleTradeBlueprints({
      accountUid: state.user.tradeEngineUid,
      contractNumber: inv.contractNumber,
      cycleDays: inv.cycleDays,
      principalUsdt: inv.principalUsdt,
      roiPct: inv.roiPct,
      adminFeePct: inv.adminFeePct,
      startedAtIso: inv.startedAt,
      strategyName: state.botConfig.strategy,
      activePairs: state.botConfig.activePairs,
      nowMs,
      isSettled,
    });

    for (const bp of blueprints) {
      if (!isSettled && bp.exitAtMs > nowMs) continue;
      if (existingIds.has(bp.id)) continue;
      existingIds.add(bp.id);
      newlyExecuted.push(materializeCycleOrderFromBlueprint(bp, inv.id, inv.principalUsdt));
    }
  }

  if (newlyExecuted.length === 0) return false;

  state.orders = [...newlyExecuted, ...state.orders]
    .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
    .slice(0, 25000);

  state.botConfig.tradeCycleCount = (state.botConfig.tradeCycleCount || 0) + newlyExecuted.length;
  state.botConfig.lastExecutionAt = newlyExecuted[0]?.executedAt || new Date(nowMs).toISOString();
  return true;
}

function distributeUplineLevelCommissions(
  db: DatabaseSchema,
  investorRecord: StoredUserRecord,
  order: FixedInvestmentOrder
): void {
  if (order.commissionDistributed) return;
  order.commissionDistributed = true;

  const grossYieldProfit = Math.max(
    0,
    Number((order.grossReturnUsdt - order.principalUsdt).toFixed(4))
  );
  if (grossYieldProfit <= 0) return;

  const byId = new Map<string, StoredUserRecord>();
  const byUid = new Map<string, StoredUserRecord>();
  for (const r of Object.values(db.usersByEmail)) {
    byId.set(r.id, r);
    byUid.set(r.state.user.tradeEngineUid.toUpperCase(), r);
  }

  const visited = new Set<string>([investorRecord.id]);
  let current: StoredUserRecord | undefined = investorRecord;
  const paidAtIso = new Date().toISOString();

  for (let level = 1; level <= 12; level += 1) {
    const sponsorId: string | undefined = current?.state.user.referredByUserId;
    const sponsorUid: string | undefined = current?.state.user.referredByUid;
    const sponsor: StoredUserRecord | undefined =
      (sponsorId ? byId.get(sponsorId) : undefined) ||
      (sponsorUid ? byUid.get(sponsorUid.toUpperCase()) : undefined);

    if (!sponsor || visited.has(sponsor.id)) break;
    visited.add(sponsor.id);
    current = sponsor;

    const sponsorState = hydrateUserState(sponsor.state);
    const rule = LEVEL_COMMISSION_RULES.find((r) => r.level === level);
    if (!rule) continue;

    const grossComm = Number(((grossYieldProfit * rule.commissionPct) / 100).toFixed(4));
    if (grossComm <= 0) continue;

    const txNumber = generateOrderNumber('LVR');
    if (!Array.isArray(sponsorState.levelCommissions)) {
      sponsorState.levelCommissions = [];
    }

    const adminFeePct = sponsorState.businessPlanAdmin.adminDeductionEnabled
      ? sponsorState.businessPlanAdmin.adminDeductionPct
      : 0;
    const feeUsdt = Number(((grossComm * adminFeePct) / 100).toFixed(4));
    const netComm = Number(Math.max(0, grossComm - feeUsdt).toFixed(4));
    if (netComm <= 0) continue;

    const sponsorBlocked = isUserAccountBlocked(sponsorState);
    if (sponsorBlocked) {
      sponsorState.networkStats.pendingLevelCommissionUsdt = Number(
        ((sponsorState.networkStats.pendingLevelCommissionUsdt || 0) + netComm).toFixed(2)
      );

      const blockedEntry: LevelRoiCommissionRecord = {
        id: `lrc-${crypto.randomUUID()}`,
        txNumber,
        createdAt: paidAtIso,
        level,
        commissionPct: rule.commissionPct,
        fromUserId: investorRecord.id,
        fromUid: investorRecord.state.user.tradeEngineUid,
        fromName: investorRecord.state.user.fullName,
        contractNumber: order.contractNumber,
        cycleDays: order.cycleDays,
        investedPrincipalUsdt: order.principalUsdt,
        tradingRoiPct: order.roiPct,
        generatedTradingProfitUsdt: Number(grossYieldProfit.toFixed(2)),
        grossCommissionUsdt: grossComm,
        adminFeePct,
        adminFeeUsdt: feeUsdt,
        netCommissionUsdt: netComm,
        status: 'PENDING_REINVESTMENT',
        payoutStatus: 'HELD_INACTIVE',
        note: `Held — Account is currently BLOCKED by Admin. Level ${level} (${rule.commissionPct}%) ROI-on-ROI auto-withdrawal is suspended until unblocked.`,
      };
      sponsorState.levelCommissions.unshift(blockedEntry);
      continue;
    }

    const sponsorActive = hasActiveSmartYieldPlan(sponsorState.fixedInvestments);
    const bscCfg = getCurrentBscTreasuryConfigSync();
    const useOnChainBsc = Boolean(
      bscCfg.enabled && normalizeEvmAddress(bscCfg.companyDepositAddress)
    );

    if (!sponsorActive) {
      sponsorState.networkStats.pendingLevelCommissionUsdt = Number(
        ((sponsorState.networkStats.pendingLevelCommissionUsdt || 0) + netComm).toFixed(2)
      );

      const pendingEntry: LevelRoiCommissionRecord = {
        id: `lrc-${crypto.randomUUID()}`,
        txNumber,
        createdAt: paidAtIso,
        level,
        commissionPct: rule.commissionPct,
        fromUserId: investorRecord.id,
        fromUid: investorRecord.state.user.tradeEngineUid,
        fromName: investorRecord.state.user.fullName,
        contractNumber: order.contractNumber,
        cycleDays: order.cycleDays,
        investedPrincipalUsdt: order.principalUsdt,
        tradingRoiPct: order.roiPct,
        generatedTradingProfitUsdt: Number(grossYieldProfit.toFixed(2)),
        grossCommissionUsdt: grossComm,
        adminFeePct,
        adminFeeUsdt: feeUsdt,
        netCommissionUsdt: netComm,
        status: 'PENDING_REINVESTMENT',
        payoutStatus: 'HELD_INACTIVE',
        note: `Held Pending — Active Smart Yield Returns plan required to receive Level ${level} (${rule.commissionPct}%) ROI-on-ROI. Reinvest to activate ID and release all pending commissions.`,
      };
      sponsorState.levelCommissions.unshift(pendingEntry);
      continue;
    }

    if (useOnChainBsc) {
      const targetWallet = resolveMemberRealBep20Wallet(sponsorState);
      sponsorState.networkStats.pendingLevelCommissionUsdt = Number(
        ((sponsorState.networkStats.pendingLevelCommissionUsdt || 0) + netComm).toFixed(2)
      );

      if (!targetWallet) {
        const missingWalletEntry: LevelRoiCommissionRecord = {
          id: `lrc-${crypto.randomUUID()}`,
          txNumber,
          createdAt: paidAtIso,
          level,
          commissionPct: rule.commissionPct,
          fromUserId: investorRecord.id,
          fromUid: investorRecord.state.user.tradeEngineUid,
          fromName: investorRecord.state.user.fullName,
          contractNumber: order.contractNumber,
          cycleDays: order.cycleDays,
          investedPrincipalUsdt: order.principalUsdt,
          tradingRoiPct: order.roiPct,
          generatedTradingProfitUsdt: Number(grossYieldProfit.toFixed(2)),
          grossCommissionUsdt: grossComm,
          adminFeePct,
          adminFeeUsdt: feeUsdt,
          netCommissionUsdt: netComm,
          status: 'PENDING_WALLET',
          payoutStatus: 'MISSING_WALLET',
          note: `Pending — BEP20 wallet address not updated in Level-Wise section. Awaiting Admin manual payment.`,
        };
        sponsorState.levelCommissions.unshift(missingWalletEntry);
        continue;
      }

      const queuedEntry: LevelRoiCommissionRecord = {
        id: `lrc-${crypto.randomUUID()}`,
        txNumber,
        createdAt: paidAtIso,
        level,
        commissionPct: rule.commissionPct,
        fromUserId: investorRecord.id,
        fromUid: investorRecord.state.user.tradeEngineUid,
        fromName: investorRecord.state.user.fullName,
        contractNumber: order.contractNumber,
        cycleDays: order.cycleDays,
        investedPrincipalUsdt: order.principalUsdt,
        tradingRoiPct: order.roiPct,
        generatedTradingProfitUsdt: Number(grossYieldProfit.toFixed(2)),
        grossCommissionUsdt: grossComm,
        adminFeePct,
        adminFeeUsdt: feeUsdt,
        netCommissionUsdt: netComm,
        status: 'PENDING_PAYOUT',
        payoutStatus: 'QUEUED_ONCHAIN',
        payoutWalletAddress: targetWallet,
        note: `Automatic Level ${level} (${rule.commissionPct}%) ROI-on-ROI queued for instant BEP20 USDT payout to ${targetWallet.slice(0, 8)}...${targetWallet.slice(-6)}`,
      };
      sponsorState.levelCommissions.unshift(queuedEntry);
      continue;
    }

    let sponsorUsdt = sponsorState.wallets.find((w) => w.asset === 'USDT');
    if (!sponsorUsdt) {
      sponsorUsdt = { asset: 'USDT', name: 'Tether USD', free: 0, locked: 0, avgBuyPrice: 1 };
      sponsorState.wallets.push(sponsorUsdt);
    }
    sponsorUsdt.free = Number((sponsorUsdt.free + netComm).toFixed(4));

    sponsorState.networkStats.totalLevelCommissionUsdt = Number(
      ((sponsorState.networkStats.totalLevelCommissionUsdt || 0) + netComm).toFixed(2)
    );
    sponsorState.referralEarningsUsd = Number(
      ((sponsorState.referralEarningsUsd || 0) + netComm).toFixed(2)
    );

    const creditedEntry: LevelRoiCommissionRecord = {
      id: `lrc-${crypto.randomUUID()}`,
      txNumber,
      createdAt: paidAtIso,
      level,
      commissionPct: rule.commissionPct,
      fromUserId: investorRecord.id,
      fromUid: investorRecord.state.user.tradeEngineUid,
      fromName: investorRecord.state.user.fullName,
      contractNumber: order.contractNumber,
      cycleDays: order.cycleDays,
      investedPrincipalUsdt: order.principalUsdt,
      tradingRoiPct: order.roiPct,
      generatedTradingProfitUsdt: Number(grossYieldProfit.toFixed(2)),
      grossCommissionUsdt: grossComm,
      adminFeePct,
      adminFeeUsdt: feeUsdt,
      netCommissionUsdt: netComm,
      status: 'CREDITED',
      payoutStatus: 'WALLET_SETTLED',
      note: `Instant Level ${level} (${rule.commissionPct}%) ROI-on-ROI on $${grossYieldProfit.toFixed(2)} ${order.cycleDays}D profit`,
    };
    sponsorState.levelCommissions.unshift(creditedEntry);

    sponsorState.walletTransactions.unshift({
      id: `wtx-${crypto.randomUUID()}`,
      txNumber,
      action: 'DEPOSIT',
      gateway: 'LEVEL_ROI_COMMISSION',
      asset: 'USDT',
      networkOrMethod: `Instant L${level} ROI-on-ROI (${rule.commissionPct}%) · ${investorRecord.state.user.tradeEngineUid}`,
      amount: grossComm,
      fee: feeUsdt,
      netAmount: netComm,
      destinationAddress: sponsorState.user.tradeEngineUid,
      txHashOrRef: order.contractNumber,
      status: 'COMPLETED',
      createdAt: paidAtIso,
    });
  }
}

function releasePendingCommissionsOnActivation(
  state: TradingState,
  releasedAtIso: string
): { releasedCount: number; releasedUsdt: number } {
  const pendingEntries = (state.levelCommissions || []).filter(
    (c) => c.status === 'PENDING_REINVESTMENT'
  );
  if (pendingEntries.length === 0) {
    return { releasedCount: 0, releasedUsdt: 0 };
  }

  const bscCfg = getCurrentBscTreasuryConfigSync();
  const useOnChainBsc = Boolean(
    bscCfg.enabled && normalizeEvmAddress(bscCfg.companyDepositAddress)
  );

  let totalGross = 0;
  let totalFee = 0;
  let totalNet = 0;

  if (useOnChainBsc) {
    const targetWallet = resolveMemberRealBep20Wallet(state);
    for (const entry of pendingEntries) {
      entry.releasedAt = releasedAtIso;
      totalNet += Number(entry.netCommissionUsdt) || 0;
      if (targetWallet) {
        entry.status = 'PENDING_PAYOUT';
        entry.payoutStatus = 'QUEUED_ONCHAIN';
        entry.payoutWalletAddress = targetWallet;
        entry.note = `Released on Smart Yield reinvestment — Queued for automatic BEP20 USDT payout to ${targetWallet.slice(0, 8)}...${targetWallet.slice(-6)}`;
      } else {
        entry.status = 'PENDING_WALLET';
        entry.payoutStatus = 'MISSING_WALLET';
        entry.note = `Released on Smart Yield reinvestment — BEP20 wallet not updated. Pending Admin manual payment.`;
      }
    }
    return { releasedCount: pendingEntries.length, releasedUsdt: Number(totalNet.toFixed(2)) };
  }

  for (const entry of pendingEntries) {
    entry.status = 'CREDITED';
    entry.payoutStatus = 'WALLET_SETTLED';
    entry.releasedAt = releasedAtIso;
    entry.note = `Released on Smart Yield Returns reinvestment (${formatCycleDurationLabel(entry.cycleDays, 'short')} L${entry.level} ${entry.commissionPct}%)`;
    totalGross += Number(entry.grossCommissionUsdt) || 0;
    totalFee += Number(entry.adminFeeUsdt) || 0;
    totalNet += Number(entry.netCommissionUsdt) || 0;
  }

  totalGross = Number(totalGross.toFixed(4));
  totalFee = Number(totalFee.toFixed(4));
  totalNet = Number(totalNet.toFixed(4));

  let usdtWallet = state.wallets.find((w) => w.asset === 'USDT');
  if (!usdtWallet) {
    usdtWallet = { asset: 'USDT', name: 'Tether USD', free: 0, locked: 0, avgBuyPrice: 1 };
    state.wallets.push(usdtWallet);
  }
  usdtWallet.free = Number((usdtWallet.free + totalNet).toFixed(4));

  state.networkStats.totalLevelCommissionUsdt = Number(
    ((state.networkStats.totalLevelCommissionUsdt || 0) + totalNet).toFixed(2)
  );
  state.referralEarningsUsd = Number(
    ((state.referralEarningsUsd || 0) + totalNet).toFixed(2)
  );

  state.walletTransactions.unshift({
    id: `wtx-${crypto.randomUUID()}`,
    txNumber: generateOrderNumber('REL'),
    action: 'DEPOSIT',
    gateway: 'PENDING_COMMISSION_RELEASE',
    asset: 'USDT',
    networkOrMethod: `Auto-Released Pending Team ROI (${pendingEntries.length} ${pendingEntries.length === 1 ? 'entry' : 'entries'})`,
    amount: totalGross,
    fee: totalFee,
    netAmount: totalNet,
    destinationAddress: state.user.tradeEngineUid,
    txHashOrRef: `REL-${pendingEntries.length}-COMMISSIONS`,
    status: 'COMPLETED',
    createdAt: releasedAtIso,
  });

  return { releasedCount: pendingEntries.length, releasedUsdt: Number(totalNet.toFixed(2)) };
}

function executeOrderSettlementInternal(
  _db: DatabaseSchema,
  ownerRecord: StoredUserRecord,
  order: FixedInvestmentOrder,
  onChainPayout?: {
    txHash: string;
    destinationAddress: string;
    fromHotWallet?: string;
    paidAtIso?: string;
  }
): void {
  const state = hydrateUserState(ownerRecord.state);
  const asset = order.token === 'USDC' ? 'USDC' : 'USDT';
  let wallet = state.wallets.find((w) => w.asset === asset);
  if (!wallet) {
    wallet = { asset, name: asset === 'USDC' ? 'USD Coin' : 'Tether USD', free: 0, locked: 0, avgBuyPrice: 1 };
    state.wallets.push(wallet);
  }

  // Only credit internal USDT wallet if settled internally (not already pushed directly on-chain to user's external BEP20 wallet)
  if (!onChainPayout) {
    wallet.free = Number((wallet.free + order.netReturnUsdt).toFixed(4));
  }

  const settledIso = onChainPayout?.paidAtIso || new Date().toISOString();
  order.status = 'SETTLED';
  order.settledAt = settledIso;

  if (asset === 'USDT') {
    state.networkStats.settledWithdrawablePoolUsdt = Number(
      ((state.networkStats.settledWithdrawablePoolUsdt || 0) + order.principalUsdt).toFixed(2)
    );
  }

  // Ensure all 8-10 daily trades across every day of the settled cycle are materialized in Order History
  syncCycleTradingOrdersForUser(state, Date.now());

  const autoPayoutTarget =
    onChainPayout?.destinationAddress ||
    order.originDepositWalletAddress?.trim() ||
    state.verifiedOriginBep20Wallet?.trim() ||
    state.kyc.bep20WalletAddress?.trim() ||
    state.kyc.selfCryptoWalletAddress?.trim() ||
    order.initiatorWalletAddress;
  order.autoPayoutWalletAddress = autoPayoutTarget;

  if (onChainPayout) {
    order.payoutStatus = 'ONCHAIN_PAID';
    order.payoutTxHash = onChainPayout.txHash;
    order.payoutPaidAt = settledIso;
    order.payoutError = undefined;
  } else {
    order.payoutStatus = 'WALLET_SETTLED';
  }

  ownerRecord.state = state;
  const payoutModeLabel = onChainPayout
    ? 'BEP20 On-Chain Origin Wallet Payout'
    : order.originDepositWalletAddress?.trim()
    ? 'Origin BEP20 Wallet Auto-Payout'
    : state.kyc.bep20WalletAddress?.trim()
    ? 'BP20 Wallet Auto-Payout'
    : state.kyc.selfCryptoWalletAddress?.trim()
    ? `${state.kyc.selfCryptoNetwork || 'Self'} Wallet Auto-Payout`
    : 'Smart Yield Returns Auto-Return';

  state.walletTransactions.unshift({
    id: `wtx-${crypto.randomUUID()}`,
    txNumber: generateOrderNumber(onChainPayout ? 'BSC' : 'SYR'),
    action: onChainPayout ? 'WITHDRAW' : 'DEPOSIT',
    gateway: onChainPayout ? 'BSC_ONCHAIN_PAYOUT' : 'SMART_YIELD_RETURNS',
    asset,
    networkOrMethod: `${formatCycleDurationLabel(order.cycleDays, 'full')} ${payoutModeLabel}`,
    amount: order.grossReturnUsdt,
    fee: Number((order.grossReturnUsdt - order.netReturnUsdt).toFixed(2)),
    netAmount: order.netReturnUsdt,
    destinationAddress: autoPayoutTarget,
    txHashOrRef: onChainPayout ? onChainPayout.txHash : order.smartContractAddress,
    senderWalletAddress: onChainPayout?.fromHotWallet,
    onChainVerified: Boolean(onChainPayout),
    status: 'COMPLETED',
    createdAt: settledIso,
  });
}

function autoSettleMaturedCycles(db: DatabaseSchema): boolean {
  const nowMs = Date.now();
  const bscCfg = getCurrentBscTreasuryConfigSync();
  const useOnChainQueue = Boolean(bscCfg.enabled && normalizeEvmAddress(bscCfg.companyDepositAddress));
  let anyOrdersGenerated = false;
  let hasMatured = false;

  for (const rec of Object.values(db.usersByEmail)) {
    rec.state = hydrateUserState(rec.state);
    if (isUserAccountBlocked(rec.state)) {
      continue;
    }
    if (syncCycleTradingOrdersForUser(rec.state, nowMs)) {
      anyOrdersGenerated = true;
    }
    if (rec.state.fixedInvestments.some((ord) => ord.status === 'ACTIVE' && new Date(ord.maturesAt).getTime() <= nowMs)) {
      hasMatured = true;
    }
  }
  if (!hasMatured) return anyOrdersGenerated;

  syncAllNetworkMetrics(db);
  let settledAny = false;
  let queuedAny = false;
  for (const rec of Object.values(db.usersByEmail)) {
    if (isUserAccountBlocked(rec.state)) {
      continue;
    }
    for (const ord of rec.state.fixedInvestments) {
      if (ord.status === 'ACTIVE' && new Date(ord.maturesAt).getTime() <= nowMs) {
        if (useOnChainQueue) {
          if (
            ord.payoutStatus !== 'READY_FOR_PAYOUT' &&
            ord.payoutStatus !== 'ONCHAIN_PAID' &&
            ord.payoutStatus !== 'PAYOUT_FAILED'
          ) {
            ord.payoutStatus = 'READY_FOR_PAYOUT';
            queuedAny = true;
          }
        } else {
          executeOrderSettlementInternal(db, rec, ord);
          settledAny = true;
        }
      }
    }
  }
  if (settledAny) {
    syncAllNetworkMetrics(db);
  }
  return anyOrdersGenerated || settledAny || queuedAny;
}

export async function runBackgroundCycleSettlement(): Promise<boolean> {
  const db = await ensureDbLoaded();
  const changed = autoSettleMaturedCycles(db);
  if (changed) {
    await persistDb(db);
  }
  return changed;
}

export async function investInFixedPlan(
  userId: string,
  payload: { cycleDays: InvestmentCycleDays; amountUsdt: number; token?: 'USDT' | 'USDC' }
): Promise<
  | {
      state: TradingState;
      order: FixedInvestmentOrder;
      releasedPendingCommissionsUsdt: number;
      releasedPendingCommissionsCount: number;
    }
  | { error: string }
> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const record = db.usersByEmail[email];
    if (!record) return { error: 'Account not found.' };
    const state = hydrateUserState(record.state);
    if (isUserAccountBlocked(state)) {
      return { error: getAccountBlockedMessage(state) };
    }

    const plan = FIXED_INVESTMENT_PLANS.find((p) => p.cycleDays === Number(payload.cycleDays));
    if (!plan) return { error: 'Unsupported fixed return cycle.' };

    if (!isCycleUnlockedForUser(plan.cycleDays, state.fixedInvestments)) {
      const unlockStatus = getCycleUnlockStatus(state.fixedInvestments);
      if (plan.cycleDays === 14 && !unlockStatus.unlocked14) {
        return {
          error:
            '14-Day cycle is currently locked. Complete at least one 56-Day or 28-Day cycle first to unlock 14 Days.',
        };
      }
      if (plan.cycleDays === 7 && !unlockStatus.unlocked7) {
        return {
          error:
            '7-Day cycle is currently locked. Complete a 56-Day or 28-Day cycle and then finish a 14-Day cycle to unlock 7 Days.',
        };
      }
    }

    const token: 'USDT' = 'USDT';
    const principal = Number(payload.amountUsdt);
    const highestPreviousPrincipal = getHighestPreviousInvestmentUsdt(state.fixedInvestments);
    const minRequiredUsdt = getMinRequiredSmartYieldUsdt(state.fixedInvestments, plan.minInvestmentUsdt);

    if (!Number.isFinite(principal) || principal < plan.minInvestmentUsdt) {
      return {
        error: `Minimum investment for ${formatCycleDurationLabel(plan.cycleDays, 'full')} cycle is ${plan.minInvestmentUsdt} USDT.`,
      };
    }
    if (highestPreviousPrincipal > 0 && principal < minRequiredUsdt) {
      return {
        error: `Reinvestment amount cannot be lower than your previous Smart Yield Returns investment (${highestPreviousPrincipal.toFixed(2)} USDT). Your next investment must be equal to or greater than ${minRequiredUsdt.toFixed(2)} USDT.`,
      };
    }
    if (principal > 1_000_000) {
      return { error: 'Maximum single Smart Yield Returns cycle allocation is 1,000,000 USDT.' };
    }

    const wallet = state.wallets.find((w) => w.asset === 'USDT');
    if (!wallet || wallet.free < principal) {
      return {
        error: `Insufficient USDT balance. Available: ${(wallet?.free ?? 0).toFixed(2)} USDT.`,
      };
    }

    wallet.free = Number((wallet.free - principal).toFixed(4));

    const effectiveRoiPct = getCappedCycleRoiPct(plan.cycleDays, plan.roiPct + plan.bonusPct);
    const grossProfit = Number(((principal * effectiveRoiPct) / 100).toFixed(2));
    const grossReturnUsdt = Number((principal + grossProfit).toFixed(2));
    const adminFeePct = state.businessPlanAdmin.adminDeductionEnabled
      ? state.businessPlanAdmin.adminDeductionPct
      : 0;
    const adminFeeUsdt = Number(((grossProfit * adminFeePct) / 100).toFixed(2));
    const netReturnUsdt = Number((grossReturnUsdt - adminFeeUsdt).toFixed(2));

    const verifiedOriginWallet = normalizeEvmAddress(state.verifiedOriginBep20Wallet);
    const kycBep20Wallet = normalizeEvmAddress(state.kyc.bep20WalletAddress);
    const originWalletSource: 'ONCHAIN_DEPOSIT' | 'KYC_BEP20' | 'FALLBACK' = verifiedOriginWallet
      ? 'ONCHAIN_DEPOSIT'
      : kycBep20Wallet
      ? 'KYC_BEP20'
      : 'FALLBACK';

    const initiatorWalletAddress =
      verifiedOriginWallet ||
      kycBep20Wallet ||
      state.kyc.selfCryptoWalletAddress?.trim() ||
      state.depositAddresses.find((d) => d.asset === 'USDT' && (d.network === 'BEP20' || d.network === 'ERC20'))?.address ||
      state.depositAddresses.find((d) => d.asset === 'USDT')?.address ||
      `0x${deterministicHash(`${state.user.id}:evm`, 40, '0123456789abcdef')}`;

    const now = new Date();
    const maturesAt = new Date(now.getTime() + getCycleDurationMs(plan.cycleDays));
    const contractNumber = generateOrderNumber('SYR');

    const order: FixedInvestmentOrder = {
      id: `finv-${crypto.randomUUID()}`,
      contractNumber,
      cycleDays: plan.cycleDays,
      token,
      principalUsdt: Number(principal.toFixed(2)),
      roiPct: effectiveRoiPct,
      grossReturnUsdt,
      adminFeePct,
      netReturnUsdt,
      initiatorWalletAddress,
      originDepositWalletAddress: verifiedOriginWallet || kycBep20Wallet || initiatorWalletAddress,
      originDepositTxHash: state.verifiedOriginDepositTxHash,
      originWalletSource,
      smartContractAddress: `0x7a9e${deterministicHash(`syr:${contractNumber}`, 36, '0123456789abcdef')}`,
      status: 'ACTIVE',
      startedAt: now.toISOString(),
      maturesAt: maturesAt.toISOString(),
      commissionDistributed: false,
      payoutStatus: 'PENDING_MATURITY',
    };

    state.fixedInvestments.unshift(order);
    state.botConfig.enabled = true;

    // User is now active in Smart Yield Returns — auto-release any pending held team commissions!
    const released = releasePendingCommissionsOnActivation(state, now.toISOString());

    syncCycleTradingOrdersForUser(state, now.getTime());
    syncAllNetworkMetrics(db);
    // Instant 12-level ROI-on-ROI distribution on investment across all timeframes
    distributeUplineLevelCommissions(db, record, order);
    syncAllNetworkMetrics(db);
    await persistDb(db);
    // Fire instant automatic BEP20 Level-Wise ROI-on-ROI payout worker in the background
    void runAutoOnChainLevelRoiPayoutWorker().catch((err) => {
      console.error('Instant Level ROI auto-payout worker error:', err);
    });
    return {
      state,
      order,
      releasedPendingCommissionsUsdt: released.releasedUsdt,
      releasedPendingCommissionsCount: released.releasedCount,
    };
  });
}

export async function getBep20WalletBalances(rawAddress: string): Promise<
  | {
      address: string;
      network: BscNetworkMode;
      chainId: number;
      usdtContractAddress: string;
      usdtBalance: number;
      bnbBalance: number;
      blockNumber: number;
    }
  | { error: string }
> {
  const normalized = normalizeEvmAddress(rawAddress);
  if (!normalized) {
    return { error: 'Invalid BEP20 wallet address.' };
  }
  try {
    const config = await ensureBscTreasuryConfigLoaded();
    return await fetchAddressBep20Balances(config, normalized);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : 'Unable to fetch BEP20 wallet balance from BNB Smart Chain.',
    };
  }
}

export async function investInFixedPlanFromOnChainDeposit(
  userId: string,
  payload: { cycleDays: InvestmentCycleDays; txHash: string }
): Promise<
  | {
      state: TradingState;
      order: FixedInvestmentOrder | null;
      transaction: WalletTransaction;
      capturedOriginWallet: string;
      creditedUsdt: number;
      confirmations: number;
      explorerUrl: string;
      releasedPendingCommissionsUsdt: number;
      releasedPendingCommissionsCount: number;
      warning?: string;
    }
  | { error: string; pendingConfirmations?: boolean }
> {
  const cleanTxHash = (payload.txHash || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(cleanTxHash)) {
    return { error: 'Please provide a valid 66-character BNB Smart Chain TxHash (starting with 0x).' };
  }
  if (inFlightTxHashes.has(cleanTxHash)) {
    return { error: 'This transaction is currently being verified. Please wait a moment.' };
  }
  inFlightTxHashes.add(cleanTxHash);
  try {
    return await withUserLock(userId, async () => {
      const config = await ensureBscTreasuryConfigLoaded();
      const companyAddr = normalizeEvmAddress(config.companyDepositAddress);
      if (!config.enabled || !companyAddr) {
        return {
          error:
            'Real Company BEP20 Deposit Address is not configured yet. Ask Super Admin to configure it in Admin Back Office -> BSC Treasury & T-1 Payouts.',
        };
      }

      const db = await ensureDbLoaded(isCloudSqlConfigured());
      const email = db.emailById[userId];
      if (!email || !db.usersByEmail[email]) {
        return { error: 'Account not found.' };
      }
      const record = db.usersByEmail[email];
      if (isUserAccountBlocked(hydrateUserState(record.state))) {
        return { error: getAccountBlockedMessage(record.state) };
      }

      const plan = FIXED_INVESTMENT_PLANS.find((p) => p.cycleDays === Number(payload.cycleDays));
      if (!plan) return { error: 'Unsupported fixed return cycle.' };

      // Global replay / double-credit protection across all accounts
      for (const rec of Object.values(db.usersByEmail)) {
        const dupTx = (rec.state.walletTransactions || []).find(
          (tx) => tx.txHashOrRef && tx.txHashOrRef.toLowerCase() === cleanTxHash
        );
        if (dupTx) {
          return {
            error: `Transaction ${cleanTxHash.slice(0, 14)}... has already been verified and processed (${dupTx.txNumber}).`,
          };
        }
        const dupOrder = (rec.state.fixedInvestments || []).find(
          (inv) => inv.originDepositTxHash && inv.originDepositTxHash.toLowerCase() === cleanTxHash
        );
        if (dupOrder) {
          return {
            error: `Transaction ${cleanTxHash.slice(0, 14)}... is already linked to contract ${dupOrder.contractNumber}.`,
          };
        }
      }

      const verification = await verifyBep20UsdtTransferOnChain(config, cleanTxHash, companyAddr, 5);
      if (!verification.ok) {
        const isPending = /not found on BNB Smart Chain yet|confirmation\(s\)\. Waiting/i.test(
          verification.error
        );
        return { error: verification.error, pendingConfirmations: isPending };
      }

      const { fromAddress, toAddress, amountUsdt, blockNumber, confirmations, txHash, explorerUrl } =
        verification.data;

      const state = hydrateUserState(record.state);
      const now = new Date();
      const nowIso = now.toISOString();

      // Always auto-save the exact connected / deposit wallet address as Profile Withdrawal & Auto-Return address
      state.verifiedOriginBep20Wallet = fromAddress;
      state.verifiedOriginDepositTxHash = txHash;
      state.kyc.bep20WalletAddress = fromAddress;
      state.kyc.selfCryptoWalletAddress = fromAddress;
      state.kyc.selfCryptoNetwork = 'BEP20';
      state.kyc.walletUpdatedAt = nowIso;

      for (const entry of state.levelCommissions || []) {
        if (entry.status === 'PENDING_WALLET' && !entry.payoutWalletAddress) {
          entry.payoutWalletAddress = fromAddress;
        }
      }

      const depositTx: WalletTransaction = {
        id: `wtx-${crypto.randomUUID()}`,
        txNumber: generateOrderNumber('BSC'),
        action: 'DEPOSIT',
        gateway: 'USDT_BEP20_ONCHAIN',
        asset: 'USDT',
        networkOrMethod:
          config.network === 'BSC_TESTNET'
            ? 'BSC Testnet (BEP20 Wealth Plan Direct)'
            : 'BNB Smart Chain (BEP20 Wealth Plan Direct)',
        amount: amountUsdt,
        fee: 0,
        netAmount: amountUsdt,
        destinationAddress: toAddress,
        senderWalletAddress: fromAddress,
        txHashOrRef: txHash,
        onChainVerified: true,
        onChainBlockNumber: blockNumber,
        onChainConfirmations: confirmations,
        status: 'COMPLETED',
        createdAt: nowIso,
      };
      state.walletTransactions.unshift(depositTx);

      let wallet = state.wallets.find((w) => w.asset === 'USDT');
      if (!wallet) {
        wallet = { asset: 'USDT', name: 'Tether USD', free: 0, locked: 0, avgBuyPrice: 1 };
        state.wallets.push(wallet);
      }

      // Validate cycle unlock & Equal-or-Higher floor before locking into Smart Yield Returns
      const highestPreviousPrincipal = getHighestPreviousInvestmentUsdt(state.fixedInvestments);
      const minRequiredUsdt = getMinRequiredSmartYieldUsdt(state.fixedInvestments, plan.minInvestmentUsdt);
      const cycleUnlocked = isCycleUnlockedForUser(plan.cycleDays, state.fixedInvestments);

      if (!cycleUnlocked || amountUsdt < minRequiredUsdt || amountUsdt > 1_000_000) {
        // Credit verified USDT safely to Spot Wallet so on-chain deposit is never lost
        wallet.free = Number((wallet.free + amountUsdt).toFixed(6));
        record.state = state;
        await persistDb(db);

        const warning = !cycleUnlocked
          ? `Verified +${amountUsdt.toFixed(2)} USDT deposit & saved ${fromAddress} to Profile, and credited funds to your Spot USDT Wallet because the ${plan.cycleDays}-Day cycle is currently locked.`
          : `Verified +${amountUsdt.toFixed(2)} USDT deposit & saved ${fromAddress} to Profile, and credited funds to your Spot USDT Wallet because the Smart Yield minimum is ${minRequiredUsdt.toFixed(2)} USDT${highestPreviousPrincipal > 0 ? ` (previous highest: ${highestPreviousPrincipal.toFixed(2)} USDT)` : ''}.`;

        return {
          state,
          order: null,
          transaction: depositTx,
          capturedOriginWallet: fromAddress,
          creditedUsdt: amountUsdt,
          confirmations,
          explorerUrl,
          releasedPendingCommissionsUsdt: 0,
          releasedPendingCommissionsCount: 0,
          warning,
        };
      }

      const principal = Number(amountUsdt.toFixed(2));
      const effectiveRoiPct = getCappedCycleRoiPct(plan.cycleDays, plan.roiPct + plan.bonusPct);
      const grossProfit = Number(((principal * effectiveRoiPct) / 100).toFixed(2));
      const grossReturnUsdt = Number((principal + grossProfit).toFixed(2));
      const adminFeePct = state.businessPlanAdmin.adminDeductionEnabled
        ? state.businessPlanAdmin.adminDeductionPct
        : 0;
      const adminFeeUsdt = Number(((grossProfit * adminFeePct) / 100).toFixed(2));
      const netReturnUsdt = Number((grossReturnUsdt - adminFeeUsdt).toFixed(2));

      const maturesAt = new Date(now.getTime() + getCycleDurationMs(plan.cycleDays));
      const contractNumber = generateOrderNumber('SYR');

      const order: FixedInvestmentOrder = {
        id: `finv-${crypto.randomUUID()}`,
        contractNumber,
        cycleDays: plan.cycleDays,
        token: 'USDT',
        principalUsdt: principal,
        roiPct: effectiveRoiPct,
        grossReturnUsdt,
        adminFeePct,
        netReturnUsdt,
        initiatorWalletAddress: fromAddress,
        originDepositWalletAddress: fromAddress,
        originDepositTxHash: txHash,
        originWalletSource: 'ONCHAIN_DEPOSIT',
        smartContractAddress: `0x7a9e${deterministicHash(`syr:${contractNumber}`, 36, '0123456789abcdef')}`,
        status: 'ACTIVE',
        startedAt: nowIso,
        maturesAt: maturesAt.toISOString(),
        commissionDistributed: false,
        payoutStatus: 'PENDING_MATURITY',
      };

      state.fixedInvestments.unshift(order);
      state.botConfig.enabled = true;

      const dust = Number((amountUsdt - principal).toFixed(6));
      if (dust > 0) {
        wallet.free = Number((wallet.free + dust).toFixed(6));
      }

      const released = releasePendingCommissionsOnActivation(state, nowIso);
      syncCycleTradingOrdersForUser(state, now.getTime());
      syncAllNetworkMetrics(db);
      distributeUplineLevelCommissions(db, record, order);
      syncAllNetworkMetrics(db);
      record.state = state;
      await persistDb(db);

      void runAutoOnChainLevelRoiPayoutWorker().catch((err) => {
        console.error('Instant Level ROI auto-payout worker error:', err);
      });

      return {
        state,
        order,
        transaction: depositTx,
        capturedOriginWallet: fromAddress,
        creditedUsdt: amountUsdt,
        confirmations,
        explorerUrl,
        releasedPendingCommissionsUsdt: released.releasedUsdt,
        releasedPendingCommissionsCount: released.releasedCount,
      };
    });
  } finally {
    inFlightTxHashes.delete(cleanTxHash);
  }
}

export async function settleFixedInvestment(
  userId: string,
  orderId: string,
  simulateMaturity = false,
  callerIsAdmin = false
): Promise<{ state: TradingState; order: FixedInvestmentOrder } | { error: string }> {
  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email) return { error: 'Account not found.' };
    const record = db.usersByEmail[email];
    if (!record) return { error: 'Account not found.' };
    const state = hydrateUserState(record.state);
    if (isUserAccountBlocked(state)) {
      return {
        error: callerIsAdmin
          ? `Account ${state.user.tradeEngineUid} is currently BLOCKED. Unblock the account before settling Wealth Plan cycles or processing payouts.`
          : getAccountBlockedMessage(state),
      };
    }

    const order = state.fixedInvestments.find((o) => o.id === orderId);
    if (!order) return { error: 'Smart Yield Returns position not found.' };
    if (order.status === 'SETTLED') return { error: 'This Smart Yield Returns position has already been settled.' };

    const allowForceSettle = Boolean(simulateMaturity) && (callerIsAdmin || isSuperAdminInDb(db, userId));
    const matured = new Date(order.maturesAt).getTime() <= Date.now();
    if (!matured && !allowForceSettle) {
      return {
        error:
          'Smart Yield Returns cycle has not reached maturity yet. Early force-settlement is restricted to Super Admin.',
      };
    }

    syncAllNetworkMetrics(db);
    executeOrderSettlementInternal(db, record, order);
    syncAllNetworkMetrics(db);
    await persistDb(db);
    return { state, order };
  });
}

const inFlightRankClaims = new Set<string>();

async function executeHotWalletRankPayout(params: {
  config: BscTreasuryConfig;
  targetWallet: string;
  amountUsdt: number;
}): Promise<
  | {
      ok: true;
      txHash: string;
      fromAddress: string;
      toAddress: string;
      amountUsdt: number;
      blockNumber: number;
      explorerUrl: string;
    }
  | { ok: false; error: string }
> {
  const expectedHotWallet = normalizeEvmAddress(RANK_HOT_WALLET_ADDRESS);
  const signer = getHotWalletSignerInfo();
  if (!signer.configured || !signer.signerAddress) {
    let balanceNote = '';
    try {
      const bal = await fetchAddressBep20Balances(params.config, expectedHotWallet);
      balanceNote = ` Live Hot Wallet (${expectedHotWallet}) balance: ${bal.usdtBalance.toFixed(2)} USDT / ${bal.bnbBalance.toFixed(5)} BNB.`;
    } catch {
      balanceNote = '';
    }
    return {
      ok: false,
      error: `Trade Engine Hot Wallet (${expectedHotWallet}) signing key (BSC_HOT_WALLET_PRIVATE_KEY) is not configured in server Secrets.${balanceNote}`,
    };
  }
  if (normalizeEvmAddress(signer.signerAddress) !== expectedHotWallet) {
    return {
      ok: false,
      error: `Configured BSC_HOT_WALLET_PRIVATE_KEY signer (${signer.signerAddress}) does not match Trade Engine Hot Wallet (${expectedHotWallet}). Update BSC_HOT_WALLET_PRIVATE_KEY to sign from ${expectedHotWallet}.`,
    };
  }
  const dispatchRes = await dispatchBep20UsdtPayoutFromHotWallet(
    params.config,
    params.targetWallet,
    params.amountUsdt
  );
  if (!dispatchRes.ok) {
    return { ok: false, error: dispatchRes.error };
  }
  return {
    ok: true,
    txHash: dispatchRes.data.txHash,
    fromAddress: dispatchRes.data.fromAddress,
    toAddress: dispatchRes.data.toAddress,
    amountUsdt: dispatchRes.data.amountUsdt,
    blockNumber: dispatchRes.data.blockNumber,
    explorerUrl: dispatchRes.data.explorerUrl,
  };
}

export async function claimRankReward(
  userId: string,
  rankId: string
): Promise<
  | {
      state: TradingState;
      netInstantUsdt: number;
      txHash: string;
      fromHotWallet: string;
      toWalletAddress: string;
      explorerUrl: string;
    }
  | { error: string }
> {
  const flightKey = `${userId}:INSTANT:${rankId}`;
  if (inFlightRankClaims.has(flightKey)) {
    return { error: 'Rank reward claim is already processing from Hot Wallet. Please wait...' };
  }
  inFlightRankClaims.add(flightKey);
  try {
    return await withUserLock(userId, async () => {
      const db = await ensureDbLoaded();
      const email = db.emailById[userId];
      if (!email) return { error: 'Account not found.' };
      const record = db.usersByEmail[email];
      if (!record) return { error: 'Account not found.' };
      syncAllNetworkMetrics(db);
      const state = hydrateUserState(record.state);
      if (isUserAccountBlocked(state)) {
        return { error: getAccountBlockedMessage(state) };
      }

      if (!hasActiveSmartYieldPlan(state.fixedInvestments)) {
        const minRequired = getMinRequiredSmartYieldUsdt(state.fixedInvestments, 10);
        return {
          error: `Active Smart Yield Returns investment required to receive Rank Income. Reinvest at least ${minRequired.toFixed(2)} USDT in Smart Yield Returns to activate your ID and claim rank rewards.`,
        };
      }

      const tier = RANK_REWARD_TIERS.find((r) => r.id === rankId);
      if (!tier) return { error: 'Invalid rank reward tier.' };

      if (state.networkStats.claimedRankIds.includes(rankId)) {
        return { error: `${tier.name} has already been achieved and claimed. Ranks cannot be re-claimed.` };
      }

      const qualified = isRankQualified(tier, {
        selfInvestmentUsdt: state.networkStats.selfInvestmentUsdt,
        strongLegVolumeUsdt: state.networkStats.strongLegVolumeUsdt,
        weakerLegVolumeUsdt: state.networkStats.weakerLegVolumeUsdt,
        strongLegAchievers: state.networkStats.strongLegAchievers,
        weakerLegAchievers: state.networkStats.weakerLegAchievers,
        admin: state.businessPlanAdmin,
        claimedRankIds: state.networkStats.claimedRankIds,
        rankConsumedVolumeUsdt: state.networkStats.rankConsumedVolumeUsdt,
      });

      if (!qualified) {
        const freshVol = computeFreshRankLegVolumes({
          strongLegVolumeUsdt: state.networkStats.strongLegVolumeUsdt,
          weakerLegVolumeUsdt: state.networkStats.weakerLegVolumeUsdt,
          rankConsumedVolumeUsdt: state.networkStats.rankConsumedVolumeUsdt,
          claimedRankIds: state.networkStats.claimedRankIds,
        });
        return {
          error: `Not yet qualified for ${tier.name}. Fresh Strong/Weaker leg volume is $${freshVol.freshStrongLegUsdt.toFixed(0)} / $${freshVol.freshWeakerLegUsdt.toFixed(0)} (previous rank volumes are excluded).`,
        };
      }

      const targetWallet = resolveMemberRealBep20Wallet(state);
      if (!targetWallet) {
        return {
          error: `Please save your BEP20 Payout Wallet (0x...) in KYC or My Earnings first so ${tier.name} Instant Reward can be transferred directly from Trade Engine Hot Wallet (${RANK_HOT_WALLET_ADDRESS}).`,
        };
      }

      const grossInstant =
        tier.id === 'silver' ? state.businessPlanAdmin.silverInstantUsdt : tier.instantRewardUsdt;
      const adminFeePct = state.businessPlanAdmin.adminDeductionEnabled
        ? state.businessPlanAdmin.adminDeductionPct
        : 0;
      const feeUsdt = Number(((grossInstant * adminFeePct) / 100).toFixed(2));
      const netInstantUsdt = Number((grossInstant - feeUsdt).toFixed(2));

      const config = await ensureBscTreasuryConfigLoaded();
      const payoutRes = await executeHotWalletRankPayout({
        config,
        targetWallet,
        amountUsdt: netInstantUsdt,
      });
      if (!payoutRes.ok) {
        return { error: payoutRes.error };
      }

      const nowIso = new Date().toISOString();
      const txNumber = generateOrderNumber('RNK');

      state.networkStats.claimedRankIds.push(rankId);
      if (tier.requirementType === 'VOLUME' && tier.requiredVolumeUsdt) {
        state.networkStats.rankConsumedVolumeUsdt = Number(
          ((state.networkStats.rankConsumedVolumeUsdt || 0) + tier.requiredVolumeUsdt).toFixed(2)
        );
      }
      state.networkStats.totalRankRewardsUsdt = Number(
        (state.networkStats.totalRankRewardsUsdt + netInstantUsdt).toFixed(2)
      );

      if (!state.networkStats.rankBonusProgress) {
        state.networkStats.rankBonusProgress = {};
      }
      const existingProgress: RankBonusProgressEntry = state.networkStats.rankBonusProgress[rankId] || {
        weeklyClaimedCount: 0,
        lastWeeklyClaimedAt: null,
        dailyClaimedCount: 0,
        lastDailyClaimedAt: null,
      };
      state.networkStats.rankBonusProgress[rankId] = {
        ...existingProgress,
        instantTxHash: payoutRes.txHash,
        instantClaimedAt: nowIso,
      };

      if (!Array.isArray(state.networkStats.rankBonusClaims)) {
        state.networkStats.rankBonusClaims = [];
      }
      const claimRecord: RankBonusClaimRecord = {
        id: `rbc-${crypto.randomUUID()}`,
        txNumber,
        rankId,
        rankName: tier.name,
        bonusType: 'INSTANT',
        grossAmountUsdt: grossInstant,
        adminFeePct,
        adminFeeUsdt: feeUsdt,
        netAmountUsdt: netInstantUsdt,
        fromHotWallet: payoutRes.fromAddress,
        toWalletAddress: targetWallet,
        txHash: payoutRes.txHash,
        explorerUrl: payoutRes.explorerUrl,
        claimedAt: nowIso,
      };
      state.networkStats.rankBonusClaims.unshift(claimRecord);

      state.walletTransactions.unshift({
        id: `wtx-${crypto.randomUUID()}`,
        txNumber,
        action: 'WITHDRAW',
        gateway: 'RANK_REWARD_ONCHAIN_PAYOUT',
        asset: 'USDT',
        networkOrMethod: `${tier.name} Instant Reward · Hot Wallet BEP20`,
        amount: grossInstant,
        fee: feeUsdt,
        netAmount: netInstantUsdt,
        destinationAddress: targetWallet,
        senderWalletAddress: payoutRes.fromAddress,
        txHashOrRef: payoutRes.txHash,
        onChainVerified: true,
        onChainBlockNumber: payoutRes.blockNumber,
        status: 'COMPLETED',
        createdAt: nowIso,
      });

      syncAllNetworkMetrics(db);
      await persistDb(db, [record.id]);
      return {
        state,
        netInstantUsdt,
        txHash: payoutRes.txHash,
        fromHotWallet: payoutRes.fromAddress,
        toWalletAddress: targetWallet,
        explorerUrl: payoutRes.explorerUrl,
      };
    });
  } finally {
    inFlightRankClaims.delete(flightKey);
  }
}

export async function claimRankPeriodicBonus(
  userId: string,
  rankId: string,
  bonusType: 'WEEKLY' | 'DAILY'
): Promise<
  | {
      state: TradingState;
      bonusType: 'WEEKLY' | 'DAILY';
      netBonusUsdt: number;
      txHash: string;
      fromHotWallet: string;
      toWalletAddress: string;
      explorerUrl: string;
      cycleIndex: number;
    }
  | { error: string }
> {
  const cleanType: 'WEEKLY' | 'DAILY' = bonusType === 'DAILY' ? 'DAILY' : 'WEEKLY';
  const flightKey = `${userId}:${cleanType}:${rankId}`;
  if (inFlightRankClaims.has(flightKey)) {
    return { error: `${cleanType} rank bonus claim is already in progress from Hot Wallet.` };
  }
  inFlightRankClaims.add(flightKey);
  try {
    return await withUserLock(userId, async () => {
      const db = await ensureDbLoaded();
      const email = db.emailById[userId];
      if (!email) return { error: 'Account not found.' };
      const record = db.usersByEmail[email];
      if (!record) return { error: 'Account not found.' };
      syncAllNetworkMetrics(db);
      const state = hydrateUserState(record.state);
      if (isUserAccountBlocked(state)) {
        return { error: getAccountBlockedMessage(state) };
      }

      if (!hasActiveSmartYieldPlan(state.fixedInvestments)) {
        const minRequired = getMinRequiredSmartYieldUsdt(state.fixedInvestments, 10);
        return {
          error: `Active Smart Yield Returns investment required to claim Rank ${cleanType === 'WEEKLY' ? 'Weekly' : 'Daily'} Bonus. Reinvest at least ${minRequired.toFixed(2)} USDT first.`,
        };
      }

      const tier = RANK_REWARD_TIERS.find((r) => r.id === rankId);
      if (!tier) return { error: 'Invalid rank reward tier.' };

      if (!state.networkStats.claimedRankIds.includes(rankId)) {
        return {
          error: `Please claim your ${tier.name} Instant Reward first before claiming ${cleanType === 'WEEKLY' ? 'Weekly' : 'Daily'} bonuses.`,
        };
      }

      const nowMs = Date.now();
      const status = getRankPeriodicBonusStatus({
        tier,
        admin: state.businessPlanAdmin,
        claimedRankIds: state.networkStats.claimedRankIds,
        rankBonusProgress: state.networkStats.rankBonusProgress,
        nowMs,
      });

      let grossAmountUsdt = 0;
      let cycleIndex = 1;

      if (cleanType === 'WEEKLY') {
        if (!status.hasWeeklyProgram) {
          return { error: `${tier.name} does not have a Weekly bonus schedule.` };
        }
        if (status.weeklyCompleted) {
          return {
            error: `All ${status.maxWeeks}/${status.maxWeeks} Weekly bonus payouts for ${tier.name} have already been claimed.`,
          };
        }
        if (!status.canClaimWeekly && status.weeklyRemainingMs > 0) {
          const hrsLeft = Math.ceil(status.weeklyRemainingMs / 3_600_000);
          return {
            error: `Weekly bonus can be claimed once per week. Next ${tier.name} weekly claim unlocks in ~${hrsLeft} hour(s).`,
          };
        }
        grossAmountUsdt = status.grossWeekly;
        cycleIndex = status.weeklyClaimedCount + 1;
      } else {
        if (!status.hasDailyProgram) {
          return { error: `${tier.name} does not have a Daily bonus schedule.` };
        }
        if (!status.canClaimDaily && status.dailyRemainingMs > 0) {
          const hrsLeft = Math.ceil(status.dailyRemainingMs / 3_600_000);
          return {
            error: `Daily bonus can be claimed once every 24 hours. Next ${tier.name} daily claim unlocks in ~${hrsLeft} hour(s).`,
          };
        }
        grossAmountUsdt = status.grossDaily;
        cycleIndex = status.dailyClaimedCount + 1;
      }

      const targetWallet = resolveMemberRealBep20Wallet(state);
      if (!targetWallet) {
        return {
          error: `Please save your BEP20 Payout Wallet (0x...) in KYC or My Earnings first so ${tier.name} ${cleanType === 'WEEKLY' ? 'Weekly' : 'Daily'} Bonus can be sent from Trade Engine Hot Wallet (${RANK_HOT_WALLET_ADDRESS}).`,
        };
      }

      const adminFeePct = state.businessPlanAdmin.adminDeductionEnabled
        ? state.businessPlanAdmin.adminDeductionPct
        : 0;
      const feeUsdt = Number(((grossAmountUsdt * adminFeePct) / 100).toFixed(2));
      const netBonusUsdt = Number((grossAmountUsdt - feeUsdt).toFixed(2));

      const config = await ensureBscTreasuryConfigLoaded();
      const payoutRes = await executeHotWalletRankPayout({
        config,
        targetWallet,
        amountUsdt: netBonusUsdt,
      });
      if (!payoutRes.ok) {
        return { error: payoutRes.error };
      }

      const nowIso = new Date().toISOString();
      const txNumber = generateOrderNumber(cleanType === 'WEEKLY' ? 'RWK' : 'RDY');

      state.networkStats.totalRankRewardsUsdt = Number(
        (state.networkStats.totalRankRewardsUsdt + netBonusUsdt).toFixed(2)
      );

      if (!state.networkStats.rankBonusProgress) {
        state.networkStats.rankBonusProgress = {};
      }
      const prevProg: RankBonusProgressEntry = state.networkStats.rankBonusProgress[rankId] || {
        weeklyClaimedCount: 0,
        lastWeeklyClaimedAt: null,
        dailyClaimedCount: 0,
        lastDailyClaimedAt: null,
      };
      if (cleanType === 'WEEKLY') {
        state.networkStats.rankBonusProgress[rankId] = {
          ...prevProg,
          weeklyClaimedCount: cycleIndex,
          lastWeeklyClaimedAt: nowIso,
        };
      } else {
        state.networkStats.rankBonusProgress[rankId] = {
          ...prevProg,
          dailyClaimedCount: cycleIndex,
          lastDailyClaimedAt: nowIso,
        };
      }

      if (!Array.isArray(state.networkStats.rankBonusClaims)) {
        state.networkStats.rankBonusClaims = [];
      }
      state.networkStats.rankBonusClaims.unshift({
        id: `rbc-${crypto.randomUUID()}`,
        txNumber,
        rankId,
        rankName: tier.name,
        bonusType: cleanType,
        cycleIndex,
        grossAmountUsdt,
        adminFeePct,
        adminFeeUsdt: feeUsdt,
        netAmountUsdt: netBonusUsdt,
        fromHotWallet: payoutRes.fromAddress,
        toWalletAddress: targetWallet,
        txHash: payoutRes.txHash,
        explorerUrl: payoutRes.explorerUrl,
        claimedAt: nowIso,
      });

      const cycleLabel =
        cleanType === 'WEEKLY'
          ? `${tier.name} Weekly Bonus (${cycleIndex}/${status.maxWeeks}) · Hot Wallet BEP20`
          : `${tier.name} Daily Bonus (#${cycleIndex}) · Hot Wallet BEP20`;

      state.walletTransactions.unshift({
        id: `wtx-${crypto.randomUUID()}`,
        txNumber,
        action: 'WITHDRAW',
        gateway: 'RANK_BONUS_ONCHAIN_PAYOUT',
        asset: 'USDT',
        networkOrMethod: cycleLabel,
        amount: grossAmountUsdt,
        fee: feeUsdt,
        netAmount: netBonusUsdt,
        destinationAddress: targetWallet,
        senderWalletAddress: payoutRes.fromAddress,
        txHashOrRef: payoutRes.txHash,
        onChainVerified: true,
        onChainBlockNumber: payoutRes.blockNumber,
        status: 'COMPLETED',
        createdAt: nowIso,
      });

      syncAllNetworkMetrics(db);
      await persistDb(db, [record.id]);
      return {
        state,
        bonusType: cleanType,
        netBonusUsdt,
        txHash: payoutRes.txHash,
        fromHotWallet: payoutRes.fromAddress,
        toWalletAddress: targetWallet,
        explorerUrl: payoutRes.explorerUrl,
        cycleIndex,
      };
    });
  } finally {
    inFlightRankClaims.delete(flightKey);
  }
}

export async function updateBusinessPlanAdmin(
  userId: string,
  payload: {
    admin?: Partial<BusinessPlanAdminConfig>;
    network?: Partial<NetworkTreeStats>;
  }
): Promise<TradingState | { error: string } | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const state = hydrateUserState(db.usersByEmail[email].state);

  const hasAdminMutation =
    payload.admin !== undefined &&
    Object.keys(payload.admin).some((k) => k !== 'planUpdatedAt');
  const hasNetworkMutation =
    payload.network !== undefined && Object.keys(payload.network).length > 0;

  // Non-admin route sync ({}) simply refreshes live network metrics without mutating protected config
  if (!hasAdminMutation && !hasNetworkMutation) {
    autoSettleMaturedCycles(db);
    syncAllNetworkMetrics(db);
    await persistDb(db);
    return state;
  }

  if (!isSuperAdminInDb(db, userId)) {
    return {
      error: 'Super Admin authorization required to modify Business Plan rules or Leg qualifications.',
    };
  }

  if (payload.admin) {
    state.businessPlanAdmin = {
      ...state.businessPlanAdmin,
      adminDeductionEnabled:
        typeof payload.admin.adminDeductionEnabled === 'boolean'
          ? payload.admin.adminDeductionEnabled
          : state.businessPlanAdmin.adminDeductionEnabled,
      adminDeductionPct: Math.max(
        0,
        Math.min(25, Number(payload.admin.adminDeductionPct ?? state.businessPlanAdmin.adminDeductionPct))
      ),
      equalOrHigherMatching:
        typeof payload.admin.equalOrHigherMatching === 'boolean'
          ? payload.admin.equalOrHigherMatching
          : state.businessPlanAdmin.equalOrHigherMatching,
      minSelfInvestmentForRankUsdt: Math.max(
        0,
        Number(payload.admin.minSelfInvestmentForRankUsdt ?? state.businessPlanAdmin.minSelfInvestmentForRankUsdt)
      ),
      silverRankAdminOptionEnabled:
        typeof payload.admin.silverRankAdminOptionEnabled === 'boolean'
          ? payload.admin.silverRankAdminOptionEnabled
          : state.businessPlanAdmin.silverRankAdminOptionEnabled,
      silverInstantUsdt: Math.max(
        0,
        Number(payload.admin.silverInstantUsdt ?? state.businessPlanAdmin.silverInstantUsdt)
      ),
      silverWeeklyUsdt: Math.max(
        0,
        Number(payload.admin.silverWeeklyUsdt ?? state.businessPlanAdmin.silverWeeklyUsdt)
      ),
      silverWeeks: Math.max(1, Number(payload.admin.silverWeeks ?? state.businessPlanAdmin.silverWeeks)),
      planUpdatedAt: new Date().toISOString(),
    };
  }

  if (payload.network) {
    state.networkStats = {
      ...state.networkStats,
      directReferrals: Math.max(
        0,
        Math.floor(Number(payload.network.directReferrals ?? state.networkStats.directReferrals))
      ),
      selfInvestmentUsdt: Math.max(
        0,
        Number(payload.network.selfInvestmentUsdt ?? state.networkStats.selfInvestmentUsdt)
      ),
      strongLegVolumeUsdt: Math.max(
        0,
        Number(payload.network.strongLegVolumeUsdt ?? state.networkStats.strongLegVolumeUsdt)
      ),
      weakerLegVolumeUsdt: Math.max(
        0,
        Number(payload.network.weakerLegVolumeUsdt ?? state.networkStats.weakerLegVolumeUsdt)
      ),
      strongLegAchievers: payload.network.strongLegAchievers
        ? { ...state.networkStats.strongLegAchievers, ...payload.network.strongLegAchievers }
        : state.networkStats.strongLegAchievers,
      weakerLegAchievers: payload.network.weakerLegAchievers
        ? { ...state.networkStats.weakerLegAchievers, ...payload.network.weakerLegAchievers }
        : state.networkStats.weakerLegAchievers,
    };
    state.invitedCount = state.networkStats.directReferrals;
  }

  syncAllNetworkMetrics(db);
  await persistDb(db);
  return state;
}

/* ========================= SUPER ADMIN BACK OFFICE INFRASTRUCTURE ========================= */
function isSuperAdminInDb(db: DatabaseSchema, userId: string): boolean {
  const email = db.emailById[userId];
  if (!email) return false;
  const rec = db.usersByEmail[email];
  if (!rec) return false;
  return (
    rec.state.user.role === 'SUPER_ADMIN' ||
    rec.state.user.tradeEngineUid === SUPER_ADMIN_UID
  );
}

export async function isSuperAdmin(userId: string): Promise<boolean> {
  const db = await ensureDbLoaded();
  return isSuperAdminInDb(db, userId);
}

function buildReferralTreeForRoot(
  allRecords: StoredUserRecord[],
  rootRecord: StoredUserRecord,
  prebuiltChildrenMap?: Map<string, StoredUserRecord[]>
): {
  nodes: AdminReferralNode[];
  levelCounts: Array<{ level: number; count: number; volumeUsdt: number }>;
} {
  let childrenMap = prebuiltChildrenMap;
  if (!childrenMap) {
    const byUid = new Map<string, StoredUserRecord>();
    childrenMap = new Map<string, StoredUserRecord[]>();
    for (const r of allRecords) {
      byUid.set(r.state.user.tradeEngineUid.toUpperCase(), r);
    }
    for (const r of allRecords) {
      const sponsorId =
        r.state.user.referredByUserId ||
        (r.state.user.referredByUid
          ? byUid.get(r.state.user.referredByUid.toUpperCase())?.id
          : undefined);
      if (!sponsorId || sponsorId === r.id) continue;
      const arr = childrenMap.get(sponsorId) || [];
      arr.push(r);
      childrenMap.set(sponsorId, arr);
    }
  }

  const visited = new Set<string>([rootRecord.id]);
  const nodes: AdminReferralNode[] = [];
  const queue: Array<{ record: StoredUserRecord; level: number; sponsor: StoredUserRecord }> = [];
  let head = 0;

  for (const child of childrenMap.get(rootRecord.id) || []) {
    if (!visited.has(child.id)) {
      visited.add(child.id);
      queue.push({ record: child, level: 1, sponsor: rootRecord });
    }
  }

  while (head < queue.length) {
    const current = queue[head++]!;
    const { record, level, sponsor } = current;
    const directChildren = childrenMap.get(record.id) || [];
    const active56 = record.state.fixedInvestments
      .filter((f) => f.cycleDays === 56 && f.status === 'ACTIVE')
      .reduce((s, f) => s + f.principalUsdt, 0);
    const usdtBal = record.state.wallets.find((w) => w.asset === 'USDT')?.free ?? 0;

    nodes.push({
      level,
      userId: record.id,
      uid: record.state.user.tradeEngineUid,
      fullName: record.state.user.fullName,
      email: record.state.user.email,
      countryCode: record.state.user.countryCode,
      mobileNumber: record.state.user.mobileNumber,
      fullMobile: record.state.user.fullMobile,
      sponsorUid: sponsor.state.user.tradeEngineUid,
      sponsorName: sponsor.state.user.fullName,
      joinedAt: record.state.user.createdAt,
      kycStatus: record.state.user.kycStatus,
      selfInvestmentUsdt: record.state.networkStats.selfInvestmentUsdt,
      active56DayUsdt: active56,
      directReferralsCount: directChildren.length,
      usdtBalance: usdtBal,
    });

    if (level < 12) {
      for (const nextChild of directChildren) {
        if (!visited.has(nextChild.id)) {
          visited.add(nextChild.id);
          queue.push({ record: nextChild, level: level + 1, sponsor: record });
        }
      }
    }
  }

  const levelMap = new Map<number, { count: number; volumeUsdt: number }>();
  for (let lvl = 1; lvl <= 12; lvl++) {
    levelMap.set(lvl, { count: 0, volumeUsdt: 0 });
  }
  for (const node of nodes) {
    const prev = levelMap.get(node.level) || { count: 0, volumeUsdt: 0 };
    prev.count += 1;
    prev.volumeUsdt = Number((prev.volumeUsdt + node.selfInvestmentUsdt).toFixed(2));
    levelMap.set(node.level, prev);
  }

  const levelCounts = Array.from(levelMap.entries()).map(([level, v]) => ({
    level,
    count: v.count,
    volumeUsdt: v.volumeUsdt,
  }));

  return { nodes, levelCounts };
}

function countDownlineWithin12Levels(
  childrenMap: Map<string, StoredUserRecord[]>,
  rootId: string
): number {
  const visited = new Set<string>([rootId]);
  const queue: Array<{ id: string; level: number }> = [];
  let head = 0;
  let count = 0;

  for (const child of childrenMap.get(rootId) || []) {
    if (!visited.has(child.id)) {
      visited.add(child.id);
      queue.push({ id: child.id, level: 1 });
    }
  }

  while (head < queue.length) {
    const { id, level } = queue[head++]!;
    count += 1;
    if (level < 12) {
      for (const next of childrenMap.get(id) || []) {
        if (!visited.has(next.id)) {
          visited.add(next.id);
          queue.push({ id: next.id, level: level + 1 });
        }
      }
    }
  }

  return count;
}

export async function getAdminBackOfficeSnapshot(
  adminUserId: string,
  rootUid?: string
): Promise<AdminBackOfficeSnapshot | { error: string }> {
  const db = await ensureDbLoaded(isCloudSqlConfigured());
  if (!isSuperAdminInDb(db, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }

  const autoSettled = autoSettleMaturedCycles(db);
  const metricsUpdated = syncAllNetworkMetrics(db);
  if (autoSettled || metricsUpdated) {
    await persistDb(db);
  }

  const memoKey = `${(rootUid || '').trim().toUpperCase() || '__DEFAULT__'}`;
  const memoHit = adminSnapshotMemo.get(memoKey);
  if (memoHit && memoHit.revision === storeRevision) {
    return memoHit.snapshot;
  }

  const allRecords = Object.values(db.usersByEmail).map((r) => {
    r.state = hydrateUserState(r.state);
    return r;
  });

  const byUserId = new Map<string, StoredUserRecord>();
  const byUid = new Map<string, StoredUserRecord>();
  const childrenMap = new Map<string, StoredUserRecord[]>();
  for (const r of allRecords) {
    byUserId.set(r.id, r);
    byUid.set(r.state.user.tradeEngineUid.toUpperCase(), r);
  }

  // Build "who referred whom" edge list & children adjacency map in one O(N) pass
  const referralEdges: AdminReferralEdge[] = [];
  const directCountMap = new Map<string, number>();

  for (const r of allRecords) {
    const sponsor =
      (r.state.user.referredByUserId ? byUserId.get(r.state.user.referredByUserId) : undefined) ||
      (r.state.user.referredByUid ? byUid.get(r.state.user.referredByUid.toUpperCase()) : undefined);
    if (!sponsor || sponsor.id === r.id) continue;

    directCountMap.set(sponsor.id, (directCountMap.get(sponsor.id) || 0) + 1);
    const childList = childrenMap.get(sponsor.id) || [];
    childList.push(r);
    childrenMap.set(sponsor.id, childList);
    const active56DayUsdt = r.state.fixedInvestments
      .filter((f) => f.cycleDays === 56 && f.status === 'ACTIVE')
      .reduce((s, f) => s + f.principalUsdt, 0);

    referralEdges.push({
      sponsorUserId: sponsor.id,
      sponsorUid: sponsor.state.user.tradeEngineUid,
      sponsorName: sponsor.state.user.fullName,
      sponsorEmail: sponsor.state.user.email,
      referredUserId: r.id,
      referredUid: r.state.user.tradeEngineUid,
      referredName: r.state.user.fullName,
      referredEmail: r.state.user.email,
      referredFullMobile: r.state.user.fullMobile,
      referredAt: r.state.user.createdAt,
      selfInvestmentUsdt: r.state.networkStats.selfInvestmentUsdt,
      active56DayUsdt,
    });
  }

  // Pick root user for 12-level hierarchy view (default to Main Admin ID TE-ADMIN-0001)
  const requestedRoot = rootUid ? byUid.get(rootUid.trim().toUpperCase()) : undefined;
  const defaultLeader =
    byUid.get(SUPER_ADMIN_UID) ||
    byUid.get('TE-10482917') ||
    allRecords.find((r) => (directCountMap.get(r.id) || 0) > 0) ||
    allRecords[0];
  const selectedRoot = requestedRoot || defaultLeader;
  const { nodes: referralLevels, levelCounts } = buildReferralTreeForRoot(
    allRecords,
    selectedRoot,
    childrenMap
  );

  const users: AdminUserSummary[] = allRecords.map((r) => {
    const sponsor =
      (r.state.user.referredByUserId ? byUserId.get(r.state.user.referredByUserId) : undefined) ||
      (r.state.user.referredByUid ? byUid.get(r.state.user.referredByUid.toUpperCase()) : undefined);
    const totalDownlineCount = countDownlineWithin12Levels(childrenMap, r.id);
    const active56 = r.state.fixedInvestments.filter((f) => f.cycleDays === 56 && f.status === 'ACTIVE');
    const usdtWallet = r.state.wallets.find((w) => w.asset === 'USDT');
    const usdtFree = usdtWallet?.free ?? 0;
    const usdtLocked = usdtWallet?.locked ?? 0;

    const claimedRankNames = r.state.networkStats.claimedRankIds.map(
      (id) => RANK_REWARD_TIERS.find((t) => t.id === id)?.name || id
    );
    const qualifiedTiers = RANK_REWARD_TIERS.filter((tier) =>
      isRankQualified(tier, {
        selfInvestmentUsdt: r.state.networkStats.selfInvestmentUsdt,
        strongLegVolumeUsdt: r.state.networkStats.strongLegVolumeUsdt,
        weakerLegVolumeUsdt: r.state.networkStats.weakerLegVolumeUsdt,
        strongLegAchievers: r.state.networkStats.strongLegAchievers,
        weakerLegAchievers: r.state.networkStats.weakerLegAchievers,
        admin: r.state.businessPlanAdmin,
        claimedRankIds: r.state.networkStats.claimedRankIds,
        rankConsumedVolumeUsdt: r.state.networkStats.rankConsumedVolumeUsdt,
      })
    );
    const qualifiedRankNames = qualifiedTiers.map((t) => t.name);
    const highestTier =
      r.state.networkStats.claimedRankIds.length > 0
        ? RANK_REWARD_TIERS.find(
            (t) =>
              t.id === r.state.networkStats.claimedRankIds[r.state.networkStats.claimedRankIds.length - 1]
          )
        : qualifiedTiers.length > 0
        ? qualifiedTiers[qualifiedTiers.length - 1]
        : undefined;
    const highestRankAchievement = highestTier ? highestTier.name : 'No Rank Achieved Yet';

    const userWithdrawals = r.state.walletTransactions.filter(
      (tx) => tx.action === 'WITHDRAW' && tx.gateway !== 'SUPER_ADMIN_BACKOFFICE'
    );
    const withdrawalCount = userWithdrawals.length;
    const totalWithdrawnUsdt = Number(
      userWithdrawals
        .filter((tx) => tx.asset === 'USDT')
        .reduce((sum, tx) => sum + tx.amount, 0)
        .toFixed(2)
    );

    const totalCyclesCount = r.state.fixedInvestments.length;
    const activeCyclesCount = r.state.fixedInvestments.filter((f) => f.status === 'ACTIVE').length;
    const settledCyclesCount = r.state.fixedInvestments.filter((f) => f.status === 'SETTLED').length;
    const cycleRenewalCount = Math.max(0, totalCyclesCount - 1);
    const totalDepositedCyclesUsdt = Number(
      r.state.fixedInvestments.reduce((sum, f) => sum + f.principalUsdt, 0).toFixed(2)
    );

    return {
      userId: r.id,
      uid: r.state.user.tradeEngineUid,
      fullName: r.state.user.fullName,
      email: r.state.user.email,
      countryCode: r.state.user.countryCode,
      mobileNumber: r.state.user.mobileNumber,
      fullMobile: r.state.user.fullMobile,
      role: r.state.user.role || 'USER',
      isBlocked: isUserAccountBlocked(r.state),
      blockedAt: r.state.user.blockedAt || null,
      blockedReason: r.state.user.blockedReason || null,
      kycStatus: r.state.user.kycStatus,
      kyc: stripKycDocumentBlobs(r.state.kyc),
      referralCode: r.state.user.referralCode,
      referredByUid: sponsor?.state.user.tradeEngineUid || r.state.user.referredByUid || null,
      sponsorName: sponsor?.state.user.fullName || null,
      sponsorEmail: sponsor?.state.user.email || null,
      sponsorFullMobile: sponsor?.state.user.fullMobile || null,
      directReferrals: directCountMap.get(r.id) || 0,
      totalDownlineCount,
      usdtFree,
      usdtLocked,
      selfInvestmentUsdt: r.state.networkStats.selfInvestmentUsdt,
      active56DayCount: active56.length,
      active56DayPrincipalUsdt: active56.reduce((s, f) => s + f.principalUsdt, 0),
      ordersCount: r.state.orders.length,
      futuresPositionsCount: r.state.futuresPositions.length,
      p2pOrdersCount: r.state.p2pOrders.length,
      createdAt: r.state.user.createdAt,
      adminVisiblePassword:
        r.state.user.role === 'SUPER_ADMIN' || r.state.user.tradeEngineUid === SUPER_ADMIN_UID
          ? null
          : r.adminVisiblePassword || null,
      highestRankAchievement,
      claimedRankNames,
      qualifiedRankNames,
      strongLegVolumeUsdt: r.state.networkStats.strongLegVolumeUsdt,
      weakerLegVolumeUsdt: r.state.networkStats.weakerLegVolumeUsdt,
      totalRankRewardsUsdt: r.state.networkStats.totalRankRewardsUsdt,
      totalLevelCommissionUsdt: r.state.networkStats.totalLevelCommissionUsdt,
      withdrawalCount,
      totalWithdrawnUsdt,
      totalCyclesCount,
      activeCyclesCount,
      settledCyclesCount,
      cycleRenewalCount,
      totalDepositedCyclesUsdt,
      fixedInvestments: r.state.fixedInvestments,
      recentWithdrawals: userWithdrawals,
    };
  });

  const yieldAllReport: AdminYieldReportRow[] = [];
  const levelRoiPayoutReport: AdminLevelRoiPayoutRow[] = [];
  const recentOrders: AdminBackOfficeSnapshot['recentOrders'] = [];
  const recentWalletTransactions: AdminBackOfficeSnapshot['recentWalletTransactions'] = [];
  const activeFuturesPositions: AdminBackOfficeSnapshot['activeFuturesPositions'] = [];
  const activeOptionPositions: AdminBackOfficeSnapshot['activeOptionPositions'] = [];
  const recentP2POrders: AdminBackOfficeSnapshot['recentP2POrders'] = [];

  let totalUsdtLiquidity = 0;
  let totalSpotVolumeUsd = 0;
  let totalSpotAndBotOrders = 0;
  let totalWalletTransactions = 0;

  for (const r of allRecords) {
    const userUid = r.state.user.tradeEngineUid;
    const userName = r.state.user.fullName;
    const userEmail = r.state.user.email;
    const recipientCurrentBep20Wallet = resolveMemberRealBep20Wallet(r.state) || undefined;

    totalUsdtLiquidity += r.state.wallets.find((w) => w.asset === 'USDT')?.free ?? 0;
    totalSpotAndBotOrders += r.state.orders.length;
    totalWalletTransactions += r.state.walletTransactions.length;

    for (const o of r.state.orders) {
      totalSpotVolumeUsd += o.totalUsd;
    }

    for (const inv of r.state.fixedInvestments) {
      yieldAllReport.push({
        ...inv,
        userId: r.id,
        userUid,
        userName,
        userEmail,
      });
    }
    for (const comm of r.state.levelCommissions || []) {
      levelRoiPayoutReport.push({
        ...comm,
        recipientUserId: r.id,
        recipientUid: userUid,
        recipientName: userName,
        recipientEmail: userEmail,
        recipientCurrentBep20Wallet,
      });
    }
    for (const ord of r.state.orders.slice(0, 8)) {
      recentOrders.push({ ...ord, userUid, userName });
    }
    for (const tx of r.state.walletTransactions.slice(0, 8)) {
      recentWalletTransactions.push({ ...tx, userUid, userName });
    }
    for (const fp of r.state.futuresPositions) {
      activeFuturesPositions.push({ ...fp, userUid, userName });
    }
    for (const op of r.state.optionPositions) {
      activeOptionPositions.push({ ...op, userUid, userName });
    }
    for (const po of r.state.p2pOrders) {
      recentP2POrders.push({ ...po, userUid, userName });
    }
  }

  yieldAllReport.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  levelRoiPayoutReport.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const yield56DayReport = yieldAllReport.filter((r) => r.cycleDays === 56);
  recentOrders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  recentWalletTransactions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const adminRec = byUserId.get(adminUserId) || allRecords[0];

  const supportCases = await listAllSupportCases();

  const snapshot: AdminBackOfficeSnapshot = {
    generatedAt: new Date().toISOString(),
    superAdminUid: SUPER_ADMIN_UID,
    platformMetrics: {
      totalUsers: allRecords.length,
      verifiedKycUsers: allRecords.filter((r) => r.state.user.kycStatus === 'VERIFIED').length,
      blockedUsers: allRecords.filter((r) => isUserAccountBlocked(r.state)).length,
      totalUsdtLiquidity: Number(totalUsdtLiquidity.toFixed(2)),
      totalYield56DayUsdt: Number(
        yield56DayReport.reduce((s, f) => s + f.principalUsdt, 0).toFixed(2)
      ),
      totalYieldAllCyclesUsdt: Number(
        yieldAllReport.reduce((s, f) => s + f.principalUsdt, 0).toFixed(2)
      ),
      activeYieldPositions: yieldAllReport.filter((f) => f.status === 'ACTIVE').length,
      totalSpotAndBotOrders,
      totalSpotVolumeUsd: Number(totalSpotVolumeUsd.toFixed(2)),
      activeFuturesPositions: activeFuturesPositions.length,
      activeOptionsPositions: activeOptionPositions.length,
      totalP2POrders: recentP2POrders.length,
      totalReferralLinks: referralEdges.length,
      totalWalletTransactions,
    },
    globalBusinessPlanAdmin: adminRec.state.businessPlanAdmin,
    users,
    referralEdges,
    selectedRootUid: selectedRoot.state.user.tradeEngineUid,
    selectedRootName: selectedRoot.state.user.fullName,
    referralLevels,
    levelCounts,
    yield56DayReport,
    yieldAllReport,
    levelRoiPayoutReport,
    recentOrders: recentOrders.slice(0, 40),
    recentWalletTransactions: recentWalletTransactions.slice(0, 40),
    activeFuturesPositions,
    activeOptionPositions,
    recentP2POrders,
    supportCases,
    bscTreasuryConfig: await ensureBscTreasuryConfigLoaded(),
    bscSignerConfigured: getHotWalletSignerInfo().configured,
    bscSignerAddress: getHotWalletSignerInfo().signerAddress,
    googleAuthenticatorEnabled: await ensureGoogleAuthenticatorConfigLoaded(),
  };

  if (adminSnapshotMemo.size > 32) {
    adminSnapshotMemo.clear();
  }
  adminSnapshotMemo.set(memoKey, { revision: storeRevision, snapshot });
  return snapshot;
}

export async function getUserKycDocuments(userId: string): Promise<{
  frontDocumentName?: string;
  frontDocumentDataUrl?: string;
  backDocumentName?: string;
  backDocumentDataUrl?: string;
} | null> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email || !db.usersByEmail[email]) return null;
  const kyc = db.usersByEmail[email].state.kyc;
  return {
    frontDocumentName: kyc.frontDocumentName,
    frontDocumentDataUrl: kyc.frontDocumentDataUrl,
    backDocumentName: kyc.backDocumentName,
    backDocumentDataUrl: kyc.backDocumentDataUrl,
  };
}

export async function getAdminMemberKycDocuments(
  adminUserId: string,
  memberUid: string
): Promise<
  | {
      uid: string;
      frontDocumentName?: string;
      frontDocumentDataUrl?: string;
      backDocumentName?: string;
      backDocumentDataUrl?: string;
    }
  | { error: string }
> {
  const db = await ensureDbLoaded();
  if (!isSuperAdminInDb(db, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }
  const clean = memberUid.trim().toUpperCase();
  const rec = Object.values(db.usersByEmail).find(
    (u) => u.state.user.tradeEngineUid.toUpperCase() === clean || u.id === memberUid.trim()
  );
  if (!rec) {
    return { error: `No registered member found for UID "${memberUid.trim()}".` };
  }
  const kyc = rec.state.kyc;
  return {
    uid: rec.state.user.tradeEngineUid,
    frontDocumentName: kyc.frontDocumentName,
    frontDocumentDataUrl: kyc.frontDocumentDataUrl,
    backDocumentName: kyc.backDocumentName,
    backDocumentDataUrl: kyc.backDocumentDataUrl,
  };
}

export async function getLeenaUserAccountSnapshot(userId: string): Promise<
  | (SupportCaseAccountSnapshot & {
      userId: string;
      unlockedCycles: string[];
      lockedCycles: string[];
      totalLevelCommissionUsdt: number;
      rankConsumedVolumeUsdt: number;
      freshStrongLegUsdt: number;
      freshWeakerLegUsdt: number;
    })
  | null
> {
  const db = await ensureDbLoaded();
  const email = db.emailById[userId];
  if (!email) return null;
  const autoSettled = autoSettleMaturedCycles(db);
  const metricsUpdated = syncAllNetworkMetrics(db);
  if (autoSettled || metricsUpdated) {
    await persistDb(db);
  }
  const state = hydrateUserState(db.usersByEmail[email].state);
  const unlock = getCycleUnlockStatus(state.fixedInvestments);
  const unlockedCycles: string[] = [];
  const lockedCycles: string[] = [];
  if (unlock.unlocked56) unlockedCycles.push('56 Days'); else lockedCycles.push('56 Days');
  if (unlock.unlocked28) unlockedCycles.push('28 Days'); else lockedCycles.push('28 Days');
  if (unlock.unlocked14) unlockedCycles.push('14 Days'); else lockedCycles.push('14 Days (Requires settled 56D or 28D)');
  if (unlock.unlocked7) unlockedCycles.push('7 Days'); else lockedCycles.push('7 Days (Requires settled 14D)');

  const fresh = computeFreshRankLegVolumes({
    strongLegVolumeUsdt: state.networkStats.strongLegVolumeUsdt,
    weakerLegVolumeUsdt: state.networkStats.weakerLegVolumeUsdt,
    rankConsumedVolumeUsdt: state.networkStats.rankConsumedVolumeUsdt,
    claimedRankIds: state.networkStats.claimedRankIds,
  });

  return {
    userId,
    uid: state.user.tradeEngineUid,
    fullName: state.user.fullName,
    email: state.user.email,
    kycStatus: state.user.kycStatus,
    usdtFree: Number((state.wallets.find((w) => w.asset === 'USDT')?.free ?? 0).toFixed(2)),
    activeCyclesCount: state.fixedInvestments.filter((f) => f.status === 'ACTIVE').length,
    settledCyclesCount: state.fixedInvestments.filter((f) => f.status === 'SETTLED').length,
    selfInvestmentUsdt: state.networkStats.selfInvestmentUsdt,
    strongLegVolumeUsdt: state.networkStats.strongLegVolumeUsdt,
    weakerLegVolumeUsdt: state.networkStats.weakerLegVolumeUsdt,
    claimedRankIds: state.networkStats.claimedRankIds,
    bep20WalletAddress: state.kyc.bep20WalletAddress,
    selfCryptoWalletAddress: state.kyc.selfCryptoWalletAddress,
    authenticatorEnabled: Boolean(state.kyc.authenticatorEnabled),
    unlockedCycles,
    lockedCycles,
    totalLevelCommissionUsdt: state.networkStats.totalLevelCommissionUsdt,
    rankConsumedVolumeUsdt: fresh.consumedVolumeUsdt,
    freshStrongLegUsdt: fresh.freshStrongLegUsdt,
    freshWeakerLegUsdt: fresh.freshWeakerLegUsdt,
  };
}

export async function getLeenaPublicUidStatus(uidInput: string): Promise<{
  uidEntered: string;
  found: boolean;
  userId?: string;
  uid?: string;
  fullName?: string;
  accountStatus?: string;
  kycStatus?: string;
  activeCyclesCount?: number;
  settledCyclesCount?: number;
  unlockedCycles?: string[];
  lockedCycles?: string[];
  claimedRankIds?: string[];
  payoutWalletConfigured?: boolean;
  authenticatorEnabled?: boolean;
}> {
  const raw = uidInput.trim();
  if (!raw) {
    return { uidEntered: '', found: false };
  }
  let db = await ensureDbLoaded();
  const normalizedUid = raw.replace(/[\u2010-\u2015\u2212]+/g, '-').replace(/\s+/g, '').toUpperCase();
  const compactUid = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const isRootAdminAlias = compactUid === '0001' || compactUid === 'TE0001';

  const findMatch = (targetDb: DatabaseSchema) =>
    Object.values(targetDb.usersByEmail).find((u) => {
      const uidUpper = u.state.user.tradeEngineUid.toUpperCase();
      const uidCompact = uidUpper.replace(/[^A-Z0-9]/g, '');
      return (
        uidUpper === normalizedUid ||
        uidCompact === compactUid ||
        (/^\d{8}$/.test(compactUid) && uidUpper === `TE-${compactUid}`) ||
        (isRootAdminAlias && uidUpper === SUPER_ADMIN_UID)
      );
    });

  let record = findMatch(db);
  if (!record && isCloudSqlConfigured()) {
    db = await ensureDbLoaded(true);
    record = findMatch(db);
  }

  if (!record) {
    return { uidEntered: normalizedUid || raw, found: false };
  }

  const state = hydrateUserState(record.state);
  const unlock = getCycleUnlockStatus(state.fixedInvestments);
  const unlockedCycles: string[] = [];
  const lockedCycles: string[] = [];
  if (unlock.unlocked56) unlockedCycles.push('56 Days'); else lockedCycles.push('56 Days');
  if (unlock.unlocked28) unlockedCycles.push('28 Days'); else lockedCycles.push('28 Days');
  if (unlock.unlocked14) unlockedCycles.push('14 Days'); else lockedCycles.push('14 Days (Requires settled 56D or 28D)');
  if (unlock.unlocked7) unlockedCycles.push('7 Days'); else lockedCycles.push('7 Days (Requires settled 14D)');

  return {
    uidEntered: normalizedUid,
    found: true,
    userId: record.id,
    uid: state.user.tradeEngineUid,
    fullName: state.user.fullName,
    accountStatus: 'PERMANENT_ACTIVE',
    kycStatus: state.user.kycStatus,
    activeCyclesCount: state.fixedInvestments.filter((f) => f.status === 'ACTIVE').length,
    settledCyclesCount: state.fixedInvestments.filter((f) => f.status === 'SETTLED').length,
    unlockedCycles,
    lockedCycles,
    claimedRankIds: state.networkStats.claimedRankIds,
    payoutWalletConfigured: Boolean(state.kyc.bep20WalletAddress || state.kyc.selfCryptoWalletAddress),
    authenticatorEnabled: Boolean(state.kyc.authenticatorEnabled),
  };
}

export async function getAdminMemberByUid(
  adminUserId: string,
  memberUid: string
): Promise<{ member: AdminUserSummary } | { error: string }> {
  const snapshot = await getAdminBackOfficeSnapshot(adminUserId);
  if ('error' in snapshot) return { error: snapshot.error };
  const clean = memberUid.trim().toUpperCase();
  if (!clean) return { error: 'Please enter a registered member UID.' };
  const member = snapshot.users.find(
    (u) => u.uid.toUpperCase() === clean || u.email.toLowerCase() === memberUid.trim().toLowerCase()
  );
  if (!member) return { error: `No registered member found for UID "${memberUid.trim()}".` };
  return { member };
}

export async function adminManageUser(
  adminUserId: string,
  payload: {
    targetUserId: string;
    action:
      | 'APPROVE_KYC'
      | 'REJECT_KYC'
      | 'CREDIT_USDT'
      | 'DEBIT_USDT'
      | 'SET_PASSWORD'
      | 'BLOCK_USER'
      | 'UNBLOCK_USER';
    amount?: number;
    reason?: string;
    newPassword?: string;
  }
): Promise<{ ok: true } | { error: string }> {
  const preCheckDb = await ensureDbLoaded();
  if (!isSuperAdminInDb(preCheckDb, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }
  return withUserLock(payload.targetUserId, async () => {
    const db = await ensureDbLoaded(isCloudSqlConfigured());
    if (!isSuperAdminInDb(db, adminUserId)) {
      return { error: 'Super Admin UID authorization required.' };
    }
    const targetEmail = db.emailById[payload.targetUserId];
    if (!targetEmail || !db.usersByEmail[targetEmail]) {
      return { error: 'Target user not found.' };
    }
    const targetRecord = db.usersByEmail[targetEmail];
    const targetState = hydrateUserState(targetRecord.state);

    if (payload.action === 'BLOCK_USER') {
      if (
        targetState.user.role === 'SUPER_ADMIN' ||
        targetState.user.tradeEngineUid === SUPER_ADMIN_UID
      ) {
        return { error: 'Super Admin account cannot be blocked.' };
      }
      targetState.user.isBlocked = true;
      targetState.user.blockedAt = new Date().toISOString();
      targetState.user.blockedReason =
        payload.reason?.trim() ||
        'Blocked by Super Admin — all transactions, deposits, withdrawals, and Wealth Plan auto-withdrawals are suspended.';
      targetState.botConfig.enabled = false;
    } else if (payload.action === 'UNBLOCK_USER') {
      targetState.user.isBlocked = false;
      targetState.user.blockedAt = null;
      targetState.user.blockedReason = null;
    } else if (payload.action === 'APPROVE_KYC') {
      targetState.user.kycStatus = 'VERIFIED';
      targetState.user.kycTier = 2;
      targetState.kyc.status = 'VERIFIED';
      targetState.kyc.tier = 2;
      targetState.kyc.rejectionReason = null;
    } else if (payload.action === 'REJECT_KYC') {
      targetState.user.kycStatus = 'UNVERIFIED';
      targetState.user.kycTier = 0;
      targetState.kyc.status = 'UNVERIFIED';
      targetState.kyc.tier = 0;
      targetState.kyc.rejectionReason =
        payload.reason?.trim() || 'Document unclear — please re-upload clear Front & Back identity proof.';
    } else if (payload.action === 'SET_PASSWORD') {
      if (
        targetState.user.role === 'SUPER_ADMIN' ||
        targetState.user.tradeEngineUid === SUPER_ADMIN_UID
      ) {
        return { error: 'Super Admin password is protected and cannot be overwritten here.' };
      }
      const nextPass = (payload.newPassword || '').trim();
      if (nextPass.length < 6 || nextPass.length > 128) {
        return { error: 'New member password must be between 6 and 128 characters.' };
      }
      const { hash, salt } = hashPassword(nextPass);
      targetRecord.passwordHash = hash;
      targetRecord.passwordSalt = salt;
      targetRecord.adminVisiblePassword = nextPass;
    } else if (payload.action === 'CREDIT_USDT' || payload.action === 'DEBIT_USDT') {
      if (isUserAccountBlocked(targetState)) {
        return {
          error: `Account ${targetState.user.tradeEngineUid} is currently BLOCKED. Deposits and withdrawals (including USDT credit/debit) are disabled while blocked. Unblock the account first.`,
        };
      }
      const amt = Number(payload.amount || 0);
      if (!Number.isFinite(amt) || amt <= 0) {
        return { error: 'Enter a valid USDT amount greater than 0.' };
      }
      const usdt = targetState.wallets.find((w) => w.asset === 'USDT');
      if (!usdt) return { error: 'Target USDT wallet not found.' };
      if (payload.action === 'DEBIT_USDT' && usdt.free < amt) {
        return { error: `Insufficient balance (${usdt.free.toFixed(2)} USDT).` };
      }
      usdt.free = Number(
        (payload.action === 'CREDIT_USDT' ? usdt.free + amt : usdt.free - amt).toFixed(4)
      );
      targetState.walletTransactions.unshift({
        id: `wtx-${crypto.randomUUID()}`,
        txNumber: generateOrderNumber('ADM'),
        action: payload.action === 'CREDIT_USDT' ? 'DEPOSIT' : 'WITHDRAW',
        gateway: 'SUPER_ADMIN_BACKOFFICE',
        asset: 'USDT',
        networkOrMethod: `${SUPER_ADMIN_UID} Adjustment`,
        amount: amt,
        fee: 0,
        netAmount: amt,
        destinationAddress: targetState.user.tradeEngineUid,
        txHashOrRef: generateOrderNumber('ADMTX'),
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
      });
    }

    targetRecord.state = targetState;
    await persistDb(db, [targetRecord.id]);
    return { ok: true };
  });
}

export async function adminUpdateGlobalBusinessPlan(
  adminUserId: string,
  adminPatch: Partial<BusinessPlanAdminConfig>
): Promise<BusinessPlanAdminConfig | { error: string }> {
  const db = await ensureDbLoaded();
  if (!isSuperAdminInDb(db, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }
  let latest: BusinessPlanAdminConfig | null = null;
  for (const rec of Object.values(db.usersByEmail)) {
    rec.state = hydrateUserState(rec.state);
    rec.state.businessPlanAdmin = {
      ...rec.state.businessPlanAdmin,
      adminDeductionEnabled:
        typeof adminPatch.adminDeductionEnabled === 'boolean'
          ? adminPatch.adminDeductionEnabled
          : rec.state.businessPlanAdmin.adminDeductionEnabled,
      adminDeductionPct: Math.max(
        0,
        Math.min(
          25,
          Number(adminPatch.adminDeductionPct ?? rec.state.businessPlanAdmin.adminDeductionPct)
        )
      ),
      equalOrHigherMatching:
        typeof adminPatch.equalOrHigherMatching === 'boolean'
          ? adminPatch.equalOrHigherMatching
          : rec.state.businessPlanAdmin.equalOrHigherMatching,
      minSelfInvestmentForRankUsdt: Math.max(
        0,
        Number(
          adminPatch.minSelfInvestmentForRankUsdt ??
            rec.state.businessPlanAdmin.minSelfInvestmentForRankUsdt
        )
      ),
      silverRankAdminOptionEnabled:
        typeof adminPatch.silverRankAdminOptionEnabled === 'boolean'
          ? adminPatch.silverRankAdminOptionEnabled
          : rec.state.businessPlanAdmin.silverRankAdminOptionEnabled,
      silverInstantUsdt: Math.max(
        0,
        Number(adminPatch.silverInstantUsdt ?? rec.state.businessPlanAdmin.silverInstantUsdt)
      ),
      silverWeeklyUsdt: Math.max(
        0,
        Number(adminPatch.silverWeeklyUsdt ?? rec.state.businessPlanAdmin.silverWeeklyUsdt)
      ),
      silverWeeks: Math.max(
        1,
        Number(adminPatch.silverWeeks ?? rec.state.businessPlanAdmin.silverWeeks)
      ),
      planUpdatedAt: new Date().toISOString(),
    };
    latest = rec.state.businessPlanAdmin;
  }
  syncAllNetworkMetrics(db);
  await persistDb(db);
  return latest!;
}

export async function adminUpdateGoogleAuthenticatorToggle(
  adminUserId: string,
  enabled: boolean
): Promise<{ enabled: boolean } | { error: string }> {
  const db = await ensureDbLoaded(isCloudSqlConfigured());
  if (!isSuperAdminInDb(db, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }
  const nextEnabled = await saveGoogleAuthenticatorConfig(enabled, SUPER_ADMIN_UID);
  const allIds: string[] = [];
  for (const rec of Object.values(db.usersByEmail)) {
    rec.state = hydrateUserState(rec.state);
    rec.state.googleAuthenticatorEnabled = nextEnabled;
    allIds.push(rec.id);
  }
  bumpStoreRevision(allIds, 'google_authenticator_toggle');
  return { enabled: nextEnabled };
}

export type MemberDataResetMode = 'TRADING_AND_ACTIVITY' | 'FULL_MEMBER_DATA';
export type AdminDataResetMode =
  | 'RESET_MEMBER_DATA'
  | 'DELETE_MEMBER_ACCOUNT'
  | 'COMPLETE_PLATFORM_RESET';

function findRecordByUidInput(
  db: DatabaseSchema,
  rawUid: string
): StoredUserRecord | null {
  const cleaned = String(rawUid ?? '').trim().toUpperCase();
  if (!cleaned) return null;
  const digits = cleaned.replace(/^TE-/, '');
  const normalizedUid = cleaned.startsWith('TE-') ? cleaned : `TE-${digits}`;
  for (const rec of Object.values(db.usersByEmail)) {
    const uid = rec.state.user.tradeEngineUid.toUpperCase();
    if (uid === cleaned || uid === normalizedUid) {
      return rec;
    }
  }
  return null;
}

function buildResetAccountState(
  rec: StoredUserRecord,
  mode: MemberDataResetMode,
  sharedBusinessPlan?: BusinessPlanAdminConfig
): InternalTradingState {
  const prevState = hydrateUserState(rec.state) as InternalTradingState;
  const isSuper =
    prevState.user.role === 'SUPER_ADMIN' ||
    prevState.user.tradeEngineUid === SUPER_ADMIN_UID;
  const nextUser: UserProfile = {
    ...prevState.user,
    kycStatus:
      mode === 'TRADING_AND_ACTIVITY'
        ? prevState.user.kycStatus
        : isSuper
        ? 'VERIFIED'
        : 'UNVERIFIED',
    kycTier:
      mode === 'TRADING_AND_ACTIVITY'
        ? prevState.user.kycTier
        : isSuper
        ? 2
        : 0,
  };

  const fresh = createInitialUserState(nextUser) as InternalTradingState;
  fresh.businessPlanAdmin = sharedBusinessPlan
    ? { ...sharedBusinessPlan }
    : { ...prevState.businessPlanAdmin };
  fresh.googleAuthenticatorEnabled = getCurrentGoogleAuthenticatorEnabledSync();

  if (mode === 'TRADING_AND_ACTIVITY') {
    fresh.kyc = { ...prevState.kyc };
    if (prevState.kycSecurity) {
      fresh.kycSecurity = { ...prevState.kycSecurity };
    }
    fresh.apiKeys = Array.isArray(prevState.apiKeys) ? [...prevState.apiKeys] : [];
    fresh.followedCoachIds = Array.isArray(prevState.followedCoachIds)
      ? [...prevState.followedCoachIds]
      : [];
  } else {
    fresh.kyc.authenticatorEnabled = false;
    delete fresh.kycSecurity;
  }

  return hydrateUserState(fresh) as InternalTradingState;
}

export async function resetMemberAccountData(params: {
  userId: string;
  resetKey: string;
  mode: MemberDataResetMode;
}): Promise<{ state: TradingState; mode: MemberDataResetMode } | { error: string }> {
  const mode: MemberDataResetMode =
    params.mode === 'FULL_MEMBER_DATA' ? 'FULL_MEMBER_DATA' : 'TRADING_AND_ACTIVITY';
  const keyCheck = verifyPlatformDataResetKey(
    params.resetKey,
    `data-reset:member:${params.userId}`
  );
  if ('error' in keyCheck) {
    return { error: keyCheck.error };
  }

  return withUserLock(params.userId, async () => {
    const db = await ensureDbLoaded(isCloudSqlConfigured());
    const email = db.emailById[params.userId];
    if (!email || !db.usersByEmail[email]) {
      return { error: 'Account not found.' };
    }
    const record = db.usersByEmail[email];
    const adminRec = db.usersByEmail[SUPER_ADMIN_EMAIL];
    const sharedPlan = adminRec?.state?.businessPlanAdmin;

    record.state = buildResetAccountState(record, mode, sharedPlan);

    if (isCloudSqlConfigured()) {
      await resetAccountChildLedgersInPg(record.id, mode === 'FULL_MEMBER_DATA');
    } else if (mode === 'FULL_MEMBER_DATA') {
      await deleteSupportCasesByUserInStore(record.id);
    }

    botExecutionCooldowns.delete(record.id);
    syncAllNetworkMetrics(db);
    await persistDb(db);
    bumpStoreRevision([record.id], 'member_data_reset');

    return {
      state: hydrateUserState(record.state),
      mode,
    };
  });
}

export async function adminPerformDataReset(params: {
  adminUserId: string;
  resetKey: string;
  mode: AdminDataResetMode;
  targetUid?: string;
  resetPlatformConfigs?: boolean;
}): Promise<
  | {
      mode: AdminDataResetMode;
      summary: string;
      affectedAccounts: number;
    }
  | { error: string }
> {
  const keyCheck = verifyPlatformDataResetKey(
    params.resetKey,
    `data-reset:admin:${params.adminUserId}`
  );
  if ('error' in keyCheck) {
    return { error: keyCheck.error };
  }

  const db = await ensureDbLoaded(isCloudSqlConfigured());
  if (!isSuperAdminInDb(db, params.adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }

  const adminRec =
    db.usersByEmail[SUPER_ADMIN_EMAIL] ||
    Object.values(db.usersByEmail).find(
      (r) =>
        r.state.user.role === 'SUPER_ADMIN' ||
        r.state.user.tradeEngineUid === SUPER_ADMIN_UID
    );
  if (!adminRec) {
    return { error: 'Super Admin account not found.' };
  }

  if (params.mode === 'RESET_MEMBER_DATA') {
    const targetRec = findRecordByUidInput(db, params.targetUid || '');
    if (!targetRec) {
      return { error: 'Target Member UID not found.' };
    }
    return withUserLock(targetRec.id, async () => {
      const latestDb = await ensureDbLoaded(isCloudSqlConfigured());
      const freshEmail = latestDb.emailById[targetRec.id];
      if (!freshEmail || !latestDb.usersByEmail[freshEmail]) {
        return { error: 'Target Member account not found.' };
      }
      const rec = latestDb.usersByEmail[freshEmail];
      const latestAdmin = latestDb.usersByEmail[SUPER_ADMIN_EMAIL];
      rec.state = buildResetAccountState(
        rec,
        'FULL_MEMBER_DATA',
        latestAdmin?.state?.businessPlanAdmin
      );

      if (isCloudSqlConfigured()) {
        await resetAccountChildLedgersInPg(rec.id, true);
      } else {
        await deleteSupportCasesByUserInStore(rec.id);
      }

      botExecutionCooldowns.delete(rec.id);
      syncAllNetworkMetrics(latestDb);
      await persistDb(latestDb);
      bumpStoreRevision([rec.id], 'admin_reset_member_data');

      return {
        mode: 'RESET_MEMBER_DATA' as const,
        summary: `Reset all balances, trades, Smart Yield cycles, KYC, and support records for ${rec.state.user.tradeEngineUid} while keeping their login intact.`,
        affectedAccounts: 1,
      };
    });
  }

  if (params.mode === 'DELETE_MEMBER_ACCOUNT') {
    const targetRec = findRecordByUidInput(db, params.targetUid || '');
    if (!targetRec) {
      return { error: 'Target Member UID not found.' };
    }
    if (
      targetRec.id === adminRec.id ||
      targetRec.state.user.role === 'SUPER_ADMIN' ||
      targetRec.state.user.tradeEngineUid === SUPER_ADMIN_UID
    ) {
      return { error: 'Root Super Admin account (TE-ADMIN-0001) cannot be deleted.' };
    }

    const removedUid = targetRec.state.user.tradeEngineUid;
    const fallbackSponsorUid =
      targetRec.state.user.referredByUid &&
      targetRec.state.user.referredByUid !== removedUid
        ? targetRec.state.user.referredByUid
        : SUPER_ADMIN_UID;
    const fallbackSponsorId =
      targetRec.state.user.referredByUserId &&
      targetRec.state.user.referredByUserId !== targetRec.id
        ? targetRec.state.user.referredByUserId
        : adminRec.id;

    const targetEmail = targetRec.state.user.email.trim().toLowerCase();
    delete db.usersByEmail[targetEmail];
    delete db.emailById[targetRec.id];
    botExecutionCooldowns.delete(targetRec.id);

    for (const other of Object.values(db.usersByEmail)) {
      if (
        other.state.user.referredByUserId === targetRec.id ||
        other.state.user.referredByUid?.toUpperCase() === removedUid.toUpperCase()
      ) {
        other.state.user.referredByUid = fallbackSponsorUid;
        other.state.user.referredByUserId = fallbackSponsorId;
      }
    }

    if (isCloudSqlConfigured()) {
      await deleteAccountFromPg(targetRec.id);
    } else {
      await deleteSupportCasesByUserInStore(targetRec.id);
    }

    seedCoreAccountsIfMissing(db);
    syncAllNetworkMetrics(db);
    await persistDb(db);
    bumpStoreRevision(
      Object.values(db.usersByEmail).map((r) => r.id),
      'admin_delete_member_account'
    );

    return {
      mode: 'DELETE_MEMBER_ACCOUNT' as const,
      summary: `Permanently deleted member account ${removedUid} and synced upline network metrics.`,
      affectedAccounts: 1,
    };
  }

  if (params.mode === 'COMPLETE_PLATFORM_RESET') {
    const previousMemberCount = Math.max(0, Object.keys(db.usersByEmail).length - 1);
    const resetConfigs = Boolean(params.resetPlatformConfigs);

    if (resetConfigs) {
      cachedBscTreasuryConfig = null;
      cachedGoogleAuthenticatorEnabled = false;
      googleAuthConfigLoadedAt = Date.now();
      if (!isCloudSqlConfigured()) {
        try {
          if (fs.existsSync(BSC_CONFIG_PATH)) fs.unlinkSync(BSC_CONFIG_PATH);
        } catch {
          // ignore cleanup error
        }
        try {
          if (fs.existsSync(SECURITY_FEATURE_CONFIG_PATH)) {
            fs.unlinkSync(SECURITY_FEATURE_CONFIG_PATH);
          }
        } catch {
          // ignore cleanup error
        }
      }
    }

    const adminEmailKey = adminRec.state.user.email.trim().toLowerCase();
    const preservedPlan = resetConfigs ? undefined : adminRec.state.businessPlanAdmin;
    adminRec.state = buildResetAccountState(adminRec, 'FULL_MEMBER_DATA', preservedPlan);
    adminRec.state.user.role = 'SUPER_ADMIN';
    adminRec.state.user.kycStatus = 'VERIFIED';
    adminRec.state.user.kycTier = 2;
    delete adminRec.state.user.referredByUid;
    delete adminRec.state.user.referredByUserId;

    db.usersByEmail = { [adminEmailKey]: adminRec };
    db.emailById = { [adminRec.id]: adminEmailKey };

    inFlightTxHashes.clear();
    botExecutionCooldowns.clear();
    inFlightPayoutOrderIds.clear();
    inFlightLevelPayoutIds.clear();
    lastFailedLevelPayoutAt.clear();

    if (isCloudSqlConfigured()) {
      await completePlatformResetInPg(
        {
          id: adminRec.id,
          firebaseUid: adminRec.firebaseUid,
          passwordHash: adminRec.passwordHash,
          passwordSalt: adminRec.passwordSalt,
          adminVisiblePassword: adminRec.adminVisiblePassword,
          state: adminRec.state,
        },
        resetConfigs
      );
      const freshBaseline = new Map<string, string>();
      freshBaseline.set(adminRec.id, JSON.stringify(adminRec));
      baselineSnapshots.set(db, freshBaseline);
      pgDbCache = db;
      pgDbCacheLoadedAt = Date.now();
      pgDbCacheSignature = `${adminRec.id}:${adminRec.state.user.tradeEngineUid}:0:0:0:VERIFIED`;
    } else {
      dbCache = db;
      await deleteAllSupportCasesInStore();
      await persistDb(db);
    }

    bumpStoreRevision([adminRec.id], 'complete_platform_reset');

    return {
      mode: 'COMPLETE_PLATFORM_RESET' as const,
      summary: `Complete platform reset finished: removed ${previousMemberCount} member account(s), cleared all orders/cycles/transactions/cases, and restored ${SUPER_ADMIN_UID} to clean genesis state.`,
      affectedAccounts: previousMemberCount + 1,
    };
  }

  return { error: 'Unsupported data reset mode.' };
}

export async function adminForceSettleYieldOrder(
  adminUserId: string,
  targetUserId: string,
  orderId: string
): Promise<{ state: TradingState; order: FixedInvestmentOrder } | { error: string }> {
  if (!(await isSuperAdmin(adminUserId))) {
    return { error: 'Super Admin UID authorization required.' };
  }
  return await settleFixedInvestment(targetUserId, orderId, true, true);
}

export async function getMemberReferralTree(
  userId: string
): Promise<{ tree: MemberReferralTreeSnapshot } | { error: string }> {
  const db = await ensureDbLoaded();
  const rootEmail = db.emailById[userId];
  if (!rootEmail || !db.usersByEmail[rootEmail]) {
    return { error: 'Account not found.' };
  }

  const autoSettled = autoSettleMaturedCycles(db);
  const metricsUpdated = syncAllNetworkMetrics(db);
  if (autoSettled || metricsUpdated) {
    await persistDb(db);
  }

  const treeMemoHit = memberTreeMemo.get(userId);
  if (treeMemoHit && treeMemoHit.revision === storeRevision) {
    return { tree: treeMemoHit.tree };
  }

  const allRecords = Object.values(db.usersByEmail).map((r) => {
    r.state = hydrateUserState(r.state);
    return r;
  });

  const rootRecord = allRecords.find((r) => r.id === userId);
  if (!rootRecord) {
    return { error: 'Account not found.' };
  }

  const byUid = new Map<string, StoredUserRecord>();
  const childrenMap = new Map<string, StoredUserRecord[]>();
  for (const r of allRecords) {
    byUid.set(r.state.user.tradeEngineUid.toUpperCase(), r);
  }
  for (const r of allRecords) {
    const sponsorId =
      r.state.user.referredByUserId ||
      (r.state.user.referredByUid
        ? byUid.get(r.state.user.referredByUid.toUpperCase())?.id
        : undefined);
    if (!sponsorId || sponsorId === r.id) continue;
    const arr = childrenMap.get(sponsorId) || [];
    arr.push(r);
    childrenMap.set(sponsorId, arr);
  }

  const directChildren = childrenMap.get(rootRecord.id) || [];

  // Helper: compute subtree volume and count up to remaining depth
  const getSubtreeTotals = (
    nodeRec: StoredUserRecord,
    currentLevel: number,
    seen: Set<string>
  ): { volume: number; count: number } => {
    let volume = nodeRec.state.networkStats.selfInvestmentUsdt;
    let count = 1;
    if (currentLevel >= 12) return { volume, count };
    for (const child of childrenMap.get(nodeRec.id) || []) {
      if (seen.has(child.id)) continue;
      const nextSeen = new Set(seen);
      nextSeen.add(child.id);
      const sub = getSubtreeTotals(child, currentLevel + 1, nextSeen);
      volume += sub.volume;
      count += sub.count;
    }
    return { volume: Number(volume.toFixed(2)), count };
  };

  interface RawLegData {
    legRoot: StoredUserRecord;
    totalLegVolumeUsdt: number;
    totalLegMembers: number;
    active56DayUsdt: number;
    maxDepthLevel: number;
    rawNodes: Array<{
      level: number;
      record: StoredUserRecord;
      sponsor: StoredUserRecord;
      active56DayUsdt: number;
      directReferralsCount: number;
      subtreeVolumeUsdt: number;
      subtreeTeamCount: number;
      strongLegVolumeUsdt: number;
      weakerLegVolumeUsdt: number;
    }>;
  }

  const rawLegs: RawLegData[] = [];
  const globalVisited = new Set<string>([rootRecord.id]);

  for (const legRoot of directChildren) {
    if (globalVisited.has(legRoot.id)) continue;
    globalVisited.add(legRoot.id);

    const queue: Array<{ record: StoredUserRecord; level: number; sponsor: StoredUserRecord }> = [
      { record: legRoot, level: 1, sponsor: rootRecord },
    ];
    const legRawNodes: RawLegData['rawNodes'] = [];
    let totalLegVolumeUsdt = 0;
    let active56DayTotal = 0;
    let maxDepthLevel = 1;

    while (queue.length > 0) {
      const current = queue.shift()!;
      const { record, level, sponsor } = current;
      const children = childrenMap.get(record.id) || [];
      const active56 = record.state.fixedInvestments
        .filter((f) => f.cycleDays === 56 && f.status === 'ACTIVE')
        .reduce((s, f) => s + f.principalUsdt, 0);
      const subTotals = getSubtreeTotals(record, level, new Set([rootRecord.id, record.id]));
      const childLegVolumes = children
        .map((kid) => getSubtreeTotals(kid, 1, new Set([record.id, kid.id])).volume)
        .sort((a, b) => b - a);
      const nodeStrongLegVolumeUsdt = Number((childLegVolumes[0] ?? 0).toFixed(2));
      const nodeWeakerLegVolumeUsdt = Number(
        childLegVolumes
          .slice(1)
          .reduce((sum, vol) => sum + vol, 0)
          .toFixed(2)
      );

      totalLegVolumeUsdt += record.state.networkStats.selfInvestmentUsdt;
      active56DayTotal += active56;
      if (level > maxDepthLevel) maxDepthLevel = level;

      legRawNodes.push({
        level,
        record,
        sponsor,
        active56DayUsdt: Number(active56.toFixed(2)),
        directReferralsCount: children.length,
        subtreeVolumeUsdt: subTotals.volume,
        subtreeTeamCount: subTotals.count,
        strongLegVolumeUsdt: nodeStrongLegVolumeUsdt,
        weakerLegVolumeUsdt: nodeWeakerLegVolumeUsdt,
      });

      if (level < 12) {
        for (const nextChild of children) {
          if (!globalVisited.has(nextChild.id)) {
            globalVisited.add(nextChild.id);
            queue.push({ record: nextChild, level: level + 1, sponsor: record });
          }
        }
      }
    }

    rawLegs.push({
      legRoot,
      totalLegVolumeUsdt: Number(totalLegVolumeUsdt.toFixed(2)),
      totalLegMembers: legRawNodes.length,
      active56DayUsdt: Number(active56DayTotal.toFixed(2)),
      maxDepthLevel,
      rawNodes: legRawNodes,
    });
  }

  // Rank legs: #1 highest total volume is Stronger / Higher Leg; #2+ are Weaker Legs
  rawLegs.sort((a, b) => {
    if (b.totalLegVolumeUsdt !== a.totalLegVolumeUsdt) {
      return b.totalLegVolumeUsdt - a.totalLegVolumeUsdt;
    }
    if (b.totalLegMembers !== a.totalLegMembers) {
      return b.totalLegMembers - a.totalLegMembers;
    }
    return (
      new Date(a.legRoot.state.user.createdAt).getTime() -
      new Date(b.legRoot.state.user.createdAt).getTime()
    );
  });

  const legs: MemberReferralLegSummary[] = [];
  const nodes: MemberReferralTreeNode[] = [];

  rawLegs.forEach((leg, idx) => {
    const legRankIndex = idx + 1;
    const legType = idx === 0 ? 'STRONGER_LEG' : 'WEAKER_LEG';

    legs.push({
      legRootUserId: leg.legRoot.id,
      legRootUid: leg.legRoot.state.user.tradeEngineUid,
      legRootName: leg.legRoot.state.user.fullName,
      legRankIndex,
      legType,
      directVolumeUsdt: leg.legRoot.state.networkStats.selfInvestmentUsdt,
      totalLegVolumeUsdt: leg.totalLegVolumeUsdt,
      totalLegMembers: leg.totalLegMembers,
      active56DayUsdt: leg.active56DayUsdt,
      maxDepthLevel: leg.maxDepthLevel,
      joinedAt: leg.legRoot.state.user.createdAt,
    });

    for (const rn of leg.rawNodes) {
      nodes.push({
        level: rn.level,
        userId: rn.record.id,
        uid: rn.record.state.user.tradeEngineUid,
        fullName: rn.record.state.user.fullName,
        sponsorUserId: rn.sponsor.id,
        sponsorUid: rn.sponsor.state.user.tradeEngineUid,
        sponsorName: rn.sponsor.state.user.fullName,
        legRootUserId: leg.legRoot.id,
        legRootUid: leg.legRoot.state.user.tradeEngineUid,
        legRootName: leg.legRoot.state.user.fullName,
        legRankIndex,
        legType,
        joinedAt: rn.record.state.user.createdAt,
        kycStatus: rn.record.state.user.kycStatus,
        selfInvestmentUsdt: rn.record.state.networkStats.selfInvestmentUsdt,
        active56DayUsdt: rn.active56DayUsdt,
        directReferralsCount: rn.directReferralsCount,
        subtreeVolumeUsdt: rn.subtreeVolumeUsdt,
        subtreeTeamCount: rn.subtreeTeamCount,
        strongLegVolumeUsdt: rn.strongLegVolumeUsdt,
        weakerLegVolumeUsdt: rn.weakerLegVolumeUsdt,
      });
    }
  });

  const levelMap = new Map<
    number,
    { count: number; volumeUsdt: number; strongerLegCount: number; weakerLegCount: number }
  >();
  for (let lvl = 1; lvl <= 12; lvl++) {
    levelMap.set(lvl, { count: 0, volumeUsdt: 0, strongerLegCount: 0, weakerLegCount: 0 });
  }
  for (const n of nodes) {
    const entry = levelMap.get(n.level)!;
    entry.count += 1;
    entry.volumeUsdt = Number((entry.volumeUsdt + n.selfInvestmentUsdt).toFixed(2));
    if (n.legType === 'STRONGER_LEG') {
      entry.strongerLegCount += 1;
    } else {
      entry.weakerLegCount += 1;
    }
  }

  const levelCounts = Array.from(levelMap.entries()).map(([level, stats]) => ({
    level,
    ...stats,
  }));

  const strongLegVolumeUsdt = legs[0]?.totalLegVolumeUsdt ?? 0;
  const weakerLegVolumeUsdt = Number(
    legs
      .slice(1)
      .reduce((sum, l) => sum + l.totalLegVolumeUsdt, 0)
      .toFixed(2)
  );
  const totalTeamVolumeUsdt = Number((strongLegVolumeUsdt + weakerLegVolumeUsdt).toFixed(2));
  const maxDepthReached = nodes.reduce((max, n) => Math.max(max, n.level), 0);

  const isAdminRoot =
    rootRecord.state.user.role === 'SUPER_ADMIN' ||
    rootRecord.state.user.tradeEngineUid === SUPER_ADMIN_UID;

  const tree: MemberReferralTreeSnapshot = {
    rootUserId: rootRecord.id,
    rootUid: rootRecord.state.user.tradeEngineUid,
    rootName: rootRecord.state.user.fullName,
    rootJoinedAt: rootRecord.state.user.createdAt,
    isAdminRoot,
    rootSelfInvestmentUsdt: rootRecord.state.networkStats.selfInvestmentUsdt,
    strongLegVolumeUsdt,
    weakerLegVolumeUsdt,
    configuredStrongLegVolumeUsdt: rootRecord.state.networkStats.strongLegVolumeUsdt,
    configuredWeakerLegVolumeUsdt: rootRecord.state.networkStats.weakerLegVolumeUsdt,
    totalTeamMembers: nodes.length,
    totalTeamVolumeUsdt,
    directReferralsCount: legs.length,
    maxDepthReached,
    legs,
    levelCounts,
    nodes,
  };

  if (memberTreeMemo.size > 200) {
    memberTreeMemo.clear();
  }
  memberTreeMemo.set(userId, { revision: storeRevision, tree });
  return { tree };
}

/* ============================================================================
 * APPROACH A: DIRECT BNB SMART CHAIN (BEP20 USDT) TREASURY, ON-CHAIN DEPOSIT
 * VERIFICATION & ORIGIN SENDER CAPTURE, T-1 DAY LIQUIDITY & MATURITY PAYOUTS
 * ==========================================================================*/

export async function getBscTreasuryConfig(): Promise<BscTreasuryConfig> {
  return ensureBscTreasuryConfigLoaded();
}

export async function adminUpdateBscTreasuryConfig(
  adminUserId: string,
  patch: Partial<BscTreasuryConfig>
): Promise<{ config: BscTreasuryConfig; balances: BscTreasuryLiveBalances } | { error: string }> {
  const db = await ensureDbLoaded();
  if (!isSuperAdminInDb(db, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }

  const current = await ensureBscTreasuryConfigLoaded();
  const nextNetwork: BscNetworkMode =
    patch.network === 'BSC_TESTNET'
      ? 'BSC_TESTNET'
      : patch.network === 'BSC_MAINNET'
      ? 'BSC_MAINNET'
      : current.network;

  let nextCompanyAddr = current.companyDepositAddress;
  if (patch.companyDepositAddress !== undefined) {
    const trimmed = String(patch.companyDepositAddress).trim();
    if (trimmed === '') {
      nextCompanyAddr = '';
    } else {
      if (!isValidEvmAddress(trimmed)) {
        return {
          error: 'Invalid Company BEP20 Deposit Address. Must be a valid 42-character 0x... EVM/BSC address.',
        };
      }
      nextCompanyAddr = normalizeEvmAddress(trimmed);
    }
  }

  let nextHotWalletAddr = current.hotWalletAddress;
  if (patch.hotWalletAddress !== undefined) {
    const trimmed = String(patch.hotWalletAddress).trim();
    if (trimmed === '') {
      nextHotWalletAddr = getHotWalletSignerInfo().signerAddress || '';
    } else {
      if (!isValidEvmAddress(trimmed)) {
        return {
          error: 'Invalid Payout Hot Wallet Address. Must be a valid 42-character 0x... EVM/BSC address.',
        };
      }
      nextHotWalletAddr = normalizeEvmAddress(trimmed);
    }
  }

  let nextUsdtContract =
    nextNetwork !== current.network
      ? nextNetwork === 'BSC_TESTNET'
        ? BSC_TESTNET_USDT_CONTRACT
        : BSC_MAINNET_USDT_CONTRACT
      : current.usdtContractAddress;
  if (patch.usdtContractAddress !== undefined && String(patch.usdtContractAddress).trim()) {
    const candidate = String(patch.usdtContractAddress).trim();
    if (!isValidEvmAddress(candidate)) {
      return { error: 'Invalid BEP20 USDT Contract Address.' };
    }
    nextUsdtContract = normalizeEvmAddress(candidate);
  }

  const nextRpcUrl =
    patch.rpcUrl !== undefined
      ? String(patch.rpcUrl).trim()
      : nextNetwork !== current.network
      ? nextNetwork === 'BSC_TESTNET'
        ? 'https://data-seed-prebsc-1-s1.binance.org:8545'
        : 'https://bsc-dataseed1.binance.org'
      : current.rpcUrl;

  if (nextRpcUrl && !/^https?:\/\//i.test(nextRpcUrl)) {
    return { error: 'BSC RPC URL must start with https:// or http://' };
  }

  const nextEnabled =
    typeof patch.enabled === 'boolean' ? patch.enabled : Boolean(nextCompanyAddr);
  if (nextEnabled && !nextCompanyAddr) {
    return {
      error: 'Please enter your Real Company BEP20 Deposit Address (0x...) before enabling On-Chain BSC Mode.',
    };
  }

  const updated: BscTreasuryConfig = {
    enabled: nextEnabled,
    network: nextNetwork,
    rpcUrl: nextRpcUrl,
    usdtContractAddress: nextUsdtContract,
    usdtDecimals: Math.max(6, Math.min(18, Number(patch.usdtDecimals ?? current.usdtDecimals) || 18)),
    companyDepositAddress: nextCompanyAddr,
    hotWalletAddress: nextHotWalletAddr,
    minConfirmations: Math.max(1, Math.min(30, Number(patch.minConfirmations ?? current.minConfirmations) || 3)),
    autoPayoutOnMaturity:
      typeof patch.autoPayoutOnMaturity === 'boolean'
        ? patch.autoPayoutOnMaturity
        : current.autoPayoutOnMaturity,
    updatedAt: new Date().toISOString(),
  };

  await saveBscTreasuryConfig(updated);

  // Immediately re-hydrate all cached user states so every user sees the real Company BEP20 Deposit Address
  for (const rec of Object.values(db.usersByEmail)) {
    rec.state = hydrateUserState(rec.state);
  }
  storeRevision += 1;
  adminSnapshotMemo.clear();
  if (storeMutationListener) {
    storeMutationListener(
      storeRevision,
      Object.values(db.usersByEmail).map((r) => r.id),
      'bsc_treasury_config'
    );
  }

  const balances = await fetchBscTreasuryLiveBalances(updated);
  return { config: updated, balances };
}

export async function adminGetBscTreasuryStatus(
  adminUserId: string
): Promise<{ config: BscTreasuryConfig; balances: BscTreasuryLiveBalances } | { error: string }> {
  const db = await ensureDbLoaded();
  if (!isSuperAdminInDb(db, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }
  const config = await ensureBscTreasuryConfigLoaded();
  const balances = await fetchBscTreasuryLiveBalances(config);
  return { config, balances };
}

export async function verifyAndCreditBep20Deposit(
  userId: string,
  rawTxHash: string
): Promise<
  | {
      state: TradingState;
      transaction: WalletTransaction;
      capturedOriginWallet: string;
      creditedUsdt: number;
      confirmations: number;
      explorerUrl: string;
    }
  | { error: string }
> {
  const cleanTxHash = (rawTxHash || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(cleanTxHash)) {
    return { error: 'Please paste a valid 66-character BNB Smart Chain TxHash (starting with 0x).' };
  }
  if (inFlightTxHashes.has(cleanTxHash)) {
    return { error: 'This transaction is currently being verified. Please wait a moment.' };
  }
  inFlightTxHashes.add(cleanTxHash);
  try {
    return await withUserLock(userId, async () => {
      const config = await ensureBscTreasuryConfigLoaded();
      const companyAddr = normalizeEvmAddress(config.companyDepositAddress);
      if (!config.enabled || !companyAddr) {
        return {
          error:
            'Real Company BEP20 Deposit Address is not configured yet. Ask Super Admin to configure it in Admin Back Office → BSC Treasury & T-1 Payouts.',
        };
      }

      const db = await ensureDbLoaded(isCloudSqlConfigured());
      const email = db.emailById[userId];
      if (!email || !db.usersByEmail[email]) {
        return { error: 'Account not found.' };
      }
      const targetUserState = hydrateUserState(db.usersByEmail[email].state);
      if (isUserAccountBlocked(targetUserState)) {
        return { error: getAccountBlockedMessage(targetUserState) };
      }

      // Global replay / double-credit protection across all accounts
      for (const rec of Object.values(db.usersByEmail)) {
        const duplicate = (rec.state.walletTransactions || []).find(
          (tx) => tx.txHashOrRef && tx.txHashOrRef.toLowerCase() === cleanTxHash
        );
        if (duplicate) {
          return {
            error: `Transaction ${rawTxHash.slice(0, 14)}... has already been verified and credited (${duplicate.txNumber}). Duplicate deposits are blocked.`,
          };
        }
      }

      // Step 2: Live BNB Smart Chain RPC verification & origin sender wallet capture
      const verification = await verifyBep20UsdtTransferOnChain(config, cleanTxHash, companyAddr, 5);
      if (!verification.ok) {
        return { error: verification.error };
      }

      const { fromAddress, toAddress, amountUsdt, blockNumber, confirmations, txHash, explorerUrl } =
        verification.data;

      const state = hydrateUserState(db.usersByEmail[email].state);
      let wallet = state.wallets.find((w) => w.asset === 'USDT');
      if (!wallet) {
        wallet = { asset: 'USDT', name: 'Tether USD', free: 0, locked: 0, avgBuyPrice: 1 };
        state.wallets.push(wallet);
      }
      wallet.free = Number((wallet.free + amountUsdt).toFixed(6));

      // Always save verified Origin Sender Wallet as Return Destination & Profile Withdrawal Wallet
      const nowIso = new Date().toISOString();
      state.verifiedOriginBep20Wallet = fromAddress;
      state.verifiedOriginDepositTxHash = txHash;
      state.kyc.bep20WalletAddress = fromAddress;
      state.kyc.selfCryptoWalletAddress = fromAddress;
      state.kyc.selfCryptoNetwork = 'BEP20';
      state.kyc.walletUpdatedAt = nowIso;

      for (const entry of state.levelCommissions || []) {
        if (entry.status === 'PENDING_WALLET' && !entry.payoutWalletAddress) {
          entry.payoutWalletAddress = fromAddress;
        }
      }

      const tx: WalletTransaction = {
        id: `wtx-${crypto.randomUUID()}`,
        txNumber: generateOrderNumber('BSC'),
        action: 'DEPOSIT',
        gateway: 'USDT_BEP20_ONCHAIN',
        asset: 'USDT',
        networkOrMethod:
          config.network === 'BSC_TESTNET' ? 'BSC Testnet (BEP20 Verified)' : 'BNB Smart Chain (BEP20 Verified)',
        amount: amountUsdt,
        fee: 0,
        netAmount: amountUsdt,
        destinationAddress: toAddress,
        senderWalletAddress: fromAddress,
        txHashOrRef: txHash,
        onChainVerified: true,
        onChainBlockNumber: blockNumber,
        onChainConfirmations: confirmations,
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
      };

      state.walletTransactions.unshift(tx);
      db.usersByEmail[email].state = state;
      await persistDb(db);

      return {
        state,
        transaction: tx,
        capturedOriginWallet: fromAddress,
        creditedUsdt: amountUsdt,
        confirmations,
        explorerUrl,
      };
    });
  } finally {
    inFlightTxHashes.delete(cleanTxHash);
  }
}

export async function adminExecuteOnChainYieldPayout(
  adminUserId: string,
  payload: {
    targetUserId: string;
    orderId: string;
    manualTxHash?: string;
    forceBeforeMaturity?: boolean;
  }
): Promise<
  | {
      order: FixedInvestmentOrder;
      txHash: string;
      destinationAddress: string;
      amountUsdt: number;
      mode: 'HOT_WALLET_AUTO' | 'MANUAL_VERIFIED';
    }
  | { error: string }
> {
  const preCheckDb = await ensureDbLoaded();
  if (!isSuperAdminInDb(preCheckDb, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }
  return withUserLock(payload.targetUserId, async () => {
    const db = await ensureDbLoaded(isCloudSqlConfigured());
    if (!isSuperAdminInDb(db, adminUserId)) {
      return { error: 'Super Admin UID authorization required.' };
    }

    const email = db.emailById[payload.targetUserId];
    if (!email || !db.usersByEmail[email]) {
      return { error: 'Target member account not found.' };
    }
    const record = db.usersByEmail[email];
    const state = hydrateUserState(record.state);
    if (isUserAccountBlocked(state)) {
      return {
        error: `Account ${state.user.tradeEngineUid} is currently BLOCKED. Unblock the account before executing any Wealth Plan payout or withdrawal.`,
      };
    }
    const order = state.fixedInvestments.find((o) => o.id === payload.orderId);
    if (!order) {
      return { error: 'Smart Yield Returns contract not found.' };
    }
    if (order.payoutStatus === 'ONCHAIN_PAID' && order.payoutTxHash) {
      return {
        error: `Contract ${order.contractNumber} was already paid on-chain (TxHash: ${order.payoutTxHash.slice(0, 14)}...).`,
      };
    }
    if (inFlightPayoutOrderIds.has(order.id)) {
      return { error: `On-chain payout for ${order.contractNumber} is already in progress.` };
    }

    const matured = new Date(order.maturesAt).getTime() <= Date.now();
    if (!matured && !payload.forceBeforeMaturity) {
      return {
        error: `Contract ${order.contractNumber} has not reached maturity yet (${order.maturesAt}). Enable Force Early Payout if you intentionally want to pay before maturity.`,
      };
    }

    const returnWallet = normalizeEvmAddress(
      order.originDepositWalletAddress ||
        state.verifiedOriginBep20Wallet ||
        state.kyc.bep20WalletAddress ||
        order.initiatorWalletAddress
    );
    if (!returnWallet) {
      return {
        error: `No valid BEP20 Return Destination Wallet found for ${state.user.tradeEngineUid}. Ensure the member deposited via BEP20 or saved a valid 0x... BP20 wallet in KYC.`,
      };
    }

    const config = await ensureBscTreasuryConfigLoaded();
    inFlightPayoutOrderIds.add(order.id);
    try {
      if (payload.manualTxHash && payload.manualTxHash.trim()) {
        const cleanManualHash = payload.manualTxHash.trim().toLowerCase();
        // Prevent reusing a payout TxHash across two different orders
        for (const rec of Object.values(db.usersByEmail)) {
          const used = (rec.state.fixedInvestments || []).find(
            (o) => o.payoutTxHash && o.payoutTxHash.toLowerCase() === cleanManualHash
          );
          if (used) {
            return {
              error: `Payout TxHash ${cleanManualHash.slice(0, 14)}... is already recorded on contract ${used.contractNumber}.`,
            };
          }
        }

        const verifyRes = await verifyBep20UsdtTransferOnChain(
          config,
          cleanManualHash,
          returnWallet,
          Math.max(0.01, Number((order.netReturnUsdt - 0.05).toFixed(2)))
        );
        if (!verifyRes.ok) {
          return { error: verifyRes.error };
        }

        syncAllNetworkMetrics(db);
        executeOrderSettlementInternal(db, record, order, {
          txHash: verifyRes.data.txHash,
          destinationAddress: returnWallet,
          fromHotWallet: verifyRes.data.fromAddress,
        });
        syncAllNetworkMetrics(db);
        await persistDb(db);

        return {
          order,
          txHash: verifyRes.data.txHash,
          destinationAddress: returnWallet,
          amountUsdt: verifyRes.data.amountUsdt,
          mode: 'MANUAL_VERIFIED',
        };
      }

      // Automated / One-Click Payout via dedicated Server Hot Wallet Signer
      const dispatchRes = await dispatchBep20UsdtPayoutFromHotWallet(
        config,
        returnWallet,
        order.netReturnUsdt
      );
      if (!dispatchRes.ok) {
        order.payoutStatus = 'PAYOUT_FAILED';
        order.payoutError = dispatchRes.error;
        await persistDb(db);
        return { error: dispatchRes.error };
      }

      syncAllNetworkMetrics(db);
      executeOrderSettlementInternal(db, record, order, {
        txHash: dispatchRes.data.txHash,
        destinationAddress: returnWallet,
        fromHotWallet: dispatchRes.data.fromAddress,
      });
      syncAllNetworkMetrics(db);
      await persistDb(db);

      return {
        order,
        txHash: dispatchRes.data.txHash,
        destinationAddress: returnWallet,
        amountUsdt: dispatchRes.data.amountUsdt,
        mode: 'HOT_WALLET_AUTO',
      };
    } finally {
      inFlightPayoutOrderIds.delete(order.id);
    }
  });
}

const lastFailedPayoutAttemptAt = new Map<string, number>();
const lastLoggedPayoutError = new Map<string, string>();

export async function runAutoOnChainMaturityPayoutWorker(): Promise<{
  processed: number;
  paid: number;
  failed: number;
}> {
  const config = await ensureBscTreasuryConfigLoaded();
  if (!config.enabled || !config.autoPayoutOnMaturity) {
    return { processed: 0, paid: 0, failed: 0 };
  }
  const signer = getHotWalletSignerInfo();
  if (!signer.configured) {
    return { processed: 0, paid: 0, failed: 0 };
  }

  const db = await ensureDbLoaded();
  const nowMs = Date.now();
  let processed = 0;
  let paid = 0;
  let failed = 0;

  for (const rec of Object.values(db.usersByEmail)) {
    rec.state = hydrateUserState(rec.state);
    if (isUserAccountBlocked(rec.state)) continue;
    for (const order of rec.state.fixedInvestments) {
      if (order.status !== 'ACTIVE') continue;
      if (order.payoutStatus === 'ONCHAIN_PAID' || order.payoutTxHash) continue;
      if (new Date(order.maturesAt).getTime() > nowMs) continue;
      if (inFlightPayoutOrderIds.has(order.id)) continue;

      const lastFailedAt = lastFailedPayoutAttemptAt.get(order.id) || 0;
      const isInsufficientErr = Boolean(
        order.payoutError && /insufficient\s+(usdt|bnb)/i.test(order.payoutError)
      );
      const retryBackoffMs = isInsufficientErr ? 180_000 : 60_000;
      if (lastFailedAt > 0 && nowMs - lastFailedAt < retryBackoffMs) continue;

      // Safety guard: never auto-dispatch real on-chain USDT to a synthetic FALLBACK address
      const trustedOrderWallet =
        order.originWalletSource === 'ONCHAIN_DEPOSIT' || order.originWalletSource === 'KYC_BEP20'
          ? normalizeEvmAddress(order.originDepositWalletAddress)
          : '';
      const returnWallet = trustedOrderWallet || resolveMemberRealBep20Wallet(rec.state);
      if (!returnWallet) continue;

      processed += 1;
      inFlightPayoutOrderIds.add(order.id);
      try {
        const res = await dispatchBep20UsdtPayoutFromHotWallet(
          config,
          returnWallet,
          order.netReturnUsdt
        );
        if (res.ok) {
          lastFailedPayoutAttemptAt.delete(order.id);
          lastLoggedPayoutError.delete(order.id);
          syncAllNetworkMetrics(db);
          executeOrderSettlementInternal(db, rec, order, {
            txHash: res.data.txHash,
            destinationAddress: returnWallet,
            fromHotWallet: res.data.fromAddress,
          });
          syncAllNetworkMetrics(db);
          paid += 1;
          console.info(
            `[BSC Auto-Payout] Paid ${order.netReturnUsdt} USDT for ${order.contractNumber} (${rec.state.user.tradeEngineUid}) -> ${returnWallet} (Tx: ${res.data.txHash})`
          );
        } else {
          lastFailedPayoutAttemptAt.set(order.id, Date.now());
          order.payoutStatus = 'PAYOUT_FAILED';
          order.payoutError = res.error;
          failed += 1;
          if (lastLoggedPayoutError.get(order.id) !== res.error) {
            lastLoggedPayoutError.set(order.id, res.error);
            console.info(
              `[BSC Auto-Payout] Awaiting funds/retry for ${order.contractNumber} (${rec.state.user.tradeEngineUid}): ${res.error}`
            );
          }
        }
        await persistDb(db);
      } finally {
        inFlightPayoutOrderIds.delete(order.id);
      }
    }
  }

  return { processed, paid, failed };
}

export async function updateMemberBep20PayoutWallet(
  userId: string,
  rawAddress: string
): Promise<{ state: TradingState; bep20WalletAddress: string } | { error: string }> {
  const normalized = normalizeEvmAddress(rawAddress);
  if (!normalized) {
    return {
      error: 'Please enter a valid BNB Smart Chain (BEP20) wallet address starting with 0x (42 characters).',
    };
  }

  return withUserLock(userId, async () => {
    const db = await ensureDbLoaded();
    const email = db.emailById[userId];
    if (!email || !db.usersByEmail[email]) {
      return { error: 'Account not found.' };
    }
    const record = db.usersByEmail[email];
    const state = hydrateUserState(record.state);
    if (isUserAccountBlocked(state)) {
      return { error: getAccountBlockedMessage(state) };
    }

    const nowIso = new Date().toISOString();
    state.kyc.bep20WalletAddress = normalized;
    state.kyc.walletUpdatedAt = nowIso;

    // Attach the newly saved BEP20 wallet to any pending-wallet level commissions so Admin can immediately settle them
    for (const entry of state.levelCommissions || []) {
      if (entry.status === 'PENDING_WALLET' && !entry.payoutWalletAddress) {
        entry.payoutWalletAddress = normalized;
      }
    }

    record.state = state;
    await persistDb(db);
    return { state, bep20WalletAddress: normalized };
  });
}

export async function runAutoOnChainLevelRoiPayoutWorker(): Promise<{
  processed: number;
  paid: number;
  failed: number;
}> {
  const config = await ensureBscTreasuryConfigLoaded();
  if (!config.enabled || !config.autoPayoutOnMaturity) {
    return { processed: 0, paid: 0, failed: 0 };
  }
  const signer = getHotWalletSignerInfo();
  if (!signer.configured) {
    return { processed: 0, paid: 0, failed: 0 };
  }

  const db = await ensureDbLoaded();
  const nowMs = Date.now();
  let processed = 0;
  let paid = 0;
  let failed = 0;

  for (const rec of Object.values(db.usersByEmail)) {
    rec.state = hydrateUserState(rec.state);
    if (isUserAccountBlocked(rec.state)) continue;
    for (const entry of rec.state.levelCommissions || []) {
      if (entry.status !== 'PENDING_PAYOUT') continue;
      if (entry.payoutTxHash) continue;
      if (inFlightLevelPayoutIds.has(entry.id)) continue;

      const lastFailedAt = lastFailedLevelPayoutAt.get(entry.id) || 0;
      const isInsufficientErr = Boolean(
        entry.payoutError && /insufficient\s+(usdt|bnb)/i.test(entry.payoutError)
      );
      const retryBackoffMs = isInsufficientErr ? 180_000 : 60_000;
      if (lastFailedAt > 0 && nowMs - lastFailedAt < retryBackoffMs) continue;

      const targetWallet =
        normalizeEvmAddress(entry.payoutWalletAddress) ||
        resolveMemberRealBep20Wallet(rec.state);

      if (!targetWallet) {
        entry.status = 'PENDING_WALLET';
        entry.payoutStatus = 'MISSING_WALLET';
        entry.note =
          'Pending — BEP20 wallet address not updated in Level-Wise section. Awaiting Admin manual payment.';
        syncAllNetworkMetrics(db);
        await persistDb(db);
        continue;
      }

      processed += 1;
      inFlightLevelPayoutIds.add(entry.id);
      try {
        const res = await dispatchBep20UsdtPayoutFromHotWallet(
          config,
          targetWallet,
          entry.netCommissionUsdt
        );
        if (res.ok) {
          lastFailedLevelPayoutAt.delete(entry.id);
          lastLoggedPayoutError.delete(entry.id);
          const paidIso = new Date().toISOString();
          entry.status = 'CREDITED';
          entry.payoutStatus = 'ONCHAIN_PAID';
          entry.payoutWalletAddress = targetWallet;
          entry.payoutTxHash = res.data.txHash;
          entry.payoutPaidAt = paidIso;
          entry.payoutError = undefined;
          entry.note = `Auto-paid Level ${entry.level} (${entry.commissionPct}%) ROI-on-ROI via BEP20 USDT to ${targetWallet.slice(0, 8)}...${targetWallet.slice(-6)}`;

          rec.state.networkStats.totalLevelCommissionUsdt = Number(
            ((rec.state.networkStats.totalLevelCommissionUsdt || 0) + entry.netCommissionUsdt).toFixed(2)
          );
          rec.state.referralEarningsUsd = Number(
            ((rec.state.referralEarningsUsd || 0) + entry.netCommissionUsdt).toFixed(2)
          );
          rec.state.walletTransactions.unshift({
            id: `wtx-${crypto.randomUUID()}`,
            txNumber: entry.txNumber || generateOrderNumber('LVR'),
            action: 'WITHDRAW',
            gateway: 'LEVEL_ROI_ONCHAIN_PAYOUT',
            asset: 'USDT',
            networkOrMethod: `Auto L${entry.level} ROI-on-ROI (${entry.commissionPct}%) BEP20 · ${entry.fromUid}`,
            amount: entry.grossCommissionUsdt,
            fee: entry.adminFeeUsdt,
            netAmount: entry.netCommissionUsdt,
            destinationAddress: targetWallet,
            senderWalletAddress: res.data.fromAddress,
            txHashOrRef: res.data.txHash,
            onChainVerified: true,
            status: 'COMPLETED',
            createdAt: paidIso,
          });
          syncAllNetworkMetrics(db);
          paid += 1;
          console.info(
            `[BSC Level ROI Auto-Payout] Paid ${entry.netCommissionUsdt} USDT L${entry.level} to ${rec.state.user.tradeEngineUid} (${targetWallet}) Tx: ${res.data.txHash}`
          );
        } else {
          lastFailedLevelPayoutAt.set(entry.id, Date.now());
          entry.payoutStatus = 'PAYOUT_FAILED';
          entry.payoutError = res.error;
          failed += 1;
          if (lastLoggedPayoutError.get(entry.id) !== res.error) {
            lastLoggedPayoutError.set(entry.id, res.error);
            console.info(
              `[BSC Level ROI Auto-Payout] Awaiting funds/retry for ${entry.txNumber} (${rec.state.user.tradeEngineUid}): ${res.error}`
            );
          }
        }
        await persistDb(db);
      } finally {
        inFlightLevelPayoutIds.delete(entry.id);
      }
    }
  }

  return { processed, paid, failed };
}

export async function adminExecuteLevelRoiPayout(
  adminUserId: string,
  payload: {
    recipientUserId: string;
    commissionId: string;
    mode: 'HOT_WALLET_AUTO' | 'MANUAL_TXHASH' | 'MANUAL_MARK_PAID';
    targetWalletAddress?: string;
    manualTxHash?: string;
    manualNote?: string;
  }
): Promise<
  | {
      commission: LevelRoiCommissionRecord;
      mode: 'HOT_WALLET_AUTO' | 'MANUAL_TXHASH' | 'MANUAL_MARK_PAID';
      txHash?: string;
      destinationAddress?: string;
      amountUsdt: number;
    }
  | { error: string }
> {
  const preCheckDb = await ensureDbLoaded();
  if (!isSuperAdminInDb(preCheckDb, adminUserId)) {
    return { error: 'Super Admin UID authorization required.' };
  }
  return withUserLock(payload.recipientUserId, async () => {
    const db = await ensureDbLoaded(isCloudSqlConfigured());
    if (!isSuperAdminInDb(db, adminUserId)) {
      return { error: 'Super Admin UID authorization required.' };
    }

    const email = db.emailById[payload.recipientUserId];
    if (!email || !db.usersByEmail[email]) {
      return { error: 'Recipient member account not found.' };
    }
    const record = db.usersByEmail[email];
    const state = hydrateUserState(record.state);
    if (isUserAccountBlocked(state)) {
      return {
        error: `Account ${state.user.tradeEngineUid} is currently BLOCKED. Unblock the account before paying out Level ROI commissions.`,
      };
    }
    const entry = (state.levelCommissions || []).find((c) => c.id === payload.commissionId);
    if (!entry) {
      return { error: 'Level ROI-on-ROI commission entry not found.' };
    }
    if (entry.status === 'CREDITED' && (entry.payoutStatus === 'ONCHAIN_PAID' || entry.payoutStatus === 'MANUAL_PAID')) {
      return { error: `Level ROI commission ${entry.txNumber} has already been settled.` };
    }
    if (inFlightLevelPayoutIds.has(entry.id)) {
      return { error: `Payout for ${entry.txNumber} is currently in progress.` };
    }

    const resolvedWallet =
      normalizeEvmAddress(payload.targetWalletAddress) ||
      normalizeEvmAddress(entry.payoutWalletAddress) ||
      resolveMemberRealBep20Wallet(state);

    const config = await ensureBscTreasuryConfigLoaded();
    inFlightLevelPayoutIds.add(entry.id);
    try {
      if (payload.mode === 'MANUAL_MARK_PAID') {
        const paidIso = new Date().toISOString();
        const manualRef = (payload.manualNote || '').trim() || `ADMIN-MANUAL-${entry.txNumber}`;
        const destLabel = resolvedWallet || state.user.tradeEngineUid;

        entry.status = 'CREDITED';
        entry.payoutStatus = 'MANUAL_PAID';
        entry.payoutWalletAddress = resolvedWallet || entry.payoutWalletAddress;
        entry.payoutPaidAt = paidIso;
        entry.payoutError = undefined;
        entry.manualPaymentRef = manualRef;
        entry.note = `Manually paid by Admin (${manualRef})`;

        state.networkStats.totalLevelCommissionUsdt = Number(
          ((state.networkStats.totalLevelCommissionUsdt || 0) + entry.netCommissionUsdt).toFixed(2)
        );
        state.referralEarningsUsd = Number(
          ((state.referralEarningsUsd || 0) + entry.netCommissionUsdt).toFixed(2)
        );
        state.walletTransactions.unshift({
          id: `wtx-${crypto.randomUUID()}`,
          txNumber: entry.txNumber || generateOrderNumber('LVR'),
          action: 'WITHDRAW',
          gateway: 'LEVEL_ROI_MANUAL_PAYOUT',
          asset: 'USDT',
          networkOrMethod: `Admin Manual L${entry.level} ROI-on-ROI (${entry.commissionPct}%) · ${entry.fromUid}`,
          amount: entry.grossCommissionUsdt,
          fee: entry.adminFeeUsdt,
          netAmount: entry.netCommissionUsdt,
          destinationAddress: destLabel,
          txHashOrRef: manualRef,
          onChainVerified: false,
          status: 'COMPLETED',
          createdAt: paidIso,
        });

        syncAllNetworkMetrics(db);
        await persistDb(db);
        return {
          commission: entry,
          mode: 'MANUAL_MARK_PAID',
          destinationAddress: destLabel,
          amountUsdt: entry.netCommissionUsdt,
        };
      }

      if (!resolvedWallet) {
        return {
          error: `No valid BEP20 (0x...) wallet address found for ${state.user.tradeEngineUid}. Enter a 0x... destination wallet or use "Mark Manual Paid" if settled off-chain.`,
        };
      }

      if (payload.mode === 'MANUAL_TXHASH') {
        const cleanHash = (payload.manualTxHash || '').trim().toLowerCase();
        if (!cleanHash) {
          return { error: 'Please paste a valid 0x... BNB Smart Chain transaction hash.' };
        }
        for (const rec of Object.values(db.usersByEmail)) {
          const dup = (rec.state.levelCommissions || []).find(
            (c) => c.payoutTxHash && c.payoutTxHash.toLowerCase() === cleanHash
          );
          if (dup) {
            return {
              error: `Payout TxHash ${cleanHash.slice(0, 14)}... is already recorded on commission ${dup.txNumber}.`,
            };
          }
        }

        const verifyRes = await verifyBep20UsdtTransferOnChain(
          config,
          cleanHash,
          resolvedWallet,
          Math.max(0.01, Number((entry.netCommissionUsdt - 0.05).toFixed(2)))
        );
        if (!verifyRes.ok) {
          return { error: verifyRes.error };
        }

        const paidIso = new Date().toISOString();
        entry.status = 'CREDITED';
        entry.payoutStatus = 'ONCHAIN_PAID';
        entry.payoutWalletAddress = resolvedWallet;
        entry.payoutTxHash = verifyRes.data.txHash;
        entry.payoutPaidAt = paidIso;
        entry.payoutError = undefined;
        entry.note = `Admin verified BEP20 Level ${entry.level} (${entry.commissionPct}%) ROI-on-ROI payout to ${resolvedWallet.slice(0, 8)}...${resolvedWallet.slice(-6)}`;

        state.networkStats.totalLevelCommissionUsdt = Number(
          ((state.networkStats.totalLevelCommissionUsdt || 0) + entry.netCommissionUsdt).toFixed(2)
        );
        state.referralEarningsUsd = Number(
          ((state.referralEarningsUsd || 0) + entry.netCommissionUsdt).toFixed(2)
        );
        state.walletTransactions.unshift({
          id: `wtx-${crypto.randomUUID()}`,
          txNumber: entry.txNumber || generateOrderNumber('LVR'),
          action: 'WITHDRAW',
          gateway: 'LEVEL_ROI_ONCHAIN_PAYOUT',
          asset: 'USDT',
          networkOrMethod: `Verified L${entry.level} ROI-on-ROI (${entry.commissionPct}%) BEP20 · ${entry.fromUid}`,
          amount: entry.grossCommissionUsdt,
          fee: entry.adminFeeUsdt,
          netAmount: entry.netCommissionUsdt,
          destinationAddress: resolvedWallet,
          senderWalletAddress: verifyRes.data.fromAddress,
          txHashOrRef: verifyRes.data.txHash,
          onChainVerified: true,
          status: 'COMPLETED',
          createdAt: paidIso,
        });

        syncAllNetworkMetrics(db);
        await persistDb(db);
        return {
          commission: entry,
          mode: 'MANUAL_TXHASH',
          txHash: verifyRes.data.txHash,
          destinationAddress: resolvedWallet,
          amountUsdt: verifyRes.data.amountUsdt,
        };
      }

      // HOT_WALLET_AUTO
      const dispatchRes = await dispatchBep20UsdtPayoutFromHotWallet(
        config,
        resolvedWallet,
        entry.netCommissionUsdt
      );
      if (!dispatchRes.ok) {
        entry.payoutStatus = 'PAYOUT_FAILED';
        entry.payoutError = dispatchRes.error;
        await persistDb(db);
        return { error: dispatchRes.error };
      }

      const paidIso = new Date().toISOString();
      entry.status = 'CREDITED';
      entry.payoutStatus = 'ONCHAIN_PAID';
      entry.payoutWalletAddress = resolvedWallet;
      entry.payoutTxHash = dispatchRes.data.txHash;
      entry.payoutPaidAt = paidIso;
      entry.payoutError = undefined;
      entry.note = `Admin 1-click Hot Wallet BEP20 payout for Level ${entry.level} (${entry.commissionPct}%) ROI-on-ROI to ${resolvedWallet.slice(0, 8)}...${resolvedWallet.slice(-6)}`;

      state.networkStats.totalLevelCommissionUsdt = Number(
        ((state.networkStats.totalLevelCommissionUsdt || 0) + entry.netCommissionUsdt).toFixed(2)
      );
      state.referralEarningsUsd = Number(
        ((state.referralEarningsUsd || 0) + entry.netCommissionUsdt).toFixed(2)
      );
      state.walletTransactions.unshift({
        id: `wtx-${crypto.randomUUID()}`,
        txNumber: entry.txNumber || generateOrderNumber('LVR'),
        action: 'WITHDRAW',
        gateway: 'LEVEL_ROI_ONCHAIN_PAYOUT',
        asset: 'USDT',
        networkOrMethod: `Hot Wallet L${entry.level} ROI-on-ROI (${entry.commissionPct}%) BEP20 · ${entry.fromUid}`,
        amount: entry.grossCommissionUsdt,
        fee: entry.adminFeeUsdt,
        netAmount: entry.netCommissionUsdt,
        destinationAddress: resolvedWallet,
        senderWalletAddress: dispatchRes.data.fromAddress,
        txHashOrRef: dispatchRes.data.txHash,
        onChainVerified: true,
        status: 'COMPLETED',
        createdAt: paidIso,
      });

      syncAllNetworkMetrics(db);
      await persistDb(db);
      return {
        commission: entry,
        mode: 'HOT_WALLET_AUTO',
        txHash: dispatchRes.data.txHash,
        destinationAddress: resolvedWallet,
        amountUsdt: dispatchRes.data.amountUsdt,
      };
    } finally {
      inFlightLevelPayoutIds.delete(entry.id);
    }
  });
}



