/**
 * What Nimbus does when macOS makes it the active app (⌘-Tab, the Dock, Spotlight, a click).
 *
 * The floating cloud's window is on every desktop. So when Studio is full screen in its own Space and you
 * ⌘-Tab to Nimbus, macOS sees that Nimbus already has a window on the current desktop (the cloud) and does
 * not switch to Studio's Space: Nimbus became active with nothing in front, and ⌘-Tab seemed broken.
 * Bringing Studio forward makes macOS switch to its Space, as with any other app.
 *
 * Studio may already count as "focused" then: macOS keeps it as Nimbus's key window even while its Space is
 * not on screen. So a shown Studio is always brought forward, never skipped as already in front (that skip
 * is why ⌘-Tab back to a full-screen Nimbus still landed on nothing in 1.7.11). Bringing forward a Studio
 * that really is in front changes nothing.
 */
export type StudioState = 'none' | 'hidden' | 'minimized' | 'shown';

export interface ActivationFacts {
  studio: StudioState;
  /** The user clicked the cloud or called up its prompt: the cloud keeps the focus. */
  cloudUsed: boolean;
  /** The pointer is on the cloud or its open prompt (the user is using it): leave the focus there. */
  cloudUnderPointer: boolean;
}

export type ActivationAction = 'nothing' | 'open-studio' | 'focus-studio';

export function activationAction(f: ActivationFacts): ActivationAction {
  if (f.cloudUsed || f.cloudUnderPointer) return 'nothing';
  return f.studio === 'shown' ? 'focus-studio' : 'open-studio';
}
