/** Types for write-verify.mjs (read-back checks after a write). */
export interface WriteCheck { ok: boolean; reason?: string; bytes?: number }
export function verifyFileContent(filePath: string, content: string): WriteCheck;
export function verifyClipboard(text: string, read: () => Promise<string> | string): Promise<WriteCheck>;
