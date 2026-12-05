import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { request, displayError, type Session } from './api';
import { Button, Skeleton, toast } from './Feedback';
import { ErrorNotice } from './ui';
export type TaskOccurrence = {
  id: string;
  date: string;
  time: string;
  title: string;
  activity: string;
  nickname: string;
  note: string;
  status: 'pending' | 'done' | 'skipped';
};
const weekday = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const today = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh'
}).format(new Date());
const utc = (date: string) => new Date(date + 'T12:00:00Z');
function shift(value: string, n: number) {
  const date = utc(value);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}
function weekStart(value: string) {
  return shift(value, -((utc(value).getUTCDay() + 6) % 7));
}
export function useTasks(from: string, to: string, onExpired: () => void, revision = 0) {
  const [items, setItems] = useState<TaskOccurrence[]>(),
    [error, setError] = useState(''),
    [version, retry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setItems(undefined);
    setError('');
    request<{
      items: TaskOccurrence[];
    }>(`/tasks?from=${from}&to=${to}`, {
      signal: c.signal
    }).then(r => {
      if (!c.signal.aborted) setItems(r.items);
    }).catch(e => {
      if (!c.signal.aborted) setError(displayError(e, onExpired));
    });
    return () => c.abort();
  }, [from, to, onExpired, version, revision]);
  useEffect(() => {
    const refresh = () => retry(v => v + 1);
    window.addEventListener("garden-refresh", refresh);
    return () => window.removeEventListener("garden-refresh", refresh);
  }, []);
  return {
    items,
    error,
    reload: () => retry(v => v + 1),
    setItems
  };
}
type Feed = ReturnType<typeof useTasks>;
export function DayTasks({
  feed,
  date,
  session,
  onExpired,
  edit,
  remove
}: {
  feed: Feed;
  date: string;
  session: Session;
  onExpired: () => void;
  edit?: (id: string) => void;
  remove?: (id: string) => void;
}) {
  const [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    setError('');
  }, [date]);
  async function mark(item: TaskOccurrence, status: TaskOccurrence['status']) {
    if (busy) return;
    setBusy(item.id);
    setError('');
    try {
      await request(`/tasks/${item.id}/occurrences/${date}`, {
        method: 'PUT',
        csrfToken: session.csrfToken,
        body: {
          status
        }
      });
      feed.setItems(list => list?.map(t => t.id === item.id && t.date === date ? {
        ...t,
        status
      } : t));
      toast(status === 'done' ? 'Đã hoàn thành việc chăm cây.' : status === 'skipped' ? 'Đã bỏ qua lần này.' : 'Đã mở lại công việc.');
    } catch (e) {
      setError(displayError(e, onExpired));
    } finally {
      setBusy('');
    }
  }
  const tasks = feed.items?.filter(t => t.date === date);
  return <div className="day-tasks"><ErrorNotice message={error || feed.error} />{(error || feed.error) && <button className="text-button" onClick={() => {
      setError('');
      feed.reload();
    }}>Thử tải lại</button>}
    {!feed.items && !feed.error && <Skeleton />}{tasks?.length === 0 && <p className="home-soft-empty">Ngày này chưa có việc chăm sóc.</p>}
    {tasks?.map(t => <article key={t.id} data-activity={t.activity} data-status={t.status} className="day-task">
      <Button success={t.status === 'done'} busy={busy === t.id} className="task-check" aria-label={`${t.status === 'done' ? 'Mở lại' : 'Hoàn thành'} ${t.title}`} aria-pressed={t.status === 'done'} disabled={!!busy} onClick={() => mark(t, t.status === 'done' ? 'pending' : 'done')}></Button>
      <div><small>{t.time} · {t.nickname}</small><strong>{t.title}</strong>{t.note && <p>{t.note}</p>}{t.status === 'skipped' && <small>Đã bỏ qua</small>}</div>
      {edit && <details><summary aria-label={`Tùy chọn ${t.title}`}>Tùy chọn</summary><button className="text-button" onClick={() => edit(t.id)}>Sửa lịch</button>
        <button className="text-button" disabled={!!busy} onClick={() => mark(t, t.status === 'skipped' ? 'pending' : 'skipped')}>{t.status === 'skipped' ? 'Khôi phục lần này' : 'Bỏ qua một lần'}</button>
        <button className="text-button" onClick={() => remove?.(t.id)}>Xóa lịch</button></details>}
    </article>)}</div>;
}
export function TaskCalendar({
  selected,
  select,
  session,
  onExpired,
  revision,
  edit,
  remove
}: {
  selected: string;
  select: (date: string) => void;
  session: Session;
  onExpired: () => void;
  revision: number;
  edit: (id: string) => void;
  remove: (id: string) => void;
}) {
  const [month, setMonth] = useState(false),
    touch = useRef(0);
  const first = selected.slice(0, 7) + '-01',
    monthEnd = utc(first);
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
  const from = weekStart(month ? first : selected),
    to = month ? shift(weekStart(monthEnd.toISOString().slice(0, 10)), 6) : shift(from, 6);
  const days = Array.from({
    length: Math.round((utc(to).getTime() - utc(from).getTime()) / 86400000) + 1
  }, (_, i) => shift(from, i));
  const feed = useTasks(from, to, onExpired, revision);
  function move(n: number) {
    if (!month) {
      select(shift(selected, n * 7));
      return;
    }
    const next = utc(first);
    next.setUTCMonth(next.getUTCMonth() + n);
    select(next.toISOString().slice(0, 10));
  }
  return <section className="task-calendar"><div className="section-heading"><div><h2>{new Intl.DateTimeFormat('vi-VN', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC'
          }).format(utc(selected))}</h2></div>
    <div className="calendar-controls"><button className="button button-plain" aria-label="Kỳ trước" onClick={() => move(-1)}><ChevronLeft /></button><button className="text-button" aria-expanded={month} onClick={() => setMonth(v => !v)}>{month ? 'Thu về tuần' : 'Xem tháng'}</button><button className="button button-plain" aria-label="Kỳ sau" onClick={() => move(1)}><ChevronRight /></button></div></div>
    <div className="date-grid" onTouchStart={e => touch.current = e.touches[0].clientX} onTouchEnd={e => {
      const dx = e.changedTouches[0].clientX - touch.current;
      if (Math.abs(dx) > 65) move(dx < 0 ? 1 : -1);
    }}>
      {weekday.map(w => <small key={w}>{w}</small>)}{days.map(d => <button key={d} type="button" aria-label={d} aria-pressed={d === selected} onClick={() => select(d)}>{Number(d.slice(-2))}
      <span className="date-dots">{[...new Set(feed.items?.filter(t => t.date === d).map(t => t.activity))].slice(0, 4).map(a => <i key={a} data-activity={a} />)}</span></button>)}
    </div><h3>Lịch ngày {selected.split('-').reverse().join('/')}</h3><DayTasks feed={feed} date={selected} session={session} onExpired={onExpired} edit={edit} remove={remove} /></section>;
}
