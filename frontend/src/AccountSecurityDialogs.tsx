import { useState, type FormEvent } from 'react';
import { getSupabaseClient } from './supabase';
import { newPasswordError } from './password';
import { Dialog, ErrorNotice } from './ui';

type Controls = {
  onClose: () => void;
  onSaved: () => void;
  onExpired: () => void;
};

function authError(error: unknown) {
  return error instanceof Error ? error.message : 'Không thể cập nhật thông tin tài khoản. Vui lòng thử lại.';
}

export function ChangePasswordDialog({ onClose, onSaved }: Controls) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('newPassword') ?? '');
    const issue = newPasswordError(password);
    if (issue) { setError(issue); return; }
    if (password !== fields.get('confirmation')) { setError('Hai lần nhập mật khẩu mới chưa khớp.'); return; }
    setBusy(true);
    setError('');
    try {
      const { error: updateError } = await getSupabaseClient().auth.updateUser({ password });
      if (updateError) throw updateError;
      onSaved();
    } catch (failure) {
      setError(authError(failure));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Đổi mật khẩu" busy={busy} onDismiss={onClose}>
    <ErrorNotice message={error} />
    <form onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy} className="form-stack">
        <label className="field">Mật khẩu mới
          <input name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128}
            onInvalid={(event) => event.currentTarget.setCustomValidity(newPasswordError(event.currentTarget.value))}
            onChange={(event) => event.currentTarget.setCustomValidity('')} />
          <span className="field-hint">Dùng ít nhất 12 ký tự.</span>
        </label>
        <label className="field">Nhập lại mật khẩu mới
          <input name="confirmation" type="password" autoComplete="new-password" required maxLength={128} />
        </label>
        <div className="form-actions">
          <button className="button button-secondary" type="button" onClick={onClose}>Hủy</button>
          <button className="button button-primary" type="submit">{busy ? 'Đang lưu…' : 'Lưu mật khẩu'}</button>
        </div>
      </fieldset>
    </form>
  </Dialog>;
}

export function ChangeEmailDialog({ email, onClose, onSaved }: Controls & { email: string }) {
  const [nextEmail, setNextEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (nextEmail.trim().toLowerCase() === email.toLowerCase()) {
      setError('Hãy nhập địa chỉ email mới.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { error: updateError } = await getSupabaseClient().auth.updateUser({ email: nextEmail.trim().toLowerCase() });
      if (updateError) throw updateError;
      setNotice('Đã gửi thư xác nhận đến email mới. Hoàn tất xác minh để áp dụng thay đổi.');
      onSaved();
    } catch (failure) {
      setError(authError(failure));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Đổi email" busy={busy} onDismiss={onClose}>
    <p className="muted profile-dialog-copy">Email hiện tại: <strong>{email}</strong></p>
    <ErrorNotice message={error} />
    {notice && <p className="notice" role="status">{notice}</p>}
    <form onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy} className="form-stack">
        <label className="field">Email mới
          <input type="email" autoComplete="email" maxLength={254} value={nextEmail} required onChange={(event) => setNextEmail(event.target.value)} />
        </label>
        <div className="form-actions">
          <button className="button button-secondary" type="button" onClick={onClose}>Hủy</button>
          <button className="button button-primary" type="submit">{busy ? 'Đang gửi…' : 'Gửi thư xác nhận'}</button>
        </div>
      </fieldset>
    </form>
  </Dialog>;
}
