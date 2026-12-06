import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';
import { Router, type Request, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Config } from '../../config.js';
import { HttpError } from '../../errors.js';
import { profileDisplayName, profilePhone } from '../profile/fields.js';

type AppRole = 'user' | 'admin';

interface AuthenticatedUser {
  id: string;
  supabaseUserId: string;
  email: string;
  role: AppRole;
  emailVerifiedAt: string | null;
}

interface AuthContext {
  user: AuthenticatedUser;
  appMetadataRole: AppRole;
}

interface AccountRow extends AuthenticatedUser {
  disabled: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const uuid = z.uuid();
const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function claimsFrom(payload: JWTPayload) {
  const sub = uuid.safeParse(payload.sub);
  const email = emailSchema.safeParse(payload.email);
  if (!sub.success || !email.success) {
    throw new HttpError(401, 'AUTH_REQUIRED', 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.');
  }
  const appMetadata = isRecord(payload.app_metadata) ? payload.app_metadata : {};
  const userMetadata = isRecord(payload.user_metadata) ? payload.user_metadata : {};
  const role: AppRole = appMetadata.role === 'admin' ? 'admin' : 'user';
  const displayName = profileDisplayName.safeParse(userMetadata.display_name);
  const phone = profilePhone.safeParse(userMetadata.phone);
  return {
    sub: sub.data,
    email: email.data,
    role,
    emailVerified: payload.email_verified === true,
    displayName: displayName.success ? displayName.data : null,
    phone: phone.success ? phone.data : null,
  };
}

async function provisionAccount(pool: Pool, identity: ReturnType<typeof claimsFrom>): Promise<AccountRow> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // A first login has no account row to lock yet. Concurrent requests share this subject lock.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [identity.sub]);
    let account = (await client.query<AccountRow>(`
      SELECT id, supabase_user_id AS "supabaseUserId", email, vai_tro AS role,
        email_xac_minh_luc AS "emailVerifiedAt", yeu_cau_xoa_luc IS NOT NULL AS disabled
      FROM accounts WHERE supabase_user_id = $1 FOR UPDATE
    `, [identity.sub])).rows[0];

    if (!account && identity.emailVerified) {
      const byEmail = (await client.query<{ id: string; supabaseUserId: string | null }>(`
        SELECT id, supabase_user_id AS "supabaseUserId" FROM accounts WHERE email = $1 FOR UPDATE
      `, [identity.email])).rows[0];
      if (byEmail?.supabaseUserId) {
        throw new HttpError(409, 'IDENTITY_LINK_CONFLICT', 'Email này đã được liên kết với một tài khoản khác.');
      }
      if (byEmail) {
        account = (await client.query<AccountRow>(`
          UPDATE accounts SET supabase_user_id = $2, vai_tro = $3,
            email_xac_minh_luc = COALESCE(email_xac_minh_luc, clock_timestamp())
          WHERE id = $1
          RETURNING id, supabase_user_id AS "supabaseUserId", email, vai_tro AS role,
            email_xac_minh_luc AS "emailVerifiedAt", yeu_cau_xoa_luc IS NOT NULL AS disabled
        `, [byEmail.id, identity.sub, identity.role])).rows[0];
      }
    }

    if (!account) {
      account = (await client.query<AccountRow>(`
        INSERT INTO accounts (supabase_user_id, email, mat_khau_bam, vai_tro, email_xac_minh_luc)
        VALUES ($1, $2, NULL, $3, CASE WHEN $4 THEN clock_timestamp() ELSE NULL END)
        RETURNING id, supabase_user_id AS "supabaseUserId", email, vai_tro AS role,
          email_xac_minh_luc AS "emailVerifiedAt", yeu_cau_xoa_luc IS NOT NULL AS disabled
      `, [identity.sub, identity.email, identity.role, identity.emailVerified])).rows[0];
    } else {
      account = (await client.query<AccountRow>(`
        UPDATE accounts SET
          email = CASE WHEN $3 THEN $2 ELSE email END,
          vai_tro = $4,
          email_xac_minh_luc = CASE WHEN $3 THEN COALESCE(email_xac_minh_luc, clock_timestamp()) ELSE NULL END
        WHERE id = $1
        RETURNING id, supabase_user_id AS "supabaseUserId", email, vai_tro AS role,
          email_xac_minh_luc AS "emailVerifiedAt", yeu_cau_xoa_luc IS NOT NULL AS disabled
      `, [account.id, identity.email, identity.emailVerified, identity.role])).rows[0];
    }

    if (!account) {
      throw new HttpError(409, 'IDENTITY_LINK_CONFLICT', 'Không thể tạo hồ sơ tài khoản. Vui lòng thử lại.');
    }

    await client.query(`
      INSERT INTO account_profiles (tai_khoan_id, ten_hien_thi, so_dien_thoai)
      VALUES ($1, $2, $3)
      ON CONFLICT (tai_khoan_id) DO NOTHING
    `, [account.id, identity.displayName, identity.phone]);
    if (account.disabled) {
      throw new HttpError(403, 'ACCOUNT_DISABLED', 'Tài khoản đã bị khóa. Hãy liên hệ quản trị viên.');
    }
    await client.query('COMMIT');
    return account;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error instanceof HttpError) throw error;
    if (isRecord(error) && error.code === '23505') {
      throw new HttpError(409, 'IDENTITY_LINK_CONFLICT', 'Không thể liên kết tài khoản. Hãy liên hệ quản trị viên.');
    }
    throw error;
  } finally {
    client.release();
  }
}

