import { useEffect } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { useAllMascotLooks } from '../mascot/looks';
import { toStaticSvg, type MascotFace } from '../../shared/mascot-svg.ts';

/**
 * Mascot looks are kept in this window (localStorage), so this window draws each bot's own mascot
 * for the phone remote and hands the static SVGs to the main process whenever a look or bot changes.
 * Renders nothing.
 */
export function PhoneMascotSync({ bots }: { bots: { id: string; accent?: string }[] }) {
  const looks = useAllMascotLooks();
  const key = JSON.stringify([bots.map((b) => [b.id, b.accent]), looks]);

  useEffect(() => {
    const send = window.nimbus?.remoteFaces;
    if (!send || bots.length === 0) return;
    const timer = setTimeout(() => {
      const css = getComputedStyle(document.documentElement);
      const theme = new Proxy({} as Record<string, string>, {
        get: (_t, name: string) => css.getPropertyValue(name).trim() || undefined,
      });
      const faces: Record<string, MascotFace> = {};
      for (const bot of bots) {
        const draw = (mood: 'idle' | 'thinking', size: number) =>
          renderToStaticMarkup(<CloudMascotAvatar mood={mood} size={size} accent={bot.accent} look={looks[bot.id]} decorations={false} staticBody noBlink />);
        const id = bot.id.replace(/[^a-z0-9-]/gi, '');
        try {
          faces[bot.id] = {
            idle: toStaticSvg(draw('idle', 112), `${id}-idle`, theme),
            thinking: toStaticSvg(draw('thinking', 112), `${id}-thinking`, theme),
            small: toStaticSvg(draw('idle', 28), `${id}-small`, theme),
          };
        } catch {
          /* this bot keeps the default mascot on the phone */
        }
      }
      void send(faces).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return null;
}
