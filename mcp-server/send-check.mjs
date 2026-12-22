/**
 * One last look at an email before it leaves: is it finished, and did this same one already go out?
 *
 * It only ever holds a send, once, and says why in words the bot can act on. Sending exactly the same
 * thing again passes to the normal permissions, so an unusual but intended email is never impossible.
 * The text itself is never stored: a sent email is remembered as a fingerprint for half a day.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { shellWords, simpleCommands } from './permissions.mjs';

export const SEND_CHECK_FILE = 'send-checks.json';
export const SEND_CHECK_MS = 12 * 3_600_000;

const FIELDS = { '--to': 'to', '--cc': 'cc', '--bcc': 'bcc', '--subject': 'subject', '--body': 'body', '--body-file': 'bodyFile', '--file': 'files' };

/** The email a `gmail mutate send|reply|forward|send-with-attachment` call would send, or null. */
export function emailOf(words) {
  const at = words.findIndex((w) => w === 'mutate');
  const kind = at < 0 ? '' : words[at + 1];
  if (!/^(send|send-with-attachment|reply|forward)$/.test(kind || '') || words.some((w) => w === '--help' || w === '-h' || w === '--dry-run')) return null;
  const mail = { kind, rest: [] };
  for (let i = at + 2; i < words.length; i++) {
    const eq = /^(--[a-z-]+)=([\s\S]*)$/.exec(words[i]);
    const flag = eq ? eq[1] : words[i];
    if (FIELDS[flag]) {
      const value = eq ? eq[2] : (words[++i] ?? '');
      mail[FIELDS[flag]] = flag === '--file' && mail.files ? `${mail.files},${value}` : value;
    } else mail.rest.push(words[i]);
  }
  return mail;
}

/** Every email a command line would send. A line that cannot be read holds nothing here. */
export function emailsInLine(line) {
  if (!/\bmutate\b/.test(line || '')) return [];
  return simpleCommands(line).flatMap(({ text }) => {
    const words = shellWords(text);
    const mail = words && /(?:^|[\\/])gmail(?:\.\w+)?$/i.test(words[0] || '') ? emailOf(words) : null;
    return mail ? [mail] : [];
  });
}

// "[Your Name]", "{{first_name}}", "<insert date>": blanks from a template that nobody filled in
const BLANK = /\{\{\s*[\w .-]{1,40}\s*\}\}|[[<](?:your|my|insert|add|enter|recipient(?:'s)?|client(?:'s)?|customer(?:'s)?|company|first|last|full|sender(?:'s)?)(?:[ _-][\w' -]{1,40})?[\]>]|\[(?:name|date|time|title|position|phone|address|link|signature|amount)\]|\blorem ipsum\b/i;
const ATTACHED = /\b(?:(?:i(?:'ve|’ve| have)?|we(?:'ve|’ve| have)?) (?:also )?attached|(?:please )?(?:find|see) (?:the )?attach(?:ed|ment)|(?:is|are) attached|attached (?:is|are|you(?:'|’)ll|please)|see attached|in the attachment)\b|\bđính kèm\b/i;
const NOT_ATTACHED = /\b(?:not|nothing|isn(?:'|’)t|aren(?:'|’)t|never|no longer) (?:is |are )?attached\b/i;
const ADDRESS = /^(?:[^<>]*<)?[^\s<>@,]+@[^\s<>@,]+\.[^\s<>@,.]{2,}>?$/;

/** The words this email's writer wrote: quoted earlier mail is not theirs. */
const own = (text) => text.split('\n').filter((l) => !/^\s*>/.test(l)).join('\n').split(/\n(?:On .{5,120} wrote:|-{3,} ?Original Message)/)[0];

/** What is unfinished about an email, in plain words. Empty when it looks ready. */
export function sendProblems(mail, readFile = (file) => fs.readFileSync(file, 'utf8')) {
  const problems = [];
  let body = mail.body ?? '';
  if (!body && mail.bodyFile) {
    try {
      body = String(readFile(mail.bodyFile)).slice(0, 200_000);
    } catch {
      body = null; // another folder or already gone: the program itself will say
    }
  }
  const first = mail.kind === 'send' || mail.kind === 'send-with-attachment';
  // $NAME or $(...) is filled in by the shell, so it cannot be judged here
  const known = (v) => typeof v === 'string' && !/\$[({A-Za-z_]|`/.test(v);
  if (first && !(mail.subject || '').trim()) problems.push('it has no subject');
  if (first && body !== null && !body.trim()) problems.push('it has no text');
  for (const who of [mail.to, mail.cc, mail.bcc].filter(known).flatMap((v) => v.match(/(?:"[^"]*"|[^,"])+/g) ?? [])) {
    if (who.trim() && !ADDRESS.test(who.trim())) problems.push(`"${who.trim().slice(0, 60)}" is not an email address`);
  }
  const words = own(body || '');
  const blank = BLANK.exec(mail.subject || '') || BLANK.exec(words);
  if (blank) problems.push(`"${blank[0]}" was never filled in`);
  if (mail.kind === 'send' && !mail.files && ATTACHED.test(words) && !NOT_ATTACHED.test(words)) problems.push('it says something is attached, but no file is (use send-with-attachment --file)');
  return problems;
}

/** Two gates may see the same call (the approval hook, then the tool itself), so each keeps its own memory. */
const print = (mail, gate) => `${gate}:` + crypto.createHash('sha256').update(JSON.stringify([mail.kind, mail.to, mail.cc, mail.bcc, mail.subject, mail.body, mail.bodyFile, mail.files, mail.rest])).digest('hex').slice(0, 32);

function load(dataDir, now) {
  try {
    const all = JSON.parse(fs.readFileSync(path.join(dataDir, SEND_CHECK_FILE), 'utf8'));
    return Object.fromEntries(Object.entries(all).filter(([, e]) => now - e?.at < SEND_CHECK_MS));
  } catch {
    return {};
  }
}

function save(dataDir, entries) {
  try {
    const file = path.join(dataDir, SEND_CHECK_FILE);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(entries), { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Why these emails should not go out just yet ('' when they may). `sent` is remembered by noteSent.
 * A hold that cannot be written down is not made: it would repeat for ever.
 */
export function holdSend(dataDir, emails, now = Date.now(), gate = 'hook') {
  if (!dataDir || !emails.length) return '';
  const entries = load(dataDir, now);
  const why = [];
  for (const mail of emails) {
    const id = print(mail, gate);
    // Held once already, here or by the gate before: this is the bot saying it is right
    const before = gate === 'hook' ? null : entries[print(mail, 'hook')];
    if (entries[id]?.held || before?.held || before?.meant) continue;
    const problems = sendProblems(mail);
    if (problems.length) why.push(`The email is not finished: ${problems.join('; ')}. Fix it and send it again.`);
    else if (entries[id]) why.push('You already sent exactly this email a short while ago. Look in Sent first. If it is there, do not send it again.');
    else continue;
    entries[id] = { at: now, held: true };
  }
  if (!why.length || !save(dataDir, entries)) return '';
  return `Not sent yet. ${[...new Set(why)].join(' ')} Only if it is right exactly as it is, run the same command once more.`;
}

/** Remembers emails that go out without anyone looking, so a second identical one is noticed. */
export function noteSent(dataDir, emails, now = Date.now(), gate = 'hook') {
  if (!dataDir || !emails.length) return;
  const entries = load(dataDir, now);
  for (const mail of emails) {
    const id = print(mail, gate);
    entries[id] = { at: now, ...(entries[id]?.held ? { meant: true } : {}) };
  }
  save(dataDir, entries);
}
