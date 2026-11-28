import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Ban,
  Bot,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Coins,
  Cpu,
  Crown,
  Flame,
  Gift,
  Handshake,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  ListOrdered,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  Repeat,
  ShieldCheck,
  Sliders,
  Terminal,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { AdminSectionTab } from './components/AdminBackOfficeView';
import { AuthPage } from './components/AuthPage';
import { MemberDashboardView } from './components/MemberDashboardView';
import { TradeEngineLogo } from './components/TradeEngineLogo';

const loadAdminBackOfficeView = () => import('./components/AdminBackOfficeView');
const loadAiBotView = () => import('./components/AiBotView');
const loadAssetsView = () => import('./components/AssetsView');
const loadBusinessPlanView = () => import('./components/BusinessPlanView');
const loadBuySellView = () => import('./components/BuySellView');
const loadFuturesView = () => import('./components/FuturesView');
const loadGenealogyView = () => import('./components/GenealogyView');
const loadInfrastructureViews = () => import('./components/InfrastructureViews');
const loadMyEarningsView = () => import('./components/MyEarningsView');
const loadOptionsView = () => import('./components/OptionsView');
const loadOrderDetailModal = () => import('./components/OrderDetailModal');
const loadOrderExecutionView = () => import('./components/OrderExecutionView');
const loadOrderHistoryView = () => import('./components/OrderHistoryView');
const loadP2PView = () => import('./components/P2PView');
const loadRoiCalculatorModal = () => import('./components/RoiCalculatorModal');
const loadLeenaChatModal = () => import('./components/LeenaChatModal');
const loadTerminalView = () => import('./components/TerminalView');

const AdminBackOfficeView = lazy(() =>
  loadAdminBackOfficeView().then((m) => ({ default: m.AdminBackOfficeView }))
);
const AiBotView = lazy(() => loadAiBotView().then((m) => ({ default: m.AiBotView })));
const AssetsView = lazy(() => loadAssetsView().then((m) => ({ default: m.AssetsView })));
const BusinessPlanView = lazy(() =>
  loadBusinessPlanView().then((m) => ({ default: m.BusinessPlanView }))
);
const BuySellView = lazy(() => loadBuySellView().then((m) => ({ default: m.BuySellView })));
const FuturesView = lazy(() => loadFuturesView().then((m) => ({ default: m.FuturesView })));
const GenealogyView = lazy(() => loadGenealogyView().then((m) => ({ default: m.GenealogyView })));
const ApiConnectView = lazy(() =>
  loadInfrastructureViews().then((m) => ({ default: m.ApiConnectView }))
);
const CoachesView = lazy(() =>
  loadInfrastructureViews().then((m) => ({ default: m.CoachesView }))
);
const InvestmentControlView = lazy(() =>
  loadInfrastructureViews().then((m) => ({ default: m.InvestmentControlView }))
);
const InviteFriendsView = lazy(() =>
  loadInfrastructureViews().then((m) => ({ default: m.InviteFriendsView }))
);
const KycView = lazy(() => loadInfrastructureViews().then((m) => ({ default: m.KycView })));
const MoreOptionsView = lazy(() =>
  loadInfrastructureViews().then((m) => ({ default: m.MoreOptionsView }))
);
const PricePoolView = lazy(() =>
  loadInfrastructureViews().then((m) => ({ default: m.PricePoolView }))
);
const RewardHubView = lazy(() =>
  loadInfrastructureViews().then((m) => ({ default: m.RewardHubView }))
);
const MyEarningsView = lazy(() =>
  loadMyEarningsView().then((m) => ({ default: m.MyEarningsView }))
);
const OptionsView = lazy(() => loadOptionsView().then((m) => ({ default: m.OptionsView })));
const OrderDetailModal = lazy(() =>
  loadOrderDetailModal().then((m) => ({ default: m.OrderDetailModal }))
);
const OrderExecutionView = lazy(() =>
  loadOrderExecutionView().then((m) => ({ default: m.OrderExecutionView }))
);
const OrderHistoryView = lazy(() =>
  loadOrderHistoryView().then((m) => ({ default: m.OrderHistoryView }))
);
const P2PView = lazy(() => loadP2PView().then((m) => ({ default: m.P2PView })));
const RoiCalculatorModal = lazy(() =>
  loadRoiCalculatorModal().then((m) => ({ default: m.RoiCalculatorModal }))
);
const LeenaChatModal = lazy(() =>
  loadLeenaChatModal().then((m) => ({ default: m.LeenaChatModal }))
);
const TerminalView = lazy(() => loadTerminalView().then((m) => ({ default: m.TerminalView })));
import type {
  AdminBackOfficeSnapshot,
  AppRoute,
  BotConfig,
  BusinessPlanAdminConfig,
  Candle,
  CoachProfile,
  FuturesMarginMode,
  FuturesOrderType,
  FuturesPositionSide,
  InvestmentControlConfig,
  InvestmentCycleDays,
  KycDetails,
  MarketPair,
  MarketTrade,
  MemberReferralTreeSnapshot,
  NetworkTreeStats,
  OptionKind,
  OptionSide,
  OrderBookSnapshot,
  OrderRecord,
  OrderSide,
  OrderType,
  P2PAsset,
  P2PFiat,
  P2POrder,
  P2PPaymentMethod,
  P2PSide,
  SupportCaseStatus,
  TimeInForce,
  TradingState,
  UserProfile,
} from './types/trading';
import { NavigationContext } from './context/NavigationContext';
import { apiFetch, getStoredToken, setStoredToken } from './utils/api';
import { realtimeClient } from './utils/realtimeClient';

