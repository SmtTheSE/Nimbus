import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { StudioApp } from './components/StudioApp';
import { FloatingMascotApp } from './components/FloatingMascotApp';

const params = new URLSearchParams(window.location.search);
const mode = params.get('mode') === 'mascot' ? 'mascot' : 'studio';

document.body.classList.add(mode === 'mascot' ? 'mode-mascot' : 'mode-studio');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {mode === 'mascot' ? <FloatingMascotApp /> : <StudioApp />}
  </React.StrictMode>
);
