import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  Ban,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flame,
  Handshake,
  KeyRound,
  Layers,
  Lock,
  MessageSquare,
  Network,
  RefreshCw,
  Repeat,
  Search,
  Settings2,
  ShieldCheck,
  Sliders,
  Terminal,
  Ticket,
  Trash2,
  Unlock,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminBackOfficeSnapshot,
  AdminUserSummary,
  BusinessPlanAdminConfig,
  InvestmentControlConfig,
  SupportCaseStatus,
} from '../types/trading';
import { apiFetch } from '../utils/api';
import { formatDateTime, formatPrice } from '../utils/format';
import { AdminBscTreasuryPanel } from './AdminBscTreasuryPanel';
import { InvestmentControlView } from './InfrastructureViews';
import { UidInput, formatUidWithPrefix } from './UidInput';

interface AdminBackOfficeViewProps {
  snapshot: AdminBackOfficeSnapshot | null;
  loading: boolean;
  error: string | null;
  activeTab?: AdminSectionTab;
  onTabChange?: (tab: AdminSectionTab) => void;
  onOpenMemberPanel?: () => void;
  onRefresh: (rootUid?: string) => Promise<void>;
  onSnapshotUpdated?: (snapshot: AdminBackOfficeSnapshot) => void;
  onManageUser: (payload: {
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
  }) => Promise<void>;
  onForceSettleYield: (targetUserId: string, orderId: string) => Promise<void>;
  onSaveGlobalPlan: (adminPatch: Partial<BusinessPlanAdminConfig>) => Promise<void>;
  investmentControl?: InvestmentControlConfig;
  onSaveInvestmentControl?: (patch: Partial<InvestmentControlConfig>) => Promise<void>;
  onResolveSupportCase?: (payload: {
    caseNumber: string;
    status: SupportCaseStatus;
    resolutionNote: string;
  }) => Promise<void>;
}

export type AdminSectionTab =
  | 'member_lookup'
  | 'referrals'
  | 'yield56'
  | 'bsc_treasury'
  | 'infrastructure'
  | 'users'
  | 'support_cases'
  | 'investment_control'
  | 'settings';

function formatLiveCountdown(maturesAtIso: string, nowMs: number): {
  text: string;
  matured: boolean;
} {
  const diff = new Date(maturesAtIso).getTime() - nowMs;
  if (diff <= 0) {
    return { text: '00d : 00h : 00m : 00s', matured: true };
  }
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    text: `${pad(days)}d : ${pad(hours)}h : ${pad(minutes)}m : ${pad(seconds)}s`,
    matured: false,
  };
}

