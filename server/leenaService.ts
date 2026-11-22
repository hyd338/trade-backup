import { GoogleGenAI, Type } from '@google/genai';
import type { SupportCaseAccountSnapshot, SupportChatMessage } from '../src/types/trading.ts';

export interface LeenaEvaluationResult {
  canAnswer: boolean;
  reply: string;
  needsEscalation: boolean;
  caseCategory: string;
  caseSubject: string;
}

const aiClient = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Gemini request timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateLeenaStructuredJson(params: {
  contents: string;
  systemInstruction: string;
}) {
  const config = {
    systemInstruction: params.systemInstruction,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        canAnswer: {
          type: Type.BOOLEAN,
          description:
            'True if Lucia answered using rules and live account data; false if Admin escalation is needed.',
        },
        reply: {
          type: Type.STRING,
          description:
            'Clear, helpful response to the user referencing their UID/status when relevant.',
        },
        needsEscalation: {
          type: Type.BOOLEAN,
          description:
            'True if a persistent support Case Number must be created for Admin resolution.',
        },
        caseCategory: {
          type: Type.STRING,
          description:
            'Short uppercase category like DEPOSIT_DISPUTE, KYC_REVIEW, PAYOUT_ISSUE, ACCOUNT_ACCESS, BUSINESS_PLAN, or GENERAL_SUPPORT.',
        },
        caseSubject: {
          type: Type.STRING,
          description: 'Concise 4-8 word case title summarizing the issue.',
        },
      },
      required: ['canAnswer', 'reply', 'needsEscalation', 'caseCategory', 'caseSubject'],
    },
  };

  try {
    return await withTimeout(
      aiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: params.contents,
        config,
      }),
      12000
    );
  } catch {
    return await withTimeout(
      aiClient.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: params.contents,
        config,
      }),
      12000
    );
  }
}

const LEENA_SYSTEM_INSTRUCTION = `
You are Lucia, the official Trade Engine Account & Business Plan Specialist AI assistant.
Be accurate, concise, polite, and grounded strictly in the user's real Trade Engine account snapshot and the verified platform rules below.

VERIFIED TRADE ENGINE PLATFORM RULES:
1. Permanent Account UID: Every registered user receives a permanent "TE-XXXXXXXX" UID stored permanently in Trade Engine genealogy, referral tree, and PostgreSQL records. Accounts are NEVER deleted or terminated when an investment package expires.
2. Progressive Smart Yield Returns Timeframes:
   - 56 Days (54% ROI, 154% total return) and 28 Days (24% ROI, 124% total return) are immediately available to all users.
   - 14 Days (10% ROI, 110% total return) unlocks ONLY after the user completes (SETTLED) at least one 56-Day or 28-Day investment cycle.
   - 7 Days (4% ROI, 104% total return) unlocks ONLY after the user completes (SETTLED) at least one 14-Day investment cycle.
   - Minimum investment is 10 USDT.
3. Instant 12-Level ROI-on-ROI Commissions:
   - All 12 upline levels are open immediately upon partner investment across all timeframes (56D, 28D, 14D, 7D).
   - Payout percentages on partner cycle ROI profit: L1 20%, L2 10%, L3 6%, L4 4%, L5 2%, L6 2%, L7-L12 1% each (total 50%), minus 10% admin fee if enabled.
   - Benchmark example: B invests 1,000 USDT in 56D (54% = 540 USDT profit) -> A (Level 1) earns 20% of 540 = 108 USDT minus 10% admin (10.80) = 97.20 USDT credited INSTANTLY to A's USDT wallet.
4. Rank Rewards & Volume Deduction Rules:
   - Silver Rank requires 5,000 USDT Strong Leg and 5,000 USDT Weaker Leg (100 USDT instant + 25 USDT/week for 10 weeks).
   - If an investment expires and the user withdraws funds, that withdrawn amount is subtracted from self-investment and upline leg volumes (e.g., 5,000 - 1,000 withdrawn = 4,000).
   - Single-Claim Lock: Each rank can only be achieved and claimed ONCE (if volume drops below 5,000 and returns to 5,000, Silver cannot be claimed again).
   - Fresh Sequential Progression: After claiming Silver (5,000/5,000), Gold Rank requires a FRESH 10,000/10,000 business volume above the consumed 5,000 (so 15,000/15,000 cumulative if no withdrawals); Diamond requires a FRESH 25,000/25,000 beyond Gold; Platinum requires fresh 50,000/50,000; Ruby requires fresh 100,000/100,000.
5. KYC BP20 Payout Wallet & Security:
   - Users add or update their BP20 (BEP20) Wallet Address on the KYC page.
   - When Google Authenticator (2FA) is enabled by the Platform Admin, adding or updating the BP20 payout wallet requires verifying with a 6-digit Google Authenticator (TOTP) code; when disabled, members can save their BP20 payout wallet directly on the KYC page.
   - Once saved, Wealth Plan (Smart Yield Returns) settlements route payouts automatically to the configured BP20 wallet address.

ESCALATION POLICY:
- Always answer questions directly when the answer can be determined from the platform rules and the user's live account snapshot (e.g., "What is my status?", "Why is 14D/7D locked?", "Explain ROI-on-ROI", "How much fresh volume do I need for Gold?"). Set "needsEscalation": false and "canAnswer": true.
- Set "needsEscalation": true and "canAnswer": false ONLY when the user reports a dispute, missing transaction/deposit/withdrawal hash, manual KYC document dispute, missing payout discrepancy, bug, account adjustment request, or asks to speak to / raise a ticket for Super Admin review.
- When escalating, explain clearly that a support Case Number is being generated for Admin Back Office resolution.
`.trim();

