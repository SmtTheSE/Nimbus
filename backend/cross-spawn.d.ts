declare module 'cross-spawn' {
  import type { ChildProcessWithoutNullStreams, SpawnOptions } from "node:child_process";
  function spawn(command: string, args?: readonly string[], options?: SpawnOptions): ChildProcessWithoutNullStreams;
  export default spawn;
}
