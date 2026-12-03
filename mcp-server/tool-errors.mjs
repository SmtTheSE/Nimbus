/**
 * What a tool failure says to the bot. A raw Node error ("ENOENT: no such file or directory, open ...")
 * or a screenful of stderr makes the bot guess; this names what happened and what to do, and keeps the
 * original detail short.
 */
const MAX_DETAIL = 500;

const clip = (s) => {
  const t = String(s).trim().replace(/\s+/g, ' ');
  return t.length > MAX_DETAIL ? `${t.slice(0, MAX_DETAIL)}…` : t;
};

/** @param {any} error @returns {string} */
export function describeToolError(error) {
  const detail = clip(error?.stderr || error?.message || error || 'unknown error');
  const where = error?.path ? ` (${error.path})` : '';
  switch (error?.code) {
    case 'ENOENT':
      return error?.syscall === 'spawn'
        ? `The program ${error.path || 'needed for this tool'} is not installed or not on the PATH. Do not retry; tell the user what is missing.`
        : `That file or folder does not exist${where}. Check the path (list the parent folder first).`;
    case 'EACCES':
    case 'EPERM':
      return `The operating system refused access${where}. On macOS this usually means Nimbus or Antigravity needs Full Disk Access or Accessibility in System Settings > Privacy & Security. Do not try another way around it; tell the user.`;
    case 'ENOTDIR':
      return `A part of that path is a file, not a folder${where}.`;
    case 'EISDIR':
      return `That path is a folder, not a file${where}.`;
    case 'ENOSPC':
      return 'The disk is full.';
    case 'ETIMEDOUT':
      return `The operation timed out. ${detail}`;
    default:
      if (error?.killed && error?.signal === 'SIGTERM') return `The command took too long and was stopped. ${detail}`;
      return detail;
  }
}
