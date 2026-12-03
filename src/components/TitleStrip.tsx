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

  return (
    <header
      aria-label="Window title bar"
      style={{
        height: 'env(titlebar-area-height, 44px)',
        paddingLeft: isMac ? '78px' : '8px',
        paddingRight: isMac
          ? '12px'
          : 'max(140px, calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw)))',
      }}
      className="app-drag shrink-0 flex items-center bg-canvas text-fg select-none"
    >
      <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
        {/* Nimbus mark: 20px mascot + "Nimbus" (opens active bot's mascot popover) */}
        <button
          type="button"
          onClick={onOpenMascot}
          title="Customize mascot"
          aria-label="Customize mascot"
          className="app-no-drag inline-flex shrink-0 items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[13px] font-medium tracking-tight text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
        >
          <CloudMascotAvatar size={20} bare accent={botAccent} look={look} />
          <span>Nimbus</span>
        </button>

        <span aria-hidden className="text-fg-muted select-none">/</span>

        {/* Bot name: opens Bots dialog */}
        <button
          type="button"
          onClick={onOpenBots}
          title="Open Bots"
          aria-label={`Open Bots (current: ${botName})`}
          className="app-no-drag shrink-0 rounded-full px-1.5 py-0.5 text-[13px] font-normal text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
        >
          {botName}
        </button>

        {chatTitle && (
          <>
            <span aria-hidden className="text-fg-muted select-none">/</span>
            <span className="max-w-[40vw] truncate text-[13px] text-fg">{chatTitle}</span>
          </>
        )}
      </div>
    </header>
  );
};
