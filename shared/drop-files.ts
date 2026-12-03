/** Attachments for files the user dropped or picked (shared by Studio and the floating bot). */
export interface FileAttachment {
  name: string;
  path?: string;
  size?: number;
  ext?: string;
}
interface FileLike {
  name: string;
  size: number;
}

/**
 * Electron 32 removed `File.path`, so the real path comes from the preload
 * (`webUtils.getPathForFile`, passed in as `pathOf`); without it the bot would get names only.
 */
export function attachmentsFrom(files: ArrayLike<FileLike> | null | undefined, pathOf: (f: never) => string): FileAttachment[] {
  if (!files) return [];
  return Array.from(files as ArrayLike<FileLike>).map((f) => {
    let path: string | undefined;
    try {
      path = pathOf(f as never) || undefined;
    } catch {
      path = undefined; // not a file on disk (pasted image)
    }
    return { name: f.name, path, size: f.size, ext: f.name.split('.').pop()?.toLowerCase() || '' };
  });
}

/** The line that tells the bot where the attached files are. */
export const attachedFilesLine = (files: FileAttachment[]): string =>
  files.length ? `[Attached files: ${files.map((f) => f.path || f.name).join(', ')}]\n` : '';
