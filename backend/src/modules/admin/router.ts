import { Router, type RequestHandler } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { Config } from '../../config.js';
import { HttpError } from '../../errors.js';

const uuid = z.uuid();
const sharedQuery = {
  search: z.string().trim().max(120).refine(value => !value.includes('\0')).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};
const accountQuery = z.strictObject({ ...sharedQuery, cursor: uuid.optional() });
const postQuery = z.strictObject({
  ...sharedQuery,
  cursor: z.string().regex(/^[1-9][0-9]{0,18}$/)
    .refine(value => BigInt(value) <= 9_223_372_036_854_775_807n).optional(),
});
const accountUpdate = z.strictObject({ disabled: z.boolean() });
const postUpdate = z.strictObject({ hidden: z.boolean() });

interface AdminAccount {
  id: string;
  email: string;
  displayName: string | null;
  phone: string | null;
  role: 'user' | 'admin';
  disabled: boolean;
}

interface AdminPost {
  id: string;
  plantId: string;
  title: string;
  note: string;
  author: string;
  email: string;
  createdAt: Date;
  hidden: boolean;
}

const accountFields = `account.id, account.email, profile.ten_hien_thi AS "displayName",
  profile.so_dien_thoai AS phone, account.vai_tro AS role,
  (account.yeu_cau_xoa_luc IS NOT NULL) AS disabled`;
const accountFrom = 'FROM accounts account LEFT JOIN account_profiles profile ON profile.tai_khoan_id = account.id';
const postFields = `post.id, post.cay_nguoi_dung_id AS "plantId", post.tieu_de AS title,
  post.noi_dung AS note, COALESCE(profile.ten_hien_thi, 'Người trồng cây') AS author,
  account.email, post.tao_luc AS "createdAt", (post.an_luc IS NOT NULL) AS hidden`;
const postFrom = `FROM community_posts post JOIN accounts account ON account.id = post.tai_khoan_id
  LEFT JOIN account_profiles profile ON profile.tai_khoan_id = account.id`;

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, 'INVALID_INPUT', 'Dữ liệu quản trị không hợp lệ.');
  return result.data;
}

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw new HttpError(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập.');
  if (req.auth.appMetadataRole !== 'admin') throw new HttpError(403, 'ADMIN_REQUIRED', 'Bạn cần quyền quản trị.');
  next();
};

