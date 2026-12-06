import React from 'react';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { useMascotLook } from '../mascot/looks';

interface TitleStripProps {
  botId: string;
  botName: string;
  botAccent?: string;
  chatTitle?: string;
  platform: string;
  onOpenMascot?: () => void;
  onOpenBots?: () => void;
}

/**
 * Separate full-width window title strip (experimental, behind titleBar: 'separate').
 * Uses bg-canvas to match Electron's studioChrome() button overlay with zero seam;
 * the hairline divider sits on top of the app body row below so it runs full-width.
 */
export const TitleStrip: React.FC<TitleStripProps> = ({
  botId,
  botName,
  botAccent,
  chatTitle,
  platform,
  onOpenMascot,
  onOpenBots,
}) => {
  const isMac = platform === 'darwin';
  const look = useMascotLook(botId);
  const isDefaultNimbus = botName.trim().toLowerCase() === 'nimbus';

  return (
    <header
      aria-label="Window title bar"
      style={{
        height: 'env(titlebar-area-height, var(--d-header-h))',
        paddingLeft: isMac ? '78px' : '8px',
        paddingRight: isMac
          ? '12px'
          : 'max(140px, calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw)))',
      }}
      className="app-drag nimbus-density-transition shrink-0 flex items-center bg-canvas text-fg select-none"
    >
      <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-fg-muted nimbus-density-transition">
        {/* Nimbus mark: animated mascot + "Nimbus" (kept visible in compact when bot is Nimbus) */}
        <button
          type="button"
          onClick={onOpenMascot}
          title="Customize mascot"
          aria-label="Customize mascot"
          className="app-no-drag nimbus-density-transition inline-flex shrink-0 items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[12px] font-medium tracking-tight text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
        >
          <span className="nimbus-mascot-idle inline-flex h-[var(--d-icon)] w-[var(--d-icon)] shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full nimbus-density-transition">
            <CloudMascotAvatar size={18} bare accent={botAccent} look={look} />
          </span>
          <span className={isDefaultNimbus ? undefined : 'nimbus-comfortable-only'}>Nimbus</span>
        </button>

        {!isDefaultNimbus && (
          <>
            <span aria-hidden className="text-fg-faint select-none">/</span>

            {/* Bot name: opens Bots dialog (short name stays visible in compact mode) */}
            <button
              type="button"
              onClick={onOpenBots}
              title={`Open Bots (${botName})`}
              aria-label={`Open Bots (current: ${botName})`}
              className="app-no-drag nimbus-density-transition inline-flex shrink-0 items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[12px] font-normal text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              <span className="nimbus-mascot-idle inline-flex h-[var(--d-icon)] w-[var(--d-icon)] shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full nimbus-density-transition">
                <CloudMascotAvatar size={18} bare accent={botAccent} look={look} />
              </span>
              <span className="max-w-[140px] truncate">{botName}</span>
            </button>
          </>
        )}

        {chatTitle && (
          <>
            <span aria-hidden className="text-fg-faint select-none">/</span>
            <span className="max-w-[40vw] truncate text-[12px] text-fg-muted nimbus-density-transition">{chatTitle}</span>
          </>
        )}
      </div>
    </header>
  );
};
