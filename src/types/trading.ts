export type AppRoute =
  | 'dashboard'
  | 'terminal'
  | 'futures'
  | 'options'
  | 'p2p'
  | 'business_plan'
  | 'buy_sell'
  | 'order_execution'
  | 'order_history'
  | 'assets'
  | 'ai_bot'
  | 'investment_control'
  | 'coaches'
  | 'price_pool'
  | 'reward_hub'
  | 'kyc'
  | 'api_connect'
  | 'invite_friends'
  | 'genealogy'
  | 'genealogy_levels'
  | 'genealogy_ledger'
  | 'my_earnings'
  | 'my_earnings_direct'
  | 'my_earnings_level_roi'
  | 'my_earnings_rank'
  | 'my_earnings_self_investment'
  | 'more_options'
  | 'admin_backoffice';

export type OrderSide = 'BUY' | 'SELL';
export type OrderType = 'LIMIT' | 'MARKET' | 'STOP_LIMIT' | 'OCO' | 'TRAILING_STOP';
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';
export type OrderStatus = 'FILLED' | 'OPEN' | 'PARTIAL' | 'CANCELED';
export type OrderSource = 'SPOT_TERMINAL' | 'BUY_SELL' | 'AI_BOT';

export interface UserProfile {
  id: string;
  tradeEngineUid: string; // e.g. TE-84920174 or TE-ADMIN-0001
  fullName: string;
  email: string;
  countryCode?: string;
  mobileNumber?: string;
  fullMobile?: string;
  referralCode: string;
  referredByUid?: string;
  referredByUserId?: string;
  role?: 'USER' | 'SUPER_ADMIN';
  isBlocked?: boolean;
  blockedAt?: string | null;
  blockedReason?: string | null;
  kycStatus: 'UNVERIFIED' | 'PENDING' | 'VERIFIED';
  kycTier: 0 | 1 | 2;
  createdAt: string;
}

export interface MarketPair {
  symbol: string;       // e.g. BTCUSDT
  baseAsset: string;    // e.g. BTC
  quoteAsset: string;   // e.g. USDT
  displayPair: string;  // e.g. BTC/USDT
  name: string;         // e.g. Bitcoin
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24hUsd: number;
  category: 'Layer 1' | 'DeFi' | 'Layer 2' | 'AI & Compute' | 'Meme' | 'Payments';
}

export interface OrderBookLevel {
  price: number;
  qty: number;
  totalUsd: number;
  depthPct: number;
}

export interface OrderBookSnapshot {
  symbol: string;
  asks: OrderBookLevel[];
  bids: OrderBookLevel[];
  spread: number;
  spreadPct: number;
  updatedAt: number;
}

export interface MarketTrade {
  id: string;
  price: number;
  qty: number;
  quoteUsd: number;
  side: OrderSide;
  time: number;
}

export interface Candle {
  time: number; // unix ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OrderFillLeg {
  fillId: string;
  side?: OrderSide;
  legLabel?: string;
  price: number;
  qty: number;
  feeUsd: number;
  tradingFeeUsd?: number;
  platformFeeUsd?: number;
  liquidity: 'MAKER' | 'TAKER';
  timestamp: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string; // e.g. ORD-94827104
  symbol: string;      // e.g. SOLUSDT
  displayPair: string; // e.g. SOL/USDT
  baseAsset: string;
  quoteAsset: string;
  side: OrderSide;
  orderType: OrderType;
  source: OrderSource;
  status: OrderStatus;
  requestedQty: number;
  filledQty: number;
  filledPct: number;
  limitPrice: number;
  triggerPrice?: number;
  takeProfitPrice?: number;
  stopLossPrice?: number;
  trailingDeltaPct?: number;
  timeInForce?: TimeInForce;
  postOnly?: boolean;
  avgPrice: number;
  buyPrice?: number;        // Live market Buy price in USDT
  sellPrice?: number;       // Live market Sell price in USDT
  totalUsd: number;
  feeUsd: number;           // Combined Trading + Platform fee in quote asset
  tradingFeeUsd?: number;   // Exchange maker/taker trading fee
  platformFeeUsd?: number;  // Trade Engine platform execution fee
  feeAsset: string;
  grossProfitUsd: number;   // Gross profit/loss before fees: (sellPrice - buyPrice) * filledQty
  netProfitUsd: number;     // Net profit/loss after trading & platform fees
  pnlPct: number;           // Percentage return on order capital
  createdAt: string;        // Entry / Buy Date & Time
  executedAt: string;       // Exit / Sell Execution Date & Time
  strategyName?: string;
  executionVenue: string;
  cycleId?: string;
  cycleContractNumber?: string;
  cycleDay?: number;
  cycleTotalDays?: number;
  fills: OrderFillLeg[];
}

