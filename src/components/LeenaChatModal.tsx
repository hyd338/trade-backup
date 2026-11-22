import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Clock,
  FileText,
  Send,
  ShieldCheck,
  Sparkles,
  Ticket,
  X,
} from 'lucide-react';
import { getCycleUnlockStatus } from '../data/businessPlan';
import type {
  FixedInvestmentOrder,
  KycDetails,
  SupportCaseRecord,
  SupportChatMessage,
  UserProfile,
} from '../types/trading';
import { apiFetch } from '../utils/api';
import { formatDateTime } from '../utils/format';

interface LeenaChatModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  kyc: KycDetails;
  googleAuthenticatorEnabled?: boolean;
  fixedInvestments: FixedInvestmentOrder[];
  usdtFree: number;
}

export const LeenaChatModal: React.FC<LeenaChatModalProps> = ({
  open,
  onClose,
  user,
  kyc,
  googleAuthenticatorEnabled = false,
  fixedInvestments,
  usdtFree,
}) => {
  const [activeTab, setActiveTab] = useState<'chat' | 'cases'>('chat');
  const [messages, setMessages] = useState<SupportChatMessage[]>(() => [
    {
      role: 'assistant',
      text: `Hello ${user.fullName}! I am Lucia, your Trade Engine assistant. I have checked account ${user.tradeEngineUid}. Ask me about Wealth Plan cycles (56D / 28D / 14D / 7D), Instant 12-level ROI-on-ROI, Rank matching & fresh volume, or KYC payout wallets. If an issue requires Admin action, I will assign a persistent Case Number automatically.`,
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cases, setCases] = useState<SupportCaseRecord[]>([]);
  const [casesLoading, setCasesLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const unlockStatus = getCycleUnlockStatus(fixedInvestments);
  const activeWalletTarget = kyc.bep20WalletAddress || kyc.selfCryptoWalletAddress || '';

  const loadCases = useCallback(async () => {
    setCasesLoading(true);
    try {
      const res = await apiFetch<{ cases: SupportCaseRecord[] }>('/api/chat/cases');
      setCases(res.cases || []);
    } catch {
      // Keep existing list on transient error
    } finally {
      setCasesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    loadCases();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, loadCases]);

  useEffect(() => {
    if (scrollRef.current && activeTab === 'chat') {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, activeTab, sending]);

  if (!open) return null;

  const sendMessage = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || sending) return;
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const nextUserMsg: SupportChatMessage = {
      role: 'user',
      text: q,
      timestamp: nowIso,
    };
    const prevHistory = messages.slice(-10);
    setMessages((prev) => [...prev, nextUserMsg]);
    if (!questionText) setInput('');
    setSending(true);
    try {
      const res = await apiFetch<{
        reply: string;
        escalated: boolean;
        caseRecord: SupportCaseRecord | null;
      }>('/api/chat/lucia', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          history: prevHistory,
        }),
      });
      const assistantMsg: SupportChatMessage = {
        role: 'assistant',
        text: res.reply,
        timestamp: new Date().toISOString(),
        caseNumber: res.caseRecord?.caseNumber,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (res.caseRecord) {
        setCases((prev) => [res.caseRecord!, ...prev.filter((c) => c.id !== res.caseRecord!.id)]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Lucia right now.';
      setErrorMsg(msg);
    } finally {
      setSending(false);
    }
  };

  const handleManualEscalate = async () => {
    if (escalating) return;
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
    const question = input.trim() || lastUserMessage?.text || 'Member requested manual Admin support review.';
    setErrorMsg(null);
    setEscalating(true);
    try {
      const res = await apiFetch<{ caseRecord: SupportCaseRecord }>('/api/chat/escalate', {
        method: 'POST',
        body: JSON.stringify({
          question,
          subject: question.slice(0, 80),
          category: 'MEMBER_ESCALATION',
          history: messages.slice(-10),
        }),
      });
      const created = res.caseRecord;
      if (input.trim()) setInput('');
      setCases((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `I have logged a formal escalation ticket for Super Admin Back Office review.\n\nCase Number Assigned: ${created.caseNumber}. You can track the Admin's response inside the "My Support Cases" tab.`,
          timestamp: new Date().toISOString(),
          caseNumber: created.caseNumber,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create escalation case.');
    } finally {
      setEscalating(false);
    }
  };

  const quickPrompts = [
    'Check my account status & unlocked cycles',
    'How does Instant 12-level ROI on ROI work?',
    'Why are 14D and 7D locked initially?',
    'How do I update my BP20 wallet in KYC?',
  ];

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="leena-chat-title"
    >
      <div
        className="w-full sm:max-w-2xl h-[92vh] sm:h-[82vh] bg-[#181A20] border border-[#2B3139] sm:rounded-2xl rounded-t-2xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#0B0E11] border-b border-[#2B3139] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F0B90B]/15 border border-[#F0B90B]/40 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-[#F0B90B]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="leena-chat-title" className="text-sm sm:text-base font-extrabold text-[#EAECEF] truncate">
                  Lucia · Trade Engine Support
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-mono font-bold">
                  LIVE UID CHECK
                </span>
              </div>
              <div className="text-[11px] font-mono text-[#848E9C] truncate">
                {user.tradeEngineUid} · {usdtFree.toFixed(2)} USDT · KYC {kyc.status}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Lucia chat"
            className="w-8 h-8 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[#848E9C] hover:text-[#EAECEF] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Account Status Strip */}
        <div className="px-4 py-2 bg-[#0B0E11]/60 border-b border-[#2B3139] flex flex-wrap items-center gap-2 text-[10px] font-mono shrink-0">
          <span className="px-2 py-0.5 rounded bg-[#181A20] border border-[#2B3139] text-[#EAECEF]">
            Cycles: <strong className="text-[#0ECB81]">56D/28D Open</strong> ·{' '}
            <strong className={unlockStatus.unlocked14 ? 'text-[#0ECB81]' : 'text-[#848E9C]'}>
              14D {unlockStatus.unlocked14 ? 'Open' : 'Locked'}
            </strong>{' '}
            ·{' '}
            <strong className={unlockStatus.unlocked7 ? 'text-[#0ECB81]' : 'text-[#848E9C]'}>
              7D {unlockStatus.unlocked7 ? 'Open' : 'Locked'}
            </strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-[#181A20] border border-[#2B3139] text-[#EAECEF]">
            Payout Wallet:{' '}
            <strong className={activeWalletTarget ? 'text-[#0ECB81]' : 'text-[#F0B90B]'}>
              {activeWalletTarget
                ? `${activeWalletTarget.slice(0, 8)}...${activeWalletTarget.slice(-4)}`
                : 'Not Set (KYC)'}
            </strong>
          </span>
          {googleAuthenticatorEnabled && (
            <span className="px-2 py-0.5 rounded bg-[#181A20] border border-[#2B3139] text-[#EAECEF]">
              Authenticator:{' '}
              <strong className={kyc.authenticatorEnabled ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                {kyc.authenticatorEnabled ? 'Linked' : 'Unlinked'}
              </strong>
            </span>
          )}
        </div>

        {/* Tabs */}
        <div className="px-4 pt-2 bg-[#181A20] border-b border-[#2B3139] flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'chat'
                ? 'border-[#F0B90B] text-[#F0B90B]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Chat with Lucia</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('cases');
              loadCases();
            }}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'cases'
                ? 'border-[#F0B90B] text-[#F0B90B]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>My Support Cases ({cases.length})</span>
          </button>
        </div>

        {activeTab === 'chat' ? (
          <>
            {/* Quick Prompts */}
            <div className="px-4 py-2 bg-[#0B0E11]/40 border-b border-[#2B3139] flex items-center gap-1.5 overflow-x-auto shrink-0">
              {quickPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={sending}
                  onClick={() => sendMessage(p)}
                  className="px-2.5 py-1 rounded-lg bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-[11px] text-[#EAECEF] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0B0E11]/30">
              {messages.map((m, idx) => {
                const isUser = m.role === 'user';
                return (
                  <div
                    key={`${idx}-${m.timestamp}`}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm space-y-2 ${
                        isUser
                          ? 'bg-[#F0B90B] text-[#0B0E11] font-medium'
                          : 'bg-[#181A20] border border-[#2B3139] text-[#EAECEF]'
                      }`}
                    >
                      {!isUser && (
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#F0B90B] uppercase tracking-wide">
                          <Bot className="w-3 h-3" />
                          <span>Lucia Assistant</span>
                        </div>
                      )}
                      <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>
                      {m.caseNumber && (
                        <div className="pt-1.5 border-t border-[#2B3139] flex items-center justify-between gap-2 text-[11px] font-mono">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] font-bold">
                            <Ticket className="w-3 h-3" />
                            {m.caseNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('cases')}
                            className="text-[#F0B90B] hover:underline font-sans font-semibold cursor-pointer"
                          >
                            Track Case →
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-2xl px-3.5 py-2.5 bg-[#181A20] border border-[#2B3139] text-xs text-[#848E9C]">
                    Lucia is checking your live UID status...
                  </div>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="mx-4 mb-2 px-3 py-2 rounded-lg bg-[#F6465D]/10 border border-[#F6465D]/40 text-xs text-[#F6465D] flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Input Footer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-3 bg-[#0B0E11] border-t border-[#2B3139] flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Lucia about your UID, returns, ranks, or KYC wallet..."
                className="flex-1 h-10 px-3.5 bg-[#181A20] border border-[#2B3139] focus:border-[#F0B90B] rounded-xl text-xs sm:text-sm text-[#EAECEF] outline-none"
              />
              <button
                type="button"
                disabled={escalating || sending}
                onClick={handleManualEscalate}
                title="Create a Case Number for Super Admin review"
                className="h-10 px-3 rounded-xl bg-[#181A20] border border-[#2B3139] hover:border-[#F0B90B] text-xs font-bold text-[#F0B90B] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {escalating ? 'Logging...' : 'Escalate'}
              </button>
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="h-10 px-4 rounded-xl bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-50 text-[#0B0E11] font-extrabold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </>
        ) : (
          /* Support Cases Tab */
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0B0E11]/30">
            <div className="flex items-center justify-between">
              <div className="text-xs text-[#848E9C]">
                Persistent support cases logged by Lucia for Super Admin resolution.
              </div>
              <button
                type="button"
                onClick={loadCases}
                className="text-xs font-bold text-[#F0B90B] hover:underline cursor-pointer"
              >
                {casesLoading ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>

            {cases.length === 0 ? (
              <div className="rounded-2xl bg-[#181A20] border border-[#2B3139] p-6 text-center space-y-2">
                <FileText className="w-8 h-8 text-[#848E9C] mx-auto" />
                <div className="text-sm font-bold text-[#EAECEF]">No Support Cases Yet</div>
                <p className="text-xs text-[#848E9C]">
                  Whenever Lucia cannot resolve an account-specific request immediately or you click Escalate, a Case Number (TE-CASE-XXXXXX) appears here.
                </p>
              </div>
            ) : (
              cases.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl bg-[#181A20] border border-[#2B3139] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] font-mono text-xs font-extrabold">
                        {c.caseNumber}
                      </span>
                      <span className="text-xs font-mono text-[#848E9C]">{c.category}</span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                        c.status === 'RESOLVED'
                          ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                          : c.status === 'IN_REVIEW'
                          ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                          : 'bg-[#F6465D]/15 text-[#F6465D]'
                      }`}
                    >
                      {c.status === 'RESOLVED' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {c.status}
                    </span>
                  </div>

                  <div className="text-sm font-bold text-[#EAECEF]">{c.subject}</div>
                  <div className="text-xs text-[#848E9C] bg-[#0B0E11] border border-[#2B3139] rounded-lg p-2.5">
                    {c.question}
                  </div>

                  {c.adminResolutionNote && (
                    <div className="p-2.5 rounded-lg bg-[#0ECB81]/10 border border-[#0ECB81]/30 text-xs space-y-1">
                      <div className="font-bold text-[#0ECB81] inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Admin Resolution Note ({c.resolvedByUid || 'TE-ADMIN-0001'}):
                      </div>
                      <div className="text-[#EAECEF]">{c.adminResolutionNote}</div>
                    </div>
                  )}

                  <div className="text-[10px] font-mono text-[#848E9C] flex items-center justify-between">
                    <span>Created: {formatDateTime(c.createdAt)}</span>
                    {c.resolvedAt && <span>Resolved: {formatDateTime(c.resolvedAt)}</span>}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
