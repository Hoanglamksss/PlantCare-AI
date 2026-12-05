import { useEffect, useState } from 'react';
import { request, displayError, type Session } from './api';
import { Button, Skeleton, toast } from './Feedback';
import { ErrorNotice } from './ui';
type Preferences = {
  email: boolean;
  emailAvailable: boolean;
  publicKey: string | null;
};
export function ReminderChannels({
  session,
  onExpired
}: {
  session: Session;
  onExpired: () => void;
}) {
  const [pref, setPref] = useState<Preferences>(),
    [enabled, setEnabled] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [rev, reload] = useState(0);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window;
  useEffect(() => {
    const c = new AbortController();
    setError('');
    (async () => {
      const data = await request<Preferences>('/reminders/preferences', {
        signal: c.signal
      });
      const reg = supported ? await navigator.serviceWorker.getRegistration('/') : undefined;
      const sub = await reg?.pushManager.getSubscription();
      if (!c.signal.aborted) {
        setPref(data);
        setEnabled(!!sub && localStorage.getItem('plantcare-push-owner') === session.user.id);
      }
    })().catch(e => {
      if (!c.signal.aborted) setError(displayError(e, onExpired));
    });
    return () => c.abort();
  }, [rev, session.user.id, onExpired, supported]);
  async function change(kind: 'email' | 'push') {
    if (!pref || busy) return;
    setBusy(true);
    setError('');
    try {
      if (kind === 'email') {
        await request('/reminders/preferences', {
          method: 'PUT',
          csrfToken: session.csrfToken,
          body: {
            email: !pref.email
          }
        });
        setPref({
          ...pref,
          email: !pref.email
        });
      } else if (pref.publicKey) {
        if (!enabled && (await Notification.requestPermission()) !== 'granted') {
          setError('Hãy cho phép thông báo trong cài đặt trình duyệt.');
          return;
        }
        await navigator.serviceWorker.register('/reminders-sw.js');
        const reg = await navigator.serviceWorker.ready;
        const key = Uint8Array.from(atob(pref.publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key
        }));
        await request('/reminders/device', {
          method: 'PUT',
          csrfToken: session.csrfToken,
          body: {
            endpoint: sub.endpoint,
            enabled: !enabled
          }
        });
        if (enabled) {
          await sub.unsubscribe();
          localStorage.removeItem('plantcare-push-owner');
        } else localStorage.setItem('plantcare-push-owner', session.user.id);
        setEnabled(!enabled);
      }
      toast('Đã cập nhật kênh nhắc lịch.');
    } catch (e) {
      setError(displayError(e, onExpired));
    } finally {
      setBusy(false);
    }
  }
  return <details className="surface-panel"><summary>Kênh nhắc lịch</summary><p>Nhắc trong ứng dụng luôn bật.</p>
    <ErrorNotice message={error} />{error && <button className="text-button" onClick={() => reload(v => v + 1)}>Thử lại</button>}
    {!pref && !error && <Skeleton />}{pref && <div className="form-actions">
    <Button busy={busy} disabled={!pref.emailAvailable} onClick={() => change('email')}>{!pref.emailAvailable ? 'Email chưa cấu hình' : pref.email ? 'Tắt nhắc qua email' : 'Bật nhắc qua email'}</Button>
    <Button busy={busy} disabled={!supported || !pref.publicKey} onClick={() => change('push')}>{!supported || !pref.publicKey ? 'Push chưa khả dụng' : enabled ? 'Tắt thông báo đẩy' : 'Bật thông báo đẩy'}</Button></div>}</details>;
}