export function createAuth(pool: Pool, config: Config) {
  const router = Router();
  const issuer = `${config.supabaseUrl}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
    timeoutDuration: 5_000,
    cooldownDuration: 30_000,
    cacheMaxAge: 600_000,
  });
  const allowedOrigins = new Set(config.allowedOrigins);

  const requireOrigin: RequestHandler = (req, res, next) => {
    const origin = req.get('Origin');
    if (origin && allowedOrigins.has(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.vary('Origin');
    }
    if (req.method === 'OPTIONS') {
      if (!origin || !allowedOrigins.has(origin)) {
        throw new HttpError(403, 'ORIGIN_FORBIDDEN', 'Nguồn gửi yêu cầu không hợp lệ.');
      }
      res.set('Access-Control-Allow-Methods', 'GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Authorization,Content-Type,Idempotency-Key');
      res.set('Access-Control-Max-Age', '600').status(204).end();
      return;
    }
    if (!safeMethods.has(req.method) && (!origin || !allowedOrigins.has(origin))) {
      throw new HttpError(403, 'ORIGIN_FORBIDDEN', 'Nguồn gửi yêu cầu không hợp lệ.');
    }
    next();
  };

  const authenticate = async (req: Request): Promise<AuthContext> => {
    const match = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') ?? '');
    const token = match?.[1];
    if (!token) throw new HttpError(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập.');

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, jwks, {
        issuer,
        audience: 'authenticated',
        requiredClaims: ['sub', 'exp'],
        clockTolerance: 5,
      }));
    } catch (error) {
      if (error instanceof errors.JOSEError) {
        throw new HttpError(401, 'AUTH_REQUIRED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
      }
      throw new HttpError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Không thể xác minh phiên đăng nhập. Vui lòng thử lại.');
    }

    const identity = claimsFrom(payload);
    const user = await provisionAccount(pool, identity);
    return { user, appMetadataRole: identity.role };
  };

  const requireSession: RequestHandler = async (req, _res, next) => {
    req.auth = await authenticate(req);
    next();
  };

  const requireVerified: RequestHandler = async (req, _res, next) => {
    req.auth = await authenticate(req);
    if (!req.auth.user.emailVerifiedAt) {
      throw new HttpError(403, 'EMAIL_VERIFICATION_REQUIRED', 'Hãy xác minh email trong tài khoản Supabase trước khi sử dụng tính năng này.');
    }
    next();
  };

  router.get('/me', requireSession, (req, res) => {
    const { id, email, role, emailVerifiedAt } = req.auth!.user;
    res.json({ user: { id, email, role, emailVerifiedAt } });
  });

  return {
    router,
    requireOrigin,
    requireSession,
    requireVerified,
    requireCsrf: requireOrigin,
  };
}
