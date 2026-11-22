import crypto from 'node:crypto';
import { eq, inArray, ne } from 'drizzle-orm';
import type { TradingState } from '../types/trading.ts';
import { db, withPgRetry } from './index.ts';
import {
  teAccounts,
  teFixedInvestments,
  teSupportCases,
  teSystemConfig,
  teWalletTransactions,
  users,
} from './schema.ts';

export interface StoredAccountRow {
  id: string;
  firebaseUid?: string;
  passwordHash: string;
  passwordSalt: string;
  adminVisiblePassword?: string;
  state: TradingState;
}

export async function fetchAllAccountsFromPg(): Promise<StoredAccountRow[]> {
  try {
    const rows = await withPgRetry(() => db.select().from(teAccounts));
    return rows.map((row) => ({
      id: row.id,
      firebaseUid: row.firebaseUid ?? undefined,
      passwordHash: row.passwordHash,
      passwordSalt: row.passwordSalt,
      adminVisiblePassword: row.adminVisiblePassword ?? undefined,
      state: row.stateJson,
    }));
  } catch (error) {
    console.error('Database query failed while loading accounts:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertAccountsToPg(records: StoredAccountRow[]): Promise<void> {
  if (records.length === 0) return;
  try {
    await withPgRetry(() =>
      db.transaction(async (tx) => {
      const now = new Date();
      for (const rec of records) {
        const u = rec.state.user;
        await tx
          .insert(teAccounts)
          .values({
            id: rec.id,
            firebaseUid: rec.firebaseUid ?? null,
            tradeEngineUid: u.tradeEngineUid,
            email: u.email.trim().toLowerCase(),
            fullName: u.fullName,
            countryCode: u.countryCode || '+1',
            mobileNumber: u.mobileNumber || '',
            fullMobile: u.fullMobile || '',
            role: u.role || 'USER',
            referralCode: u.referralCode || u.tradeEngineUid,
            referredByUid: u.referredByUid ?? null,
            referredByUserId: u.referredByUserId ?? null,
            kycStatus: u.kycStatus || 'UNVERIFIED',
            kycTier: u.kycTier ?? 0,
            passwordHash: rec.passwordHash,
            passwordSalt: rec.passwordSalt,
            adminVisiblePassword: rec.adminVisiblePassword ?? null,
            stateJson: rec.state,
            createdAt: u.createdAt ? new Date(u.createdAt) : now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: teAccounts.id,
            set: {
              firebaseUid: rec.firebaseUid ?? null,
              tradeEngineUid: u.tradeEngineUid,
              email: u.email.trim().toLowerCase(),
              fullName: u.fullName,
              countryCode: u.countryCode || '+1',
              mobileNumber: u.mobileNumber || '',
              fullMobile: u.fullMobile || '',
              role: u.role || 'USER',
              referralCode: u.referralCode || u.tradeEngineUid,
              referredByUid: u.referredByUid ?? null,
              referredByUserId: u.referredByUserId ?? null,
              kycStatus: u.kycStatus || 'UNVERIFIED',
              kycTier: u.kycTier ?? 0,
              passwordHash: rec.passwordHash,
              passwordSalt: rec.passwordSalt,
              adminVisiblePassword: rec.adminVisiblePassword ?? null,
              stateJson: rec.state,
              updatedAt: now,
            },
          });

        const walletRows = (rec.state.walletTransactions || []).map((wtx) => ({
          id: wtx.id,
          accountId: rec.id,
          txNumber: wtx.txNumber,
          action: wtx.action,
          gateway: wtx.gateway,
          asset: wtx.asset,
          networkOrMethod: wtx.networkOrMethod,
          amount: Number(wtx.amount) || 0,
          fee: Number(wtx.fee) || 0,
          netAmount: Number(wtx.netAmount) || 0,
          destinationAddress: wtx.destinationAddress || '',
          txHashOrRef: wtx.txHashOrRef || '',
          status: wtx.status || 'COMPLETED',
          createdAt: wtx.createdAt ? new Date(wtx.createdAt) : now,
        }));
        if (walletRows.length > 0) {
          await tx
            .insert(teWalletTransactions)
            .values(walletRows)
            .onConflictDoNothing({ target: teWalletTransactions.id });
        }

        for (const inv of rec.state.fixedInvestments || []) {
          await tx
            .insert(teFixedInvestments)
            .values({
              id: inv.id,
              accountId: rec.id,
              contractNumber: inv.contractNumber,
              cycleDays: inv.cycleDays,
              token: inv.token || 'USDT',
              principalUsdt: Number(inv.principalUsdt) || 0,
              roiPct: Number(inv.roiPct) || 0,
              grossReturnUsdt: Number(inv.grossReturnUsdt) || 0,
              adminFeePct: Number(inv.adminFeePct) || 0,
              netReturnUsdt: Number(inv.netReturnUsdt) || 0,
              status: inv.status,
              startedAt: new Date(inv.startedAt),
              maturesAt: new Date(inv.maturesAt),
              settledAt: inv.settledAt ? new Date(inv.settledAt) : null,
              commissionDistributed: Boolean(inv.commissionDistributed),
            })
            .onConflictDoUpdate({
              target: teFixedInvestments.id,
              set: {
                roiPct: Number(inv.roiPct) || 0,
                grossReturnUsdt: Number(inv.grossReturnUsdt) || 0,
                netReturnUsdt: Number(inv.netReturnUsdt) || 0,
                status: inv.status,
                settledAt: inv.settledAt ? new Date(inv.settledAt) : null,
                commissionDistributed: Boolean(inv.commissionDistributed),
              },
            });
        }
      }
      })
    );
  } catch (error) {
    console.error('Database write failed while persisting accounts:', error);
    throw new Error('Database write failed. Please try again later.', { cause: error });
  }
}

export async function getOrCreatePersistentSessionSecretInPg(): Promise<string> {
  try {
    return await withPgRetry(async () => {
      const existing = await db
        .select()
        .from(teSystemConfig)
        .where(eq(teSystemConfig.key, 'session_secret'));
      if (existing[0]?.value && existing[0].value.length >= 64) {
        return existing[0].value;
      }

      const candidate = crypto.randomBytes(64).toString('hex');
      await db
        .insert(teSystemConfig)
        .values({
          key: 'session_secret',
          value: candidate,
          updatedAt: new Date(),
        })
        .onConflictDoNothing({ target: teSystemConfig.key });

      const confirmed = await db
        .select()
        .from(teSystemConfig)
        .where(eq(teSystemConfig.key, 'session_secret'));
      if (confirmed[0]?.value) {
        return confirmed[0].value;
      }
      return candidate;
    });
  } catch (error) {
    console.error('Database query failed while loading session secret:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getSystemConfigValueInPg(key: string): Promise<string | null> {
  try {
    const rows = await withPgRetry(() =>
      db.select().from(teSystemConfig).where(eq(teSystemConfig.key, key))
    );
    return rows[0]?.value ?? null;
  } catch (error) {
    console.error(`Database query failed while reading system config (${key}):`, error);
    return null;
  }
}

export async function setSystemConfigValueInPg(key: string, value: string): Promise<void> {
  try {
    await withPgRetry(() =>
      db
        .insert(teSystemConfig)
        .values({
          key,
          value,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: teSystemConfig.key,
          set: {
            value,
            updatedAt: new Date(),
          },
        })
    );
  } catch (error) {
    console.error(`Database write failed while saving system config (${key}):`, error);
    throw new Error('Failed to save system configuration to database.', { cause: error });
  }
}

export async function resetAccountChildLedgersInPg(
  accountId: string,
  clearSupportCases = false
): Promise<void> {
  try {
    await withPgRetry(() =>
      db.transaction(async (tx) => {
        await tx
          .delete(teWalletTransactions)
          .where(eq(teWalletTransactions.accountId, accountId));
        await tx
          .delete(teFixedInvestments)
          .where(eq(teFixedInvestments.accountId, accountId));
        if (clearSupportCases) {
          await tx
            .delete(teSupportCases)
            .where(eq(teSupportCases.userId, accountId));
        }
      })
    );
  } catch (error) {
    console.error(`Database delete failed while resetting ledgers for account (${accountId}):`, error);
    throw new Error('Failed to reset account ledger records in database.', { cause: error });
  }
}

export async function deleteAccountFromPg(accountId: string): Promise<void> {
  try {
    await withPgRetry(() =>
      db.transaction(async (tx) => {
        await tx
          .delete(teSupportCases)
          .where(eq(teSupportCases.userId, accountId));
        await tx
          .delete(teAccounts)
          .where(eq(teAccounts.id, accountId));
      })
    );
  } catch (error) {
    console.error(`Database delete failed while removing account (${accountId}):`, error);
    throw new Error('Failed to delete member account from database.', { cause: error });
  }
}

export async function completePlatformResetInPg(
  adminRecord: StoredAccountRow,
  resetPlatformConfigs = false
): Promise<void> {
  try {
    await withPgRetry(() =>
      db.transaction(async (tx) => {
        const now = new Date();
        const u = adminRecord.state.user;
        await tx.delete(teSupportCases);
        await tx.delete(teWalletTransactions);
        await tx.delete(teFixedInvestments);
        await tx.delete(users);
        await tx.delete(teAccounts).where(ne(teAccounts.id, adminRecord.id));
        if (resetPlatformConfigs) {
          await tx
            .delete(teSystemConfig)
            .where(inArray(teSystemConfig.key, ['bsc_treasury_config', 'google_authenticator_enabled']));
        }
        await tx
          .insert(teAccounts)
          .values({
            id: adminRecord.id,
            firebaseUid: adminRecord.firebaseUid ?? null,
            tradeEngineUid: u.tradeEngineUid,
            email: u.email.trim().toLowerCase(),
            fullName: u.fullName,
            countryCode: u.countryCode || '+1',
            mobileNumber: u.mobileNumber || '',
            fullMobile: u.fullMobile || '',
            role: u.role || 'SUPER_ADMIN',
            referralCode: u.referralCode || u.tradeEngineUid,
            referredByUid: null,
            referredByUserId: null,
            kycStatus: u.kycStatus || 'VERIFIED',
            kycTier: u.kycTier ?? 2,
            passwordHash: adminRecord.passwordHash,
            passwordSalt: adminRecord.passwordSalt,
            adminVisiblePassword: adminRecord.adminVisiblePassword ?? null,
            stateJson: adminRecord.state,
            createdAt: u.createdAt ? new Date(u.createdAt) : now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: teAccounts.id,
            set: {
              firebaseUid: adminRecord.firebaseUid ?? null,
              tradeEngineUid: u.tradeEngineUid,
              email: u.email.trim().toLowerCase(),
              fullName: u.fullName,
              countryCode: u.countryCode || '+1',
              mobileNumber: u.mobileNumber || '',
              fullMobile: u.fullMobile || '',
              role: u.role || 'SUPER_ADMIN',
              referralCode: u.referralCode || u.tradeEngineUid,
              referredByUid: null,
              referredByUserId: null,
              kycStatus: u.kycStatus || 'VERIFIED',
              kycTier: u.kycTier ?? 2,
              passwordHash: adminRecord.passwordHash,
              passwordSalt: adminRecord.passwordSalt,
              adminVisiblePassword: adminRecord.adminVisiblePassword ?? null,
              stateJson: adminRecord.state,
              updatedAt: now,
            },
          });
      })
    );
  } catch (error) {
    console.error('Database transaction failed during complete platform reset:', error);
    const detail = error instanceof Error ? error.message : 'Unknown database error';
    throw new Error(`Failed to execute complete platform reset in database: ${detail}`, {
      cause: error,
    });
  }
}

