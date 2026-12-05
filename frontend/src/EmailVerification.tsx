import { useState } from 'react';
import { getSupabaseClient } from './supabase';
import type { Session } from './api';
import { ErrorNotice } from './ui';

export function EmailVerification({ session }: { session: Session; onExpired: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const verified = Boolean(session.user.emailVerifiedAt);

  async function resend() {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { error: resendError } = await getSupabaseClient().auth.resend({
        type: 'signup',
        email: session.user.email,
      });
      if (resendError) throw resendError;
      setNotice('Đã gửi lại thư xác minh. Hãy kiểm tra hộp thư đến và thư rác.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không thể gửi thư xác minh. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="profile-settings" aria-labelledby="email-verification-title">
    <h2 id="email-verification-title">{verified ? 'Email đã xác thực' : 'Xác thực email'}</h2>
    {verified
      ? <p role="status">✓ Đã xác thực email của bạn.</p>
      : <>
        <p>Hãy xác minh địa chỉ email trong thư Supabase để mở khóa các tính năng chính.</p>
        <ErrorNotice message={error} />
        {notice && <p className="notice" role="status">{notice}</p>}
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => void resend()}>
          {busy ? 'Đang gửi…' : 'Gửi lại thư xác minh'}
        </button>
      </>}
  </section>;
}
