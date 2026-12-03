import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { StudioApp } from './components/StudioApp';
import { FloatingMascotApp } from './components/FloatingMascotApp';
import { WebInstallPage } from './components/WebInstallPage';

const params = new URLSearchParams(window.location.search);
const forcedWeb = params.get('mode') === 'web';
const hasElectronBridge = typeof window !== 'undefined' && Boolean(window.nimbus);

const mode = !hasElectronBridge || forcedWeb
  ? 'web'
  : params.get('mode') === 'mascot'
    ? 'mascot'
    : 'studio';

document.body.classList.add(`mode-${mode}`);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {mode === 'web' ? (
      <WebInstallPage />
    ) : mode === 'mascot' ? (
      <FloatingMascotApp />
    ) : (
      <StudioApp />
    )}
  </React.StrictMode>
);
