/**
 * Pure segmentation, secret sanitization, parameter extraction, LLM drafting prompts,
 * and SKILL.md rendering for "Teach a Task".
 */
import type {
  SegmentedAction,
  SegmentedStep,
  TeachElementMeta,
  TeachEvent,
  TeachParameter,
  TeachSkillDraft,
  TeachSkillStep,
  TranscriptSegment,
} from './teach-types.ts';

const SECRET_KEY_VALUE_RE = /(api[_-]?key|password|passwd|secret|token|authorization|cookie)\s*[:=]\s*\S{6,}/gi;
const TOKEN_RE = /\b(sk-[a-z0-9_-]{12,}|ghp_[a-z0-9]{16,}|gho_[a-z0-9]{16,}|xox[baprs]-[a-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,})\b/g;
const BEARER_RE = /\bBearer\s+\S{12,}/gi;
const SENSITIVE_FIELD_RE = /(password|passcode|pin|otp|2fa|cvv|secret|token|api[_-]?key)/i;
const SENSITIVE_ACTION_RE = /\b(send|submit|delete|remove|trash|pay|purchase|checkout|confirm|publish|post|share|transfer|wire|archive|sign in|log in|login|authenticate|verify|2fa|otp)\b/i;
const AUTH_ACTION_RE = /\b(sign in|log in|login|authenticate|password|2fa|otp|passcode)\b/i;

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const DATE_RE = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,\s*\d{4})?|today|tomorrow|yesterday|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month))\b/i;
const FILE_RE = /\b[\w .-]+\.(?:pdf|csv|xlsx?|docx?|pptx?|txt|md|png|jpe?g|zip|json)\b/i;
const AMOUNT_RE = /(?:^\$?\d[\d,.]*(?:\.\d{1,2})?$|\$\d[\d,.]*)/;

export function redactSecrets(text: string): string {
  return String(text || '')
    .replace(SECRET_KEY_VALUE_RE, '$1=<redacted>')
    .replace(TOKEN_RE, '<redacted>')
    .replace(BEARER_RE, 'Bearer <redacted>');
}

export function isSensitiveElement(el?: TeachElementMeta | null): boolean {
  if (!el) return false;
  if (el.secure === true) return true;
  if (el.role === 'AXSecureTextField' || el.subrole === 'AXSecureTextField') return true;
  const hay = [el.label, el.title, el.description, el.identifier, el.roleDescription].filter(Boolean).join(' ');
  return SENSITIVE_FIELD_RE.test(hay);
}

function sanitizeElement(el?: TeachElementMeta | null): TeachElementMeta | null {
  if (!el) return null;
  const secure = isSensitiveElement(el);
  return {
    role: el.role || 'AXUnknown',
    ...(el.subrole ? { subrole: el.subrole } : {}),
    label: redactSecrets(el.label || '').slice(0, 160),
    ...(el.title ? { title: redactSecrets(el.title).slice(0, 160) } : {}),
    ...(el.description ? { description: redactSecrets(el.description).slice(0, 200) } : {}),
    ...(el.identifier ? { identifier: redactSecrets(el.identifier).slice(0, 120) } : {}),
    ...(el.roleDescription ? { roleDescription: el.roleDescription.slice(0, 80) } : {}),
    ...(el.frame ? { frame: el.frame } : {}),
    ...(secure ? { secure: true } : {}),
  };
}

export function sanitizeTeachEvent(ev: TeachEvent): TeachEvent {
  if (ev.type === 'pause' || ev.type === 'resume') return ev;
  if (ev.type === 'sensitive_app_blocked') {
    return { t: ev.t, type: 'sensitive_app_blocked', app: String(ev.app || '').slice(0, 80) };
  }
  if (ev.type === 'key') {
    const cleanEl = sanitizeElement(ev.element);
    if (isSensitiveElement(ev.element)) {
      return {
        t: ev.t,
        type: 'secure_input',
        app: ev.app,
        windowTitle: ev.windowTitle ? redactSecrets(ev.windowTitle).slice(0, 160) : null,
        url: ev.url ? redactSecrets(ev.url).slice(0, 300) : null,
        element: {
          role: 'AXSecureTextField',
          label: cleanEl?.label || 'Password',
          secure: true,
        },
        redacted: true,
      };
    }
    return {
      ...ev,
      key: redactSecrets(ev.key || '').slice(0, 60),
      chars: ev.chars ? redactSecrets(ev.chars).slice(0, 60) : null,
      windowTitle: ev.windowTitle ? redactSecrets(ev.windowTitle).slice(0, 160) : null,
      url: ev.url ? redactSecrets(ev.url).slice(0, 300) : null,
      element: cleanEl,
    };
  }
  if (ev.type === 'secure_input') {
    const cleanEl = sanitizeElement(ev.element);
    return {
      t: ev.t,
      type: 'secure_input',
      app: ev.app,
      windowTitle: ev.windowTitle ? redactSecrets(ev.windowTitle).slice(0, 160) : null,
      url: ev.url ? redactSecrets(ev.url).slice(0, 300) : null,
      element: {
        role: cleanEl?.role || 'AXSecureTextField',
        label: cleanEl?.label || 'Password',
        secure: true,
      },
      redacted: true,
    };
  }
  if (ev.type === 'click') {
    return {
      ...ev,
      windowTitle: ev.windowTitle ? redactSecrets(ev.windowTitle).slice(0, 160) : null,
      url: ev.url ? redactSecrets(ev.url).slice(0, 300) : null,
      element: sanitizeElement(ev.element),
    };
  }
  if (ev.type === 'url_change') {
    return {
      ...ev,
      windowTitle: ev.windowTitle ? redactSecrets(ev.windowTitle).slice(0, 160) : null,
      url: redactSecrets(ev.url).slice(0, 300),
    };
  }
  if (ev.type === 'scroll' || ev.type === 'app_switch') {
    return {
      ...ev,
      windowTitle: ev.windowTitle ? redactSecrets(ev.windowTitle).slice(0, 160) : null,
      url: ev.url ? redactSecrets(ev.url).slice(0, 300) : null,
    };
  }
  return ev;
}