export async function askLeenaAssistant(params: {
  question: string;
  history: SupportChatMessage[];
  accountSnapshot: SupportCaseAccountSnapshot & {
    unlockedCycles: string[];
    lockedCycles: string[];
    totalLevelCommissionUsdt: number;
    rankConsumedVolumeUsdt: number;
    freshStrongLegUsdt: number;
    freshWeakerLegUsdt: number;
  };
}): Promise<LeenaEvaluationResult> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const recentHistory = params.history.slice(-10).map((msg) => ({
    role: msg.role === 'assistant' ? 'Lucia' : 'User',
    text: msg.text,
  }));

  const prompt = JSON.stringify({
    authenticatedUserAccountStatus: params.accountSnapshot,
    recentConversationHistory: recentHistory,
    currentUserQuestion: params.question,
  });

  try {
    const response = await generateLeenaStructuredJson({
      contents: prompt,
      systemInstruction: LEENA_SYSTEM_INSTRUCTION,
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Lucia returned an empty response.');
    }
    const parsed = JSON.parse(rawText) as Partial<LeenaEvaluationResult>;
    return {
      canAnswer: Boolean(parsed.canAnswer),
      reply:
        String(parsed.reply || '').trim() ||
        'I reviewed your Trade Engine account and logged this inquiry for Super Admin inspection.',
      needsEscalation: Boolean(parsed.needsEscalation),
      caseCategory: String(parsed.caseCategory || 'GENERAL_SUPPORT').toUpperCase(),
      caseSubject: String(parsed.caseSubject || 'Member Support Inquiry').slice(0, 120),
    };
  } catch {
    return buildDeterministicFallback({
      question: params.question,
      uid: params.accountSnapshot.uid,
      kycStatus: params.accountSnapshot.kycStatus,
      unlockedCycles: params.accountSnapshot.unlockedCycles,
      lockedCycles: params.accountSnapshot.lockedCycles,
      activeCyclesCount: params.accountSnapshot.activeCyclesCount,
      settledCyclesCount: params.accountSnapshot.settledCyclesCount,
    });
  }
}

function buildDeterministicFallback(params: {
  question: string;
  uid?: string;
  kycStatus?: string;
  unlockedCycles?: string[];
  lockedCycles?: string[];
  activeCyclesCount?: number;
  settledCyclesCount?: number;
}): LeenaEvaluationResult {
  const q = params.question.toLowerCase();
  const isDisputeOrAdmin =
    /missing|dispute|hash|tx|bug|error|refund|freeze|locked account|admin|ticket|case|agent|human|helpdesk|support/.test(
      q
    );
  if (isDisputeOrAdmin) {
    return {
      canAnswer: false,
      needsEscalation: true,
      caseCategory: 'ADMIN_REVIEW',
      caseSubject: 'Member Inquiry Escalation',
      reply: `I checked account ${params.uid || 'your Trade Engine UID'} (KYC: ${params.kycStatus || 'UNVERIFIED'}) and am escalating this request to our Super Admin Back Office with a Case Number for direct resolution.`,
    };
  }
  if (/14|7|unlock|cycle|timeframe|plan|56|28/.test(q)) {
    return {
      canAnswer: true,
      needsEscalation: false,
      caseCategory: 'BUSINESS_PLAN',
      caseSubject: 'Timeframe Unlock Inquiry',
      reply: `Account ${params.uid || 'Status'}: KYC ${params.kycStatus || 'UNVERIFIED'} · Active Cycles: ${params.activeCyclesCount ?? 0} · Settled Cycles: ${params.settledCyclesCount ?? 0}. Unlocked: ${(params.unlockedCycles || ['56 Days', '28 Days']).join(', ')}. Remember: 56D & 28D are open immediately; 14D unlocks after settling at least one 56D or 28D cycle; 7D unlocks after settling at least one 14D cycle.`,
    };
  }
  if (/roi|level|12|97\.2|commission/.test(q)) {
    return {
      canAnswer: true,
      needsEscalation: false,
      caseCategory: 'BUSINESS_PLAN',
      caseSubject: 'Instant ROI-on-ROI Inquiry',
      reply: `All 12 ROI-on-ROI levels pay out INSTANTLY when a partner invests across any timeframe (56D, 28D, 14D, 7D). Example: 1,000 USDT in 56D (54% = 540 USDT ROI) gives Level 1 20% = 108 USDT minus 10% admin charge = 97.20 USDT credited immediately.`,
    };
  }
  return {
    canAnswer: true,
    needsEscalation: false,
    caseCategory: 'ACCOUNT_STATUS',
    caseSubject: 'Account Status Check',
    reply: `Verified status for ${params.uid || 'Trade Engine'}: KYC=${params.kycStatus || 'UNVERIFIED'}, Unlocked Cycles=[${(params.unlockedCycles || ['56 Days', '28 Days']).join(', ')}], Active=${params.activeCyclesCount ?? 0}, Settled=${params.settledCyclesCount ?? 0}. Let me know if you would like to escalate a Case Number to Admin.`,
  };
}

