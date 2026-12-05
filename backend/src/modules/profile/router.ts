import { Router, type RequestHandler } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { HttpError } from '../../errors.js';
import { AttemptWindow } from '../auth/throttle.js';
import { reservePhoto, type PhotoReservation } from '../media/photos.js';
import { MissingPhoto, type PhotoServices } from '../media/services.js';
import { photoUpload, type PhotoUploadSlots } from '../media/upload.js';
import { profileDisplayName, profilePhone } from './fields.js';

const profileUpdate = z.strictObject({
  displayName: profileDisplayName.nullable().optional(),
  phone: profilePhone.nullable().optional(),
}).refine((value) => value.displayName !== undefined || value.phone !== undefined);
const avatarQuery = z.strictObject({ version: z.uuid().optional() });
const readAvatar = photoUpload(32);

interface ProfileRow {
  email: string;
  displayName: string | null;
  phone: string | null;
  avatarId: string | null;
}

const profileColumns = 'ten_hien_thi AS "displayName", so_dien_thoai AS phone, anh_id AS "avatarId"';
const unauthorized = () => new HttpError(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập.');
const avatarMissing = () => new HttpError(404, 'AVATAR_NOT_FOUND', 'Không tìm thấy ảnh đại diện.');
const avatarUnavailable = () => new HttpError(503, 'AVATAR_UNAVAILABLE', 'Dịch vụ ảnh đại diện đang bận hoặc tạm gián đoạn. Vui lòng thử lại.');

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'INVALID_INPUT', 'Dữ liệu hồ sơ không hợp lệ.');
  }
  return result.data;
}

function profileResponse({ avatarId, ...profile }: ProfileRow) {
  return {
    ...profile,
    avatarUrl: avatarId ? `/api/v1/profile/avatar?version=${avatarId}` : null,
  };
}

async function transaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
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

async function replaceAvatar(pool: Pool, owner: string, replacement: PhotoReservation | null): Promise<ProfileRow> {
  return transaction(pool, async (client) => {
    const { rows: [account] } = await client.query<{ email: string }>(`
      SELECT email FROM accounts WHERE id = $1 AND yeu_cau_xoa_luc IS NULL FOR UPDATE
    `, [owner]);
    if (!account) throw unauthorized();

    const { rows: [previous] } = await client.query<{ avatarId: string | null }>(`
      SELECT anh_id AS "avatarId" FROM account_profiles WHERE tai_khoan_id = $1
    `, [owner]);
    if (!replacement && !previous) return { email: account.email, displayName: null, phone: null, avatarId: null };
    if (replacement) {
      const { rowCount } = await client.query(`
        UPDATE images SET trang_thai_luu_tru = 'ready', thu_xoa_lai_luc = NULL
        WHERE id = $1 AND tai_khoan_id = $2 AND trang_thai_luu_tru = 'pending_delete'
          AND thu_xoa_lai_luc = $3::timestamptz AND thu_xoa_lai_luc > clock_timestamp()
      `, [replacement.id, owner, replacement.expiresAt]);
      if (!rowCount) throw avatarUnavailable();
    }

    const { rows: [saved] } = await client.query<Omit<ProfileRow, 'email'>>(`
      INSERT INTO account_profiles (tai_khoan_id, anh_id) VALUES ($1, $2)
      ON CONFLICT (tai_khoan_id) DO UPDATE SET anh_id = EXCLUDED.anh_id
      RETURNING ${profileColumns}
    `, [owner, replacement?.id ?? null]);
    if (!saved) throw new Error('Profile avatar update returned no row.');

    if (previous?.avatarId) {
      await client.query(`
        UPDATE images SET trang_thai_luu_tru = 'pending_delete', thu_xoa_lai_luc = clock_timestamp()
        WHERE id = $1 AND tai_khoan_id = $2
      `, [previous.avatarId, owner]);
    }
    return { email: account.email, ...saved };
  });
}

