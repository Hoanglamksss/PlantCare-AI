import { useState, type FormEvent } from 'react';
import { displayError, request } from './api';
import { Button } from './Feedback';
import { OtpCode, resendLabel } from './OtpCode';
import { useEmailCodeCooldown } from './email-code';
import { ErrorNotice } from './ui';
import { newPasswordError } from './password';
export function PasswordReset({
  back
}: {
  back: (message?: string) => void;
}) {
  const [email, setEmail] = useState(''),
    [id, setId] = useState(''),
    [code, setCode] = useState('');
  const [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const cooldown = useEmailCodeCooldown(email);
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (event && id) {
        const issue = newPasswordError(password);
        if (issue) {
          setError(issue);
          return;
        }
        await request('/auth/password-reset/confirm', {
          method: 'POST',
          body: {
            email,
            password,
            challengeId: id,
            code
          }
        });
        back('Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.');
      } else {
        const result = await request<{
          challengeId: string;
        }>('/auth/password-reset/send', {
          method: 'POST',
          body: {
            email
          }
        });
        setId(result.challengeId);
        setCode('');
        cooldown.start();
      }
    } catch (e) {
      cooldown.handleLimit(e);
      setError(displayError(e));
    } finally {
      setBusy(false);
    }
  }
  return <section className="surface-panel"><h1>Quên mật khẩu</h1><ErrorNotice message={error} /><form onSubmit={submit}><fieldset disabled={busy} className="form-stack">
    <label className="field">Email<input type="email" required autoComplete="email" value={email} readOnly={!!id} onChange={e => setEmail(e.target.value)} /></label>
    {id && <><p>Nếu email đã đăng ký, mã sẽ đến hộp thư của bạn.</p><OtpCode value={code} onChange={setCode} invalid={!!error} /><label className="field">Mật khẩu mới<input autoComplete="new-password" type="password" minLength={12} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)} /></label>
    <button type="button" className="text-button" disabled={!!cooldown.remaining} onClick={() => void submit()}>{resendLabel(cooldown.remaining)}</button>
    <button type="button" className="text-button" onClick={() => {
            setId('');
            setCode('');
            setPassword('');
            setError('');
          }}>Đổi email</button></>}
    <Button type="submit" busy={busy} disabled={!id && !!cooldown.remaining}>{id ? 'Đặt lại mật khẩu' : 'Gửi mã xác thực'}</Button></fieldset></form>
    <button type="button" className="text-button" disabled={busy} onClick={() => back()}>Quay lại đăng nhập</button></section>;
}
