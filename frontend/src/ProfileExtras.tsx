import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, request, displayError, type Session } from './api';
import { Skeleton, Button, Card } from './Feedback';
import { Dialog, ErrorNotice } from './ui';
export function ProfileStats({
  onExpired
}: {
  onExpired: () => void;
}) {
  const [stats, setStats] = useState<{
    plants: number;
    diagnoses: number;
    posts: number;
  }>();
  const [error, setError] = useState(''),
    [version, retry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setError('');
    request<NonNullable<typeof stats>>('/profile/stats', {
      signal: c.signal
    }).then(setStats).catch(e => {
      if (!c.signal.aborted) {
        const message = e instanceof ApiError && e.status === 404
          ? 'Máy chủ chưa có API thống kê hồ sơ (/api/v1/profile/stats). Hãy triển khai phiên bản backend mới nhất rồi thử lại.'
          : displayError(e, onExpired);
        setError(message);
      }
    });
    return () => c.abort();
  }, [version, onExpired]);
  if (error) return <><ErrorNotice message={error} /><button className="text-button" onClick={() => retry(v => v + 1)}>Thử lại</button></>;
  if (!stats) return <Skeleton />;
  return <div className="profile-stats">{[['Cây', stats.plants], ['Lần chẩn đoán', stats.diagnoses], ['Bài viết', stats.posts]].map(([label, value]) => <Card key={label}><strong>{value}</strong><small>{label}</small></Card>)}</div>;
}
export function Appearance() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'light');
  return <label className="field">Ngôn ngữ &amp; giao diện
    <select value={theme} onChange={e => {
      const next = e.target.value;
      document.documentElement.dataset.theme = next;
      setTheme(next);
      try {
        localStorage.setItem('plantcare-theme', next);
      } catch {/* Private browsing */}
    }}>
      <option value="light">Tiếng Việt · Sáng</option><option value="dark">Tiếng Việt · Tối</option></select></label>;
}
export function DeleteAccount({
  session,
  close,
  removed,
  onExpired
}: {
  session: Session;
  close: () => void;
  removed: () => void;
  onExpired: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const currentPassword = String(new FormData(e.currentTarget).get('password'));
    setBusy(true);
    try {
      await request('/profile', {
        method: 'DELETE',
        csrfToken: session.csrfToken,
        body: {
          currentPassword
        }
      });
      removed();
    } catch (f) {
      setError(displayError(f, onExpired));
    } finally {
      setBusy(false);
    }
  }
  return <Dialog title="Xóa tài khoản?" busy={busy} onDismiss={close}><p>Tài khoản, cây, lịch và bài viết của bạn sẽ bị xóa vĩnh viễn.</p><ErrorNotice message={error} />
    <form onSubmit={submit} className="form-stack"><label className="field">Nhập mật khẩu hiện tại để xác nhận<input name="password" type="password" autoComplete="current-password" required disabled={busy} /></label>
    <div className="form-actions"><button className="button button-secondary" type="button" disabled={busy} onClick={close}>Hủy</button><Button type="submit" busy={busy}>Xóa tài khoản</Button></div></form></Dialog>;
}
