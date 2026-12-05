import { useEffect, useState } from 'react';
import { ApiError, request, displayError } from './api';
import { Skeleton, Card } from './Feedback';
import { ErrorNotice } from './ui';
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
