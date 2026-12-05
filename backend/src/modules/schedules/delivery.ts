import { createECDH, createPrivateKey, sign } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { HttpError } from '../../errors.js';
import { configuredVerificationEmail } from '../auth/verification-email-provider.js';
function pushConfig() {
  const secret = process.env.WEB_PUSH_PRIVATE_KEY,
    subject = process.env.WEB_PUSH_SUBJECT;
  if (!secret || !subject || !/^mailto:[^\s@]+@[^\s@]+$/.test(subject)) return;
  const ec = createECDH('prime256v1');
  ec.setPrivateKey(Buffer.from(secret, 'base64url'));
  const point = ec.getPublicKey();
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: secret,
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url')
    }
  });
  return {
    key,
    publicKey: point.toString('base64url'),
    subject
  };
}
function pushEndpoint(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(u.hostname) || u.hostname.endsWith('.notify.windows.com') || u.hostname.endsWith('.push.apple.com'));
  } catch {
    return false;
  }
}
export function deliveryRouter(pool: Pool, session: RequestHandler, csrf: RequestHandler) {
  const router = Router(),
    push = pushConfig(),
    emailAvailable = !!configuredVerificationEmail();
  router.get('/reminders/preferences', session, async (req, res) => {
    const {
      rows: [pref]
    } = await pool.query('SELECT email_enabled AS email FROM reminder_preferences WHERE user_id=$1', [req.auth!.user.id]);
    res.json({
      email: pref?.email ?? false,
      emailAvailable,
      publicKey: push?.publicKey ?? null
    });
  });
  router.put('/reminders/preferences', session, csrf, async (req, res) => {
    const data = z.strictObject({
      email: z.boolean()
    }).safeParse(req.body);
    if (!data.success || data.data.email && !emailAvailable) throw new HttpError(400, 'INVALID_INPUT', 'Kênh email chưa sẵn sàng.');
    await pool.query('INSERT INTO reminder_preferences(user_id,email_enabled) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET email_enabled=excluded.email_enabled', [req.auth!.user.id, data.data.email]);
    res.status(204).end();
  });
  router.put('/reminders/device', session, csrf, async (req, res) => {
    const data = z.strictObject({
      endpoint: z.string().max(2048).refine(pushEndpoint),
      enabled: z.boolean()
    }).safeParse(req.body);
    if (!data.success || !push && data.data.enabled) throw new HttpError(400, 'INVALID_INPUT', 'Thiết bị chưa hỗ trợ kênh thông báo này.');
    const {
        enabled,
        endpoint
      } = data.data,
      owner = req.auth!.user.id;
    if (enabled) {
      const result = await pool.query(`INSERT INTO push_devices(user_id,endpoint) SELECT $1,$2 WHERE
        (SELECT count(*) FROM push_devices WHERE user_id=$1)<10 OR EXISTS(SELECT 1 FROM push_devices WHERE user_id=$1 AND endpoint=$2)
        ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id RETURNING id`, [owner, endpoint]);
      if (!result.rowCount) throw new HttpError(409, 'DEVICE_LIMIT', 'Tài khoản đã có 10 thiết bị.');
    } else await pool.query('DELETE FROM push_devices WHERE user_id=$1 AND endpoint=$2', [owner, endpoint]);
    res.status(204).end();
  });
  return router;
}
export async function deliverReminder(pool: Pool) {
  const {
    rows: [job]
  } = await pool.query(`WITH due AS (SELECT id FROM reminder_deliveries WHERE retry_at<=now()
      ORDER BY retry_at LIMIT 1 FOR UPDATE SKIP LOCKED), claimed AS (
    UPDATE reminder_deliveries d SET attempts=attempts+1,retry_at=now()+interval '2 minutes'
    FROM due WHERE d.id=due.id RETURNING d.*)
    SELECT c.*,a.email,n.tieu_de AS title,n.noi_dung AS body,p.endpoint,
      (a.yeu_cau_xoa_luc IS NULL AND a.email_xac_minh_luc IS NOT NULL AND t.xoa_luc IS NULL AND (t.is_active OR t.fired)
       AND plant.luu_tru_luc IS NULL AND NOT EXISTS(SELECT 1 FROM task_completions tc WHERE tc.task_id=t.id
        AND tc.date=(n.hen_luc AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)) AS allowed,
      coalesce(pref.email_enabled,false) AS email_enabled FROM claimed c
      JOIN notifications n ON n.id=c.notification_id JOIN accounts a ON a.id=n.tai_khoan_id
      JOIN care_tasks t ON t.id=n.lich_id JOIN user_plants plant ON plant.id=t.plant_id
      LEFT JOIN push_devices p ON p.id=c.device_id AND p.user_id=a.id LEFT JOIN reminder_preferences pref ON pref.user_id=a.id`);
  if (!job) return;
  try {
    if (job.allowed && job.device_id && job.endpoint) {
      const push = pushConfig();
      if (!push) throw new Error('push_unconfigured');
      const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
      const token = encode({
        typ: 'JWT',
        alg: 'ES256'
      }) + '.' + encode({
        aud: new URL(job.endpoint).origin,
        exp: Math.floor(Date.now() / 1000) + 1800,
        sub: push.subject
      });
      const signature = sign('sha256', Buffer.from(token), {
        key: push.key,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url');
      const response = await fetch(job.endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `vapid t=${token}.${signature}, k=${push.publicKey}`,
          TTL: '3600'
        },
        signal: AbortSignal.timeout(8000)
      });
      await response.body?.cancel();
      if ([404, 410].includes(response.status)) await pool.query('DELETE FROM push_devices WHERE id=$1', [job.device_id]);else if (!response.ok) throw new Error('push_failed');
    } else if (job.allowed && !job.device_id && job.email_enabled) {
      const send = configuredVerificationEmail();
      if (!send) throw new Error('email_unconfigured');
      await send({
        to: job.email,
        id: job.id,
        subject: 'Nhắc lịch chăm sóc PlantCare',
        text: job.title + ' · ' + job.body
      });
    }
    await pool.query('DELETE FROM reminder_deliveries WHERE id=$1', [job.id]);
  } catch {
    if (job.attempts >= 6) await pool.query('DELETE FROM reminder_deliveries WHERE id=$1', [job.id]);else await pool.query("UPDATE reminder_deliveries SET retry_at=now()+$2::int * interval '1 minute' WHERE id=$1", [job.id, 2 ** job.attempts]);
    console.warn('[schedules] reminder_delivery_deferred');
  }
}