function sameElementTarget(a?: TeachElementMeta | null, b?: TeachElementMeta | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (a.role || '') === (b.role || '') && (a.label || '') === (b.label || '') && (a.identifier || '') === (b.identifier || '');
}

function formatShortcut(key: string, modifiers: string[] = []): string {
  const order = ['command', 'control', 'option', 'shift'];
  const mods = [...new Set(modifiers.map((m) => m.toLowerCase()))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const labels = mods.map((m) => (m === 'command' ? 'Cmd' : m === 'control' ? 'Ctrl' : m === 'option' ? 'Opt' : 'Shift'));
  const prettyKey = key.length === 1 ? key.toUpperCase() : key;
  return [...labels, prettyKey].join('+');
}

function normalizeUrlBase(url?: string | null): string {
  if (!url) return '';
  return url.split('#')[0];
}

function slugUnderscore(text: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return /^[a-z]/.test(s) ? s : s ? `p_${s}` : 'value';
}

function detectParamCandidates(
  typedText: string | null,
  element: TeachElementMeta | null | undefined,
  narration: string | null,
): Array<{ literal: string; suggestedName: string; kind: string }> {
  const out: Array<{ literal: string; suggestedName: string; kind: string }> = [];
  if (!typedText || !typedText.trim()) return out;
  const text = typedText.trim();
  const labelHint = `${element?.label || ''} ${element?.title || ''} ${element?.description || ''}`.toLowerCase();

  const emailMatch = EMAIL_RE.exec(text);
  if (emailMatch) {
    out.push({ literal: emailMatch[0], suggestedName: 'recipient', kind: 'email' });
  }
  const dateMatch = DATE_RE.exec(text);
  if (dateMatch && !emailMatch) {
    out.push({ literal: dateMatch[0], suggestedName: 'date', kind: 'date' });
  }
  const fileMatch = FILE_RE.exec(text);
  if (fileMatch) {
    out.push({ literal: fileMatch[0], suggestedName: 'file_name', kind: 'file' });
  }
  const amtMatch = AMOUNT_RE.exec(text);
  if (amtMatch && !emailMatch && !dateMatch) {
    out.push({ literal: amtMatch[0], suggestedName: 'amount', kind: 'number' });
  }

  // If the user typed text into a named field and we didn't already capture the whole literal, parameterize meaningful fields
  const alreadyCoveredWhole = out.some((c) => c.literal === text);
  if (!alreadyCoveredWhole && text.length >= 2 && text.length <= 160) {
    let name = '';
    if (/\b(to|recipient|email)\b/.test(labelHint)) name = 'recipient';
    else if (/\b(subject|title)\b/.test(labelHint)) name = 'subject';
    else if (/\b(search|query|find|filter)\b/.test(labelHint)) name = 'query';
    else if (/\b(body|message|note|reply|comment|description)\b/.test(labelHint)) name = 'message';
    else if (/\b(name|file|folder|document)\b/.test(labelHint)) name = 'name';
    else if (/\b(whoever|pick|someone|person|recipient|date|file|folder|client|customer)\b/i.test(narration || '')) {
      name = labelHint.trim() ? slugUnderscore(labelHint) : 'input';
    } else if (labelHint.trim()) {
      name = slugUnderscore(labelHint);
    }
    if (name) {
      out.push({ literal: text, suggestedName: name, kind: 'text' });
    }
  }
  return out;
}

function summarizeElement(el?: TeachElementMeta | null): string {
  if (!el) return 'item';
  const label = (el.label || el.title || el.description || el.identifier || '').trim();
  const roleShort = (el.role || '').replace(/^AX/, '');
  if (label && roleShort && !label.toLowerCase().includes(roleShort.toLowerCase())) {
    return `${label} (${roleShort})`;
  }
  return label || roleShort || 'item';
}

function buildStepSummary(app: string, actions: SegmentedAction[], url?: string | null): string {
  const parts: string[] = [];
  for (const a of actions) {
    if (a.kind === 'click') {
      parts.push(`click ${summarizeElement(a.element)}`);
    } else if (a.kind === 'type') {
      const target = a.element?.label ? ` into ${a.element.label}` : '';
      parts.push(`type "${a.text || ''}"${target}`);
    } else if (a.kind === 'shortcut') {
      parts.push(`press ${a.shortcut || 'shortcut'}`);
    } else if (a.kind === 'enter') {
      parts.push('press Return');
    } else if (a.kind === 'secure_input') {
      parts.push(`enter password/secret in ${a.element?.label || 'secure field'} (user enters manually)`);
    } else if (a.kind === 'url_change' && a.url) {
      parts.push(`navigate to ${a.url}`);
    } else if (a.kind === 'app_switch') {
      parts.push(`switch to ${a.app}`);
    } else if (a.kind === 'scroll') {
      parts.push('scroll');
    }
  }
  const deduped: string[] = [];
  for (const p of parts) {
    if (deduped[deduped.length - 1] !== p) deduped.push(p);
  }
  const prefix = app ? `In ${app}` : 'On screen';
  const urlHint = url && !deduped.some((p) => p.includes(url)) ? '' : '';
  return `${prefix}, ${deduped.join(', ') || 'perform step'}${urlHint}`;
}

export function segmentTeachEvents(
  rawEvents: readonly TeachEvent[],
  transcript: readonly TranscriptSegment[] = [],
  opts: { pauseGapMs?: number } = {},
): SegmentedStep[] {
  const pauseGapMs = opts.pauseGapMs ?? 2000;
  const events = rawEvents.map(sanitizeTeachEvent);
  if (!events.length) return [];

  // Phase 1: collapse consecutive printable keystrokes into SegmentedAction[] while preserving split boundaries
  const actions: Array<{ action: SegmentedAction; splitBefore: boolean; splitAfter: boolean; bundleId?: string | null }> = [];
  let pendingType: {
    tStart: number;
    tLast: number;
    app: string;
    bundleId?: string | null;
    windowTitle?: string | null;
    url?: string | null;
    element?: TeachElementMeta | null;
    chars: string;
  } | null = null;

  const flushType = (splitAfter = false) => {
    if (!pendingType) return;
    if (pendingType.chars.length > 0) {
      actions.push({
        action: {
          kind: 'type',
          t: pendingType.tStart,
          app: pendingType.app,
          windowTitle: pendingType.windowTitle,
          url: pendingType.url,
          element: pendingType.element,
          text: redactSecrets(pendingType.chars),
        },
        splitBefore: false,
        splitAfter,
        bundleId: pendingType.bundleId,
      });
    }
    pendingType = null;
  };

  let lastEventT = events[0]?.t ?? 0;

  for (const ev of events) {
    const gap = ev.t - lastEventT >= pauseGapMs;

    if (ev.type === 'pause' || ev.type === 'resume') {
      flushType(true);
      lastEventT = ev.t;
      continue;
    }

    if (ev.type === 'sensitive_app_blocked') {
      flushType(true);
      actions.push({
        action: {
          kind: 'secure_input',
          t: ev.t,
          app: ev.app,
          element: { role: 'AXApplication', label: ev.app, secure: true },
        },
        splitBefore: true,
        splitAfter: true,
      });
      lastEventT = ev.t;
      continue;
    }

    if (ev.type === 'secure_input') {
      flushType(true);
      const prev = actions[actions.length - 1];
      if (prev && prev.action.kind === 'secure_input' && prev.action.app === ev.app && sameElementTarget(prev.action.element, ev.element)) {
        lastEventT = ev.t;
        continue;
      }
      actions.push({
        action: {
          kind: 'secure_input',
          t: ev.t,
          app: ev.app,
          windowTitle: ev.windowTitle,
          url: ev.url,
          element: ev.element || { role: 'AXSecureTextField', label: 'Password', secure: true },
        },
        splitBefore: true,
        splitAfter: true,
      });
      lastEventT = ev.t;
      continue;
    }

    if (ev.type === 'key') {
      const mods = (ev.modifiers || []).filter((m) => m !== 'shift');
      const keyLower = (ev.key || '').toLowerCase();
      const isEnter = keyLower === 'return' || keyLower === 'enter';
      const isBackspace = keyLower === 'backspace' || keyLower === 'delete';
      const isSpecialChord = mods.length > 0 || keyLower === 'tab' || keyLower === 'escape' || keyLower.startsWith('arrow') || /^f\d{1,2}$/.test(keyLower);

      if (isEnter && mods.length === 0) {
        flushType(false);
        actions.push({
          action: {
            kind: 'enter',
            t: ev.t,
            app: ev.app,
            windowTitle: ev.windowTitle,
            url: ev.url,
            element: ev.element,
            shortcut: 'Return',
          },
          splitBefore: gap,
          splitAfter: true,
          bundleId: ev.bundleId,
        });
        lastEventT = ev.t;
        continue;
      }

      if (isSpecialChord) {
        flushType(gap);
        actions.push({
          action: {
            kind: 'shortcut',
            t: ev.t,
            app: ev.app,
            windowTitle: ev.windowTitle,
            url: ev.url,
            element: ev.element,
            shortcut: formatShortcut(ev.key, ev.modifiers),
          },
          splitBefore: gap,
          splitAfter: keyLower === 'return' || keyLower === 'enter',
          bundleId: ev.bundleId,
        });
        lastEventT = ev.t;
        continue;
      }

      const ch = keyLower === 'space' ? ' ' : ev.chars ?? (ev.key.length === 1 ? ev.key : '');
      if (isBackspace && pendingType && pendingType.app === ev.app && sameElementTarget(pendingType.element, ev.element) && !gap) {
        pendingType.chars = pendingType.chars.slice(0, -1);
        pendingType.tLast = ev.t;
        lastEventT = ev.t;
        continue;
      }

      if (ch) {
        const canExtend =
          pendingType &&
          pendingType.app === ev.app &&
          !gap &&
          (sameElementTarget(pendingType.element, ev.element) || !ev.element || !pendingType.element);
        if (canExtend && pendingType) {
          pendingType.chars += ch;
          pendingType.tLast = ev.t;
          if (!pendingType.element && ev.element) pendingType.element = ev.element;
        } else {
          flushType(gap);
          pendingType = {
            tStart: ev.t,
            tLast: ev.t,
            app: ev.app,
            bundleId: ev.bundleId,
            windowTitle: ev.windowTitle,
            url: ev.url,
            element: ev.element,
            chars: ch,
          };
        }
        lastEventT = ev.t;
        continue;
      }
    }

    flushType(gap);

    if (ev.type === 'click') {
      actions.push({
        action: {
          kind: 'click',
          t: ev.t,
          app: ev.app,
          windowTitle: ev.windowTitle,
          url: ev.url,
          element: ev.element,
          button: ev.button,
          clickCount: ev.clickCount,
          x: ev.x,
          y: ev.y,
          frame: ev.frame,
        },
        splitBefore: gap,
        splitAfter: false,
        bundleId: ev.bundleId,
      });
    } else if (ev.type === 'app_switch') {
      actions.push({
        action: {
          kind: 'app_switch',
          t: ev.t,
          app: ev.app,
          windowTitle: ev.windowTitle,
          url: ev.url,
          frame: ev.frame,
        },
        splitBefore: true,
        splitAfter: false,
        bundleId: ev.bundleId,
      });
    } else if (ev.type === 'url_change') {
      actions.push({
        action: {
          kind: 'url_change',
          t: ev.t,
          app: ev.app,
          windowTitle: ev.windowTitle,
          url: ev.url,
          frame: ev.frame,
        },
        splitBefore: true,
        splitAfter: false,
      });
    } else if (ev.type === 'scroll') {
      const prev = actions[actions.length - 1];
      if (prev && prev.action.kind === 'scroll' && prev.action.app === ev.app && ev.t - prev.action.t < pauseGapMs) {
        lastEventT = ev.t;
        continue;
      }
      actions.push({
        action: {
          kind: 'scroll',
          t: ev.t,
          app: ev.app,
          windowTitle: ev.windowTitle,
          url: ev.url,
        },
        splitBefore: gap,
        splitAfter: false,
      });
    }
    lastEventT = ev.t;
  }
  flushType(true);

  // Phase 2: group actions into semantic SegmentedSteps
  const groups: Array<{
    app: string;
    bundleId?: string | null;
    windowTitle?: string | null;
    url?: string | null;
    actions: SegmentedAction[];
  }> = [];

  for (let i = 0; i < actions.length; i++) {
    const item = actions[i];
    const cur = groups[groups.length - 1];
    const prevItem = i > 0 ? actions[i - 1] : null;
    const prevUrl = normalizeUrlBase(cur?.url);
    const nextUrl = normalizeUrlBase(item.action.url);

    // Drop redundant standalone app_switch if immediately followed by a real click/type in the same app
    const nextItem = actions[i + 1];
    if (item.action.kind === 'app_switch' && nextItem && nextItem.action.app === item.action.app) {
      continue;
    }

    const appChanged = cur && item.action.app && cur.app && item.action.app !== cur.app;
    const urlChanged = cur && nextUrl && prevUrl && nextUrl !== prevUrl;
    const canAttachTypeToClick =
      cur &&
      !appChanged &&
      !urlChanged &&
      !item.splitBefore &&
      !prevItem?.splitAfter &&
      (item.action.kind === 'type' || item.action.kind === 'enter') &&
      cur.actions.some((a) => a.kind === 'click' || a.kind === 'type');

    const shouldStartNew =
      !cur ||
      item.splitBefore ||
      Boolean(prevItem?.splitAfter) ||
      Boolean(appChanged) ||
      Boolean(urlChanged) ||
      (item.action.kind === 'click' && cur.actions.some((a) => a.kind === 'type' || a.kind === 'click') && !canAttachTypeToClick);

    if (shouldStartNew) {
      groups.push({
        app: item.action.app || cur?.app || 'Desktop',
        bundleId: item.bundleId ?? null,
        windowTitle: item.action.windowTitle ?? null,
        url: item.action.url ?? null,
        actions: [item.action],
      });
    } else {
      cur.actions.push(item.action);
      if (!cur.url && item.action.url) cur.url = item.action.url;
      if (!cur.windowTitle && item.action.windowTitle) cur.windowTitle = item.action.windowTitle;
    }
  }

  return groups.map((g, idx) => {
    const startT = g.actions[0]?.t ?? 0;
    const endT = g.actions[g.actions.length - 1]?.t ?? startT;
    const primaryClick = g.actions.find((a) => a.kind === 'click');
    const typeAction = g.actions.find((a) => a.kind === 'type');
    const shortcutAction = g.actions.find((a) => a.kind === 'shortcut');
    const secureAction = g.actions.find((a) => a.kind === 'secure_input');
    const primaryElement = typeAction?.element || primaryClick?.element || secureAction?.element || shortcutAction?.element || null;
    const keyframe = g.actions.find((a) => a.frame)?.frame || null;

    const overlappingNarration = transcript
      .filter((seg) => seg.tEnd >= startT - 1500 && seg.tStart <= endT + 1500 && seg.text.trim())
      .map((seg) => seg.text.trim())
      .join(' ');
    const narration = overlappingNarration ? redactSecrets(overlappingNarration) : null;

    const typedText = typeAction?.text ?? null;
    const candidateParams = detectParamCandidates(typedText, primaryElement, narration);

    const hay = [
      primaryElement?.label,
      primaryElement?.title,
      primaryElement?.description,
      g.windowTitle,
      typedText,
    ]
      .filter(Boolean)
      .join(' ');

    let sensitiveHint = false;
    let sensitiveReason: string | null = null;
    if (secureAction || isSensitiveElement(primaryElement)) {
      sensitiveHint = true;
      sensitiveReason = 'Password or login screen — stop and ask the user to sign in.';
    } else if (SENSITIVE_ACTION_RE.test(hay)) {
      sensitiveHint = true;
      sensitiveReason = `Ask before performing: ${summarizeElement(primaryElement)}`;
    }

    return {
      id: `step_${idx + 1}`,
      index: idx + 1,
      startT,
      endT,
      app: g.app,
      bundleId: g.bundleId ?? null,
      windowTitle: g.windowTitle ?? null,
      url: g.url ?? null,
      summary: buildStepSummary(g.app, g.actions, g.url),
      actions: g.actions,
      primaryElement,
      typedText,
      shortcut: shortcutAction?.shortcut ?? null,
      keyframe,
      postKeyframe: null,
      narration,
      sensitiveHint,
      sensitiveReason,
      candidateParams,
    };
  });
}

function slugifySkillName(title: string): string {
  const s = title
    .toLowerCase()
    .replace(/^nimbus-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  return s || 'taught-task';
}

function uniqueParamName(base: string, used: Set<string>): string {
  const clean = slugUnderscore(base);
  if (!used.has(clean)) {
    used.add(clean);
    return clean;
  }
  let n = 2;
  while (used.has(`${clean}_${n}`)) n++;
  const finalName = `${clean}_${n}`;
  used.add(finalName);
  return finalName;
}

export function compileHeuristicDraft(
  title: string,
  segmented: readonly SegmentedStep[],
  transcript: readonly TranscriptSegment[] = [],
): TeachSkillDraft {
  const cleanTitle = (title || '').trim() || (segmented[0]?.app ? `${segmented[0].app} workflow` : 'Taught task');
  const slug = slugifySkillName(cleanTitle);
  const usedNames = new Set<string>();
  const parameters: TeachParameter[] = [];
  const stepParamMap = new Map<string, { name: string; literal: string }>();

  for (const st of segmented) {
    const firstCandidate = st.candidateParams[0];
    if (firstCandidate && st.typedText) {
      let existing = parameters.find((p) => p.example === firstCandidate.literal);
      if (!existing) {
        const name = uniqueParamName(firstCandidate.suggestedName, usedNames);
        existing = {
          name,
          label: name.replace(/_/g, ' '),
          example: firstCandidate.literal,
          description: st.narration
            ? `${st.narration.slice(0, 120)}`
            : `Value for ${st.primaryElement?.label || name.replace(/_/g, ' ')}`,
          required: true,
        };
        parameters.push(existing);
      }
      stepParamMap.set(st.id, { name: existing.name, literal: firstCandidate.literal });
    }
  }

  const steps: TeachSkillStep[] = [];
  const stopRules = new Set<string>();

  for (const st of segmented) {
    const paramBinding = stepParamMap.get(st.id);
    const clickAct = st.actions.find((a) => a.kind === 'click');
    const typeAct = st.actions.find((a) => a.kind === 'type');
    const enterAct = st.actions.find((a) => a.kind === 'enter');
    const urlAct = st.actions.find((a) => a.kind === 'url_change');
    const secureAct = st.actions.find((a) => a.kind === 'secure_input');

    const el = st.primaryElement;
    const elDesc = el ? `${el.label || el.title || el.description || el.role}` : '';

    let action: TeachSkillStep['action'] = 'other';
    let intent = '';
    let valueTemplate: string | undefined;
    let expectedState = '';

    if (secureAct || isSensitiveElement(el)) {
      action = 'wait';
      intent = `Stop at the ${elDesc || 'password/login'} screen in ${st.app} and ask the user to sign in manually`;
      expectedState = 'User confirms login or authentication succeeded';
      stopRules.add('Stop at any login, password, or 2FA screen and ask the user to sign in.');
    } else if (urlAct && urlAct.url && !clickAct && !typeAct) {
      action = 'open_url';
      intent = `In ${st.app}, navigate to ${urlAct.url}`;
      expectedState = `Page loads (${urlAct.url})`;
    } else if (typeAct) {
      action = 'type';
      const val = paramBinding ? `{${paramBinding.name}}` : typeAct.text || '';
      valueTemplate = val;
      const targetName = elDesc ? `the "${elDesc}" field` : 'the focused field';
      intent = `In ${st.app}, put ${val} into ${targetName}${enterAct ? ' and press Return' : ''}`;
      expectedState = elDesc ? `"${elDesc}" contains ${val}` : `Text ${val} is entered`;
    } else if (clickAct) {
      action = 'click';
      intent = `In ${st.app}, click "${elDesc || 'the target button'}"`;
      expectedState = st.windowTitle ? `Window updates from "${st.windowTitle}" or action takes effect` : 'Target responds to click';
    } else if (st.shortcut) {
      action = 'shortcut';
      intent = `In ${st.app}, press ${st.shortcut}`;
      expectedState = 'Shortcut completes';
    } else {
      intent = st.summary;
      expectedState = `Step completes in ${st.app}`;
    }

    if (st.narration) {
      intent = `${intent} (Note: ${st.narration})`;
    }

    if (st.sensitiveHint && !secureAct) {
      stopRules.add(st.sensitiveReason || `Ask before clicking "${elDesc || st.summary}"`);
    }

    const fallbackCoords =
      clickAct && typeof clickAct.x === 'number' && typeof clickAct.y === 'number'
        ? { x: Math.round(clickAct.x), y: Math.round(clickAct.y) }
        : el?.frame
          ? { x: Math.round(el.frame.x + el.frame.w / 2), y: Math.round(el.frame.y + el.frame.h / 2) }
          : undefined;

    steps.push({
      id: st.id,
      intent,
      app: st.app,
      ...(st.url ? { url: st.url } : {}),
      action,
      ...(el || fallbackCoords
        ? {
            target: {
              ...(el?.role ? { role: el.role } : {}),
              ...(el?.label ? { label: el.label } : {}),
              ...(el?.description ? { description: el.description } : {}),
              ...(el?.identifier ? { identifier: el.identifier } : {}),
              ...(fallbackCoords ? { fallbackCoords } : {}),
            },
          }
        : {}),
      ...(valueTemplate !== undefined ? { valueTemplate } : {}),
      expectedState,
      ...(st.sensitiveHint ? { sensitive: true, sensitiveReason: st.sensitiveReason || 'Requires confirmation' } : {}),
      ...(st.keyframe ? { keyframe: st.keyframe } : {}),
    });
  }

  if (!stopRules.size) {
    stopRules.add('Ask before sending, deleting, paying, or publishing.');
  }
  stopRules.add('Stop at any login, password, or 2FA screen and ask the user to sign in.');

  const apps = [...new Set(segmented.map((s) => s.app).filter(Boolean))];
  const useWhen =
    cleanTitle.length >= 10
      ? `Use this when the user asks to ${cleanTitle.charAt(0).toLowerCase()}${cleanTitle.slice(1)}${apps.length ? ` (uses ${apps.join(', ')})` : ''}.`
      : `Use this when running the ${cleanTitle} workflow${apps.length ? ` in ${apps.join(', ')}` : ''}.`;

  const lastStep = steps[steps.length - 1];
  const successCheck = lastStep
    ? `Verify ${lastStep.expectedState} and confirm the final screen matches the goal.`
    : 'Confirm the workflow finished with the expected result.';

  const fullTranscript = transcript.map((t) => t.text.trim()).filter(Boolean).join(' ');

  return {
    name: cleanTitle,
    slug,
    useWhen,
    parameters,
    steps,
    successCheck,
    stopRules: [...stopRules],
    deleteRawOnSave: true,
    transcript: fullTranscript || undefined,
    source: 'heuristic',
  };
}

export function renameDraftParameter(draft: TeachSkillDraft, oldName: string, newNameRaw: string): TeachSkillDraft {
  const oldClean = oldName.trim();
  const newClean = slugUnderscore(newNameRaw);
  if (!oldClean || !newClean || oldClean === newClean) return draft;
  const tokenRe = new RegExp(`\\{${oldClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`, 'g');
  const replaceTokens = (s?: string) => (s ? s.replace(tokenRe, `{${newClean}}`) : s);

  return {
    ...draft,
    useWhen: replaceTokens(draft.useWhen) || draft.useWhen,
    successCheck: replaceTokens(draft.successCheck) || draft.successCheck,
    parameters: draft.parameters.map((p) =>
      p.name === oldClean ? { ...p, name: newClean, label: newClean.replace(/_/g, ' ') } : p,
    ),
    steps: draft.steps.map((st) => ({
      ...st,
      intent: replaceTokens(st.intent) || st.intent,
      expectedState: replaceTokens(st.expectedState) || st.expectedState,
      valueTemplate: replaceTokens(st.valueTemplate),
    })),
  };
}

export function buildTeachDraftPrompt(
  title: string,
  steps: readonly SegmentedStep[],
  transcript: readonly TranscriptSegment[],
  heuristic: TeachSkillDraft,
): string {
  const compactSteps = steps.map((s) => ({
    id: s.id,
    app: s.app,
    windowTitle: s.windowTitle || undefined,
    url: s.url || undefined,
    element: s.primaryElement
      ? {
          role: s.primaryElement.role,
          label: s.primaryElement.label,
          description: s.primaryElement.description || undefined,
          identifier: s.primaryElement.identifier || undefined,
        }
      : undefined,
    typedText: s.typedText || undefined,
    shortcut: s.shortcut || undefined,
    narration: s.narration || undefined,
    keyframe: s.keyframe || undefined,
    sensitiveHint: s.sensitiveHint || undefined,
  }));
  const voiceText = transcript.map((t) => `[${Math.round(t.tStart / 1000)}s] ${redactSecrets(t.text)}`).join('\n');

  return [
    'Turn this recorded desktop demonstration into a reusable, intent-based automation skill.',
    title ? `Suggested title: ${title}` : '',
    '',
    'Recorded steps:',
    JSON.stringify(compactSteps, null, 2),
    voiceText ? `\nVoice narration:\n${voiceText}` : '',
    '',
    'Return ONLY one ```json block with this exact schema:',
    '```json',
    JSON.stringify(
      {
        name: heuristic.name,
        useWhen: 'Use this when ...',
        parameters: [{ name: 'param_name', label: 'Param label', example: 'example value', description: 'When/what to fill', required: true }],
        steps: [
          {
            id: 'step_1',
            intent: 'In <App>, click "<Element Label>" or put {param_name} in "<Field Label>"',
            app: 'App Name',
            url: 'optional url',
            action: 'click | type | shortcut | open_url | open_app | wait | other',
            target: { role: 'AXButton', label: 'Compose' },
            valueTemplate: '{param_name}',
            expectedState: 'What should be visible or true right after this step',
            sensitive: false,
            sensitiveReason: 'optional reason if ask-first',
            keyframe: 'f001.png',
          },
        ],
        successCheck: 'How to verify the whole task succeeded',
        stopRules: ['Ask before sending, deleting, or paying', 'Stop at a login or 2FA screen'],
      },
      null,
      2,
    ),
    '```',
    '',
    'Rules:',
    '- NEVER include pixel coordinates (x, y) anywhere in step text or targets.',
    '- Replace literal values that would change between runs (names, emails, dates, search queries, file names) with `{parameter_name}`.',
    '- Write steps as intent + Accessibility labels so replay works even if windows move or resize.',
    '- Mark any step that sends messages/emails, deletes data, pays, submits forms, or touches login/2FA as `sensitive: true` and list a clear stop rule.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseTeachDraftFromLlm(rawText: string, fallback: TeachSkillDraft): TeachSkillDraft {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(rawText || '');
  const body = (fenced ? fenced[1] : rawText || '').trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return fallback;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return fallback;
  }

  const name = redactSecrets(String(parsed.name || fallback.name || 'Taught task')).trim() || fallback.name;
  const slug = slugifySkillName(name);
  const rawUseWhen = redactSecrets(String(parsed.useWhen || fallback.useWhen || '')).trim();
  const useWhen = rawUseWhen.length >= 10 ? rawUseWhen : fallback.useWhen;

  const parameters: TeachParameter[] = Array.isArray(parsed.parameters)
    ? parsed.parameters
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => {
          const pName = slugUnderscore(String(p.name || 'param'));
          return {
            name: pName,
            label: redactSecrets(String(p.label || pName.replace(/_/g, ' '))).trim(),
            example: redactSecrets(String(p.example || '')).trim(),
            description: redactSecrets(String(p.description || '')).trim(),
            required: p.required !== false,
          };
        })
    : fallback.parameters;

  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
  const validActions = new Set(['click', 'type', 'shortcut', 'open_url', 'open_app', 'wait', 'other']);
  const steps: TeachSkillStep[] = rawSteps
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && typeof s.intent === 'string' && s.intent.trim()))
    .map((s, idx) => {
      const fb = fallback.steps.find((f) => f.id === s.id) || fallback.steps[idx];
      const rawTarget = s.target && typeof s.target === 'object' ? (s.target as Record<string, unknown>) : null;
      const target = {
        ...(rawTarget?.role ? { role: String(rawTarget.role) } : fb?.target?.role ? { role: fb.target.role } : {}),
        ...(rawTarget?.label ? { label: redactSecrets(String(rawTarget.label)) } : fb?.target?.label ? { label: fb.target.label } : {}),
        ...(rawTarget?.description ? { description: redactSecrets(String(rawTarget.description)) } : fb?.target?.description ? { description: fb.target.description } : {}),
        ...(rawTarget?.identifier ? { identifier: redactSecrets(String(rawTarget.identifier)) } : fb?.target?.identifier ? { identifier: fb.target.identifier } : {}),
        ...(fb?.target?.fallbackCoords ? { fallbackCoords: fb.target.fallbackCoords } : {}),
      };
      const actionStr = String(s.action || fb?.action || 'other');
      const sensitive = Boolean(s.sensitive || fb?.sensitive || SENSITIVE_ACTION_RE.test(String(s.intent)));
      return {
        id: String(s.id || fb?.id || `step_${idx + 1}`),
        intent: redactSecrets(String(s.intent)).trim(),
        app: typeof s.app === 'string' && s.app.trim() ? s.app.trim() : fb?.app,
        url: typeof s.url === 'string' && s.url.trim() ? redactSecrets(s.url.trim()) : fb?.url,
        action: (validActions.has(actionStr) ? actionStr : 'other') as TeachSkillStep['action'],
        ...(Object.keys(target).length ? { target } : {}),
        ...(typeof s.valueTemplate === 'string' && s.valueTemplate ? { valueTemplate: redactSecrets(s.valueTemplate) } : fb?.valueTemplate ? { valueTemplate: fb.valueTemplate } : {}),
        expectedState: redactSecrets(String(s.expectedState || fb?.expectedState || 'Step completes as expected')).trim(),
        ...(sensitive
          ? {
              sensitive: true,
              sensitiveReason: redactSecrets(String(s.sensitiveReason || fb?.sensitiveReason || 'Ask for approval before running this action.')).trim(),
            }
          : {}),
        ...(typeof s.keyframe === 'string' && s.keyframe ? { keyframe: s.keyframe } : fb?.keyframe ? { keyframe: fb.keyframe } : {}),
      };
    });

  if (!steps.length) return fallback;

  const stopRules = Array.isArray(parsed.stopRules)
    ? parsed.stopRules.map((r) => redactSecrets(String(r)).trim()).filter(Boolean)
    : fallback.stopRules;
  if (!stopRules.some((r) => AUTH_ACTION_RE.test(r))) {
    stopRules.push('Stop at any login, password, or 2FA screen and ask the user to sign in.');
  }

  return {
    ...fallback,
    name,
    slug,
    useWhen,
    parameters,
    steps,
    successCheck: redactSecrets(String(parsed.successCheck || fallback.successCheck)).trim() || fallback.successCheck,
    stopRules: [...new Set(stopRules)],
    source: 'llm',
  };
}

