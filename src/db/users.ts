import { db, isCloudSqlConfigured } from './index.ts';
import { users } from './schema.ts';

const inMemoryUsers = new Map<string, { uid: string; email: string; createdAt: Date }>();

export async function getOrCreateUser(uid: string, email: string) {
  if (!isCloudSqlConfigured()) {
    const existing = inMemoryUsers.get(uid);
    const record = { uid, email, createdAt: existing?.createdAt ?? new Date() };
    inMemoryUsers.set(uid, record);
    return record;
  }
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUsers() {
  if (!isCloudSqlConfigured()) {
    return Array.from(inMemoryUsers.values());
  }
  try {
    return await db.select().from(users);
  } catch (error) {
    console.error('Database query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
