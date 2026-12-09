import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, CalendarDays, House, LogIn, Search, Settings, ShieldCheck, Sprout, ScanLine, UsersRound } from 'lucide-react';
import { ApiError, displayError, isCropCode, request } from './api';
import type { AccountProfile, CropCode, Plant, Session } from './api';
import { getSupabaseClient, SupabaseSetupError } from './supabase';
import { Chat } from './Chat';
import { wakeChatService } from './chat-api';
import { Community } from './Community';
import { Diagnosis } from './Diagnosis';
import { Garden } from './Garden';
import { Home } from './Home';
import { AccountAvatar, ProfileSettings } from './ProfileSettings';
import { Feedback, Skeleton } from './Feedback';
import { AuthForm } from './AuthForm';

import { Brand, ErrorNotice } from './ui';
import { Schedule } from './Schedule';
import { AdminPanel } from './AdminPanel';
import { Notifications, NotificationInbox } from './Notifications';
import { PasswordReset } from './PasswordReset';
import type { SupabaseClient } from '@supabase/supabase-js';

export type Page = 'home' | 'garden' | 'schedule' | 'scan' | 'chat' | 'profile' | 'settings' | 'community' | 'login' | 'notifications' | 'admin';

const navigation = [
  { page: 'home', label: 'Tổng quan', icon: House },
  { page: 'garden', label: 'Cây của tôi', icon: Sprout },
  { page: 'schedule', label: 'Lịch chăm sóc', icon: CalendarDays },
  { page: 'scan', label: 'Quét nhận diện', icon: ScanLine },
  { page: 'chat', label: 'Chuyên gia AI', icon: Bot },
  { page: 'community', label: 'Cộng đồng', icon: UsersRound },
  { page: 'profile', label: 'Cài đặt', icon: Settings },
] as const;

const privatePageDescriptions: Partial<Record<Page, string>> = {
  garden: 'Đăng nhập để mở hồ sơ cây và nhật ký chăm sóc của bạn.',
  schedule: 'Đăng nhập để đặt lịch chăm sóc cho từng cây.',
  scan: 'Đăng nhập để kiểm tra ảnh lá và xem lại kết quả của bạn.',
  chat: 'Đăng nhập để đặt câu hỏi chăm sóc cây.',
  profile: 'Đăng nhập để quản lý hồ sơ và thông tin tài khoản của bạn.',
  settings: 'Đăng nhập để quản lý hồ sơ và thông tin tài khoản của bạn.',
  community: 'Đăng nhập để xem cây được chia sẻ và tham gia trao đổi.',
  admin: 'Đăng nhập bằng tài khoản Admin để quản trị hệ thống.',
};

function readRoute() {
  const [hash, query] = window.location.hash.slice(1).split('?', 2);
  const params = new URLSearchParams(query);
  const page: Page = hash === 'settings' ? 'profile' : hash === 'garden' || hash === 'login' || hash === 'profile' || hash === 'admin' || hash === 'notifications' ? hash : navigation.find((entry) => entry.page === hash)?.page ?? 'home';
  const plantId = params.get('plant');
  const crop = params.get('crop');
  return { page, crop: isCropCode(crop) ? crop : undefined,
    authMode: params.get('mode') === 'register' ? 'register' as const : 'login' as const,
    search: params.get('search')?.slice(0, 100) ?? '',
    suggestion:params.get('suggestion')?.slice(0,1000),
    adding: params.get('add') === 'true',
    plantId: plantId && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(plantId) ? plantId : undefined };
}

type AuthState =
  | { status: 'loading' }
  | { status: 'guest'; notice?: string }
  | { status: 'error'; message: string }
  | { status: 'authenticated'; session: Session };

