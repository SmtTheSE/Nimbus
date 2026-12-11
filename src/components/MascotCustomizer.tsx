import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import type { MascotMood, Project } from '../types';
import { BotMascot } from './BotAvatar';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { MASCOT_SHAPES, type MascotShapeId } from '../mascot/shapes';
import {
  MASCOT_COLORS,
  MASCOT_NAME_MAX,
  resetMascotLook,
  setMascotLook,
  useMascotLook,
} from '../mascot/looks';

type BotRef = Pick<Project, 'id' | 'name'>;

interface Props {
  /** Bot to edit first. Defaults to the active bot. */
  botId?: string;
  /** Bots to choose between. If omitted, they are read from the Nimbus bridge. */
  bots?: BotRef[];
  /** Whether to show the bot switcher pills at the top. Defaults to true. */
  showBotPicker?: boolean;
  /** 'popover' = narrow card for rail pencil; 'wide' = two-column layout for Bots -> Mascot tab. */
  layout?: 'popover' | 'wide';
  /** Shows a close button when given (popover use). */
  onClose?: () => void;
  className?: string;
}

const SHOW_GENERATE_TAB = false;

const PREVIEW_MOODS: MascotMood[] = ['idle', 'listening', 'thinking', 'orchestrating', 'speaking', 'success', 'approval', 'error'];
const MAX_UPLOAD = 512 * 1024;

type Tab = 'bot' | 'generate' | 'upload';

/** Reads bots + active bot from the bridge when the host doesn't pass them. */
function useBridgeBots(skip: boolean) {
  const [bots, setBots] = useState<BotRef[]>([]);
  const [activeId, setActiveId] = useState<string | undefined>();
  useEffect(() => {
    const api = window.nimbus;
    if (skip || !api) return;
    let alive = true;
    api
      .getBootstrap()
      .then((d) => {
        if (!alive) return;
        setBots(d.state.projects.map((p) => ({ id: p.id, name: p.name })));
        setActiveId(d.state.activeProjectId);
      })
      .catch(() => {});
    const off = api.onStateUpdate((s) => {
      setBots(s.projects.map((p) => ({ id: p.id, name: p.name })));
      setActiveId(s.activeProjectId);
    });
    return () => {
      alive = false;
      off();
    };
  }, [skip]);
  return { bots, activeId };
}

/** Centre-crops an image file to a 256px circle and returns a PNG data URL. */
function cropToCircle(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const S = 256;
      const canvas = document.createElement('canvas');
      canvas.width = S;
      canvas.height = S;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('no canvas'));
      const w = img.naturalWidth || S;
      const h = img.naturalHeight || S;
      const side = Math.min(w, h);
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, S, S);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    img.src = url;
  });
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      setReduced(mq.matches);
      const on = () => setReduced(mq.matches);
      mq.addEventListener('change', on);
      return () => mq.removeEventListener('change', on);
    } catch {
      return undefined;
    }
  }, []);
  return reduced;
}

/**
 * Mascot look editor:
 * - 'popover': compact rounded card for the rail pencil button.
 * - 'wide': two-column layout (40/60) for the Bots -> Mascot dialog tab, no inner frame/scroll.
 */
