/**
 * Reading the person, not only the request: in a hurry, fed up, having a hard day, celebrating, or back
 * after a few days. The bot is told what was noticed and in which words, as a guess it may drop. Nothing
 * noticed means nothing is said. Pure.
 */
interface Said { role: string; content?: string; createdAt?: string; aside?: boolean; handoff?: unknown }

const HURRY = /\b(?:asap|urgent(?:ly)?|i (?:really )?need (?:it|this|that|them) (?:right )?now|hurry up|quick(?:ly)?[,!]|real quick|no time|running late|in a rush|(?:starts|due|leaving|meeting) in (?:\d+|five|ten|a few) ?min(?:ute)?s?|come on[,!]?(?= (?:just|do|skip|fix|hurry|it|this|i|we|bro|man)\b))/i;
const FED_UP = /\b(?:still (?:not|broken|wrong|doesn['’]?t|isn['’]?t|failing|silent|the same)|not working again|(?:broke|broken|failed|wrong|happening) again|(?<=^|[,.!?] ?)i (?:already |just )?told you|how many times|for the (?:third|fourth|\d+th) time|sick of|ugh+|wtf|ffs|this sucks|sucks|so annoying|frustrat\w+|useless|ridiculous)\b/i;
const HARD = /\b(?:passed away|died|funeral|broke up|divorc\w+|got fired|laid off|lost my job|i['’]?m (?:so |really |very )?(?:sad|exhausted|stressed|burn(?:ed|t) out|overwhelmed|anxious|depressed|worried|scared|(?:tired|sick)(?! of)|not ok(?:ay)?)|i (?:can['’]?t (?:cope|sleep)|feel (?:awful|terrible|down|lost|sick))|(?:rough|hard|terrible|awful|bad) (?:day|week|night))\b/i;
const GLAD = /\b(?:i got (?:the|a|my|in)\b.{0,24}\b(?:job|offer|visa|place|promotion|raise)|got (?:promoted|accepted|engaged|married)|i passed|we won|i won|it worked|finally works|good news|great news|so happy|best day|we did it|i did it)\b/i;

const short = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
/** Short words that carry the point: "why is chief silent", "chief is still silent". */
const gist = (s: string): Set<string> => new Set(short(s).replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter((w) => w.length > 3 && !/^(?:still|again|please|this|that|with|have|what|when|from|just|also)$/.test(w)));

/** Asked again in nearly the same words, after an answer: the answer did not help. */
function askedAgain(text: string, before: readonly string[]): boolean {
  // The same words alone are often just the same job once more ("set an alarm for 3 minutes")
  if (!/\b(?:still|again|why|not)\b|n['’]t\b/i.test(text)) return false;
  const now = gist(text);
  if (now.size < 2) return false;
  return before.some((b) => {
    const then = gist(b);
    const shared = [...now].filter((w) => then.has(w)).length;
    return then.size >= 2 && shared >= 2 && shared / Math.min(now.size, then.size) >= 0.75;
  });
}

/** What the message gives away about how the user is, with how to meet it. '' when nothing stands out. */
export function moodNote(text: string, messages: readonly Said[]): string {
  // Pasted material and long briefs say nothing about the person
  if (text.length > 700) return '';
  const own = text.replace(/```[\s\S]*?```/g, ' ').replace(/["“][^"”]{12,}["”]/g, ' ').replace(/^\s*>.*$/gm, ' ');
  const cue = (re: RegExp): string => re.exec(own)?.[0] ?? '';
  const lines: string[] = [];
  const hard = cue(HARD);
  const glad = hard ? '' : cue(GLAD);
  const fedUp = hard ? '' : cue(FED_UP);
  const mine = messages.filter((m) => m.role === 'user' && !m.aside && !m.handoff).slice(-4).map((m) => m.content ?? '').filter((c) => c !== text);
  const again = !hard && !glad && askedAgain(own, mine.slice(-3));
  if (hard) lines.push(`They may be having a hard time ("${hard}"). Say one plain, kind sentence about that first, in your own words. Then help. Keep it short, no advice they did not ask for.`);
  if (glad) lines.push(`They have good news ("${glad}"). Be glad with them in one natural sentence before anything else.`);
  if (fedUp || again) {
    lines.push(
      `They seem fed up${fedUp ? ` ("${fedUp}")` : ': they ask this again, so the last answer did not help'}. Do not repeat what you did or said before: look for a different cause and check it yourself before you answer. Name in one sentence what went wrong, without excuses, then the fix.`,
    );
  }
  const hurry = cue(HURRY);
  if (hurry && !hard) lines.push(`They are in a hurry ("${hurry}"). Lead with what they need right now. Leave out everything that can wait, and do not ask unless you are truly stuck.`);
  return lines.length ? ['How they seem right now (a guess from their words; never mention that you noticed):', ...lines.map((l) => `- ${l}`)].join('\n') : '';
}

function agoWords(ms: number): string {
  const hours = ms / 3600_000;
  if (hours < 20) return `${Math.round(hours)} hours`;
  const days = Math.max(1, Math.round(hours / 24));
  return days === 1 ? 'a day' : days < 14 ? `${days} days` : `${Math.round(days / 7)} weeks`;
}

/** Back after a while: what was left open, so the bot carries on like someone who was there. */
export function pickUpNote(messages: readonly Said[], now: Date): string {
  const said = messages.filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.aside && !m.handoff && m.content?.trim());
  const last = said.at(-1);
  const gap = last?.createdAt ? now.getTime() - Date.parse(last.createdAt) : 0;
  if (!last || !(gap > 6 * 3600_000)) return '';
  const open = last.role === 'assistant' ? (last.content ?? '').split(/(?<=[.!?])\s+|\n+/).filter((s) => /\?\s*$/.test(s)).at(-1)?.replace(/\s+/g, ' ').trim() : undefined;
  const clock = new Intl.DateTimeFormat('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(now);
  return [
    `It is ${clock}. You last spoke ${agoWords(gap)} ago, so anything you knew about the state of things may have changed: check it again before you rely on it.`,
    open ? `You had asked: "${open.slice(0, 200)}" They never answered. If their message does not answer it and it still matters, bring it up once at the end.` : '',
    'Carry on like someone who remembers. No welcome back, no recap unless they ask.',
  ].filter(Boolean).join(' ');
}
