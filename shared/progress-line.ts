/**
 * The one live line under a working bot: what it is doing right now, in words that fit the request.
 *
 * Order (first that applies):
 *  1. the milestone the bot marked as in progress on its own checklist ("Drafting the brief")
 *  2. the tool step that is running, described by what it acts on ("Reading recorder.ts")
 *  3. the step that just finished, while the bot decides the next one ("Ran the tests")
 *  4. before any step: the user's own request turned into a progress line ("Finding cheap flights to Bangkok")
 *
 * Pure and deterministic: see tests/progress-line.test.ts.
 */
import { describeToolStep, plainProgressLabel } from './humanize-tool.ts';
import { VERBS, ingOf } from './verbs.ts';
import { toSecondPerson } from './pronouns.ts';

export interface ProgressStep {
  status: string;
  label?: string;
  toolName?: string;
  args?: Record<string, unknown>;
}
export interface ProgressChecklistItem {
  status: string;
  content: string;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).replace(/[\s,;:.-]+\S*$/, '')}…` : text;
}

/**
 * The user's request as a progress line, in the bot's voice ("my files" becomes "your files").
 * Questions become "Looking into …"; anything else gets a safe default.
 */
export function openingLine(prompt: string, max = 52): string {
  return toSecondPerson(openingLineRaw(prompt, max));
}

function openingLineRaw(prompt: string, max: number): string {
  let text = String(prompt || '')
    .replace(/\[Attached files:[^\]]*\]/gi, '')
    .replace(/https?:\/\/\S+/g, 'the link')
    .replace(/[`*_#>{}<[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Polite or addressed openings: "hey yem, could you please find …"
  text = text.replace(/^(?:hi|hey|hello|ok|okay|yo)\b[\s,!.]*/i, '').replace(/^@?\w+[,:]\s+(?=\S)/, '');
  text = text.replace(/^(?:can|could|would|will) you (?:please )?|^please |^i (?:want|need) you to |^go ahead and |^help me (?=\w)/i, '');
  text = text.split(/(?<=[.!?])\s|\n/)[0].replace(/[.!?]+$/, '').trim();
  if (!text) return 'Getting started';
  const [first, ...rest] = text.split(' ');
  const verb = first.toLowerCase().replace(/[^a-z]/g, '');
  if (/^(what|why|how|when|where|who|which|is|are|does|do|did|can|should|was|were)$/.test(verb)) {
    // "what is the weather …" -> "the weather …"; "how do I reset …" -> "reset …"
    const topic = rest.join(' ').replace(/^(?:is|are|was|were|does|do|did|can|should|will|would)\s+/i, '').replace(/^(?:i|you|we|it)\s+/i, '');
    if (!topic) return 'Looking into it';
    if (verb === 'how') return clip(`Working out how to ${topic.replace(/^to\s+/i, '')}`, max);
    if (/^(why|when|where)$/.test(verb)) return clip(`Looking into ${verb} ${rest.join(' ')}`, max);
    return clip(`Looking into ${topic}`, max);
  }
  if (verb === 'explain' && rest.length) return clip(`Explaining ${rest.join(' ').replace(/^(?:me|to me)\s+/i, '')}`, max);
  if (VERBS.has(verb) && rest.length) {
    const object = rest.join(' ').replace(/^me\s+(?=\w)/i, (m) => (/^(find|get|make|write|send|show|tell|book|order)$/.test(verb) ? 'you ' : m));
    return clip(`${ingOf(verb)} ${object}`, max);
  }
  return 'Working on your request';
}

/** The live line for a working bot. `prompt` is the request this turn answers. */
export function liveProgressLine(input: { checklist?: readonly ProgressChecklistItem[]; steps?: readonly ProgressStep[]; prompt?: string }): string {
  // The bot's own milestone, unless it reads like code ("os write config"): then the step it is on says it better
  const active = input.checklist?.find((i) => i.status === 'in_progress');
  const milestone = active?.content ? plainProgressLabel(active.content, true) : '';
  if (milestone && milestone !== 'Working on it') return toSecondPerson(milestone);
  const steps = input.steps || [];
  const running = [...steps].reverse().find((s) => s.status === 'running');
  if (running) {
    const label = running.label ? plainProgressLabel(running.label, true) : '';
    return label && label !== 'Working on it' ? toSecondPerson(label) : describeToolStep(running.toolName || '', running.args, true);
  }
  const done = [...steps].reverse().find((s) => s.status === 'done' && s.toolName);
  if (done) return describeToolStep(done.toolName || '', done.args, false);
  return openingLine(input.prompt || '');
}