export const MascotCustomizer: React.FC<Props> = ({
  botId,
  bots: botsProp,
  showBotPicker = true,
  layout = 'popover',
  onClose,
  className = '',
}) => {
  const isWide = layout === 'wide';
  const cols = isWide ? 6 : 5;
  const bridge = useBridgeBots(Boolean(botsProp));
  const bots = botsProp ?? bridge.bots;
  const [pickedBot, setPickedBot] = useState<string | undefined>(botId);
  const currentBotId = pickedBot ?? botId ?? bridge.activeId ?? bots[0]?.id;
  const bot = bots.find((b) => b.id === currentBotId);
  const botName = bot?.name || 'Nimbus';

  const look = useMascotLook(currentBotId);
  const shape: MascotShapeId = look?.shape ?? 'classic';
  const color = look?.color;

  const [tab, setTab] = useState<Tab>('bot');
  const [nameDraft, setNameDraft] = useState(look?.name ?? '');
  const [uploadError, setUploadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const colorInputRef = useRef<HTMLInputElement>(null);
  const shapeRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => setNameDraft(look?.name ?? ''), [currentBotId]);
  useEffect(() => {
    const saved = look?.name ?? '';
    setNameDraft((cur) => (cur.trim() === saved ? cur : saved));
  }, [look?.name]);

  // Preview cycles through moods (held on idle when reduced motion is on, or paused when user picks a mood chip).
  const reduced = usePrefersReducedMotion();
  const [moodIdx, setMoodIdx] = useState(0);
  const [cycling, setCycling] = useState(!isWide);

  useEffect(() => {
    if (reduced || !cycling) return;
    const t = window.setInterval(() => setMoodIdx((i) => (i + 1) % PREVIEW_MOODS.length), 1800);
    return () => window.clearInterval(t);
  }, [reduced, cycling]);

  const previewMood: MascotMood = PREVIEW_MOODS[reduced ? 0 : moodIdx];

  const save = (patch: Parameters<typeof setMascotLook>[1]) => {
    if (!currentBotId) return;
    const ok = setMascotLook(currentBotId, patch);
    setSaveError(ok ? '' : "Couldn't save the look (storage is full). Try a smaller image.");
  };

  const commitName = () => {
    const v = nameDraft.trim().slice(0, MASCOT_NAME_MAX);
    if ((look?.name ?? '') !== v) save({ name: v || undefined });
  };

  const shapeIdx = Math.max(0, MASCOT_SHAPES.findIndex((s) => s.id === shape));
  const onShapeKey = (e: React.KeyboardEvent, i: number) => {
    const n = MASCOT_SHAPES.length;
    let next = i;
    if (e.key === 'ArrowRight') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft') next = (i - 1 + n) % n;
    else if (e.key === 'ArrowDown') next = Math.min(n - 1, i + cols);
    else if (e.key === 'ArrowUp') next = Math.max(0, i - cols);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else return;
    e.preventDefault();
    save({ shape: MASCOT_SHAPES[next].id, imageDataUrl: undefined });
    shapeRefs.current[next]?.focus();
  };

  const colorIdx = MASCOT_COLORS.findIndex((c) => c.hex.toLowerCase() === color?.toLowerCase());
  const isCustomColor = Boolean(color) && colorIdx < 0;
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const onSwatchKey = (e: React.KeyboardEvent, i: number) => {
    const n = MASCOT_COLORS.length;
    let next = i;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    else return;
    e.preventDefault();
    save({ color: MASCOT_COLORS[next].hex });
    swatchRefs.current[next]?.focus();
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'bot', label: 'Bot' },
    ...(SHOW_GENERATE_TAB ? [{ id: 'generate' as const, label: 'Generate' }] : []),
    { id: 'upload', label: 'Upload' },
  ];
  const hasCustomLook = Boolean(look && (look.shape !== 'classic' || look.color || look.imageDataUrl));
  const resetLookOnly = () => {
    if (!currentBotId) return;
    if (look?.name) {
      save({ shape: 'classic', color: undefined, imageDataUrl: undefined });
    } else {
      resetMascotLook(currentBotId);
    }
  };

  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    let next = i;
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else return;
    e.preventDefault();
    setTab(tabs[next].id);
    tabRefs.current[next]?.focus();
  };

  const onFile = async (file: File | undefined) => {
    setUploadError('');
    if (!file) return;
    if (!/^image\/(png|jpeg|svg\+xml)$/.test(file.type)) {
      setUploadError('Use a PNG, JPG or SVG image.');
      return;
    }
    if (file.size > MAX_UPLOAD) {
      setUploadError(`That image is ${(file.size / 1024).toFixed(0)} KB. The limit is 512 KB.`);
      return;
    }
    try {
      save({ imageDataUrl: await cropToCircle(file) });
    } catch {
      setUploadError("That image couldn't be read. Try another file.");
    }
  };

  const uid = useMemo(() => Math.random().toString(36).slice(2, 8), []);

  const nameField = (
    <div className="w-full">
      <div className="flex w-full items-center gap-1.5">
        <label htmlFor={`mascot-name-${uid}`} className="sr-only">
          Mascot name
        </label>
        <input
          id={`mascot-name-${uid}`}
          value={nameDraft}
          maxLength={MASCOT_NAME_MAX}
          placeholder={botName}
          onChange={(e) => {
            const raw = e.target.value;
            setNameDraft(raw);
            const v = raw.trim().slice(0, MASCOT_NAME_MAX);
            if ((look?.name ?? '') !== v) save({ name: v || undefined });
          }}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          className="h-9 flex-1 min-w-0 rounded-full border-[0.8px] border-hairline bg-input px-3.5 text-center text-[14px] font-medium text-fg placeholder:font-normal placeholder:text-fg-faint focus:outline-none focus:border-accent"
        />
        <button
          type="button"
          onClick={() => {
            setNameDraft('');
            save({ name: undefined });
          }}
          disabled={!look?.name && !nameDraft}
          aria-label="Use bot name"
          title="Use bot name"
          className="w-9 h-9 shrink-0 rounded-full inline-flex items-center justify-center text-fg-muted hover:text-fg hover:bg-hover disabled:opacity-40 disabled:pointer-events-none transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
        >
          <RotateCcw className="w-4 h-4 stroke-[1.75]" />
        </button>
      </div>
    </div>
  );

  const tabBar = (
    <div className={`flex items-center justify-between ${isWide ? '' : 'border-y-[0.8px] border-hairline px-2 py-1.5'}`}>
      <div role="tablist" aria-label="Mascot source" className="flex items-center gap-0.5">
        {tabs.map((t, i) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`mascot-tab-${t.id}-${uid}`}
              aria-selected={on}
              aria-controls={`mascot-panel-${t.id}-${uid}`}
              tabIndex={on ? 0 : -1}
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={`h-8 rounded-full px-3 text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                on ? 'bg-hover text-fg' : 'text-fg-muted hover:text-fg hover:bg-hover'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={resetLookOnly}
        disabled={!hasCustomLook}
        className="h-8 rounded-full px-3 text-[13px] font-medium text-fg-muted hover:text-fg hover:bg-hover disabled:opacity-40 disabled:pointer-events-none transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        Reset look
      </button>
    </div>
  );

  const tabPanels = (
    <div
      role="tabpanel"
      id={`mascot-panel-${tab}-${uid}`}
      aria-labelledby={`mascot-tab-${tab}-${uid}`}
      className={isWide ? 'pt-4 space-y-5' : 'px-3 pt-3 pb-4'}
    >
      {tab === 'bot' && (
        <>
          <div className={isWide ? 'space-y-2' : undefined}>
            {isWide && <div className="text-[13px] text-fg-muted">Shape</div>}
            <div
              role="radiogroup"
              aria-label="Shape"
              className={isWide ? 'grid grid-cols-6 gap-2' : 'grid grid-cols-5 gap-1.5'}
            >
              {MASCOT_SHAPES.map((s, i) => {
                const on = s.id === shape && !look?.imageDataUrl;
                const tileAvatarSize = isWide ? (s.id === 'puff' ? 50 : 44) : (s.id === 'puff' ? 46 : 40);
                return (
                  <button
                    key={s.id}
                    ref={(el) => {
                      shapeRefs.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={s.label}
                    title={s.label}
                    tabIndex={i === shapeIdx ? 0 : -1}
                    onClick={() => save({ shape: s.id, imageDataUrl: undefined })}
                    onKeyDown={(e) => onShapeKey(e, i)}
                    className={`${isWide ? 'h-16' : 'aspect-square'} rounded-2xl inline-flex items-center justify-center transition hover:bg-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                      on ? 'ring-[1.5px] ring-fg-muted bg-subtle' : isWide ? 'bg-raised/60' : ''
                    }`}
                  >
                    <CloudMascotAvatar
                      size={tileAvatarSize}
                      bare
                      look={{ shape: s.id, color: color ?? (s.id === 'classic' ? undefined : '#3186FF') }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className={isWide ? 'space-y-2' : 'mt-4'}>
            {isWide && <div className="text-[13px] text-fg-muted">Colour</div>}
            <div
              role="radiogroup"
              aria-label="Colour"
              className={isWide ? 'flex flex-wrap items-center gap-2' : 'grid grid-cols-7 gap-2 justify-items-center'}
            >
              {MASCOT_COLORS.map((c, i) => {
                const on = i === colorIdx;
                return (
                  <button
                    key={c.hex}
                    ref={(el) => {
                      swatchRefs.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={c.label}
                    title={c.label}
                    tabIndex={on || (colorIdx < 0 && i === 0) ? 0 : -1}
                    onClick={() => save({ color: c.hex })}
                    onKeyDown={(e) => onSwatchKey(e, i)}
                    className={`w-8 h-8 rounded-full border-[0.8px] border-fg-faint/60 transition active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface cursor-pointer ${
                      on ? 'ring-2 ring-fg ring-offset-2 ring-offset-surface' : 'hover:scale-110'
                    }`}
                    style={{ background: c.hex }}
                  />
                );
              })}
              <button
                type="button"
                onClick={() => colorInputRef.current?.click()}
                aria-label="Custom colour"
                title="Custom colour"
                className={`relative ${isWide ? 'h-8 px-2.5 gap-1' : 'w-8 h-8'} rounded-full inline-flex items-center justify-center border-[0.8px] border-dashed border-fg-faint text-xs font-medium text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                  isCustomColor ? 'ring-2 ring-fg ring-offset-2 ring-offset-surface border-transparent text-on-accent' : ''
                }`}
                style={isCustomColor ? { background: color } : undefined}
              >
                {!isCustomColor && <Plus className="w-3.5 h-3.5 stroke-[1.75]" />}
                {isWide && <span>custom</span>}
                <input
                  ref={colorInputRef}
                  type="color"
                  tabIndex={-1}
                  aria-hidden
                  value={color ?? '#3186ff'}
                  onChange={(e) => save({ color: e.target.value })}
                  className="absolute inset-0 opacity-0 pointer-events-none"
                />
              </button>
            </div>
            {shape === 'classic' && !color && (
              <p className={`mt-2 text-[12px] text-fg-faint ${isWide ? '' : 'text-center'}`}>
                Pick a colour to tint the classic cloud.
              </p>
            )}
          </div>
        </>
      )}

      {tab === 'generate' && (
        <div className="flex flex-col items-center gap-2 py-6 text-center" aria-disabled="true">
          <div className="w-10 h-10 rounded-full bg-subtle inline-flex items-center justify-center text-fg-faint">
            <Sparkles className="w-5 h-5 stroke-[1.75]" />
          </div>
          <div className="text-[14px] font-medium text-fg-muted">Coming soon</div>
          <p className="text-[12.5px] text-fg-faint max-w-[220px]">Describe a mascot and Nimbus will draw it for you.</p>
          <button type="button" disabled className="mt-1 h-8 rounded-full px-3 text-[13px] font-medium bg-subtle text-fg-faint cursor-not-allowed">
            Generate
          </button>
        </div>
      )}

      {tab === 'upload' && (
        <div className="flex flex-col items-center gap-3">
          {isWide && look?.imageDataUrl && (
            <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-raised p-3 w-full">
              <img
                src={look.imageDataUrl}
                alt="Uploaded mascot crop preview"
                className="h-16 w-16 rounded-full border border-hairline object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-fg">Current uploaded image</div>
                <div className="text-xs text-fg-muted">Cropped to a 256px circle and synced live.</div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void onFile(e.dataTransfer.files?.[0]);
            }}
            className="w-full rounded-2xl border-[0.8px] border-dashed border-fg-faint px-4 py-8 flex flex-col items-center gap-2 text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
          >
            <ImagePlus className="w-6 h-6 stroke-[1.75]" />
            <span className="text-[14px] font-medium">Choose or drop an image</span>
            <span className="text-[12px] text-fg-faint">PNG, JPG or SVG, up to 512 KB. Cropped to a circle.</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {uploadError && (
            <p role="alert" className="text-[12.5px] text-danger-text text-center">
              {uploadError}
            </p>
          )}
          {look?.imageDataUrl && (
            <button
              type="button"
              onClick={() => save({ imageDataUrl: undefined })}
              className="h-8 inline-flex items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              <Trash2 className="w-4 h-4 stroke-[1.75]" />
              Remove image
            </button>
          )}
        </div>
      )}
      {saveError && (
        <p role="alert" className="mt-2 text-[12.5px] text-danger-text text-center">
          {saveError}
        </p>
      )}
    </div>
  );

  // Wide two-column layout for Bots -> Mascot tab (no inner frame, no inner scroll)
  if (isWide) {
    return (
      <div
        className={`grid w-full grid-cols-1 gap-6 items-start min-[700px]:grid-cols-[minmax(200px,1fr)_minmax(0,2fr)] text-fg ${className}`}
        role="group"
        aria-label={`Mascot look for ${botName}`}
      >
        {showBotPicker && bots.length > 1 && (
          <div role="radiogroup" aria-label="Bot" className="col-span-full -mx-2 flex flex-wrap gap-1">
            {bots.map((b) => (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={b.id === currentBotId}
                onClick={() => setPickedBot(b.id)}
                className={`flex w-[84px] flex-col items-center gap-1 rounded-2xl px-1 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${b.id === currentBotId ? 'bg-hover text-fg' : 'text-fg-muted hover:text-fg'}`}
              >
                <BotMascot botId={b.id} size={40} />
                <span className="w-full truncate text-center text-xs">{b.name}</span>
              </button>
            ))}
          </div>
        )}
        {/* Left column (sticky): bot list -> 160px preview + mood chips -> name field */}
        <div className="flex flex-col items-center gap-4 min-[700px]:sticky min-[700px]:top-0">
          <CloudMascotAvatar mood={previewMood} size={160} look={look} decorations={false} />
          {nameField}
        </div>

        {/* Right column: tabs + Shape 6-col grid + Colour wrapping row (or Upload) */}
        <div className="min-w-0">
          {tabBar}
          {tabPanels}
        </div>
      </div>
    );
  }

  // Default compact popover layout (rail pencil button)
  return (
    <div
      className={`w-[340px] max-w-full rounded-[22px] border-[0.8px] border-hairline bg-surface text-fg shadow-[0_12px_40px_rgba(0,0,0,0.18)] ${className}`}
      role="group"
      aria-label={`Mascot look for ${botName}`}
    >
      {/* Preview + name */}
      <div className="relative flex flex-col items-center px-4 pt-4 pb-3">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mascot editor"
            className="absolute right-3 top-3 w-8 h-8 rounded-full inline-flex items-center justify-center text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
          >
            <X className="w-4 h-4 stroke-[1.75]" />
          </button>
        )}

        {showBotPicker && bots.length > 1 && (
          <div role="radiogroup" aria-label="Bot" className="mb-1 flex flex-wrap justify-center gap-1">
            {bots.map((b) => {
              const on = b.id === currentBotId;
              return (
                <button
                  key={b.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPickedBot(b.id)}
                  className={`inline-flex h-8 items-center gap-1 rounded-full px-2 text-[12px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    on ? 'bg-hover text-fg' : 'text-fg-muted hover:text-fg hover:bg-hover'
                  }`}
                >
                  <BotMascot botId={b.id} size={22} /> {b.name}
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => setCycling((c) => !c)}
          aria-label={cycling && !reduced ? 'Pause mood preview' : 'Play mood preview'}
          title={`Preview: ${previewMood}`}
          className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
        >
          <CloudMascotAvatar mood={previewMood} size={112} look={look} decorations={false} />
        </button>
        <div className="text-[12px] text-fg-faint capitalize" aria-live="polite">
          {previewMood}
        </div>

        <div className="mt-2 w-full">{nameField}</div>
      </div>

      {tabBar}
      {tabPanels}
    </div>
  );
};
