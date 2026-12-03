import React, { useEffect, useRef } from 'react';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import type { MascotLook } from '../mascot/looks';
import { renderAppIcons } from '../mascot/app-icon';

/**
 * Keeps the Dock / taskbar and menu bar / tray icons in step with the active bot's customized mascot.
 * Renders the mascot off screen, turns it into PNGs and hands them to the main process. With no
 * customization the app goes back to its official icons.
 */
export function AppIconSync({ look }: { look?: MascotLook }) {
  const holder = useRef<HTMLDivElement>(null);
  const key = look ? JSON.stringify(look) : '';

  useEffect(() => {
    const api = window.nimbus;
    if (!api?.setAppIcon) return;
    if (!look) { api.setAppIcon(null); return; }
    let cancelled = false;
    // The mascot is in the DOM once the effect runs. A timer, not requestAnimationFrame: animation
    // frames never fire while the Studio window is hidden or covered, and the icon must still update.
    const timer = window.setTimeout(() => {
      const svg = holder.current?.querySelector('svg');
      if (!svg) return;
      renderAppIcons(svg)
        .then((icons) => { if (!cancelled) api.setAppIcon!(icons); })
        .catch(() => { /* keep the current icon */ });
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!look) return null;
  return (
    <div ref={holder} aria-hidden style={{ position: 'fixed', left: -10000, top: 0, width: 120, height: 120, pointerEvents: 'none' }}>
      <CloudMascotAvatar look={look} mood="idle" size={120} bare decorations={false} />
    </div>
  );
}
