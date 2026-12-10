/**
 * Guaranteed plain-language clean-up filter applied to every assistant reply
 * (final, landed, and streamed) before it is stored or shown.
 *
 * Code blocks, inline code, and URLs are preserved untouched.
 */

import { stripNextSteps } from './next-steps.ts';
import { stripPluginCards } from './plugin-auth.ts';
import { stripFileTags } from './output-files.ts';
import { stripSignIn } from './sign-in.ts';
import { stripCuteOpener } from './voice.ts';

const FENCED_CODE_RE = /```[\s\S]*?```/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const URL_RE = /(?:https?|nimbus):\/\/[^\s<>)\]"']+/gi;

const LEFTOVER_DROP_LINE_RE =
  /^\s*(?:next\s+action(?:\s*\([^)]*\))?\s*:.*|tl;?dr\s*:?\s*)$/i;
const TLDR_PREFIX_RE = /^\s*tl;?dr\s*:\s*/i;

function protect(
  input: string,
  pattern: RegExp,
  slots: string[],
): string {
  return input.replace(pattern, (match) => {
    const idx = slots.length;
    slots.push(match);
    return `\uE000SLOT${idx}\uE001`;
  });
}

function restore(input: string, slots: string[]): string {
  // Restore in reverse order so nested placeholders (e.g. URL inside code block) unwind cleanly.
  let out = input;
  for (let i = slots.length - 1; i >= 0; i -= 1) {
    out = out.split(`\uE000SLOT${i}\uE001`).join(slots[i]);
  }
  return out;
}

export function plainReply(text: string): string {
  if (!text) return '';
  // No sound-word openers ("Woopie.", "Yayyyyyy!"): the reply starts with the answer
  text = stripCuteOpener(text);
  // Suggested next steps are shown as buttons, never as text (shared/next-steps.ts)
  text = stripNextSteps(text);
  // A sign-in request is shown as a card (shared/sign-in.ts)
  text = stripSignIn(text);
  // Files the bot made are shown under the reply (shared/output-files.ts)
  text = stripFileTags(text);
  // Antigravity's connector cards are shown as Nimbus cards (shared/plugin-auth.ts)
  text = stripPluginCards(text);
  const slots: string[] = [];

  // Protect code blocks, inline code, and URLs first so their symbols stay intact.
  let out = protect(text, FENCED_CODE_RE, slots);
  out = protect(out, INLINE_CODE_RE, slots);
  out = protect(out, URL_RE, slots);

  // 1. Escapes: turn literal \r\n, \n, \t, \", \' into real characters, then drop stray backslashes.
  out = out
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\/g, '');

  // 2. Process line by line: drop leftover headers, strip heading `#`, normalize bullet lists.
  const lines = out.split(/\r?\n/);
  const cleanedLines: string[] = [];
  for (let line of lines) {
    if (LEFTOVER_DROP_LINE_RE.test(line)) continue;
    line = line.replace(TLDR_PREFIX_RE, '');

    // Remove markdown heading markers (`# `, `## `, etc.) while keeping the heading words.
    line = line.replace(/^\s{0,3}#{1,6}\s+/, '');

    // Convert markdown bullet lists (`- item`, `* item`, `+ item`) to `• item`.
    line = line.replace(/^(\s*)[-*+]\s+/, '$1• ');

    cleanedLines.push(line);
  }
  out = cleanedLines.join('\n');

  // 3. Remove markdown bold/italic markers while keeping the words.
  // Run iteratively to handle nested emphasis like ***word*** or **_word_**.
  for (let i = 0; i < 3; i += 1) {
    out = out
      .replace(/\*\*\*([^*\n]+?)\*\*\*/g, '$1')
      .replace(/___([^_\n]+?)___/g, '$1')
      .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
      .replace(/__([^_\n]+?)__/g, '$1')
      .replace(/(^|[^\w*])\*([^*\n]+?)\*(?!\w)/g, '$1$2')
      .replace(/(^|[^\w_])_([^_\n]+?)_(?!\w)/g, '$1$2');
  }
  // Remove any leftover unclosed bold/italic markers (e.g. during streaming).
  out = out.replace(/\*\*/g, '').replace(/__/g, '');

  // 4. Dashes: em dash (—), en dash (–), and spaced hyphen (` - `) used as a dash.
  // At end of a line, turn into a full stop; otherwise turn into ", ".
  out = out
    .replace(/\s*[—–]\s*$/gm, '.')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/([^\n\s])\s+-\s+(?=\S)/g, '$1, ');

  // Clean up accidental double punctuation introduced by dash conversion (e.g. "., " or ",, ").
  out = out
    .replace(/([.!?]),\s+/g, '$1 ')
    .replace(/,\s*,+/g, ',')
    .replace(/\.\.+(?!\.)/g, '.');

  // 5. Trim trailing spaces per line and collapse 3+ newlines into a single blank line.
  out = out
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return restore(out, slots);
}
