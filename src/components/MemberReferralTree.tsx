import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  GitBranch,
  Layers,
  Network,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type {
  MemberReferralTreeNode,
  MemberReferralTreeSnapshot,
} from '../types/trading';
import { formatDateTime } from '../utils/format';

interface MemberReferralTreePanelProps {
  tree: MemberReferralTreeSnapshot | null;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
}

type LegFilter = 'ALL' | 'STRONGER_LEG' | 'WEAKER_LEG';
type TreeDisplayMode = 'tree' | 'levels';

export const MemberReferralTreePanel: React.FC<MemberReferralTreePanelProps> = ({
  tree,
  loading = false,
  error = null,
  onRefresh,
}) => {
  const [legFilter, setLegFilter] = useState<LegFilter>('ALL');
  const [selectedLegRootUid, setSelectedLegRootUid] = useState<string>('ALL');
  const [selectedLevel, setSelectedLevel] = useState<number | 'ALL'>('ALL');
  const [displayMode, setDisplayMode] = useState<TreeDisplayMode>('tree');
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  const childrenByParent = useMemo(() => {
    const map = new Map<string, MemberReferralTreeNode[]>();
    if (!tree) return map;
    for (const node of tree.nodes) {
      const arr = map.get(node.sponsorUserId) || [];
      arr.push(node);
      map.set(node.sponsorUserId, arr);
    }
    return map;
  }, [tree]);

  const filteredNodes = useMemo(() => {
    if (!tree) return [];
    return tree.nodes.filter((node) => {
      if (legFilter !== 'ALL' && node.legType !== legFilter) return false;
      if (selectedLegRootUid !== 'ALL' && node.legRootUid !== selectedLegRootUid) return false;
      if (selectedLevel !== 'ALL' && node.level !== selectedLevel) return false;
      return true;
    });
  }, [tree, legFilter, selectedLegRootUid, selectedLevel]);

  const visibleRootChildren = useMemo(() => {
    if (!tree) return [];
    const direct = childrenByParent.get(tree.rootUserId) || [];
    return direct.filter((node) => {
      if (legFilter !== 'ALL' && node.legType !== legFilter) return false;
      if (selectedLegRootUid !== 'ALL' && node.legRootUid !== selectedLegRootUid) return false;
      return true;
    });
  }, [tree, childrenByParent, legFilter, selectedLegRootUid]);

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

  if (loading && !tree) {
    return (
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-8 text-center text-sm text-[#848E9C]">
        Loading your 12-Level Referral Tree &amp; Stronger / Weaker Leg structure...
      </div>
    );
  }

  if (error && !tree) {
    return (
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
    );
  }

  if (!tree) {
    return null;
  }

  const strongerLeg = tree.legs.find((l) => l.legType === 'STRONGER_LEG');
  const weakerLegs = tree.legs.filter((l) => l.legType === 'WEAKER_LEG');
  const legVolumeGap = Math.max(
    0,
    Number((tree.strongLegVolumeUsdt - tree.weakerLegVolumeUsdt).toFixed(2))
  );

  const renderTreeBranch = (node: MemberReferralTreeNode, depth = 0): React.ReactNode => {
    const kids = (childrenByParent.get(node.userId) || []).filter((child) => {
      if (legFilter !== 'ALL' && child.legType !== legFilter) return false;
      if (selectedLegRootUid !== 'ALL' && child.legRootUid !== selectedLegRootUid) return false;
      return true;
    });
    const hasKids = kids.length > 0;
    const isCollapsed = Boolean(collapsedIds[node.userId]);
    const isStronger = node.legType === 'STRONGER_LEG';

    return (
      <div key={node.userId} className={depth > 0 ? 'ml-4 sm:ml-7 pl-3 sm:pl-4 border-l border-[#2B3139]' : ''}>
        <div
          className={`mt-2.5 rounded-xl border p-3.5 transition-colors ${
            isStronger
              ? 'bg-[#0B0E11] border-[#0ECB81]/35 hover:border-[#0ECB81]'
              : 'bg-[#0B0E11] border-[#F0B90B]/35 hover:border-[#F0B90B]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {hasKids ? (
                <button
                  type="button"
                  onClick={() => toggleCollapse(node.userId)}
                  className="w-7 h-7 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] flex items-center justify-center text-[#EAECEF] shrink-0"
                  aria-label={isCollapsed ? `Expand ${node.fullName}` : `Collapse ${node.fullName}`}
                >
                  {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              ) : (
                <span className="w-7 h-7 rounded-lg bg-[#181A20] border border-[#2B3139] flex items-center justify-center text-[#848E9C] shrink-0">
                  <GitBranch className="w-3.5 h-3.5" />
                </span>
              )}

              <span className="px-2 py-0.5 rounded bg-[#2B3139] text-[#F0B90B] font-mono text-[11px] font-extrabold shrink-0">
                Level {node.level}
              </span>

              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold shrink-0 ${
                  isStronger
                    ? 'bg-[#0ECB81]/15 text-[#0ECB81] border border-[#0ECB81]/30'
                    : 'bg-[#F0B90B]/15 text-[#F0B90B] border border-[#F0B90B]/30'
                }`}
              >
                {isStronger ? `STRONGER / HIGHER LEG (#${node.legRankIndex})` : `WEAKER LEG (#${node.legRankIndex})`}
              </span>

              <div className="min-w-0">
                <div className="text-sm font-bold text-[#EAECEF] truncate">{node.fullName}</div>
                <div className="text-[11px] font-mono text-[#848E9C] truncate">
                  UID: <span className="text-[#EAECEF]">{node.uid}</span> · Under Sponsor:{' '}
                  <span className="text-[#F0B90B]">{node.sponsorUid}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
              <div className="text-right">
                <div className="text-[10px] font-sans text-[#848E9C]">Self Invest</div>
                <div className="font-bold text-[#0ECB81]">
                  {node.selfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-sans text-[#848E9C]">Subtree Volume</div>
                <div className="font-bold text-[#EAECEF]">
                  {node.subtreeVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-sans text-[#848E9C]">Direct Refs</div>
                <div className="font-bold text-[#F0B90B]">{node.directReferralsCount}</div>
              </div>
              <div className="text-right hidden sm:block">
                <div className="text-[10px] font-sans text-[#848E9C]">KYC / Joined</div>
                <div className="text-[11px] text-[#EAECEF]">
                  {node.kycStatus} · {node.joinedAt.slice(0, 10)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {hasKids && !isCollapsed && (
          <div className="space-y-1">
            {kids.map((child) => renderTreeBranch(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Root & Stronger/Higher vs Weaker Leg Comparison Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Root Member Summary */}
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#F0B90B]">
              Root Member (You · Level 0)
            </span>
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="p-1.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[#848E9C] hover:text-[#EAECEF]"
                title="Refresh referral tree"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
          <div className="text-lg font-extrabold text-[#EAECEF]">{tree.rootName}</div>
          <div className="text-xs font-mono text-[#0ECB81]">UID: {tree.rootUid}</div>
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#2B3139] text-xs font-mono tabular-nums">
            <div>
              <div className="text-[10px] font-sans text-[#848E9C]">Self Invest</div>
              <div className="font-bold text-[#EAECEF]">{tree.rootSelfInvestmentUsdt.toLocaleString()} USDT</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-[#848E9C]">Direct Refs</div>
              <div className="font-bold text-[#F0B90B]">{tree.directReferralsCount}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-[#848E9C]">12-Lvl Team</div>
              <div className="font-bold text-[#0ECB81]">{tree.totalTeamMembers}</div>
            </div>
          </div>
        </div>

        {/* Stronger / Higher Leg Card */}
        <div className="bg-[#181A20] border border-[#0ECB81]/45 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#0ECB81] inline-flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              Stronger / Higher Leg
            </span>
            <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-mono font-bold">
              LEG #1
            </span>
          </div>
          <div className="text-xl font-mono font-extrabold text-[#0ECB81]">
            {tree.strongLegVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
          </div>
          <div className="text-xs text-[#EAECEF]">
            {strongerLeg ? (
              <>
                Leader: <strong className="font-semibold">{strongerLeg.legRootName}</strong>{' '}
                <span className="font-mono text-[#0ECB81]">({strongerLeg.legRootUid})</span>
              </>
            ) : (
              <span className="text-[#848E9C]">No direct referral branch yet</span>
            )}
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[#2B3139] text-[11px] font-mono text-[#848E9C]">
            <span>Members: {strongerLeg?.totalLegMembers ?? 0}</span>
            <span>Depth: Level {strongerLeg?.maxDepthLevel ?? 0}</span>
            <span>Plan Strong: ${tree.configuredStrongLegVolumeUsdt.toLocaleString()}</span>
          </div>
        </div>

        {/* Weaker Leg Card */}
        <div className="bg-[#181A20] border border-[#F0B90B]/45 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#F0B90B] inline-flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5" />
              Weaker Leg{weakerLegs.length > 1 ? `s (${weakerLegs.length})` : ''}
            </span>
            <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-mono font-bold">
              MATCH TARGET
            </span>
          </div>
          <div className="text-xl font-mono font-extrabold text-[#F0B90B]">
            {tree.weakerLegVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
          </div>
          <div className="text-xs text-[#EAECEF]">
            {weakerLegs.length > 0 ? (
              <>
                Lead Weaker: <strong>{weakerLegs[0].legRootName}</strong>{' '}
                <span className="font-mono text-[#F0B90B]">({weakerLegs[0].legRootUid})</span>
              </>
            ) : (
              <span className="text-[#848E9C]">Refer a 2nd partner to activate Weaker Leg</span>
            )}
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[#2B3139] text-[11px] font-mono text-[#848E9C]">
            <span>Gap to Higher: {legVolumeGap.toLocaleString()} USDT</span>
            <span>Plan Weak: ${tree.configuredWeakerLegVolumeUsdt.toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* Individual Leg Placement Cards (Identify Stronger vs Weaker Leg per Direct Referral) */}
      {tree.legs.length > 0 && (
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-[#EAECEF] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#F0B90B]" />
              <span>Direct Placement Legs — Stronger / Higher Leg vs. Weaker Leg Identification</span>
            </div>
            <span className="text-[11px] font-mono text-[#848E9C]">
              Click any leg card to filter the tree to that branch
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {tree.legs.map((leg) => {
              const isStrong = leg.legType === 'STRONGER_LEG';
              const isSelected = selectedLegRootUid === leg.legRootUid;
              return (
                <button
                  key={leg.legRootUserId}
                  type="button"
                  onClick={() =>
                    setSelectedLegRootUid((prev) =>
                      prev === leg.legRootUid ? 'ALL' : leg.legRootUid
                    )
                  }
                  className={`text-left rounded-xl p-3.5 border transition-colors ${
                    isSelected
                      ? 'bg-[#2B3139]/60 border-[#EAECEF]'
                      : isStrong
                      ? 'bg-[#0B0E11] border-[#0ECB81]/40 hover:border-[#0ECB81]'
                      : 'bg-[#0B0E11] border-[#F0B90B]/40 hover:border-[#F0B90B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold ${
                        isStrong
                          ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                          : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                      }`}
                    >
                      {isStrong ? `HIGHER / STRONGER LEG (#${leg.legRankIndex})` : `WEAKER LEG (#${leg.legRankIndex})`}
                    </span>
                    <span className="text-[11px] font-mono text-[#848E9C]">
                      Depth L1–L{leg.maxDepthLevel}
                    </span>
                  </div>
                  <div className="font-bold text-sm text-[#EAECEF] mt-2">{leg.legRootName}</div>
                  <div className="text-[11px] font-mono text-[#848E9C]">
                    UID: <span className="text-[#EAECEF]">{leg.legRootUid}</span> · {leg.totalLegMembers} Team Member(s)
                  </div>
                  <div className="mt-2 pt-2 border-t border-[#2B3139] flex items-center justify-between text-xs font-mono">
                    <span className="text-[#848E9C]">Leg Total Volume:</span>
                    <span className={`font-extrabold ${isStrong ? 'text-[#0ECB81]' : 'text-[#F0B90B]'}`}>
                      {leg.totalLegVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter & View Mode Toolbar */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Stronger vs Weaker Leg Quick Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'ALL', label: `All Legs (${tree.totalTeamMembers})` },
                {
                  id: 'STRONGER_LEG',
                  label: `Stronger / Higher Leg (${tree.nodes.filter((n) => n.legType === 'STRONGER_LEG').length})`,
                },
                {
                  id: 'WEAKER_LEG',
                  label: `Weaker Leg(s) (${tree.nodes.filter((n) => n.legType === 'WEAKER_LEG').length})`,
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
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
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

          {/* Display Mode Toggle: Hierarchy Tree vs Level 1-12 Table */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDisplayMode('tree')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                displayMode === 'tree'
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C]'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>Hierarchy Tree View</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('levels')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                displayMode === 'levels'
                  ? 'bg-[#F0B90B] text-[#0B0E11]'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Level 1–12 Table</span>
            </button>

            {displayMode === 'tree' && tree.nodes.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={expandAll}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#0ECB81] text-[11px] font-semibold text-[#EAECEF]"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[11px] font-semibold text-[#EAECEF]"
                >
                  Collapse All
                </button>
              </>
            )}
          </div>
        </div>

        {/* 12-Level Breakdown Pills (Level 1 through Level 12) */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#2B3139]">
          <button
            type="button"
            onClick={() => {
              setSelectedLevel('ALL');
              setDisplayMode('levels');
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors ${
              selectedLevel === 'ALL' && displayMode === 'levels'
                ? 'bg-[#F0B90B] text-[#0B0E11]'
                : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF]'
            }`}
          >
            All L1–L12 ({tree.totalTeamMembers})
          </button>
          {tree.levelCounts.map((lc) => (
            <button
              key={lc.level}
              type="button"
              onClick={() => {
                setSelectedLevel(lc.level);
                setDisplayMode('levels');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition-colors ${
                displayMode === 'levels' && selectedLevel === lc.level
                  ? 'bg-[#0ECB81] text-[#0B0E11] font-bold'
                  : lc.count > 0
                  ? 'bg-[#0B0E11] border border-[#0ECB81]/40 text-[#EAECEF]'
                  : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C]'
              }`}
            >
              L{lc.level}: {lc.count} ({lc.volumeUsdt.toLocaleString()} USDT)
            </button>
          ))}
        </div>

        {/* DISPLAY MODE 1: INTERACTIVE PLACEMENT TREE (ROOT -> L1 -> L2 ... -> L12) */}
        {displayMode === 'tree' && (
          <div className="pt-2">
            <div className="rounded-xl bg-[#0B0E11] border border-[#F0B90B]/50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-lg bg-[#F0B90B]/15 text-[#F0B90B] flex items-center justify-center font-bold">
                  <Users className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-sm font-extrabold text-[#EAECEF]">
                    {tree.rootName}{' '}
                    <span className="text-xs font-mono text-[#F0B90B]">(You · Root Level 0)</span>
                  </div>
                  <div className="text-xs font-mono text-[#848E9C]">
                    UID: {tree.rootUid} · Direct Placements: {tree.directReferralsCount} · Max Depth Reached: Level {tree.maxDepthReached} / 12
                  </div>
                </div>
              </div>
              <div className="text-right font-mono text-xs">
                <div className="text-[#848E9C]">Team Volume</div>
                <div className="text-sm font-extrabold text-[#0ECB81]">
                  {tree.totalTeamVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                </div>
              </div>
            </div>

            {visibleRootChildren.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-[#2B3139] p-8 text-center text-xs text-[#848E9C]">
                No referral placements found for the selected filter. Share your Referral UID ({tree.rootUid}) or promotion link to build your 12-level tree.
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                {visibleRootChildren.map((child) => renderTreeBranch(child, 0))}
              </div>
            )}
          </div>
        )}

        {/* DISPLAY MODE 2: LEVEL 1–12 PLACEMENT TABLE */}
        {displayMode === 'levels' && (
          <div className="overflow-x-auto border border-[#2B3139] rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Level</th>
                  <th className="text-left px-4 py-3 font-medium">Leg Classification</th>
                  <th className="text-left px-4 py-3 font-medium">Member Name &amp; UID</th>
                  <th className="text-left px-4 py-3 font-medium">Placed Under (Sponsor)</th>
                  <th className="text-right px-4 py-3 font-medium">Self Invested</th>
                  <th className="text-right px-4 py-3 font-medium">Subtree Volume</th>
                  <th className="text-center px-3 py-3 font-medium">Direct Refs</th>
                  <th className="text-right px-4 py-3 font-medium">Joined Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
                {filteredNodes.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center font-sans text-[#848E9C]">
                      No referral members placed at this level/leg filter yet.
                    </td>
                  </tr>
                ) : (
                  filteredNodes.map((node) => {
                    const isStrong = node.legType === 'STRONGER_LEG';
                    return (
                      <tr key={`${node.level}-${node.userId}`} className="hover:bg-[#2B3139]/25">
                        <td className="px-4 py-3 font-bold text-[#F0B90B]">Level {node.level}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              isStrong
                                ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                                : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                            }`}
                          >
                            {isStrong
                              ? `Higher / Stronger (#${node.legRankIndex})`
                              : `Weaker Leg (#${node.legRankIndex})`}
                          </span>
                          <div className="text-[10px] text-[#848E9C] mt-0.5">
                            Branch: {node.legRootName}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-sans">
                          <div className="font-bold text-[#EAECEF]">{node.fullName}</div>
                          <div className="text-[11px] font-mono text-[#0ECB81]">{node.uid}</div>
                        </td>
                        <td className="px-4 py-3 font-sans">
                          <div className="text-[#EAECEF]">{node.sponsorName}</div>
                          <div className="text-[11px] font-mono text-[#848E9C]">{node.sponsorUid}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-[#0ECB81]">
                          {node.selfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">
                          {node.subtreeVolumeUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-3 py-3 text-center font-bold text-[#F0B90B]">
                          {node.directReferralsCount}
                        </td>
                        <td className="px-4 py-3 text-right text-[#848E9C]">
                          {formatDateTime(node.joinedAt)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

interface MemberReferralTreeModalProps extends MemberReferralTreePanelProps {
  open: boolean;
  onClose: () => void;
}

export const MemberReferralTreeModal: React.FC<MemberReferralTreeModalProps> = ({
  open,
  onClose,
  ...panelProps
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Referral Tree View Levels 1 to 12"
    >
      <div
        className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl max-w-6xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#2B3139] pb-4">
          <div className="flex items-center gap-2.5">
            <Network className="w-6 h-6 text-[#F0B90B]" />
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-[#EAECEF]">
                Member Referral Tree View (Levels 1–12 &amp; Stronger vs. Weaker Legs)
              </h2>
              <p className="text-xs text-[#848E9C]">
                Inspect every direct and downline placement up to Level 12 and compare Stronger (Higher) Leg vs. Weaker Leg volumes.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#2B3139]"
            aria-label="Close Tree View"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <MemberReferralTreePanel {...panelProps} />
      </div>
    </div>
  );
};
