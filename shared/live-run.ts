/** One bot at work, as the app hands it to a window that opens in the middle of it. */
export interface LiveRun<Trace = unknown> {
  threadId: string;
  /** When the job started, so every window shows the same time. */
  startedAt: number;
  trace: Trace;
  /** The reply so far. */
  text: string;
  /** A lead at work while its chat stays free to write in. */
  background: boolean;
}
