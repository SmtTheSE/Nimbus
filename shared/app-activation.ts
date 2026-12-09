/**
 * What Nimbus does when macOS makes it the active app (⌘-Tab, the Dock, Spotlight, a click).
 *
 * The floating cloud's window is on every desktop. So when Studio is full screen in its own Space and you
 * ⌘-Tab to Nimbus, macOS sees that Nimbus already has a window on the current desktop (the cloud) and does
 * not switch to Studio's Space: Nimbus became active with nothing in front, and ⌘-Tab seemed broken.
 * Bringing Studio forward makes macOS switch to its Space, as with any other app.
 */
export type StudioState = 'none' | 'hidden' | 'minimized' | 'shown';

export interface ActivationFacts {
  studio: StudioState;
  /** Studio is already the focused window: nothing to do. */
  studioFocused: boolean;
  /** The user clicked the cloud or called up its prompt: the cloud keeps the focus. */
  cloudUsed: boolean;
  /** The pointer is on the cloud or its open prompt (the user is using it): leave the focus there. */
  cloudUnderPointer: boolean;
}

export type ActivationAction = 'nothing' | 'open-studio' | 'focus-studio';

export function activationAction(f: ActivationFacts): ActivationAction {
  if (f.cloudUsed || f.cloudUnderPointer) return 'nothing';
  if (f.studio !== 'shown') return 'open-studio';
  return f.studioFocused ? 'nothing' : 'focus-studio';
}
