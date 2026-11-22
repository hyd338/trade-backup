import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import type {
  SupportCaseAccountSnapshot,
  SupportCaseRecord,
  SupportCaseStatus,
  SupportChatMessage,
} from '../types/trading.ts';
import { db, isCloudSqlConfigured, withPgRetry } from './index.ts';
import { teSupportCases } from './schema.ts';

const LOCAL_CASES_PATH = path.resolve(process.cwd(), 'data', 'support_cases.json');

function loadLocalCases(): SupportCaseRecord[] {
  try {
    if (!fs.existsSync(LOCAL_CASES_PATH)) return [];
    const raw = fs.readFileSync(LOCAL_CASES_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SupportCaseRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalCases(cases: SupportCaseRecord[]): void {
  const dir = path.dirname(LOCAL_CASES_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(LOCAL_CASES_PATH, JSON.stringify(cases, null, 2), 'utf8');
}

function mapPgRowToRecord(row: typeof teSupportCases.$inferSelect): SupportCaseRecord {
  return {
    id: row.id,
    caseNumber: row.caseNumber,
    userId: row.userId,
    userUid: row.userUid,
    userName: row.userName,
    userEmail: row.userEmail,
    status: (row.status as SupportCaseStatus) || 'OPEN',
    category: row.category,
    subject: row.subject,
    question: row.question,
    transcript: Array.isArray(row.transcriptJson) ? row.transcriptJson : [],
    accountSnapshot: row.accountSnapshotJson,
    adminResolutionNote: row.adminResolutionNote ?? null,
    resolvedByUid: row.resolvedByUid ?? null,
    createdAt: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

export function generateSupportCaseNumber(): string {
  const num = crypto.randomInt(100000, 999999);
  return `TE-CASE-${num}`;
}

export async function createSupportCaseRecord(params: {
  userId: string;
  userUid: string;
  userName: string;
  userEmail: string;
  category: string;
  subject: string;
  question: string;
  transcript: SupportChatMessage[];
  accountSnapshot: SupportCaseAccountSnapshot;
}): Promise<SupportCaseRecord> {
  const id = `sc-${crypto.randomUUID()}`;
  const caseNumber = generateSupportCaseNumber();
  const now = new Date();
  const nowIso = now.toISOString();

  if (!isCloudSqlConfigured()) {
    const record: SupportCaseRecord = {
      id,
      caseNumber,
      userId: params.userId,
      userUid: params.userUid,
      userName: params.userName,
      userEmail: params.userEmail,
      status: 'OPEN',
      category: params.category || 'GENERAL_INQUIRY',
      subject: params.subject || 'Lucia Chatbot Escalation',
      question: params.question,
      transcript: params.transcript,
      accountSnapshot: params.accountSnapshot,
      adminResolutionNote: null,
      resolvedByUid: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      resolvedAt: null,
    };
    const existing = loadLocalCases();
    existing.unshift(record);
    saveLocalCases(existing);
    return record;
  }

  try {
    const [inserted] = await withPgRetry(() =>
      db
        .insert(teSupportCases)
        .values({
          id,
          caseNumber,
          userId: params.userId,
          userUid: params.userUid,
          userName: params.userName,
          userEmail: params.userEmail,
          status: 'OPEN',
          category: params.category || 'GENERAL_INQUIRY',
          subject: params.subject || 'Lucia Chatbot Escalation',
          question: params.question,
          transcriptJson: params.transcript,
          accountSnapshotJson: params.accountSnapshot,
          adminResolutionNote: null,
          resolvedByUid: null,
          createdAt: now,
          updatedAt: now,
          resolvedAt: null,
        })
        .returning()
    );
    return mapPgRowToRecord(inserted);
  } catch (error) {
    console.error('Database write failed while creating support case:', error);
    throw new Error('Failed to create support case. Please try again later.', { cause: error });
  }
}

export async function listSupportCasesByUser(userId: string): Promise<SupportCaseRecord[]> {
  if (!isCloudSqlConfigured()) {
    return loadLocalCases()
      .filter((c) => c.userId === userId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  try {
    const rows = await withPgRetry(() =>
      db
        .select()
        .from(teSupportCases)
        .where(eq(teSupportCases.userId, userId))
        .orderBy(desc(teSupportCases.updatedAt))
    );
    return rows.map(mapPgRowToRecord);
  } catch (error) {
    console.error('Database query failed while loading user support cases:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listAllSupportCases(): Promise<SupportCaseRecord[]> {
  if (!isCloudSqlConfigured()) {
    return loadLocalCases().sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  try {
    const rows = await withPgRetry(() =>
      db.select().from(teSupportCases).orderBy(desc(teSupportCases.updatedAt))
    );
    return rows.map(mapPgRowToRecord);
  } catch (error) {
    console.error('Database query failed while loading all support cases:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function resolveSupportCase(params: {
  caseNumber: string;
  status: SupportCaseStatus;
  adminResolutionNote: string;
  resolvedByUid: string;
}): Promise<SupportCaseRecord | null> {
  const cleanCase = params.caseNumber.trim().toUpperCase();
  const now = new Date();
  const nowIso = now.toISOString();
  const resolvedAt = params.status === 'RESOLVED' ? now : null;

  if (!isCloudSqlConfigured()) {
    const all = loadLocalCases();
    const idx = all.findIndex((c) => c.caseNumber.toUpperCase() === cleanCase);
    if (idx === -1) return null;
    all[idx] = {
      ...all[idx],
      status: params.status,
      adminResolutionNote: params.adminResolutionNote.trim(),
      resolvedByUid: params.resolvedByUid,
      updatedAt: nowIso,
      resolvedAt: resolvedAt ? resolvedAt.toISOString() : all[idx].resolvedAt ?? null,
    };
    saveLocalCases(all);
    return all[idx];
  }

  try {
    const [updated] = await withPgRetry(() =>
      db
        .update(teSupportCases)
        .set({
          status: params.status,
          adminResolutionNote: params.adminResolutionNote.trim(),
          resolvedByUid: params.resolvedByUid,
          updatedAt: now,
          ...(resolvedAt ? { resolvedAt } : {}),
        })
        .where(eq(teSupportCases.caseNumber, cleanCase))
        .returning()
    );
    return updated ? mapPgRowToRecord(updated) : null;
  } catch (error) {
    console.error('Database update failed while resolving support case:', error);
    throw new Error('Failed to update support case. Please try again later.', { cause: error });
  }
}

export async function deleteSupportCasesByUserInStore(userId: string): Promise<void> {
  if (!isCloudSqlConfigured()) {
    const remaining = loadLocalCases().filter((c) => c.userId !== userId);
    saveLocalCases(remaining);
    return;
  }
  try {
    await withPgRetry(() =>
      db.delete(teSupportCases).where(eq(teSupportCases.userId, userId))
    );
  } catch (error) {
    console.error('Database delete failed while clearing user support cases:', error);
    throw new Error('Failed to clear user support cases.', { cause: error });
  }
}

export async function deleteAllSupportCasesInStore(): Promise<void> {
  if (!isCloudSqlConfigured()) {
    saveLocalCases([]);
    return;
  }
  try {
    await withPgRetry(() => db.delete(teSupportCases));
  } catch (error) {
    console.error('Database delete failed while clearing all support cases:', error);
    throw new Error('Failed to clear support cases.', { cause: error });
  }
}

