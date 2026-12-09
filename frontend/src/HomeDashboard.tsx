import { DayTasks, today, useTasks } from './TaskCalendar';
import { Skeleton } from './Feedback';
import type { TaskOccurrence } from './TaskCalendar';
import { openPlantDetail } from './plant-transition';
import { ArrowRight, Bot, CalendarDays, Camera, ChevronRight, Droplet, Leaf, NotebookPen, Plus, Sprout, Sun } from 'lucide-react';
import type { AccountProfile, CareLog, Page as ApiPage, Plant, Scan, Session } from './api';
import type { Page } from './App';
import { activities, cropLabels, isCropCode } from './api';
import { usePage } from './collections';
import { ErrorNotice } from './ui';
import { PlantPhoto } from './PlantPhoto';
import './dashboard.css';

const shortDate = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const scanStatus = { queued: 'Đang chờ', processing: 'Đang kiểm tra', completed: 'Đã kiểm tra', failed: 'Cần thử lại' };

export function HomeDashboard({ session, profile, onExpired, onNavigate, onOpenPlant }: {
  session: Session;
  profile?: AccountProfile;
  onExpired: () => void;
  onNavigate: (page: Page) => void;
  onOpenPlant: (plant: Plant) => void;
}) {
  const date = today();
  const weekEnd = new Date(date + 'T12:00:00Z');
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
  const tasks = useTasks(date, weekEnd.toISOString().slice(0, 10), onExpired);
  const plants = usePage<Plant>('/plants?limit=24', onExpired);
  const scans = usePage<Scan>('/diagnoses?limit=3', onExpired);
  const name = profile?.displayName?.trim().split(/\s+/).at(-1);
  const firstPlant = plants.page?.items[0];
  const pending = tasks.items?.filter(task => task.status === 'pending');
  const todayTasks = pending?.filter(task => task.date === date);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  const greeting = hour < 12 ? 'Chào buổi sáng' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  return <div className="home-dashboard plantly-dashboard">
    <div className="dashboard-main-column">
      <header className="dashboard-welcome">
        <div><h1>{greeting}, {name || 'bạn'}</h1><p>{todayTasks ? `Hôm nay có ${todayTasks.length} công việc chăm cây đang chờ bạn.` : 'Một ngày mới, thêm một chút xanh cho khu vườn.'}</p></div>
        <a className="button button-primary dashboard-add" href="#garden?add=true"><Plus size={18} aria-hidden="true" /> Thêm cây mới</a>
      </header>
      <div className="dashboard-stats" aria-label="Tổng quan khu vườn">
        <a href="#garden" className="dashboard-stat" data-tone="green"><Sprout aria-hidden="true" /><span><strong>{plants.page ? `${plants.page.items.length}${plants.page.nextCursor ? '+' : ''}` : '—'}</strong><small>{plants.page?.nextCursor ? 'Cây đã tải' : 'Cây đang theo dõi'}</small></span></a>
        <a href="#schedule" className="dashboard-stat" data-tone="blue"><Droplet aria-hidden="true" /><span><strong>{todayTasks ? todayTasks.filter(task => ['watering', 'misting'].includes(task.activity)).length : '—'}</strong><small>Cần tưới hôm nay</small></span></a>
        <a href="#schedule" className="dashboard-stat" data-tone="peach"><CalendarDays aria-hidden="true" /><span><strong>{pending?.length ?? '—'}</strong><small>Việc trong 7 ngày tới</small></span></a>
        <a href="#scan" className="dashboard-stat" data-tone="pink"><Leaf aria-hidden="true" /><span><strong className="dashboard-stat-word">{scans.page?.items[0] ? scanStatus[scans.page.items[0].status] : scans.page ? 'Chưa quét' : '—'}</strong><small>Lần kiểm tra mới nhất</small></span></a>
      </div>
      <section className="dashboard-garden" aria-labelledby="home-garden-heading">
        <div className="dashboard-section-heading"><h2 id="home-garden-heading">Cây của tôi</h2><button className="text-button" onClick={() => onNavigate('garden')}>Xem tất cả <ArrowRight size={15} aria-hidden="true" /></button></div>
        <ErrorNotice message={plants.error} />
        {!plants.page && (plants.error ? <button className="text-button" onClick={plants.reload}>Thử tải cây</button> : <Skeleton label="Đang mở khu vườn…" />)}
        {plants.page && <DashboardPlants page={plants.page} onOpenPlant={onOpenPlant} />}
      </section>
      <WeeklyActivity date={date} tasks={tasks} />
      {firstPlant && <RecentJournal plant={firstPlant} onExpired={onExpired} onOpen={() => onOpenPlant(firstPlant)} />}
      <section className="dashboard-panel dashboard-scans" aria-labelledby="home-scans-heading">
        <div className="dashboard-section-heading"><h2 id="home-scans-heading">Lần kiểm tra gần đây</h2><Camera size={21} strokeWidth={1.6} aria-hidden="true" /></div>
        <ErrorNotice message={scans.error} />
        {!scans.page && (scans.error ? <button className="text-button" onClick={scans.reload}>Thử tải lịch sử</button> : <Skeleton label="Đang tải lần kiểm tra…" />)}
        {scans.page?.items.length === 0 && <div className="dashboard-empty"><Leaf size={25} aria-hidden="true" /><p>Quan sát một chiếc lá, hiểu thêm về cây của bạn.</p><button className="text-button" onClick={() => onNavigate('scan')}>Kiểm tra ảnh lá <ArrowRight size={15} aria-hidden="true" /></button></div>}
        <div className="dashboard-activity-list">{scans.page?.items.map(scan => <a href="#scan" key={scan.id} className="dashboard-activity"><span className="dashboard-activity-icon"><Leaf size={20} aria-hidden="true" /></span><span><strong>{isCropCode(scan.speciesCode) ? cropLabels[scan.speciesCode] : 'Kiểm tra lá'}</strong><small>{shortDate.format(new Date(scan.createdAt))}</small></span><span className="dashboard-scan-status">{scanStatus[scan.status]}</span></a>)}</div>
      </section>
    </div>
    <aside className="dashboard-rail" aria-label="Lịch và trợ lý chăm cây">
      <DashboardCalendar date={date} />
      <section className="dashboard-panel dashboard-today" aria-labelledby="dashboard-today-title"><div className="dashboard-section-heading"><h2 id="dashboard-today-title">Công việc hôm nay</h2><a href="#schedule?add=true" className="dashboard-round-link" aria-label="Tạo công việc"><Plus size={18} aria-hidden="true" /></a></div><DayTasks feed={tasks} date={date} session={session} onExpired={onExpired} /></section>
      <section className="dashboard-panel dashboard-assistant"><div className="dashboard-section-heading"><h2><span className="dashboard-bot"><Bot size={19} aria-hidden="true" /></span>Chuyên gia AI</h2></div><div className="dashboard-ai-bubble">Lá vàng, tưới bao nhiêu hay đặt cây ở đâu? Cùng tìm cách chăm phù hợp với cây của bạn.</div><div className="dashboard-ai-plant" aria-hidden="true"><Sprout size={78} strokeWidth={1.2} /></div><a href="#chat" className="dashboard-ai-link">Hỏi về cây của bạn <ArrowRight size={18} aria-hidden="true" /></a></section>
    </aside>
  </div>;
}

