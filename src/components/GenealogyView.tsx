import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Layers,
  Maximize2,
  Network,
  RefreshCw,
  RotateCcw,
  Search,
  TrendingDown,
  TrendingUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useBackNavigation } from '../context/NavigationContext';
import type {
  MemberReferralTreeNode,
  MemberReferralTreeSnapshot,
} from '../types/trading';
import { formatDateTime } from '../utils/format';
import { UidInput } from './UidInput';

export type GenealogySectionMode = 'tree' | 'levels' | 'ledger';

interface GenealogyViewProps {
  tree: MemberReferralTreeSnapshot | null;
  rootJoinedAt?: string;
  section?: GenealogySectionMode;
  selectedLevel?: number | 'ALL';
  onSelectLevel?: (lvl: number | 'ALL') => void;
  onOpenLedgerForLevel?: (lvl: number | 'ALL') => void;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
}

type LegFilter = 'ALL' | 'STRONGER_LEG' | 'WEAKER_LEG';

interface HoveredNodePopup {
  uid: string;
  fullName: string;
  levelLabel: string;
  strongerLegBusinessUsdt: number;
  weakerLegBusinessUsdt: number;
  selfBusinessUsdt: number;
  registrationDate?: string;
  referredCount: number;
  teamCount: number;
  anchorRect: { left: number; top: number; bottom: number; width: number };
}

