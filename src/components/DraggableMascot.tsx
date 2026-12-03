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
   * 'free': stays wherever dropped inside optional bounds (with double-click reset).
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

/** Read current visual translate(x, y) from computed transform matrix so mid-spring re-grabs never jump. */
function readVisualTranslate(el: HTMLElement, fallback: { x: number; y: number }): { x: number; y: number } {
  try {
    const raw = window.getComputedStyle(el).transform;
    if (!raw || raw === 'none') return { x: 0, y: 0 };
    const m = new DOMMatrixReadOnly(raw);
    if (Number.isFinite(m.m41) && Number.isFinite(m.m42)) {
      return { x: m.m41, y: m.m42 };
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

/**
 * Zero-rerender 120fps pointer drag wrapper:
 * drives transform directly on the DOM node inside requestAnimationFrame so React never
 * re-renders complex child SVGs on pointermove. Only commits final state on grab/drop.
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
  onDragEnd,
  onTap,
  doubleClickReset = true,
  disabled = false,
}) => {
  const elRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const posRef = useRef<{ x: number; y: number }>(initialOffset ?? { x: 0, y: 0 });
  const dragRef = useRef({
    active: false,
    moved: false,
    suppressClick: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    latestClientX: 0,
    latestClientY: 0,
    prevFrameX: 0,
    tilt: 0,
    rafId: null as number | null,
    minX: -Infinity,
    maxX: Infinity,
    minY: -Infinity,
    maxY: Infinity,
  });

  const applyTransform = (x: number, y: number, scale: number, tiltDeg: number, animate: boolean) => {
    const el = elRef.current;
    if (!el) return;
    el.style.transition = animate
      ? 'transform 460ms cubic-bezier(0.34, 1.48, 0.64, 1)'
      : 'none';
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale}) rotate(${tiltDeg.toFixed(2)}deg)`;
  };

  useEffect(() => {
    const p = posRef.current;
    applyTransform(p.x, p.y, 1, 0, false);
    return () => {
      if (dragRef.current.rafId !== null) {
        cancelAnimationFrame(dragRef.current.rafId);
        dragRef.current.rafId = null;
      }
    };
  }, []);

  useEffect(() => {
    if (resetKey === undefined) return;
    posRef.current = { x: 0, y: 0 };
    applyTransform(0, 0, 1, 0, true);
  }, [resetKey]);

  const computeBounds = (visualOffset: { x: number; y: number }) => {
    const el = elRef.current;
    const box = boundsRef?.current;
    if (!el || !box) {
      return { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };
    }
    const er = el.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const pad = 8;
    const baseLeft = er.left - visualOffset.x;
    const baseTop = er.top - visualOffset.y;
    const minX = Math.round(br.left + pad - baseLeft);
    const maxX = Math.round(br.right - pad - (baseLeft + er.width));
    const minY = Math.round(br.top + pad - baseTop);
    const maxY = Math.round(br.bottom - pad - (baseTop + er.height));
    return {
      minX: Math.min(minX, maxX),
      maxX: Math.max(minX, maxX),
      minY: Math.min(minY, maxY),
      maxY: Math.max(minY, maxY),
    };
  };

  const stopRaf = () => {
    if (dragRef.current.rafId !== null) {
      cancelAnimationFrame(dragRef.current.rafId);
      dragRef.current.rafId = null;
    }
  };

  const stepFrame = () => {
    const s = dragRef.current;
    if (!s.active) {
      s.rafId = null;
      return;
    }
    if (s.moved) {
      const dx = s.latestClientX - s.startClientX;
      const dy = s.latestClientY - s.startClientY;
      const frameVx = s.latestClientX - s.prevFrameX;
      s.prevFrameX = s.latestClientX;
      const targetTilt = clamp(frameVx * 0.55, -12, 12);
      s.tilt = s.tilt * 0.65 + targetTilt * 0.35;

      let nextX = s.originX + dx;
      let nextY = s.originY + dy;
      if (mode === 'spring-back') {
        nextX = rubberBand(nextX, maxRadius);
        nextY = rubberBand(nextY, maxRadius);
      } else if (Number.isFinite(s.minX) && Number.isFinite(s.maxX)) {
        nextX = clamp(nextX, s.minX, s.maxX);
        nextY = clamp(nextY, s.minY, s.maxY);
      }
      posRef.current = { x: nextX, y: nextY };
      applyTransform(nextX, nextY, 1.06, s.tilt, false);
    }
    s.rafId = requestAnimationFrame(stepFrame);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0 || !elRef.current) return;
    stopRaf();
    // Snapshot the actual live visual position (in case grabbed mid-spring-back) and lock transition off
    const liveVisual = readVisualTranslate(elRef.current, posRef.current);
    posRef.current = liveVisual;
    const b = mode === 'free' ? computeBounds(liveVisual) : { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };

    const s = dragRef.current;
    s.active = true;
    s.moved = false;
    s.suppressClick = false;
    s.pointerId = e.pointerId;
    s.startClientX = e.clientX;
    s.startClientY = e.clientY;
    s.latestClientX = e.clientX;
    s.latestClientY = e.clientY;
    s.prevFrameX = e.clientX;
    s.originX = liveVisual.x;
    s.originY = liveVisual.y;
    s.tilt = 0;
    s.minX = b.minX;
    s.maxX = b.maxX;
    s.minY = b.minY;
    s.maxY = b.maxY;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    s.rafId = requestAnimationFrame(stepFrame);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = dragRef.current;
    if (!s.active) return;
    s.latestClientX = e.clientX;
    s.latestClientY = e.clientY;
    if (!s.moved && Math.hypot(e.clientX - s.startClientX, e.clientY - s.startClientY) > 4) {
      s.moved = true;
      s.suppressClick = true;
      s.prevFrameX = e.clientX;
      setDragging(true);
      onDragStart?.();
    }
  };

  const finish = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const s = dragRef.current;
    if (!s.active) return;
    s.active = false;
    stopRaf();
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

    if (wasMoved) {
      const info: DragReleaseInfo = {
        dx,
        dy,
        distance: Math.round(Math.hypot(dx, dy)),
        x: Math.round(posRef.current.x),
        y: Math.round(posRef.current.y),
      };
      if (mode === 'spring-back') {
        posRef.current = { x: 0, y: 0 };
        applyTransform(0, 0, 1, 0, true);
      } else {
        applyTransform(posRef.current.x, posRef.current.y, 1, 0, true);
      }
      if (!cancelled) onDragEnd?.(info);
    } else {
      // Snap cleanly back to rest scale/position if grabbed mid-spring without dragging
      if (mode === 'spring-back') {
        posRef.current = { x: 0, y: 0 };
        applyTransform(0, 0, 1, 0, true);
      }
      if (!cancelled) onTap?.();
    }
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.suppressClick) {
      e.stopPropagation();
      e.preventDefault();
      dragRef.current.suppressClick = false;
    }
  };

  const handleDoubleClick = () => {
    if (mode === 'free' && doubleClickReset) {
      posRef.current = { x: 0, y: 0 };
      applyTransform(0, 0, 1, 0, true);
    }
  };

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
        touchAction: 'none',
        willChange: dragging ? 'transform' : undefined,
        zIndex: dragging ? 40 : undefined,
      }}
      className={`select-none ${disabled ? '' : dragging ? 'cursor-grabbing' : 'cursor-grab'} ${className}`}
    >
      {children}
    </div>
  );
};
