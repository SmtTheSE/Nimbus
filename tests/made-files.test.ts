import { test } from "node:test";
import assert from "node:assert/strict";
import { madeFiles } from "../src/lib/madeFiles.ts";

test("made-files shelf includes successful writes and assistant attachments, excludes reads, failed writes and user attachments, newest file wins", () => {
  const message = (
    id: string,
    date: string,
    role: string,
    steps: any[] = [],
    attachments: any[] = [],
  ) => ({
    id,
    createdAt: date,
    role,
    content: "",
    attachments,
    orchestration: { steps },
  });
  const step = (toolName: string, status: string, path: string) => ({
    toolName,
    status,
    args: { filePath: path },
  });
  const state: any = {
    threads: [
      {
        projectId: "bot-a",
        messages: [
          message("user", "2026-12-01", "user", [], [{ path: "/input.txt" }]),
          message("old", "2026-12-02", "assistant", [
            step("os_fs_write", "done", "/output.txt"),
            step("os_fs_read", "done", "/read.txt"),
            step("os_fs_write", "error", "/failed.txt"),
            step("os_fs_write", "denied", "/denied.txt"),
          ]),
          message(
            "new",
            "2026-12-03",
            "assistant",
            [step("os_fs_write", "done", "/output.txt")],
            [{ path: "C:\\reports\\sheet.csv" }],
          ),
        ],
      },
    ],
  };
  const files = madeFiles(state);
  assert.equal(files.length, 2);
  assert.equal(
    files.find((f) => f.path === "/output.txt")?.createdAt,
    "2026-12-03",
  );
  assert.equal(files.find((f) => f.name === "sheet.csv")?.projectId, "bot-a");
});
