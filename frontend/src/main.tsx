import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/lora/latin-400.css';
import '@fontsource/lora/latin-ext-400.css';
import './tokens.css';
import './styles.css';
import './interactions.css';

let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try { theme = localStorage.getItem('plantcare-theme') || theme; } catch { /* Private browsing */ }
document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';

const container = document.getElementById('root');
if (!container) throw new Error('Missing root container');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