export function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });
  const [route, setRoute] = useState(readRoute);
  const { page } = route;
  const [checkVersion, setCheckVersion] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [search, setSearch] = useState('');
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [profileLoad, setProfileLoad] = useState<{ owner: string; profile?: AccountProfile; error?: string }>();
  const [profileVersion, setProfileVersion] = useState(0);
  const main = useRef<HTMLElement>(null);
  const [openedPlant,setOpenedPlant]=useState<{owner:string;plant:Plant}>();
  const lastPage = useRef(page);
  const session = auth.status === 'authenticated' ? auth.session : undefined;
  const latestSession = useRef(session);
  latestSession.current = session;

  useEffect(() => {
    wakeChatService();
  }, []);

  const navigate = useCallback((destination: Page, query?: URLSearchParams) => {
    const hash = `#${destination}${query ? `?${query.toString()}` : ''}`;
    if (window.location.hash !== hash) window.location.hash = hash;
    setRoute(readRoute());
  }, []);

  const scanPlant = useCallback((plant: Pick<Plant, 'id'>) => {
    navigate('scan', new URLSearchParams({ plant: plant.id }));
  }, [navigate]);

  const exploreCrop = useCallback((crop: CropCode) => {
    navigate('chat', new URLSearchParams({ crop }));
  }, [navigate]);

  useEffect(() => {
    const handleHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  useEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [page]);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let accountResolution: Promise<void> | undefined;
    let client: SupabaseClient;
    try {
      client = getSupabaseClient();
    } catch (error) {
      setAuth({ status: 'error', message: error instanceof SupabaseSetupError ? error.message : displayError(error) });
      return;
    }

    const resolveAccount = async (hasSession: boolean) => {
      if (!hasSession) {
        generation++;
        accountResolution = undefined;
        setAuth({ status: 'guest' });
        setProfileLoad(undefined);
        setOpenedPlant(undefined);
        return;
      }
      if (accountResolution) return accountResolution;
      const current = ++generation;
      setAuth({ status: 'loading' });
      const resolution = (async () => {
        try {
          const result = await request<{ user: Session['user'] }>('/auth/me');
          if (active && current === generation) setAuth({ status: 'authenticated', session: { user: result.user } });
        } catch (error) {
          if (!active || current !== generation) return;
          if (error instanceof ApiError && error.status === 401) {
            setAuth({ status: 'guest', notice: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
          } else {
            setAuth({ status: 'error', message: displayError(error) });
          }
        }
      })();
      accountResolution = resolution;
      const releaseResolution = () => {
        if (accountResolution === resolution) accountResolution = undefined;
      };
      void resolution.then(releaseResolution, releaseResolution);
      return resolution;
    };

    const { data: { subscription } } = client.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (event === 'INITIAL_SESSION') return;
      if (!nextSession) {
        setPasswordRecovery(false);
        void resolveAccount(false);
        return;
      }
      window.setTimeout(() => { if (active) void resolveAccount(true); }, 0);
    });
    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuth({ status: 'error', message: 'Không thể khôi phục phiên đăng nhập. Vui lòng thử lại.' });
      else void resolveAccount(Boolean(data.session));
    }).catch((error: unknown) => {
      if (active) setAuth({ status: 'error', message: displayError(error) });
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [checkVersion]);

  const expireSession = useCallback(() => {
    if (!session || latestSession.current !== session) return;
    void getSupabaseClient().auth.signOut({ scope: 'local' });
    setLogoutError('');
    setProfileLoad(undefined);
    setAuth({ status: 'guest', notice: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
  }, [session]);

  async function logout() {
    setLoggingOut(true);
    setLogoutError('');
    try {
      const { error } = await getSupabaseClient().auth.signOut();
      if (error) throw error;
      setProfileLoad(undefined);setOpenedPlant(undefined);
      setAuth({ status: 'guest' });
      navigate('home');
    } catch {
      setLogoutError('Chưa thể đăng xuất. Vui lòng thử lại.');
    } finally {
      setLoggingOut(false);
    }
  }

  const accountId = session?.user.id;
  const currentProfile = profileLoad?.owner === accountId ? profileLoad : undefined;
  const profile = currentProfile?.profile;
  const controls = session && { onExpired: expireSession };
  const visiblePage = passwordRecovery ? 'login' : session && !session.user.emailVerifiedAt && page !== 'home' ? 'profile' : session && page === 'login' ? 'profile' : page;

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    void request<AccountProfile>('/profile', { signal: controller.signal }).then((loaded) => {
      if (!controller.signal.aborted) setProfileLoad({ owner: accountId, profile: loaded });
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) {
        const error = failure instanceof ApiError && failure.status === 404
          ? 'Máy chủ chưa có API hồ sơ (/api/v1/profile). Hãy triển khai phiên bản backend mới nhất rồi thử tải lại.'
          : displayError(failure, expireSession);
        setProfileLoad({ owner: accountId, error });
      }
    });
    return () => controller.abort();
  }, [accountId, profileVersion, expireSession]);

  function renderPage() {
    if (passwordRecovery) {
      return <PasswordReset recovery back={(message) => {
        setPasswordRecovery(false);
        if (message) setAuth({ status: 'guest', notice: message });
      }} />;
    }
    if (visiblePage === 'home') return <Home key={accountId ?? 'guest'} session={session} profile={profile} onExpired={expireSession}
      onNavigate={navigate} onOpenPlant={(plant) => {if(session)setOpenedPlant({owner:session.user.id,plant});navigate('garden', new URLSearchParams({ plant: plant.id }));}} onExploreCrop={exploreCrop} />;
    if (controls && session) {
      if (visiblePage === 'notifications') return <NotificationInbox session={session} onExpired={expireSession}/>;
      if (visiblePage === 'admin') return session.user.role === 'admin'
        ? <AdminPanel key={session.user.id} session={session} onExpired={expireSession} />
        : <section className="empty-state"><h1>Giới hạn truy cập</h1><p className="muted">Trang quản trị dành cho tài khoản Admin.</p><a className="button button-primary" href="#home">Về vườn cây</a></section>;
      if (visiblePage === 'garden') return <Garden key={`${session.user.id}:${route.plantId ?? ''}:${route.adding}:${route.search}`} {...controls} initialSearch={route.search}
        seed={openedPlant?.owner===session.user.id && openedPlant.plant.id===route.plantId ? openedPlant.plant:undefined} initialPlantId={route.plantId} initialAdding={route.adding} onBackToList={() => navigate('garden')} onScanPlant={scanPlant} />;
      if (visiblePage === 'schedule') return <Schedule key={session.user.id+String(route.adding)+String(route.suggestion)} initialPlant={route.plantId} suggestion={route.suggestion} adding={route.adding} session={session} onExpired={expireSession} />;
      if (visiblePage === 'scan') return <Diagnosis key={`${session.user.id}:${route.plantId ?? ''}:${route.crop ?? ''}`} session={session} onExpired={expireSession} initialPlantId={route.plantId} initialCrop={route.crop} />;
      if (visiblePage === 'chat') return <Chat key={`${session.user.id}:${route.crop ?? ''}:${route.plantId ?? ''}`} session={session} onExpired={expireSession} initialCrop={route.crop} initialPlantId={route.plantId} />;
      if (visiblePage === 'community') return <Community key={session.user.id} {...controls} onNavigate={navigate} />;
      return <ProfileSettings key={session.user.id} session={session} profile={profile} loadError={currentProfile?.error} logoutError={logoutError}
        loggingOut={loggingOut} onLogout={() => void logout()} onExpired={expireSession} onRetry={() => {
          setProfileLoad(undefined);
          setProfileVersion((version) => version + 1);
        }} onSaved={(saved) => setProfileLoad({ owner: session.user.id, profile: saved })} onCredentialsChanged={() => {
          setProfileLoad(undefined);
          setCheckVersion((version) => version + 1);
        }} />;
    }

    return (
      <div className="auth-screen">
        <section className="auth-content">
          {auth.status === 'guest' && (
            <AuthForm key={route.authMode} initialMode={route.authMode} initialNotice={auth.notice} description={privatePageDescriptions[page]} onLogin={() => {
              setAuth({ status: 'loading' });
              if (readRoute().page === 'login') navigate('home');
            }} />
          )}
          {auth.status === 'loading' && <Skeleton label="Đang kiểm tra phiên đăng nhập…" />}
          {auth.status === 'error' && (
            <div className="auth-status">
              <h1>Chưa kết nối được</h1>
              <ErrorNotice message={auth.message} />
              <button className="button button-primary" onClick={() => {
                setAuth({ status: 'loading' });
                setCheckVersion((version) => version + 1);
              }}>Thử lại</button>
            </div>
          )}
        </section>
      </div>
    );
  }

  const showNavigation = !!session && !passwordRecovery;
  const title = navigation.find(item => item.page === visiblePage)?.label ?? (visiblePage === 'notifications' ? 'Thông báo' : visiblePage === 'admin' ? 'Quản trị' : 'Hồ sơ');
  return (
    <div className="app-shell" data-navigation={showNavigation} data-page={visiblePage} data-auth={session ? 'member' : 'guest'} data-mode={!session && visiblePage !== 'home' ? 'auth' : 'app'}>
      <Feedback />
      <button type="button" className="skip-link" onClick={() => main.current?.focus()}>Đến nội dung chính</button>
      <header className="site-header">
        <div className="header-inner">
          <a className="brand-link" href="#home" aria-label="PlantCare AI · Trang chủ"><Brand /></a>
          {!showNavigation && session && <a className="text-button" href="#home">Trang chủ</a>}
          <strong className="tab-title">{title}</strong>
          {session && <form className="header-search" role="search" onSubmit={(event) => {
            event.preventDefault();
            navigate('garden', new URLSearchParams({ search: search.trim() }));
          }}>
            <Search size={20} aria-hidden="true" />
            <input aria-label="Tìm cây của bạn" placeholder="Tìm cây trong khu vườn của bạn…" maxLength={100} value={search} onChange={event => setSearch(event.target.value)} />
            <button type="submit" aria-label="Tìm kiếm"><Search size={18} aria-hidden="true" /></button>
          </form>}
          {session ? (
            <div className="header-account">
              <a className="header-chat-link" href="#chat" aria-label="Chuyên gia AI"><Bot size={21} aria-hidden="true" /></a>
              {session.user.emailVerifiedAt && <Notifications key={session.user.id} session={session} onExpired={expireSession} />}
              <a className="account-link" href="#profile" aria-label="Hồ sơ cá nhân">
                <AccountAvatar url={profile?.avatarUrl} onExpired={expireSession} />

              </a>
              {session.user.role === 'admin' && <a className="header-admin-link" href="#admin" aria-label="Mở trang quản trị"><ShieldCheck size={21} aria-hidden="true" /></a>}
            </div>
          ) : <a className="button button-primary header-login" href="#login"><LogIn size={17} aria-hidden="true" /> Đăng nhập</a>}
        </div>
      </header>
      <main key={visiblePage} ref={main} tabIndex={-1} className={visiblePage === 'home' ? 'home-main' : 'main-container'}>{renderPage()}</main>
      {showNavigation && <Navigation page={visiblePage} />}
    </div>
  );
}

function Navigation({ page }: { page: Page }) {
  return <nav className="app-navigation" aria-label="Điều hướng chính">
    {navigation.map(({ page: destination, label, icon: Icon }) => (
      <a data-tab={destination} key={destination} href={`#${destination}`} aria-current={page === destination ? 'page' : undefined}>
        <span className="nav-icon"><Icon size={19} strokeWidth={1.8} aria-hidden="true" /></span><span>{label}</span>
      </a>
    ))}
    <div className="sidebar-note"><span className="sidebar-note-icon"><Sprout size={21} aria-hidden="true" /></span><strong>Mỗi ngày một chút xanh</strong><p>Một chút quan tâm, một khu vườn khỏe mạnh.</p><a href="#schedule">Xem lịch chăm cây →</a></div>
  </nav>;
}
