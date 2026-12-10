/**
 * Puts text on the clipboard. Inside the app this goes through the main process: Nimbus's windows are
 * granted no browser permissions, so `navigator.clipboard` is always refused there.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (window.nimbus?.copyText) return await window.nimbus.copyText(text);
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
