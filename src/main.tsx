import './lib/nimbusBridge'; // first: everything below uses window.nimbus
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { StudioApp } from './components/StudioApp';
import { FloatingMascotApp } from './components/FloatingMascotApp';
import { WebInstallPage } from './components/WebInstallPage';
import { BotCardPage } from './components/BotCardPage';

const params = new URLSearchParams(window.location.search);
const forcedWeb = params.get('mode') === 'web';
const hasElectronBridge = typeof window !== 'undefined' && Boolean(window.nimbus);

const mode = !hasElectronBridge || forcedWeb
  ? 'web'
  : params.get('mode') === 'mascot'
    ? 'mascot'
    : 'studio';

document.body.classList.add(`mode-${mode}`);

// A bot link (#bot=...) opened from the site itself changes only the #part: switch pages then too
if (mode === 'web') {
  const onBotPage = window.location.hash.startsWith('#bot=');
  window.addEventListener('hashchange', () => {
    if (window.location.hash.startsWith('#bot=') !== onBotPage || onBotPage) window.location.reload();
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {mode === 'web' ? (
      window.location.hash.startsWith('#bot=') ? <BotCardPage /> : <WebInstallPage />
    ) : mode === 'mascot' ? (
      <FloatingMascotApp />
    ) : (
      <StudioApp />
    )}
  </React.StrictMode>
);