export function renderTeachDraftToSkillMarkdown(draft: TeachSkillDraft): { name: string; description: string; body: string } {
  const cleanName = (draft.name || draft.slug || 'Taught task').trim();
  const slug = slugifySkillName(draft.slug || cleanName);
  const rawDesc = (draft.useWhen || `Use this when the user asks to run ${cleanName}.`).replace(/\s+/g, ' ').trim();
  const description = (rawDesc.length >= 10 ? rawDesc : `Use this when running ${cleanName}.`).slice(0, 900);

  const paramLines = draft.parameters.length
    ? draft.parameters.map(
        (p) =>
          `- \`{${p.name}}\` (${p.required ? 'required' : 'optional'})${p.description ? `: ${p.description}` : ''}${p.example ? ` (example: \`${p.example}\`)` : ''}`,
      )
    : ['- None (no variable inputs required).'];

  const stepLines = draft.steps.map((st, idx) => {
    const labelHint = st.target?.label ? ` [target: ${st.target.role ? `${st.target.role} ` : ''}"${st.target.label}"]` : '';
    const sensitiveTag = st.sensitive ? ` [ASK FIRST${st.sensitiveReason ? `: ${st.sensitiveReason}` : ''}]` : '';
    const lines = [`${idx + 1}. ${redactSecrets(st.intent)}${labelHint}${sensitiveTag}`];
    if (st.expectedState) lines.push(`   - Check: ${redactSecrets(st.expectedState)}`);
    return lines.join('\n');
  });

  const stopLines = (draft.stopRules.length ? draft.stopRules : ['Ask before sending, deleting, paying, or publishing.']).map(
    (r) => `- ${redactSecrets(r)}`,
  );

  const body = [
    `# ${cleanName}`,
    '',
    '## When to use',
    description,
    '',
    '## Parameters',
    ...paramLines,
    '',
    '## Steps',
    ...(stepLines.length ? stepLines : ['1. Complete the requested task step by step.']),
    '',
    '## Check before finishing',
    `- ${redactSecrets(draft.successCheck || 'Verify the final result matches the expected outcome.')}`,
    '',
    '## Ask first & stop rules',
    ...stopLines,
  ]
    .join('\n')
    .trim();

  return {
    name: slug,
    description: redactSecrets(description),
    body: redactSecrets(body),
  };
}
