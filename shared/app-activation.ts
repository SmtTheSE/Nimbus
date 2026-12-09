/**
 * What Nimbus does when macOS makes it the active app (⌘-Tab, the Dock, Spotlight, a click).
 *
 * ⌘-Tab back to a full-screen Studio: while the floating cloud's window is pinned to every Space, macOS does
 * not switch to Studio's Space, and no call from the app changes that (bringing Studio forward, even with
 * the cloud hidden, still left the screen where it was). Measured on macOS 27 with a test app, two displays,
 * from a full-screen app and from a normal desktop: what works is to unpin the cloud first, then bring
 * Studio forward a moment later. The cloud is pinned again once Nimbus has been in the background for a
 * second, so it is on every desktop while you work elsewhere, and never inside Studio's full-screen Space
 * (where it would keep ⌘-Tab from leaving).
 *
 * Studio may already count as "focused" then: macOS keeps it as Nimbus's key window even while its Space is
 * not on screen. So a shown Studio is always brought forward, never skipped as already in front.
 */
/** How long after unpinning the cloud Studio is brought forward (macOS must take the unpin first). */
export const UNPIN_SETTLE_MS = 150;
/** How long Nimbus must stay in the background before the cloud is pinned to every desktop again. */
export const REPIN_AFTER_MS = 1200;

export type StudioState = 'none' | 'hidden' | 'minimized' | 'shown';

export interface ActivationFacts {
  studio: StudioState;
  /** The user clicked the cloud or called up its prompt: the cloud keeps the focus. */
  cloudUsed: boolean;
  /** The pointer is on the cloud or its open prompt (the user is using it): leave the focus there. */
  cloudUnderPointer: boolean;
}

export type ActivationAction = 'nothing' | 'open-studio' | 'focus-studio';

/** Unpin the cloud before bringing Studio forward: only for a full-screen Studio, and only once. */
export function shouldUnpinCloud(f: { action: ActivationAction; studioFullScreen: boolean; cloudShown: boolean; cloudUnpinned: boolean }): boolean {
  return f.action === 'focus-studio' && f.studioFullScreen && f.cloudShown && !f.cloudUnpinned;
}

/** Pin the cloud again only when it is unpinned and Nimbus is still in the background. */
export function shouldRepinCloud(f: { cloudUnpinned: boolean; appActive: boolean }): boolean {
  return f.cloudUnpinned && !f.appActive;
}

export function activationAction(f: ActivationFacts): ActivationAction {
  if (f.cloudUsed || f.cloudUnderPointer) return 'nothing';
  return f.studio === 'shown' ? 'focus-studio' : 'open-studio';
}
