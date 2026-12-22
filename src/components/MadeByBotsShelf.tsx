import { createPortal } from "react-dom";
import React, { useEffect, useMemo, useState } from "react";
import type { NimbusState } from "../types";
import { madeFiles } from "../lib/madeFiles";
import { ReportViewer } from "./ReportViewer";
import { Skeleton } from "./Skeleton";
import { showToast } from "./Toast";

type Report = {
  id: string;
  title: string;
  createdAt: string;
  projectId: string | null;
};
export function age(date: string) {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(date)) / 60000),
  );
  if (!Number.isFinite(minutes)) return "";
  return minutes < 1
    ? "just now"
    : minutes < 60
      ? `${minutes}m ago`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)}h ago`
        : `${Math.floor(minutes / 1440)}d ago`;
}
export function MadeByBotsShelf({
  onOpenFile,
}: {
  onOpenFile: (path: string) => void;
}) {
  const [state, setState] = useState<NimbusState | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reportId, setReportId] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    let request = 0;
    const loadReports = async () => {
      const current = ++request;
      try {
        const list = (await window.nimbus?.listReports?.()) || [];
        if (live && current === request) {
          setReports(list);
          setError("");
        }
      } catch {
        if (live)
          setError("Could not load reports. Reopen Files to try again.");
      }
    };
    void Promise.all([
      window.nimbus?.getBootstrap().then((data) => {
        if (live) setState(data.state);
      }),
      loadReports(),
    ])
      .catch(() => {
        if (live) setError("Could not load files. Reopen Files to try again.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    const off = window.nimbus?.onStateUpdate((next) => {
      setState(next);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void loadReports(), 250);
    });
    const clock = window.setInterval(() => tick((n) => n + 1), 60000);
    return () => {
      live = false;
      request++;
      off?.();
      window.clearTimeout(timer);
      window.clearInterval(clock);
    };
  }, []);
  const files = useMemo(() => (state ? madeFiles(state) : []), [state]);
  const items = [
    ...reports.map((report) => ({
      key: `report:${report.id}`,
      name: report.title,
      date: report.createdAt,
      bot: report.projectId,
      open: () => setReportId(report.id),
      kind: "Report",
    })),
    ...files.map((file) => ({
      key: `file:${file.path}`,
      name: file.name,
      date: file.createdAt,
      bot: file.projectId,
      open: () => onOpenFile(file.path),
      kind: "File",
    })),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return (
    <section
      className="space-y-2 border-b border-hairline pb-4"
      aria-label="Made by bots"
    >
      <h3 className="text-sm font-medium text-fg">Made by bots</h3>
      {loading ? (
        <Skeleton lines={2} label="Loading made files" />
      ) : (
        <>
          {error && (
            <p role="status" className="text-xs text-danger-text">
              {error}
            </p>
          )}
          {!items.length && !error && (
            <p className="text-xs text-fg-muted">Nothing made yet.</p>
          )}
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {items.map((item) => (
              <li key={item.key}>
                <button
                  onClick={item.open}
                  className="block w-full rounded-xl p-2 text-left hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="block truncate text-xs font-medium text-fg">
                    {item.name}
                  </span>
                  <span className="text-[11px] text-fg-muted">
                    {item.kind} ·{" "}
                    {state?.projects.find((bot) => bot.id === item.bot)?.name ||
                      "Nimbus"}{" "}
                    · {age(item.date)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {reportId &&
        createPortal(
          <ReportViewer
            id={reportId}
            onClose={() => setReportId(null)}
            onToast={(text) => {
              showToast({ text });
            }}
          />,
          document.body,
        )}
    </section>
  );
}