interface NavMenuItem {
  route: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRIMARY_MENU_ITEMS: NavMenuItem[] = [
  { route: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { route: 'assets', label: 'Assets', icon: Wallet },
  { route: 'business_plan', label: 'Wealth Plan', icon: TrendingUp },
  { route: 'genealogy', label: 'Genealogy', icon: Network },
  { route: 'genealogy_levels', label: 'Level Business', icon: Layers },
  { route: 'genealogy_ledger', label: 'Referral Ledger', icon: ListOrdered },
];

const MY_EARNINGS_SUB_ITEMS: NavMenuItem[] = [
  { route: 'my_earnings_direct', label: '1. My Direct', icon: Users },
  { route: 'my_earnings_level_roi', label: '2. Level-Wise ROI on ROI', icon: Layers },
  { route: 'my_earnings_rank', label: '3. Rank Achievement Details', icon: Crown },
  { route: 'my_earnings_self_investment', label: '4. Self-Investment & ROI', icon: TrendingUp },
];

const ENGINE_SUB_ITEMS: NavMenuItem[] = [
  { route: 'ai_bot', label: 'AI Bot', icon: Bot },
  { route: 'terminal', label: 'Spot', icon: Terminal },
  { route: 'futures', label: 'Futures', icon: Flame },
  { route: 'options', label: 'Option', icon: Layers },
  { route: 'p2p', label: 'P2P', icon: Handshake },
  { route: 'buy_sell', label: 'Buy & Sell', icon: Repeat },
  { route: 'assets', label: 'Asset', icon: Wallet },
  { route: 'order_execution', label: 'Order Execution', icon: Activity },
  { route: 'order_history', label: 'Order History', icon: History },
];

const UTILITY_MENU_ITEMS: NavMenuItem[] = [
  { route: 'coaches', label: 'Coaches', icon: Users },
  { route: 'price_pool', label: 'Price Pool', icon: Trophy },
  { route: 'reward_hub', label: 'Reward Hub', icon: Gift },
  { route: 'kyc', label: 'KYC', icon: UserCheck },
  { route: 'api_connect', label: 'API Connect', icon: KeyRound },
  { route: 'invite_friends', label: 'Invite Friends', icon: Coins },
  { route: 'more_options', label: 'More Options', icon: LayoutGrid },
];

function parseReferralUrlParams(): { isRegisterPath: boolean; refCode: string } {
  if (typeof window === 'undefined') {
    return { isRegisterPath: false, refCode: '' };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawRef =
      params.get('ref') ||
      params.get('referral') ||
      params.get('invite') ||
      '';
    const isRegisterPath = /^\/register\/?$/i.test(window.location.pathname);
    return {
      isRegisterPath,
      refCode: rawRef.trim(),
    };
  } catch {
    return { isRegisterPath: false, refCode: '' };
  }
}

function clearReferralUrlQuery(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('ref');
    url.searchParams.delete('referral');
    url.searchParams.delete('invite');
    const cleanPath = /^\/register\/?$/i.test(url.pathname) ? '/' : url.pathname;
    const nextUrl = `${cleanPath}${url.search}${url.hash}`;
    window.history.replaceState(null, '', nextUrl || '/');
  } catch {
    // Ignore URL history errors
  }
}

const CACHED_STATE_KEY = 'te_cached_state_v1';
const CACHED_TREE_KEY = 'te_cached_tree_v1';
const CACHED_ADMIN_KEY = 'te_cached_admin_v1';

function clearLegacySessionCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CACHED_STATE_KEY);
    window.sessionStorage.removeItem(CACHED_TREE_KEY);
    window.sessionStorage.removeItem(CACHED_ADMIN_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export default function App() {
  useEffect(() => {
    clearLegacySessionCaches();
  }, []);
  const [authChecked, setAuthChecked] = useState<boolean>(() => !getStoredToken());
  const [tradingState, setTradingState] = useState<TradingState | null>(null);
  const [newUidBanner, setNewUidBanner] = useState<string | null>(null);
  const [referralSignupCode, setReferralSignupCode] = useState<string | null>(() => {
    const parsed = parseReferralUrlParams();
    if (parsed.refCode) return parsed.refCode;
    return parsed.isRegisterPath ? '' : null;
  });

  const [route, setRoute] = useState<AppRoute>(() => {
    try {
      const viewParam = new URLSearchParams(window.location.search).get('view');
      if (viewParam === 'business_plan' || viewParam === 'wealth') {
        return 'business_plan';
      }
    } catch {
      // Ignore
    }
    return 'dashboard';
  });
  const [assetsInitialMode, setAssetsInitialMode] = useState<'DEPOSIT' | 'WITHDRAW' | 'HISTORY'>('DEPOSIT');
  const [genealogyLevelFilter, setGenealogyLevelFilter] = useState<number | 'ALL'>('ALL');
  const [adminTab, setAdminTab] = useState<AdminSectionTab>('member_lookup');
  const [navHistory, setNavHistory] = useState<Array<{ route: AppRoute; adminTab?: AdminSectionTab }>>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [drawerEarningsOpen, setDrawerEarningsOpen] = useState(false);
  const [drawerEngineOpen, setDrawerEngineOpen] = useState(false);
  const [desktopEarningsOpen, setDesktopEarningsOpen] = useState(false);
  const [desktopEngineOpen, setDesktopEngineOpen] = useState(false);
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false);

  const [tickers, setTickers] = useState<MarketPair[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [chartInterval, setChartInterval] = useState('15m');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [orderBook, setOrderBook] = useState<OrderBookSnapshot | null>(null);
  const [marketTrades, setMarketTrades] = useState<MarketTrade[]>([]);
  const [coaches, setCoaches] = useState<CoachProfile[]>([]);
  const [inspectedOrder, setInspectedOrder] = useState<OrderRecord | null>(null);
  const [roiCalculatorOpen, setRoiCalculatorOpen] = useState(false);
  const [leenaChatOpen, setLeenaChatOpen] = useState(false);
  const [authSuccessPopup, setAuthSuccessPopup] = useState<{
    mode: 'login' | 'register';
    uid: string;
  } | null>(null);
  const [adminSnapshot, setAdminSnapshot] = useState<AdminBackOfficeSnapshot | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [memberReferralTree, setMemberReferralTree] =
    useState<MemberReferralTreeSnapshot | null>(null);
  const [memberTreeLoading, setMemberTreeLoading] = useState(false);
  const [memberTreeError, setMemberTreeError] = useState<string | null>(null);

  const adminInFlightRef = useRef<Promise<void> | null>(null);
  const treeInFlightRef = useRef<Promise<void> | null>(null);
  const stateInFlightRef = useRef<Promise<TradingState> | null>(null);
  const adminRootUidRef = useRef<string | undefined>(undefined);
  const routeRef = useRef<AppRoute>(route);
  const wsConnectedRef = useRef(false);
  adminRootUidRef.current = adminSnapshot?.selectedRootUid;
  routeRef.current = route;

  // Fetch coaches lazily only after authentication (cached by server)
  useEffect(() => {
    if (!tradingState?.user.id || coaches.length > 0) return;
    let active = true;
    apiFetch<{ coaches: CoachProfile[] }>('/api/coaches')
      .then((res) => {
        if (active) setCoaches(res.coaches || []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [tradingState?.user.id, coaches.length]);

  // Fallback HTTP market ticker sync (skipped when WebSocket push stream is live)
  useEffect(() => {
    if (!tradingState?.user.id) return;
    let active = true;
    let inFlight = false;
    const isActiveTradingRoute =
      route === 'terminal' ||
      route === 'futures' ||
      route === 'buy_sell' ||
      route === 'ai_bot' ||
      route === 'assets';
    const intervalMs = isActiveTradingRoute ? 4000 : 18000;

    const loadMarkets = async (forceInitial = false) => {
      if (inFlight || (typeof document !== 'undefined' && document.hidden)) return;
      if (!forceInitial && wsConnectedRef.current) return;
      inFlight = true;
      try {
        const data = await apiFetch<{ pairs: MarketPair[] }>('/api/market/tickers');
        if (active && Array.isArray(data.pairs)) {
          setTickers(data.pairs);
        }
      } catch {
        // Ignore transient market fetch failure
      } finally {
        inFlight = false;
      }
    };
    if (tickers.length === 0) {
      loadMarkets(true);
    }
    const id = setInterval(() => loadMarkets(false), intervalMs);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [tradingState?.user.id, route]);

  const loadAdminOverview = useCallback(async (rootUid?: string, opts?: { silent?: boolean }) => {
    const silent = Boolean(opts && typeof opts === 'object' && 'silent' in opts && opts.silent);
    if (adminInFlightRef.current && silent) return adminInFlightRef.current;
    if (!silent) setAdminLoading(true);
    setAdminError(null);
    const task = (async () => {
      try {
        const qs = rootUid ? `?rootUid=${encodeURIComponent(rootUid)}` : '';
        const data = await apiFetch<{ snapshot: AdminBackOfficeSnapshot }>(`/api/admin/overview${qs}`);
        setAdminSnapshot(data.snapshot);
      } catch (err) {
        if (!silent) {
          setAdminError(err instanceof Error ? err.message : 'Unable to load Back Office Admin overview.');
        }
      } finally {
        if (!silent) setAdminLoading(false);
        adminInFlightRef.current = null;
      }
    })();
    adminInFlightRef.current = task;
    return task;
  }, [setAdminSnapshot]);

  const loadMemberReferralTree = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = Boolean(opts && typeof opts === 'object' && 'silent' in opts && opts.silent);
    if (treeInFlightRef.current && silent) return treeInFlightRef.current;
    if (!silent) setMemberTreeLoading(true);
    setMemberTreeError(null);
    const task = (async () => {
      try {
        const data = await apiFetch<{ tree: MemberReferralTreeSnapshot }>('/api/user/referral-tree');
        setMemberReferralTree(data.tree);
      } catch (err) {
        if (!silent) {
          setMemberTreeError(
            err instanceof Error ? err.message : 'Unable to load 12-level member referral tree.'
          );
        }
      } finally {
        if (!silent) setMemberTreeLoading(false);
        treeInFlightRef.current = null;
      }
    })();
    treeInFlightRef.current = task;
    return task;
  }, [setMemberReferralTree]);

  const loadUserState = useCallback(async (): Promise<TradingState> => {
    if (stateInFlightRef.current) return stateInFlightRef.current;
    const task = (async () => {
      try {
        const res = await apiFetch<{ state: TradingState }>('/api/user/state');
        setTradingState(res.state);
        return res.state;
      } finally {
        stateInFlightRef.current = null;
      }
    })();
    stateInFlightRef.current = task;
    return task;
  }, [setTradingState]);

  // Real-time WebSocket push stream: live tickers, instant balances, ROI-on-ROI, & Admin updates
  useEffect(() => {
    if (!tradingState?.user.id) {
      realtimeClient.stop();
      wsConnectedRef.current = false;
      return;
    }
    realtimeClient.start({
      onConnectedChange: (connected) => {
        wsConnectedRef.current = connected;
      },
      onTickers: (pairs) => {
        if (typeof document !== 'undefined' && document.hidden) return;
        setTickers(pairs);
      },
      onStateUpdated: () => {
        loadUserState().catch(() => undefined);
        const r = routeRef.current;
        if (
          r === 'dashboard' ||
          r === 'business_plan' ||
          r === 'genealogy' ||
          r === 'genealogy_levels' ||
          r === 'genealogy_ledger' ||
          r.startsWith('my_earnings')
        ) {
          loadMemberReferralTree({ silent: true }).catch(() => undefined);
        }
      },
      onAdminUpdated: () => {
        if (routeRef.current === 'admin_backoffice') {
          loadAdminOverview(adminRootUidRef.current, { silent: true }).catch(() => undefined);
        }
      },
    });
    return () => {
      realtimeClient.stop();
      wsConnectedRef.current = false;
    };
  }, [tradingState?.user.id, loadUserState, loadMemberReferralTree, loadAdminOverview]);

  // Restore active session on mount (non-blocking when cached or unauthenticated)
  useEffect(() => {
    const checkAuth = async () => {
      if (!getStoredToken()) {
        // Silently check HttpOnly cookie session without blocking AuthPage paint
        try {
          const state = await loadUserState();
          loadMemberReferralTree({ silent: true });
          const viewParam = (() => {
            try {
              return new URLSearchParams(window.location.search).get('view');
            } catch {
              return null;
            }
          })();
          if (state.user.role === 'SUPER_ADMIN' || state.user.tradeEngineUid === 'TE-ADMIN-0001') {
            if (viewParam !== 'business_plan' && viewParam !== 'wealth') {
              setRoute('admin_backoffice');
            }
            loadAdminOverview(undefined, { silent: true });
          }
        } catch {
          setTradingState(null);
        } finally {
          setAuthChecked(true);
        }
        return;
      }
      try {
        const state = await loadUserState();
        loadMemberReferralTree({ silent: true });
        const viewParam = (() => {
          try {
            return new URLSearchParams(window.location.search).get('view');
          } catch {
            return null;
          }
        })();
        if (state.user.role === 'SUPER_ADMIN' || state.user.tradeEngineUid === 'TE-ADMIN-0001') {
          if (viewParam !== 'business_plan' && viewParam !== 'wealth') {
            setRoute('admin_backoffice');
          }
          loadAdminOverview(undefined, { silent: true });
        }
      } catch {
        setStoredToken(null);
        setTradingState(null);
      } finally {
        setAuthChecked(true);
      }
    };
    checkAuth();
  }, [loadUserState, loadAdminOverview, loadMemberReferralTree, setTradingState]);

  // Refresh live state immediately when mobile browser restores from bfcache or tab becomes visible
  useEffect(() => {
    if (!tradingState?.user.id) return;
    const refreshActiveViews = () => {
      loadUserState().catch(() => undefined);
      const r = routeRef.current;
      if (
        r === 'dashboard' ||
        r === 'business_plan' ||
        r === 'genealogy' ||
        r === 'genealogy_levels' ||
        r === 'genealogy_ledger' ||
        r.startsWith('my_earnings')
      ) {
        loadMemberReferralTree({ silent: true }).catch(() => undefined);
      }
      if (r === 'admin_backoffice') {
        loadAdminOverview(adminRootUidRef.current, { silent: true }).catch(() => undefined);
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        refreshActiveViews();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshActiveViews();
      }
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [tradingState?.user.id, loadUserState, loadMemberReferralTree, loadAdminOverview]);

  // Idle background prefetcher so switching tabs is instantaneous with zero buffering
  useEffect(() => {
    if (!tradingState?.user.id) return;
    const isAdmin =
      tradingState.user.role === 'SUPER_ADMIN' ||
      tradingState.user.tradeEngineUid === 'TE-ADMIN-0001';
    const prefetchCoreRoutes = () => {
      loadBusinessPlanView().catch(() => undefined);
      loadAssetsView().catch(() => undefined);
      loadAiBotView().catch(() => undefined);
      loadTerminalView().catch(() => undefined);
      loadBuySellView().catch(() => undefined);
      loadOrderHistoryView().catch(() => undefined);
      loadMyEarningsView().catch(() => undefined);
      loadGenealogyView().catch(() => undefined);
      loadInfrastructureViews().catch(() => undefined);
      if (isAdmin) {
        loadAdminBackOfficeView().catch(() => undefined);
      }
    };
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(prefetchCoreRoutes, { timeout: 1500 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(prefetchCoreRoutes, 400);
    return () => window.clearTimeout(timer);
  }, [tradingState?.user.id, tradingState?.user.role, tradingState?.user.tradeEngineUid]);

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseReferralUrlParams();
      if (parsed.refCode) {
        setReferralSignupCode(parsed.refCode);
      } else if (parsed.isRegisterPath) {
        setReferralSignupCode('');
      } else {
        setReferralSignupCode(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Fetch chart candles, order book & market trades for active terminal or futures symbol
  useEffect(() => {
    if (!tradingState || (route !== 'terminal' && route !== 'futures')) return;
    let active = true;
    let inFlight = false;
    const syncTerminalData = async () => {
      if (inFlight || (typeof document !== 'undefined' && document.hidden)) return;
      inFlight = true;
      try {
        const [klineRes, depthRes, tradesRes] = await Promise.all([
          apiFetch<{ candles: Candle[] }>(
            `/api/market/klines?symbol=${selectedSymbol}&interval=${chartInterval}`
          ),
          apiFetch<OrderBookSnapshot>(`/api/market/depth?symbol=${selectedSymbol}`),
          apiFetch<{ trades: MarketTrade[] }>(`/api/market/trades?symbol=${selectedSymbol}`),
        ]);
        if (!active) return;
        setCandles(klineRes.candles || []);
        setOrderBook(depthRes);
        setMarketTrades(tradesRes.trades || []);
      } catch {
        // Ignore transient polling errors
      } finally {
        inFlight = false;
      }
    };
    syncTerminalData();
    const id = setInterval(syncTerminalData, 3500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [tradingState?.user.id, route, selectedSymbol, chartInterval]);

  // Automated AI Bot live multi-pair execution loop when enabled
  useEffect(() => {
    if (!tradingState?.botConfig.enabled || tradingState?.user.isBlocked) return;
    const id = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await apiFetch<{ state: TradingState }>('/api/bot/execute', {
          method: 'POST',
          body: JSON.stringify({}),
        });
        setTradingState(res.state);
      } catch {
        // Ignore if balance insufficient, paused, or blocked
      }
    }, 28000);
    return () => clearInterval(id);
  }, [tradingState?.botConfig.enabled, tradingState?.user.isBlocked, setTradingState]);

  // Live silent auto-refresh for cycle maturity settlements & upline ROI-on-ROI commissions
  useEffect(() => {
    if (!tradingState?.user.id) return;
    const hasActiveCycle = tradingState.fixedInvestments.some((f) => f.status === 'ACTIVE');
    const isLiveWealthRoute =
      route === 'business_plan' ||
      route === 'dashboard' ||
      route === 'assets' ||
      route === 'ai_bot' ||
      route === 'admin_backoffice' ||
      route.startsWith('my_earnings');

    if (!hasActiveCycle && !isLiveWealthRoute) return;

    let tick = 0;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      tick += 1;
      // When WebSocket push is live, only run a lightweight ETag safety-net check every 30s
      if (wsConnectedRef.current && tick % 3 !== 0) return;
      loadUserState().catch(() => undefined);
      if (route === 'business_plan' || route === 'dashboard' || route.startsWith('my_earnings')) {
        loadMemberReferralTree({ silent: true }).catch(() => undefined);
      }
      if (route === 'admin_backoffice') {
        loadAdminOverview(adminRootUidRef.current, { silent: true }).catch(() => undefined);
      }
    }, 10000);

    return () => clearInterval(id);
  }, [
    tradingState?.user.id,
    tradingState?.fixedInvestments,
    route,
    loadUserState,
    loadMemberReferralTree,
    loadAdminOverview,
  ]);

  const handleAuthenticated = async (
    user: UserProfile,
    isNewRegistration?: boolean,
    initialState?: TradingState,
    initialRoute?: AppRoute
  ) => {
    clearReferralUrlQuery();
    setReferralSignupCode(null);
    if (initialState) {
      setTradingState(initialState);
    } else {
      await loadUserState();
    }
    loadMemberReferralTree({ silent: true });
    setNavHistory([]);
    setAdminTab('member_lookup');
    if (user.role === 'SUPER_ADMIN' || user.tradeEngineUid === 'TE-ADMIN-0001') {
      setRoute('admin_backoffice');
      loadAdminOverview(undefined, { silent: Boolean(adminSnapshot) });
    } else {
      setRoute(initialRoute || 'dashboard');
    }
    if (isNewRegistration) {
      setNewUidBanner(user.tradeEngineUid);
    }
    setAuthSuccessPopup({
      mode: isNewRegistration ? 'register' : 'login',
      uid: user.tradeEngineUid,
    });
  };

  const handleLogout = async () => {
    realtimeClient.stop();
    wsConnectedRef.current = false;
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setStoredToken(null);
    setTradingState(null);
    setAdminSnapshot(null);
    setMemberReferralTree(null);
    setMemberTreeError(null);
    setNavHistory([]);
    setAdminTab('member_lookup');
    setRoute('dashboard');
    setMobileMenuOpen(false);
    setNewUidBanner(null);
    setAuthSuccessPopup(null);
  };

  useEffect(() => {
    if (!authSuccessPopup) return;
    const timer = setTimeout(() => {
      setAuthSuccessPopup(null);
    }, 2200);
    return () => clearTimeout(timer);
  }, [authSuccessPopup]);

  const handlePlaceOrder = async (payload: {
    symbol: string;
    side: OrderSide;
    orderType: OrderType;
    source: 'SPOT_TERMINAL' | 'BUY_SELL';
    qty?: number;
    totalUsd?: number;
    limitPrice?: number;
    triggerPrice?: number;
    takeProfitPrice?: number;
    stopLossPrice?: number;
    trailingDeltaPct?: number;
    timeInForce?: TimeInForce;
    postOnly?: boolean;
  }): Promise<OrderRecord> => {
    const res = await apiFetch<{ order: OrderRecord; state: TradingState }>('/api/orders/place', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
    return res.order;
  };

  const handleCancelOrder = async (orderId: string) => {
    const res = await apiFetch<{ state: TradingState }>('/api/orders/cancel', {
      method: 'POST',
      body: JSON.stringify({ orderId }),
    });
    setTradingState(res.state);
  };

  const handleUpdateFuturesSettings = async (payload: {
    symbol?: string;
    leverage?: number;
    marginMode?: FuturesMarginMode;
  }) => {
    const res = await apiFetch<{ state: TradingState }>('/api/futures/settings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
  };

  const handlePlaceFuturesOrder = async (payload: {
    symbol: string;
    side: FuturesPositionSide;
    orderType: FuturesOrderType;
    marginMode: FuturesMarginMode;
    leverage: number;
    qty: number;
    limitPrice?: number;
    takeProfitPrice?: number;
    stopLossPrice?: number;
  }) => {
    const res = await apiFetch<{ state: TradingState }>('/api/futures/order', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
  };

  const handleCloseFuturesPosition = async (positionId: string, closePct = 100) => {
    const res = await apiFetch<{ state: TradingState }>('/api/futures/close', {
      method: 'POST',
      body: JSON.stringify({ positionId, closePct }),
    });
    setTradingState(res.state);
  };

  const handlePlaceOptionOrder = async (payload: {
    underlying: string;
    expiryDays: number;
    strike: number;
    kind: OptionKind;
    side: OptionSide;
    contracts: number;
  }) => {
    const res = await apiFetch<{ state: TradingState }>('/api/options/order', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
  };

  const handleCloseOptionPosition = async (positionId: string) => {
    const res = await apiFetch<{ state: TradingState }>('/api/options/close', {
      method: 'POST',
      body: JSON.stringify({ positionId }),
    });
    setTradingState(res.state);
  };

  const handleCreateP2PAd = async (payload: {
    side: P2PSide;
    asset: P2PAsset;
    fiat: P2PFiat;
    pricePerUnit: number;
    availableCrypto: number;
    minFiat: number;
    maxFiat: number;
    paymentMethods: P2PPaymentMethod[];
    terms?: string;
  }) => {
    const res = await apiFetch<{ state: TradingState }>('/api/p2p/ads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
  };

  const handleCreateP2POrder = async (payload: {
    adId: string;
    fiatAmount: number;
    paymentMethod: P2PPaymentMethod;
  }): Promise<P2POrder> => {
    const res = await apiFetch<{ state: TradingState; order: P2POrder }>('/api/p2p/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
    return res.order;
  };

  const handleP2POrderAction = async (
    orderId: string,
    action: 'MARK_PAID' | 'RELEASE' | 'CANCEL'
  ) => {
    const res = await apiFetch<{ state: TradingState }>('/api/p2p/orders/action', {
      method: 'POST',
      body: JSON.stringify({ orderId, action }),
    });
    setTradingState(res.state);
  };

  const handleExecuteBot = async (symbol?: string): Promise<OrderRecord> => {
    const res = await apiFetch<{ order: OrderRecord; state: TradingState }>('/api/bot/execute', {
      method: 'POST',
      body: JSON.stringify({ symbol }),
    });
    setTradingState(res.state);
    return res.order;
  };

  const handleUpdateBotConfig = async (patch: Partial<BotConfig>) => {
    const res = await apiFetch<{ state: TradingState }>('/api/bot/config', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    setTradingState(res.state);
  };

  const handleSaveControls = async (patch: Partial<InvestmentControlConfig>) => {
    const res = await apiFetch<{ state: TradingState }>('/api/controls/update', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    setTradingState(res.state);
  };

  const handleWalletAction = async (payload: {
    asset: string;
    action: 'DEPOSIT' | 'WITHDRAW';
    amount: number;
    gateway?: string;
    network?: string;
    destinationAddress?: string;
  }) => {
    const res = await apiFetch<{ state: TradingState }>('/api/wallet/action', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
  };

  const handleSubmitKyc = async (payload: {
    country: string;
    documentType: KycDetails['documentType'];
    documentNumber: string;
    frontDocumentName?: string;
    frontDocumentDataUrl?: string;
    backDocumentName?: string;
    backDocumentDataUrl?: string;
  }) => {
    const res = await apiFetch<{ state: TradingState }>('/api/kyc/submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
  };

  const handleClaimReward = async (rewardId: string) => {
    const res = await apiFetch<{ state: TradingState }>('/api/rewards/claim', {
      method: 'POST',
      body: JSON.stringify({ rewardId }),
    });
    setTradingState(res.state);
  };

  const handleCreateApiKey = async (payload: {
    label: string;
    permissions: ('READ' | 'SPOT_TRADE' | 'AI_BOT')[];
    ipWhitelist: string;
  }) => {
    const res = await apiFetch<{ state: TradingState; rawSecret: string }>('/api/apikeys/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
    return res.rawSecret;
  };

  const handleRevokeApiKey = async (keyId: string) => {
    const res = await apiFetch<{ state: TradingState }>(`/api/apikeys/${keyId}`, {
      method: 'DELETE',
    });
    setTradingState(res.state);
  };

  const handleToggleCoach = async (coachId: string) => {
    const res = await apiFetch<{ state: TradingState }>('/api/coaches/toggle', {
      method: 'POST',
      body: JSON.stringify({ coachId }),
    });
    setTradingState(res.state);
  };

  const handleJoinPool = async () => {
    const res = await apiFetch<{ state: TradingState }>('/api/pool/join', {
      method: 'POST',
    });
    setTradingState(res.state);
  };

  const handleInvestFixedPlan = async (
    cycleDays: InvestmentCycleDays,
    amountUsdt: number
  ) => {
    const res = await apiFetch<{
      state: TradingState;
      releasedPendingCommissionsUsdt?: number;
      releasedPendingCommissionsCount?: number;
    }>('/api/business-plan/invest', {
      method: 'POST',
      body: JSON.stringify({ cycleDays, amountUsdt, token: 'USDT' }),
    });
    setTradingState(res.state);
    loadMemberReferralTree();
    return {
      releasedPendingCommissionsUsdt: res.releasedPendingCommissionsUsdt || 0,
      releasedPendingCommissionsCount: res.releasedPendingCommissionsCount || 0,
    };
  };

  const handleSettleFixedPlan = async (orderId: string, simulateMaturity = false) => {
    const res = await apiFetch<{ state: TradingState }>('/api/business-plan/settle', {
      method: 'POST',
      body: JSON.stringify({ orderId, simulateMaturity }),
    });
    setTradingState(res.state);
    loadMemberReferralTree();
  };

  const handleClaimRankReward = async (rankId: string) => {
    const res = await apiFetch<{
      state: TradingState;
      netInstantUsdt?: number;
      txHash?: string;
      fromHotWallet?: string;
      explorerUrl?: string;
    }>('/api/business-plan/rank/claim', {
      method: 'POST',
      body: JSON.stringify({ rankId }),
    });
    setTradingState(res.state);
    return {
      netInstantUsdt: res.netInstantUsdt,
      txHash: res.txHash,
      fromHotWallet: res.fromHotWallet,
      explorerUrl: res.explorerUrl,
    };
  };

  const handleClaimRankBonus = async (rankId: string, bonusType: 'WEEKLY' | 'DAILY') => {
    const res = await apiFetch<{
      state: TradingState;
      netBonusUsdt?: number;
      txHash?: string;
      fromHotWallet?: string;
      explorerUrl?: string;
      cycleIndex?: number;
    }>('/api/business-plan/rank/claim-bonus', {
      method: 'POST',
      body: JSON.stringify({ rankId, bonusType }),
    });
    setTradingState(res.state);
    return {
      netBonusUsdt: res.netBonusUsdt,
      txHash: res.txHash,
      fromHotWallet: res.fromHotWallet,
      explorerUrl: res.explorerUrl,
      cycleIndex: res.cycleIndex,
    };
  };

  const handleUpdateBusinessPlanAdmin = async (payload: {
    admin?: Partial<BusinessPlanAdminConfig>;
    network?: Partial<NetworkTreeStats>;
  }) => {
    const res = await apiFetch<{ state: TradingState }>('/api/business-plan/admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setTradingState(res.state);
  };

  const handleAdminManageUser = async (payload: {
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
  }) => {
    const res = await apiFetch<{ snapshot: AdminBackOfficeSnapshot }>('/api/admin/users/manage', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        rootUid: adminSnapshot?.selectedRootUid,
      }),
    });
    setAdminSnapshot(res.snapshot);
    await loadUserState();
  };

  const handleAdminForceSettleYield = async (targetUserId: string, orderId: string) => {
    const res = await apiFetch<{ snapshot: AdminBackOfficeSnapshot }>('/api/admin/yield/settle', {
      method: 'POST',
      body: JSON.stringify({
        targetUserId,
        orderId,
        rootUid: adminSnapshot?.selectedRootUid,
      }),
    });
    setAdminSnapshot(res.snapshot);
    await loadUserState();
  };

  const handleAdminSaveGlobalPlan = async (adminPatch: Partial<BusinessPlanAdminConfig>) => {
    const res = await apiFetch<{ snapshot: AdminBackOfficeSnapshot }>('/api/admin/business-plan', {
      method: 'POST',
      body: JSON.stringify({
        admin: adminPatch,
        rootUid: adminSnapshot?.selectedRootUid,
      }),
    });
    setAdminSnapshot(res.snapshot);
    await loadUserState();
  };

  const handleResolveSupportCase = async (payload: {
    caseNumber: string;
    status: SupportCaseStatus;
    resolutionNote?: string;
  }) => {
    const res = await apiFetch<{ snapshot: AdminBackOfficeSnapshot }>('/api/admin/cases/resolve', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        rootUid: adminSnapshot?.selectedRootUid,
      }),
    });
    setAdminSnapshot(res.snapshot);
  };

  const totalOrderVolume = useMemo(
    () => (tradingState?.orders || []).reduce((acc, o) => acc + o.totalUsd, 0),
    [tradingState?.orders]
  );
  const totalNetProfit = useMemo(
    () => (tradingState?.orders || []).reduce((acc, o) => acc + o.netProfitUsd, 0),
    [tradingState?.orders]
  );

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#0B0E11] flex items-center justify-center">
        <TradeEngineLogo size="lg" />
      </div>
    );
  }

  if (!tradingState || referralSignupCode !== null) {
    return (
      <AuthPage
        tickers={tickers}
        initialMode={referralSignupCode !== null ? 'register' : undefined}
        initialReferralCode={referralSignupCode || undefined}
        activeSessionUid={tradingState?.user.tradeEngineUid}
        onReturnToDashboard={
          tradingState
            ? () => {
                clearReferralUrlQuery();
                setReferralSignupCode(null);
              }
            : undefined
        }
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const isSuperAdminUser =
    tradingState.user.role === 'SUPER_ADMIN' || tradingState.user.tradeEngineUid === 'TE-ADMIN-0001';

  const defaultHomeRoute: AppRoute = isSuperAdminUser ? 'admin_backoffice' : 'dashboard';
  const isEngineRouteActive = ENGINE_SUB_ITEMS.some(
    (item) => item.route === route && item.route !== 'assets'
  );
  const isEarningsRouteActive =
    route === 'my_earnings' ||
    route === 'my_earnings_direct' ||
    route === 'my_earnings_level_roi' ||
    route === 'my_earnings_rank' ||
    route === 'my_earnings_self_investment';

  const syncRouteData = (targetRoute: AppRoute) => {
    const hasTree = Boolean(memberReferralTree);
    const hasAdmin = Boolean(adminSnapshot);
    if (
      targetRoute === 'dashboard' ||
      targetRoute === 'business_plan' ||
      targetRoute === 'kyc' ||
      targetRoute === 'invite_friends' ||
      targetRoute === 'genealogy' ||
      targetRoute === 'genealogy_levels' ||
      targetRoute === 'genealogy_ledger' ||
      targetRoute === 'my_earnings' ||
      targetRoute === 'my_earnings_direct' ||
      targetRoute === 'my_earnings_level_roi' ||
      targetRoute === 'my_earnings_rank' ||
      targetRoute === 'my_earnings_self_investment'
    ) {
      loadMemberReferralTree({ silent: hasTree });
    } else if (targetRoute === 'admin_backoffice') {
      loadAdminOverview(adminSnapshot?.selectedRootUid, { silent: hasAdmin });
    }
  };

  const navigateTo = (nextRoute: AppRoute) => {
    const targetRoute = nextRoute === 'investment_control' && !isSuperAdminUser ? 'dashboard' : nextRoute;
    if (targetRoute !== route) {
      setNavHistory((prev) => [
        ...prev,
        { route, adminTab: route === 'admin_backoffice' ? adminTab : undefined },
      ]);
    }
    setRoute(targetRoute);
    setMobileMenuOpen(false);
    setDrawerEngineOpen(false);
    setDrawerEarningsOpen(false);
    setDesktopEarningsOpen(false);
    setDesktopEngineOpen(false);
    setDesktopMoreOpen(false);
    syncRouteData(targetRoute);
  };

  const openAdminSection = (nextTab: AdminSectionTab) => {
    if (route !== 'admin_backoffice' || adminTab !== nextTab) {
      setNavHistory((prev) => [
        ...prev,
        { route, adminTab: route === 'admin_backoffice' ? adminTab : undefined },
      ]);
    }
    setRoute('admin_backoffice');
    setAdminTab(nextTab);
    setMobileMenuOpen(false);
    setDrawerEngineOpen(false);
    setDrawerEarningsOpen(false);
    setDesktopEarningsOpen(false);
    setDesktopEngineOpen(false);
    setDesktopMoreOpen(false);
    syncRouteData('admin_backoffice');
  };

  const handleAdminTabChange = (nextTab: AdminSectionTab) => {
    if (nextTab !== adminTab) {
      setNavHistory((prev) => [...prev, { route: 'admin_backoffice', adminTab }]);
    }
    setAdminTab(nextTab);
  };

  const canGoBack =
    navHistory.length > 0 ||
    route !== defaultHomeRoute ||
    (route === 'admin_backoffice' && adminTab !== 'member_lookup');

  const handleGoBack = () => {
    setMobileMenuOpen(false);
    setDesktopEarningsOpen(false);
    setDesktopEngineOpen(false);
    setDesktopMoreOpen(false);
    if (navHistory.length > 0) {
      const prevEntry = navHistory[navHistory.length - 1];
      setNavHistory((prev) => prev.slice(0, -1));
      setRoute(prevEntry.route);
      if (prevEntry.adminTab) {
        setAdminTab(prevEntry.adminTab);
      }
      syncRouteData(prevEntry.route);
      return;
    }
    if (route === 'admin_backoffice' && adminTab !== 'member_lookup') {
      setAdminTab('member_lookup');
      return;
    }
    if (route !== defaultHomeRoute) {
      setRoute(defaultHomeRoute);
      syncRouteData(defaultHomeRoute);
    }
  };

  return (
    <NavigationContext.Provider value={{ canGoBack, goBack: handleGoBack }}>
    <div className="min-h-screen bg-[#0B0E11] text-[#EAECEF] flex flex-col overflow-x-hidden">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 h-14 bg-[#181A20] border-b border-[#2B3139] px-2 sm:px-5 flex items-center justify-between gap-1.5 sm:gap-4">
        {/* Left Zone: 3-line menu + Trade Engine Logo */}
        <div className="flex items-center gap-1 sm:gap-2.5 min-w-0 shrink">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="min-h-[38px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] -ml-1 sm:-ml-1.5 flex items-center justify-center rounded-lg text-[#EAECEF] hover:bg-[#2B3139] transition-colors cursor-pointer shrink-0"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>

          <button
            type="button"
            onClick={() => navigateTo(defaultHomeRoute)}
            className="focus:outline-none min-w-0 shrink"
          >
            <TradeEngineLogo size="sm" />
          </button>
        </div>

        {/* Center Zone: Desktop Navigation */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-6 text-xs font-semibold">
          {isSuperAdminUser && (
            <>
              <button
                type="button"
                onClick={() => openAdminSection('member_lookup')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  route === 'admin_backoffice' && adminTab !== 'bsc_treasury'
                    ? 'border-[#F0B90B] text-[#F0B90B]'
                    : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Back Office
              </button>
              <button
                type="button"
                onClick={() => openAdminSection('bsc_treasury')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  route === 'admin_backoffice' && adminTab === 'bsc_treasury'
                    ? 'border-[#0ECB81] text-[#0ECB81]'
                    : 'border-transparent text-[#0ECB81]/85 hover:text-[#0ECB81]'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>BSC Treasury</span>
              </button>
            </>
          )}

          {PRIMARY_MENU_ITEMS.slice(0, 3).map((item) => {
            const active = route === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => navigateTo(item.route)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#F0B90B] text-[#F0B90B]'
                    : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {item.label}
              </button>
            );
          })}

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setDesktopEngineOpen((prev) => !prev);
                setDesktopEarningsOpen(false);
                setDesktopMoreOpen(false);
              }}
              className={`py-4 inline-flex items-center gap-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                isEngineRouteActive
                  ? 'border-[#F0B90B] text-[#F0B90B]'
                  : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              <span>Engine</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${desktopEngineOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {desktopEngineOpen && (
              <div
                className="absolute left-0 top-14 w-56 bg-[#1E2329] border border-[#2B3139] rounded-xl shadow-2xl py-1.5 z-50"
                onMouseLeave={() => setDesktopEngineOpen(false)}
              >
                {ENGINE_SUB_ITEMS.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={`${item.route}-${idx}`}
                      type="button"
                      onClick={() => navigateTo(item.route)}
                      className={`w-full px-4 py-2.5 text-left text-xs flex items-center gap-2.5 hover:bg-[#2B3139] transition-colors ${
                        route === item.route ? 'text-[#F0B90B] font-semibold' : 'text-[#EAECEF]'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#F0B90B]" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {PRIMARY_MENU_ITEMS.slice(3).map((item) => {
            const active = route === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => navigateTo(item.route)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#F0B90B] text-[#F0B90B]'
                    : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {item.label}
              </button>
            );
          })}

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setDesktopEarningsOpen((prev) => !prev);
                setDesktopEngineOpen(false);
                setDesktopMoreOpen(false);
                if (!isEarningsRouteActive) {
                  setNavHistory((prev) => [
                    ...prev,
                    { route, adminTab: route === 'admin_backoffice' ? adminTab : undefined },
                  ]);
                  setRoute('my_earnings');
                  syncRouteData('my_earnings');
                }
              }}
              className={`py-4 inline-flex items-center gap-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isEarningsRouteActive
                  ? 'border-[#F0B90B] text-[#F0B90B]'
                  : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              <span>My Earnings</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${desktopEarningsOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {desktopEarningsOpen && (
              <div
                className="absolute left-0 top-14 w-64 bg-[#1E2329] border border-[#2B3139] rounded-xl shadow-2xl py-1.5 z-50"
                onMouseLeave={() => setDesktopEarningsOpen(false)}
              >
                {MY_EARNINGS_SUB_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => navigateTo(item.route)}
                      className={`w-full px-4 py-2.5 text-left text-xs flex items-center gap-2.5 hover:bg-[#2B3139] transition-colors cursor-pointer ${
                        route === item.route ? 'text-[#F0B90B] font-semibold' : 'text-[#EAECEF]'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#F0B90B] shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setDesktopEarningsOpen(false);
                    setRoiCalculatorOpen(true);
                  }}
                  className="w-full px-4 py-2.5 text-left text-xs flex items-center gap-2.5 hover:bg-[#2B3139] transition-colors cursor-pointer text-[#EAECEF]"
                >
                  <Calculator className="w-4 h-4 text-[#F0B90B] shrink-0" />
                  <span>5. ROI on ROI calculator</span>
                </button>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setDesktopMoreOpen((prev) => !prev);
                setDesktopEarningsOpen(false);
                setDesktopEngineOpen(false);
              }}
              className={`py-4 inline-flex items-center gap-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                UTILITY_MENU_ITEMS.some((m) => m.route === route)
                  ? 'border-[#F0B90B] text-[#F0B90B]'
                  : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              <span>Infrastructure</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${desktopMoreOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {desktopMoreOpen && (
              <div
                className="absolute left-0 top-14 w-60 bg-[#1E2329] border border-[#2B3139] rounded-xl shadow-2xl py-1.5 z-50"
                onMouseLeave={() => setDesktopMoreOpen(false)}
              >
                {UTILITY_MENU_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => navigateTo(item.route)}
                      className={`w-full px-4 py-2.5 text-left text-xs flex items-center gap-2.5 hover:bg-[#2B3139] transition-colors ${
                        route === item.route ? 'text-[#F0B90B] font-semibold' : 'text-[#EAECEF]'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#F0B90B]" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Right Zone: Ask Lucia + Account UID + Sign Out */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setLeenaChatOpen(true)}
            aria-label="Ask Lucia"
            title="Ask Lucia — Trade Engine AI Support"
            className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-full bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] text-[10px] sm:text-xs font-bold shadow-md shadow-[#0ECB81]/20 transition-transform active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
            <span>Ask Lucia</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('invite_friends')}
            title="Open Referral UID & Referral Link Table"
            className="text-right px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] transition-colors shrink-0 cursor-pointer"
          >
            <div className="text-[9px] sm:text-[10px] text-[#848E9C] leading-none">UID</div>
            <div className="text-[10px] sm:text-xs font-mono font-bold text-[#F0B90B] leading-tight mt-0.5 whitespace-nowrap">
              {tradingState.user.tradeEngineUid}
            </div>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#2B3139] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* 3-Line Slide-Out Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex"
          onClick={() => setMobileMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Menu"
        >
          <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" />

          <aside
            className="relative z-10 w-[300px] max-w-[85vw] h-full bg-[#181A20] border-r border-[#2B3139] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 h-14 border-b border-[#2B3139] flex items-center justify-between shrink-0">
              <TradeEngineLogo size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#848E9C] hover:text-[#EAECEF]"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* User Account Identity Strip */}
            <div className="px-4 py-3 border-b border-[#2B3139] bg-[#0B0E11]/60 shrink-0">
              <div className="text-xs font-semibold text-[#EAECEF] truncate">{tradingState.user.fullName}</div>
              <div className="text-[11px] font-mono text-[#F0B90B] mt-0.5">
                Trade Engine UID: {tradingState.user.tradeEngineUid}
              </div>
              <div className="text-[11px] text-[#848E9C] truncate">{tradingState.user.email}</div>
            </div>

            {/* Ordered Menu Options: 1. Dashboard, 2. Assets, 3. Wealth Plan (right after Assets), 4. Engine, Genealogy, My Earnings */}
            <nav className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
              {PRIMARY_MENU_ITEMS.slice(0, 3).map((item) => {
                const Icon = item.icon;
                const active = route === item.route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => navigateTo(item.route)}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B] font-semibold'
                        : 'text-[#EAECEF] hover:bg-[#2B3139]/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F0B90B]' : 'text-[#848E9C]'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              {/* Expandable Engine Group */}
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setDrawerEngineOpen((prev) => !prev)}
                  aria-expanded={drawerEngineOpen}
                  className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between gap-3 text-sm font-medium border transition-colors cursor-pointer ${
                    drawerEngineOpen || isEngineRouteActive
                      ? 'bg-[#F0B90B]/15 border-[#F0B90B]/40 text-[#F0B90B] font-semibold'
                      : 'border-transparent text-[#EAECEF] hover:bg-[#2B3139]/60'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Cpu
                      className={`w-4 h-4 shrink-0 ${
                        drawerEngineOpen || isEngineRouteActive ? 'text-[#F0B90B]' : 'text-[#848E9C]'
                      }`}
                    />
                    <span>Engine</span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      drawerEngineOpen ? 'rotate-180 text-[#F0B90B]' : 'text-[#848E9C]'
                    }`}
                  />
                </button>

                {drawerEngineOpen && (
                  <div className="mt-1 ml-3 pl-2.5 pr-1.5 py-1.5 border-l-2 border-[#F0B90B]/70 bg-[#F0B90B]/[0.05] rounded-r-xl space-y-0.5">
                    <div className="px-2 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]/80">
                      Engine Sub-Menu
                    </div>
                    {ENGINE_SUB_ITEMS.map((sub, idx) => {
                      const SubIcon = sub.icon;
                      const subActive = route === sub.route;
                      return (
                        <button
                          key={`${sub.route}-${idx}`}
                          type="button"
                          onClick={() => navigateTo(sub.route)}
                          className={`w-full min-h-[36px] px-2.5 rounded-lg flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer ${
                            subActive
                              ? 'bg-[#F0B90B]/20 text-[#F0B90B] font-semibold'
                              : 'text-[#FDE68A]/90 hover:bg-[#F0B90B]/15 hover:text-[#F0B90B]'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B]/70 shrink-0" />
                          <SubIcon className="w-3.5 h-3.5 shrink-0 text-[#F0B90B]" />
                          <span className="truncate">{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {PRIMARY_MENU_ITEMS.slice(3).map((item) => {
                const Icon = item.icon;
                const active = route === item.route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => navigateTo(item.route)}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B] font-semibold'
                        : 'text-[#EAECEF] hover:bg-[#2B3139]/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F0B90B]' : 'text-[#848E9C]'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              {/* Expandable My Earnings Group with 4 Sub-Buttons + Calculator */}
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setDrawerEarningsOpen((prev) => !prev)}
                  aria-expanded={drawerEarningsOpen}
                  className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between gap-3 text-sm font-semibold border transition-colors cursor-pointer ${
                    drawerEarningsOpen || isEarningsRouteActive
                      ? 'bg-[#0ECB81]/15 border-[#0ECB81]/45 text-[#0ECB81]'
                      : 'border-transparent text-[#EAECEF] hover:bg-[#0ECB81]/10 hover:text-[#0ECB81]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Coins className="w-4 h-4 shrink-0 text-[#0ECB81]" />
                    <span>My Earnings</span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      drawerEarningsOpen ? 'rotate-180 text-[#0ECB81]' : 'text-[#848E9C]'
                    }`}
                  />
                </button>

                {drawerEarningsOpen && (
                  <div className="mt-1 ml-3 pl-2.5 pr-1.5 py-1.5 border-l-2 border-[#0ECB81] bg-[#0ECB81]/[0.07] rounded-r-xl space-y-1">
                    <div className="px-2 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0ECB81]/80">
                      My Earnings Sub-Menu
                    </div>
                    {MY_EARNINGS_SUB_ITEMS.map((sub) => {
                      const SubIcon = sub.icon;
                      const subActive = route === sub.route;
                      return (
                        <button
                          key={sub.route}
                          type="button"
                          onClick={() => navigateTo(sub.route)}
                          className={`w-full min-h-[36px] px-2.5 rounded-lg flex items-center gap-2 text-xs transition-colors cursor-pointer ${
                            subActive
                              ? 'bg-[#0ECB81]/25 text-[#0ECB81] font-bold border border-[#0ECB81]/40'
                              : 'text-[#A7F3D0] hover:bg-[#0ECB81]/15 hover:text-[#0ECB81] font-medium'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#0ECB81]/70 shrink-0" />
                          <SubIcon className="w-3.5 h-3.5 shrink-0 text-[#0ECB81]" />
                          <span className="truncate">{sub.label}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setRoiCalculatorOpen(true);
                      }}
                      className="w-full min-h-[36px] px-2.5 rounded-lg flex items-center gap-2 text-xs transition-colors cursor-pointer text-[#A7F3D0] hover:bg-[#0ECB81]/15 hover:text-[#0ECB81] font-medium"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0ECB81]/70 shrink-0" />
                      <Calculator className="w-3.5 h-3.5 shrink-0 text-[#0ECB81]" />
                      <span className="truncate">5. ROI on ROI calculator</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="my-2 border-t border-[#2B3139]/80" />

              {UTILITY_MENU_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = route === item.route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => navigateTo(item.route)}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B] font-semibold'
                        : 'text-[#EAECEF] hover:bg-[#2B3139]/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F0B90B]' : 'text-[#848E9C]'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              {isSuperAdminUser && (
                <>
                  <div className="pt-3 pb-1 px-3 text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]">
                    Admin Back Office
                  </div>
                  <button
                    type="button"
                    onClick={() => openAdminSection('member_lookup')}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                      route === 'admin_backoffice' &&
                      adminTab !== 'investment_control' &&
                      adminTab !== 'bsc_treasury'
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B] font-semibold'
                        : 'text-[#EAECEF] hover:bg-[#2B3139]/60'
                    }`}
                  >
                    <ShieldCheck
                      className={`w-4 h-4 shrink-0 ${
                        route === 'admin_backoffice' &&
                        adminTab !== 'investment_control' &&
                        adminTab !== 'bsc_treasury'
                          ? 'text-[#F0B90B]'
                          : 'text-[#848E9C]'
                      }`}
                    />
                    <span>Back Office</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAdminSection('bsc_treasury')}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors ${
                      route === 'admin_backoffice' && adminTab === 'bsc_treasury'
                        ? 'bg-[#0ECB81]/20 text-[#0ECB81]'
                        : 'text-[#0ECB81] hover:bg-[#0ECB81]/10'
                    }`}
                  >
                    <Wallet className="w-4 h-4 shrink-0 text-[#0ECB81]" />
                    <span>BSC Treasury &amp; T-1 Payouts</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAdminSection('investment_control')}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                      route === 'admin_backoffice' && adminTab === 'investment_control'
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B] font-semibold'
                        : 'text-[#EAECEF] hover:bg-[#2B3139]/60'
                    }`}
                  >
                    <Sliders
                      className={`w-4 h-4 shrink-0 ${
                        route === 'admin_backoffice' && adminTab === 'investment_control'
                          ? 'text-[#F0B90B]'
                          : 'text-[#848E9C]'
                      }`}
                    />
                    <span>Investment Control</span>
                  </button>
                </>
              )}
            </nav>

            <div className="p-3 border-t border-[#2B3139] shrink-0">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#F6465D]/15 text-[#F6465D] font-semibold text-sm flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Newly Issued Unique UID Confirmation Banner */}
      {newUidBanner && (
        <div className="bg-[#0ECB81]/10 border-b border-[#0ECB81]/30 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#0ECB81]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Account registered publicly. Your unique Trade Engine Identification Number is{' '}
                <strong className="font-mono text-[#EAECEF]">{newUidBanner}</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setNewUidBanner(null)}
              className="text-[#848E9C] hover:text-[#EAECEF] font-semibold"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {tradingState.user.isBlocked && (
        <div className="bg-[#F6465D]/15 border-b border-[#F6465D]/40 px-4 sm:px-6 py-3">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-start gap-2.5 text-[#F6465D]">
              <Ban className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-extrabold uppercase tracking-wide">Account Blocked:</span>{' '}
                <span className="text-[#EAECEF]">
                  All transactions, deposits, withdrawals, trading, and Wealth Plan auto-withdrawals are currently disabled by Super Admin.
                </span>
                {tradingState.user.blockedReason && (
                  <span className="text-[#F6465D] font-mono ml-1.5">
                    ({tradingState.user.blockedReason})
                  </span>
                )}
              </div>
            </div>
            <span className="text-[11px] font-mono text-[#F6465D] font-bold">
              UID: {tradingState.user.tradeEngineUid}
            </span>
          </div>
        </div>
      )}

      {/* Main Active View */}
      <main className="flex-1">
        <Suspense fallback={<div className="min-h-[50vh]" />}>
        {route === 'dashboard' && (
          <MemberDashboardView
            user={tradingState.user}
            wallets={tradingState.wallets}
            fixedInvestments={tradingState.fixedInvestments}
            walletTransactions={tradingState.walletTransactions}
            networkStats={tradingState.networkStats}
            adminConfig={tradingState.businessPlanAdmin}
            referralEarningsUsd={tradingState.referralEarningsUsd}
            referralTree={memberReferralTree}
            referralTreeLoading={memberTreeLoading}
            referralTreeError={memberTreeError}
            onRefreshReferralTree={loadMemberReferralTree}
            onClaimRank={handleClaimRankReward}
            onClaimRankBonus={handleClaimRankBonus}
            onNavigate={(nextRoute) => {
              if (nextRoute === 'assets') setAssetsInitialMode('DEPOSIT');
              navigateTo(nextRoute);
            }}
            onOpenAssets={(mode) => {
              setAssetsInitialMode(mode);
              navigateTo('assets');
            }}
          />
        )}

        {route === 'terminal' && (
          <TerminalView
            tickers={tickers}
            selectedSymbol={selectedSymbol}
            onSelectSymbol={setSelectedSymbol}
            candles={candles}
            interval={chartInterval}
            onIntervalChange={setChartInterval}
            orderBook={orderBook}
            marketTrades={marketTrades}
            orders={tradingState.orders}
            wallets={tradingState.wallets}
            onPlaceOrder={async (payload) => {
              await handlePlaceOrder(payload);
            }}
            onCancelOrder={handleCancelOrder}
            onInspectOrder={setInspectedOrder}
            onNavigate={navigateTo}
          />
        )}

        {route === 'futures' && (
          <FuturesView
            tickers={tickers}
            selectedSymbol={selectedSymbol}
            onSelectSymbol={setSelectedSymbol}
            candles={candles}
            interval={chartInterval}
            onIntervalChange={setChartInterval}
            orderBook={orderBook}
            wallets={tradingState.wallets}
            marginMode={tradingState.futuresMarginMode}
            leverageBySymbol={tradingState.futuresLeverageBySymbol}
            positions={tradingState.futuresPositions}
            futuresOrders={tradingState.futuresOrders}
            onUpdateSettings={handleUpdateFuturesSettings}
            onPlaceFuturesOrder={handlePlaceFuturesOrder}
            onClosePosition={handleCloseFuturesPosition}
            onNavigate={navigateTo}
          />
        )}

        {route === 'options' && (
          <OptionsView
            wallets={tradingState.wallets}
            positions={tradingState.optionPositions}
            optionOrders={tradingState.optionOrders}
            onPlaceOptionOrder={handlePlaceOptionOrder}
            onCloseOptionPosition={handleCloseOptionPosition}
            onNavigate={navigateTo}
          />
        )}

        {route === 'p2p' && (
          <P2PView
            ads={tradingState.p2pAds}
            orders={tradingState.p2pOrders}
            wallets={tradingState.wallets}
            onCreateAd={handleCreateP2PAd}
            onCreateOrder={handleCreateP2POrder}
            onOrderAction={handleP2POrderAction}
            onNavigate={navigateTo}
          />
        )}

        {route === 'business_plan' && (
          <BusinessPlanView
            mode="interactive"
            user={tradingState.user}
            wallets={tradingState.wallets}
            kyc={tradingState.kyc}
            depositAddresses={tradingState.depositAddresses}
            fixedInvestments={tradingState.fixedInvestments}
            adminConfig={tradingState.businessPlanAdmin}
            networkStats={tradingState.networkStats}
            referralTree={memberReferralTree}
            referralTreeLoading={memberTreeLoading}
            referralTreeError={memberTreeError}
            onRefreshReferralTree={loadMemberReferralTree}
            onInvest={handleInvestFixedPlan}
            onSettle={handleSettleFixedPlan}
            onClaimRank={handleClaimRankReward}
            onClaimRankBonus={handleClaimRankBonus}
            onUpdateAdmin={handleUpdateBusinessPlanAdmin}
            onNavigate={navigateTo}
          />
        )}

        {route === 'buy_sell' && (
          <BuySellView
            tickers={tickers}
            wallets={tradingState.wallets}
            orders={tradingState.orders}
            onPlaceOrder={(payload) => handlePlaceOrder(payload)}
            onInspectOrder={setInspectedOrder}
          />
        )}

        {route === 'order_execution' && (
          <OrderExecutionView
            orders={tradingState.orders}
            onCancelOrder={handleCancelOrder}
            onInspectOrder={setInspectedOrder}
          />
        )}

        {route === 'order_history' && (
          <OrderHistoryView
            orders={tradingState.orders}
            onInspectOrder={setInspectedOrder}
          />
        )}

        {route === 'assets' && (
          <AssetsView
            user={tradingState.user}
            wallets={tradingState.wallets}
            tickers={tickers}
            depositAddresses={tradingState.depositAddresses}
            transactions={tradingState.walletTransactions}
            fixedInvestments={tradingState.fixedInvestments}
            networkStats={tradingState.networkStats}
            bscDepositConfig={tradingState.bscDepositConfig}
            verifiedOriginBep20Wallet={tradingState.verifiedOriginBep20Wallet}
            initialActionMode={assetsInitialMode}
            onWalletAction={handleWalletAction}
            onStateUpdated={setTradingState}
            onNavigate={navigateTo}
          />
        )}

        {route === 'ai_bot' && (
          <AiBotView
            userUid={tradingState.user.tradeEngineUid}
            usdtAvailable={tradingState.wallets.find((w) => w.asset === 'USDT')?.free || 0}
            botConfig={tradingState.botConfig}
            tickers={tickers}
            orders={tradingState.orders}
            fixedInvestments={tradingState.fixedInvestments}
            adminConfig={tradingState.businessPlanAdmin}
            onUpdateConfig={handleUpdateBotConfig}
            onExecuteCycle={handleExecuteBot}
            onInvestPlan={handleInvestFixedPlan}
            onInspectOrder={setInspectedOrder}
            onNavigate={navigateTo}
          />
        )}

        {route === 'investment_control' && isSuperAdminUser && (
          <InvestmentControlView
            config={tradingState.investmentControl}
            onSave={handleSaveControls}
          />
        )}

        {route === 'coaches' && (
          <CoachesView
            coaches={coaches}
            followedIds={tradingState.followedCoachIds}
            onToggleFollow={handleToggleCoach}
          />
        )}

        {route === 'price_pool' && (
          <PricePoolView
            user={tradingState.user}
            joined={tradingState.joinedPricePool}
            totalVolumeUsd={totalOrderVolume}
            netProfitUsd={totalNetProfit}
            onJoinPool={handleJoinPool}
          />
        )}

        {route === 'reward_hub' && (
          <RewardHubView rewards={tradingState.rewards} onClaim={handleClaimReward} />
        )}

        {route === 'kyc' && (
          <KycView
            user={tradingState.user}
            kyc={tradingState.kyc}
            googleAuthenticatorEnabled={Boolean(tradingState.googleAuthenticatorEnabled)}
            networkStats={tradingState.networkStats}
            referralTree={memberReferralTree}
            onSubmitKyc={handleSubmitKyc}
            onStateUpdated={setTradingState}
          />
        )}

        {route === 'api_connect' && (
          <ApiConnectView
            apiKeys={tradingState.apiKeys}
            onCreateKey={handleCreateApiKey}
            onRevokeKey={handleRevokeApiKey}
          />
        )}

        {route === 'invite_friends' && (
          <InviteFriendsView
            user={tradingState.user}
            referralEarningsUsd={tradingState.referralEarningsUsd}
            invitedCount={tradingState.invitedCount}
            networkStats={tradingState.networkStats}
            referralTree={memberReferralTree}
            referralTreeLoading={memberTreeLoading}
            referralTreeError={memberTreeError}
            onRefreshReferralTree={loadMemberReferralTree}
            onNavigate={navigateTo}
          />
        )}

        {(route === 'genealogy' ||
          route === 'genealogy_levels' ||
          route === 'genealogy_ledger') && (
          <GenealogyView
            tree={memberReferralTree}
            rootJoinedAt={tradingState.user.createdAt}
            section={
              route === 'genealogy_levels'
                ? 'levels'
                : route === 'genealogy_ledger'
                ? 'ledger'
                : 'tree'
            }
            selectedLevel={genealogyLevelFilter}
            onSelectLevel={setGenealogyLevelFilter}
            onOpenLedgerForLevel={(lvl) => {
              setGenealogyLevelFilter(lvl);
              navigateTo('genealogy_ledger');
            }}
            loading={memberTreeLoading}
            error={memberTreeError}
            onRefresh={loadMemberReferralTree}
          />
        )}

        {(route === 'my_earnings' ||
          route === 'my_earnings_direct' ||
          route === 'my_earnings_level_roi' ||
          route === 'my_earnings_rank' ||
          route === 'my_earnings_self_investment') && (
          <MyEarningsView
            user={tradingState.user}
            kyc={tradingState.kyc}
            verifiedOriginBep20Wallet={tradingState.verifiedOriginBep20Wallet}
            fixedInvestments={tradingState.fixedInvestments}
            walletTransactions={tradingState.walletTransactions}
            levelCommissions={tradingState.levelCommissions || []}
            networkStats={tradingState.networkStats}
            adminConfig={tradingState.businessPlanAdmin}
            referralEarningsUsd={tradingState.referralEarningsUsd}
            referralTree={memberReferralTree}
            referralTreeLoading={memberTreeLoading}
            section={
              route === 'my_earnings_direct'
                ? 'direct'
                : route === 'my_earnings_level_roi'
                ? 'level_roi'
                : route === 'my_earnings_rank'
                ? 'rank'
                : route === 'my_earnings_self_investment'
                ? 'self_investment'
                : 'all'
            }
            onRefreshReferralTree={loadMemberReferralTree}
            onStateUpdated={setTradingState}
            onClaimRank={handleClaimRankReward}
            onClaimRankBonus={handleClaimRankBonus}
            onSettleOrder={handleSettleFixedPlan}
            onNavigate={navigateTo}
            onOpenRoiCalculator={() => setRoiCalculatorOpen(true)}
          />
        )}

        {route === 'more_options' && (
          <MoreOptionsView
            user={tradingState.user}
            onNavigate={navigateTo}
            onLogout={handleLogout}
          />
        )}

        {route === 'admin_backoffice' && (
          <AdminBackOfficeView
            snapshot={adminSnapshot}
            loading={adminLoading}
            error={adminError}
            activeTab={adminTab}
            onTabChange={handleAdminTabChange}
            onOpenMemberPanel={() => navigateTo('dashboard')}
            onRefresh={(rootUid) => loadAdminOverview(rootUid)}
            onSnapshotUpdated={(nextSnap) => {
              setAdminSnapshot(nextSnap);
              loadUserState().catch(() => undefined);
              loadMemberReferralTree({ silent: true }).catch(() => undefined);
            }}
            onManageUser={handleAdminManageUser}
            onForceSettleYield={handleAdminForceSettleYield}
            onSaveGlobalPlan={handleAdminSaveGlobalPlan}
            onResolveSupportCase={handleResolveSupportCase}
            investmentControl={tradingState.investmentControl}
            onSaveInvestmentControl={handleSaveControls}
          />
        )}
        </Suspense>
      </main>

      {/* Auto-Dismissing Login / Registration Success Pop-up */}
      {authSuccessPopup && (
        <div
          className="fixed top-6 left-1/2 -translate-x-1/2 z-[95] pointer-events-none px-4 w-full max-w-sm"
          role="status"
          aria-live="polite"
        >
          <div className="bg-[#181A20] border border-[#0ECB81] rounded-2xl px-5 py-3.5 shadow-2xl shadow-black/60 flex items-center gap-3 pointer-events-auto">
            <div className="w-9 h-9 rounded-xl bg-[#0ECB81]/15 border border-[#0ECB81]/40 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-[#0ECB81]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-[#0ECB81]">
                {authSuccessPopup.mode === 'register'
                  ? 'Registration Successfully'
                  : 'Login Successfully'}
              </div>
              <div className="text-[11px] font-mono text-[#EAECEF] truncate">
                UID: {authSuccessPopup.uid}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Order Execution Detail Modal */}
      {inspectedOrder && (
        <Suspense fallback={null}>
          <OrderDetailModal
            order={inspectedOrder}
            onClose={() => setInspectedOrder(null)}
          />
        </Suspense>
      )}

      {/* ROI on ROI Calculator Pop-Up Modal */}
      {roiCalculatorOpen && (
        <Suspense fallback={null}>
          <RoiCalculatorModal
            open={roiCalculatorOpen}
            onClose={() => setRoiCalculatorOpen(false)}
            adminConfig={tradingState.businessPlanAdmin}
          />
        </Suspense>
      )}

      {/* Lucia AI Support & Case Escalation Modal */}
      {leenaChatOpen && (
        <Suspense fallback={null}>
          <LeenaChatModal
            open={leenaChatOpen}
            onClose={() => setLeenaChatOpen(false)}
            user={tradingState.user}
            kyc={tradingState.kyc}
            googleAuthenticatorEnabled={Boolean(tradingState.googleAuthenticatorEnabled)}
            fixedInvestments={tradingState.fixedInvestments}
            usdtFree={tradingState.wallets.find((w) => w.asset === 'USDT')?.free || 0}
          />
        </Suspense>
      )}
    </div>
    </NavigationContext.Provider>
  );
}