export interface PublicLeenaStatusLookup {
  uidEntered: string;
  found: boolean;
  uid?: string;
  accountStatus?: string;
  kycStatus?: string;
  activeCyclesCount?: number;
  settledCyclesCount?: number;
  unlockedCycles?: string[];
  lockedCycles?: string[];
  claimedRankIds?: string[];
  payoutWalletConfigured?: boolean;
  authenticatorEnabled?: boolean;
}

export async function askPublicLeenaAssistant(params: {
  question: string;
  history: SupportChatMessage[];
  uidLookup: PublicLeenaStatusLookup | null;
}): Promise<LeenaEvaluationResult> {
  if (!process.env.GEMINI_API_KEY) {
    return buildDeterministicFallback({
      question: params.question,
      uid: params.uidLookup?.uid || params.uidLookup?.uidEntered,
      kycStatus: params.uidLookup?.kycStatus,
      unlockedCycles: params.uidLookup?.unlockedCycles,
      lockedCycles: params.uidLookup?.lockedCycles,
      activeCyclesCount: params.uidLookup?.activeCyclesCount,
      settledCyclesCount: params.uidLookup?.settledCyclesCount,
    });
  }

  const recentHistory = params.history.slice(-10).map((msg) => ({
    role: msg.role === 'assistant' ? 'Lucia' : 'User',
    text: msg.text,
  }));

  const prompt = JSON.stringify({
    visitorMode: 'PUBLIC_PRE_LOGIN_INQUIRY',
    uidAccountStatusCheck: params.uidLookup,
    recentConversationHistory: recentHistory,
    currentUserQuestion: params.question,
  });

  try {
    const response = await generateLeenaStructuredJson({
      contents: prompt,
      systemInstruction:
        LEENA_SYSTEM_INSTRUCTION +
        '\n\nPUBLIC VISITOR NOTE: The visitor is asking from the public portal. If uidAccountStatusCheck is provided, summarize only their non-sensitive account/KYC/cycle unlock/rank status; never reveal balances, passwords, emails, or wallet addresses. If they have an account problem, missing payout/deposit, or request Admin review, set needsEscalation: true and canAnswer: false.',
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Lucia returned an empty response.');
    }
    const parsed = JSON.parse(rawText) as Partial<LeenaEvaluationResult>;
    return {
      canAnswer: Boolean(parsed.canAnswer),
      reply:
        String(parsed.reply || '').trim() ||
        'Thank you for contacting Trade Engine. I have assigned a Support Case Number for Admin Back Office review.',
      needsEscalation: Boolean(parsed.needsEscalation),
      caseCategory: String(parsed.caseCategory || 'PUBLIC_INQUIRY').toUpperCase(),
      caseSubject: String(parsed.caseSubject || 'Public Trade Engine Inquiry').slice(0, 120),
    };
  } catch {
    return buildDeterministicFallback({
      question: params.question,
      uid: params.uidLookup?.uid || params.uidLookup?.uidEntered,
      kycStatus: params.uidLookup?.kycStatus,
      unlockedCycles: params.uidLookup?.unlockedCycles,
      lockedCycles: params.uidLookup?.lockedCycles,
      activeCyclesCount: params.uidLookup?.activeCyclesCount,
      settledCyclesCount: params.uidLookup?.settledCyclesCount,
    });
  }
}