function WeeklyActivity({ date, tasks }: { date: string; tasks: { items?: TaskOccurrence[]; error: string; reload: () => void } }) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(date + 'T12:00:00Z');
    day.setUTCDate(day.getUTCDate() + index);
    const value = day.toISOString().slice(0, 10);
    return { date: value, label: `${day.getUTCDate()}/${day.getUTCMonth() + 1}`, count: tasks.items?.filter(task => task.date === value && task.status === 'pending').length ?? 0 };
  });
  const max = Math.max(1, ...days.map(day => day.count));
  const points = days.map((day, index) => [12 + index * 116, 188 - day.count / max * 150]);
  const line = points.map(([x, y], index) => index === 0 ? `M ${x} ${y}` : `C ${x - 58} ${points[index - 1][1]}, ${x - 58} ${y}, ${x} ${y}`).join(' ');
  const total = days.reduce((sum, day) => sum + day.count, 0);
  return <section className="dashboard-panel dashboard-week" aria-labelledby="dashboard-week-title">
    <div className="dashboard-section-heading"><h2 id="dashboard-week-title">Chăm cây · 7 ngày tới</h2><a href="#schedule" className="dashboard-week-count">{tasks.items ? `${total} công việc` : 'Đang tải'}</a></div>
    <ErrorNotice message={tasks.error} />
    {tasks.error ? <button className="text-button" onClick={tasks.reload}>Thử tải công việc</button> : !tasks.items ? <Skeleton label="Đang tải tổng quan chăm sóc…" /> : <>
      <svg className="dashboard-week-chart" viewBox="0 0 720 210" role="img" aria-label={`Công việc đang chờ: ${days.map(day => `${day.label}: ${day.count}`).join('; ')}`}>
        <path d={`${line} L 708 200 L 12 200 Z`} fill="#f3a2b4" />
        <path d={line} fill="none" stroke="#ed91a6" strokeWidth="2" />
        {points.map(([x, y], index) => <circle key={index} cx={x} cy={y} r="4" fill="#b82446"><title>{days[index].label}: {days[index].count} công việc</title></circle>)}
      </svg>
      <div className="dashboard-week-labels" aria-hidden="true">{days.map(day => <span key={day.date}>{day.label}</span>)}</div>
      <p>{total ? 'Lịch đã lưu của bạn. Chọn một công việc trong Lịch chăm sóc để xem chi tiết.' : 'Bạn chưa có công việc đang chờ trong 7 ngày tới.'}</p>
    </>}
  </section>;
}

