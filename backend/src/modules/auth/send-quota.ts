import { createHmac } from 'node:crypto';
import type { Pool } from 'pg';
import { emailCodeLimit } from './throttle.js';
export async function reserveEmailSend(pool: Pool, secret: string, email: string) {
  const key = createHmac('sha256', secret).update('otp-limit:' + email).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 14))', [key]);
    await client.query("DELETE FROM otp_send_history WHERE sent_at <= now() - interval '1 hour'");
    const {
      rows: [quota]
    } = await client.query<{
      wait: number;
    }>(`
      SELECT ceil(extract(epoch FROM greatest(
        max(sent_at) + interval '60 seconds',
        CASE WHEN count(*) >= 5 THEN min(sent_at) + interval '1 hour' END
      ) - clock_timestamp()))::int AS wait FROM otp_send_history WHERE recipient_hash=$1`, [key]);
    if (quota && quota.wait > 0) throw emailCodeLimit(quota.wait, 'Vui lòng đợi trước khi gửi lại mã.');
    await client.query('INSERT INTO otp_send_history(recipient_hash) VALUES($1)', [key]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
