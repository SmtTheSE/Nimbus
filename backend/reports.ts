// The report record is authoritative. Browser exports are made from its current revision.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseReportSpec, renderReportHtml, reportLink, extractReports, reportAsText, REPORT_OFFER } from '../shared/report.ts';
import type { ReportSpec } from '../shared/report.ts';
import type { ReportShare } from './report-share.ts';
import { renameRetryingSync } from './durable-file.ts';

export interface ReportMeta {
  id: string;
  title: string;
  createdAt: string;
  projectId: string | null;
  threadId: string | null;
  updatedAt?: string;
  revision?: number;
}

export interface StoredReport extends ReportMeta {
  spec: ReportSpec;
  lastRefreshRunId?: string;
  revisions?: ReportRevision[];
  /** Set while "Anyone with the link" is on. */
  share?: ReportShare | null;
}

interface ReportRevision {
  revision: number;
  updatedAt: string;
  spec: ReportSpec;
}

const HISTORY_LIMIT = 10;
const ID = /^rep_[a-z0-9]{12}$/;

export class ReportStore {
  readonly dir: string;

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'reports');
  }

  private folder(id: string): string {
    if (!ID.test(id)) throw new Error('No such report.');
    return path.join(this.dir, id);
  }

  save(spec: ReportSpec, { projectId = null, threadId = null }: { projectId?: string | null; threadId?: string | null } = {}): StoredReport {
    const checked = parseReportSpec(spec);
    const id = `rep_${crypto.randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(12, '0').slice(0, 12)}`;
    const report: StoredReport = { id, title: checked.title, createdAt: new Date().toISOString(), projectId, threadId, spec: checked };
    const dir = this.folder(id);
    fs.mkdirSync(dir, { recursive: true });
    this.writeRecord(report);
    fs.writeFileSync(path.join(dir, 'index.html'), renderReportHtml(checked, { createdAt: report.createdAt }));
    return report;
  }

  get(id: string): StoredReport | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.folder(id), 'report.json'), 'utf8')) as StoredReport;
    } catch {
      return null;
    }
  }

  private writeRecord(report: StoredReport): void {
    const file = path.join(this.folder(report.id), 'report.json');
    const temp = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify(report, null, 2), { mode: 0o600, flag: 'wx', flush: true });
      renameRetryingSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  /** Records the public link (or its removal) with the report. */
  setShare(id: string, share: ReportShare | null): void {
    const report = this.get(id);
    if (!report) throw new Error('No such report.');
    const next: StoredReport = { ...report, share };
    if (!share) delete next.share;
    this.writeRecord(next);
  }

  refreshFromReply(id: string, projectId: string, runId: string, reply: string, preview = false): string {
    const report = this.get(id);
    if (!report || report.projectId !== projectId) throw new Error('The report linked to this routine is unavailable.');
    const { text, reports, errors } = extractReports(reply);
    if (reports.length !== 1 || errors.length) throw new Error('The routine did not return one valid report. The previous revision is still available.');
    const spec = reports[0];
    if (preview) return [text, reportAsText(spec), 'Test preview. The linked report is unchanged.'].filter(Boolean).join('\n\n');
    if (report.lastRefreshRunId !== runId) {
      const previous = { revision: report.revision ?? 1, updatedAt: report.updatedAt ?? report.createdAt, spec: report.spec };
      this.writeRecord({
        ...report,
        title: spec.title,
        spec,
        revision: previous.revision + 1,
        updatedAt: new Date().toISOString(),
        lastRefreshRunId: runId,
        revisions: [previous, ...(report.revisions || [])].slice(0, HISTORY_LIMIT),
      });
    }
    return [text, reportLink(id, spec.title)].filter(Boolean).join('\n\n');
  }

  /** Materialize the latest revision for browser opens. The chat link always uses the record ID. */
  htmlPath(id: string): string | null {
    const html = this.html(id);
    if (!html) return null;
    const file = path.join(this.folder(id), 'index.html');
    fs.writeFileSync(file, html, { mode: 0o600 });
    return file;
  }

  html(id: string, revision?: number): string | null {
    const report = this.get(id);
    if (!report) return null;
    const snapshot = revision === undefined || revision === (report.revision ?? 1)
      ? { spec: report.spec, updatedAt: report.updatedAt ?? report.createdAt }
      : report.revisions?.find((item) => item.revision === revision);
    return snapshot ? renderReportHtml(snapshot.spec, { createdAt: snapshot.updatedAt }) : null;
  }

  list(): ReportMeta[] {
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.dir).filter((n) => ID.test(n));
    } catch {
      return [];
    }
    return names
      .map((n) => this.get(n))
      .filter((r): r is StoredReport => !!r)
      .map(({ id, title, createdAt, updatedAt, revision, projectId, threadId }) => ({ id, title, createdAt, updatedAt, revision, projectId, threadId }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  remove(id: string): boolean {
    try {
      fs.rmSync(this.folder(id), { recursive: true, force: true });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * A bot's reply with its report blocks stored and swapped for "Open report" links. A broken block
   * is named in one plain line instead of silently disappearing.
   */
  publishFromReply(reply: string, where: { projectId?: string | null; threadId?: string | null; asked?: boolean } = {}): { text: string; reports: StoredReport[] } {
    if (!reply.includes('```nimbus-report')) return { text: reply, reports: [] };
    const { text, reports, errors } = extractReports(reply);
    // Not asked for: the content stays in chat as text, and the user is offered the drawn page once.
    if (where.asked === false) {
      const body = [text, ...reports.map(reportAsText)].filter(Boolean).join('\n\n');
      return { text: reports.length ? `${body}\n\n${REPORT_OFFER}` : body, reports: [] };
    }
    const saved = reports.map((spec) => this.save(spec, where));
    const lines = [text, ...saved.map((r) => reportLink(r.id, r.title)), ...errors.map((e) => `I couldn't draw the report: ${e}`)].filter(Boolean);
    return { text: lines.join('\n\n'), reports: saved };
  }
}
