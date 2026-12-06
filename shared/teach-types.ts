/**
 * Shared types for "Teach a Task" (record once -> segment -> review -> intent replay -> iterate).
 * Pure TypeScript interfaces only; safe to import from renderer, backend, and tests.
 */

export interface TeachFrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TeachElementMeta {
  role: string;
  subrole?: string | null;
  label: string;
  title?: string | null;
  description?: string | null;
  identifier?: string | null;
  roleDescription?: string | null;
  frame?: TeachFrameRect | null;
  secure?: boolean;
}

export type TeachEvent =
  | {
      t: number;
      type: 'click';
      button: 'left' | 'right' | 'other';
      clickCount: number;
      x: number;
      y: number;
      modifiers?: string[];
      app: string;
      bundleId?: string | null;
      windowTitle?: string | null;
      url?: string | null;
      element?: TeachElementMeta | null;
      frame?: string | null;
    }
  | {
      t: number;
      type: 'key';
      key: string;
      chars?: string | null;
      keyCode?: number;
      modifiers?: string[];
      app: string;
      bundleId?: string | null;
      windowTitle?: string | null;
      url?: string | null;
      element?: TeachElementMeta | null;
    }
  | {
      t: number;
      type: 'secure_input';
      app: string;
      windowTitle?: string | null;
      url?: string | null;
      element?: TeachElementMeta | null;
      redacted: true;
    }
  | {
      t: number;
      type: 'scroll';
      dx: number;
      dy: number;
      x?: number;
      y?: number;
      app: string;
      windowTitle?: string | null;
      url?: string | null;
    }
  | {
      t: number;
      type: 'app_switch';
      app: string;
      bundleId?: string | null;
      windowTitle?: string | null;
      url?: string | null;
      frame?: string | null;
    }
  | {
      t: number;
      type: 'url_change';
      app: string;
      windowTitle?: string | null;
      url: string;
      frame?: string | null;
    }
  | {
      t: number;
      type: 'pause' | 'resume';
    }
  | {
      t: number;
      type: 'sensitive_app_blocked';
      app: string;
    };

export interface TranscriptSegment {
  tStart: number;
  tEnd: number;
  text: string;
}

export interface SegmentedAction {
  kind: 'click' | 'type' | 'shortcut' | 'enter' | 'scroll' | 'app_switch' | 'url_change' | 'secure_input';
  t: number;
  app: string;
  windowTitle?: string | null;
  url?: string | null;
  element?: TeachElementMeta | null;
  text?: string;
  shortcut?: string;
  button?: string;
  clickCount?: number;
  x?: number;
  y?: number;
  frame?: string | null;
}

export interface SegmentedStep {
  id: string;
  index: number;
  startT: number;
  endT: number;
  app: string;
  bundleId?: string | null;
  windowTitle?: string | null;
  url?: string | null;
  summary: string;
  actions: SegmentedAction[];
  primaryElement?: TeachElementMeta | null;
  typedText?: string | null;
  shortcut?: string | null;
  keyframe?: string | null;
  postKeyframe?: string | null;
  narration?: string | null;
  sensitiveHint: boolean;
  sensitiveReason?: string | null;
  candidateParams: Array<{ literal: string; suggestedName: string; kind: string }>;
}

export interface TeachParameter {
  name: string;
  label: string;
  example: string;
  description: string;
  required: boolean;
}

export interface TeachSkillStep {
  id: string;
  intent: string;
  app?: string;
  url?: string;
  action: 'click' | 'type' | 'shortcut' | 'open_url' | 'open_app' | 'wait' | 'other';
  target?: {
    role?: string;
    label?: string;
    description?: string;
    identifier?: string;
    fallbackCoords?: { x: number; y: number };
  };
  valueTemplate?: string;
  expectedState: string;
  sensitive?: boolean;
  sensitiveReason?: string;
  keyframe?: string;
}

export interface TeachSkillDraft {
  sessionId?: string;
  name: string;
  slug: string;
  useWhen: string;
  parameters: TeachParameter[];
  steps: TeachSkillStep[];
  successCheck: string;
  stopRules: string[];
  deleteRawOnSave?: boolean;
  rawEventCount?: number;
  transcript?: string;
  source?: 'llm' | 'heuristic';
  note?: string;
}

export interface TeachSkillMeta {
  version: number;
  useWhen: string;
  parameters: TeachParameter[];
  steps: TeachSkillStep[];
  successCheck: string;
  stopRules: string[];
  keyframes: string[];
  updatedAt: string;
}

export interface TeachSessionStatus {
  state: 'idle' | 'recording' | 'paused' | 'processing' | 'review';
  sessionId: string | null;
  title: string;
  startedAt: string | null;
  elapsedMs: number;
  eventCount: number;
  keyframeCount: number;
  micEnabled: boolean;
  lowFpsEnabled: boolean;
  stopHotkey: string;
  pauseHotkey: string;
  error?: string | null;
}

export interface TeachPermissionsStatus {
  platform: string;
  screenRecording: boolean;
  accessibility: boolean;
  inputMonitoring: boolean;
  microphone: boolean;
  microphoneStatus: string;
  ready: boolean;
}

export interface SkillVersionEntry {
  id: string;
  version: number;
  createdAt: string;
  note: string;
  name: string;
  description: string;
  body: string;
  meta?: TeachSkillMeta | null;
}

export interface SkillRunLogEntry {
  id: string;
  skillName: string;
  threadId: string;
  startedAt: string;
  finishedAt: string;
  status: 'succeeded' | 'failed' | 'stopped';
  failedStep?: string | null;
  error?: string | null;
  screenshotPath?: string | null;
}
