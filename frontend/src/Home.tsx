import { ArrowUpRight, Bot, CalendarDays, Sprout } from 'lucide-react';
import type { AccountProfile, CropCode, Plant, Session } from './api';
import type { Page } from './App';
import { HomeDashboard } from './HomeDashboard';
import { LeafBackdrop } from './LeafBackdrop';
import { Brand } from './ui';
import './home.css';

interface HomeProps {
  session?: Session;
  profile?: AccountProfile;
  onExpired: () => void;
  onOpenPlant: (plant: Plant) => void;
  onNavigate: (page: Page) => void;
  onExploreCrop: (crop: CropCode) => void;
}

export function Home({ session, profile, onExpired, onOpenPlant, onNavigate }: HomeProps) {
  if (session) return <div className="plant-home" data-member="true">
    {!session.user.emailVerifiedAt ? <section className="home-soft-empty home-verification-notice">
      <Sprout size={32} aria-hidden="true" />
      <h1>Khu vườn đang chờ bạn</h1>
      <p>Xác thực email để bắt đầu theo dõi cây và đặt lịch chăm sóc mỗi ngày.</p>
      <a className="button button-primary" href="#profile">Mở hồ sơ và xác thực</a>
    </section> : <HomeDashboard session={session} profile={profile} onExpired={onExpired} onNavigate={onNavigate} onOpenPlant={onOpenPlant} />}
  </div>;

  return <section className="welcome-screen" aria-labelledby="welcome-title">
    <div className="welcome-art">
      <LeafBackdrop className="welcome-leaves" />
      <a className="welcome-brand" href="#home" aria-label="PlantCare AI · Trang chủ"><Brand /></a>
      <div className="welcome-art-copy"><span>Gieo một hạt mầm. Thêm một niềm vui.</span><p>Một góc xanh,<br />cho ngày thêm lành.</p></div>
    </div>
    <div className="welcome-content">
      <span className="welcome-eyebrow"><Sprout size={18} aria-hidden="true" /> CHĂM CÂY, CHĂM NIỀM VUI</span>
      <h1 id="welcome-title">Ứng dụng tốt nhất cho cây của bạn</h1>
      <p className="welcome-description">Hiểu cây hơn mỗi ngày. Theo dõi khu vườn, nhắc lịch chăm sóc và tìm lời giải cùng chuyên gia AI.</p>
      <div className="welcome-benefits" aria-label="Tính năng">
        <span><Sprout size={19} aria-hidden="true" /> Khu vườn của bạn</span>
        <span><CalendarDays size={19} aria-hidden="true" /> Nhắc lịch chăm cây</span>
        <span><Bot size={19} aria-hidden="true" /> Chuyên gia AI</span>
      </div>
      <div className="welcome-actions"><a className="button welcome-login" href="#login">Đăng nhập <ArrowUpRight size={18} aria-hidden="true" /></a><a className="welcome-register" href="#login?mode=register">Tạo tài khoản</a></div>
      <span className="welcome-footnote">Bắt đầu từ một chiếc lá xanh.</span>
    </div>
  </section>;
}
