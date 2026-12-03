/**
 * Dictation uses the operating system's own: macOS Edit > Start Dictation (on-device where the Mac
 * supports it), Windows Voice Typing (Win+H). Nimbus records no audio and sends nothing anywhere.
 * Only macOS lets an app start it for its own text field; Windows has no such call, so we say the key.
 */
export type DictationPlan = { kind: 'os' } | { kind: 'hint'; text: string };

export function dictationPlan(platform: NodeJS.Platform | string): DictationPlan {
  if (platform === 'darwin') return { kind: 'os' };
  if (platform === 'win32') return { kind: 'hint', text: 'Press Windows + H to dictate into the message box.' };
  return { kind: 'hint', text: "Use your system's dictation or voice typing to fill the message box." };
}
