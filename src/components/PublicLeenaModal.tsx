import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Send,
  Sparkles,
  Ticket,
  X,
} from 'lucide-react';
import type { SupportCaseRecord, SupportChatMessage } from '../types/trading';
import { apiFetch } from '../utils/api';
import { formatDateTime } from '../utils/format';
import { UidInput } from './UidInput';

interface PublicLeenaModalProps {
  open: boolean;
  onClose: () => void;
}

export const PublicLeenaModal: React.FC<PublicLeenaModalProps> = ({ open, onClose }) => {
  const [lookupUid, setLookupUid] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [messages, setMessages] = useState<SupportChatMessage[]>([
    {
      role: 'assistant',
      text: 'Hello! I am Leena, your Trade Engine public assistant. Ask me anything about Wealth Plan timeframes (56D / 28D / 14D / 7D), Instant 12-Level ROI-on-ROI, Rank Rewards, or KYC Crypto Wallets. Enter your TE- User ID above if you want me to check your account status immediately.',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastCreatedCase, setLastCreatedCase] = useState<SupportCaseRecord | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages]);

  if (!open) return null;

  const sendMessage = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || sending) return;
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const userMsg: SupportChatMessage = { role: 'user', text: q, timestamp: nowIso };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!questionText) setInput('');
    setSending(true);
    try {
      const res = await apiFetch<{
        reply: string;
        escalated: boolean;
        caseRecord: SupportCaseRecord | null;
      }>('/api/chat/public-leena', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          lookupUid: lookupUid.trim() || undefined,
          contactEmail: contactEmail.trim() || undefined,
          history: messages.slice(-10),
        }),
      });
      const botMsg: SupportChatMessage = {
        role: 'assistant',
        text: res.reply,
        timestamp: new Date().toISOString(),
        caseNumber: res.caseRecord?.caseNumber,
      };
      setMessages((prev) => [...prev, botMsg]);
      if (res.caseRecord) {
        setLastCreatedCase(res.caseRecord);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Leena right now.');
    } finally {
      setSending(false);
    }
  };

  const handleManualEscalate = async () => {
    const lastUserMsg =
      [...messages].reverse().find((m) => m.role === 'user')?.text ||
      input.trim() ||
      'Request Admin Back Office review from public portal.';
    setEscalating(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ caseRecord: SupportCaseRecord }>('/api/chat/public-escalate', {
        method: 'POST',
        body: JSON.stringify({
          question: lastUserMsg,
          lookupUid: lookupUid.trim() || undefined,
          contactEmail: contactEmail.trim() || undefined,
          subject: 'Public Portal Escalation',
          category: 'PUBLIC_INQUIRY',
          history: messages.slice(-10),
        }),
      });
      setLastCreatedCase(res.caseRecord);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Support Case Number Created: ${res.caseRecord.caseNumber}. Super Admin Back Office (TE-ADMIN-0001) can now inspect and resolve this inquiry.`,
          timestamp: new Date().toISOString(),
          caseNumber: res.caseRecord.caseNumber,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create support case.');
    } finally {
      setEscalating(false);
    }
  };

  const quickPrompts = [
    'Check my UID account status and unlocked cycles',
    'How do 56D, 28D, 14D and 7D plans unlock?',
    'Explain instant 12-level ROI-on-ROI rewards',
    'How do I add a BP20 wallet in KYC?',
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Leena Public Chatbot"
    >
      <div
        className="bg-[#181A20] border border-[#2B3139] rounded-2xl w-full max-w-xl h-[84vh] max-h-[680px] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[#2B3139] bg-[#0B0E11] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0ECB81]/15 border border-[#0ECB81]/40 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-[#0ECB81]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-[#EAECEF]">Leena — Chatbot Options</span>
                <span className="px-1.5 py-0.5 rounded bg-[#0ECB81]/15 text-[#0ECB81] text-[10px] font-bold">
                  PUBLIC & UID CHECK
                </span>
              </div>
              <div className="text-[11px] text-[#848E9C] truncate">
                Instant Business Plan answers, live UID status check & Admin Case escalation
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#2B3139] shrink-0"
            aria-label="Close Leena chatbot"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Optional UID + Email Check Strip */}
        <div className="px-4 py-2.5 bg-[#0B0E11]/70 border-b border-[#2B3139] grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] uppercase tracking-wider text-[#848E9C] mb-1">
              Check User ID (Optional)
            </label>
            <UidInput
              value={lookupUid}
              onChange={setLookupUid}
              placeholder="12345678"
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-[10px] uppercase tracking-wider text-[#848E9C] mb-1">
              Contact Email (If Escalating)
            </label>
            <input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full px-3 py-2 rounded-lg bg-[#181A20] border border-[#2B3139] text-xs text-[#EAECEF] focus:outline-none focus:border-[#0ECB81]"
            />
          </div>
        </div>

        {lastCreatedCase && (
          <div className="mx-4 mt-2.5 px-3 py-2 rounded-xl bg-[#0ECB81]/10 border border-[#0ECB81]/40 flex items-center justify-between gap-2 text-xs text-[#0ECB81]">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Case Assigned: <strong className="font-mono">{lastCreatedCase.caseNumber}</strong> (Visible to Admin)
            </span>
          </div>
        )}

        {/* Quick Prompts */}
        <div className="px-4 pt-2.5 pb-1.5 flex items-center gap-1.5 overflow-x-auto border-b border-[#2B3139]/60">
          <Sparkles className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => sendMessage(qp)}
              disabled={sending}
              className="px-2.5 py-1 rounded-lg bg-[#0B0E11] border border-[#2B3139] text-[11px] text-[#EAECEF] hover:border-[#F0B90B] whitespace-nowrap cursor-pointer"
            >
              {qp}
            </button>
          ))}
        </div>

        {/* Transcript */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((msg, idx) => {
            const isUser = msg.role === 'user';
            return (
              <div key={`${msg.timestamp}-${idx}`} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    isUser
                      ? 'bg-[#F0B90B] text-[#0B0E11] font-medium rounded-br-xs'
                      : 'bg-[#0B0E11] border border-[#2B3139] text-[#EAECEF] rounded-bl-xs'
                  }`}
                >
                  {!isUser && (
                    <div className="text-[10px] font-bold text-[#0ECB81] mb-1">Leena · Trade Engine</div>
                  )}
                  <div>{msg.text}</div>
                  {msg.caseNumber && (
                    <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0ECB81]/15 border border-[#0ECB81]/40 text-[11px] font-mono font-bold text-[#0ECB81]">
                      <Ticket className="w-3 h-3" />
                      Case #{msg.caseNumber}
                    </div>
                  )}
                  <div className={`text-[10px] mt-1 ${isUser ? 'text-[#0B0E11]/70' : 'text-[#848E9C]'}`}>
                    {formatDateTime(msg.timestamp)}
                  </div>
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-2xl px-3.5 py-2.5 text-xs text-[#848E9C]">
                Leena is checking Trade Engine records...
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-[#F6465D]/10 border border-[#F6465D]/40 text-xs text-[#F6465D] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Composer */}
        <div className="p-3 border-t border-[#2B3139] bg-[#0B0E11] space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Leena about Business Plan, UID status, or payouts..."
              className="flex-1 px-3 py-2.5 rounded-xl bg-[#181A20] border border-[#2B3139] text-xs text-[#EAECEF] focus:outline-none focus:border-[#0ECB81]"
            />
            <button
              type="button"
              onClick={handleManualEscalate}
              disabled={escalating || sending}
              title="Assign a Case Number for Super Admin resolution"
              className="px-3 py-2.5 rounded-xl bg-[#2B3139] hover:bg-[#363E48] text-xs font-semibold text-[#F0B90B] inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Ticket className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{escalating ? 'Creating...' : 'Create Case'}</span>
            </button>
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-4 py-2.5 rounded-xl bg-[#0ECB81] hover:bg-[#0ECB81]/90 disabled:opacity-50 text-xs font-bold text-[#0B0E11] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