async function adminTransaction<T>(
  pool: Pool, actorId: string, action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(87234811, 2)');
    const { rows: [account] } = await client.query<{ role: string }>(`
      SELECT vai_tro AS role FROM accounts
      WHERE id = $1 AND yeu_cau_xoa_luc IS NULL
      FOR SHARE
    `, [actorId]);
    if (!account) throw new HttpError(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập.');
    if (account.role !== 'admin') throw new HttpError(403, 'ADMIN_REQUIRED', 'Bạn cần quyền quản trị.');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function setSupabaseBan(config: Config, supabaseUserId: string, disabled: boolean) {
  if (!config.supabaseSecretKey) {
    throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Chưa cấu hình dịch vụ quản lý tài khoản.');
  }
  let response: Response;
  try {
    response = await fetch(`${config.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(supabaseUserId)}`, {
      method: 'PUT',
      headers: {
        apikey: config.supabaseSecretKey,
        Authorization: `Bearer ${config.supabaseSecretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ban_duration: disabled ? '876000h' : 'none' }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Không thể cập nhật trạng thái đăng nhập. Vui lòng thử lại.');
  }
  if (!response.ok) {
    throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Dịch vụ xác thực chưa cập nhật được trạng thái tài khoản.');
  }
}

async function listActiveSupabaseAdminIds(config: Config) {
  if (!config.supabaseSecretKey) {
    throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Chưa cấu hình dịch vụ quản lý tài khoản.');
  }
  const admins = new Set<string>();
  const pageSize = 1000;
  for (let page = 1; ; page += 1) {
    let response: Response;
    try {
      const url = new URL('/auth/v1/admin/users', config.supabaseUrl);
      url.searchParams.set('page', String(page));
      url.searchParams.set('per_page', String(pageSize));
      response = await fetch(url, {
        headers: {
          apikey: config.supabaseSecretKey,
          Authorization: `Bearer ${config.supabaseSecretKey}`,
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Không thể kiểm tra quyền quản trị Supabase. Vui lòng thử lại.');
    }
    if (!response.ok) {
      throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Không thể kiểm tra quyền quản trị Supabase. Vui lòng thử lại.');
    }
    const result = z.object({
      users: z.array(z.object({
        id: z.uuid(),
        app_metadata: z.record(z.string(), z.unknown()).optional(),
        banned_until: z.string().nullable().optional(),
      })),
    }).safeParse(await response.json().catch(() => null));
    if (!result.success) {
      throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Phản hồi quản lý tài khoản Supabase không hợp lệ.');
    }
    for (const user of result.data.users) {
      const bannedUntil = user.banned_until ? Date.parse(user.banned_until) : Number.NaN;
      if (user.app_metadata?.role === 'admin' && !(Number.isFinite(bannedUntil) && bannedUntil > Date.now())) {
        admins.add(user.id);
      }
    }
    if (result.data.users.length < pageSize) return admins;
  }
}

export function createAdminRouter(pool: Pool, requireSession: RequestHandler, requireCsrf: RequestHandler, config: Config) {
  const router = Router();
  router.use('/admin', requireSession, requireAdmin);

  router.get('/admin/accounts', async (req, res) => {
    const { search, cursor, limit } = parse(accountQuery, req.query);
    const { rows } = await pool.query<AdminAccount>(`
      SELECT ${accountFields} ${accountFrom}
      WHERE ($1::uuid IS NULL OR account.id > $1)
        AND ($2 = '' OR strpos(lower(account.email), lower($2)) > 0
          OR strpos(lower(COALESCE(profile.ten_hien_thi, '')), lower($2)) > 0)
      ORDER BY account.id LIMIT $3
    `, [cursor ?? null, search, limit + 1]);
    const items = rows.slice(0, limit);
    res.json({ items, nextCursor: rows.length > limit ? items.at(-1)!.id : null });
  });

  router.patch('/admin/accounts/:accountId', requireCsrf, async (req, res) => {
    const accountId = parse(uuid, req.params.accountId);
    const { disabled } = parse(accountUpdate, req.body);
    const { user } = req.auth!;
    if (disabled && accountId === user.id) {
      throw new HttpError(409, 'SELF_DEACTIVATION_FORBIDDEN', 'Bạn không thể khóa chính tài khoản quản trị đang dùng.');
    }
    if (!config.supabaseSecretKey) {
      throw new HttpError(503, 'ADMIN_AUTH_PROVIDER_UNAVAILABLE', 'Chưa cấu hình dịch vụ quản lý tài khoản.');
    }

    const updateAccount = (client: PoolClient) => client.query<{
      role: string;
      disabled: boolean;
      supabaseUserId: string | null;
    }>(`
      SELECT vai_tro AS role, (yeu_cau_xoa_luc IS NOT NULL) AS disabled,
        supabase_user_id AS "supabaseUserId"
      FROM accounts WHERE id = $1 FOR UPDATE
    `, [accountId]);
    let updated: AdminAccount;
    if (disabled) {
      const adminIds = await listActiveSupabaseAdminIds(config);
      const target = await adminTransaction(pool, user.id, async client => {
        const { rows: [target] } = await updateAccount(client);
        if (!target) throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'Không tìm thấy tài khoản.');
        if (!target.supabaseUserId) {
          throw new HttpError(409, 'AUTH_IDENTITY_MISSING', 'Tài khoản chưa được liên kết với Supabase Auth.');
        }
        if (!target.disabled && adminIds.has(target.supabaseUserId)) {
          const { rows: inactiveAdmins } = await client.query<{ supabaseUserId: string }>(`
            SELECT supabase_user_id AS "supabaseUserId" FROM accounts
            WHERE supabase_user_id = ANY($1::uuid[]) AND yeu_cau_xoa_luc IS NOT NULL
          `, [[...adminIds]]);
          const inactiveIds = new Set(inactiveAdmins.map(account => account.supabaseUserId));
          const remaining = [...adminIds].filter(id => id !== target.supabaseUserId && !inactiveIds.has(id));
          if (remaining.length === 0) {
            throw new HttpError(409, 'LAST_ADMIN_REQUIRED', 'Hệ thống cần ít nhất một tài khoản quản trị đang hoạt động.');
          }
        }
        if (!target.disabled) {
          await client.query('UPDATE accounts SET yeu_cau_xoa_luc = clock_timestamp() WHERE id = $1', [accountId]);
          await client.query(`INSERT INTO admin_audit_logs (nguoi_thuc_hien_id, hanh_dong, loai_doi_tuong, doi_tuong_id)
            VALUES ($1, 'deactivate_account', 'account', $2)`, [user.id, accountId]);
          await client.query(`UPDATE sessions SET thu_hoi_luc = clock_timestamp()
            WHERE tai_khoan_id = $1 AND thu_hoi_luc IS NULL`, [accountId]);
        }
        const { rows: [saved] } = await client.query<AdminAccount>(
          `SELECT ${accountFields} ${accountFrom} WHERE account.id = $1`, [accountId],
        );
        return { saved: saved!, supabaseUserId: target.supabaseUserId };
      });
      await setSupabaseBan(config, target.supabaseUserId, true);
      updated = target.saved;
    } else {
      const target = await pool.query<{ supabaseUserId: string | null }>(
        'SELECT supabase_user_id AS "supabaseUserId" FROM accounts WHERE id = $1',
        [accountId],
      );
      const supabaseUserId = target.rows[0]?.supabaseUserId;
      if (!supabaseUserId) throw new HttpError(409, 'AUTH_IDENTITY_MISSING', 'Tài khoản chưa được liên kết với Supabase Auth.');
      await setSupabaseBan(config, supabaseUserId, false);
      updated = await adminTransaction(pool, user.id, async client => {
        const { rows: [target] } = await updateAccount(client);
        if (!target) throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'Không tìm thấy tài khoản.');
        if (target.supabaseUserId !== supabaseUserId) {
          throw new HttpError(409, 'AUTH_IDENTITY_CHANGED', 'Liên kết xác thực đã thay đổi. Vui lòng thử lại.');
        }
        if (target.disabled) {
          await client.query('UPDATE accounts SET yeu_cau_xoa_luc = NULL WHERE id = $1', [accountId]);
          await client.query(`INSERT INTO admin_audit_logs (nguoi_thuc_hien_id, hanh_dong, loai_doi_tuong, doi_tuong_id)
            VALUES ($1, 'activate_account', 'account', $2)`, [user.id, accountId]);
        }
        const { rows: [saved] } = await client.query<AdminAccount>(`SELECT ${accountFields} ${accountFrom} WHERE account.id = $1`, [accountId]);
        return saved!;
      });
    }
    res.json(updated);
  });

  router.get('/admin/posts', async (req, res) => {
    const { search, cursor, limit } = parse(postQuery, req.query);
    const { rows } = await pool.query<AdminPost & { cursor: string }>(`
      SELECT ${postFields}, post.thu_tu::text AS cursor ${postFrom}
      WHERE ($1::bigint IS NULL OR post.thu_tu < $1)
        AND ($2 = '' OR strpos(lower(post.tieu_de), lower($2)) > 0
          OR strpos(lower(post.noi_dung), lower($2)) > 0 OR strpos(lower(account.email), lower($2)) > 0
          OR strpos(lower(COALESCE(profile.ten_hien_thi, '')), lower($2)) > 0)
      ORDER BY post.thu_tu DESC LIMIT $3
    `, [cursor ?? null, search, limit + 1]);
    const page = rows.slice(0, limit);
    res.json({ items: page.map(({ cursor: _cursor, ...post }) => post), nextCursor: rows.length > limit ? page.at(-1)!.cursor : null });
  });

  router.patch('/admin/posts/:postId', requireCsrf, async (req, res) => {
    const postId = parse(uuid, req.params.postId);
    const { hidden } = parse(postUpdate, req.body);
    const { user } = req.auth!;
    const updated = await adminTransaction(pool, user.id, async client => {
      const { rows: [target] } = await client.query<{ hidden: boolean }>(`
        SELECT an_luc IS NOT NULL AS hidden FROM community_posts WHERE id = $1 FOR UPDATE
      `, [postId]);
      if (!target) throw new HttpError(404, 'POST_NOT_FOUND', 'Không tìm thấy bài đăng.');
      if (target.hidden !== hidden) {
        await client.query(`UPDATE community_posts SET an_luc = CASE WHEN $2 THEN clock_timestamp() ELSE NULL END,
          cap_nhat_luc = clock_timestamp() WHERE id = $1`, [postId, hidden]);
        await client.query(`INSERT INTO admin_audit_logs (nguoi_thuc_hien_id, hanh_dong, loai_doi_tuong, doi_tuong_id)
          VALUES ($1, $2, 'post', $3)`, [user.id, hidden ? 'hide_post' : 'unhide_post', postId]);
      }
      const { rows: [saved] } = await client.query<AdminPost>(`SELECT ${postFields} ${postFrom} WHERE post.id = $1`, [postId]);
      return saved!;
    });
    res.json(updated);
  });

  return router;
}