export const GenealogyView: React.FC<GenealogyViewProps> = ({
  tree,
  rootJoinedAt,
  section = 'tree',
  selectedLevel: controlledLevel,
  onSelectLevel,
  onOpenLedgerForLevel,
  loading = false,
  error = null,
  onRefresh,
}) => {
  const navCtx = useBackNavigation();
  const [legFilter, setLegFilter] = useState<LegFilter>('ALL');
  const [selectedLegRootUid, setSelectedLegRootUid] = useState<string>('ALL');
  const [internalLevel, setInternalLevel] = useState<number | 'ALL'>('ALL');
  const selectedLevel = controlledLevel ?? internalLevel;
  const setSelectedLevel = (val: number | 'ALL') => {
    if (onSelectLevel) {
      onSelectLevel(val);
    } else {
      setInternalLevel(val);
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'uid' | 'name'>('uid');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [zoom, setZoom] = useState<number>(1);
  const [treeSize, setTreeSize] = useState<{ w: number; h: number }>({ w: 960, h: 420 });
  const [viewportWidth, setViewportWidth] = useState<number>(960);
  const [hoveredPopup, setHoveredPopup] = useState<HoveredNodePopup | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const treeContentRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  // Strictly scope to member's downline IDs (Levels 1-12 below rootUserId); never any upline ID/team
  const downlineNodes = useMemo(() => {
    if (!tree) return [];
    return tree.nodes.filter(
      (node) => node.level >= 1 && node.level <= 12 && node.userId !== tree.rootUserId
    );
  }, [tree]);

  const allowedSelfAndDownlineUids = useMemo(() => {
    const set = new Set<string>();
    if (!tree) return set;
    set.add(tree.rootUid);
    for (const node of downlineNodes) {
      set.add(node.uid);
    }
    return set;
  }, [tree, downlineNodes]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, MemberReferralTreeNode[]>();
    if (!tree) return map;
    for (const node of downlineNodes) {
      const arr = map.get(node.sponsorUserId) || [];
      arr.push(node);
      map.set(node.sponsorUserId, arr);
    }
    return map;
  }, [tree, downlineNodes]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchingNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!tree || !normalizedQuery) return ids;
    for (const node of downlineNodes) {
      const sponsorVisibleUid = allowedSelfAndDownlineUids.has(node.sponsorUid)
        ? node.sponsorUid
        : '';
      const sponsorVisibleName = allowedSelfAndDownlineUids.has(node.sponsorUid)
        ? node.sponsorName
        : '';
      if (searchMode === 'uid') {
        const uidMatches =
          node.uid.toLowerCase().includes(normalizedQuery) ||
          sponsorVisibleUid.toLowerCase().includes(normalizedQuery) ||
          (normalizedQuery === '0001' &&
            (node.uid.toUpperCase() === 'TE-ADMIN-0001' ||
              sponsorVisibleUid.toUpperCase() === 'TE-ADMIN-0001'));
        if (uidMatches) {
          ids.add(node.userId);
        }
      } else if (
        node.uid.toLowerCase().includes(normalizedQuery) ||
        node.fullName.toLowerCase().includes(normalizedQuery) ||
        sponsorVisibleUid.toLowerCase().includes(normalizedQuery) ||
        sponsorVisibleName.toLowerCase().includes(normalizedQuery)
      ) {
        ids.add(node.userId);
      }
    }
    return ids;
  }, [tree, downlineNodes, allowedSelfAndDownlineUids, normalizedQuery, searchMode]);

  const visibleRootChildren = useMemo(() => {
    if (!tree) return [];
    const direct = childrenByParent.get(tree.rootUserId) || [];
    return direct.filter((node) => {
      if (legFilter !== 'ALL' && node.legType !== legFilter) return false;
      if (selectedLegRootUid !== 'ALL' && node.legRootUid !== selectedLegRootUid) return false;
      return true;
    });
  }, [tree, childrenByParent, legFilter, selectedLegRootUid]);

  const filteredDirectoryNodes = useMemo(() => {
    if (!tree) return [];
    return downlineNodes.filter((node) => {
      if (legFilter !== 'ALL' && node.legType !== legFilter) return false;
      if (selectedLegRootUid !== 'ALL' && node.legRootUid !== selectedLegRootUid) return false;
      if (selectedLevel !== 'ALL' && node.level !== selectedLevel) return false;
      if (normalizedQuery && !matchingNodeIds.has(node.userId)) return false;
      return true;
    });
  }, [tree, downlineNodes, legFilter, selectedLegRootUid, selectedLevel, normalizedQuery, matchingNodeIds]);

  const membersByLevel = useMemo(() => {
    const map = new Map<number, MemberReferralTreeNode[]>();
    for (let lvl = 1; lvl <= 12; lvl += 1) {
      map.set(lvl, []);
    }
    if (!tree) return map;
    for (const node of downlineNodes) {
      if (legFilter !== 'ALL' && node.legType !== legFilter) continue;
      if (selectedLegRootUid !== 'ALL' && node.legRootUid !== selectedLegRootUid) continue;
      const arr = map.get(node.level);
      if (arr) arr.push(node);
    }
    return map;
  }, [tree, downlineNodes, legFilter, selectedLegRootUid]);

  useEffect(() => {
    const updateMeasurements = () => {
      if (viewportRef.current) {
        setViewportWidth(viewportRef.current.clientWidth || 960);
      }
      if (treeContentRef.current) {
        setTreeSize({
          w: treeContentRef.current.scrollWidth || 960,
          h: treeContentRef.current.scrollHeight || 420,
        });
      }
    };

    updateMeasurements();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateMeasurements) : null;
    if (observer && viewportRef.current) observer.observe(viewportRef.current);
    if (observer && treeContentRef.current) observer.observe(treeContentRef.current);
    window.addEventListener('resize', updateMeasurements);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateMeasurements);
    };
  }, [tree, legFilter, selectedLegRootUid, collapsedIds, searchQuery]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      setHoveredPopup(null);

      const prevZoom = zoomRef.current;
      const step = e.ctrlKey ? 0.1 : 0.08;
      const delta = e.deltaY < 0 ? step : -step;
      const nextZoom = Number(Math.min(2.0, Math.max(0.15, prevZoom + delta)).toFixed(2));
      if (nextZoom === prevZoom) return;

      const rect = vp.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      const contentX = (vp.scrollLeft + cursorX) / prevZoom;
      const contentY = (vp.scrollTop + cursorY) / prevZoom;

      pendingScrollRef.current = {
        left: Math.max(0, contentX * nextZoom - cursorX),
        top: Math.max(0, contentY * nextZoom - cursorY),
      };
      setZoom(nextZoom);
    };

    vp.addEventListener('wheel', handleWheel, { passive: false });
    return () => vp.removeEventListener('wheel', handleWheel);
  }, [Boolean(tree)]);

  useEffect(() => {
    const vp = viewportRef.current;
    const pending = pendingScrollRef.current;
    if (vp && pending) {
      vp.scrollLeft = pending.left;
      vp.scrollTop = pending.top;
      pendingScrollRef.current = null;
    }
  }, [zoom]);

  const handleZoomIn = () => setZoom((z) => Math.min(2.0, Number((z + 0.1).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(0.15, Number((z - 0.1).toFixed(2))));
  const handleResetZoom = () => setZoom(1);
  const handleFitView = () => {
    if (!treeSize.w || !viewportWidth) return;
    const fitScale = Math.min(1, Math.max(0.15, (viewportWidth - 32) / treeSize.w));
    setZoom(Number(fitScale.toFixed(2)));
  };

  const toggleCollapse = (userId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  const expandAll = () => setCollapsedIds({});
  const collapseAll = () => {
    if (!tree) return;
    const next: Record<string, boolean> = {};
    for (const n of tree.nodes) {
      if ((childrenByParent.get(n.userId) || []).length > 0) {
        next[n.userId] = true;
      }
    }
    setCollapsedIds(next);
  };

  const getNodeLegVolumes = (node: MemberReferralTreeNode) => {
    if (
      typeof node.strongLegVolumeUsdt === 'number' &&
      typeof node.weakerLegVolumeUsdt === 'number'
    ) {
      return {
        stronger: node.strongLegVolumeUsdt,
        weaker: node.weakerLegVolumeUsdt,
      };
    }
    const directKids = childrenByParent.get(node.userId) || [];
    const sorted = directKids.map((k) => k.subtreeVolumeUsdt).sort((a, b) => b - a);
    return {
      stronger: Number((sorted[0] ?? 0).toFixed(2)),
      weaker: Number(
        sorted
          .slice(1)
          .reduce((sum, v) => sum + v, 0)
          .toFixed(2)
      ),
    };
  };

  const isMainAdminRoot = Boolean(tree?.isAdminRoot || tree?.rootUid === 'TE-ADMIN-0001');

  const openRootPopup = (el: HTMLElement) => {
    if (!tree) return;
    const rect = el.getBoundingClientRect();
    setHoveredPopup({
      uid: tree.rootUid,
      fullName: tree.rootName,
      levelLabel: isMainAdminRoot ? 'L0 · MAIN · FIRST · ADMIN ID' : 'L0 · YOUR ID',
      strongerLegBusinessUsdt: tree.strongLegVolumeUsdt,
      weakerLegBusinessUsdt: tree.weakerLegVolumeUsdt,
      selfBusinessUsdt: tree.rootSelfInvestmentUsdt,
      registrationDate: tree.rootJoinedAt || rootJoinedAt,
      referredCount: tree.directReferralsCount,
      teamCount: tree.totalTeamMembers,
      anchorRect: {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
      },
    });
  };

  const openNodePopup = (el: HTMLElement, node: MemberReferralTreeNode) => {
    const rect = el.getBoundingClientRect();
    const { stronger, weaker } = getNodeLegVolumes(node);
    setHoveredPopup({
      uid: node.uid,
      fullName: node.fullName,
      levelLabel: `Level ${node.level}`,
      strongerLegBusinessUsdt: stronger,
      weakerLegBusinessUsdt: weaker,
      selfBusinessUsdt: node.selfInvestmentUsdt,
      registrationDate: node.joinedAt,
      referredCount: node.directReferralsCount,
      teamCount: Math.max(0, node.subtreeTeamCount - 1),
      anchorRect: {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
      },
    });
  };

  const startPan = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    setHoveredPopup(null);
    const vp = viewportRef.current;
    if (!vp) return;
    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    };
  };

  const onPanMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!panStateRef.current.active || !viewportRef.current) return;
    const dx = e.clientX - panStateRef.current.startX;
    const dy = e.clientY - panStateRef.current.startY;
    viewportRef.current.scrollLeft = panStateRef.current.scrollLeft - dx;
    viewportRef.current.scrollTop = panStateRef.current.scrollTop - dy;
  };

  const endPan = () => {
    panStateRef.current.active = false;
  };

  const renderOrgNode = (node: MemberReferralTreeNode, idx: number, siblingsLen: number) => {
    const kids = (childrenByParent.get(node.userId) || []).filter((child) => {
      if (legFilter !== 'ALL' && child.legType !== legFilter) return false;
      if (selectedLegRootUid !== 'ALL' && child.legRootUid !== selectedLegRootUid) return false;
      return true;
    });
    const hasKids = kids.length > 0;
    const isCollapsed = Boolean(collapsedIds[node.userId]);
    const isStronger = node.legType === 'STRONGER_LEG';
    const isMatched = matchingNodeIds.has(node.userId);
    const isFirst = idx === 0;
    const isLast = idx === siblingsLen - 1;

    return (
      <div key={node.userId} className="relative flex flex-col items-center pt-4 px-1">
        {siblingsLen > 1 && (
          <div
            className={`absolute top-0 h-px bg-[#363C45] ${
              isFirst ? 'left-1/2 right-0' : isLast ? 'left-0 right-1/2' : 'left-0 right-0'
            }`}
          />
        )}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-4 bg-[#363C45]" />

        <div
          onMouseEnter={(e) => openNodePopup(e.currentTarget, node)}
          onMouseLeave={() => setHoveredPopup(null)}
          className={`w-[132px] rounded-lg border px-2 py-1.5 text-center transition-all shadow-sm cursor-pointer ${
            isMatched
              ? 'bg-[#1E2329] border-[#F0B90B] ring-2 ring-[#F0B90B]/40'
              : isStronger
              ? 'bg-[#181A20] border-[#0ECB81]/55 hover:border-[#0ECB81]'
              : 'bg-[#181A20] border-[#F0B90B]/45 hover:border-[#F0B90B]'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="px-1.5 py-0.5 rounded bg-[#2B3139] text-[#F0B90B] font-mono text-[9px] font-extrabold leading-none">
              L{node.level}
            </span>
            <span
              className={`px-1 py-0.5 rounded font-mono text-[9px] font-bold leading-none ${
                isStronger
                  ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                  : 'bg-[#F0B90B]/15 text-[#F0B90B]'
              }`}
            >
              {isStronger ? `S#${node.legRankIndex}` : `W#${node.legRankIndex}`}
            </span>
            {hasKids && (
              <button
                type="button"
                onClick={() => toggleCollapse(node.userId)}
                className="w-4 h-4 rounded bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[#EAECEF] inline-flex items-center justify-center cursor-pointer"
                aria-label={isCollapsed ? `Expand ${node.uid}` : `Collapse ${node.uid}`}
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3 h-3 text-[#F0B90B]" />
                ) : (
                  <ChevronDown className="w-3 h-3 text-[#0ECB81]" />
                )}
              </button>
            )}
          </div>

          <div className="mt-1 text-[11px] font-mono font-bold text-[#EAECEF] truncate">
            {node.uid}
          </div>
        </div>

        {hasKids && !isCollapsed && (
          <div className="flex flex-col items-center">
            <div className="w-px h-4 bg-[#363C45]" />
            <div className="flex items-start justify-center">
              {kids.map((child, childIdx) => renderOrgNode(child, childIdx, kids.length))}
            </div>
          </div>
        )}
      </div>
    );
  };

  if (loading && !tree) {
    return (
      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 py-8">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-10 text-center text-sm text-[#848E9C]">
          Loading complete 12-Level Genealogy structure &amp; business details...
        </div>
      </div>
    );
  }

  if (error && !tree) {
    return (
      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 py-8">
        <div className="bg-[#181A20] border border-[#F6465D]/40 rounded-2xl p-6 text-xs text-[#F6465D] flex items-center justify-between gap-3">
          <span>{error}</span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="px-3 py-1.5 rounded-lg bg-[#2B3139] text-[#EAECEF] font-bold"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!tree) {
    return null;
  }

  const level1Nodes = membersByLevel.get(1) || [];
  const level2Nodes = membersByLevel.get(2) || [];
  const level3Nodes = membersByLevel.get(3) || [];
  const strongerLeg = tree.legs.find((l) => l.legType === 'STRONGER_LEG');
  const weakerLegs = tree.legs.filter((l) => l.legType === 'WEAKER_LEG');
  const scaledWidth = Math.max(160, Math.ceil(treeSize.w * zoom));
  const scaledHeight = Math.ceil(treeSize.h * zoom) + 24;

  return (
    <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 py-2.5 sm:py-4 space-y-2.5 sm:space-y-4">
      {section === 'levels' && (
        <>
          {/* TOP HIGHLIGHTED SECTION: 12-LEVEL BUSINESS INFORMATION TABLE */}
          <section className="bg-gradient-to-b from-[#1E232B] via-[#181A20] to-[#14171C] border-2 border-[#F0B90B]/65 rounded-2xl overflow-hidden shadow-[0_10px_30px_rgba(240,185,11,0.12)]">
            <div className="px-3 py-2 sm:px-5 sm:py-3 bg-[#F0B90B]/10 border-b border-[#F0B90B]/30 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {navCtx && (
                  <button
                    type="button"
                    onClick={navCtx.goBack}
                    disabled={!navCtx.canGoBack}
                    className={`h-7 px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors shrink-0 ${
                      navCtx.canGoBack
                        ? 'bg-[#0B0E11] border-[#2B3139] hover:border-[#F0B90B] hover:text-[#F0B90B] text-[#EAECEF] cursor-pointer'
                        : 'bg-[#0B0E11]/40 border-[#2B3139]/60 text-[#474D57] cursor-not-allowed'
                    }`}
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Back</span>
                  </button>
                )}
                <Layers className="w-4 h-4 sm:w-5 sm:h-5 text-[#F0B90B] shrink-0" />
                <h1 className="text-xs sm:text-base font-extrabold text-[#EAECEF] truncate">
                  Complete Information — Level 1–12 Business &amp; Member IDs
                </h1>
              </div>

              <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-mono">
                <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-[#0B0E11] border border-[#0ECB81]/40 text-[#0ECB81] font-bold">
                  12-Lvl: {tree.totalTeamVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[10px] sm:text-xs">
                <thead className="bg-[#0B0E11] text-[#F0B90B] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-bold">Level</th>
                    <th className="text-center px-2 py-2 sm:px-3 sm:py-3 font-bold">Members</th>
                    <th className="text-center px-2 py-2 sm:px-3 sm:py-3 font-bold">S / W</th>
                    <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-bold">Level Biz (USDT)</th>
                    <th className="text-right px-2.5 py-2 sm:px-4 sm:py-3 font-bold">Active 56D</th>
                    <th className="text-left px-2.5 py-2 sm:px-4 sm:py-3 font-bold">Downline Member IDs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((lvl) => {
                    const lvlNodes = membersByLevel.get(lvl) || [];
                    const lvlBiz = lvlNodes.reduce((s, n) => s + n.selfInvestmentUsdt, 0);
                    const lvl56Biz = lvlNodes.reduce((s, n) => s + n.active56DayUsdt, 0);
                    const strongCount = lvlNodes.filter((n) => n.legType === 'STRONGER_LEG').length;
                    const weakCount = lvlNodes.filter((n) => n.legType === 'WEAKER_LEG').length;
                    const isSelected = selectedLevel === lvl;

                    return (
                      <tr
                        key={lvl}
                        onClick={() => {
                          if (onOpenLedgerForLevel) {
                            onOpenLedgerForLevel(lvl);
                          } else {
                            setSelectedLevel(selectedLevel === lvl ? 'ALL' : lvl);
                          }
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#F0B90B]/10' : 'hover:bg-[#2B3139]/25'
                        }`}
                      >
                        <td className="px-2.5 py-2 sm:px-4 sm:py-3 font-bold text-[#F0B90B] whitespace-nowrap">
                          L{lvl}
                          {lvl === 1 ? ' (Direct)' : ''}
                        </td>
                        <td className="px-2 py-2 sm:px-3 sm:py-3 text-center font-bold text-[#EAECEF]">
                          {lvlNodes.length}
                        </td>
                        <td className="px-2 py-2 sm:px-3 sm:py-3 text-center whitespace-nowrap">
                          <span className="text-[#0ECB81]">{strongCount}S</span>
                          <span className="text-[#848E9C]">/</span>
                          <span className="text-[#F0B90B]">{weakCount}W</span>
                        </td>
                        <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right font-bold text-[#0ECB81] whitespace-nowrap">
                          {lvlBiz.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-2.5 py-2 sm:px-4 sm:py-3 text-right text-[#EAECEF] whitespace-nowrap">
                          {lvl56Biz.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-2.5 py-2 sm:px-4 sm:py-3">
                          {lvlNodes.length === 0 ? (
                            <span className="text-[#848E9C] font-sans">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {lvlNodes.map((n) => {
                                const referrerNote =
                                  n.sponsorUid === tree.rootUid
                                    ? `Direct under Your ID (${tree.rootUid})`
                                    : allowedSelfAndDownlineUids.has(n.sponsorUid)
                                    ? `Downline under ${n.sponsorName} (${n.sponsorUid})`
                                    : 'Downline Member';
                                return (
                                  <span
                                    key={n.userId}
                                    title={`${n.fullName} · ${referrerNote} · ${n.selfInvestmentUsdt.toFixed(2)} USDT`}
                                    className={`px-1.5 py-0.5 rounded text-[9px] sm:text-[11px] font-bold border ${
                                      n.legType === 'STRONGER_LEG'
                                        ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                                        : 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#F0B90B]'
                                    }`}
                                  >
                                    {n.uid}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* FIRST SMALLER BOX: 12-LEVEL BUSINESS DETAILS & MEMBER IDS SUMMARY */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-xl px-3 py-1.5 sm:px-4 sm:py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Layers className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
              <h2 className="text-[11px] sm:text-xs font-bold text-[#EAECEF] truncate">
                12-Level Business Details &amp; Member IDs Summary
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="px-2 py-0.5 rounded-md bg-[#0B0E11] border border-[#F0B90B]/40 text-[10px] font-mono">
                <span className="text-[#848E9C] mr-1">
                  {isMainAdminRoot ? 'Admin ID:' : 'Your ID:'}
                </span>
                <span className="font-bold text-[#F0B90B]">{tree.rootUid}</span>
              </div>
              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading}
                  className="h-6 px-2 rounded-md bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[10px] font-semibold text-[#EAECEF] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-2.5 h-2.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              )}
            </div>
          </div>

          {/* SECOND VERY SMALL BOX: 12-LEVEL BUSINESS DETAILS & MEMBER IDS SUMMARY (LEVELS 1-12) */}
          <section className="bg-[#181A20] border border-[#2B3139] rounded-xl overflow-hidden">
            <div className="px-2.5 py-1.5 sm:px-3.5 sm:py-2 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Layers className="w-3 h-3 text-[#F0B90B] shrink-0" />
                <h2 className="text-[10px] sm:text-[11px] font-bold text-[#EAECEF] truncate">
                  12-Level Business Details &amp; Member IDs Summary (Levels 1–12)
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'ALL', label: `All (${downlineNodes.length})` },
                    {
                      id: 'STRONGER_LEG',
                      label: `Strong (${downlineNodes.filter((n) => n.legType === 'STRONGER_LEG').length})`,
                    },
                    {
                      id: 'WEAKER_LEG',
                      label: `Weak (${downlineNodes.filter((n) => n.legType === 'WEAKER_LEG').length})`,
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setLegFilter(opt.id);
                      setSelectedLegRootUid('ALL');
                    }}
                    className={`px-2 py-0.5 rounded text-[9px] sm:text-[10px] font-bold transition-colors cursor-pointer ${
                      legFilter === opt.id && selectedLegRootUid === 'ALL'
                        ? opt.id === 'STRONGER_LEG'
                          ? 'bg-[#0ECB81] text-[#0B0E11]'
                          : 'bg-[#F0B90B] text-[#0B0E11]'
                        : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-2.5 py-1.5 sm:px-3.5 sm:py-1.5 bg-[#0B0E11]/70 flex flex-wrap items-center justify-between gap-1.5 text-[9px] sm:text-[10px] font-mono">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-[#F0B90B]/15 border border-[#F0B90B]/40 text-[#F0B90B] font-extrabold">
                  L0: {tree.rootUid}
                </span>
                <span className="font-sans font-semibold text-[#EAECEF]">{tree.rootName}</span>
                <span className="text-[#848E9C]">
                  Self: <strong className="text-[#EAECEF]">{tree.rootSelfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT</strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[#848E9C]">
                <span>
                  L1: <strong className="text-[#0ECB81]">{tree.directReferralsCount}</strong>
                </span>
                <span>
                  IDs: <strong className="text-[#EAECEF]">{downlineNodes.length}</strong>
                </span>
                <span>
                  12-Lvl: <strong className="text-[#0ECB81]">{tree.totalTeamVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT</strong>
                </span>
              </div>
            </div>
          </section>
        </>
      )}

      {section === 'tree' && (
      <div className="bg-[#181A20] border border-[#2B3139] rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {navCtx && (
            <button
              type="button"
              onClick={navCtx.goBack}
              disabled={!navCtx.canGoBack}
              className={`h-7 px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors shrink-0 ${
                navCtx.canGoBack
                  ? 'bg-[#0B0E11] border-[#2B3139] hover:border-[#F0B90B] hover:text-[#F0B90B] text-[#EAECEF] cursor-pointer'
                  : 'bg-[#0B0E11]/40 border-[#2B3139]/60 text-[#474D57] cursor-not-allowed'
              }`}
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Back</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <Network className="w-4 h-4 sm:w-5 sm:h-5 text-[#F0B90B] shrink-0" />
            <div className="min-w-0">
              <h1 className="text-xs sm:text-base font-bold sm:font-extrabold text-[#EAECEF] leading-tight">
                {isMainAdminRoot
                  ? 'Genealogy — Main / First Admin ID & Complete 12-Level Tree'
                  : 'Genealogy — Your ID & 12-Level Downline Tree'}
              </h1>
              <p className="hidden sm:block text-[11px] text-[#848E9C] leading-tight">
                {isMainAdminRoot
                  ? `Main / First Admin ID (${tree.rootUid}) sits at the top — all member panels and their referral branches grow downward across 12 levels.`
                  : `Showing your Member ID (${tree.rootUid}) and your downline referral tree across Levels 1–12.`}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="px-2 py-1 rounded-lg bg-[#0B0E11] border border-[#F0B90B]/40 text-[10px] sm:text-xs font-mono">
            <span className="text-[#848E9C] mr-1">
              {isMainAdminRoot ? 'Admin ID:' : 'Your ID:'}
            </span>
            <span className="font-bold text-[#F0B90B]">{tree.rootUid}</span>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="h-7 px-2.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[10px] sm:text-xs font-semibold text-[#EAECEF] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>
      )}

      {/* REFERRAL LEDGER FRONT PAGE: HIGHLIGHTED COMPLETE INFORMATION TABLE AT TOP, TWO SMALLER LEDGER BOXES BELOW */}
      {section === 'ledger' && (
        <>
          {/* TOP HIGHLIGHTED SECTION: COMPLETE INFORMATION TABLE */}
          <section className="bg-gradient-to-b from-[#1E232B] via-[#181A20] to-[#14171C] border-2 border-[#F0B90B]/65 rounded-2xl overflow-hidden shadow-[0_10px_30px_rgba(240,185,11,0.12)]">
            <div className="px-3.5 py-2.5 sm:px-5 sm:py-3.5 bg-[#F0B90B]/10 border-b border-[#F0B90B]/30 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                {navCtx && (
                  <button
                    type="button"
                    onClick={navCtx.goBack}
                    disabled={!navCtx.canGoBack}
                    className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 transition-colors shrink-0 ${
                      navCtx.canGoBack
                        ? 'bg-[#0B0E11] border-[#2B3139] hover:border-[#F0B90B] hover:text-[#F0B90B] text-[#EAECEF] cursor-pointer'
                        : 'bg-[#0B0E11]/40 border-[#2B3139]/60 text-[#474D57] cursor-not-allowed'
                    }`}
                  >
                    <ArrowLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span>Back</span>
                  </button>
                )}
                <Network className="w-4 h-4 sm:w-5 sm:h-5 text-[#F0B90B] shrink-0" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-sm sm:text-base font-extrabold text-[#EAECEF]">
                      Complete Information — Referral &amp; Downline Ledger
                    </h1>
                    <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-[#0ECB81] text-[10px] font-bold uppercase tracking-wider">
                      Levels 1–12
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[11px] sm:text-xs font-mono">
                <span className="px-2.5 py-1 rounded-lg bg-[#0B0E11] border border-[#0ECB81]/40 text-[#0ECB81] font-bold">
                  Showing {filteredDirectoryNodes.length} of {downlineNodes.length}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[11px] sm:text-xs">
                <thead className="bg-[#0B0E11] text-[#F0B90B] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-3 py-2.5 sm:px-4 sm:py-3 font-bold">Level</th>
                    <th className="text-left px-3 py-2.5 sm:px-4 sm:py-3 font-bold">Downline Member ID &amp; Name</th>
                    <th className="text-left px-3 py-2.5 sm:px-4 sm:py-3 font-bold">Referred By (Your ID / Downline)</th>
                    <th className="text-left px-3 py-2.5 sm:px-4 sm:py-3 font-bold">Leg Placement</th>
                    <th className="text-right px-3 py-2.5 sm:px-4 sm:py-3 font-bold">Self Business</th>
                    <th className="text-right px-3 py-2.5 sm:px-4 sm:py-3 font-bold">Downline Business</th>
                    <th className="text-center px-2.5 py-2.5 sm:px-3 sm:py-3 font-bold">Under Them</th>
                    <th className="text-right px-3 py-2.5 sm:px-4 sm:py-3 font-bold">Joined Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
                  {filteredDirectoryNodes.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center font-sans text-[#848E9C]">
                        No downline members found for the selected level/leg filter.
                      </td>
                    </tr>
                  ) : (
                    filteredDirectoryNodes.map((node) => {
                      const isStrong = node.legType === 'STRONGER_LEG';
                      const isDirectChild = node.sponsorUid === tree.rootUid;
                      const referrerAllowed = allowedSelfAndDownlineUids.has(node.sponsorUid);
                      return (
                        <tr key={`${node.level}-${node.userId}`} className="hover:bg-[#2B3139]/30">
                          <td className="px-3 py-2.5 sm:px-4 sm:py-3 font-bold text-[#F0B90B] whitespace-nowrap">
                            Level {node.level}
                          </td>
                          <td className="px-3 py-2.5 sm:px-4 sm:py-3 font-sans">
                            <div className="font-mono font-bold text-[#0ECB81]">{node.uid}</div>
                            <div className="font-semibold text-[#EAECEF]">{node.fullName}</div>
                          </td>
                          <td className="px-3 py-2.5 sm:px-4 sm:py-3 font-sans">
                            {isDirectChild ? (
                              <>
                                <div className="text-[#EAECEF] font-semibold">Your Account (L0)</div>
                                <div className="text-[10px] sm:text-[11px] font-mono text-[#F0B90B]">
                                  Your ID: {tree.rootUid}
                                </div>
                              </>
                            ) : referrerAllowed ? (
                              <>
                                <div className="text-[#EAECEF]">{node.sponsorName}</div>
                                <div className="text-[10px] sm:text-[11px] font-mono text-[#F0B90B]">
                                  Downline ID: {node.sponsorUid}
                                </div>
                              </>
                            ) : (
                              <div className="text-[#848E9C]">Downline Branch</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 sm:px-4 sm:py-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                isStrong
                                  ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                                  : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                              }`}
                            >
                              {isStrong
                                ? `Stronger (#${node.legRankIndex})`
                                : `Weaker (#${node.legRankIndex})`}
                            </span>
                            <div className="text-[10px] text-[#848E9C] mt-0.5">
                              Branch: {node.legRootUid}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 sm:px-4 sm:py-3 text-right font-bold text-[#0ECB81] whitespace-nowrap">
                            {node.selfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                          </td>
                          <td className="px-3 py-2.5 sm:px-4 sm:py-3 text-right font-bold text-[#EAECEF] whitespace-nowrap">
                            {node.subtreeVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                          </td>
                          <td className="px-2.5 py-2.5 sm:px-3 sm:py-3 text-center font-bold text-[#F0B90B]">
                            {node.directReferralsCount} Direct / {node.subtreeTeamCount} Team
                          </td>
                          <td className="px-3 py-2.5 sm:px-4 sm:py-3 text-right text-[#848E9C] whitespace-nowrap">
                            {formatDateTime(node.joinedAt)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* FIRST SMALLER BOX: WHO REFERRED WHOM — 12-LEVEL MEMBER & BUSINESS LEDGER */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Network className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F0B90B] shrink-0" />
              <h2 className="text-[11px] sm:text-xs font-bold text-[#EAECEF] truncate">
                Who Referred Whom — 12-Level Member &amp; Business Ledger
              </h2>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="px-2 py-1 rounded-lg bg-[#0B0E11] border border-[#F0B90B]/40 text-[10px] sm:text-[11px] font-mono">
                <span className="text-[#848E9C] mr-1">
                  {isMainAdminRoot ? 'Admin ID:' : 'Your ID:'}
                </span>
                <span className="font-bold text-[#F0B90B]">{tree.rootUid}</span>
              </div>
              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading}
                  className="h-7 px-2.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[10px] sm:text-[11px] font-semibold text-[#EAECEF] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              )}
            </div>
          </div>

          {/* SECOND SMALLER BOX: WHO REFERRED WHOM — 12-LEVEL DOWNLINE MEMBER & BUSINESS LEDGER */}
          <section className="bg-[#181A20] border border-[#2B3139] rounded-xl overflow-hidden">
            <div className="px-3 py-2 sm:px-4 sm:py-2.5 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] sm:text-xs font-bold text-[#EAECEF]">
                Who Referred Whom — 12-Level Downline Member &amp; Business Ledger
              </h2>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Filter ledger by level"
                  value={selectedLevel === 'ALL' ? 'ALL' : String(selectedLevel)}
                  onChange={(e) =>
                    setSelectedLevel(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                  }
                  className="h-7 px-2 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-[10px] sm:text-[11px] font-mono text-[#EAECEF] outline-none"
                >
                  <option value="ALL">All 12 Levels</option>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((lvl) => (
                    <option key={lvl} value={String(lvl)}>
                      Level {lvl}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1">
                  <div className="flex items-center p-0.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setSearchMode('uid');
                        setSearchQuery('');
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        searchMode === 'uid' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                      }`}
                    >
                      UID
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchMode('name');
                        setSearchQuery('');
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        searchMode === 'name' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                      }`}
                    >
                      Name
                    </button>
                  </div>
                  {searchMode === 'uid' ? (
                    <UidInput
                      emitPrefix={false}
                      value={searchQuery}
                      onChange={setSearchQuery}
                      placeholder="71210731"
                      className="h-7 w-32 sm:w-36"
                      prefixClassName="!px-2 !text-[11px]"
                      inputClassName="!px-2 !text-[11px]"
                    />
                  ) : (
                    <div className="relative">
                      <Search className="w-3 h-3 text-[#848E9C] absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search member name..."
                        className="h-7 pl-6 pr-2.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-[10px] sm:text-[11px] text-[#EAECEF] outline-none w-32 sm:w-36"
                      />
                    </div>
                  )}
                </div>

                {selectedLevel !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedLevel('ALL')}
                    className="h-7 px-2 rounded-lg bg-[#2B3139] text-[10px] font-bold text-[#F0B90B] cursor-pointer"
                  >
                    Show All
                  </button>
                )}
              </div>
            </div>

            <div className="px-3 py-2 sm:px-4 sm:py-2 bg-[#0B0E11]/70 flex flex-wrap items-center justify-between gap-2 text-[10px] sm:text-[11px] font-mono">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 border border-[#F0B90B]/40 text-[#F0B90B] font-extrabold">
                  L0 · YOUR ID: {tree.rootUid}
                </span>
                <span className="font-sans font-semibold text-[#EAECEF]">{tree.rootName}</span>
                <span className="text-[#848E9C]">
                  Self Business:{' '}
                  <strong className="text-[#EAECEF]">
                    {tree.rootSelfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                  </strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-[#848E9C]">
                <span>
                  Direct (L1): <strong className="text-[#0ECB81]">{tree.directReferralsCount}</strong>
                </span>
                <span>
                  Downline IDs (L1–L12): <strong className="text-[#EAECEF]">{downlineNodes.length}</strong>
                </span>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Key Metrics Strip: Level 1 Who, Level 2 Count, Level 3 Count, Strong vs Weaker */}
      {section === 'tree' && (
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
        <div className="col-span-2 sm:col-span-1 bg-[#181A20] border border-[#F0B90B]/40 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#F0B90B]">
            1st Level (Direct)
          </div>
          <div className="text-base sm:text-xl font-extrabold font-mono text-[#EAECEF] mt-0.5 sm:mt-1">
            {level1Nodes.length} Member{level1Nodes.length === 1 ? '' : 's'}
          </div>
          <div className="text-[10px] sm:text-[11px] text-[#848E9C] mt-0.5 truncate">
            {level1Nodes.length > 0
              ? level1Nodes.map((n) => `${n.fullName} (${n.uid})`).join(', ')
              : 'No 1st-level referrals yet'}
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#848E9C]">
            2nd Level Count
          </div>
          <div className="text-base sm:text-xl font-extrabold font-mono text-[#0ECB81] mt-0.5 sm:mt-1">
            {level2Nodes.length} Member{level2Nodes.length === 1 ? '' : 's'}
          </div>
          <div className="text-[10px] sm:text-[11px] font-mono text-[#848E9C] mt-0.5 truncate">
            Biz: {level2Nodes.reduce((s, n) => s + n.selfInvestmentUsdt, 0).toLocaleString()} USDT
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#848E9C]">
            3rd Level Count
          </div>
          <div className="text-base sm:text-xl font-extrabold font-mono text-[#0ECB81] mt-0.5 sm:mt-1">
            {level3Nodes.length} Member{level3Nodes.length === 1 ? '' : 's'}
          </div>
          <div className="text-[10px] sm:text-[11px] font-mono text-[#848E9C] mt-0.5 truncate">
            Biz: {level3Nodes.reduce((s, n) => s + n.selfInvestmentUsdt, 0).toLocaleString()} USDT
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#0ECB81]/40 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#0ECB81] flex items-center gap-1">
            <TrendingUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            Stronger Leg
          </div>
          <div className="text-sm sm:text-lg font-extrabold font-mono text-[#0ECB81] mt-0.5 sm:mt-1 truncate">
            {tree.strongLegVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
          </div>
          <div className="text-[10px] sm:text-[11px] text-[#848E9C] mt-0.5 truncate">
            {strongerLeg ? `${strongerLeg.legRootName} (${strongerLeg.legRootUid})` : '—'}
          </div>
        </div>

        <div className="bg-[#181A20] border border-[#F0B90B]/40 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#F0B90B] flex items-center gap-1">
            <TrendingDown className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            Weaker Leg{weakerLegs.length > 1 ? 's' : ''}
          </div>
          <div className="text-sm sm:text-lg font-extrabold font-mono text-[#F0B90B] mt-0.5 sm:mt-1 truncate">
            {tree.weakerLegVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
          </div>
          <div className="text-[10px] sm:text-[11px] font-mono text-[#848E9C] mt-0.5 truncate">
            12-Lvl: {tree.totalTeamVolumeUsdt.toLocaleString()} USDT ({tree.totalTeamMembers})
          </div>
        </div>
      </div>
      )}

      {/* INTERACTIVE ZOOMABLE COMPLETE GENEALOGY CANVAS */}
      {section === 'tree' && (
      <section className="bg-[#181A20] border border-[#2B3139] rounded-xl sm:rounded-2xl p-2.5 sm:p-4 space-y-2.5 sm:space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {(
              [
                { id: 'ALL', label: `All Legs (${tree.totalTeamMembers})` },
                {
                  id: 'STRONGER_LEG',
                  label: `Stronger Leg (${tree.nodes.filter((n) => n.legType === 'STRONGER_LEG').length})`,
                },
                {
                  id: 'WEAKER_LEG',
                  label: `Weaker Leg (${tree.nodes.filter((n) => n.legType === 'WEAKER_LEG').length})`,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setLegFilter(opt.id);
                  setSelectedLegRootUid('ALL');
                }}
                className={`px-2 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition-colors cursor-pointer ${
                  legFilter === opt.id && selectedLegRootUid === 'ALL'
                    ? opt.id === 'STRONGER_LEG'
                      ? 'bg-[#0ECB81] text-[#0B0E11]'
                      : 'bg-[#F0B90B] text-[#0B0E11]'
                    : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] hover:border-[#F0B90B]'
                }`}
              >
                {opt.label}
              </button>
            ))}

            <div className="flex items-center gap-1">
              <div className="flex items-center p-0.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('uid');
                    setSearchQuery('');
                  }}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    searchMode === 'uid' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                  }`}
                >
                  UID
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('name');
                    setSearchQuery('');
                  }}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    searchMode === 'name' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C]'
                  }`}
                >
                  Name
                </button>
              </div>
              {searchMode === 'uid' ? (
                <UidInput
                  emitPrefix={false}
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder="71210731"
                  className="h-7 sm:h-8 w-36 sm:w-44"
                  prefixClassName="!px-2 !text-[11px]"
                  inputClassName="!px-2 !text-xs"
                />
              ) : (
                <div className="relative">
                  <Search className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#848E9C] absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search member name..."
                    className="h-7 sm:h-8 pl-6 sm:pl-8 pr-2.5 sm:pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-[10px] sm:text-xs text-[#EAECEF] outline-none w-36 sm:w-44"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={zoom <= 0.15}
              title="Zoom Out (or scroll down with mouse wheel)"
              aria-label="Zoom out genealogy"
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] disabled:opacity-40 text-[10px] sm:text-xs font-bold text-[#EAECEF] inline-flex items-center gap-1 cursor-pointer"
            >
              <ZoomOut className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#F0B90B]" />
              <span className="hidden sm:inline">Zoom Out</span>
            </button>

            <input
              type="range"
              min={15}
              max={200}
              step={5}
              value={Math.round(zoom * 100)}
              onChange={(e) => setZoom(Number(e.target.value) / 100)}
              aria-label="Genealogy zoom percentage"
              className="w-16 sm:w-24 accent-[#F0B90B] cursor-pointer"
            />

            <span className="min-w-[38px] sm:min-w-[44px] text-center font-mono text-[10px] sm:text-xs font-bold text-[#F0B90B]">
              {Math.round(zoom * 100)}%
            </span>

            <button
              type="button"
              onClick={handleZoomIn}
              disabled={zoom >= 2.0}
              title="Zoom In (or scroll up with mouse wheel)"
              aria-label="Zoom in genealogy"
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#0ECB81] disabled:opacity-40 text-[10px] sm:text-xs font-bold text-[#EAECEF] inline-flex items-center gap-1 cursor-pointer"
            >
              <ZoomIn className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#0ECB81]" />
              <span className="hidden sm:inline">Zoom In</span>
            </button>

            <button
              type="button"
              onClick={handleFitView}
              title="Fit entire 12-level downline in a single view"
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg bg-[#F0B90B]/15 border border-[#F0B90B]/40 hover:bg-[#F0B90B]/25 text-[10px] sm:text-xs font-bold text-[#F0B90B] inline-flex items-center gap-1 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>Fit All</span>
            </button>

            <button
              type="button"
              onClick={handleResetZoom}
              title="Reset zoom to 100%"
              className="h-7 sm:h-8 px-2 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#EAECEF] text-[10px] sm:text-xs font-semibold text-[#848E9C] hover:text-[#EAECEF] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>100%</span>
            </button>

            <button
              type="button"
              onClick={expandAll}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#0ECB81] text-[10px] sm:text-[11px] font-semibold text-[#EAECEF] cursor-pointer"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[10px] sm:text-[11px] font-semibold text-[#EAECEF] cursor-pointer"
            >
              Collapse All
            </button>
          </div>
        </div>

        <div className="hidden sm:flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#848E9C]">
          <span>Use mouse scroller wheel anywhere over the tree to zoom in/out.</span>
          <span>Click &amp; drag canvas to pan · Hover any ID for full details</span>
        </div>

        <div
          ref={viewportRef}
          onMouseDown={startPan}
          onMouseMove={onPanMove}
          onMouseUp={endPan}
          onMouseLeave={() => {
            endPan();
            setHoveredPopup(null);
          }}
          onScroll={() => setHoveredPopup(null)}
          className="overflow-auto rounded-xl bg-[#0B0E11] border border-[#2B3139] min-h-[300px] sm:min-h-[420px] max-h-[65vh] sm:max-h-[72vh] p-2.5 sm:p-4 cursor-grab active:cursor-grabbing select-none"
        >
          <div className="min-w-full flex justify-center">
            <div
              style={{
                width: `${scaledWidth}px`,
                height: `${scaledHeight}px`,
                position: 'relative',
                flexShrink: 0,
              }}
            >
              <div
                ref={treeContentRef}
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top left',
                  width: 'max-content',
                }}
                className="flex flex-col items-center py-4 px-6"
              >
              <div
                onMouseEnter={(e) => openRootPopup(e.currentTarget)}
                onMouseLeave={() => setHoveredPopup(null)}
                className="w-[152px] rounded-lg bg-[#181A20] border-2 border-[#F0B90B] px-2.5 py-2 shadow-md text-center cursor-pointer"
              >
                <div className="inline-block px-1.5 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[9px] font-mono font-extrabold leading-none">
                  {isMainAdminRoot ? 'MAIN · ADMIN ID' : 'L0 · YOUR ID'}
                </div>
                <div className="mt-1 text-xs font-mono font-extrabold text-[#F0B90B] truncate">
                  {tree.rootUid}
                </div>
              </div>

              {visibleRootChildren.length === 0 ? (
                <div className="mt-8 rounded-xl border border-dashed border-[#2B3139] px-6 py-8 text-center text-xs text-[#848E9C] max-w-md">
                  No downline placements match the current filter. Share your Member ID ({tree.rootUid}) to grow your 12-level genealogy.
                </div>
              ) : (
                <div className="flex flex-col items-center">
                  <div className="w-px h-4 bg-[#F0B90B]/60" />
                  <div className="flex items-start justify-center">
                    {visibleRootChildren.map((child, idx) =>
                      renderOrgNode(child, idx, visibleRootChildren.length)
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      </section>
      )}

      {/* Level Business table and compact summary boxes are rendered at the top when section === 'levels' */}

      {/* Ledger section is rendered at the top when section === 'ledger' */}

      {/* Instant Hover Popup Notification for Hovered Tree ID */}
      {hoveredPopup && (() => {
        const popupWidth = 288;
        const estimatedHeight = 252;
        const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
        const centerX = hoveredPopup.anchorRect.left + hoveredPopup.anchorRect.width / 2;
        const left = Math.max(12, Math.min(winW - popupWidth - 12, centerX - popupWidth / 2));
        const showAbove = hoveredPopup.anchorRect.bottom + estimatedHeight + 16 > winH;
        const top = showAbove
          ? Math.max(12, hoveredPopup.anchorRect.top - estimatedHeight - 10)
          : hoveredPopup.anchorRect.bottom + 10;

        return (
          <div
            role="tooltip"
            style={{ left: `${left}px`, top: `${top}px`, width: `${popupWidth}px` }}
            className="fixed z-50 pointer-events-none rounded-xl bg-[#1E2329] border border-[#F0B90B]/70 shadow-2xl p-3.5 text-xs text-[#EAECEF]"
          >
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#2B3139]">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#848E9C]">
                  {hoveredPopup.levelLabel}
                </div>
                <div className="font-bold text-sm text-[#EAECEF] truncate">
                  {hoveredPopup.fullName}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 border border-[#F0B90B]/40 font-mono text-[11px] font-extrabold text-[#F0B90B] shrink-0">
                {hoveredPopup.uid}
              </span>
            </div>

            <div className="space-y-1.5 font-mono tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-[#848E9C]">ID</span>
                <span className="font-bold text-[#F0B90B]">{hoveredPopup.uid}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-[#848E9C]">Stronger Leg Business</span>
                <span className="font-bold text-[#0ECB81]">
                  {hoveredPopup.strongerLegBusinessUsdt.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  USDT
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-[#848E9C]">Weaker Leg Business</span>
                <span className="font-bold text-[#F0B90B]">
                  {hoveredPopup.weakerLegBusinessUsdt.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  USDT
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-[#848E9C]">Self Business</span>
                <span className="font-bold text-[#EAECEF]">
                  {hoveredPopup.selfBusinessUsdt.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  USDT
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-[#848E9C]">Registration Date</span>
                <span className="text-[#EAECEF] text-[11px]">
                  {hoveredPopup.registrationDate
                    ? formatDateTime(hoveredPopup.registrationDate)
                    : '—'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-sans text-[#848E9C]">People Referred</span>
                <span className="font-bold text-[#0ECB81]">
                  {hoveredPopup.referredCount} Direct
                  {hoveredPopup.teamCount > hoveredPopup.referredCount
                    ? ` (${hoveredPopup.teamCount} Team)`
                    : ''}
                </span>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
