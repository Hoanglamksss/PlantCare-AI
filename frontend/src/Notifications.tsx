import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CalendarClock, Trash2, Sprout } from 'lucide-react';
import { displayError, request, type Page, type Session } from './api';
import { Card,Skeleton } from './Feedback';
import { ErrorNotice } from './ui';

type Notification = {
  id: string;
  title: string;
  body: string;
  plantId: string | null;
  category: keyof typeof categories;
  createdAt: string;
  readAt: string | null;
};
type NotificationsPage = Page<Notification> & { unreadCount: number };

const categories = {schedule:'Nhắc lịch', diagnosis:'Kết quả chẩn đoán',community:'Cộng đồng',system:'Hệ thống'};
const day = new Intl.DateTimeFormat('vi-VN',{dateStyle:'full',timeZone:'Asia/Ho_Chi_Minh'});
type Props={session:Session;onExpired:()=>void};
export function Notifications({session,onExpired}:Props){
  const [count,setCount]=useState(0),[ring,setRing]=useState(0);
  const last=useRef<string | undefined>(undefined);
  useEffect(()=>{
    const c=new AbortController();
    let revision=0;
    async function refresh(){
      const version=++revision;
      try{
        const next=await request<NotificationsPage>('/notifications?limit=1',{signal:c.signal});
        if(c.signal.aborted || version!==revision)return;
        const id=next.items[0]?.id ?? '';
        if(last.current!==undefined && id!==last.current && next.items[0] && !next.items[0].readAt)setRing(v=>v+1);
        last.current=id;setCount(next.unreadCount);
      }catch(e){if(!c.signal.aborted)displayError(e,onExpired);}
    }
    void refresh();const timer=setInterval(refresh,30000);window.addEventListener('inbox-change',refresh);
    return ()=>{c.abort();clearInterval(timer);window.removeEventListener('inbox-change',refresh);};
  },[session.user.id,onExpired]);
  return <a href="#notifications" className="notification-button" aria-label={`Thông báo, ${count} chưa đọc`}><Bell key={ring} className={ring ? 'bell-ring':''} size={20}/>{count>0 && <span className="notification-badge">{count>99?'99+':count}</span>}</a>;
}
export function NotificationInbox({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const startX=useRef(0);
  const [page, setPage] = useState<NotificationsPage>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const lifecycle = useRef<AbortController | null>(null);
  const inFlight = useRef(false);

  const run = useCallback(async (operation: (signal: AbortSignal) => Promise<void>) => {
    const controller = lifecycle.current;
    if (!controller || controller.signal.aborted || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await operation(controller.signal);
      if (!controller.signal.aborted) setError('');
    } catch (failure) {
      if (!controller.signal.aborted) setError(displayError(failure, onExpired));
    } finally {
      if (lifecycle.current === controller && !controller.signal.aborted) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }, [onExpired]);

  const refresh = useCallback(() => run(async (signal) => {
    const loaded = await request<NotificationsPage>('/notifications?limit=20', { signal });
    if (signal.aborted) return;
    setPage((current) => {
      if (!current?.items.length || current.items.length<=20) return loaded;
      const recentIds = new Set(loaded.items.map((item) => item.id));
      // Without an overlapping item, a fresh cursor is needed to avoid skipping a gap.
      if (!current.items.some((item) => recentIds.has(item.id))) return loaded;
      return { ...loaded, items: [...loaded.items, ...current.items.filter((item) => !recentIds.has(item.id))], nextCursor: current.nextCursor };
    });
  }), [run]);

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    inFlight.current = false;
    setPage(undefined);
    setError('');
    void refresh();
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    const show = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', show);
    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', show);
      if (lifecycle.current === controller) lifecycle.current = null;
    };
  }, [session.user.id, session.csrfToken, refresh]);

  async function readAll() {
    await run(async (signal) => {
      await request('/notifications/read-all', { method: 'PATCH', body: {}, csrfToken: session.csrfToken, signal });
      const loaded = await request<NotificationsPage>('/notifications?limit=20', { signal });
      if (!signal.aborted) {setPage(loaded);window.dispatchEvent(new Event("inbox-change"));}
    });
  }

  async function more() {
    if (!page?.nextCursor) return;
    const cursor = page.nextCursor;
    await run(async (signal) => {
      const next = await request<NotificationsPage>(`/notifications?limit=20&cursor=${encodeURIComponent(cursor)}`, { signal });
      if (!signal.aborted) setPage((current) => {
        if (!current) return next;
        const known = new Set(current.items.map((item) => item.id));
        return { ...next, items: [...current.items, ...next.items.filter((item) => !known.has(item.id))] };
      });
    });
  }

  async function change(item:Notification,remove=false){
    await run(async signal=>{
      await request(remove ? `/notifications/${item.id}` : `/notifications/${item.id}/read`,{method:remove?'DELETE':'PATCH',csrfToken:session.csrfToken,signal,...(!remove && {body:{}})});
      if(signal.aborted)return;
      setPage(current=>current && {...current,unreadCount:Math.max(0,current.unreadCount-(item.readAt?0:1)),items:remove?current.items.filter(n=>n.id!==item.id):current.items.map(n=>n.id===item.id?{...n,readAt:new Date().toISOString()}:n)});
      window.dispatchEvent(new Event('inbox-change'));
    });
  }
  return <section className="inbox"><div className="section-heading"><h1>Thông báo</h1><button className="text-button" disabled={busy || !page?.unreadCount} onClick={readAll}>Đọc tất cả</button></div>
    <ErrorNotice message={error}/>{error && <button className="text-button" onClick={refresh}>Thử lại</button>}
    {!page && !error && <Skeleton/>}{page?.items.length===0 && <div className="empty-state"><Sprout size={56}/><h2>Chưa có thông báo</h2><a href="#schedule">Mở lịch chăm sóc</a></div>}
    {page?.items.map((item,i)=>{const date=day.format(new Date(item.createdAt));return <div key={item.id}>
      {(!i || date!==day.format(new Date(page.items[i-1].createdAt))) && <h2>{date}</h2>}
      <Card className={item.readAt?'':'is-unread'} onTouchStart={e=>{startX.current=e.touches[0].clientX;}} onTouchEnd={e=>{if(startX.current-e.changedTouches[0].clientX>90)void change(item,true);}}>
        <small><CalendarClock size={15}/> {categories[item.category]}</small><h3>{item.title}</h3><p>{item.body}</p>
        <a className="button button-plain" href={item.category==='schedule'?'#schedule':item.category==='diagnosis'?'#scan':item.category==='community'?'#community':'#home'}>Mở</a>
        {!item.readAt && <button className="text-button" disabled={busy} onClick={()=>void change(item)}>Đánh dấu đã đọc</button>}
        <button className="button button-plain" aria-label={`Xóa thông báo ${item.title}`} disabled={busy} onClick={()=>void change(item,true)}><Trash2 size={17}/></button>
      </Card></div>;})}
    {page?.nextCursor && <button className="button button-secondary" disabled={busy} onClick={more}>Xem thêm</button>}
  </section>;
}