export interface WalletAsset {
  asset: string;
  name: string;
  free: number;
  locked: number;
  avgBuyPrice: number;
}

/* --- DEPOSIT & WITHDRAWAL GATEWAY INFRASTRUCTURE --- */
export type DepositGateway = 'USDT' | 'USDC' | 'BTC' | 'ETH' | 'PAYPAL' | 'BANK_WIRE';
export type WithdrawGateway = 'CRYPTO' | 'BANK_WIRE' | 'PAYPAL' | 'WISE' | 'REVOLUT' | 'SEPA' | 'CARD';

export interface DepositAddressRecord {
  asset: 'USDT' | 'USDC' | 'BTC' | 'ETH';
  network: string;
  networkLabel: string;
  address: string;
  memoTag?: string;
  minDeposit: number;
  confirmations: number;
  estArrival: string;
}

export type BscNetworkMode = 'BSC_MAINNET' | 'BSC_TESTNET';

export interface BscTreasuryConfig {
  enabled: boolean;
  network: BscNetworkMode;
  rpcUrl: string;
  usdtContractAddress: string;
  usdtDecimals: number;
  companyDepositAddress: string;
  hotWalletAddress: string;
  minConfirmations: number;
  autoPayoutOnMaturity: boolean;
  updatedAt: string;
}

export interface BscPublicDepositConfig {
  enabled: boolean;
  network: BscNetworkMode;
  chainId: number;
  usdtContractAddress: string;
  usdtDecimals: number;
  companyDepositAddress: string;
  minConfirmations: number;
  explorerBaseUrl: string;
}

export interface BscTreasuryLiveBalances {
  checkedAt: string;
  network: BscNetworkMode;
  rpcConnected: boolean;
  rpcError?: string;
  blockNumber?: number;
  companyDepositAddress: string;
  companyDepositUsdtBalance: number;
  companyDepositBnbBalance: number;
  hotWalletAddress: string;
  hotWalletUsdtBalance: number;
  hotWalletBnbBalance: number;
  signerConfigured: boolean;
  signerAddress: string | null;
  signerAddressMatchesHotWallet: boolean;
}

export interface WalletTransaction {
  id: string;
  txNumber: string;
  action: 'DEPOSIT' | 'WITHDRAW';
  gateway: string;
  asset: string;
  networkOrMethod: string;
  amount: number;
  fee: number;
  netAmount: number;
  destinationAddress: string;
  txHashOrRef: string;
  status: 'COMPLETED' | 'PENDING' | 'PROCESSING';
  createdAt: string;
  senderWalletAddress?: string;
  onChainVerified?: boolean;
  onChainBlockNumber?: number;
  onChainConfirmations?: number;
}

/* --- FUTURES TRADING INFRASTRUCTURE --- */
export type FuturesMarginMode = 'CROSS' | 'ISOLATED';
export type FuturesPositionSide = 'LONG' | 'SHORT';
export type FuturesOrderType = 'MARKET' | 'LIMIT' | 'STOP_MARKET';

