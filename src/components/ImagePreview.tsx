import React, { useEffect, useState } from 'react';

/**
 * A picture a bot made or saved (a chart, a screenshot, a generated image), shown in the answer
 * itself instead of only its file name. The main process reads the file and checks it is a real
 * image in your home or temp folder; anything else falls back to the plain file card.
 * Click it to show the file in its folder.
 */
export const ImagePreview: React.FC<{ path: string; name: string; onOpen?: () => void; fallback: React.ReactNode }> = ({
  path,
  name,
  onOpen,
  fallback,
}) => {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = window.nimbus?.imagePreview;
    if (!load) {
      setSrc(null);
      return;
    }
    load(path)
      .then((url) => live && setSrc(typeof url === 'string' && url.startsWith('data:image/') ? url : null))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [path]);

  if (src === null) return <>{fallback}</>;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={path}
      className="group block max-w-[420px] rounded-2xl border-[0.8px] border-hairline bg-raised overflow-hidden text-left transition hover:border-fg-muted/40"
    >
      {src ? (
        <img src={src} alt={name} className="block max-h-[320px] w-auto max-w-full object-contain bg-subtle" onError={() => setSrc(null)} />
      ) : (
        <div className="w-[240px] h-[140px] bg-subtle animate-pulse" />
      )}
      <div className="px-3 py-1.5 text-[11px] text-fg-muted truncate group-hover:text-fg">{name}</div>
    </button>
  );
};
