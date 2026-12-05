import { useEffect, useState } from 'react';
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { Check, Leaf, LoaderCircle, Sprout } from 'lucide-react';
export function Button({
  busy,
  success,
  children,
  className = '',
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
  success?: boolean;
}) {
  return <button type="button" {...props} className={`button button-primary ${className}`} disabled={busy || disabled} aria-busy={busy} data-success={success || undefined}>
    {busy ? <LoaderCircle className="spin" size={18} aria-hidden /> : success ? <><Check size={18} /><span className="leaves" aria-hidden>{[0, 1, 2].map(i => <Leaf key={i} size={12} />)}</span></> : null}{children}
  </button>;
}
export function Card({
  className = '',
  ...props
}: HTMLAttributes<HTMLElement>) {
  return <section className={`surface-panel ${className}`} {...props} />;
}
export function Chip({
  tone,
  children
}: {
  tone: 'sky' | 'sun' | 'coral' | 'lavender' | 'mint';
  children: ReactNode;
}) {
  return <span className="status-chip" data-tone={tone}>{children}</span>;
}
export function Skeleton({
  label = 'Đang tải…'
}: {
  label?: string;
}) {
  return <div className="skeleton" role="status"><span className="sr-only">{label}</span></div>;
}
export function SproutLoader({
  children
}: {
  children: ReactNode;
}) {
  return <div className="sprout-loader" role="status"><Sprout aria-hidden />{children}</div>;
}
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent('plantcare-toast', {
    detail: message
  }));
}
export function Feedback() {
  const [uploads, setUploads] = useState<Record<string, number>>({});
  const [pull, setPull] = useState(false);
  const [message, setMessage] = useState('');
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    let timer: number | undefined, pullTimer: number | undefined, start: number | undefined;
    const begin = (e: TouchEvent) => {
      start = window.scrollY === 0 && !document.querySelector('dialog[open]') && e.target instanceof Element && !e.target.closest('input,textarea,button,select') ? e.touches[0].clientY : undefined;
    };
    const end = (e: TouchEvent) => {
      if (start !== undefined && e.changedTouches[0].clientY - start > 90) {
        window.dispatchEvent(new Event('garden-refresh'));
        setPull(true);
        clearTimeout(pullTimer);
        pullTimer = window.setTimeout(() => setPull(false), 650);
      }
      start = undefined;
    };
    const progress = (e: Event) => {
      const {
        id,
        value
      } = (e as CustomEvent<{
        id: string;
        value: number | null;
      }>).detail;
      setUploads(previous => {
        const next = {
          ...previous
        };
        if (value === null) delete next[id];else next[id] = value;
        return next;
      });
    };
    document.addEventListener('touchstart', begin, {
      passive: true
    });
    document.addEventListener('touchend', end, {
      passive: true
    });
    window.addEventListener('photo-progress', progress);
    const network = () => setOffline(!navigator.onLine);
    const show = (e: Event) => {
      setMessage((e as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(''), 3000);
    };
    const touch = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('button:enabled') || event.pointerType !== 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      navigator.vibrate?.(8);
    };
    window.addEventListener('plantcare-toast', show);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    document.addEventListener('pointerup', touch);
    return () => {
      clearTimeout(pullTimer);
      document.removeEventListener("touchstart", begin);
      document.removeEventListener("touchend", end);
      window.removeEventListener("photo-progress", progress);
      clearTimeout(timer);
      window.removeEventListener('plantcare-toast', show);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
      document.removeEventListener('pointerup', touch);
    };
  }, []);
  return <div className="feedback" role="status" aria-live="polite">{pull && <p><Leaf className="spin" aria-label="Đang làm mới" /></p>}{Object.entries(uploads).map(([id, value]) => <p key={id}>Đang tải ảnh {value}% <progress aria-label="Tiến trình tải ảnh" value={value} max={100} /></p>)}{offline && <p>Bạn đang ngoại tuyến. Kết nối lại để đồng bộ.</p>}{message && <p>{message}</p>}</div>;
}
