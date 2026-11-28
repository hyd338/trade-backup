import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Gift,
  KeyRound,
  Link2,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  TrendingUp,
  Trophy,
  Upload,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  LEVEL_COMMISSION_RULES,
  computeUnlockedLevels,
} from '../data/businessPlan';
import type {
  ApiKeyRecord,
  AppRoute,
  CoachProfile,
  InvestmentControlConfig,
  KycDetails,
  MemberReferralTreeNode,
  MemberReferralTreeSnapshot,
  NetworkTreeStats,
  RewardItem,
  TradingState,
  UserProfile,
} from '../types/trading';
import { apiFetch } from '../utils/api';
import { copyTextToClipboard } from '../utils/clipboard';
import { formatCompactUsd, formatDateTime, formatUsd } from '../utils/format';
import { QrCodeCanvas } from './QrCodeCanvas';

/* 1. INVESTMENT CONTROL */
export const InvestmentControlView: React.FC<{
  config: InvestmentControlConfig;
  onSave: (patch: Partial<InvestmentControlConfig>) => Promise<void>;
  embedded?: boolean;
}> = ({ config, onSave, embedded = false }) => {
  const [form, setForm] = useState(config);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm(config);
  }, [config]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      await onSave(form);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={embedded ? 'max-w-4xl space-y-5' : 'max-w-4xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6'}>
      <div className="flex items-center gap-2.5">
        <Sliders className="w-6 h-6 text-[#F0B90B]" />
        <div>
          <h1 className={embedded ? 'text-lg font-bold text-[#EAECEF]' : 'text-2xl font-bold text-[#EAECEF]'}>
            Investment Control
          </h1>
          <p className="text-sm text-[#848E9C]">
            Enforce hard risk guardrails across manual Spot orders and automated AI Bot executions.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
              Daily Loss Limit (USD)
            </label>
            <input
              type="number"
              min={50}
              value={form.dailyLossLimitUsd}
              onChange={(e) => setForm({ ...form, dailyLossLimitUsd: Number(e.target.value) || 0 })}
              className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-sm font-mono text-[#EAECEF] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
              Max Single Order Size (USD)
            </label>
            <input
              type="number"
              min={25}
              value={form.maxSingleOrderUsd}
              onChange={(e) => setForm({ ...form, maxSingleOrderUsd: Number(e.target.value) || 0 })}
              className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-sm font-mono text-[#EAECEF] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
              Auto Stop-Loss Threshold (%)
            </label>
            <input
              type="number"
              min={5}
              max={60}
              value={form.autoStopLossPct}
              onChange={(e) => setForm({ ...form, autoStopLossPct: Number(e.target.value) || 25 })}
              className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-sm font-mono text-[#EAECEF] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
              Auto Take-Profit Target (%)
            </label>
            <input
              type="number"
              min={2}
              max={100}
              value={form.autoTakeProfitPct}
              onChange={(e) => setForm({ ...form, autoTakeProfitPct: Number(e.target.value) || 18 })}
              className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-sm font-mono text-[#EAECEF] outline-none"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-[#2B3139]">
          <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-[#EAECEF]">Order Circuit Breaker</div>
              <div className="text-xs text-[#848E9C]">
                Automatically reject any manual or AI order exceeding Max Single Order Size.
              </div>
            </div>
            <input
              type="checkbox"
              checked={form.circuitBreakerEnabled}
              onChange={(e) => setForm({ ...form, circuitBreakerEnabled: e.target.checked })}
              className="w-5 h-5 accent-[#F0B90B]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-[#EAECEF]">Max Portfolio Exposure Cap (%)</div>
              <div className="text-xs text-[#848E9C]">
                Reserve at least {100 - form.maxPortfolioExposurePct}% in USDT liquid capital.
              </div>
            </div>
            <span className="font-mono font-bold text-sm text-[#F0B90B]">
              {form.maxPortfolioExposurePct}%
            </span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-4">
          {saved ? (
            <span className="text-xs font-semibold text-[#0ECB81] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Risk guardrails updated.
            </span>
          ) : (
            <span className="text-xs text-[#848E9C]">Changes take effect immediately on next order.</span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-sm transition-colors"
          >
            {saving ? 'Saving...' : 'Save Controls'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* 2. COACHES */
export const CoachesView: React.FC<{
  coaches: CoachProfile[];
  followedIds: string[];
  onToggleFollow: (coachId: string) => Promise<void>;
}> = ({ coaches, followedIds, onToggleFollow }) => {
  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#EAECEF]">Trading Coaches & Copy Mentors</h1>
        <p className="text-sm text-[#848E9C] mt-0.5">
          Follow verified quantitative traders and mirror their multi-pair spot strategies.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {coaches.map((coach) => {
          const following = followedIds.includes(coach.id);
          return (
            <div
              key={coach.id}
              className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#EAECEF]">{coach.name}</h2>
                    <div className="text-xs font-mono text-[#848E9C]">{coach.handle}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-lg font-bold text-[#0ECB81]">+{coach.roi30dPct.toFixed(1)}%</div>
                    <div className="text-[11px] text-[#848E9C]">30d ROI</div>
                  </div>
                </div>

                <div className="text-xs font-medium text-[#F0B90B] mt-2">{coach.specialty}</div>
                <p className="text-xs text-[#848E9C] mt-2 leading-relaxed">{coach.bio}</p>
              </div>

              <div className="pt-3 border-t border-[#2B3139] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-[#848E9C]">Win Rate</div>
                    <div className="text-[#0ECB81] font-bold">{coach.winRatePct}%</div>
                  </div>
                  <div>
                    <div className="text-[#848E9C]">AUM</div>
                    <div className="text-[#EAECEF] font-bold">{formatCompactUsd(coach.aumUsd)}</div>
                  </div>
                  <div>
                    <div className="text-[#848E9C]">Followers</div>
                    <div className="text-[#EAECEF] font-bold">{coach.followers.toLocaleString()}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleFollow(coach.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                    following
                      ? 'bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-[#0ECB81]'
                      : 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11]'
                  }`}
                >
                  {following ? 'Following Strategy' : 'Copy Coach'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* 3. PRICE POOL */
export const PricePoolView: React.FC<{
  user: UserProfile;
  joined: boolean;
  totalVolumeUsd: number;
  netProfitUsd: number;
  onJoinPool: () => Promise<void>;
}> = ({ user, joined, totalVolumeUsd, netProfitUsd, onJoinPool }) => {
  const leaderboard = [
    { rank: 1, uid: 'TE-88412093', volume: 2840120, profit: 148920.4, prize: 75000 },
    { rank: 2, uid: 'TE-51904412', volume: 2194500, profit: 112405.1, prize: 45000 },
    { rank: 3, uid: 'TE-30481922', volume: 1842900, profit: 89412.8, prize: 25000 },
    { rank: 4, uid: user.tradeEngineUid, volume: Math.max(1850, totalVolumeUsd), profit: netProfitUsd, prize: 5000, isYou: true },
  ];

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F0B90B] uppercase tracking-wider">
            <Trophy className="w-4 h-4" />
            <span>Trade Engine Global Price Pool</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-[#EAECEF] mt-2">
            $250,000 USDT
          </h1>
          <p className="text-sm text-[#848E9C] mt-1">
            Monthly multi-pair spot & AI execution leaderboard ranked by verified net trading profit.
          </p>
        </div>

        <button
          type="button"
          onClick={onJoinPool}
          disabled={joined}
          className={`px-6 py-3 rounded-xl font-bold text-sm whitespace-nowrap transition-colors ${
            joined
              ? 'bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-[#0ECB81]'
              : 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11]'
          }`}
        >
          {joined ? `Enrolled (${user.tradeEngineUid})` : 'Join Price Pool'}
        </button>
      </div>

      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139]">
          <h2 className="text-base font-bold text-[#EAECEF]">Live Price Pool Standings</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[#848E9C] border-b border-[#2B3139] bg-[#0B0E11]/40">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Rank</th>
                <th className="text-left px-5 py-3 font-medium">Trade Engine UID</th>
                <th className="text-right px-5 py-3 font-medium">Traded Volume</th>
                <th className="text-right px-5 py-3 font-medium">Net Profit</th>
                <th className="text-right px-5 py-3 font-medium">Est. Pool Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
              {leaderboard.map((row) => (
                <tr key={row.uid} className={row.isYou ? 'bg-[#F0B90B]/5' : ''}>
                  <td className="px-5 py-3.5 font-bold text-[#F0B90B]">#{row.rank}</td>
                  <td className="px-5 py-3.5 text-[#EAECEF]">
                    {row.uid} {row.isYou && <span className="text-[#F0B90B] font-sans font-bold ml-1">(You)</span>}
                  </td>
                  <td className="px-5 py-3.5 text-right text-[#EAECEF]">{formatUsd(row.volume)}</td>
                  <td className={`px-5 py-3.5 text-right font-bold ${row.profit >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                    {formatUsd(row.profit, true)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-bold text-[#0ECB81]">{formatUsd(row.prize)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* 4. REWARD HUB */
export const RewardHubView: React.FC<{
  rewards: RewardItem[];
  onClaim: (rewardId: string) => Promise<void>;
}> = ({ rewards, onClaim }) => {
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const handleClaim = async (id: string) => {
    setClaimingId(id);
    try {
      await onClaim(id);
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex items-center gap-2.5">
        <Gift className="w-6 h-6 text-[#F0B90B]" />
        <div>
          <h1 className="text-2xl font-bold text-[#EAECEF]">Reward Hub</h1>
          <p className="text-sm text-[#848E9C]">
            Claim USDT vouchers and fee cashback credits directly into your Spot Wallet.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {rewards.map((item) => (
          <div
            key={item.id}
            className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="text-xs font-semibold text-[#F0B90B]">{item.type}</div>
              <div className="text-2xl font-extrabold font-mono text-[#0ECB81] mt-1">
                +{item.rewardUsd.toFixed(2)} USDT
              </div>
              <h2 className="text-base font-bold text-[#EAECEF] mt-2">{item.title}</h2>
              <p className="text-xs text-[#848E9C] mt-1 leading-relaxed">{item.description}</p>
              <div className="text-[11px] text-[#848E9C] mt-3">Requirement: {item.requirement}</div>
            </div>

            <button
              type="button"
              disabled={item.claimed || claimingId === item.id}
              onClick={() => handleClaim(item.id)}
              className={`w-full h-10 rounded-xl font-bold text-xs transition-colors ${
                item.claimed
                  ? 'bg-[#0ECB81]/15 text-[#0ECB81] border border-[#0ECB81]/30 cursor-default'
                  : 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11]'
              }`}
            >
              {item.claimed ? 'Claimed to Spot Wallet' : claimingId === item.id ? 'Claiming...' : 'Claim Reward'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

/* 5. KYC VERIFICATION */
async function readIdentityProofFile(file: File): Promise<{ name: string; dataUrl: string }> {
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('File must be smaller than 6 MB.');
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read selected file.'));
    reader.readAsDataURL(file);
  });

  if (!file.type.startsWith('image/')) {
    return { name: file.name, dataUrl: rawDataUrl };
  }

  // Resize large camera photos cleanly for fast upload & sharp admin viewing
  return await new Promise<{ name: string; dataUrl: string }>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ name: file.name, dataUrl: rawDataUrl });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve({
        name: file.name,
        dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      });
    };
    img.onerror = () => resolve({ name: file.name, dataUrl: rawDataUrl });
    img.src = rawDataUrl;
  });
}

export const KycView: React.FC<{
  user: UserProfile;
  kyc: KycDetails;
  networkStats?: NetworkTreeStats;
  referralTree?: MemberReferralTreeSnapshot | null;
  onSubmitKyc: (payload: {
    country: string;
    documentType: KycDetails['documentType'];
    documentNumber: string;
    frontDocumentName?: string;
    frontDocumentDataUrl?: string;
    backDocumentName?: string;
    backDocumentDataUrl?: string;
  }) => Promise<void>;
  googleAuthenticatorEnabled?: boolean;
  onStateUpdated?: (state: TradingState) => void;
}> = ({
  user,
  kyc,
  googleAuthenticatorEnabled = false,
  networkStats,
  referralTree,
  onSubmitKyc,
  onStateUpdated,
}) => {
  const [country, setCountry] = useState(kyc.country || 'United States');
  const [documentType, setDocumentType] = useState<KycDetails['documentType']>(kyc.documentType || 'National ID');
  const [documentNumber, setDocumentNumber] = useState('');
  const [frontName, setFrontName] = useState(kyc.frontDocumentName || '');
  const [frontDataUrl, setFrontDataUrl] = useState(kyc.frontDocumentDataUrl || '');
  const [backName, setBackName] = useState(kyc.backDocumentName || '');
  const [backDataUrl, setBackDataUrl] = useState(kyc.backDocumentDataUrl || '');
  const [editingVerified, setEditingVerified] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [kycMsg, setKycMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedRefKey, setCopiedRefKey] = useState<'uid' | 'link' | 'secret' | null>(null);

  // Google Authenticator & Crypto Payout Wallet State
  const [authSetup, setAuthSetup] = useState<{
    secret: string;
    otpauthUri: string;
    alreadyEnabled: boolean;
  } | null>(null);
  const [authSetupLoading, setAuthSetupLoading] = useState(false);
  const [authVerifyCode, setAuthVerifyCode] = useState('');
  const [authConfirmLoading, setAuthConfirmLoading] = useState(false);

  const [bep20WalletInput, setBep20WalletInput] = useState(kyc.bep20WalletAddress || '');
  const [walletTotpInput, setWalletTotpInput] = useState('');
  const [walletVerifyLoading, setWalletVerifyLoading] = useState(false);
  const [walletFeedback, setWalletFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Member Panel User Data Reset (authorized by PLATFORM_DATA_RESET_KEY)
  const [dataResetKeyConfigured, setDataResetKeyConfigured] = useState<boolean | null>(null);
  const [memberResetMode, setMemberResetMode] = useState<'TRADING_AND_ACTIVITY' | 'FULL_MEMBER_DATA'>(
    'TRADING_AND_ACTIVITY'
  );
  const [memberResetKeyInput, setMemberResetKeyInput] = useState('');
  const [memberResetConfirm, setMemberResetConfirm] = useState('');
  const [memberResetLoading, setMemberResetLoading] = useState(false);
  const [memberResetMsg, setMemberResetMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const userReferralUid = user.tradeEngineUid;
  const referralLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/register?ref=${userReferralUid}`
      : `https://tradeengine.io/register?ref=${userReferralUid}`;

  const effectiveDirectRefs = Math.max(
    networkStats?.directReferrals || 0,
    referralTree?.directReferralsCount || 0
  );
  const totalDownlineIdsCount = useMemo(() => {
    if (!referralTree) return 0;
    return referralTree.nodes.filter(
      (n) => n.level >= 1 && n.level <= 12 && n.uid !== userReferralUid
    ).length;
  }, [referralTree, userReferralUid]);
  const unlockedLevels = computeUnlockedLevels(
    effectiveDirectRefs,
    networkStats?.selfInvestmentUsdt || 0
  );

  const handleCopyRef = (type: 'uid' | 'link' | 'secret', text: string) => {
    void copyTextToClipboard(text);
    setCopiedRefKey(type);
    setTimeout(() => setCopiedRefKey(null), 1800);
  };

  useEffect(() => {
    setCountry(kyc.country || 'United States');
    setDocumentType(kyc.documentType || 'National ID');
    setFrontName(kyc.frontDocumentName || '');
    if (kyc.frontDocumentDataUrl) setFrontDataUrl(kyc.frontDocumentDataUrl);
    setBackName(kyc.backDocumentName || '');
    if (kyc.backDocumentDataUrl) setBackDataUrl(kyc.backDocumentDataUrl);
    setBep20WalletInput(kyc.bep20WalletAddress || '');
  }, [kyc]);

  useEffect(() => {
    if ((!kyc.hasFrontDocument && !kyc.hasBackDocument) || (frontDataUrl && backDataUrl)) return;
    let active = true;
    apiFetch<{
      frontDocumentName?: string;
      frontDocumentDataUrl?: string;
      backDocumentName?: string;
      backDocumentDataUrl?: string;
    }>('/api/kyc/documents')
      .then((docs) => {
        if (!active) return;
        if (docs.frontDocumentDataUrl) setFrontDataUrl(docs.frontDocumentDataUrl);
        if (docs.backDocumentDataUrl) setBackDataUrl(docs.backDocumentDataUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [kyc.hasFrontDocument, kyc.hasBackDocument, kyc.updatedAt]);

  useEffect(() => {
    if (!googleAuthenticatorEnabled) {
      setAuthSetup(null);
      setAuthVerifyCode('');
      setWalletTotpInput('');
    }
  }, [googleAuthenticatorEnabled]);

  useEffect(() => {
    let active = true;
    apiFetch<{ resetKeyConfigured: boolean }>('/api/data-reset/status')
      .then((res) => {
        if (active) setDataResetKeyConfigured(Boolean(res.resetKeyConfigured));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleMemberDataReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberResetMsg(null);
    if (memberResetConfirm.trim().toUpperCase() !== 'RESET') {
      setMemberResetMsg({
        type: 'err',
        text: 'Please type RESET in the confirmation box to proceed.',
      });
      return;
    }
    setMemberResetLoading(true);
    try {
      const res = await apiFetch<{
        mode: 'TRADING_AND_ACTIVITY' | 'FULL_MEMBER_DATA';
        state: TradingState;
      }>('/api/member/data-reset', {
        method: 'POST',
        body: JSON.stringify({
          resetKey: memberResetKeyInput.trim(),
          mode: memberResetMode,
          confirmText: memberResetConfirm.trim(),
        }),
      });
      onStateUpdated?.(res.state);
      setMemberResetKeyInput('');
      setMemberResetConfirm('');
      if (res.mode === 'FULL_MEMBER_DATA') {
        setFrontName('');
        setFrontDataUrl('');
        setBackName('');
        setBackDataUrl('');
        setBep20WalletInput('');
      }
      setMemberResetMsg({
        type: 'ok',
        text:
          res.mode === 'FULL_MEMBER_DATA'
            ? 'Full Member Data Reset completed. Balances, trades, Smart Yield cycles, KYC documents, payout wallets, and support cases have been cleared.'
            : 'Trading & Activity Reset completed. Wallet balances, trades, Smart Yield cycles, and transactions have been reset to zero (KYC & payout wallet preserved).',
      });
    } catch (err) {
      setMemberResetMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reset member account data.',
      });
    } finally {
      setMemberResetLoading(false);
    }
  };

  const handleInitAuthenticator = async () => {
    setWalletFeedback(null);
    setAuthSetupLoading(true);
    try {
      const res = await apiFetch<{
        secret: string;
        otpauthUri: string;
        alreadyEnabled: boolean;
      }>('/api/kyc/authenticator/setup', { method: 'POST' });
      setAuthSetup({
        secret: res.secret,
        otpauthUri: res.otpauthUri,
        alreadyEnabled: res.alreadyEnabled,
      });
    } catch (err) {
      setWalletFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to initialize Google Authenticator.',
      });
    } finally {
      setAuthSetupLoading(false);
    }
  };

  const handleConfirmAuthenticator = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalletFeedback(null);
    setAuthConfirmLoading(true);
    try {
      const res = await apiFetch<{ state: TradingState }>('/api/kyc/authenticator/confirm', {
        method: 'POST',
        body: JSON.stringify({ totpCode: authVerifyCode.trim() }),
      });
      onStateUpdated?.(res.state);
      setAuthVerifyCode('');
      setAuthSetup(null);
      setWalletFeedback({
        type: 'ok',
        text: 'Google Authenticator linked & verified. You can now save or update your BP20 (BEP20) crypto payout wallet using your 6-digit Authenticator code.',
      });
    } catch (err) {
      setWalletFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Invalid 6-digit Google Authenticator code.',
      });
    } finally {
      setAuthConfirmLoading(false);
    }
  };

  const handleVerifyAndSaveWallets = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalletFeedback(null);
    setWalletVerifyLoading(true);
    try {
      if (googleAuthenticatorEnabled) {
        const res = await apiFetch<{ state: TradingState }>('/api/kyc/wallet/verify', {
          method: 'POST',
          body: JSON.stringify({
            bep20WalletAddress: bep20WalletInput.trim(),
            totpCode: walletTotpInput.trim(),
          }),
        });
        onStateUpdated?.(res.state);
        setWalletTotpInput('');
        setWalletFeedback({
          type: 'ok',
          text: 'BP20 (BEP20) payout wallet address verified via Google Authenticator. Wealth Plan settlements will auto-route to your verified wallet.',
        });
      } else {
        const res = await apiFetch<{ bep20WalletAddress: string; state: TradingState }>(
          '/api/wallet/bep20-payout-wallet',
          {
            method: 'POST',
            body: JSON.stringify({
              bep20WalletAddress: bep20WalletInput.trim(),
            }),
          }
        );
        onStateUpdated?.(res.state);
        setWalletFeedback({
          type: 'ok',
          text: 'BP20 (BEP20) payout wallet address saved. Wealth Plan settlements will auto-route to your saved wallet.',
        });
      }
    } catch (err) {
      setWalletFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : googleAuthenticatorEnabled
            ? 'Unable to verify Authenticator code and update BP20 payout wallet.'
            : 'Unable to update BP20 payout wallet address.',
      });
    } finally {
      setWalletVerifyLoading(false);
    }
  };

  const handleFileChange = async (side: 'front' | 'back', file?: File | null) => {
    if (!file) return;
    setKycMsg(null);
    try {
      const processed = await readIdentityProofFile(file);
      if (side === 'front') {
        setFrontName(processed.name);
        setFrontDataUrl(processed.dataUrl);
      } else {
        setBackName(processed.name);
        setBackDataUrl(processed.dataUrl);
      }
    } catch (err) {
      setKycMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process identity proof file.',
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setKycMsg(null);
    if (!frontDataUrl || !backDataUrl) {
      setKycMsg({
        type: 'err',
        text: 'Please upload both the Front Page and Back Page of your identity proof.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitKyc({
        country,
        documentType,
        documentNumber: documentNumber || kyc.documentLast4 || '0000',
        frontDocumentName: frontName,
        frontDocumentDataUrl: frontDataUrl,
        backDocumentName: backName,
        backDocumentDataUrl: backDataUrl,
      });
      setEditingVerified(false);
      setKycMsg({
        type: 'ok',
        text: 'Identity proof Front & Back pages uploaded and submitted for Back Office Admin verification.',
      });
    } catch (err) {
      setKycMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit KYC documents.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const renderDocPreview = (label: string, name: string, dataUrl: string) => {
    if (!dataUrl) {
      return (
        <div className="h-32 rounded-xl border border-dashed border-[#2B3139] bg-[#0B0E11] flex flex-col items-center justify-center text-xs text-[#848E9C] gap-1.5">
          <Upload className="w-5 h-5 text-[#F0B90B]" />
          <span>No {label} uploaded yet</span>
        </div>
      );
    }
    if (dataUrl.startsWith('data:image/')) {
      return (
        <div className="rounded-xl border border-[#2B3139] bg-[#0B0E11] overflow-hidden">
          <img
            src={dataUrl}
            alt={`${label} preview`}
            className="w-full h-36 object-contain bg-[#0B0E11]"
          />
          <div className="px-2.5 py-1.5 border-t border-[#2B3139] text-[11px] font-mono text-[#0ECB81] truncate">
            {name || `${label}.jpg`}
          </div>
        </div>
      );
    }
    return (
      <div className="h-32 rounded-xl border border-[#0ECB81]/40 bg-[#0B0E11] flex flex-col items-center justify-center text-xs text-[#0ECB81] gap-1.5 px-3 text-center">
        <FileText className="w-6 h-6" />
        <span className="font-mono truncate max-w-full">{name || `${label} Document`}</span>
      </div>
    );
  };

  const showUploadForm = kyc.status !== 'VERIFIED' || editingVerified;

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex items-center gap-2.5">
        <UserCheck className="w-6 h-6 text-[#F0B90B]" />
        <div>
          <h1 className="text-2xl font-bold text-[#EAECEF]">KYC Identity Verification</h1>
          <p className="text-sm text-[#848E9C]">
            Upload clear Front &amp; Back pages of your government identity proof for account ({user.tradeEngineUid}) verification.
          </p>
        </div>
      </div>

      {kycMsg && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium ${
            kycMsg.type === 'ok'
              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
          }`}
        >
          {kycMsg.text}
        </div>
      )}

      {kyc.rejectionReason && kyc.status !== 'VERIFIED' && (
        <div className="px-4 py-3 rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 text-xs text-[#F6465D] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Admin Review Note: </span>
            {kyc.rejectionReason}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        <div className="md:col-span-4 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4 h-fit">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#848E9C]">Verification Status</span>
            <span
              className={`text-xs font-bold ${
                kyc.status === 'VERIFIED'
                  ? 'text-[#0ECB81]'
                  : kyc.status === 'PENDING'
                  ? 'text-[#F0B90B]'
                  : 'text-[#848E9C]'
              }`}
            >
              {kyc.status} (Tier {kyc.tier})
            </span>
          </div>
          <div className="space-y-2.5 text-xs pt-2 border-t border-[#2B3139]">
            <div className="flex justify-between">
              <span className="text-[#848E9C]">Account UID</span>
              <span className="font-mono text-[#EAECEF]">{user.tradeEngineUid}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848E9C]">Daily Crypto Withdrawal</span>
              <span className="font-mono text-[#EAECEF]">
                {kyc.status === 'VERIFIED' ? '$2,000,000' : '$10,000'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848E9C]">Fiat On-Ramp Limit</span>
              <span className="font-mono text-[#EAECEF]">
                {kyc.status === 'VERIFIED' ? 'Unlimited' : '$5,000 / day'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848E9C]">Front Page Proof</span>
              <span className={frontDataUrl ? 'text-[#0ECB81] font-semibold' : 'text-[#848E9C]'}>
                {frontDataUrl ? 'Uploaded' : 'Missing'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848E9C]">Back Page Proof</span>
              <span className={backDataUrl ? 'text-[#0ECB81] font-semibold' : 'text-[#848E9C]'}>
                {backDataUrl ? 'Uploaded' : 'Missing'}
              </span>
            </div>
            {kyc.submittedAt && (
              <div className="flex justify-between">
                <span className="text-[#848E9C]">Submitted On</span>
                <span className="font-mono text-[#EAECEF]">{formatDateTime(kyc.submittedAt)}</span>
              </div>
            )}
          </div>
        </div>

        <div className="md:col-span-8 bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-5">
          {kyc.status === 'VERIFIED' && !editingVerified ? (
            <div className="space-y-5">
              <div className="py-4 text-center space-y-2 border-b border-[#2B3139]">
                <ShieldCheck className="w-12 h-12 text-[#0ECB81] mx-auto" />
                <h2 className="text-lg font-bold text-[#EAECEF]">Tier 2 KYC Verified</h2>
                <p className="text-xs text-[#848E9C]">
                  {kyc.documentType} ending in ••••{kyc.documentLast4} ({kyc.country}) is verified by Back Office Admin.
                </p>
              </div>

              {(frontDataUrl || backDataUrl) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="text-xs font-semibold text-[#848E9C] mb-1.5">Front Page Proof</div>
                    {renderDocPreview('Front Page', frontName, frontDataUrl)}
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#848E9C] mb-1.5">Back Page Proof</div>
                    {renderDocPreview('Back Page', backName, backDataUrl)}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setEditingVerified(true)}
                className="px-4 py-2.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-xs font-bold text-[#F0B90B] inline-flex items-center gap-2"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Update Identity Proof (Front / Back Pages)
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#EAECEF]">
                    {kyc.status === 'PENDING'
                      ? 'Pending Admin Verification — Update Front / Back Identity Proof'
                      : editingVerified
                      ? 'Update Identity Proof Documents'
                      : 'Upload Identity Proof (Front & Back Pages)'}
                  </h2>
                  {kyc.status === 'PENDING' && (
                    <div className="text-xs text-[#F0B90B] inline-flex items-center gap-1.5 mt-1">
                      <Clock className="w-3.5 h-3.5" />
                      Submitted documents are visible in the Back Office Admin for verification. You can update either page below.
                    </div>
                  )}
                </div>
                {editingVerified && (
                  <button
                    type="button"
                    onClick={() => setEditingVerified(false)}
                    className="text-xs text-[#848E9C] hover:text-[#EAECEF] underline"
                  >
                    Cancel Update
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1.5">Country / Region</label>
                  <input
                    type="text"
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm text-[#EAECEF] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1.5">Identity Document Type</label>
                  <select
                    value={documentType}
                    onChange={(e) => setDocumentType(e.target.value as KycDetails['documentType'])}
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm text-[#EAECEF] outline-none"
                  >
                    <option value="National ID">National ID</option>
                    <option value="Passport">Passport</option>
                    <option value="Driver License">Driver License</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#848E9C] mb-1.5">Document Number</label>
                  <input
                    type="text"
                    required={!kyc.documentLast4 || kyc.documentLast4 === '0000'}
                    minLength={4}
                    value={documentNumber}
                    onChange={(e) => setDocumentNumber(e.target.value)}
                    placeholder={kyc.documentLast4 ? `••••${kyc.documentLast4}` : 'Enter ID / Passport #'}
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              </div>

              {/* Front & Back Identity Proof Uploaders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#EAECEF]">
                      Identity Proof — Front Page
                    </label>
                    <label className="px-2.5 py-1 rounded-lg bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 text-[#F0B90B] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1">
                      <Upload className="w-3 h-3" />
                      {frontDataUrl ? 'Update Front' : 'Upload Front'}
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        className="sr-only"
                        onChange={(e) => handleFileChange('front', e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  {renderDocPreview('Front Page', frontName, frontDataUrl)}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#EAECEF]">
                      Identity Proof — Back Page
                    </label>
                    <label className="px-2.5 py-1 rounded-lg bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 text-[#F0B90B] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1">
                      <Upload className="w-3 h-3" />
                      {backDataUrl ? 'Update Back' : 'Upload Back'}
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        className="sr-only"
                        onChange={(e) => handleFileChange('back', e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  {renderDocPreview('Back Page', backName, backDataUrl)}
                </div>
              </div>

              {showUploadForm && (
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-bold text-sm transition-colors"
                >
                  {submitting
                    ? 'Uploading Identity Proof...'
                    : kyc.status === 'PENDING' || editingVerified
                    ? 'Save & Update Front / Back Identity Proof'
                    : 'Submit Identity Proof for Verification'}
                </button>
              )}
            </form>
          )}
        </div>
      </div>

      {/* CRYPTO PAYOUT WALLETS (SELF & BP20) + OPTIONAL GOOGLE AUTHENTICATOR WHEN ENABLED BY ADMIN */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2B3139] pb-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#F0B90B] flex items-center gap-1.5">
              <Wallet className="w-4 h-4" />
              <span>
                {googleAuthenticatorEnabled
                  ? 'BP20 Payout Wallet & Google Authenticator Protection'
                  : 'BP20 (BEP20) Auto-Payout Wallet Configuration'}
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-[#EAECEF]">
              BP20 (BEP20) Auto-Payout Wallet Address
            </h2>
            <p className="text-xs text-[#848E9C] max-w-3xl">
              {googleAuthenticatorEnabled
                ? 'Upload or update your BP20 (BEP20) Mode payout address. For security, wallet additions and updates must be confirmed with your 6-digit Google Authenticator (TOTP) code. Wealth Plan returns settle automatically to your saved wallet.'
                : 'Upload or update your BP20 (BEP20) Mode payout address. Wealth Plan returns settle automatically to your saved wallet.'}
            </p>
          </div>
          {googleAuthenticatorEnabled && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
              <span
                className={`px-2.5 py-1 rounded-lg border font-bold ${
                  kyc.authenticatorEnabled
                    ? 'bg-[#0ECB81]/15 border-[#0ECB81]/40 text-[#0ECB81]'
                    : 'bg-[#F0B90B]/15 border-[#F0B90B]/40 text-[#F0B90B]'
                }`}
              >
                Authenticator: {kyc.authenticatorEnabled ? 'LINKED' : 'NOT LINKED'}
              </span>
            </div>
          )}
        </div>

        {walletFeedback && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs font-medium ${
              walletFeedback.type === 'ok'
                ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
            }`}
          >
            {walletFeedback.text}
          </div>
        )}

        {/* Saved Auto-Payout Wallet Summary Strip */}
        {kyc.bep20WalletAddress && (
          <div className="bg-[#0B0E11] border border-[#0ECB81]/35 rounded-xl p-4 text-xs space-y-1">
            <div className="text-[11px] font-bold text-[#0ECB81] uppercase flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Saved BP20 (BEP20) Payout Wallet</span>
            </div>
            <div className="font-mono text-[#EAECEF] break-all">
              {kyc.bep20WalletAddress}
            </div>
            {kyc.walletUpdatedAt && (
              <div className="text-[10px] font-mono text-[#848E9C]">
                Verified Updated: {formatDateTime(kyc.walletUpdatedAt)} · Auto-Payout Active
              </div>
            )}
          </div>
        )}

        <div className={googleAuthenticatorEnabled ? 'grid grid-cols-1 lg:grid-cols-12 gap-5' : ''}>
          {/* Step 1: Google Authenticator Link & Verify (Rendered ONLY when Admin enables Google Authenticator) */}
          {googleAuthenticatorEnabled && (
            <div className="lg:col-span-5 bg-[#0B0E11] border border-[#2B3139] rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#F0B90B]" />
                  <h3 className="text-sm font-bold text-[#EAECEF]">
                    1. Google Authenticator (TOTP)
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={authSetupLoading}
                  onClick={handleInitAuthenticator}
                  className="px-3 py-1.5 rounded-lg bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 border border-[#F0B90B]/40 text-[#F0B90B] text-[11px] font-bold cursor-pointer"
                >
                  {authSetupLoading
                    ? 'Loading...'
                    : authSetup
                    ? 'Refresh QR'
                    : kyc.authenticatorEnabled
                    ? 'Show Setup QR'
                    : 'Link Authenticator'}
                </button>
              </div>

              {kyc.authenticatorEnabled && !authSetup && (
                <div className="p-3 rounded-lg bg-[#0ECB81]/10 border border-[#0ECB81]/30 text-xs text-[#0ECB81] space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    Google Authenticator Verified
                  </div>
                  <p className="text-[11px] text-[#EAECEF]/85">
                    Your 6-digit TOTP token is active for saving or updating KYC payout wallet addresses.
                  </p>
                </div>
              )}

              {!kyc.authenticatorEnabled && !authSetup && (
                <p className="text-xs text-[#848E9C] leading-relaxed">
                  Click <strong className="text-[#EAECEF]">Link Authenticator</strong> to generate your unique TOTP QR code and setup key, then scan it in Google Authenticator before updating wallet addresses.
                </p>
              )}

              {authSetup && (
                <form onSubmit={handleConfirmAuthenticator} className="space-y-3 pt-1">
                  <div className="flex justify-center bg-white rounded-xl p-3 w-fit mx-auto">
                    <QrCodeCanvas
                      value={authSetup.otpauthUri}
                      size={164}
                      label="Scan in Google Authenticator"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#181A20] border border-[#2B3139] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] text-[#848E9C]">Manual Base32 Key</div>
                      <div className="text-xs font-mono font-bold text-[#F0B90B] truncate">
                        {authSetup.secret}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyRef('secret', authSetup.secret)}
                      className="px-2.5 py-1 rounded bg-[#2B3139] text-[#EAECEF] text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedRefKey === 'secret' ? (
                        <Check className="w-3 h-3 text-[#0ECB81]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedRefKey === 'secret' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  {!authSetup.alreadyEnabled && (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={authVerifyCode}
                        onChange={(e) => setAuthVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit TOTP code"
                        className="flex-1 h-10 px-3 bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                      />
                      <button
                        type="submit"
                        disabled={authConfirmLoading || authVerifyCode.length !== 6}
                        className="h-10 px-4 rounded-lg bg-[#0ECB81] hover:bg-[#10D88B] disabled:opacity-50 text-[#0B0E11] font-extrabold text-xs whitespace-nowrap cursor-pointer"
                      >
                        {authConfirmLoading ? 'Verifying...' : 'Activate'}
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>
          )}

          {/* Step 2 (or standalone when Authenticator disabled): Paste BP20 Wallet */}
          <form
            onSubmit={handleVerifyAndSaveWallets}
            className={`${googleAuthenticatorEnabled ? 'lg:col-span-7' : ''} bg-[#0B0E11] border border-[#2B3139] rounded-xl p-4 space-y-4`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#EAECEF]">
                {googleAuthenticatorEnabled
                  ? '2. Paste BP20 Wallet Address & Verify via Google Authenticator'
                  : 'Paste BP20 (BEP20) Wallet Address'}
              </h3>
              {googleAuthenticatorEnabled && (
                <span className="px-2 py-0.5 rounded bg-[#0ECB81]/10 border border-[#0ECB81]/30 text-[10px] font-mono font-bold text-[#0ECB81] inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  Google Authenticator TOTP Required
                </span>
              )}
            </div>

            <div>
              <label className="block text-xs text-[#848E9C] mb-1">
                BP20 (BEP20) Mode Crypto Wallet Address (0x...)
              </label>
              <input
                type="text"
                value={bep20WalletInput}
                onChange={(e) => setBep20WalletInput(e.target.value)}
                placeholder="0x... (42-character BEP20 address for auto Wealth Plan payouts)"
                className="w-full h-10 px-3 bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
              />
            </div>

            {googleAuthenticatorEnabled ? (
              <div className="p-3.5 rounded-xl bg-[#181A20] border border-[#2B3139] space-y-3">
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">
                    6-Digit Google Authenticator OTP
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={walletTotpInput}
                    onChange={(e) => setWalletTotpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit Authenticator OTP"
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#0ECB81] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={
                    walletVerifyLoading ||
                    !kyc.authenticatorEnabled ||
                    walletTotpInput.length !== 6 ||
                    !bep20WalletInput.trim()
                  }
                  className="w-full h-10 rounded-xl bg-[#0ECB81] hover:bg-[#10D88B] disabled:opacity-50 text-[#0B0E11] font-extrabold text-xs cursor-pointer"
                >
                  {walletVerifyLoading
                    ? 'Verifying Authenticator & Saving BP20 Wallet...'
                    : kyc.bep20WalletAddress
                    ? 'Verify Google Authenticator & Update BP20 Wallet'
                    : 'Verify Google Authenticator & Save BP20 Wallet'}
                </button>
              </div>
            ) : (
              <button
                type="submit"
                disabled={walletVerifyLoading || !bep20WalletInput.trim()}
                className="w-full h-10 rounded-xl bg-[#0ECB81] hover:bg-[#10D88B] disabled:opacity-50 text-[#0B0E11] font-extrabold text-xs cursor-pointer"
              >
                {walletVerifyLoading
                  ? 'Saving BP20 Wallet...'
                  : kyc.bep20WalletAddress
                  ? 'Update BP20 (BEP20) Payout Wallet'
                  : 'Save BP20 (BEP20) Payout Wallet'}
              </button>
            )}
          </form>
        </div>
      </section>

      {/* Moved from Wealth Plan -> Referral UID & Partner Promotion Program */}
      <section className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5">
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2B3139] pb-4">
            <div>
              <div className="text-xs font-semibold text-[#F0B90B]">
                Referral UID &amp; Partner Promotion Program
              </div>
              <h2 className="text-xl font-extrabold text-[#EAECEF] mt-0.5">
                Refer Partners via UID &amp; Unlock 12-Level Rewards
              </h2>
              <p className="text-xs text-[#848E9C] mt-1">
                Share your unique Trade Engine Referral UID or referral link. Every referral who registers links directly into your 12-Level ROI-on-ROI tree and generates commissions on active investments.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-[#848E9C]">Your Referral UID</div>
                <div className="text-lg font-mono font-extrabold text-[#F0B90B] mt-0.5">
                  {userReferralUid}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopyRef('uid', userReferralUid)}
                className="px-3 py-2 rounded-lg bg-[#2B3139] hover:bg-[#363C45] text-[#EAECEF] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {copiedRefKey === 'uid' ? (
                  <Check className="w-3.5 h-3.5 text-[#0ECB81]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedRefKey === 'uid' ? 'Copied' : 'Copy UID'}</span>
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-[#848E9C]">Downline IDs (L1–L12)</div>
                <div className="text-sm font-mono font-bold text-[#0ECB81] mt-0.5">
                  {totalDownlineIdsCount} Partner{totalDownlineIdsCount === 1 ? '' : 's'}
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="text-[11px] text-[#848E9C]">Direct Refs</div>
                <div className="text-base font-extrabold text-[#F0B90B]">
                  {effectiveDirectRefs}
                </div>
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-[#EAECEF] mb-1.5 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#0ECB81]" />
              <span>Your Referral Promotion Link</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                value={referralLink}
                className="flex-1 h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] rounded-xl text-xs font-mono text-[#EAECEF] outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopyRef('link', referralLink)}
                className="h-11 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                {copiedRefKey === 'link' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedRefKey === 'link' ? 'Copied Link' : 'Copy Referral Link'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#2B3139] text-xs font-mono tabular-nums">
          <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139]">
            <div className="text-[11px] font-sans text-[#848E9C]">Level 1 Yield Share</div>
            <div className="text-sm font-bold text-[#0ECB81] mt-0.5">20% ROI-on-ROI</div>
          </div>
          <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139]">
            <div className="text-[11px] font-sans text-[#848E9C]">Levels Opened</div>
            <div className="text-sm font-bold text-[#F0B90B] mt-0.5">
              {unlockedLevels} / 12 Open
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139]">
            <div className="text-[11px] font-sans text-[#848E9C]">56-Day Fixed Yield</div>
            <div className="text-sm font-bold text-[#EAECEF] mt-0.5">+54.00% USDT</div>
          </div>
        </div>
      </section>

      {/* Member Panel User Data Reset (Authorized via PLATFORM_DATA_RESET_KEY) */}
      <section className="bg-[#181A20] border border-[#F6465D]/30 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2B3139] pb-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#F6465D] flex items-center gap-1.5">
              <RefreshCw className="w-4 h-4" />
              <span>Account Data Reset (Variable Authorization)</span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-[#EAECEF]">
              Reset Member Panel User Data
            </h2>
            <p className="text-xs text-[#848E9C] max-w-3xl">
              Reset your Member Panel data back to a clean starting state using the server-configured{' '}
              <code className="text-[#EAECEF]">PLATFORM_DATA_RESET_KEY</code> variable. Your Trade Engine UID ({user.tradeEngineUid}) and login credentials remain active.
            </p>
          </div>
          {dataResetKeyConfigured !== null && (
            <span
              className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold shrink-0 ${
                dataResetKeyConfigured
                  ? 'bg-[#0ECB81]/10 border-[#0ECB81]/40 text-[#0ECB81]'
                  : 'bg-[#2B3139]/60 border-[#363C45] text-[#848E9C]'
              }`}
            >
              PLATFORM_DATA_RESET_KEY: {dataResetKeyConfigured ? 'CONFIGURED' : 'UNSET'}
            </span>
          )}
        </div>

        {memberResetMsg && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs font-medium ${
              memberResetMsg.type === 'ok'
                ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
            }`}
          >
            {memberResetMsg.text}
          </div>
        )}

        <form onSubmit={handleMemberDataReset} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMemberResetMode('TRADING_AND_ACTIVITY')}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                memberResetMode === 'TRADING_AND_ACTIVITY'
                  ? 'bg-[#F0B90B]/10 border-[#F0B90B]'
                  : 'bg-[#0B0E11] border-[#2B3139] hover:border-[#363C45]'
              }`}
            >
              <div className="text-xs font-bold text-[#EAECEF]">
                Option 1 · Trading &amp; Activity Reset
              </div>
              <p className="text-[11px] text-[#848E9C] mt-1">
                Resets wallet balances to 0.00, clears Spot/AI orders, Smart Yield cycles, Futures/Options/P2P, transactions, rewards &amp; commissions. Keeps KYC &amp; BP20 wallet.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMemberResetMode('FULL_MEMBER_DATA')}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                memberResetMode === 'FULL_MEMBER_DATA'
                  ? 'bg-[#F6465D]/10 border-[#F6465D]'
                  : 'bg-[#0B0E11] border-[#2B3139] hover:border-[#363C45]'
              }`}
            >
              <div className="text-xs font-bold text-[#F6465D]">
                Option 2 · Full Member Data Reset
              </div>
              <p className="text-[11px] text-[#848E9C] mt-1">
                Clears all trading, wallet &amp; cycle data PLUS KYC verification/documents, BP20 payout wallet, API keys &amp; support cases. Keeps UID &amp; login intact.
              </p>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#848E9C] mb-1">
                PLATFORM_DATA_RESET_KEY
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={memberResetKeyInput}
                onChange={(e) => setMemberResetKeyInput(e.target.value)}
                placeholder="Enter server reset variable key"
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F6465D] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#848E9C] mb-1">
                Type <span className="font-mono font-bold text-[#EAECEF]">RESET</span> to confirm
              </label>
              <input
                type="text"
                required
                value={memberResetConfirm}
                onChange={(e) => setMemberResetConfirm(e.target.value)}
                placeholder="Type RESET"
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F6465D] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={
              memberResetLoading ||
              !memberResetKeyInput.trim() ||
              memberResetConfirm.trim().toUpperCase() !== 'RESET'
            }
            className="px-5 h-10 rounded-xl bg-[#F6465D] hover:bg-[#FF5B71] disabled:opacity-50 text-white font-bold text-xs cursor-pointer inline-flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            <span>
              {memberResetLoading
                ? 'Resetting Member Data...'
                : memberResetMode === 'FULL_MEMBER_DATA'
                ? 'Execute Full Member Data Reset'
                : 'Execute Trading & Activity Reset'}
            </span>
          </button>
        </form>
      </section>
    </div>
  );
};

/* 6. API CONNECT */
export const ApiConnectView: React.FC<{
  apiKeys: ApiKeyRecord[];
  onCreateKey: (payload: {
    label: string;
    permissions: ('READ' | 'SPOT_TRADE' | 'AI_BOT')[];
    ipWhitelist: string;
  }) => Promise<string>;
  onRevokeKey: (keyId: string) => Promise<void>;
}> = ({ apiKeys, onCreateKey, onRevokeKey }) => {
  const [label, setLabel] = useState('');
  const [ipWhitelist, setIpWhitelist] = useState('');
  const [spotEnabled, setSpotEnabled] = useState(true);
  const [botEnabled, setBotEnabled] = useState(true);
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const permissions: ('READ' | 'SPOT_TRADE' | 'AI_BOT')[] = ['READ'];
      if (spotEnabled) permissions.push('SPOT_TRADE');
      if (botEnabled) permissions.push('AI_BOT');
      const secret = await onCreateKey({ label, permissions, ipWhitelist });
      setNewSecret(secret);
      setLabel('');
      setIpWhitelist('');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex items-center gap-2.5">
        <KeyRound className="w-6 h-6 text-[#F0B90B]" />
        <div>
          <h1 className="text-2xl font-bold text-[#EAECEF]">API Connect</h1>
          <p className="text-sm text-[#848E9C]">
            Generate REST & WebSocket trading keys to connect external bots or portfolio trackers.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleCreate}
        className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4"
      >
        <h2 className="text-base font-bold text-[#EAECEF]">Create New API Key</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Key Label (e.g. Quant Executor)"
            className="h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm text-[#EAECEF] outline-none"
          />
          <input
            type="text"
            value={ipWhitelist}
            onChange={(e) => setIpWhitelist(e.target.value)}
            placeholder="Trusted IP (optional)"
            className="h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-2 text-[#EAECEF]">
            <input type="checkbox" checked readOnly className="accent-[#F0B90B]" /> Read Market & Wallet
          </label>
          <label className="flex items-center gap-2 text-[#EAECEF] cursor-pointer">
            <input
              type="checkbox"
              checked={spotEnabled}
              onChange={(e) => setSpotEnabled(e.target.checked)}
              className="accent-[#F0B90B]"
            />{' '}
            Enable Spot Trading
          </label>
          <label className="flex items-center gap-2 text-[#EAECEF] cursor-pointer">
            <input
              type="checkbox"
              checked={botEnabled}
              onChange={(e) => setBotEnabled(e.target.checked)}
              className="accent-[#F0B90B]"
            />{' '}
            AI Bot Control
          </label>
        </div>

        <button
          type="submit"
          disabled={creating}
          className="px-4 py-2.5 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> {creating ? 'Generating...' : 'Create API Key'}
        </button>

        {newSecret && (
          <div className="p-3.5 rounded-xl bg-[#0ECB81]/10 border border-[#0ECB81]/30 text-xs space-y-1">
            <div className="font-bold text-[#0ECB81]">New Secret Key Created (copy now):</div>
            <div className="font-mono text-[#EAECEF] break-all">{newSecret}</div>
          </div>
        )}
      </form>

      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl divide-y divide-[#2B3139]">
        {apiKeys.map((k) => (
          <div key={k.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-sm font-bold text-[#EAECEF]">{k.label}</div>
              <div className="text-xs font-mono text-[#848E9C] break-all">Key: {k.apiKey}</div>
              <div className="text-xs text-[#848E9C]">
                Permissions: {k.permissions.join(' · ')} · IP: {k.ipWhitelist}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRevokeKey(k.id)}
              className="px-3.5 py-2 rounded-lg bg-[#F6465D]/15 hover:bg-[#F6465D]/25 text-[#F6465D] text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-center"
            >
              <Trash2 className="w-3.5 h-3.5" /> Revoke
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

/* 7. INVITE FRIENDS */
export const InviteFriendsView: React.FC<{
  user: UserProfile;
  referralEarningsUsd: number;
  invitedCount: number;
  networkStats?: NetworkTreeStats;
  referralTree?: MemberReferralTreeSnapshot | null;
  referralTreeLoading?: boolean;
  referralTreeError?: string | null;
  onRefreshReferralTree?: () => void;
  onNavigate?: (route: AppRoute) => void;
}> = ({
  user,
  referralEarningsUsd,
  invitedCount,
  networkStats,
  referralTree = null,
  referralTreeLoading = false,
  referralTreeError = null,
  onRefreshReferralTree,
  onNavigate,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const referralLink = `${window.location.origin}/register?ref=${user.tradeEngineUid}`;
  const directRefs = networkStats?.directReferrals ?? invitedCount;
  const selfVolumeUsdt = networkStats?.selfInvestmentUsdt ?? 0;
  const unlockedLevels = computeUnlockedLevels(directRefs, selfVolumeUsdt);

  const handleCopyLink = () => {
    void copyTextToClipboard(referralLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleCopyUid = () => {
    void copyTextToClipboard(user.tradeEngineUid);
    setCopiedUid(true);
    setTimeout(() => setCopiedUid(false), 1800);
  };

  const downlineByLevel = useMemo(() => {
    const map = new Map<number, MemberReferralTreeNode[]>();
    for (let lvl = 1; lvl <= 12; lvl += 1) map.set(lvl, []);
    if (!referralTree) return map;
    for (const node of referralTree.nodes) {
      if (node.level >= 1 && node.level <= 12 && node.uid !== user.tradeEngineUid) {
        map.get(node.level)?.push(node);
      }
    }
    return map;
  }, [referralTree, user.tradeEngineUid]);

  const totalDownlineCount = useMemo(() => {
    let total = 0;
    downlineByLevel.forEach((arr) => {
      total += arr.length;
    });
    return total;
  }, [downlineByLevel]);

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Users className="w-6 h-6 text-[#F0B90B]" />
          <div>
            <h1 className="text-2xl font-bold text-[#EAECEF]">Referral UID &amp; Referral Link Table</h1>
            <p className="text-sm text-[#848E9C]">
              Share your Referral UID or Referral Link to build your 12-level network and earn ROI-on-ROI rewards when referrals invest in Wealth Plans.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('business_plan')}
              className="h-10 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <TrendingUp className="w-4 h-4" />
              <span>Open Wealth Plan</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Unlocked Level Tree</div>
          <div className="text-2xl font-extrabold font-mono text-[#F0B90B] mt-1">
            {unlockedLevels} / 12 Levels
          </div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">20% L1 Yield Share on Investments</div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Direct Referred Users</div>
          <div className="text-2xl font-extrabold font-mono text-[#EAECEF] mt-1">{directRefs}</div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">
            12-Lvl Downline IDs: <strong className="text-[#0ECB81]">{totalDownlineCount}</strong>
          </div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-xs text-[#848E9C]">Total Referral Commissions</div>
          <div className="text-2xl font-extrabold font-mono text-[#0ECB81] mt-1">
            {referralEarningsUsd.toFixed(2)} USDT
          </div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">
            Self Volume: {selfVolumeUsdt.toFixed(2)} USDT
          </div>
        </div>
      </div>

      {/* Referral Link & UID Summary Table */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#0ECB81]" />
            <h2 className="text-base font-bold text-[#EAECEF]">Your Referral Link &amp; UID Details</h2>
          </div>
          <span className="text-xs font-mono text-[#F0B90B]">50% Total 12-Level Distribution</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead className="bg-[#0B0E11]/70 text-[#848E9C] border-b border-[#2B3139] text-xs">
              <tr>
                <th className="text-left px-5 py-3.5 font-medium">Account Name</th>
                <th className="text-left px-4 py-3.5 font-medium">Your Referral UID</th>
                <th className="text-left px-4 py-3.5 font-medium">Direct Referral Promotion Link</th>
                <th className="text-left px-4 py-3.5 font-medium">Downline Team (L1–L12)</th>
                <th className="text-right px-5 py-3.5 font-medium">Quick Copy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/70">
              <tr className="hover:bg-[#2B3139]/20">
                <td className="px-5 py-4">
                  <div className="font-bold text-[#EAECEF]">{user.fullName}</div>
                  <div className="text-[11px] text-[#848E9C]">{user.email}</div>
                </td>
                <td className="px-4 py-4 font-mono font-extrabold text-[#F0B90B] whitespace-nowrap">
                  {user.tradeEngineUid}
                </td>
                <td className="px-4 py-4">
                  <input
                    type="text"
                    readOnly
                    value={referralLink}
                    className="w-full min-w-[240px] h-9 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                  />
                </td>
                <td className="px-4 py-4 font-mono text-xs text-[#0ECB81] whitespace-nowrap">
                  {directRefs} Direct · {totalDownlineCount} Total IDs
                </td>
                <td className="px-5 py-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="h-9 px-3 rounded-lg bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-[#EAECEF] font-bold text-xs inline-flex items-center gap-1.5"
                    >
                      {copiedUid ? <Check className="w-3.5 h-3.5 text-[#0ECB81]" /> : <Copy className="w-3.5 h-3.5 text-[#F0B90B]" />}
                      <span>{copiedUid ? 'Copied UID' : 'Copy UID'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="h-9 px-3.5 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs inline-flex items-center gap-1.5"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied Link' : 'Copy Referral Link'}</span>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* 12-Level ROI-on-ROI Commission Schedule Table */}
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#EAECEF]">12-Level Referral Sharing Commission Table</h2>
            <p className="text-xs text-[#848E9C]">
              Your Member ID (<strong className="font-mono text-[#F0B90B]">{user.tradeEngineUid}</strong>) and downline IDs placed across Levels 1–12.
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#0ECB81]">Commissions Credit on Real Investments Only</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Level</th>
                <th className="text-right px-4 py-3 font-medium">ROI-on-ROI Share</th>
                <th className="text-right px-4 py-3 font-medium">Qualification Rule</th>
                <th className="text-left px-4 py-3 font-medium">Downline Member IDs</th>
                <th className="text-right px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
              {LEVEL_COMMISSION_RULES.map((rule) => {
                const isOpen = rule.level <= unlockedLevels;
                const lvlMembers = downlineByLevel.get(rule.level) || [];
                return (
                  <tr key={rule.level} className="hover:bg-[#2B3139]/25">
                    <td className="px-5 py-3 font-bold text-[#EAECEF]">Level {rule.level}</td>
                    <td className="px-4 py-3 text-right font-bold text-[#F0B90B]">{rule.commissionPct}%</td>
                    <td className="px-4 py-3 text-right text-[#848E9C] font-sans">
                      {rule.minDirectReferrals} Direct Refs + {rule.minSelfVolumeUsdt} USDT Self
                    </td>
                    <td className="px-4 py-3">
                      {lvlMembers.length === 0 ? (
                        <span className="text-[#848E9C] font-sans">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {lvlMembers.map((m) => (
                            <span
                              key={m.userId}
                              title={`${m.fullName} (${m.uid}) · ${m.selfInvestmentUsdt.toFixed(2)} USDT`}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                m.legType === 'STRONGER_LEG'
                                  ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                                  : 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#F0B90B]'
                              }`}
                            >
                              {m.uid}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <span className={`font-bold ${isOpen ? 'text-[#0ECB81]' : 'text-[#848E9C]'}`}>
                        {isOpen ? 'OPEN' : 'LOCKED'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* 8. MORE OPTIONS */
export const MoreOptionsView: React.FC<{
  user: UserProfile;
  onNavigate: (route: AppRoute) => void;
  onLogout: () => void;
}> = ({ user, onNavigate, onLogout }) => {
  const quickLinks: Array<{ route: AppRoute; title: string; desc: string }> = [
    ...(user.role === 'SUPER_ADMIN' || user.tradeEngineUid === 'TE-ADMIN-0001'
      ? [
          {
            route: 'admin_backoffice' as AppRoute,
            title: 'Back Office Admin (Super UID)',
            desc: 'Level 1–12 Referral Genealogy, Yield Ledger, Investment Control & Full Infrastructure',
          },
        ]
      : []),
    { route: 'dashboard', title: 'Member Dashboard', desc: 'Bird’s-eye view of invested USDT, running cycle, withdrawals & complete business plan' },
    { route: 'assets', title: 'Assets & Wallets', desc: 'USDT deposits, withdrawals & portfolio balances' },
    { route: 'business_plan', title: 'Wealth Plan & Rank Plan', desc: '7D–56D Smart Yield Returns, 12-Level ROI-on-ROI & Ranks' },
    { route: 'terminal', title: 'Spot Terminal', desc: 'Limit, Market, Stop-Limit, OCO & Trailing Stop' },
    { route: 'futures', title: 'Futures Perpetual', desc: 'Up to 125x leverage Cross & Isolated margin' },
    { route: 'options', title: 'Options Chain', desc: 'USDT-settled Calls, Puts & live Greeks' },
    { route: 'p2p', title: 'P2P Escrow Desk', desc: 'Zero-fee P2P via Bank Wire, PayPal, Wise & SEPA' },
    { route: 'coaches', title: 'Strategy Coaches', desc: 'Copy top verified traders' },
    { route: 'price_pool', title: 'Price Pool', desc: '$250K leaderboard competition' },
    { route: 'reward_hub', title: 'Reward Hub', desc: 'Claim USDT & fee vouchers' },
    { route: 'kyc', title: 'KYC Verification', desc: `Status: ${user.kycStatus}` },
    { route: 'api_connect', title: 'API Connect', desc: 'Manage REST & bot keys' },
    { route: 'genealogy', title: 'Genealogy (12-Level Tree)', desc: 'Zoomable 12-level genealogy, member IDs & business details' },
    { route: 'invite_friends', title: 'Invite Friends & Referral UID', desc: `Referral UID ${user.tradeEngineUid}` },
  ];

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#848E9C]">
            {user.role === 'SUPER_ADMIN' ? 'Trade Engine Super Admin Account' : 'Trade Engine Public Account'}
          </div>
          <h1 className="text-xl font-bold text-[#EAECEF] mt-0.5">{user.fullName}</h1>
          <div className="text-xs font-mono text-[#F0B90B] mt-1">
            UID: {user.tradeEngineUid} · {user.email}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="px-4 py-2.5 rounded-xl bg-[#F6465D]/15 hover:bg-[#F6465D]/25 text-[#F6465D] text-xs font-bold inline-flex items-center gap-2 self-start sm:self-center"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {quickLinks.map((item) => (
          <button
            key={item.route}
            type="button"
            onClick={() => onNavigate(item.route)}
            className="bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] rounded-xl p-4 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#EAECEF]">{item.title}</span>
              <Award className="w-4 h-4 text-[#F0B90B]" />
            </div>
            <div className="text-xs text-[#848E9C] mt-1">{item.desc}</div>
          </button>
        ))}
      </div>
    </div>
  );
};
