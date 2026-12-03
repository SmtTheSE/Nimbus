/**
 * Where the floating cloud is, so the main process can make the window catch a file drag over it.
 * A click-through window (setIgnoreMouseEvents) never sees drags from other apps, and the page cannot
 * know one is coming, so the main process checks the cursor against the cloud's box (which the page
 * reports, because the cloud moves between corners).
 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}

/** True when the screen point is inside the cloud, whose box is relative to the window's top-left. */
export function cursorOverCloud(win: Rect, cloud: Rect | null, cursor: Point): boolean {
  if (!cloud) return false;
  const x = win.x + cloud.x;
  const y = win.y + cloud.y;
  return cursor.x >= x && cursor.x < x + cloud.width && cursor.y >= y && cursor.y < y + cloud.height;
}

/** Click-through only when the page asks for it and the cursor is not over the cloud. */
export const effectiveIgnore = (pageWantsIgnore: boolean, overCloud: boolean): boolean => pageWantsIgnore && !overCloud;

/**
 * Window position that keeps the cloud fully inside the work area, `margin` px in. The window itself may
 * extend past the screen. A position whose cloud is already inside comes back unchanged: the cloud stays
 * exactly where it was dropped, with no snapping to edges.
 */
export function clampCloudWindowPos(pos: Point, cloud: Rect, workArea: Rect, margin: number): Point {
  const minX = workArea.x + margin - cloud.x;
  const maxX = workArea.x + workArea.width - margin - cloud.x - cloud.width;
  const minY = workArea.y + margin - cloud.y;
  const maxY = workArea.y + workArea.height - margin - cloud.y - cloud.height;
  return {
    x: Math.round(Math.min(Math.max(pos.x, minX), Math.max(minX, maxX))),
    y: Math.round(Math.min(Math.max(pos.y, minY), Math.max(minY, maxY))),
  };
}