export const AdminBackOfficeView: React.FC<AdminBackOfficeViewProps> = ({
  snapshot,
  loading,
  error,
  activeTab,
  onTabChange,
  onRefresh,
  onSnapshotUpdated,
  onManageUser,
  onForceSettleYield,
  onSaveGlobalPlan,
  investmentControl,
  onSaveInvestmentControl,
  onResolveSupportCase,
}) => {
  const [internalTab, setInternalTab] = useState<AdminSectionTab>('member_lookup');
  const tab = activeTab ?? internalTab;
  const selectTab = (next: AdminSectionTab) => {
    if (onTabChange) {
      onTabChange(next);
    } else {
      setInternalTab(next);
    }
  };
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<number | 'ALL'>('ALL');
  const [yieldFilter, setYieldFilter] = useState<'56D' | '28D' | '14D' | '7D' | 'ALL'>('56D');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [creditAmounts, setCreditAmounts] = useState<Record<string, string>>({});
  const [userSearch, setUserSearch] = useState('');
  const [userSearchMode, setUserSearchMode] = useState<'uid' | 'all'>('uid');
  const [kycOnlyFilter, setKycOnlyFilter] = useState(false);
  const [blockedOnlyFilter, setBlockedOnlyFilter] = useState(false);
  const [blockModalUser, setBlockModalUser] = useState<AdminUserSummary | null>(null);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [uidLookupInput, setUidLookupInput] = useState('');
  const [uidLookupMode, setUidLookupMode] = useState<'uid' | 'contact'>('uid');
  const [activeLookupUid, setActiveLookupUid] = useState<string>('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [showMemberPassword, setShowMemberPassword] = useState(true);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [dossierUsdtAmount, setDossierUsdtAmount] = useState('100');
  const [inspectedKycUser, setInspectedKycUser] = useState<AdminUserSummary | null>(null);
  const [kycDocsCache, setKycDocsCache] = useState<
    Record<
      string,
      {
        frontDocumentDataUrl?: string;
        backDocumentDataUrl?: string;
        frontDocumentName?: string;
        backDocumentName?: string;
      }
    >
  >({});
  const [kycDocsLoading, setKycDocsLoading] = useState(false);
  const [usersPage, setUsersPage] = useState(1);
  const USERS_PER_PAGE = 50;
  const [rejectReason, setRejectReason] = useState('');
  const [resetPasswordUser, setResetPasswordUser] = useState<AdminUserSummary | null>(null);
  const [modalNewPassword, setModalNewPassword] = useState('');
  const [modalConfirmPassword, setModalConfirmPassword] = useState('');
  const [showModalPassword, setShowModalPassword] = useState(true);
  const [modalPasswordError, setModalPasswordError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [planDraft, setPlanDraft] = useState<BusinessPlanAdminConfig | null>(
    snapshot?.globalBusinessPlanAdmin || null
  );
  const [caseStatusFilter, setCaseStatusFilter] = useState<'ALL' | SupportCaseStatus>('ALL');
  const [caseDrafts, setCaseDrafts] = useState<
    Record<string, { status: SupportCaseStatus; note: string }>
  >({});
  const [adminPwMethod, setAdminPwMethod] = useState<'CURRENT_PASSWORD' | 'RESET_KEY'>('CURRENT_PASSWORD');
  const [adminCurrentPw, setAdminCurrentPw] = useState('');
  const [adminResetVarKey, setAdminResetVarKey] = useState('');
  const [adminNextPw, setAdminNextPw] = useState('');
  const [adminConfirmPw, setAdminConfirmPw] = useState('');
  const [adminPwStatus, setAdminPwStatus] = useState<{
    envPasswordOverrideActive: boolean;
    resetKeyConfigured: boolean;
  } | null>(null);
  const [dataResetStatus, setDataResetStatus] = useState<{
    resetKeyConfigured: boolean;
    variableName: string;
  } | null>(null);
  const [adminDataResetMode, setAdminDataResetMode] = useState<
    'RESET_MEMBER_DATA' | 'DELETE_MEMBER_ACCOUNT' | 'COMPLETE_PLATFORM_RESET'
  >('RESET_MEMBER_DATA');
  const [adminDataResetUid, setAdminDataResetUid] = useState('');
  const [adminDataResetKey, setAdminDataResetKey] = useState('');
  const [adminDataResetConfirm, setAdminDataResetConfirm] = useState('');
  const [adminResetPlatformConfigs, setAdminResetPlatformConfigs] = useState(false);

  useEffect(() => {
    if (tab !== 'settings') return;
    let active = true;
    apiFetch<{ envPasswordOverrideActive: boolean; resetKeyConfigured: boolean }>(
      '/api/auth/admin-reset/status'
    )
      .then((res) => {
        if (active) setAdminPwStatus(res);
      })
      .catch(() => undefined);
    apiFetch<{ resetKeyConfigured: boolean; variableName: string }>('/api/data-reset/status')
      .then((res) => {
        if (active) setDataResetStatus(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [tab]);

  const handleAdminSelfPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (adminNextPw.length < 8) {
      setFeedback({ type: 'err', text: 'New Super Admin password must be at least 8 characters.' });
      return;
    }
    if (adminNextPw !== adminConfirmPw) {
      setFeedback({ type: 'err', text: 'New Password and Confirm Password do not match.' });
      return;
    }
    setBusyKey('admin-pw-reset');
    try {
      const res = await apiFetch<{ ok: true; tradeEngineUid: string }>(
        '/api/admin/password/reset',
        {
          method: 'POST',
          body: JSON.stringify({
            method: adminPwMethod,
            currentPassword: adminPwMethod === 'CURRENT_PASSWORD' ? adminCurrentPw : undefined,
            resetKey: adminPwMethod === 'RESET_KEY' ? adminResetVarKey.trim() : undefined,
            newPassword: adminNextPw,
            confirmPassword: adminConfirmPw,
          }),
        }
      );
      setFeedback({
        type: 'ok',
        text: `Super Admin (${res.tradeEngineUid}) password updated. Active sessions were rotated cleanly.`,
      });
      setAdminCurrentPw('');
      setAdminResetVarKey('');
      setAdminNextPw('');
      setAdminConfirmPw('');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update Super Admin password.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleGoogleAuthenticator = async (nextEnabled: boolean) => {
    setBusyKey('toggle-google-auth');
    setFeedback(null);
    try {
      const res = await apiFetch<{
        googleAuthenticatorEnabled: boolean;
        snapshot: AdminBackOfficeSnapshot;
      }>('/api/admin/security/authenticator-toggle', {
        method: 'POST',
        body: JSON.stringify({
          enabled: nextEnabled,
          rootUid: snapshot?.selectedRootUid,
        }),
      });
      if (onSnapshotUpdated && res.snapshot) {
        onSnapshotUpdated(res.snapshot);
      } else {
        await onRefresh(snapshot?.selectedRootUid);
      }
      setFeedback({
        type: 'ok',
        text: res.googleAuthenticatorEnabled
          ? 'Google Authenticator is now ENABLED and visible across all Member Panels.'
          : 'Google Authenticator is now DISABLED and hidden from all Member Panels.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update Google Authenticator visibility.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdminPlatformDataReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const expectedConfirm =
      adminDataResetMode === 'COMPLETE_PLATFORM_RESET'
        ? 'COMPLETE RESET'
        : adminDataResetMode === 'DELETE_MEMBER_ACCOUNT'
        ? 'DELETE ACCOUNT'
        : 'RESET MEMBER';
    if (adminDataResetConfirm.trim().toUpperCase() !== expectedConfirm) {
      setFeedback({
        type: 'err',
        text: `Please type "${expectedConfirm}" in the confirmation box to proceed.`,
      });
      return;
    }
    if (
      (adminDataResetMode === 'RESET_MEMBER_DATA' ||
        adminDataResetMode === 'DELETE_MEMBER_ACCOUNT') &&
      !adminDataResetUid.trim()
    ) {
      setFeedback({
        type: 'err',
        text: 'Please enter the target Member UID (e.g., 12345678 or TE-12345678).',
      });
      return;
    }
    setBusyKey('admin-data-reset');
    try {
      const res = await apiFetch<{
        mode: string;
        summary: string;
        affectedAccounts: number;
        snapshot: AdminBackOfficeSnapshot;
      }>('/api/admin/data-reset', {
        method: 'POST',
        body: JSON.stringify({
          resetKey: adminDataResetKey.trim(),
          mode: adminDataResetMode,
          targetUid: adminDataResetUid.trim() || undefined,
          resetPlatformConfigs: adminResetPlatformConfigs,
          confirmText: adminDataResetConfirm.trim(),
        }),
      });
      if (onSnapshotUpdated && res.snapshot) {
        onSnapshotUpdated(res.snapshot);
      } else {
        await onRefresh();
      }
      if (adminDataResetMode === 'COMPLETE_PLATFORM_RESET') {
        setActiveLookupUid('');
        setUidLookupInput('');
        setLookupError(null);
        setInspectedKycUser(null);
        setKycDocsCache({});
        setUsersPage(1);
      }
      setAdminDataResetKey('');
      setAdminDataResetConfirm('');
      setAdminDataResetUid('');
      setFeedback({
        type: 'ok',
        text: res.summary,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to perform platform data reset.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  useEffect(() => {
    if (tab !== 'yield56') return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [tab]);

  useEffect(() => {
    setUsersPage(1);
  }, [userSearch, userSearchMode, kycOnlyFilter, blockedOnlyFilter]);

  useEffect(() => {
    if (!inspectedKycUser) return;
    const uid = inspectedKycUser.uid;
    if (
      inspectedKycUser.kyc?.frontDocumentDataUrl ||
      inspectedKycUser.kyc?.backDocumentDataUrl ||
      kycDocsCache[uid]
    ) {
      return;
    }
    if (!inspectedKycUser.kyc?.hasFrontDocument && !inspectedKycUser.kyc?.hasBackDocument) {
      return;
    }
    let active = true;
    setKycDocsLoading(true);
    apiFetch<{
      frontDocumentDataUrl?: string;
      backDocumentDataUrl?: string;
      frontDocumentName?: string;
      backDocumentName?: string;
    }>(`/api/admin/member/${encodeURIComponent(uid)}/kyc-documents`)
      .then((docs) => {
        if (!active) return;
        setKycDocsCache((prev) => ({ ...prev, [uid]: docs }));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setKycDocsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inspectedKycUser, kycDocsCache]);

  const filteredDirectoryUsers = useMemo(() => {
    if (!snapshot) return [];
    const q = userSearch.trim().toLowerCase();
    return snapshot.users.filter((u) => {
      const hasAnyDoc = Boolean(
        u.kyc?.hasFrontDocument ||
          u.kyc?.hasBackDocument ||
          u.kyc?.frontDocumentDataUrl ||
          u.kyc?.backDocumentDataUrl
      );
      if (kycOnlyFilter && u.kycStatus !== 'PENDING' && !hasAnyDoc) {
        return false;
      }
      if (blockedOnlyFilter && !u.isBlocked) {
        return false;
      }
      if (!q) return true;
      if (userSearchMode === 'uid') {
        const uidUpper = u.uid.toUpperCase();
        return (
          uidUpper.includes(q.toUpperCase()) ||
          (q === '0001' && uidUpper === 'TE-ADMIN-0001')
        );
      }
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.fullMobile || '').toLowerCase().includes(q) ||
        (u.mobileNumber || '').toLowerCase().includes(q)
      );
    });
  }, [snapshot, kycOnlyFilter, blockedOnlyFilter, userSearch, userSearchMode]);

  const totalUsersPages = Math.max(1, Math.ceil(filteredDirectoryUsers.length / USERS_PER_PAGE));
  const safeUsersPage = Math.min(usersPage, totalUsersPages);
  const paginatedDirectoryUsers = useMemo(() => {
    const start = (safeUsersPage - 1) * USERS_PER_PAGE;
    return filteredDirectoryUsers.slice(start, start + USERS_PER_PAGE);
  }, [filteredDirectoryUsers, safeUsersPage]);

  useEffect(() => {
    if (snapshot?.globalBusinessPlanAdmin) {
      setPlanDraft(snapshot.globalBusinessPlanAdmin);
    }
  }, [snapshot?.globalBusinessPlanAdmin]);

  if (!snapshot && loading) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-12 text-center text-sm text-[#848E9C]">
        Loading Trade Engine Super Admin Back Office Infrastructure...
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-[#181A20] border border-[#F6465D]/40 rounded-2xl p-6 space-y-3">
          <div className="text-base font-bold text-[#F6465D]">
            Back Office Authorization Required
          </div>
          <p className="text-xs text-[#848E9C]">
            {error || 'Sign in using the Super Admin UID and password to access complete Trade Engine infrastructure.'}
          </p>
        </div>
      </div>
    );
  }

  const metrics = snapshot.platformMetrics;
  const visibleNodes =
    selectedLevelFilter === 'ALL'
      ? snapshot.referralLevels
      : snapshot.referralLevels.filter((n) => n.level === selectedLevelFilter);

  const yield56Rows = snapshot.yieldAllReport.filter((r) => r.cycleDays === 56);
  const yield28Rows = snapshot.yieldAllReport.filter((r) => r.cycleDays === 28);
  const yield14Rows = snapshot.yieldAllReport.filter((r) => r.cycleDays === 14);
  const yield7Rows = snapshot.yieldAllReport.filter((r) => r.cycleDays === 7);

  const visibleYieldRows =
    yieldFilter === '56D'
      ? yield56Rows
      : yieldFilter === '28D'
      ? yield28Rows
      : yieldFilter === '14D'
      ? yield14Rows
      : yieldFilter === '7D'
      ? yield7Rows
      : snapshot.yieldAllReport;

  const runUserAction = async (
    targetUserId: string,
    action:
      | 'APPROVE_KYC'
      | 'REJECT_KYC'
      | 'CREDIT_USDT'
      | 'DEBIT_USDT'
      | 'SET_PASSWORD'
      | 'BLOCK_USER'
      | 'UNBLOCK_USER',
    amount?: number,
    reason?: string,
    newPassword?: string
  ) => {
    setBusyKey(`${targetUserId}:${action}`);
    setFeedback(null);
    try {
      await onManageUser({ targetUserId, action, amount, reason, newPassword });
      setFeedback({
        type: 'ok',
        text:
          action === 'SET_PASSWORD'
            ? 'Member password reset successfully. Active member sessions have been invalidated.'
            : action === 'BLOCK_USER'
            ? 'Account blocked successfully. All transactions, deposits, withdrawals, and Wealth Plan auto-withdrawals are now disabled for this ID.'
            : action === 'UNBLOCK_USER'
            ? 'Account unblocked successfully. Transactions, deposits, withdrawals, and Wealth Plan operations are restored.'
            : `Admin action (${action}) applied successfully.`,
      });
      if (action === 'SET_PASSWORD') {
        setNewPasswordInput('');
        setResetPasswordUser(null);
        setModalNewPassword('');
        setModalConfirmPassword('');
        setModalPasswordError(null);
      }
      if (action === 'BLOCK_USER' || action === 'UNBLOCK_USER') {
        setBlockModalUser(null);
        setBlockReasonInput('');
      }
      if (inspectedKycUser && inspectedKycUser.userId === targetUserId) {
        setInspectedKycUser(null);
        setRejectReason('');
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Admin action failed.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const generateStrongMemberPassword = () => {
    const num = Math.floor(1000 + Math.random() * 9000);
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let suffix = '';
    for (let i = 0; i < 4; i += 1) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    return `TE@${num}${suffix}!`;
  };

  const openResetPasswordModal = (u: AdminUserSummary) => {
    setResetPasswordUser(u);
    setModalNewPassword('');
    setModalConfirmPassword('');
    setModalPasswordError(null);
    setShowModalPassword(true);
  };

  const handleModalPasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordUser) return;
    const trimmed = modalNewPassword.trim();
    if (trimmed.length < 6) {
      setModalPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (trimmed !== modalConfirmPassword.trim()) {
      setModalPasswordError('New Password and Confirm Password do not match.');
      return;
    }
    setModalPasswordError(null);
    await runUserAction(resetPasswordUser.userId, 'SET_PASSWORD', undefined, undefined, trimmed);
  };

  const handleExportUsersExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const rows = snapshot.users.map((u, idx) => ({
        '#': idx + 1,
        'User ID (UID)': u.uid,
        'Full Name': u.fullName,
        'Email ID': u.email,
        'Mobile Number': u.fullMobile || u.mobileNumber || '—',
        'Sponsor UID': u.referredByUid || 'Direct Root',
        Role: u.role,
        'Account Status': u.isBlocked ? 'BLOCKED' : 'ACTIVE',
        'KYC Status': u.kycStatus,
        'Self Investment (USDT)': Number(u.selfInvestmentUsdt.toFixed(2)),
        'Direct Referrals': u.directReferrals,
        'Joined Date': formatDateTime(u.createdAt),
      }));

      const worksheet = XLSX.utils.json_to_sheet(rows);
      worksheet['!cols'] = [
        { wch: 5 },
        { wch: 16 },
        { wch: 24 },
        { wch: 30 },
        { wch: 18 },
        { wch: 16 },
        { wch: 14 },
        { wch: 13 },
        { wch: 22 },
        { wch: 16 },
        { wch: 24 },
      ];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Registered Users');

      const wbArray = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbArray], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `TradeEngine_Users_${dateStamp}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      setFeedback({
        type: 'ok',
        text: `Exported ${rows.length} user record(s) (User ID, Email ID, Mobile Number) to TradeEngine_Users_${dateStamp}.xlsx.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to export Excel file.',
      });
    }
  };

  const handleLookupUidSubmit = (e?: React.FormEvent, explicitUid?: string) => {
    if (e) e.preventDefault();
    const raw = (explicitUid ?? uidLookupInput).trim();
    if (!raw) {
      setLookupError(
        uidLookupMode === 'uid' && !explicitUid
          ? 'Please enter the numeric digits of a registered member UID.'
          : 'Please enter a registered member UID, email, or mobile number.'
      );
      return;
    }
    const cleanUpper = raw.toUpperCase();
    const cleanLower = raw.toLowerCase();
    const isAdminAlias = cleanUpper === 'TE-0001' || cleanUpper === '0001';
    const match = snapshot.users.find(
      (u) =>
        u.uid.toUpperCase() === cleanUpper ||
        (isAdminAlias && u.uid.toUpperCase() === 'TE-ADMIN-0001') ||
        u.email.toLowerCase() === cleanLower ||
        (u.fullMobile || '').toLowerCase() === cleanLower ||
        (u.mobileNumber || '').toLowerCase() === cleanLower
    );
    if (!match) {
      setLookupError(`No registered member found matching "${raw}". Check the UID and try again.`);
      return;
    }
    setLookupError(null);
    setUidLookupInput(
      uidLookupMode === 'uid' ? formatUidWithPrefix(match.uid) : match.uid
    );
    setActiveLookupUid(match.uid);
    selectTab('member_lookup');
  };

  const inspectedMember =
    snapshot.users.find((u) => u.uid.toUpperCase() === activeLookupUid.toUpperCase()) ||
    snapshot.users.find((u) => u.role !== 'SUPER_ADMIN') ||
    snapshot.users[0] ||
    null;

  const handleSettleRow = async (targetUserId: string, orderId: string) => {
    setBusyKey(orderId);
    setFeedback(null);
    try {
      await onForceSettleYield(targetUserId, orderId);
      setFeedback({
        type: 'ok',
        text: 'Smart Yield Returns position settled directly to user initiator USDT wallet.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Settlement failed.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planDraft) return;
    setBusyKey('save-plan');
    setFeedback(null);
    try {
      await onSaveGlobalPlan(planDraft);
      setFeedback({
        type: 'ok',
        text: 'Global Business Plan, Silver Rank & 10% Admin Deduction saved across all accounts.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save global business plan.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleResolveCaseSubmit = async (caseNumber: string, defaultStatus: SupportCaseStatus, defaultNote: string) => {
    if (!onResolveSupportCase) return;
    const draft = caseDrafts[caseNumber];
    const status = draft?.status || defaultStatus;
    const resolutionNote = (draft?.note ?? defaultNote).trim();
    setBusyKey(`case:${caseNumber}`);
    setFeedback(null);
    try {
      await onResolveSupportCase({ caseNumber, status, resolutionNote });
      setFeedback({
        type: 'ok',
        text: `Support Case ${caseNumber} updated to ${status}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Unable to update case ${caseNumber}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 py-5 space-y-5">
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Platform Infrastructure KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 font-mono tabular-nums">
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-[11px] font-sans text-[#848E9C]">Registered Users</div>
          <div className="text-xl font-extrabold text-[#EAECEF] mt-1">{metrics.totalUsers}</div>
          <div className="text-[11px] text-[#0ECB81] mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>{metrics.verifiedKycUsers} KYC Verified</span>
            {(metrics.blockedUsers ?? 0) > 0 && (
              <span className="text-[#F6465D] font-bold">· {metrics.blockedUsers} Blocked</span>
            )}
          </div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-[11px] font-sans text-[#848E9C]">Platform USDT Liquidity</div>
          <div className="text-xl font-extrabold text-[#0ECB81] mt-1">
            ${metrics.totalUsdtLiquidity.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">{metrics.totalWalletTransactions} Wallet TXs</div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-[11px] font-sans text-[#848E9C]">56-Day Yield Pool</div>
          <div className="text-xl font-extrabold text-[#F0B90B] mt-1">
            {metrics.totalYield56DayUsdt.toLocaleString()} USDT
          </div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">{metrics.activeYieldPositions} Active Locks</div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-[11px] font-sans text-[#848E9C]">Spot & AI Bot Volume</div>
          <div className="text-xl font-extrabold text-[#EAECEF] mt-1">
            ${metrics.totalSpotVolumeUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">{metrics.totalSpotAndBotOrders} Orders</div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-[11px] font-sans text-[#848E9C]">Derivatives & P2P</div>
          <div className="text-xl font-extrabold text-[#EAECEF] mt-1">
            {metrics.activeFuturesPositions + metrics.activeOptionsPositions + metrics.totalP2POrders}
          </div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">
            {metrics.activeFuturesPositions} Perp · {metrics.activeOptionsPositions} Opt · {metrics.totalP2POrders} P2P
          </div>
        </div>
        <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4">
          <div className="text-[11px] font-sans text-[#848E9C]">Referral Sponsorships</div>
          <div className="text-xl font-extrabold text-[#0ECB81] mt-1">{metrics.totalReferralLinks}</div>
          <div className="text-[11px] text-[#848E9C] mt-0.5">Active Multi-Level Links</div>
        </div>
      </section>

      {/* Quick Registered Member UID A–Z Lookup Bar */}
      <form
        onSubmit={(e) => handleLookupUidSubmit(e)}
        className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
      >
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-[#F0B90B] uppercase tracking-wider">
            Registered Member UID Lookup (Complete A–Z Dossier)
          </div>
          <div className="text-xs text-[#848E9C]">
            Enter numeric member UID digits (TE- prefix locked), or search by Email / Mobile, or export all User ID, Email ID, and Mobile details to Excel.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center p-0.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setUidLookupMode('uid');
                setUidLookupInput('');
                setLookupError(null);
              }}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                uidLookupMode === 'uid' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              UID
            </button>
            <button
              type="button"
              onClick={() => {
                setUidLookupMode('contact');
                setUidLookupInput('');
                setLookupError(null);
              }}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                uidLookupMode === 'contact' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Email / Mobile
            </button>
          </div>
          {uidLookupMode === 'uid' ? (
            <UidInput
              value={uidLookupInput}
              onChange={setUidLookupInput}
              placeholder="71210731"
              className="w-full sm:w-52 h-10"
            />
          ) : (
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={uidLookupInput}
                onChange={(e) => setUidLookupInput(e.target.value)}
                placeholder="Enter Email ID or Mobile"
                className="w-full h-10 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-xs font-mono text-[#EAECEF] outline-none"
              />
            </div>
          )}
          <select
            aria-label="Quick select registered member UID"
            value={inspectedMember?.uid || ''}
            onChange={(e) => handleLookupUidSubmit(undefined, e.target.value)}
            className="h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-xl text-xs font-mono text-[#EAECEF] outline-none max-w-[210px]"
          >
            {snapshot.users.map((u) => (
              <option key={u.userId} value={u.uid}>
                {u.uid} — {u.fullName}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="h-10 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-xs whitespace-nowrap"
          >
            Lookup UID (A–Z)
          </button>
          <button
            type="button"
            onClick={handleExportUsersExcel}
            className="h-10 px-3.5 rounded-xl bg-[#0ECB81]/15 hover:bg-[#0ECB81]/25 border border-[#0ECB81]/40 text-[#0ECB81] font-bold text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Excel (.xlsx)</span>
          </button>
        </div>
      </form>

      {lookupError && (
        <div className="px-4 py-3 rounded-xl border border-[#F6465D]/40 bg-[#F6465D]/10 text-xs text-[#F6465D] flex items-center justify-between">
          <span>{lookupError}</span>
          <button type="button" onClick={() => setLookupError(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Back Office Section Navigation */}
      <nav className="flex flex-wrap items-center gap-2 pb-3 border-b border-[#2B3139]">
        {[
          { id: 'member_lookup' as AdminSectionTab, label: 'Member UID Lookup (A–Z)', icon: Search, accent: 'gold' },
          {
            id: 'bsc_treasury' as AdminSectionTab,
            label: `BSC Treasury & T-1 Payouts (${
              (snapshot.yieldAllReport || []).filter(
                (r) =>
                  r.status === 'ACTIVE' &&
                  new Date(r.maturesAt).getTime() - Date.now() <= 86_400_000
              ).length
            } Due)`,
            icon: Wallet,
            accent: 'green',
          },
          { id: 'referrals' as AdminSectionTab, label: 'Level-Wise Referrals (1–12)', icon: Network, accent: 'gold' },
          { id: 'yield56' as AdminSectionTab, label: 'Cycle Reports (56D · 28D · 14D · 7D)', icon: Clock, accent: 'gold' },
          { id: 'infrastructure' as AdminSectionTab, label: 'Complete Engine Infrastructure', icon: Activity, accent: 'gold' },
          { id: 'users' as AdminSectionTab, label: 'Users, KYC & Wallets', icon: Users, accent: 'gold' },
          {
            id: 'support_cases' as AdminSectionTab,
            label: `Support Cases (${(snapshot.supportCases || []).filter((c) => c.status !== 'RESOLVED').length} Open)`,
            icon: Ticket,
            accent: 'gold',
          },
          { id: 'investment_control' as AdminSectionTab, label: 'Investment Control', icon: Sliders, accent: 'gold' },
          { id: 'settings' as AdminSectionTab, label: 'Plan & Admin Options', icon: Settings2, accent: 'gold' },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          const isGreen = item.accent === 'green';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`px-3.5 py-2 rounded-xl border text-xs sm:text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? isGreen
                    ? 'bg-[#0ECB81] border-[#0ECB81] text-[#0B0E11] font-extrabold shadow-sm'
                    : 'bg-[#F0B90B] border-[#F0B90B] text-[#0B0E11] font-extrabold shadow-sm'
                  : isGreen
                  ? 'bg-[#0ECB81]/15 border-[#0ECB81]/70 text-[#0ECB81] hover:bg-[#0ECB81]/25 hover:border-[#0ECB81] font-bold'
                  : 'bg-[#F0B90B]/15 border-[#F0B90B]/60 text-[#F0B90B] hover:bg-[#F0B90B]/25 hover:border-[#F0B90B] font-bold'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* TAB 0: MEMBER UID COMPLETE A-Z DOSSIER */}
      {tab === 'member_lookup' && inspectedMember && (
        <div className="space-y-5">
          {/* Member Identity Banner */}
          <div
            className={`bg-[#181A20] border rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
              inspectedMember.isBlocked ? 'border-[#F6465D]/60' : 'border-[#F0B90B]/35'
            }`}
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] font-bold">
                  UID: {inspectedMember.uid}
                </span>
                <span className="text-[#0ECB81] font-bold">{inspectedMember.role}</span>
                {inspectedMember.isBlocked ? (
                  <span className="px-2 py-0.5 rounded bg-[#F6465D]/20 text-[#F6465D] font-extrabold inline-flex items-center gap-1">
                    <Ban className="w-3 h-3" />
                    BLOCKED
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] font-bold">
                    ACTIVE
                  </span>
                )}
                <span className="text-[#474D57]">·</span>
                <span className="text-[#848E9C]">Joined {formatDateTime(inspectedMember.createdAt)}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#EAECEF]">
                {inspectedMember.fullName}
              </h2>
              <div className="text-xs font-mono text-[#848E9C]">
                Email: <span className="text-[#EAECEF]">{inspectedMember.email}</span>
                {inspectedMember.fullMobile && (
                  <>
                    {' '}
                    · Mobile: <span className="text-[#F0B90B]">{inspectedMember.fullMobile}</span>
                  </>
                )}
              </div>
              {inspectedMember.isBlocked && (
                <div className="text-[11px] font-mono text-[#F6465D] pt-1">
                  Account Blocked{inspectedMember.blockedAt ? ` on ${formatDateTime(inspectedMember.blockedAt)}` : ''}
                  {inspectedMember.blockedReason ? ` — ${inspectedMember.blockedReason}` : ''}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {inspectedMember.role !== 'SUPER_ADMIN' && (
                inspectedMember.isBlocked ? (
                  <button
                    type="button"
                    disabled={busyKey === `${inspectedMember.userId}:UNBLOCK_USER`}
                    onClick={() => runUserAction(inspectedMember.userId, 'UNBLOCK_USER')}
                    className="h-9 px-3.5 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 disabled:opacity-50 text-xs font-extrabold text-[#0B0E11] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Unlock className="w-4 h-4" />
                    <span>
                      {busyKey === `${inspectedMember.userId}:UNBLOCK_USER`
                        ? 'Unblocking...'
                        : 'Unblock Account'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyKey === `${inspectedMember.userId}:BLOCK_USER`}
                    onClick={() => {
                      setBlockModalUser(inspectedMember);
                      setBlockReasonInput('');
                    }}
                    className="h-9 px-3.5 rounded-xl bg-[#F6465D] hover:bg-[#F6465D]/90 disabled:opacity-50 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                    <span>Block Account</span>
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => {
                  selectTab('referrals');
                  onRefresh(inspectedMember.uid);
                }}
                className="h-9 px-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] hover:border-[#F0B90B] text-xs font-bold text-[#F0B90B] inline-flex items-center gap-1.5"
              >
                <Network className="w-4 h-4" />
                <span>Trace 12-Level Tree ({inspectedMember.totalDownlineCount})</span>
              </button>
              {(inspectedMember.kyc?.hasFrontDocument ||
                inspectedMember.kyc?.hasBackDocument ||
                inspectedMember.kyc?.frontDocumentDataUrl ||
                inspectedMember.kyc?.backDocumentDataUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    setInspectedKycUser(inspectedMember);
                    setRejectReason('');
                  }}
                  className="h-9 px-3.5 rounded-xl bg-[#0ECB81]/15 hover:bg-[#0ECB81]/25 text-xs font-bold text-[#0ECB81] inline-flex items-center gap-1.5"
                >
                  <Eye className="w-4 h-4" />
                  <span>Inspect KYC Docs</span>
                </button>
              )}
            </div>
          </div>

          {/* 11-Point Complete A-Z Member Information Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {/* 1. UID Number */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-[#848E9C] uppercase">1. UID Number &amp; Contact</div>
              <div className="text-lg font-mono font-extrabold text-[#F0B90B]">{inspectedMember.uid}</div>
              <div className="text-xs text-[#848E9C] font-mono">
                Referral Code: <span className="text-[#EAECEF]">{inspectedMember.referralCode}</span>
              </div>
              <div className="text-xs text-[#848E9C] font-mono">
                Mobile: <span className="text-[#EAECEF]">{inspectedMember.fullMobile || '—'}</span>
              </div>
            </div>

            {/* 2. Self Investment Amount */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-[#848E9C] uppercase">2. Amount of Self Investment Made</div>
              <div className="text-lg font-mono font-extrabold text-[#0ECB81]">
                {inspectedMember.selfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
              </div>
              <div className="text-xs text-[#848E9C] font-mono">
                Total Yield Deposits: <span className="text-[#EAECEF]">{inspectedMember.totalDepositedCyclesUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT</span>
              </div>
              <div className="text-xs text-[#848E9C] font-mono">
                Active 56D Pool: <span className="text-[#EAECEF]">{inspectedMember.active56DayPrincipalUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT ({inspectedMember.active56DayCount})</span>
              </div>
            </div>

            {/* 3. Referred By Whom */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-[#848E9C] uppercase">3. Referred By Whom</div>
              {inspectedMember.referredByUid ? (
                <>
                  <div className="text-base font-bold text-[#EAECEF]">
                    {inspectedMember.sponsorName || 'Registered Sponsor'}
                  </div>
                  <div className="text-xs font-mono text-[#F0B90B]">
                    Sponsor UID: {inspectedMember.referredByUid}
                  </div>
                  <div className="text-xs font-mono text-[#848E9C]">
                    {inspectedMember.sponsorEmail || ''}
                    {inspectedMember.sponsorFullMobile ? ` · ${inspectedMember.sponsorFullMobile}` : ''}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-base font-bold text-[#EAECEF]">Direct / Platform Root</div>
                  <div className="text-xs text-[#848E9C]">Joined directly without a sponsor UID</div>
                </>
              )}
            </div>

            {/* 4. KYC Details Status */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#848E9C] uppercase">4. KYC Details Status</span>
                <span
                  className={`text-xs font-mono font-extrabold ${
                    inspectedMember.kycStatus === 'VERIFIED'
                      ? 'text-[#0ECB81]'
                      : inspectedMember.kycStatus === 'PENDING'
                      ? 'text-[#F0B90B]'
                      : 'text-[#F6465D]'
                  }`}
                >
                  {inspectedMember.kycStatus} (Tier {inspectedMember.kyc?.tier ?? 0})
                </span>
              </div>
              <div className="text-xs text-[#848E9C] font-mono">
                Doc: <span className="text-[#EAECEF]">{inspectedMember.kyc?.documentType || '—'}</span> ·{' '}
                {inspectedMember.kyc?.country || '—'} · ••••{inspectedMember.kyc?.documentLast4 || '0000'}
              </div>
              <div className="text-xs text-[#848E9C] font-mono">
                Front:{' '}
                <span
                  className={
                    inspectedMember.kyc?.hasFrontDocument || inspectedMember.kyc?.frontDocumentDataUrl
                      ? 'text-[#0ECB81]'
                      : 'text-[#848E9C]'
                  }
                >
                  {inspectedMember.kyc?.hasFrontDocument || inspectedMember.kyc?.frontDocumentDataUrl
                    ? 'Uploaded'
                    : 'None'}
                </span>{' '}
                · Back:{' '}
                <span
                  className={
                    inspectedMember.kyc?.hasBackDocument || inspectedMember.kyc?.backDocumentDataUrl
                      ? 'text-[#0ECB81]'
                      : 'text-[#848E9C]'
                  }
                >
                  {inspectedMember.kyc?.hasBackDocument || inspectedMember.kyc?.backDocumentDataUrl
                    ? 'Uploaded'
                    : 'None'}
                </span>
              </div>
              <div className="text-[11px] font-mono text-[#848E9C] space-y-0.5 pt-1 border-t border-[#2B3139]/70">
                <div>
                  Auth (TOTP): <span className={inspectedMember.kyc?.authenticatorEnabled ? 'text-[#0ECB81]' : 'text-[#848E9C]'}>{inspectedMember.kyc?.authenticatorEnabled ? 'Linked' : 'Off'}</span>
                </div>
                <div className="truncate">
                  BP20: <span className="text-[#EAECEF]">{inspectedMember.kyc?.bep20WalletAddress || '—'}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {(inspectedMember.kyc?.hasFrontDocument ||
                  inspectedMember.kyc?.hasBackDocument ||
                  inspectedMember.kyc?.frontDocumentDataUrl ||
                  inspectedMember.kyc?.backDocumentDataUrl) && (
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedKycUser(inspectedMember);
                      setRejectReason('');
                    }}
                    className="px-2.5 py-1 rounded bg-[#2B3139] hover:bg-[#363C46] text-[11px] font-bold text-[#EAECEF]"
                  >
                    View Front &amp; Back
                  </button>
                )}
                {inspectedMember.kycStatus !== 'VERIFIED' && (
                  <button
                    type="button"
                    disabled={busyKey === `${inspectedMember.userId}:APPROVE_KYC`}
                    onClick={() => runUserAction(inspectedMember.userId, 'APPROVE_KYC')}
                    className="px-2.5 py-1 rounded bg-[#0ECB81]/15 hover:bg-[#0ECB81]/25 text-[11px] font-bold text-[#0ECB81]"
                  >
                    Approve KYC
                  </button>
                )}
              </div>
            </div>

            {/* 5. USDT Balance */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#848E9C] uppercase">5. USDT Balance</span>
                <Wallet className="w-4 h-4 text-[#0ECB81]" />
              </div>
              <div className="text-lg font-mono font-extrabold text-[#EAECEF]">
                {inspectedMember.usdtFree.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })} USDT
              </div>
              <div className="text-xs font-mono text-[#848E9C]">
                Locked in Orders: <span className="text-[#EAECEF]">{inspectedMember.usdtLocked.toFixed(2)} USDT</span>
              </div>
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="number"
                  min={1}
                  value={dossierUsdtAmount}
                  onChange={(e) => setDossierUsdtAmount(e.target.value)}
                  className="w-24 h-8 px-2 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                  aria-label="Adjust USDT amount"
                />
                <button
                  type="button"
                  disabled={inspectedMember.isBlocked || busyKey === `${inspectedMember.userId}:CREDIT_USDT`}
                  onClick={() =>
                    runUserAction(inspectedMember.userId, 'CREDIT_USDT', Number(dossierUsdtAmount) || 0)
                  }
                  className="h-8 px-2.5 rounded-lg bg-[#0ECB81] disabled:opacity-40 text-[#0B0E11] text-[11px] font-bold"
                >
                  +Credit
                </button>
                <button
                  type="button"
                  disabled={inspectedMember.isBlocked || busyKey === `${inspectedMember.userId}:DEBIT_USDT`}
                  onClick={() =>
                    runUserAction(inspectedMember.userId, 'DEBIT_USDT', Number(dossierUsdtAmount) || 0)
                  }
                  className="h-8 px-2.5 rounded-lg bg-[#F6465D]/20 disabled:opacity-40 text-[#F6465D] text-[11px] font-bold"
                >
                  -Debit
                </button>
              </div>
              {inspectedMember.isBlocked && (
                <div className="text-[10px] text-[#F6465D] font-mono">
                  Account blocked — deposits, withdrawals &amp; adjustments disabled.
                </div>
              )}
            </div>

            {/* 6. Number of Direct Referrals */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-[#848E9C] uppercase">6. Number of Direct Referrals</div>
              <div className="text-lg font-mono font-extrabold text-[#F0B90B]">
                {inspectedMember.directReferrals} Direct Referrals
              </div>
              <div className="text-xs font-mono text-[#848E9C]">
                Total 12-Level Team: <span className="text-[#EAECEF]">{inspectedMember.totalDownlineCount} Members</span>
              </div>
              <div className="text-xs font-mono text-[#848E9C]">
                Commission Earned: <span className="text-[#0ECB81]">{inspectedMember.totalLevelCommissionUsdt.toFixed(2)} USDT</span>
              </div>
            </div>

            {/* 7. Password & Admin Password Reset */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#848E9C] uppercase">
                  7. Member Password &amp; Admin Reset
                </span>
                <KeyRound className="w-4 h-4 text-[#F0B90B]" />
              </div>
              <div className="flex items-center justify-between gap-2 bg-[#0B0E11] border border-[#2B3139] rounded-lg px-3 py-2">
                <span className="font-mono text-sm font-bold text-[#F0B90B] truncate">
                  {inspectedMember.adminVisiblePassword
                    ? showMemberPassword
                      ? inspectedMember.adminVisiblePassword
                      : '••••••••••••'
                    : 'Not captured (reset below)'}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {inspectedMember.adminVisiblePassword && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowMemberPassword((prev) => !prev)}
                        className="p-1 text-[#848E9C] hover:text-[#EAECEF]"
                        title={showMemberPassword ? 'Hide password' : 'Show password'}
                      >
                        {showMemberPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(inspectedMember.adminVisiblePassword || '').catch(() => undefined);
                          setCopiedPassword(true);
                          setTimeout(() => setCopiedPassword(false), 1500);
                        }}
                        className="p-1 text-[#848E9C] hover:text-[#0ECB81]"
                        title="Copy password"
                      >
                        {copiedPassword ? <Check className="w-3.5 h-3.5 text-[#0ECB81]" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </>
                  )}
                </div>
              </div>
              {inspectedMember.role !== 'SUPER_ADMIN' && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      placeholder="New password (min 6 chars)"
                      className="flex-1 h-8 px-2.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setNewPasswordInput(generateStrongMemberPassword())}
                      className="h-8 px-2 rounded-lg bg-[#2B3139] hover:bg-[#363C46] text-[#EAECEF] text-[10px] font-bold shrink-0"
                      title="Generate strong temporary password"
                    >
                      Gen
                    </button>
                    <button
                      type="button"
                      disabled={
                        busyKey === `${inspectedMember.userId}:SET_PASSWORD` ||
                        newPasswordInput.trim().length < 6
                      }
                      onClick={() =>
                        runUserAction(
                          inspectedMember.userId,
                          'SET_PASSWORD',
                          undefined,
                          undefined,
                          newPasswordInput.trim()
                        )
                      }
                      className="h-8 px-2.5 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-40 text-[#0B0E11] text-[11px] font-bold shrink-0"
                    >
                      {busyKey === `${inspectedMember.userId}:SET_PASSWORD` ? 'Saving...' : 'Reset Pass'}
                    </button>
                  </div>
                  <div className="text-[10px] text-[#848E9C]">
                    Resetting immediately revokes previous login sessions for this UID.
                  </div>
                </div>
              )}
            </div>

            {/* 8. Joining Date */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#848E9C] uppercase">8. Joining Date</span>
                <Calendar className="w-4 h-4 text-[#F0B90B]" />
              </div>
              <div className="text-base font-mono font-extrabold text-[#EAECEF]">
                {formatDateTime(inspectedMember.createdAt)}
              </div>
              <div className="text-xs font-mono text-[#848E9C]">
                ISO: {inspectedMember.createdAt.slice(0, 10)}
              </div>
            </div>

            {/* 9. Rank Achievement */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#848E9C] uppercase">9. Rank Achievement</span>
                <Award className="w-4 h-4 text-[#F0B90B]" />
              </div>
              <div className="text-base font-extrabold text-[#F0B90B]">
                {inspectedMember.highestRankAchievement}
              </div>
              <div className="text-xs font-mono text-[#848E9C]">
                Claimed Ranks: <span className="text-[#0ECB81]">{inspectedMember.claimedRankNames.length > 0 ? inspectedMember.claimedRankNames.join(', ') : 'None claimed yet'}</span>
              </div>
              <div className="text-xs font-mono text-[#848E9C]">
                Strong/Weak Leg: <span className="text-[#EAECEF]">${inspectedMember.strongLegVolumeUsdt.toLocaleString()} / ${inspectedMember.weakerLegVolumeUsdt.toLocaleString()}</span>
              </div>
            </div>

            {/* 10. Withdrawals So Far */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-[#848E9C] uppercase">10. Withdrawals So Far</div>
              <div className="text-lg font-mono font-extrabold text-[#EAECEF]">
                {inspectedMember.withdrawalCount} Time(s) Withdrawn
              </div>
              <div className="text-xs font-mono text-[#848E9C]">
                Total Withdrawn (USDT): <span className="text-[#F0B90B] font-bold">{inspectedMember.totalWithdrawnUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT</span>
              </div>
            </div>

            {/* 11. Cycle Renewals (Investment Cycle) */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-xl p-4 space-y-1.5 md:col-span-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#848E9C] uppercase">11. Investment Cycle Renewals</span>
                <Repeat className="w-4 h-4 text-[#0ECB81]" />
              </div>
              <div className="flex flex-wrap items-baseline gap-4">
                <div className="text-lg font-mono font-extrabold text-[#0ECB81]">
                  {inspectedMember.cycleRenewalCount} Renewal(s)
                </div>
                <div className="text-xs font-mono text-[#EAECEF]">
                  ({inspectedMember.totalCyclesCount} Total Cycle(s): {inspectedMember.activeCyclesCount} Active · {inspectedMember.settledCyclesCount} Settled)
                </div>
              </div>
              <div className="text-xs text-[#848E9C]">
                First investment counts as the initial cycle; each subsequent cycle deposit/re-entry counts as +1 cycle renewal.
              </div>
            </div>
          </div>

          {/* Complete Investment Cycles & Renewals History Table for Selected UID */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#EAECEF]">
                  Investment Cycles &amp; Renewal History — {inspectedMember.uid}
                </h3>
                <p className="text-xs text-[#848E9C]">
                  {inspectedMember.totalCyclesCount} total cycle(s) · {inspectedMember.cycleRenewalCount} renewal(s)
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-[#0ECB81]">
                Total Principal: {inspectedMember.totalDepositedCyclesUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Cycle #</th>
                    <th className="text-left px-4 py-3 font-medium">Contract ID</th>
                    <th className="text-center px-3 py-3 font-medium">Cycle</th>
                    <th className="text-right px-4 py-3 font-medium">Principal USDT</th>
                    <th className="text-right px-4 py-3 font-medium">Net Auto-Return</th>
                    <th className="text-left px-4 py-3 font-medium">Started / Matures</th>
                    <th className="text-left px-4 py-3 font-medium">Countdown / Status</th>
                    <th className="text-right px-4 py-3 font-medium">Admin Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                  {inspectedMember.fixedInvestments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center font-sans text-[#848E9C]">
                        No investment cycles recorded for this UID yet.
                      </td>
                    </tr>
                  ) : (
                    inspectedMember.fixedInvestments.map((inv, idx) => {
                      const cycleOrderNum = inspectedMember.fixedInvestments.length - idx;
                      const isInitial = cycleOrderNum === 1;
                      const cd = formatLiveCountdown(inv.maturesAt, nowMs);
                      return (
                        <tr key={inv.id} className="hover:bg-[#2B3139]/25">
                          <td className="px-4 py-3 font-bold text-[#F0B90B]">
                            {isInitial ? 'Initial (#1)' : `Renewal #${cycleOrderNum - 1}`}
                          </td>
                          <td className="px-4 py-3 text-[#EAECEF]">{inv.contractNumber}</td>
                          <td className="px-3 py-3 text-center">{inv.cycleDays}D (+{inv.roiPct}%)</td>
                          <td className="px-4 py-3 text-right font-semibold text-[#EAECEF]">
                            {inv.principalUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-[#0ECB81]">
                            {inv.netReturnUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-[#848E9C]">In: {formatDateTime(inv.startedAt)}</div>
                            <div className="text-[#EAECEF]">Out: {formatDateTime(inv.maturesAt)}</div>
                          </td>
                          <td className="px-4 py-3">
                            {inv.status === 'SETTLED' ? (
                              <span className="text-[#0ECB81] font-bold">
                                SETTLED ({formatDateTime(inv.settledAt || inv.maturesAt)})
                              </span>
                            ) : (
                              <span className="text-[#F0B90B] font-bold">{cd.text}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {inv.status === 'SETTLED' ? (
                              <span className="text-[#0ECB81] font-bold">Returned</span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyKey === inv.id}
                                onClick={() => handleSettleRow(inspectedMember.userId, inv.id)}
                                className="px-3 py-1 rounded bg-[#0ECB81]/15 hover:bg-[#0ECB81]/25 text-[#0ECB81] font-bold"
                              >
                                {busyKey === inv.id ? 'Settling...' : 'Execute Return'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Member Withdrawal History Table */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#EAECEF]">
                  Member Withdrawal History — {inspectedMember.uid}
                </h3>
                <p className="text-xs text-[#848E9C]">
                  Complete record of every withdrawal submitted by this member.
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-[#F0B90B]">
                {inspectedMember.withdrawalCount} Withdrawal(s) · {inspectedMember.totalWithdrawnUsdt.toFixed(2)} USDT
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">TX Number</th>
                    <th className="text-left px-4 py-3 font-medium">Gateway / Method</th>
                    <th className="text-right px-4 py-3 font-medium">Amount</th>
                    <th className="text-right px-4 py-3 font-medium">Fee</th>
                    <th className="text-right px-4 py-3 font-medium">Net Payout</th>
                    <th className="text-left px-4 py-3 font-medium">Destination</th>
                    <th className="text-left px-4 py-3 font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                  {inspectedMember.recentWithdrawals.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center font-sans text-[#848E9C]">
                        0 withdrawals recorded so far for {inspectedMember.uid}.
                      </td>
                    </tr>
                  ) : (
                    inspectedMember.recentWithdrawals.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#2B3139]/25">
                        <td className="px-4 py-3 font-bold text-[#F0B90B]">{tx.txNumber}</td>
                        <td className="px-4 py-3 text-[#EAECEF]">{tx.gateway} ({tx.networkOrMethod})</td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">{tx.amount} {tx.asset}</td>
                        <td className="px-4 py-3 text-right text-[#848E9C]">{tx.fee} {tx.asset}</td>
                        <td className="px-4 py-3 text-right font-bold text-[#0ECB81]">{tx.netAmount} {tx.asset}</td>
                        <td className="px-4 py-3 truncate max-w-[180px] text-[#848E9C]">{tx.destinationAddress}</td>
                        <td className="px-4 py-3 text-[#848E9C]">{formatDateTime(tx.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: LEVEL-WISE REFERRAL TREE (WHO REFERRED WHOM + LEVELS 1-12) */}
      {tab === 'referrals' && (
        <div className="space-y-5">
          {/* Root User Selector + Level Breakdown Strip */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#EAECEF]">
                  12-Level Referral Downline Hierarchy — Root: {snapshot.selectedRootName} ({snapshot.selectedRootUid})
                </h2>
                <p className="text-xs text-[#848E9C] mt-0.5">
                  Example: If A refers B, and B refers C, then B is Level 1 and C is Level 2. Select any account below to trace their complete 12-level network.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="text-xs text-[#848E9C]">Inspect Root UID:</label>
                <select
                  value={snapshot.selectedRootUid}
                  onChange={(e) => {
                    setSelectedLevelFilter('ALL');
                    onRefresh(e.target.value);
                  }}
                  className="h-9 px-3 rounded-lg bg-[#0B0E11] border border-[#2B3139] text-xs font-mono text-[#F0B90B] outline-none"
                >
                  {snapshot.users.map((u) => (
                    <option key={u.userId} value={u.uid}>
                      {u.uid} — {u.fullName} ({u.totalDownlineCount} team)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Level 1 to Level 12 Summary Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedLevelFilter('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors ${
                  selectedLevelFilter === 'ALL'
                    ? 'bg-[#F0B90B] text-[#0B0E11]'
                    : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF]'
                }`}
              >
                All Levels ({snapshot.referralLevels.length})
              </button>
              {snapshot.levelCounts.map((lc) => (
                <button
                  key={lc.level}
                  type="button"
                  onClick={() => setSelectedLevelFilter(lc.level)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors ${
                    selectedLevelFilter === lc.level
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

            {/* Level-Wise Nodes Table */}
            <div className="overflow-x-auto border border-[#2B3139] rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11] text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Level</th>
                    <th className="text-left px-4 py-3 font-medium">Referred User & UID</th>
                    <th className="text-left px-4 py-3 font-medium">Referred By (Sponsor)</th>
                    <th className="text-right px-4 py-3 font-medium">Self Invested</th>
                    <th className="text-right px-4 py-3 font-medium">Active 56D Deposit</th>
                    <th className="text-right px-4 py-3 font-medium">USDT Balance</th>
                    <th className="text-center px-4 py-3 font-medium">Direct Refs</th>
                    <th className="text-right px-4 py-3 font-medium">Joined Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
                  {visibleNodes.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center font-sans text-[#848E9C]">
                        No downline referrals found at this level for {snapshot.selectedRootUid}. Share a referral link (`/?ref={snapshot.selectedRootUid}`) to grow this branch.
                      </td>
                    </tr>
                  ) : (
                    visibleNodes.map((node) => (
                      <tr key={`${node.level}-${node.userId}`} className="hover:bg-[#2B3139]/25">
                        <td className="px-4 py-3 font-bold text-[#F0B90B]">
                          Level {node.level}
                        </td>
                        <td className="px-4 py-3 font-sans">
                          <div className="font-semibold text-[#EAECEF]">{node.fullName}</div>
                          <div className="text-[11px] font-mono text-[#0ECB81]">
                            {node.uid} · {node.email}
                          </div>
                          {node.fullMobile && (
                            <div className="text-[11px] font-mono text-[#F0B90B]">
                              Mobile: {node.fullMobile}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-sans">
                          <div className="text-[#EAECEF]">{node.sponsorName}</div>
                          <div className="text-[11px] font-mono text-[#848E9C]">{node.sponsorUid}</div>
                        </td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">
                          {node.selfInvestmentUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-[#0ECB81]">
                          {node.active56DayUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-4 py-3 text-right text-[#EAECEF]">
                          {node.usdtBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} USDT
                        </td>
                        <td className="px-4 py-3 text-center text-[#F0B90B] font-bold">
                          {node.directReferralsCount}
                        </td>
                        <td className="px-4 py-3 text-right text-[#848E9C]">
                          {formatDateTime(node.joinedAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Complete Global "Who Referred Whom" Sponsorship Map */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#EAECEF]">
                  Platform-Wide Sponsorship Ledger ("Who Referred Whom")
                </h3>
                <p className="text-xs text-[#848E9C]">
                  Every direct Sponsor → Referred Member connection recorded across Trade Engine.
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-[#0ECB81]">
                {snapshot.referralEdges.length} Total Sponsorships
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
                  <tr>
                    <th className="text-left px-5 py-3 font-medium">Sponsor (Referrer)</th>
                    <th className="text-center px-3 py-3 font-medium">Relationship</th>
                    <th className="text-left px-4 py-3 font-medium">Referred User (Referee)</th>
                    <th className="text-right px-4 py-3 font-medium">Referee Self Invest</th>
                    <th className="text-right px-4 py-3 font-medium">Referee 56D Deposit</th>
                    <th className="text-right px-5 py-3 font-medium">Referred Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/60">
                  {snapshot.referralEdges.map((edge) => (
                    <tr
                      key={`${edge.sponsorUserId}-${edge.referredUserId}`}
                      className="hover:bg-[#2B3139]/25"
                    >
                      <td className="px-5 py-3">
                        <div className="font-semibold text-[#EAECEF]">{edge.sponsorName}</div>
                        <div className="text-[11px] font-mono text-[#F0B90B]">
                          {edge.sponsorUid} · {edge.sponsorEmail}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#0ECB81]">
                          Referred <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#EAECEF]">{edge.referredName}</div>
                        <div className="text-[11px] font-mono text-[#0ECB81]">
                          {edge.referredUid} · {edge.referredEmail}
                        </div>
                        {edge.referredFullMobile && (
                          <div className="text-[11px] font-mono text-[#F0B90B]">
                            {edge.referredFullMobile}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EAECEF]">
                        {edge.selfInvestmentUsdt.toFixed(2)} USDT
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#0ECB81]">
                        {edge.active56DayUsdt.toFixed(2)} USDT
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-[#848E9C]">
                        {formatDateTime(edge.referredAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CYCLE DEPOSIT REPORTS (56D / 28D / 14D / 7D) & AUTO-RETURN LEDGER WITH LIVE COUNTDOWN */}
      {tab === 'yield56' && (
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#2B3139] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#EAECEF]">
                Platform{' '}
                {yieldFilter === 'ALL'
                  ? 'All Cycle Reports'
                  : `${yieldFilter.replace('D', '-Day')} Cycle Report`}{' '}
                &amp; Smart Yield Returns Auto-Return Ledger
              </h2>
              <p className="text-xs text-[#848E9C]">
                Complete user-by-user 56-day, 28-day, 14-day, and 7-day cycle deposit details with maturity date and live Days : Hours : Minutes : Seconds return countdown.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: '56D', label: `56-Day Cycle Report (${yield56Rows.length})` },
                  { id: '28D', label: `28-Day Cycle Report (${yield28Rows.length})` },
                  { id: '14D', label: `14-Day Cycle Report (${yield14Rows.length})` },
                  { id: '7D', label: `7-Day Cycle Report (${yield7Rows.length})` },
                  { id: 'ALL', label: `All Cycles (${snapshot.yieldAllReport.length})` },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setYieldFilter(btn.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    yieldFilter === btn.id
                      ? 'bg-[#F0B90B] text-[#0B0E11]'
                      : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-[#0B0E11]/70 text-[#848E9C] border-b border-[#2B3139] text-xs">
                <tr>
                  <th className="text-left px-5 py-3.5 font-medium">Ledger ID</th>
                  <th className="text-left px-4 py-3.5 font-medium">User & Referral UID</th>
                  <th className="text-center px-3 py-3.5 font-medium">Cycle</th>
                  <th className="text-right px-4 py-3.5 font-medium">Deposited USDT</th>
                  <th className="text-right px-4 py-3.5 font-medium">Net Auto-Return</th>
                  <th className="text-left px-4 py-3.5 font-medium">Deposit & Maturity Date</th>
                  <th className="text-left px-4 py-3.5 font-medium">Live Return Countdown</th>
                  <th className="text-right px-5 py-3.5 font-medium">Admin Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/70 font-mono tabular-nums">
                {visibleYieldRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center font-sans text-sm text-[#848E9C]">
                      No deposits recorded yet for the{' '}
                      {yieldFilter === 'ALL'
                        ? 'selected cycles'
                        : `${yieldFilter.replace('D', '-Day')} cycle`}.
                    </td>
                  </tr>
                ) : (
                visibleYieldRows.map((row) => {
                  const settled = row.status === 'SETTLED';
                  const countdown = formatLiveCountdown(row.maturesAt, nowMs);
                  return (
                    <tr key={row.id} className="hover:bg-[#2B3139]/25">
                      <td className="px-5 py-4">
                        <div className="font-bold text-[#F0B90B]">{row.contractNumber}</div>
                        <div className="text-[11px] text-[#848E9C] truncate max-w-[140px]">
                          {row.initiatorWalletAddress}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-sans">
                        <div className="font-bold text-[#EAECEF]">{row.userName}</div>
                        <div className="text-xs font-mono text-[#0ECB81]">
                          {row.userUid} · {row.userEmail}
                        </div>
                      </td>
                      <td className="px-3 py-4 text-center font-bold text-[#EAECEF]">
                        {row.cycleDays}D (+{row.roiPct}%)
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-[#EAECEF]">
                        {row.principalUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-4 py-4 text-right font-extrabold text-[#0ECB81]">
                        {row.netReturnUsdt.toLocaleString(undefined, { minimumFractionDigits: 2 })} USDT
                      </td>
                      <td className="px-4 py-4 text-xs">
                        <div className="text-[#848E9C]">In: {formatDateTime(row.startedAt)}</div>
                        <div className="text-[#EAECEF] font-semibold mt-0.5">
                          Out: {formatDateTime(row.maturesAt)}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        {settled ? (
                          <span className="text-xs font-bold text-[#0ECB81]">
                            SETTLED ({formatDateTime(row.settledAt || row.maturesAt)})
                          </span>
                        ) : (
                          <div>
                            <div className="text-sm font-extrabold text-[#F0B90B]">
                              {countdown.text}
                            </div>
                            <div className="text-[11px] text-[#848E9C]">
                              {countdown.matured ? 'Maturity Reached' : 'Days : Hrs : Min : Sec'}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {settled ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0ECB81]">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Returned
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey === row.id}
                            onClick={() => handleSettleRow(row.userId, row.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#0ECB81]/15 hover:bg-[#0ECB81]/25 text-[#0ECB81] text-xs font-bold whitespace-nowrap"
                          >
                            {busyKey === row.id ? 'Settling...' : 'Execute Return'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: COMPLETE TRADE ENGINE INFRASTRUCTURE */}
      {tab === 'infrastructure' && (
        <div className="space-y-5">
          {/* Core Trade Engine Modules */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                title: 'Spot & Multi-Pair Matching Engine',
                metric: `${metrics.totalSpotAndBotOrders} Executed Orders`,
                sub: `Total Volume: $${metrics.totalSpotVolumeUsd.toLocaleString()} · 40+ USDT Pairs`,
                icon: Terminal,
              },
              {
                title: 'Futures Perpetual Engine',
                metric: `${metrics.activeFuturesPositions} Open Perp Positions`,
                sub: 'Cross & Isolated Margin · Up to 125x Leverage',
                icon: Flame,
              },
              {
                title: 'Options Chain Pricing Desk',
                metric: `${metrics.activeOptionsPositions} Open Option Contracts`,
                sub: 'Black-Scholes Greeks (Delta, Gamma, Theta, Vega)',
                icon: Layers,
              },
              {
                title: 'P2P Fiat Escrow Settlement',
                metric: `${metrics.totalP2POrders} Escrow Orders`,
                sub: 'Bank Wire · PayPal · Wise · SEPA · Revolut · UPI',
                icon: Handshake,
              },
              {
                title: 'AI Multi-Pair Trading Bot',
                metric: 'Automated Multi-Pair Loop',
                sub: 'USDT Net Profit Analytics · Adaptive Risk Controls',
                icon: Bot,
              },
              {
                title: 'Smart Yield Returns & Rank Engine',
                metric: `${metrics.totalYieldAllCyclesUsdt.toLocaleString()} USDT Locked`,
                sub: '56D (54%) · 28D (24%) · 14D (10%) · 7D (4%) · 12 Levels',
                icon: Crown,
              },
            ].map((mod) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.title}
                  className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <Icon className="w-5 h-5 text-[#F0B90B]" />
                    <span className="text-[11px] font-mono text-[#0ECB81] font-bold">OPERATIONAL</span>
                  </div>
                  <div className="text-sm font-bold text-[#EAECEF]">{mod.title}</div>
                  <div className="text-lg font-extrabold font-mono text-[#F0B90B]">{mod.metric}</div>
                  <div className="text-xs text-[#848E9C]">{mod.sub}</div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Global Recent Spot & Bot Orders */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#EAECEF]">
                  Platform Spot & AI Bot Execution Feed
                </h3>
                <span className="text-xs font-mono text-[#848E9C]">
                  Latest {snapshot.recentOrders.length}
                </span>
              </div>
              <div className="divide-y divide-[#2B3139]/60 max-h-[360px] overflow-y-auto text-xs font-mono tabular-nums">
                {snapshot.recentOrders.map((o) => (
                  <div key={o.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-[#EAECEF]">
                        {o.displayPair} · {o.side} ({o.source})
                      </div>
                      <div className="text-[11px] text-[#848E9C]">
                        {o.userName} ({o.userUid}) · {o.orderNumber}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[#EAECEF]">${formatPrice(o.totalUsd)} USDT</div>
                      <div className={o.netProfitUsd >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                        {o.netProfitUsd >= 0 ? '+' : ''}
                        {o.netProfitUsd.toFixed(2)} USDT
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Global Wallet, Deposit, Withdrawal & Referral Promo Transactions */}
            <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#EAECEF]">
                  Deposit, Withdrawal, Yield & Referral Promo Ledger
                </h3>
                <span className="text-xs font-mono text-[#848E9C]">
                  Latest {snapshot.recentWalletTransactions.length}
                </span>
              </div>
              <div className="divide-y divide-[#2B3139]/60 max-h-[360px] overflow-y-auto text-xs font-mono tabular-nums">
                {snapshot.recentWalletTransactions.map((tx) => (
                  <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-bold text-[#EAECEF] truncate">
                        {tx.action} · {tx.gateway} ({tx.networkOrMethod})
                      </div>
                      <div className="text-[11px] text-[#848E9C]">
                        {tx.userName} ({tx.userUid}) · {tx.txNumber}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-[#0ECB81]">
                        {tx.netAmount.toLocaleString(undefined, { maximumFractionDigits: 4 })} {tx.asset}
                      </div>
                      <div className="text-[11px] text-[#848E9C]">{formatDateTime(tx.createdAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Active Futures & P2P Escrow */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#2B3139] font-bold text-sm text-[#EAECEF]">
                Active Futures Perpetual Positions ({snapshot.activeFuturesPositions.length})
              </div>
              <div className="divide-y divide-[#2B3139]/60 text-xs font-mono">
                {snapshot.activeFuturesPositions.length === 0 ? (
                  <div className="p-5 text-[#848E9C] font-sans">No active futures positions.</div>
                ) : (
                  snapshot.activeFuturesPositions.map((fp) => (
                    <div key={fp.id} className="px-5 py-3 flex items-center justify-between">
                      <div>
                        <div className="font-bold text-[#EAECEF]">
                          {fp.contract} · {fp.side} {fp.leverage}x ({fp.marginMode})
                        </div>
                        <div className="text-[11px] text-[#848E9C]">
                          {fp.userName} ({fp.userUid}) · Entry ${formatPrice(fp.entryPrice)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[#F0B90B] font-bold">{fp.marginUsdt.toFixed(2)} USDT</div>
                        <div className="text-[11px] text-[#848E9C]">Liq ${formatPrice(fp.liquidationPrice)}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#2B3139] font-bold text-sm text-[#EAECEF]">
                Platform P2P Escrow Orders ({snapshot.recentP2POrders.length})
              </div>
              <div className="divide-y divide-[#2B3139]/60 text-xs font-mono">
                {snapshot.recentP2POrders.length === 0 ? (
                  <div className="p-5 text-[#848E9C] font-sans">No P2P escrow orders recorded yet.</div>
                ) : (
                  snapshot.recentP2POrders.map((po) => (
                    <div key={po.id} className="px-5 py-3 flex items-center justify-between">
                      <div>
                        <div className="font-bold text-[#EAECEF]">
                          {po.userSide} {po.cryptoAmount} {po.asset} ({po.status})
                        </div>
                        <div className="text-[11px] text-[#848E9C]">
                          {po.userName} ({po.userUid}) · {po.paymentMethod}
                        </div>
                      </div>
                      <div className="text-right text-[#0ECB81] font-bold">
                        {po.fiatAmount} {po.fiat}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: USERS, KYC & WALLET ADMINISTRATION */}
      {tab === 'users' && (
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#2B3139] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#EAECEF]">
                Complete User Directory, Mobile Contact, KYC Documents &amp; Wallets
              </h2>
              <p className="text-xs text-[#848E9C]">
                Inspect every user’s UID, Email ID, Mobile Number, Front &amp; Back Identity Proof uploads, and verify KYC or adjust USDT balances.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportUsersExcel}
                className="h-9 px-3 rounded-lg bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Excel (UID · Email · Mobile)</span>
              </button>
              <button
                type="button"
                onClick={() => setBlockedOnlyFilter((prev) => !prev)}
                className={`h-9 px-3 rounded-lg text-xs font-bold border transition-colors inline-flex items-center gap-1.5 ${
                  blockedOnlyFilter
                    ? 'bg-[#F6465D] border-[#F6465D] text-white'
                    : 'bg-[#0B0E11] border-[#2B3139] text-[#F6465D]'
                }`}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>
                  Blocked ({snapshot.users.filter((u) => Boolean(u.isBlocked)).length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setKycOnlyFilter((prev) => !prev)}
                className={`h-9 px-3 rounded-lg text-xs font-bold border transition-colors ${
                  kycOnlyFilter
                    ? 'bg-[#F0B90B] border-[#F0B90B] text-[#0B0E11]'
                    : 'bg-[#0B0E11] border-[#2B3139] text-[#F0B90B]'
                }`}
              >
                KYC Uploads / Pending (
                {
                  snapshot.users.filter(
                    (u) =>
                      u.kycStatus === 'PENDING' ||
                      Boolean(
                        u.kyc?.hasFrontDocument ||
                          u.kyc?.hasBackDocument ||
                          u.kyc?.frontDocumentDataUrl ||
                          u.kyc?.backDocumentDataUrl
                      )
                  ).length
                }
                )
              </button>
              <div className="flex items-center p-0.5 bg-[#0B0E11] border border-[#2B3139] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setUserSearchMode('uid');
                    setUserSearch('');
                  }}
                  className={`px-2 py-1 rounded text-[11px] font-bold ${
                    userSearchMode === 'uid' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  UID
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserSearchMode('all');
                    setUserSearch('');
                  }}
                  className={`px-2 py-1 rounded text-[11px] font-bold ${
                    userSearchMode === 'all' ? 'bg-[#2B3139] text-[#F0B90B]' : 'text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  Name / Contact
                </button>
              </div>
              {userSearchMode === 'uid' ? (
                <UidInput
                  emitPrefix={false}
                  value={userSearch}
                  onChange={setUserSearch}
                  placeholder="71210731"
                  className="w-full sm:w-44 h-9"
                />
              ) : (
                <div className="relative w-full sm:w-56">
                  <Search className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search Email, Mobile, Name..."
                    className="w-full h-9 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs text-[#EAECEF] outline-none"
                  />
                </div>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#0B0E11]/60 text-[#848E9C] border-b border-[#2B3139]">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">User, UID &amp; Join Date</th>
                  <th className="text-left px-3 py-3 font-medium">Mobile &amp; Password</th>
                  <th className="text-left px-3 py-3 font-medium">Referred By</th>
                  <th className="text-center px-3 py-3 font-medium">Direct / Team</th>
                  <th className="text-right px-3 py-3 font-medium">USDT &amp; Self Inv</th>
                  <th className="text-center px-3 py-3 font-medium">Rank / Renewals / WD</th>
                  <th className="text-center px-3 py-3 font-medium">KYC &amp; Identity Docs</th>
                  <th className="text-right px-4 py-3 font-medium">Admin Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/60 font-mono tabular-nums">
                {paginatedDirectoryUsers.map((u) => {
                  const amtStr = creditAmounts[u.userId] ?? '100';
                  const amtNum = Number.parseFloat(amtStr) || 0;
                  const hasFront = Boolean(u.kyc?.hasFrontDocument || u.kyc?.frontDocumentDataUrl);
                  const hasBack = Boolean(u.kyc?.hasBackDocument || u.kyc?.backDocumentDataUrl);
                  return (
                    <tr key={u.userId} className="hover:bg-[#2B3139]/25">
                      <td className="px-4 py-3 font-sans">
                        <div className="font-bold text-[#EAECEF] flex flex-wrap items-center gap-1.5">
                          <span>{u.fullName}</span>
                          {u.role === 'SUPER_ADMIN' && (
                            <span className="text-[10px] font-mono text-[#F0B90B]">[SUPER ADMIN]</span>
                          )}
                          {u.isBlocked && (
                            <span className="px-1.5 py-0.5 rounded bg-[#F6465D]/20 text-[#F6465D] text-[10px] font-mono font-extrabold inline-flex items-center gap-0.5">
                              <Ban className="w-2.5 h-2.5" />
                              BLOCKED
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[#0ECB81]">
                          <button
                            type="button"
                            onClick={() => handleLookupUidSubmit(undefined, u.uid)}
                            className="hover:underline font-bold text-[#F0B90B]"
                            title="Open Complete A–Z UID Dossier"
                          >
                            {u.uid}
                          </button>{' '}
                          · {u.email}
                        </div>
                        <div className="text-[10px] font-mono text-[#848E9C]">
                          Joined: {formatDateTime(u.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {u.fullMobile ? (
                          <div>
                            <div className="text-[#EAECEF] font-bold">{u.fullMobile}</div>
                            <div className="text-[10px] text-[#F0B90B]">
                              Pass: {u.adminVisiblePassword || 'Encrypted'}
                            </div>
                          </div>
                        ) : (
                          <div className="text-[10px] text-[#F0B90B]">
                            Pass: {u.adminVisiblePassword || 'Encrypted'}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {u.referredByUid ? (
                          <div>
                            <div className="text-[#EAECEF] font-sans">{u.sponsorName}</div>
                            <div className="text-[11px] text-[#F0B90B]">{u.referredByUid}</div>
                          </div>
                        ) : (
                          <span className="text-[#848E9C]">Direct / Root</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            selectTab('referrals');
                            onRefresh(u.uid);
                          }}
                          className="text-[#F0B90B] hover:underline font-bold"
                        >
                          {u.directReferrals} / {u.totalDownlineCount}
                        </button>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="text-[#EAECEF] font-bold">
                          {u.usdtFree.toLocaleString(undefined, { maximumFractionDigits: 2 })} USDT
                        </div>
                        <div className="text-[10px] text-[#0ECB81]">
                          Self: {u.selfInvestmentUsdt.toLocaleString(undefined, { maximumFractionDigits: 2 })} USDT
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <div className="text-[11px] text-[#F0B90B] font-bold">
                          {u.highestRankAchievement}
                        </div>
                        <div className="text-[10px] text-[#848E9C]">
                          Renewals: {u.cycleRenewalCount} ({u.totalCyclesCount}C) · WD: {u.withdrawalCount}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <div className="space-y-1">
                          <span
                            className={`font-bold block ${
                              u.kycStatus === 'VERIFIED'
                                ? 'text-[#0ECB81]'
                                : u.kycStatus === 'PENDING'
                                ? 'text-[#F0B90B]'
                                : 'text-[#848E9C]'
                            }`}
                          >
                            {u.kycStatus}
                          </span>
                          {(hasFront || hasBack) && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedKycUser(u);
                                setRejectReason('');
                              }}
                              className="px-2 py-0.5 rounded bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 text-[#F0B90B] text-[10px] font-sans font-bold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" />
                              View Front &amp; Back
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLookupUidSubmit(undefined, u.uid)}
                            className="px-2 py-1 rounded bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 text-[#F0B90B] font-sans font-bold"
                          >
                            A–Z
                          </button>
                          {u.role !== 'SUPER_ADMIN' && (
                            u.isBlocked ? (
                              <button
                                type="button"
                                disabled={busyKey === `${u.userId}:UNBLOCK_USER`}
                                onClick={() => runUserAction(u.userId, 'UNBLOCK_USER')}
                                className="px-2 py-1 rounded bg-[#0ECB81] hover:bg-[#0ECB81]/90 disabled:opacity-50 text-[#0B0E11] font-sans font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                title={`Unblock account ${u.uid}`}
                              >
                                <Unlock className="w-3 h-3" />
                                <span>Unblock</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyKey === `${u.userId}:BLOCK_USER`}
                                onClick={() => {
                                  setBlockModalUser(u);
                                  setBlockReasonInput('');
                                }}
                                className="px-2 py-1 rounded bg-[#F6465D]/20 hover:bg-[#F6465D]/35 border border-[#F6465D]/40 text-[#F6465D] font-sans font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                title={`Block account ${u.uid}`}
                              >
                                <Ban className="w-3 h-3" />
                                <span>Block</span>
                              </button>
                            )
                          )}
                          {u.role !== 'SUPER_ADMIN' && (
                            <button
                              type="button"
                              onClick={() => openResetPasswordModal(u)}
                              className="px-2 py-1 rounded bg-[#2B3139] hover:bg-[#363C46] border border-[#F0B90B]/40 text-[#F0B90B] font-sans font-bold inline-flex items-center gap-1 whitespace-nowrap"
                              title={`Reset password for ${u.uid}`}
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Reset Pass</span>
                            </button>
                          )}
                          {(hasFront || hasBack) && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedKycUser(u);
                                setRejectReason('');
                              }}
                              className="px-2 py-1 rounded bg-[#2B3139] hover:bg-[#363C46] text-[#EAECEF] font-sans font-bold"
                            >
                              Docs
                            </button>
                          )}
                          {u.kycStatus !== 'VERIFIED' && (
                            <button
                              type="button"
                              disabled={busyKey === `${u.userId}:APPROVE_KYC`}
                              onClick={() => runUserAction(u.userId, 'APPROVE_KYC')}
                              className="px-2 py-1 rounded bg-[#0ECB81]/15 hover:bg-[#0ECB81]/25 text-[#0ECB81] font-sans font-bold"
                            >
                              Verify KYC
                            </button>
                          )}
                          <input
                            type="number"
                            min={1}
                            disabled={Boolean(u.isBlocked)}
                            value={amtStr}
                            onChange={(e) =>
                              setCreditAmounts((prev) => ({ ...prev, [u.userId]: e.target.value }))
                            }
                            aria-label={`USDT adjustment for ${u.fullName}`}
                            className="w-20 h-7 px-2 rounded bg-[#0B0E11] border border-[#2B3139] disabled:opacity-40 text-xs text-[#EAECEF] outline-none"
                          />
                          <button
                            type="button"
                            disabled={Boolean(u.isBlocked) || busyKey === `${u.userId}:CREDIT_USDT`}
                            onClick={() => runUserAction(u.userId, 'CREDIT_USDT', amtNum)}
                            title={u.isBlocked ? 'Unblock account before crediting USDT' : 'Credit USDT'}
                            className="px-2 py-1 rounded bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-40 text-[#0B0E11] font-sans font-bold"
                          >
                            +USDT
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalUsersPages > 1 && (
            <div className="px-4 py-3 border-t border-[#2B3139] flex flex-wrap items-center justify-between gap-2 text-xs text-[#848E9C]">
              <span className="font-mono">
                Showing {(safeUsersPage - 1) * USERS_PER_PAGE + 1}–
                {Math.min(safeUsersPage * USERS_PER_PAGE, filteredDirectoryUsers.length)} of{' '}
                {filteredDirectoryUsers.length} users
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeUsersPage <= 1}
                  onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="font-mono text-[#EAECEF]">
                  Page {safeUsersPage} / {totalUsersPages}
                </span>
                <button
                  type="button"
                  disabled={safeUsersPage >= totalUsersPages}
                  onClick={() => setUsersPage((p) => Math.min(totalUsersPages, p + 1))}
                  className="px-2.5 py-1 rounded bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: GLOBAL BUSINESS PLAN & ADMIN DEDUCTION SETTINGS */}
      {/* TAB: BSC (BEP20) REAL TREASURY, T-1 DAY LIQUIDITY & ON-CHAIN PAYOUTS */}
      {tab === 'bsc_treasury' && (
        <AdminBscTreasuryPanel
          snapshot={snapshot}
          onSnapshotUpdated={(nextSnap) => {
            if (onSnapshotUpdated) {
              onSnapshotUpdated(nextSnap);
            } else {
              onRefresh(nextSnap.selectedRootUid);
            }
          }}
        />
      )}

      {tab === 'settings' && planDraft && (
        <div className="space-y-6 max-w-3xl">
          {/* Member Panel Google Authenticator (2FA) Global Toggle */}
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#EAECEF] flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#F0B90B]" />
                  <span>Member Panel Security — Google Authenticator (2FA)</span>
                </h2>
                <p className="text-xs text-[#848E9C] mt-1 max-w-2xl">
                  Control whether the <strong className="text-[#EAECEF]">Link Authenticator</strong> option and 6-digit TOTP verification are visible across all Member Panels (KYC &amp; Support strip). When disabled, members do not see any Google Authenticator button and can save their BP20 payout wallet directly.
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-lg border text-[11px] font-mono font-bold shrink-0 ${
                  snapshot.googleAuthenticatorEnabled
                    ? 'bg-[#0ECB81]/15 border-[#0ECB81]/40 text-[#0ECB81]'
                    : 'bg-[#2B3139]/60 border-[#363C45] text-[#848E9C]'
                }`}
              >
                {snapshot.googleAuthenticatorEnabled
                  ? 'ENABLED · VISIBLE TO MEMBERS'
                  : 'DISABLED · HIDDEN FROM MEMBERS'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-[#0B0E11] border border-[#2B3139]">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-[#EAECEF]">
                  Show Google Authenticator Button in Member Panel
                </div>
                <div className="text-xs text-[#848E9C]">
                  {snapshot.googleAuthenticatorEnabled
                    ? 'Active: All Member Panels display Google Authenticator setup and require TOTP to update BP20 wallets.'
                    : 'Disabled by default: Hidden from all Member Panels.'}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(snapshot.googleAuthenticatorEnabled)}
                  disabled={busyKey === 'toggle-google-auth'}
                  onClick={() =>
                    handleToggleGoogleAuthenticator(!Boolean(snapshot.googleAuthenticatorEnabled))
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                    snapshot.googleAuthenticatorEnabled
                      ? 'bg-[#0ECB81] border-[#0ECB81]'
                      : 'bg-[#2B3139] border-[#363C45]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-[#0B0E11] transition-transform ${
                      snapshot.googleAuthenticatorEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'toggle-google-auth'}
                  onClick={() =>
                    handleToggleGoogleAuthenticator(!Boolean(snapshot.googleAuthenticatorEnabled))
                  }
                  className={`px-4 h-9 rounded-xl font-bold text-xs cursor-pointer disabled:opacity-50 ${
                    snapshot.googleAuthenticatorEnabled
                      ? 'bg-[#F6465D]/15 hover:bg-[#F6465D]/25 border border-[#F6465D]/40 text-[#F6465D]'
                      : 'bg-[#0ECB81] hover:bg-[#10D88B] text-[#0B0E11]'
                  }`}
                >
                  {busyKey === 'toggle-google-auth'
                    ? 'Updating...'
                    : snapshot.googleAuthenticatorEnabled
                    ? 'Disable for Members'
                    : 'Enable for All Members'}
                </button>
              </div>
            </div>
          </div>

          <form onSubmit={handleSavePlan} className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-[#EAECEF]">
                Global Trade Engine Business Plan & Deduction Rules
              </h2>
              <p className="text-xs text-[#848E9C] mt-0.5">
                Changes made here apply platform-wide across all user accounts for Smart Yield Returns and Rank Rewards.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#EAECEF]">
                    Admin Deduction (10% Option)
                  </div>
                  <div className="text-xs text-[#848E9C]">
                    Deduct {planDraft.adminDeductionPct}% on Smart Yield Returns profits and Rank Rewards.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={planDraft.adminDeductionEnabled}
                  onChange={(e) =>
                    setPlanDraft({ ...planDraft, adminDeductionEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#F0B90B]"
                />
              </label>

              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#EAECEF]">
                    Equal or Higher Leg Matching
                  </div>
                  <div className="text-xs text-[#848E9C]">
                    Allow Rank Reward qualification when Strong Leg and Weaker Leg match equal to or higher than target.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={planDraft.equalOrHigherMatching}
                  onChange={(e) =>
                    setPlanDraft({ ...planDraft, equalOrHigherMatching: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#F0B90B]"
                />
              </label>

              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-[#F0B90B]">
                    Silver Rank Admin Option ($5K Strong / $5K Weaker)
                  </div>
                  <div className="text-xs text-[#848E9C]">
                    Enable Silver Rank $100 Instant + $25 × 10 Weeks payout tier.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={planDraft.silverRankAdminOptionEnabled}
                  onChange={(e) =>
                    setPlanDraft({ ...planDraft, silverRankAdminOptionEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#F0B90B]"
                />
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Deduction %</label>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    value={planDraft.adminDeductionPct}
                    onChange={(e) =>
                      setPlanDraft({ ...planDraft, adminDeductionPct: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Silver Instant ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={planDraft.silverInstantUsdt}
                    onChange={(e) =>
                      setPlanDraft({ ...planDraft, silverInstantUsdt: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Silver Weekly ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={planDraft.silverWeeklyUsdt}
                    onChange={(e) =>
                      setPlanDraft({ ...planDraft, silverWeeklyUsdt: Number(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Min Self Rank (USDT)</label>
                  <input
                    type="number"
                    min={0}
                    value={planDraft.minSelfInvestmentForRankUsdt}
                    onChange={(e) =>
                      setPlanDraft({
                        ...planDraft,
                        minSelfInvestmentForRankUsdt: Number(e.target.value) || 200,
                      })
                    }
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-sm font-mono text-[#EAECEF]"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={busyKey === 'save-plan'}
              className="px-6 h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11] font-bold text-sm"
            >
              {busyKey === 'save-plan' ? 'Saving Platform Rules...' : 'Apply Global Business Plan Settings'}
            </button>
          </form>

          <form
            onSubmit={handleAdminSelfPasswordReset}
            className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#EAECEF] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#F0B90B]" />
                  <span>Super Admin Password &amp; Reset Variable (TE-ADMIN-0001)</span>
                </h3>
                <p className="text-xs text-[#848E9C] mt-0.5">
                  Configure <code className="text-[#EAECEF]">SUPER_ADMIN_PASSWORD</code> or{' '}
                  <code className="text-[#EAECEF]">ADMIN_PASSWORD_RESET_KEY</code> in Secrets, or rotate your admin password below.
                </p>
              </div>
              {adminPwStatus && (
                <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                  <span
                    className={`px-2 py-1 rounded border ${
                      adminPwStatus.resetKeyConfigured
                        ? 'border-[#0ECB81]/40 text-[#0ECB81] bg-[#0ECB81]/10'
                        : 'border-[#2B3139] text-[#848E9C] bg-[#0B0E11]'
                    }`}
                  >
                    ADMIN_PASSWORD_RESET_KEY: {adminPwStatus.resetKeyConfigured ? 'SET' : 'UNSET'}
                  </span>
                  <span
                    className={`px-2 py-1 rounded border ${
                      adminPwStatus.envPasswordOverrideActive
                        ? 'border-[#F0B90B]/40 text-[#F0B90B] bg-[#F0B90B]/10'
                        : 'border-[#2B3139] text-[#848E9C] bg-[#0B0E11]'
                    }`}
                  >
                    SUPER_ADMIN_PASSWORD: {adminPwStatus.envPasswordOverrideActive ? 'OVERRIDE' : 'UNSET'}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl max-w-sm">
              <button
                type="button"
                onClick={() => setAdminPwMethod('CURRENT_PASSWORD')}
                className={`h-8 rounded-lg text-xs font-semibold transition-colors ${
                  adminPwMethod === 'CURRENT_PASSWORD'
                    ? 'bg-[#2B3139] text-[#F0B90B]'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Current Password
              </button>
              <button
                type="button"
                onClick={() => setAdminPwMethod('RESET_KEY')}
                className={`h-8 rounded-lg text-xs font-semibold transition-colors ${
                  adminPwMethod === 'RESET_KEY'
                    ? 'bg-[#2B3139] text-[#F0B90B]'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Reset Key Variable
              </button>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              {adminPwMethod === 'CURRENT_PASSWORD' ? (
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">Current Password</label>
                  <input
                    type="password"
                    required
                    value={adminCurrentPw}
                    onChange={(e) => setAdminCurrentPw(e.target.value)}
                    placeholder="Current password"
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">ADMIN_PASSWORD_RESET_KEY</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminResetVarKey}
                    onChange={(e) => setAdminResetVarKey(e.target.value)}
                    placeholder="Secret reset key"
                    className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              )}
              <div>
                <label className="block text-[11px] text-[#848E9C] mb-1">New Password (min 8)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={adminNextPw}
                  onChange={(e) => setAdminNextPw(e.target.value)}
                  placeholder="Minimum 8 chars"
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#848E9C] mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={adminConfirmPw}
                  onChange={(e) => setAdminConfirmPw(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busyKey === 'admin-pw-reset'}
              className="px-5 h-10 rounded-xl bg-[#2B3139] hover:bg-[#363C46] disabled:opacity-50 text-[#EAECEF] font-bold text-xs"
            >
              {busyKey === 'admin-pw-reset' ? 'Updating Admin Password...' : 'Update Super Admin Password'}
            </button>
          </form>

          {/* Platform & Member Data Reset Variable (PLATFORM_DATA_RESET_KEY) */}
          <form
            onSubmit={handleAdminPlatformDataReset}
            className="bg-[#181A20] border border-[#F6465D]/40 rounded-2xl p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#F6465D] flex items-center gap-2">
                  <RefreshCw className="w-4 h-4" />
                  <span>Platform &amp; Member Data Reset (PLATFORM_DATA_RESET_KEY)</span>
                </h3>
                <p className="text-xs text-[#848E9C] mt-1 max-w-2xl">
                  Configure <code className="text-[#EAECEF]">PLATFORM_DATA_RESET_KEY</code> in server Secrets (minimum 8 characters) to reset individual Member Panel accounts or execute a complete Admin Panel factory reset across all data.
                </p>
              </div>
              {dataResetStatus && (
                <span
                  className={`px-2.5 py-1 rounded border text-[10px] font-mono font-bold shrink-0 ${
                    dataResetStatus.resetKeyConfigured
                      ? 'border-[#0ECB81]/40 text-[#0ECB81] bg-[#0ECB81]/10'
                      : 'border-[#2B3139] text-[#848E9C] bg-[#0B0E11]'
                  }`}
                >
                  PLATFORM_DATA_RESET_KEY: {dataResetStatus.resetKeyConfigured ? 'CONFIGURED' : 'UNSET'}
                </span>
              )}
            </div>

            <div className="grid sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setAdminDataResetMode('RESET_MEMBER_DATA');
                  setAdminDataResetConfirm('');
                }}
                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  adminDataResetMode === 'RESET_MEMBER_DATA'
                    ? 'bg-[#F0B90B]/10 border-[#F0B90B]'
                    : 'bg-[#0B0E11] border-[#2B3139] hover:border-[#363C45]'
                }`}
              >
                <div className="text-xs font-bold text-[#EAECEF]">
                  1. Reset Member Data
                </div>
                <p className="text-[11px] text-[#848E9C] mt-1">
                  Clears one member&apos;s balances, orders, Smart Yield cycles, KYC &amp; cases. Keeps UID &amp; login.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdminDataResetMode('DELETE_MEMBER_ACCOUNT');
                  setAdminDataResetConfirm('');
                }}
                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  adminDataResetMode === 'DELETE_MEMBER_ACCOUNT'
                    ? 'bg-[#F0B90B]/10 border-[#F0B90B]'
                    : 'bg-[#0B0E11] border-[#2B3139] hover:border-[#363C45]'
                }`}
              >
                <div className="text-xs font-bold text-[#EAECEF]">
                  2. Delete Member Account
                </div>
                <p className="text-[11px] text-[#848E9C] mt-1">
                  Permanently removes one member account from Cloud SQL &amp; local database (cannot delete Root Admin).
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdminDataResetMode('COMPLETE_PLATFORM_RESET');
                  setAdminDataResetConfirm('');
                }}
                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  adminDataResetMode === 'COMPLETE_PLATFORM_RESET'
                    ? 'bg-[#F6465D]/15 border-[#F6465D]'
                    : 'bg-[#0B0E11] border-[#2B3139] hover:border-[#363C45]'
                }`}
              >
                <div className="text-xs font-bold text-[#F6465D]">
                  3. Complete Platform Reset
                </div>
                <p className="text-[11px] text-[#848E9C] mt-1">
                  Wipes ALL member accounts, Spot &amp; AI Trade Engine Bot orders/configs, Smart Yield cycles, transactions &amp; cases; resets TE-ADMIN-0001 to genesis.
                </p>
              </button>
            </div>

            {adminDataResetMode === 'COMPLETE_PLATFORM_RESET' && (
              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-[#EAECEF]">
                    Also Reset Platform Settings (BSC Treasury &amp; Google Authenticator Toggle)
                  </div>
                  <div className="text-[11px] text-[#848E9C]">
                    When checked, restores BSC Treasury config, Global Business Plan rules, and Google Authenticator visibility (disabled) back to factory defaults.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={adminResetPlatformConfigs}
                  onChange={(e) => setAdminResetPlatformConfigs(e.target.checked)}
                  className="w-4 h-4 accent-[#F6465D]"
                />
              </label>
            )}

            <div className="grid sm:grid-cols-3 gap-3">
              {adminDataResetMode !== 'COMPLETE_PLATFORM_RESET' && (
                <div>
                  <label className="block text-[11px] text-[#848E9C] mb-1">
                    Target Member UID
                  </label>
                  <UidInput
                    value={adminDataResetUid}
                    onChange={setAdminDataResetUid}
                    placeholder="e.g. 12345678"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[#848E9C] mb-1">
                  PLATFORM_DATA_RESET_KEY
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={adminDataResetKey}
                  onChange={(e) => setAdminDataResetKey(e.target.value)}
                  placeholder="Secret data reset key"
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F6465D] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#848E9C] mb-1">
                  Type{' '}
                  <span className="font-mono font-bold text-[#EAECEF]">
                    {adminDataResetMode === 'COMPLETE_PLATFORM_RESET'
                      ? 'COMPLETE RESET'
                      : adminDataResetMode === 'DELETE_MEMBER_ACCOUNT'
                      ? 'DELETE ACCOUNT'
                      : 'RESET MEMBER'}
                  </span>
                </label>
                <input
                  type="text"
                  required
                  value={adminDataResetConfirm}
                  onChange={(e) => setAdminDataResetConfirm(e.target.value)}
                  placeholder={
                    adminDataResetMode === 'COMPLETE_PLATFORM_RESET'
                      ? 'COMPLETE RESET'
                      : adminDataResetMode === 'DELETE_MEMBER_ACCOUNT'
                      ? 'DELETE ACCOUNT'
                      : 'RESET MEMBER'
                  }
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F6465D] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busyKey === 'admin-data-reset'}
              className="px-5 h-10 rounded-xl bg-[#F6465D] hover:bg-[#FF5B71] disabled:opacity-50 text-white font-bold text-xs cursor-pointer inline-flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>
                {busyKey === 'admin-data-reset'
                  ? 'Executing Reset...'
                  : adminDataResetMode === 'COMPLETE_PLATFORM_RESET'
                  ? 'Execute Complete Platform Reset'
                  : adminDataResetMode === 'DELETE_MEMBER_ACCOUNT'
                  ? 'Delete Target Member Account'
                  : 'Reset Target Member Data'}
              </span>
            </button>
          </form>
        </div>
      )}

      {/* TAB: LEENA SUPPORT CASES & RESOLUTION */}
      {tab === 'support_cases' && (
        <div className="space-y-4">
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#EAECEF] flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#F0B90B]" />
                <span>Lucia Escalation &amp; Support Cases ({(snapshot.supportCases || []).length})</span>
              </h2>
              <p className="text-xs text-[#848E9C] mt-0.5">
                Cases created automatically by Lucia when a user asks for unresolved or Admin-only assistance. Review account snapshots and record your resolution note.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'OPEN', 'IN_REVIEW', 'RESOLVED'] as const).map((statusOpt) => (
                <button
                  key={statusOpt}
                  type="button"
                  onClick={() => setCaseStatusFilter(statusOpt)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    caseStatusFilter === statusOpt
                      ? 'bg-[#F0B90B] text-[#0B0E11]'
                      : 'bg-[#0B0E11] border border-[#2B3139] text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  {statusOpt}
                </button>
              ))}
            </div>
          </div>

          {(snapshot.supportCases || []).filter(
            (c) => caseStatusFilter === 'ALL' || c.status === caseStatusFilter
          ).length === 0 ? (
            <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-8 text-center text-xs text-[#848E9C]">
              No support cases match this filter.
            </div>
          ) : (
            <div className="space-y-4">
              {(snapshot.supportCases || [])
                .filter((c) => caseStatusFilter === 'ALL' || c.status === caseStatusFilter)
                .map((c) => {
                  const draft = caseDrafts[c.caseNumber] || {
                    status: c.status === 'OPEN' ? 'RESOLVED' : c.status,
                    note: c.adminResolutionNote || '',
                  };
                  return (
                    <div
                      key={c.id}
                      className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2B3139] pb-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] font-mono text-xs font-extrabold">
                              {c.caseNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                                c.status === 'RESOLVED'
                                  ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                                  : c.status === 'IN_REVIEW'
                                  ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                                  : 'bg-[#F6465D]/15 text-[#F6465D]'
                              }`}
                            >
                              {c.status}
                            </span>
                            <span className="text-xs font-mono text-[#848E9C]">{c.category}</span>
                          </div>
                          <h3 className="text-sm font-bold text-[#EAECEF]">{c.subject}</h3>
                          <div className="text-xs font-mono text-[#848E9C]">
                            Member: <span className="text-[#EAECEF]">{c.userName}</span> ·{' '}
                            <button
                              type="button"
                              onClick={() => handleLookupUidSubmit(undefined, c.userUid)}
                              className="text-[#F0B90B] hover:underline font-bold"
                            >
                              {c.userUid}
                            </button>{' '}
                            · {c.userEmail} · {formatDateTime(c.createdAt)}
                          </div>
                        </div>
                      </div>

                      {/* Account Snapshot Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-[11px] font-mono bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3">
                        <div>
                          <div className="text-[#848E9C] font-sans">KYC</div>
                          <div className="font-bold text-[#EAECEF]">{c.accountSnapshot.kycStatus}</div>
                        </div>
                        <div>
                          <div className="text-[#848E9C] font-sans">Free USDT</div>
                          <div className="font-bold text-[#0ECB81]">{c.accountSnapshot.usdtFree.toFixed(2)}</div>
                        </div>
                        <div>
                          <div className="text-[#848E9C] font-sans">Self Inv</div>
                          <div className="font-bold text-[#EAECEF]">{c.accountSnapshot.selfInvestmentUsdt.toFixed(2)}</div>
                        </div>
                        <div>
                          <div className="text-[#848E9C] font-sans">Active / Settled</div>
                          <div className="font-bold text-[#F0B90B]">
                            {c.accountSnapshot.activeCyclesCount} / {c.accountSnapshot.settledCyclesCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#848E9C] font-sans">Authenticator</div>
                          <div className="font-bold text-[#EAECEF]">
                            {c.accountSnapshot.authenticatorEnabled ? 'LINKED' : 'OFF'}
                          </div>
                        </div>
                        <div className="truncate">
                          <div className="text-[#848E9C] font-sans">BP20 Wallet</div>
                          <div className="font-bold text-[#EAECEF] truncate">
                            {c.accountSnapshot.bep20WalletAddress || c.accountSnapshot.selfCryptoWalletAddress || '—'}
                          </div>
                        </div>
                      </div>

                      {/* Question & Transcript */}
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#848E9C]">Member Query &amp; Lucia Transcript:</div>
                        <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3 space-y-2 max-h-48 overflow-y-auto text-xs">
                          {(c.transcript && c.transcript.length > 0
                            ? c.transcript
                            : [{ role: 'user' as const, text: c.question, timestamp: c.createdAt }]
                          ).map((msg, i) => (
                            <div
                              key={i}
                              className={`p-2 rounded-lg ${
                                msg.role === 'user'
                                  ? 'bg-[#181A20] border border-[#2B3139] text-[#EAECEF]'
                                  : 'bg-[#0ECB81]/5 border border-[#0ECB81]/20 text-[#EAECEF]'
                              }`}
                            >
                              <span className="font-mono font-bold text-[10px] uppercase mr-2 text-[#F0B90B]">
                                {msg.role === 'user' ? c.userUid : 'Lucia'}:
                              </span>
                              <span className="whitespace-pre-wrap">{msg.text}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Resolution Controls */}
                      {onResolveSupportCase && (
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-[#2B3139] items-end">
                          <div className="md:col-span-3">
                            <label className="block text-[11px] text-[#848E9C] mb-1">Case Status</label>
                            <select
                              value={draft.status}
                              onChange={(e) =>
                                setCaseDrafts((prev) => ({
                                  ...prev,
                                  [c.caseNumber]: {
                                    ...draft,
                                    status: e.target.value as SupportCaseStatus,
                                  },
                                }))
                              }
                              className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs font-bold text-[#EAECEF] outline-none"
                            >
                              <option value="OPEN">OPEN</option>
                              <option value="IN_REVIEW">IN_REVIEW</option>
                              <option value="RESOLVED">RESOLVED</option>
                            </select>
                          </div>
                          <div className="md:col-span-6">
                            <label className="block text-[11px] text-[#848E9C] mb-1">
                              Admin Resolution Note (visible to member)
                            </label>
                            <input
                              type="text"
                              value={draft.note}
                              onChange={(e) =>
                                setCaseDrafts((prev) => ({
                                  ...prev,
                                  [c.caseNumber]: { ...draft, note: e.target.value },
                                }))
                              }
                              placeholder="Enter resolution details or verification status..."
                              className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs text-[#EAECEF] outline-none"
                            />
                          </div>
                          <div className="md:col-span-3">
                            <button
                              type="button"
                              disabled={busyKey === `case:${c.caseNumber}`}
                              onClick={() =>
                                handleResolveCaseSubmit(c.caseNumber, draft.status, draft.note)
                              }
                              className="w-full h-10 px-4 rounded-xl bg-[#0ECB81] hover:bg-[#10D88B] disabled:opacity-50 text-[#0B0E11] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <ShieldCheck className="w-4 h-4" />
                              <span>
                                {busyKey === `case:${c.caseNumber}` ? 'Saving...' : 'Update Case'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: INVESTMENT CONTROL (ADMIN RISK GUARDRAILS) */}
      {tab === 'investment_control' && investmentControl && onSaveInvestmentControl && (
        <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-6">
          <InvestmentControlView
            embedded
            config={investmentControl}
            onSave={onSaveInvestmentControl}
          />
        </div>
      )}

      {/* KYC IDENTITY PROOF DOCUMENT VIEWER & VERIFICATION MODAL */}
      {inspectedKycUser && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectedKycUser(null)}
          role="dialog"
          aria-modal="true"
          aria-label="KYC Document Inspection"
        >
          <div
            className="bg-[#181A20] border border-[#2B3139] rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#2B3139] pb-4">
              <div>
                <div className="text-xs font-mono text-[#F0B90B] font-bold">
                  KYC DOCUMENT REVIEW · {inspectedKycUser.uid}
                </div>
                <h3 className="text-xl font-bold text-[#EAECEF] mt-0.5">
                  {inspectedKycUser.fullName}
                </h3>
                <div className="text-xs text-[#848E9C] mt-1 font-mono">
                  {inspectedKycUser.email}
                  {inspectedKycUser.fullMobile ? ` · ${inspectedKycUser.fullMobile}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedKycUser(null)}
                className="p-2 rounded-lg text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#2B3139]"
                aria-label="Close KYC modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#0B0E11] border border-[#2B3139] rounded-xl p-3.5">
              <div>
                <div className="text-[#848E9C]">Status</div>
                <div className="font-bold text-[#F0B90B] mt-0.5">{inspectedKycUser.kycStatus}</div>
              </div>
              <div>
                <div className="text-[#848E9C]">Document Type</div>
                <div className="font-bold text-[#EAECEF] mt-0.5">
                  {inspectedKycUser.kyc?.documentType || '—'}
                </div>
              </div>
              <div>
                <div className="text-[#848E9C]">Country / Last 4</div>
                <div className="font-mono text-[#EAECEF] mt-0.5">
                  {inspectedKycUser.kyc?.country || '—'} · ••••{inspectedKycUser.kyc?.documentLast4 || '0000'}
                </div>
              </div>
              <div>
                <div className="text-[#848E9C]">Authenticator</div>
                <div className="font-mono text-[#0ECB81] mt-0.5">
                  {inspectedKycUser.kyc?.authenticatorEnabled ? 'LINKED' : 'NOT LINKED'}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-[#848E9C]">BP20 (BEP20) Payout Address</div>
                <div className="font-mono text-[#EAECEF] mt-0.5 break-all">
                  {inspectedKycUser.kyc?.bep20WalletAddress || '—'}
                </div>
              </div>
            </div>

            {/* Side-by-Side Front Page & Back Page Identity Proofs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  title: 'Front Page Identity Proof',
                  name:
                    kycDocsCache[inspectedKycUser.uid]?.frontDocumentName ||
                    inspectedKycUser.kyc?.frontDocumentName,
                  dataUrl:
                    kycDocsCache[inspectedKycUser.uid]?.frontDocumentDataUrl ||
                    inspectedKycUser.kyc?.frontDocumentDataUrl,
                  hasFile: Boolean(
                    inspectedKycUser.kyc?.hasFrontDocument ||
                      inspectedKycUser.kyc?.frontDocumentDataUrl ||
                      kycDocsCache[inspectedKycUser.uid]?.frontDocumentDataUrl
                  ),
                },
                {
                  title: 'Back Page Identity Proof',
                  name:
                    kycDocsCache[inspectedKycUser.uid]?.backDocumentName ||
                    inspectedKycUser.kyc?.backDocumentName,
                  dataUrl:
                    kycDocsCache[inspectedKycUser.uid]?.backDocumentDataUrl ||
                    inspectedKycUser.kyc?.backDocumentDataUrl,
                  hasFile: Boolean(
                    inspectedKycUser.kyc?.hasBackDocument ||
                      inspectedKycUser.kyc?.backDocumentDataUrl ||
                      kycDocsCache[inspectedKycUser.uid]?.backDocumentDataUrl
                  ),
                },
              ].map((doc) => (
                <div
                  key={doc.title}
                  className="bg-[#0B0E11] border border-[#2B3139] rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="px-3.5 py-2.5 border-b border-[#2B3139] flex items-center justify-between text-xs">
                    <span className="font-bold text-[#EAECEF]">{doc.title}</span>
                    {doc.name && <span className="font-mono text-[11px] text-[#0ECB81] truncate max-w-[160px]">{doc.name}</span>}
                  </div>
                  <div className="p-3 flex-1 flex items-center justify-center min-h-[240px]">
                    {!doc.dataUrl ? (
                      <div className="text-xs text-[#848E9C]">
                        {kycDocsLoading && doc.hasFile
                          ? 'Loading identity document...'
                          : 'No file uploaded for this side.'}
                      </div>
                    ) : doc.dataUrl.startsWith('data:image/') ? (
                      <img
                        src={doc.dataUrl}
                        alt={doc.title}
                        className="w-full max-h-[360px] object-contain rounded-lg"
                      />
                    ) : (
                      <div className="text-center space-y-2">
                        <FileText className="w-10 h-10 text-[#F0B90B] mx-auto" />
                        <div className="text-xs font-mono text-[#EAECEF]">{doc.name || 'PDF Document'}</div>
                        <a
                          href={doc.dataUrl}
                          download={doc.name || `${doc.title}.pdf`}
                          className="inline-block px-3 py-1.5 rounded-lg bg-[#F0B90B] text-[#0B0E11] text-xs font-bold"
                        >
                          Download Document
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Admin Verification Controls */}
            <div className="pt-4 border-t border-[#2B3139] space-y-3">
              <div>
                <label className="block text-xs text-[#848E9C] mb-1">
                  Rejection Reason (if requesting re-upload)
                </label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Optional note (e.g. Back page photo is blurry, please re-upload)"
                  className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] rounded-lg text-xs text-[#EAECEF] outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={busyKey === `${inspectedKycUser.userId}:REJECT_KYC`}
                  onClick={() =>
                    runUserAction(inspectedKycUser.userId, 'REJECT_KYC', undefined, rejectReason)
                  }
                  className="px-4 h-10 rounded-xl bg-[#F6465D]/15 hover:bg-[#F6465D]/25 text-[#F6465D] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  Reject &amp; Request Re-upload
                </button>
                <button
                  type="button"
                  disabled={busyKey === `${inspectedKycUser.userId}:APPROVE_KYC`}
                  onClick={() => runUserAction(inspectedKycUser.userId, 'APPROVE_KYC')}
                  className="px-5 h-10 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11] text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {busyKey === `${inspectedKycUser.userId}:APPROVE_KYC`
                    ? 'Verifying...'
                    : 'Approve & Verify KYC (Tier 2)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUPER ADMIN RESET MEMBER PASSWORD MODAL */}
      {resetPasswordUser && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setResetPasswordUser(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Reset Member Password"
        >
          <form
            onSubmit={handleModalPasswordResetSubmit}
            onClick={(e) => e.stopPropagation()}
            className="bg-[#181A20] border border-[#2B3139] rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#2B3139] pb-3.5">
              <div>
                <div className="text-xs font-mono text-[#F0B90B] font-bold flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>ADMIN PASSWORD RESET · {resetPasswordUser.uid}</span>
                </div>
                <h3 className="text-lg font-bold text-[#EAECEF] mt-1">
                  {resetPasswordUser.fullName}
                </h3>
                <div className="text-xs font-mono text-[#848E9C] mt-0.5">
                  {resetPasswordUser.email}
                  {resetPasswordUser.fullMobile ? ` · ${resetPasswordUser.fullMobile}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetPasswordUser(null)}
                className="p-1.5 rounded-lg text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#2B3139]"
                aria-label="Close password reset modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139] flex items-center justify-between text-xs font-mono">
              <span className="text-[#848E9C]">Current Password</span>
              <span className="font-bold text-[#F0B90B]">
                {resetPasswordUser.adminVisiblePassword || 'Encrypted'}
              </span>
            </div>

            {modalPasswordError && (
              <div className="px-3 py-2 rounded-lg bg-[#F6465D]/10 border border-[#F6465D]/30 text-xs text-[#F6465D]">
                {modalPasswordError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[#848E9C]">New Member Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateStrongMemberPassword();
                      setModalNewPassword(generated);
                      setModalConfirmPassword(generated);
                      setShowModalPassword(true);
                      setModalPasswordError(null);
                    }}
                    className="text-[11px] font-bold text-[#F0B90B] hover:underline"
                  >
                    Generate Strong Password
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showModalPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={modalNewPassword}
                    onChange={(e) => setModalNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full h-10 pl-9 pr-9 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowModalPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#848E9C] hover:text-[#EAECEF] p-1"
                    aria-label={showModalPassword ? 'Hide password' : 'Show password'}
                  >
                    {showModalPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showModalPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={modalConfirmPassword}
                    onChange={(e) => setModalConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full h-10 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#848E9C]">
              Applying a password reset updates scrypt credentials and immediately invalidates any prior active sessions for {resetPasswordUser.uid}.
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2B3139]">
              <button
                type="button"
                onClick={() => setResetPasswordUser(null)}
                className="h-9 px-3.5 rounded-xl bg-[#2B3139] hover:bg-[#363C46] text-xs font-semibold text-[#EAECEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === `${resetPasswordUser.userId}:SET_PASSWORD`}
                className="h-9 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-50 text-[#0B0E11] text-xs font-extrabold"
              >
                {busyKey === `${resetPasswordUser.userId}:SET_PASSWORD`
                  ? 'Resetting Password...'
                  : 'Reset Member Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Block Member Account Confirmation Modal */}
      {blockModalUser && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setBlockModalUser(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await runUserAction(
                blockModalUser.userId,
                'BLOCK_USER',
                undefined,
                blockReasonInput.trim() || undefined
              );
            }}
            className="w-full max-w-md bg-[#181A20] border border-[#F6465D]/45 rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold text-[#F6465D] uppercase">
                  <Ban className="w-3.5 h-3.5" />
                  <span>Block Member Account</span>
                </div>
                <h3 className="text-base font-extrabold text-[#EAECEF] mt-0.5">
                  {blockModalUser.fullName}
                </h3>
                <div className="text-xs font-mono text-[#848E9C]">
                  UID: <span className="text-[#F0B90B] font-bold">{blockModalUser.uid}</span> ·{' '}
                  {blockModalUser.email}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBlockModalUser(null)}
                className="p-1.5 rounded-lg text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#2B3139]"
                aria-label="Close block account modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#F6465D]/10 border border-[#F6465D]/30 text-xs text-[#EAECEF] space-y-1">
              <div className="font-bold text-[#F6465D]">
                Blocking this ID immediately enforces:
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#EAECEF]/90">
                <li>All transactions, spot/futures/options/P2P trades, and AI Bot execution are blocked.</li>
                <li>All deposits and withdrawals (including on-chain BEP20 &amp; admin USDT adjustments) are disabled.</li>
                <li>All Wealth Plan auto-withdrawals, maturity auto-payouts, and Level ROI auto-payouts are suspended.</li>
              </ul>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                Block Reason (Optional)
              </label>
              <input
                type="text"
                value={blockReasonInput}
                onChange={(e) => setBlockReasonInput(e.target.value)}
                placeholder="e.g. Compliance review or security hold"
                maxLength={180}
                className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F6465D] rounded-lg text-xs text-[#EAECEF] outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2B3139]">
              <button
                type="button"
                onClick={() => setBlockModalUser(null)}
                className="h-9 px-3.5 rounded-xl bg-[#2B3139] hover:bg-[#363C46] text-xs font-semibold text-[#EAECEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === `${blockModalUser.userId}:BLOCK_USER`}
                className="h-9 px-4 rounded-xl bg-[#F6465D] hover:bg-[#F6465D]/90 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>
                  {busyKey === `${blockModalUser.userId}:BLOCK_USER`
                    ? 'Blocking...'
                    : 'Confirm Block Account'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
