export interface DevServerHandle {
  port: number;
  url: string;
  wsUrl: string;
  close(): Promise<void>;
}

export function startDevServer(opts?: {
  port?: number;
  dbFile?: string;
  idleTimeoutMs?: number;
  authTimeoutMs?: number;
  env?: Record<string, string>;
}): Promise<DevServerHandle>;
