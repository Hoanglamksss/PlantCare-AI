import { useId } from 'react';
import './leaf-backdrop.css';

/** Decorative illustration shared by the welcome, sign-in and camera screens. */
export function LeafBackdrop({ className = '' }: { className?: string }) {
  const leafId = `plant-leaf-${useId().replace(/:/g, '')}`;
  return <svg className={`leaf-backdrop ${className}`} viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <g id={leafId}>
        <path d="M0 210C-92 195-114 62 0 0C114 62 92 195 0 210Z" fill="currentColor" />
        <g fill="none" stroke="#a8c9a2" strokeWidth="2" opacity=".56">
          <path d="M0 14V205M0 45L-28 26M0 73L-48 43M0 103L-62 68M0 133L-65 98M0 163L-56 135M0 188L-36 168M0 45L28 26M0 73L48 43M0 103L62 68M0 133L65 98M0 163L56 135M0 188L36 168" />
        </g>
      </g>
    </defs>
    <path fill="#204f2d" d="M0 0H400V800H0Z" />
    <path fill="#1c4529" d="M0 0H225L308 800H0Z" opacity=".55" />
    <use href={`#${leafId}`} transform="translate(28 -52) rotate(-27) scale(1.4 1.65)" color="#326e40" />
    <use href={`#${leafId}`} transform="translate(384 -20) rotate(31) scale(1.4 1.65)" color="#2a6238" />
    <use href={`#${leafId}`} transform="translate(355 290) rotate(23) scale(1.2 1.7)" color="#367f48" />
    <use href={`#${leafId}`} transform="translate(20 437) rotate(-31) scale(1.22 1.63)" color="#2e6d3d" />
    <use href={`#${leafId}`} transform="translate(204 164) rotate(-7) scale(1.55 1.8)" color="#438e50" />
  </svg>;
}
