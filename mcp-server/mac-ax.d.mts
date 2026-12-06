export function helperSourcePath(): string;
export function ensureMacTeachHelper(dataDir?: string): Promise<string>;
export function checkMacTeachPermissions(
  dataDir?: string,
  opts?: { requestInput?: boolean },
): Promise<{ accessibility: boolean; inputMonitoring: boolean; screenRecording: boolean }>;

export interface AxElementMatch {
  index: number;
  role: string;
  subrole?: string;
  label: string;
  title?: string;
  description?: string;
  identifier?: string;
  roleDescription?: string;
  enabled?: boolean;
  focused?: boolean;
  secure?: boolean;
  frame?: { x: number; y: number; w: number; h: number };
  center?: { x: number; y: number };
}

export function findAxElements(
  dataDir?: string,
  query?: {
    app?: string;
    query?: string;
    label?: string;
    role?: string;
    identifier?: string;
    maxResults?: number;
    inspectState?: boolean;
  },
): Promise<{
  ok: boolean;
  unsupported?: boolean;
  app?: string;
  bundleId?: string;
  windowTitle?: string;
  url?: string;
  focusedElement?: Record<string, unknown>;
  elements?: AxElementMatch[];
  error?: string;
}>;

export function performAxAction(
  dataDir?: string,
  actionInput?: {
    action?: 'press' | 'focus' | 'set_value' | 'select';
    app?: string;
    label?: string;
    role?: string;
    query?: string;
    identifier?: string;
    index?: number;
    value?: string;
  },
): Promise<{
  ok: boolean;
  unsupported?: boolean;
  method?: 'ax_press' | 'ax_focus' | 'ax_set_value' | 'ax_select' | 'needs_click_fallback';
  fallbackCenter?: { x: number; y: number };
  app?: string;
  windowTitle?: string;
  element?: AxElementMatch;
  error?: string;
}>;

export interface TeachWatcherHandle {
  child: unknown;
  pause: () => void;
  resume: () => void;
  stop: () => Promise<void>;
  onEvent: (fn: (ev: Record<string, unknown>) => void) => () => void;
  onExit: (fn: (info: { code: number | null; signal: string | null }) => void) => () => void;
}

export function spawnTeachWatcher(
  dataDir?: string,
  opts?: { ignorePid?: number; ignoreWindowTitle?: string },
): Promise<TeachWatcherHandle>;
