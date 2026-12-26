import { z } from 'zod';
import { apiErrors } from '@/lib/api/errors';
import { withUser } from '@/lib/db/pool';
import { APP_CONFIG } from '@/config/app-config';

export type Profile = {
  id: string;
  email: string;
  fullName: string;
  createdAt: string;
  updatedAt: string;
};

export const updateProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(APP_CONFIG.profile.maxNameLength, `Name must be at most ${APP_CONFIG.profile.maxNameLength} characters.`),
});

export async function getProfile(userId: string): Promise<Profile> {
  return withUser(userId, async (tx) => {
    const result = await tx.query<{ id: string; email: string; full_name: string; created_at: string; updated_at: string }>(
      `select id, email, full_name, created_at, updated_at from public.profiles where id = $1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) {
      throw apiErrors.notFound('Profile not found.');
    }
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

export async function updateProfile(userId: string, input: z.infer<typeof updateProfileSchema>): Promise<Profile> {
  return withUser(userId, async (tx) => {
    const result = await tx.query<{ id: string; email: string; full_name: string; created_at: string; updated_at: string }>(
      `update public.profiles set full_name = $2 where id = $1
       returning id, email, full_name, created_at, updated_at`,
      [userId, input.fullName],
    );
    const row = result.rows[0];
    if (!row) {
      throw apiErrors.notFound('Profile not found.');
    }
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}
