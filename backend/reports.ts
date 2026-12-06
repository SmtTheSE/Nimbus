/**
 * Stored reports: <dataDir>/reports/<id>/report.json (the checked data) and index.html (the page).
 * The page is rendered once when the report is saved, so opening, saving and sharing all show the
 * same thing. Ids are random and checked, so an id can never reach outside the reports folder.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseReportSpec, renderReportHtml, reportLink, extractReports, reportAsText, REPORT_OFFER } from '../shared/report.ts';
import type { ReportSpec } from '../shared/report.ts';
import type { ReportShare } from './report-share.ts';

export interface ReportMeta {
  id: string;
  title: string;
  createdAt: string;
  projectId: string | null;
  threadId: string | null;
}

export interface StoredReport extends ReportMeta {
  spec: ReportSpec;
  /** Set while "Anyone with the link" is on. */
  share?: ReportShare | null;
}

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
    fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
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

  /** Records the public link (or its removal) with the report. */
  setShare(id: string, share: ReportShare | null): void {
    const report = this.get(id);
    if (!report) throw new Error('No such report.');
    const next: StoredReport = { ...report, share };
    if (!share) delete next.share;
    fs.writeFileSync(path.join(this.folder(id), 'report.json'), JSON.stringify(next, null, 2), { mode: 0o600 });
  }

  /** The page file, for opening in a browser or copying out. */
  htmlPath(id: string): string | null {
    try {
      const file = path.join(this.folder(id), 'index.html');
      return fs.existsSync(file) ? file : null;
    } catch {
      return null;
    }
  }

  html(id: string): string | null {
    const file = this.htmlPath(id);
    return file ? fs.readFileSync(file, 'utf8') : null;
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
      .map(({ spec: _spec, share: _share, ...meta }) => meta)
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
