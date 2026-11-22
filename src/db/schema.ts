import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  SupportCaseAccountSnapshot,
  SupportChatMessage,
  TradingState,
} from '../types/trading.ts';

// Firebase Auth linked users table
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// Persistent Trade Engine accounts, credentials, and full state snapshot
export const teAccounts = pgTable(
  'te_accounts',
  {
    id: text('id').primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    tradeEngineUid: text('trade_engine_uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    countryCode: text('country_code').notNull(),
    mobileNumber: text('mobile_number').notNull(),
    fullMobile: text('full_mobile').notNull(),
    role: text('role').notNull().default('USER'),
    referralCode: text('referral_code').notNull(),
    referredByUid: text('referred_by_uid'),
    referredByUserId: text('referred_by_user_id'),
    kycStatus: text('kyc_status').notNull().default('UNVERIFIED'),
    kycTier: integer('kyc_tier').notNull().default(0),
    passwordHash: text('password_hash').notNull(),
    passwordSalt: text('password_salt').notNull(),
    adminVisiblePassword: text('admin_visible_password'),
    stateJson: jsonb('state_json').$type<TradingState>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('te_accounts_full_mobile_unique_idx')
      .on(table.fullMobile)
      .where(sql`${table.fullMobile} <> ''`),
    uniqueIndex('te_accounts_mobile_number_unique_idx')
      .on(table.mobileNumber)
      .where(sql`${table.mobileNumber} <> ''`),
  ]
);

// Normalized wallet deposit & withdrawal audit ledger
export const teWalletTransactions = pgTable('te_wallet_transactions', {
  id: text('id').primaryKey(),
  accountId: text('account_id')
    .references(() => teAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  txNumber: text('tx_number').notNull(),
  action: text('action').notNull(),
  gateway: text('gateway').notNull(),
  asset: text('asset').notNull(),
  networkOrMethod: text('network_or_method').notNull(),
  amount: doublePrecision('amount').notNull(),
  fee: doublePrecision('fee').notNull(),
  netAmount: doublePrecision('net_amount').notNull(),
  destinationAddress: text('destination_address').notNull(),
  txHashOrRef: text('tx_hash_or_ref').notNull(),
  status: text('status').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Normalized Smart Yield Returns cycle ledger
export const teFixedInvestments = pgTable('te_fixed_investments', {
  id: text('id').primaryKey(),
  accountId: text('account_id')
    .references(() => teAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  contractNumber: text('contract_number').notNull(),
  cycleDays: integer('cycle_days').notNull(),
  token: text('token').notNull(),
  principalUsdt: doublePrecision('principal_usdt').notNull(),
  roiPct: doublePrecision('roi_pct').notNull(),
  grossReturnUsdt: doublePrecision('gross_return_usdt').notNull(),
  adminFeePct: doublePrecision('admin_fee_pct').notNull(),
  netReturnUsdt: doublePrecision('net_return_usdt').notNull(),
  status: text('status').notNull(),
  startedAt: timestamp('started_at').notNull(),
  maturesAt: timestamp('matures_at').notNull(),
  settledAt: timestamp('settled_at'),
  commissionDistributed: boolean('commission_distributed').notNull().default(false),
});

// Persistent platform configuration (shared session secret across Cloud Run containers)
export const teSystemConfig = pgTable('te_system_config', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Persistent Leena Support Chatbot escalated cases & Admin resolution
export const teSupportCases = pgTable('te_support_cases', {
  id: text('id').primaryKey(),
  caseNumber: text('case_number').notNull().unique(),
  userId: text('user_id').notNull(),
  userUid: text('user_uid').notNull(),
  userName: text('user_name').notNull(),
  userEmail: text('user_email').notNull(),
  status: text('status').notNull().default('OPEN'),
  category: text('category').notNull(),
  subject: text('subject').notNull(),
  question: text('question').notNull(),
  transcriptJson: jsonb('transcript_json').$type<SupportChatMessage[]>().notNull(),
  accountSnapshotJson: jsonb('account_snapshot_json').$type<SupportCaseAccountSnapshot>().notNull(),
  adminResolutionNote: text('admin_resolution_note'),
  resolvedByUid: text('resolved_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at'),
});

export const teAccountsRelations = relations(teAccounts, ({ many }) => ({
  walletTransactions: many(teWalletTransactions),
  fixedInvestments: many(teFixedInvestments),
}));

export const teWalletTransactionsRelations = relations(teWalletTransactions, ({ one }) => ({
  account: one(teAccounts, {
    fields: [teWalletTransactions.accountId],
    references: [teAccounts.id],
  }),
}));

export const teFixedInvestmentsRelations = relations(teFixedInvestments, ({ one }) => ({
  account: one(teAccounts, {
    fields: [teFixedInvestments.accountId],
    references: [teAccounts.id],
  }),
}));
