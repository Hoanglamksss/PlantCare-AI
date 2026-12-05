import { useState, type FormEvent } from 'react';
import { getSupabaseClient } from './supabase';
import { Button } from './Feedback';
import { ErrorNotice } from './ui';
import { newPasswordError } from './password';

export function PasswordReset({
  back,
  recovery = false,
}: {
  back: (message?: string) => void;
  recovery?: boolean;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const client = getSupabaseClient();
      if (recovery) {
        const issue = newPasswordError(password);
        if (issue) throw new Error(issue);
        if (password !== confirmation) throw new Error('Hai lần nhập mật khẩu mới chưa khớp.');
        const { error: updateError } = await client.auth.updateUser({ password });
        if (updateError) throw updateError;
        await client.auth.signOut({ scope: 'local' });
        back('Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.');
      } else {
        const redirectTo = `${window.location.origin}${window.location.pathname}#login`;
        const { error: resetError } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo });
        if (resetError) throw resetError;
        setSent(true);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không thể cập nhật mật khẩu. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="surface-panel">
    <h1>{recovery ? 'Đặt mật khẩu mới' : 'Quên mật khẩu'}</h1>
    <ErrorNotice message={error} />
    {sent && <p className="notice" role="status">Nếu email đã đăng ký, bạn sẽ nhận được liên kết đặt lại mật khẩu.</p>}
    {!sent && <form onSubmit={(event) => void submit(event)}><fieldset disabled={busy} className="form-stack">
      {recovery ? <>
        <label className="field">Mật khẩu mới<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label className="field">Nhập lại mật khẩu<input type="password" autoComplete="new-password" maxLength={128} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      </> : <label className="field">Email<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>}
      <Button type="submit" busy={busy}>{recovery ? 'Lưu mật khẩu mới' : 'Gửi liên kết đặt lại'}</Button>
    </fieldset></form>}
    <button type="button" className="text-button" disabled={busy} onClick={() => back()}>{sent ? 'Quay lại đăng nhập' : 'Quay lại đăng nhập'}</button>
  </section>;
}