export function createProfileRouter(
  pool: Pool, services: PhotoServices | undefined, requireSession: RequestHandler, requireCsrf: RequestHandler,
  uploadSlots: PhotoUploadSlots,
) {
  const router = Router();
  const avatarAttempts = new AttemptWindow(15);

  router.get('/profile', requireSession, async (req, res) => {
    const { rows: [profile] } = await pool.query<ProfileRow>(`
      SELECT a.email, p.ten_hien_thi AS "displayName", p.so_dien_thoai AS phone,
        p.anh_id AS "avatarId"
      FROM accounts a LEFT JOIN account_profiles p ON p.tai_khoan_id = a.id
      WHERE a.id = $1 AND a.yeu_cau_xoa_luc IS NULL
    `, [req.auth!.user.id]);
    if (!profile) throw unauthorized();
    res.json(profileResponse(profile));
  });

  router.get('/profile/stats', requireSession, async (req,res) => {
    const {rows:[stats]}=await pool.query(`
      SELECT (SELECT count(*)::int FROM user_plants WHERE tai_khoan_id=$1 AND luu_tru_luc IS NULL) AS plants,
        (SELECT count(*)::int FROM diagnoses WHERE tai_khoan_id=$1) AS diagnoses,
        (SELECT count(*)::int FROM community_posts WHERE tai_khoan_id=$1) AS posts`,[req.auth!.user.id]);
    res.json(stats);
  });

  router.delete('/profile', requireSession, () => {
    throw new HttpError(410, 'ACCOUNT_DELETION_UNAVAILABLE', 'Xóa tài khoản hiện chưa khả dụng.');
  });

  router.patch('/profile', requireSession, requireCsrf, async (req, res) => {
    const input = parse(profileUpdate, req.body);
    const { rows: [profile] } = await pool.query<ProfileRow>(`
      WITH active_account AS (
        SELECT id, email FROM accounts WHERE id = $1 AND yeu_cau_xoa_luc IS NULL FOR SHARE
      ), saved AS (
        INSERT INTO account_profiles (tai_khoan_id, ten_hien_thi, so_dien_thoai)
        SELECT id, $2, $3 FROM active_account
        ON CONFLICT (tai_khoan_id) DO UPDATE SET
          ten_hien_thi = CASE WHEN $4 THEN EXCLUDED.ten_hien_thi ELSE account_profiles.ten_hien_thi END,
          so_dien_thoai = CASE WHEN $5 THEN EXCLUDED.so_dien_thoai ELSE account_profiles.so_dien_thoai END
        RETURNING ${profileColumns}
      )
      SELECT account.email, saved.* FROM active_account account CROSS JOIN saved
    `, [req.auth!.user.id, input.displayName ?? null, input.phone ?? null,
      input.displayName !== undefined, input.phone !== undefined]);
    if (!profile) throw unauthorized();
    res.json(profileResponse(profile));
  });

  router.put('/profile/avatar', requireSession, requireCsrf, async (req, res) => {
    if (!req.is('multipart/form-data')) {
      throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Gửi ảnh đại diện dưới dạng multipart/form-data.');
    }
    if (!services) throw avatarUnavailable();
    const owner = req.auth!.user.id;
    const cooldown = avatarAttempts.retryAfter(owner);
    if (cooldown > 0) {
      res.set('Retry-After', String(cooldown));
      throw new HttpError(429, 'AVATAR_UPLOAD_LIMIT', 'Bạn đã gửi nhiều ảnh. Vui lòng chờ rồi thử lại.');
    }
    const slot = uploadSlots.reserve(owner);
    if (slot === 'account-busy') {
      res.set('Retry-After', '5');
      throw new HttpError(429, 'AVATAR_UPLOAD_LIMIT', 'Ảnh trước đang được xử lý. Vui lòng đợi ít giây.');
    }
    if (slot === 'full') {
      res.set('Retry-After', '5');
      throw avatarUnavailable();
    }
    try {
      const original = await readAvatar(req, res);
      if (!original || Object.keys(req.body).length > 0) {
        throw new HttpError(400, 'IMAGE_REQUIRED', 'Hãy gửi một ảnh đại diện.');
      }
      const replacement = await reservePhoto(pool, services, owner, 'avatar', original).catch((error: unknown) => {
        if (error instanceof HttpError && error.status === 503) throw avatarUnavailable();
        throw error;
      });
      res.json(profileResponse(await replaceAvatar(pool, owner, replacement)));
    } finally {
      uploadSlots.release(owner);
    }
  });

  router.delete('/profile/avatar', requireSession, requireCsrf, async (req, res) => {
    await replaceAvatar(pool, req.auth!.user.id, null);
    res.status(204).end();
  });

  router.get('/profile/avatar', requireSession, async (req, res) => {
    const { version } = parse(avatarQuery, req.query);
    const owner = req.auth!.user.id;
    const { rows: [avatar] } = await pool.query<{ id: string; key: string }>(`
      SELECT i.id, i.khoa_doi_tuong AS key
      FROM account_profiles p JOIN images i ON i.id = p.anh_id AND i.tai_khoan_id = p.tai_khoan_id
      WHERE p.tai_khoan_id = $1 AND i.trang_thai_luu_tru = 'ready' AND ($2::uuid IS NULL OR i.id = $2)
    `, [owner, version ?? null]);
    if (!avatar) throw avatarMissing();
    if (!services) throw avatarUnavailable();

    const image = await services.get(avatar.key).catch((error: unknown) => {
      if (error instanceof MissingPhoto) throw avatarMissing();
      throw avatarUnavailable();
    });
    const { rowCount } = await pool.query('SELECT 1 FROM account_profiles WHERE tai_khoan_id = $1 AND anh_id = $2', [owner, avatar.id]);
    if (!rowCount) throw avatarMissing();
    res.set('Cache-Control', 'private, no-store').type('image/jpeg').send(image);
  });

  return router;
}