function DashboardCalendar({ date }: { date: string }) {
  const current = new Date(date + 'T12:00:00Z');
  const year = current.getUTCFullYear(), month = current.getUTCMonth();
  const offset = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return <section className="dashboard-panel dashboard-calendar" aria-label="Tháng hiện tại"><div className="dashboard-section-heading"><h2>Tháng {month + 1}, {year}</h2><a href="#schedule" aria-label="Mở lịch chăm sóc"><CalendarDays size={19} aria-hidden="true" /></a></div><div className="dashboard-calendar-grid">{['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(day => <small key={day}>{day}</small>)}{Array.from({ length: offset }, (_, index) => <span aria-hidden="true" key={`blank-${index}`} />)}{Array.from({ length: count }, (_, index) => <span key={index} aria-current={index + 1 === current.getUTCDate() ? 'date' : undefined}>{index + 1}</span>)}</div></section>;
}

function DashboardPlants({ page, onOpenPlant }: { page: ApiPage<Plant>; onOpenPlant: (plant: Plant) => void }) {
  if (!page.items.length) return <div className="dashboard-panel dashboard-empty"><Sprout size={34} aria-hidden="true" /><h3>Khu vườn đang chờ bạn</h3><p>Lưu cây đầu tiên và bắt đầu hành trình chăm cây mỗi ngày.</p><a className="button button-primary" href="#garden?add=true"><Plus size={17} aria-hidden="true" /> Thêm cây đầu tiên</a></div>;
  return <div className="dashboard-plant-grid">{page.items.slice(0, 5).map(plant => <button key={plant.id} className="dashboard-plant-card" onClick={() => openPlantDetail(() => onOpenPlant(plant))}><PlantPhoto plantId={plant.id} speciesCode={plant.speciesCode} className="dashboard-plant-photo" /><span className="dashboard-plant-copy"><strong>{plant.nickname}</strong><span>{plant.speciesName}</span><span className="dashboard-plant-footer"><span><Leaf size={13} aria-hidden="true" /> Đang theo dõi</span><Sun size={15} aria-hidden="true" /></span></span></button>)}</div>;
}

function RecentJournal({ plant, onExpired, onOpen }: { plant: Plant; onExpired: () => void; onOpen: () => void }) {
  const logs = usePage<CareLog>(`/plants/${plant.id}/care-logs?limit=3`, onExpired);
  return <section className="dashboard-panel dashboard-journal" aria-labelledby="home-journal-heading"><div className="dashboard-section-heading"><h2 id="home-journal-heading">Nhật ký · {plant.nickname}</h2><NotebookPen size={21} aria-hidden="true" /></div><ErrorNotice message={logs.error} />{!logs.page && (logs.error ? <button className="text-button" onClick={logs.reload}>Thử tải nhật ký</button> : <Skeleton label="Đang tải nhật ký…" />)}{logs.page?.items.length === 0 && <div className="dashboard-journal-empty"><PlantPhoto speciesCode={plant.speciesCode} className="dashboard-journal-plant" /><div><h3>Mỗi lần chăm, một dấu mốc</h3><p>Ghi lại lần tưới nước, bón phân và những thay đổi nhỏ của cây.</p><button className="text-button" onClick={onOpen}>Viết ghi chú đầu tiên <ArrowRight size={15} aria-hidden="true" /></button></div></div>}<div className="dashboard-activity-list">{logs.page?.items.map(log => <button key={log.id} className="dashboard-activity" onClick={onOpen}><span className="dashboard-activity-icon" data-water={log.activity === 'watering'}>{log.activity === 'watering' ? <Droplet size={20} aria-hidden="true" /> : <Leaf size={20} aria-hidden="true" />}</span><span><strong>{log.isJournalNote ? 'Ghi chép' : activities[log.activity]}</strong><small>{shortDate.format(new Date(log.happenedAt))}</small></span><ChevronRight size={17} aria-hidden="true" /></button>)}</div></section>;
}
