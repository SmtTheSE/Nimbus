import type { NimbusState } from "../types.ts";
export interface MadeFile {
  path: string;
  name: string;
  projectId: string;
  createdAt: string;
}
/** Only successful writes and assistant-owned attachments; never files merely read or attached by a user. */
export function madeFiles(state: Pick<NimbusState, "threads">): MadeFile[] {
  const files = new Map<string, MadeFile>();
  for (const thread of state.threads)
    for (const message of thread.messages) {
      if (message.role !== "assistant") continue;
      const paths = (message.attachments || []).map((file) => file.path);
      for (const step of message.orchestration?.steps || []) {
        if (
          step.status !== "done" ||
          !/(?:os_fs_write|write_to_file|write_file|create_file)$/.test(
            step.toolName,
          )
        )
          continue;
        const path =
          step.args.filePath ?? step.args.TargetFile ?? step.args.path;
        if (typeof path === "string") paths.push(path);
      }
      for (const path of paths) {
        if (!path) continue;
        const item = {
          path,
          name: path.split(/[\\/]/).pop() || path,
          projectId: thread.projectId,
          createdAt: message.createdAt,
        };
        if ((files.get(path)?.createdAt || "") <= item.createdAt)
          files.set(path, item);
      }
    }
  return [...files.values()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}
