import React, { useEffect, useRef, useState } from 'react';

export interface DragReleaseInfo {
  dx: number;
  dy: number;
  distance: number;
  x: number;
  y: number;
}

interface Props {
  children: React.ReactNode;
  /**
   * 'spring-back': glides with velocity tilt while held, then bounces back to its origin on release.
   * 'free': stays wherever dropped inside optional bounds (with gentle inertia + optional double-click reset).
   */
  mode?: 'spring-back' | 'free';
  /** Optional container ref to keep a 'free' draggable element inside its stage bounds. */
  boundsRef?: React.RefObject<HTMLElement | null>;
  /** Maximum travel radius in px for 'spring-back' mode (soft rubber-band resistance beyond this). */
  maxRadius?: number;
  /** Initial free-mode offset. */
  initialOffset?: { x: number; y: number };
  /** External reset key (incrementing springs back to 0,0). */
  resetKey?: number;
  /** Extra classes for the outer draggable wrapper. */
  className?: string;
  /** Accessible label for the interactive bot. */
  ariaLabel?: string;
  /** Called on drag start (after moving past 4px threshold). */
  onDragStart?: () => void;
  /** Called while dragging with live pointer client coords & offset. */
  onDragMove?: (info: { clientX: number; clientY: number; x: number; y: number; dx: number; dy: number }) => void;
  /** Called on drag release (only if pointer moved past 4px threshold). */
  onDragEnd?: (info: DragReleaseInfo) => void;
  /** Called on tap/click (when pointer moved <= 4px). */
  onTap?: () => void;
  /** Double-click resets position in 'free' mode (default true). */
  doubleClickReset?: boolean;
  /** Disable dragging temporarily. */
  disabled?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Soft rubber-band damping past a radius so spring-back drags feel plush, never hard-walled. */
function rubberBand(value: number, limit: number): number {
  const abs = Math.abs(value);
  if (abs <= limit) return value;
  const excess = abs - limit;
  const damped = limit + excess / (1 + excess / Math.max(40, limit * 0.75));
  return Math.sign(value) * damped;
}

/**
 * Reusable silky-smooth pointer drag wrapper with velocity-driven tilt, lift scale,
 * spring settle, and click preservation (<= 4px movement counts as a click).
 */
export const DraggableMascot: React.FC<Props> = ({
  children,
  mode = 'spring-back',
  boundsRef,
  maxRadius = 110,
  initialOffset,
  resetKey,
  className = '',
  ariaLabel,
  onDragStart,
  onDragMove,
  onDragEnd,
  onTap,
  doubleClickReset = true,
  disabled = false,
}) => {
  const elRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => initialOffset ?? { x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [tilt, setTilt] = useState(0);
  const posRef = useRef(pos);
  posRef.current = pos;

  const stateRef = useRef({
    active: false,
    moved: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    lastClientX: 0,
    lastClientY: 0,
    vx: 0,
    tilt: 0,
    minX: -Infinity,
    maxX: Infinity,
    minY: -Infinity,
    maxY: Infinity,
  });

  useEffect(() => {
    if (resetKey === undefined) return;
    setPos({ x: 0, y: 0 });
    setTilt(0);
  }, [resetKey]);

  const computeBounds = () => {
    const el = elRef.current;
    const box = boundsRef?.current;
    if (!el || !box) {
      return { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };
    }
    const er = el.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const pad = 8;
    // Current rect already includes posRef.current; derive base (untranslated) rect
    const baseLeft = er.left - posRef.current.x;
    const baseTop = er.top - posRef.current.y;
    return {
      minX: Math.round(br.left + pad - baseLeft),
      maxX: Math.round(br.right - pad - (baseLeft + er.width)),
      minY: Math.round(br.top + pad - baseTop),
      maxY: Math.round(br.bottom - pad - (baseTop + er.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    const s = stateRef.current;
    const b = mode === 'free' ? computeBounds() : { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };
    s.active = true;
    s.moved = false;
    s.pointerId = e.pointerId;
    s.startClientX = e.clientX;
    s.startClientY = e.clientY;
    s.lastClientX = e.clientX;
    s.lastClientY = e.clientY;
    s.originX = posRef.current.x;
    s.originY = posRef.current.y;
    s.vx = 0;
    s.tilt = 0;
    s.minX = b.minX;
    s.maxX = b.maxX;
    s.minY = b.minY;
    s.maxY = b.maxY;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer event */
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.active) return;
    const dx = e.clientX - s.startClientX;
    const dy = e.clientY - s.startClientY;
    if (!s.moved) {
      if (Math.hypot(dx, dy) <= 4) return;
      s.moved = true;
      setDragging(true);
      onDragStart?.();
    }

    const frameDx = e.clientX - s.lastClientX;
    s.lastClientX = e.clientX;
    s.lastClientY = e.clientY;
    s.vx = s.vx * 0.6 + frameDx * 0.4;
    const targetTilt = clamp(s.vx * 0.85, -16, 16);
    s.tilt = s.tilt * 0.55 + targetTilt * 0.45;
    setTilt(Number(s.tilt.toFixed(2)));

    let nextX = s.originX + dx;
    let nextY = s.originY + dy;
    if (mode === 'spring-back') {
      nextX = rubberBand(nextX, maxRadius);
      nextY = rubberBand(nextY, maxRadius);
    } else if (Number.isFinite(s.minX) && Number.isFinite(s.maxX)) {
      nextX = clamp(nextX, Math.min(s.minX, s.maxX), Math.max(s.minX, s.maxX));
      nextY = clamp(nextY, Math.min(s.minY, s.maxY), Math.max(s.minY, s.maxY));
    }

    const rounded = { x: Math.round(nextX), y: Math.round(nextY) };
    setPos(rounded);
    onDragMove?.({ clientX: e.clientX, clientY: e.clientY, x: rounded.x, y: rounded.y, dx, dy });
  };

  const finish = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const s = stateRef.current;
    if (!s.active) return;
    s.active = false;
    try {
      if (e.currentTarget.hasPointerCapture(s.pointerId)) {
        e.currentTarget.releasePointerCapture(s.pointerId);
      }
    } catch {
      /* ignore */
    }

    const wasMoved = s.moved;
    const dx = e.clientX - s.startClientX;
    const dy = e.clientY - s.startClientY;
    setDragging(false);
    setTilt(0);

    if (wasMoved) {
      const info: DragReleaseInfo = {
        dx,
        dy,
        distance: Math.round(Math.hypot(dx, dy)),
        x: posRef.current.x,
        y: posRef.current.y,
      };
      if (mode === 'spring-back') {
        setPos({ x: 0, y: 0 });
      }
      if (!cancelled) onDragEnd?.(info);
    } else if (!cancelled) {
      onTap?.();
    }
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    // Suppress child button/onClick after a real drag so dragging a bot never triggers click actions.
    if (stateRef.current.moved) {
      e.stopPropagation();
      e.preventDefault();
      stateRef.current.moved = false;
    }
  };

  const handleDoubleClick = () => {
    if (mode === 'free' && doubleClickReset) {
      setPos({ x: 0, y: 0 });
      setTilt(0);
    }
  };

  const transition = dragging
    ? 'filter 140ms ease-out'
    : 'transform 520ms cubic-bezier(0.34, 1.56, 0.64, 1), filter 220ms ease-out';

  return (
    <div
      ref={elRef}
      aria-label={ariaLabel}
      data-draggable-mascot
      data-dragging={dragging ? 'true' : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onClickCapture={handleClickCapture}
      onDoubleClick={handleDoubleClick}
      style={{
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0) scale(${dragging ? 1.07 : 1}) rotate(${tilt}deg)`,
        transition,
        touchAction: 'none',
        zIndex: dragging ? 40 : undefined,
        filter: dragging ? 'drop-shadow(0 16px 24px rgba(15, 23, 42, 0.16))' : undefined,
      }}
      className={`select-none ${disabled ? '' : dragging ? 'cursor-grabbing' : 'cursor-grab'} ${className}`}
    >
      {children}
    </div>
  );
};