export interface FuturesPosition {
  id: string;
  symbol: string;       // e.g. BTCUSDT
  contract: string;     // e.g. BTCUSDT-PERP
  baseAsset: string;
  side: FuturesPositionSide;
  marginMode: FuturesMarginMode;
  leverage: number;
  qty: number;
  entryPrice: number;
  marginUsdt: number;
  liquidationPrice: number;
  takeProfitPrice?: number;
  stopLossPrice?: number;
  openedAt: string;
}

export interface FuturesOrderRecord {
  id: string;
  orderNumber: string;
  symbol: string;
  contract: string;
  side: FuturesPositionSide;
  action: 'OPEN' | 'CLOSE' | 'REDUCE' | 'ADD';
  orderType: FuturesOrderType;
  marginMode: FuturesMarginMode;
  leverage: number;
  qty: number;
  execPrice: number;
  notionalUsdt: number;
  marginUsdt: number;
  feeUsdt: number;
  realizedPnlUsdt: number;
  status: 'FILLED' | 'OPEN';
  createdAt: string;
}

/* --- OPTIONS TRADING INFRASTRUCTURE --- */
export type OptionKind = 'CALL' | 'PUT';
export type OptionSide = 'BUY' | 'SELL';

export interface OptionContract {
  contractId: string;
  underlying: string;
  expiryDays: number;
  expiryDate: string;
  strike: number;
  kind: OptionKind;
  markPriceUsdt: number;
  bidUsdt: number;
  askUsdt: number;
  ivPct: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  openInterest: number;
}

export interface OptionPosition {
  id: string;
  contractId: string;
  underlying: string;
  expiryDays: number;
  expiryDate: string;
  strike: number;
  kind: OptionKind;
  side: OptionSide;
  contracts: number;
  entryPremiumUsdt: number;
  totalPremiumUsdt: number;
  ivPct: number;
  openedAt: string;
}

export interface OptionOrderRecord {
  id: string;
  orderNumber: string;
  contractId: string;
  underlying: string;
  strike: number;
  kind: OptionKind;
  side: OptionSide;
  action: 'OPEN' | 'SETTLE';
  contracts: number;
  premiumUsdt: number;
  totalUsdt: number;
  feeUsdt: number;
  realizedPnlUsdt: number;
  createdAt: string;
}

/* --- P2P MARKETPLACE INFRASTRUCTURE --- */
export type P2PSide = 'BUY' | 'SELL';
export type P2PAsset = 'USDT' | 'USDC' | 'BTC' | 'ETH';
export type P2PFiat = 'USD' | 'EUR' | 'GBP' | 'INR' | 'AED';
export type P2PPaymentMethod = 'Bank Wire' | 'PayPal' | 'SEPA' | 'Wise' | 'Revolut' | 'Zelle' | 'UPI';
export type P2POrderStatus = 'ESCROW_LOCKED' | 'PAYMENT_SENT' | 'RELEASED' | 'CANCELED';

export interface P2PAd {
  id: string;
  merchantName: string;
  merchantUid: string;
  verified: boolean;
  completionRatePct: number;
  completedOrders: number;
  side: P2PSide; // Merchant's side: SELL means user can BUY from them; BUY means user can SELL to them
  asset: P2PAsset;
  fiat: P2PFiat;
  pricePerUnit: number;
  availableCrypto: number;
  minFiat: number;
  maxFiat: number;
  paymentMethods: P2PPaymentMethod[];
  paymentWindowMin: number;
  terms: string;
  isUserAd?: boolean;
}

export interface P2POrder {
  id: string;
  orderNumber: string;
  adId: string;
  merchantName: string;
  userSide: P2PSide; // BUY or SELL from user's perspective
  asset: P2PAsset;
  fiat: P2PFiat;
  pricePerUnit: number;
  cryptoAmount: number;
  fiatAmount: number;
  paymentMethod: P2PPaymentMethod;
  status: P2POrderStatus;
  escrowAsset: string;
  paymentRef: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface BotConfig {
  enabled: boolean;
  strategy: 'Adaptive AI Momentum' | 'Multi-Pair Grid Arbitrage' | 'Neural Mean Reversion' | 'Volatility Scalper';
  allocationPerTradeUsd: number;
  maxConcurrentPairs: number;
  riskMode: 'Balanced' | 'Aggressive' | 'Conservative';
  activePairs: string[];
  tradeCycleCount: number;
  lastExecutionAt: string | null;
}

export interface InvestmentControlConfig {
  dailyLossLimitUsd: number;
  maxSingleOrderUsd: number;
  maxPortfolioExposurePct: number;
  autoStopLossPct: number;
  autoTakeProfitPct: number;
  circuitBreakerEnabled: boolean;
  confirmLargeOrders: boolean;
}

export interface KycDetails {
  status: 'UNVERIFIED' | 'PENDING' | 'VERIFIED';
  tier: 0 | 1 | 2;
  country: string;
  documentType: 'Passport' | 'National ID' | 'Driver License';
  documentLast4: string;
  submittedAt: string | null;
  frontDocumentName?: string;
  frontDocumentDataUrl?: string;
  hasFrontDocument?: boolean;
  backDocumentName?: string;
  backDocumentDataUrl?: string;
  hasBackDocument?: boolean;
  updatedAt?: string | null;
  rejectionReason?: string | null;
  selfCryptoWalletAddress?: string;
  selfCryptoNetwork?: string;
  bep20WalletAddress?: string;
  walletUpdatedAt?: string | null;
  authenticatorEnabled?: boolean;
}

export interface ApiKeyRecord {
  id: string;
  label: string;
  apiKey: string;
  secretPreview: string;
  permissions: ('READ' | 'SPOT_TRADE' | 'AI_BOT')[];
  ipWhitelist: string;
  createdAt: string;
  lastUsedAt: string;
}

export interface RewardItem {
  id: string;
  title: string;
  description: string;
  rewardUsd: number;
  type: 'USDT Voucher' | 'Fee Rebate' | 'Welcome Bonus';
  requirement: string;
  claimed: boolean;
}

export interface CoachProfile {
  id: string;
  name: string;
  handle: string;
  specialty: string;
  roi30dPct: number;
  winRatePct: number;
  followers: number;
  aumUsd: number;
  minCopyUsd: number;
  bio: string;
}

/* --- FIXED RETURNS BUSINESS PLAN, LEVEL COMMISSION & RANK REWARDS --- */
export type InvestmentCycleDays = 7 | 14 | 28 | 56;

export interface FixedInvestmentPlan {
  cycleDays: InvestmentCycleDays;
  title: string;
  minInvestmentUsdt: number;
  roiPct: number;
  bonusPct: number;
  totalReturnPct: number;
  exampleInvestmentUsdt: number;
  exampleReturnUsdt: number;
  summary: string;
  exampleText: string;
}

export interface FixedInvestmentOrder {
  id: string;
  contractNumber: string;
  cycleDays: InvestmentCycleDays;
  token?: 'USDT' | 'USDC';
  principalUsdt: number;
  roiPct: number;
  grossReturnUsdt: number;
  adminFeePct: number;
  netReturnUsdt: number;
  initiatorWalletAddress: string;
  originDepositWalletAddress?: string;
  originDepositTxHash?: string;
  originWalletSource?: 'ONCHAIN_DEPOSIT' | 'KYC_BEP20' | 'FALLBACK';
  autoPayoutWalletAddress?: string;
  smartContractAddress: string;
  status: 'ACTIVE' | 'SETTLED';
  startedAt: string;
  maturesAt: string;
  settledAt?: string;
  commissionDistributed?: boolean;
  payoutStatus?: 'PENDING_MATURITY' | 'READY_FOR_PAYOUT' | 'ONCHAIN_PAID' | 'WALLET_SETTLED' | 'PAYOUT_FAILED';
  payoutTxHash?: string;
  payoutPaidAt?: string;
  payoutError?: string;
}

export interface LevelCommissionRule {
  level: number;
  commissionPct: number;
  minDirectReferrals: number;
  minSelfVolumeUsdt: number;
}

export interface RankRewardTier {
  id: string;
  name: string;
  requirementType: 'VOLUME' | 'ACHIEVER';
  strongLegLabel: string;
  weakerLegLabel: string;
  requiredVolumeUsdt?: number;
  requiredAchieverRankId?: string;
  requiredAchieverCount?: number;
  instantRewardUsdt: number;
  weeklyRewardUsdt: number;
  weeklyDurationWeeks: number;
  dailyUnlimitedUsdt?: number;
  companyTurnoverSharePct?: number;
  adminControlled?: boolean;
}

export interface BusinessPlanAdminConfig {
  adminDeductionEnabled: boolean;
  adminDeductionPct: number;
  equalOrHigherMatching: boolean;
  minSelfInvestmentForRankUsdt: number;
  silverRankAdminOptionEnabled: boolean;
  silverInstantUsdt: number;
  silverWeeklyUsdt: number;
  silverWeeks: number;
  planUpdatedAt: string;
}

export interface RankBonusProgressEntry {
  instantTxHash?: string;
  instantClaimedAt?: string;
  weeklyClaimedCount: number;
  lastWeeklyClaimedAt?: string | null;
  dailyClaimedCount: number;
  lastDailyClaimedAt?: string | null;
}

export interface RankBonusClaimRecord {
  id: string;
  txNumber: string;
  rankId: string;
  rankName: string;
  bonusType: 'INSTANT' | 'WEEKLY' | 'DAILY';
  cycleIndex?: number;
  grossAmountUsdt: number;
  adminFeePct: number;
  adminFeeUsdt: number;
  netAmountUsdt: number;
  fromHotWallet: string;
  toWalletAddress: string;
  txHash: string;
  explorerUrl?: string;
  claimedAt: string;
}

export interface NetworkTreeStats {
  directReferrals: number;
  selfInvestmentUsdt: number;
  strongLegVolumeUsdt: number;
  weakerLegVolumeUsdt: number;
  strongLegAchievers: Record<string, number>;
  weakerLegAchievers: Record<string, number>;
  claimedRankIds: string[];
  totalRankRewardsUsdt: number;
  totalLevelCommissionUsdt: number;
  pendingLevelCommissionUsdt?: number;
  rankConsumedVolumeUsdt?: number;
  withdrawnPrincipalUsdt?: number;
  settledWithdrawablePoolUsdt?: number;
  rankBonusProgress?: Record<string, RankBonusProgressEntry>;
  rankBonusClaims?: RankBonusClaimRecord[];
}

export type LevelRoiPayoutStatus =
  | 'WALLET_SETTLED'
  | 'QUEUED_ONCHAIN'
  | 'ONCHAIN_PAID'
  | 'MISSING_WALLET'
  | 'MANUAL_PAID'
  | 'PAYOUT_FAILED'
  | 'HELD_INACTIVE';

export interface LevelRoiCommissionRecord {
  id: string;
  txNumber: string;
  createdAt: string;
  level: number; // 1..12
  commissionPct: number;
  fromUserId: string;
  fromUid: string;
  fromName: string;
  contractNumber: string;
  cycleDays: InvestmentCycleDays;
  investedPrincipalUsdt: number;
  tradingRoiPct: number;
  generatedTradingProfitUsdt: number;
  grossCommissionUsdt: number;
  adminFeePct: number;
  adminFeeUsdt: number;
  netCommissionUsdt: number;
  status:
    | 'CREDITED'
    | 'LOCKED_SKIPPED'
    | 'PENDING_REINVESTMENT'
    | 'PENDING_WALLET'
    | 'PENDING_PAYOUT';
  payoutStatus?: LevelRoiPayoutStatus;
  payoutWalletAddress?: string;
  payoutTxHash?: string;
  payoutPaidAt?: string;
  payoutError?: string;
  manualPaymentRef?: string;
  releasedAt?: string;
  note?: string;
}

export interface AdminLevelRoiPayoutRow extends LevelRoiCommissionRecord {
  recipientUserId: string;
  recipientUid: string;
  recipientName: string;
  recipientEmail: string;
  recipientCurrentBep20Wallet?: string;
}

export interface TradingState {
  user: UserProfile;
  wallets: WalletAsset[];
  orders: OrderRecord[];
  botConfig: BotConfig;
  investmentControl: InvestmentControlConfig;
  kyc: KycDetails;
  apiKeys: ApiKeyRecord[];
  rewards: RewardItem[];
  followedCoachIds: string[];
  joinedPricePool: boolean;
  referralEarningsUsd: number;
  invitedCount: number;
  futuresMarginMode: FuturesMarginMode;
  futuresLeverageBySymbol: Record<string, number>;
  futuresPositions: FuturesPosition[];
  futuresOrders: FuturesOrderRecord[];
  optionPositions: OptionPosition[];
  optionOrders: OptionOrderRecord[];
  p2pAds: P2PAd[];
  p2pOrders: P2POrder[];
  depositAddresses: DepositAddressRecord[];
  walletTransactions: WalletTransaction[];
  fixedInvestments: FixedInvestmentOrder[];
  levelCommissions?: LevelRoiCommissionRecord[];
  businessPlanAdmin: BusinessPlanAdminConfig;
  networkStats: NetworkTreeStats;
  verifiedOriginBep20Wallet?: string;
  verifiedOriginDepositTxHash?: string;
  bscDepositConfig?: BscPublicDepositConfig;
  googleAuthenticatorEnabled?: boolean;
}

/* --- BACK OFFICE SUPER ADMIN INFRASTRUCTURE & LEVEL-WISE REFERRAL TREE --- */
export interface AdminReferralEdge {
  sponsorUserId: string;
  sponsorUid: string;
  sponsorName: string;
  sponsorEmail: string;
  referredUserId: string;
  referredUid: string;
  referredName: string;
  referredEmail: string;
  referredFullMobile?: string;
  referredAt: string;
  selfInvestmentUsdt: number;
  active56DayUsdt: number;
}

export interface AdminReferralNode {
  level: number; // 1 = Direct, 2 = 2nd level, ... up to 12
  userId: string;
  uid: string;
  fullName: string;
  email: string;
  countryCode?: string;
  mobileNumber?: string;
  fullMobile?: string;
  sponsorUid: string;
  sponsorName: string;
  joinedAt: string;
  kycStatus: UserProfile['kycStatus'];
  selfInvestmentUsdt: number;
  active56DayUsdt: number;
  directReferralsCount: number;
  usdtBalance: number;
}

export interface AdminYieldReportRow extends FixedInvestmentOrder {
  userId: string;
  userUid: string;
  userName: string;
  userEmail: string;
}

export interface AdminUserSummary {
  userId: string;
  uid: string;
  fullName: string;
  email: string;
  countryCode?: string;
  mobileNumber?: string;
  fullMobile?: string;
  role: 'USER' | 'SUPER_ADMIN';
  isBlocked?: boolean;
  blockedAt?: string | null;
  blockedReason?: string | null;
  kycStatus: UserProfile['kycStatus'];
  kyc?: KycDetails;
  referralCode: string;
  referredByUid: string | null;
  sponsorName: string | null;
  sponsorEmail?: string | null;
  sponsorFullMobile?: string | null;
  directReferrals: number;
  totalDownlineCount: number;
  usdtFree: number;
  usdtLocked: number;
  selfInvestmentUsdt: number;
  active56DayCount: number;
  active56DayPrincipalUsdt: number;
  ordersCount: number;
  futuresPositionsCount: number;
  p2pOrdersCount: number;
  createdAt: string;
  adminVisiblePassword: string | null;
  highestRankAchievement: string;
  claimedRankNames: string[];
  qualifiedRankNames: string[];
  strongLegVolumeUsdt: number;
  weakerLegVolumeUsdt: number;
  totalRankRewardsUsdt: number;
  totalLevelCommissionUsdt: number;
  withdrawalCount: number;
  totalWithdrawnUsdt: number;
  totalCyclesCount: number;
  activeCyclesCount: number;
  settledCyclesCount: number;
  cycleRenewalCount: number;
  totalDepositedCyclesUsdt: number;
  fixedInvestments: FixedInvestmentOrder[];
  recentWithdrawals: WalletTransaction[];
}

export interface AdminBackOfficeSnapshot {
  generatedAt: string;
  superAdminUid: string;
  platformMetrics: {
    totalUsers: number;
    verifiedKycUsers: number;
    blockedUsers?: number;
    totalUsdtLiquidity: number;
    totalYield56DayUsdt: number;
    totalYieldAllCyclesUsdt: number;
    activeYieldPositions: number;
    totalSpotAndBotOrders: number;
    totalSpotVolumeUsd: number;
    activeFuturesPositions: number;
    activeOptionsPositions: number;
    totalP2POrders: number;
    totalReferralLinks: number;
    totalWalletTransactions: number;
  };
  globalBusinessPlanAdmin: BusinessPlanAdminConfig;
  users: AdminUserSummary[];
  referralEdges: AdminReferralEdge[];
  selectedRootUid: string;
  selectedRootName: string;
  referralLevels: AdminReferralNode[];
  levelCounts: Array<{ level: number; count: number; volumeUsdt: number }>;
  yield56DayReport: AdminYieldReportRow[];
  yieldAllReport: AdminYieldReportRow[];
  levelRoiPayoutReport?: AdminLevelRoiPayoutRow[];
  recentOrders: Array<OrderRecord & { userUid: string; userName: string }>;
  recentWalletTransactions: Array<WalletTransaction & { userUid: string; userName: string }>;
  activeFuturesPositions: Array<FuturesPosition & { userUid: string; userName: string }>;
  activeOptionPositions: Array<OptionPosition & { userUid: string; userName: string }>;
  recentP2POrders: Array<P2POrder & { userUid: string; userName: string }>;
  supportCases: SupportCaseRecord[];
  bscTreasuryConfig?: BscTreasuryConfig;
  bscSignerConfigured?: boolean;
  bscSignerAddress?: string | null;
  googleAuthenticatorEnabled?: boolean;
}

/* --- LEENA SUPPORT CHATBOT & ADMIN RESOLUTION CASES --- */
export type SupportCaseStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED';

export interface SupportChatMessage {
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  caseNumber?: string;
}

export interface SupportCaseAccountSnapshot {
  uid: string;
  fullName: string;
  email: string;
  kycStatus: UserProfile['kycStatus'];
  usdtFree: number;
  activeCyclesCount: number;
  settledCyclesCount: number;
  selfInvestmentUsdt: number;
  strongLegVolumeUsdt: number;
  weakerLegVolumeUsdt: number;
  claimedRankIds: string[];
  bep20WalletAddress?: string;
  selfCryptoWalletAddress?: string;
  authenticatorEnabled?: boolean;
}

export interface SupportCaseRecord {
  id: string;
  caseNumber: string;
  userId: string;
  userUid: string;
  userName: string;
  userEmail: string;
  status: SupportCaseStatus;
  category: string;
  subject: string;
  question: string;
  transcript: SupportChatMessage[];
  accountSnapshot: SupportCaseAccountSnapshot;
  adminResolutionNote?: string | null;
  resolvedByUid?: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
}

/* --- MEMBER PANEL 12-LEVEL REFERRAL TREE & STRONGER/WEAKER LEG STRUCTURE --- */
export type ReferralLegClassification = 'STRONGER_LEG' | 'WEAKER_LEG';

export interface MemberReferralTreeNode {
  level: number; // 1..12
  userId: string;
  uid: string;
  fullName: string;
  sponsorUserId: string;
  sponsorUid: string;
  sponsorName: string;
  legRootUserId: string;
  legRootUid: string;
  legRootName: string;
  legRankIndex: number; // 1 = strongest/highest volume leg, 2+ = weaker legs
  legType: ReferralLegClassification;
  joinedAt: string;
  kycStatus: UserProfile['kycStatus'];
  selfInvestmentUsdt: number;
  active56DayUsdt: number;
  directReferralsCount: number;
  subtreeVolumeUsdt: number;
  subtreeTeamCount: number;
  strongLegVolumeUsdt?: number;
  weakerLegVolumeUsdt?: number;
}

export interface MemberReferralLegSummary {
  legRootUserId: string;
  legRootUid: string;
  legRootName: string;
  legRankIndex: number;
  legType: ReferralLegClassification;
  directVolumeUsdt: number;
  totalLegVolumeUsdt: number;
  totalLegMembers: number;
  active56DayUsdt: number;
  maxDepthLevel: number;
  joinedAt: string;
}

export interface MemberReferralTreeSnapshot {
  rootUserId: string;
  rootUid: string;
  rootName: string;
  rootJoinedAt?: string;
  isAdminRoot?: boolean;
  rootSelfInvestmentUsdt: number;
  strongLegVolumeUsdt: number;
  weakerLegVolumeUsdt: number;
  configuredStrongLegVolumeUsdt: number;
  configuredWeakerLegVolumeUsdt: number;
  totalTeamMembers: number;
  totalTeamVolumeUsdt: number;
  directReferralsCount: number;
  maxDepthReached: number;
  legs: MemberReferralLegSummary[];
  levelCounts: Array<{
    level: number;
    count: number;
    volumeUsdt: number;
    strongerLegCount: number;
    weakerLegCount: number;
  }>;
  nodes: MemberReferralTreeNode[];
}

/* --- AI BOT MULTI-DAY CYCLE REVENUE GENERATION ENGINE --- */
export interface AiBotDailyTradingEntry {
  day: number;
  dateIso: string;
  pairsTraded: string[];
  strategyName: string;
  tradesExecuted: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  grossWinsUsdt: number;
  grossLossesUsdt: number;
  dailyRoiPct: number;
  cumulativeRoiPct: number;
  dailyGrossProfitUsdt: number;
  dailyAdminFeeUsdt: number;
  dailyNetProfitUsdt: number;
  cumulativeGrossProfitUsdt: number;
  cumulativeNetProfitUsdt: number;
  cumulativeReturnUsdt: number;
  progressRatio: number; // 0..1 live intra-day execution ratio
  status: 'COMPLETED' | 'TRADING_LIVE' | 'SCHEDULED';
}

export interface AiBotCycleScheduleSnapshot {
  accountUid: string;
  contractNumber: string;
  cycleDays: InvestmentCycleDays;
  principalUsdt: number;
  cappedRoiPct: number;
  adminFeePct: number;
  totalGrossProfitUsdt: number;
  totalAdminFeeUsdt: number;
  totalNetProfitUsdt: number;
  totalGrossReturnUsdt: number;
  totalNetReturnUsdt: number;
  avgDailyRoiPct: number;
  avgDailyNetProfitUsdt: number;
  startedAt: string;
  maturesAt: string;
  elapsedDays: number;
  completedDays: number;
  activeDay: number;
  remainingDays: number;
  accruedRoiPct: number;
  accruedGrossProfitUsdt: number;
  accruedNetProfitUsdt: number;
  accruedProgressPct: number;
  totalTradesExecuted: number;
  totalWinningTrades: number;
  totalLosingTrades: number;
  winOrderPct: number;
  lossOrderPct: number;
  totalGrossWinsUsdt: number;
  totalGrossLossesUsdt: number;
  tradingStatus: 'ACTIVE_TRADING' | 'TARGET_REACHED_STOPPED' | 'SCHEDULED';
  tradingStopped: boolean;
  stopReason: string;
  isSettled: boolean;
  dailyEntries: AiBotDailyTradingEntry[];
}

