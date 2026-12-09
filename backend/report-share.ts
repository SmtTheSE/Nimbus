/**
 * "Anyone with the link" for reports: uploads a stored report page to the Nimbus share service and
 * keeps the link and its delete token with the report, so the person can turn the link off later.
 *
 * Each Nimbus install has a random key (<dataDir>/share-key, readable only by this user). The service
 * only uses it for its daily limit; it says nothing about who the person is.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { shareServiceUrl } from '../shared/share-config.ts';
import type { ReportStore } from './reports.ts';

export interface ReportShare {
  url: string;
  slug: string;
  deleteToken: string;
  sharedAt: string;
  revision?: number;
  contentHash?: string;
}

export type ShareResult = { ok: true; url: string } | { ok: false; error: string };

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export class ReportSharing {
  private reports: ReportStore;
  private dataDir: string;
  private publishing = new Set<string>();
  private opts: { serviceUrl?: () => string; fetch?: FetchLike };

  constructor(reports: ReportStore, dataDir: string, opts: { serviceUrl?: () => string; fetch?: FetchLike } = {}) {
    this.reports = reports;
    this.dataDir = dataDir;
    this.opts = opts;
  }

  private service(): string {
    return (this.opts.serviceUrl || shareServiceUrl)();
  }

  private request: FetchLike = (url, init) => (this.opts.fetch || (fetch as unknown as FetchLike))(url, { ...init, signal: AbortSignal.timeout(20000) });

  /** This install's key, made once. */
  installKey(): string {
    const file = path.join(this.dataDir, 'share-key');
    try {
      const key = fs.readFileSync(file, 'utf8').trim();
      if (/^[A-Za-z0-9_-]{32,}$/.test(key)) return key;
    } catch {
      /* first share on this computer */
    }
    const key = crypto.randomBytes(24).toString('base64url');
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(file, `${key}\n`, { mode: 0o600 });
    return key;
  }

  available(): boolean {
    return !!this.service();
  }

  /** Makes the link, or returns the one the report already has. */
  async share(id: string): Promise<ShareResult> {
    const report = this.reports.get(id);
    const html = report ? this.reports.html(id) : null;
    if (!report || !html) return { ok: false, error: 'This report is gone.' };
    if (report.share?.url) return { ok: true, url: report.share.url };
    const service = this.service();
    if (!service) return { ok: false, error: "Share links aren't set up in this version of Nimbus yet. Save the PDF and send it instead." };
    let res;
    try {
      res = await this.request(`${service}/api/pages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.installKey()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: report.title, html }),
      });
    } catch {
      return { ok: false, error: "Couldn't reach the share service. Check your internet connection and try again." };
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || typeof body?.url !== 'string' || !body.url.startsWith(`${service}/r/`)) return { ok: false, error: body?.error || `The share service said no (${res.status}).` };
    this.reports.setShare(id, { url: body.url, slug: String(body.slug), deleteToken: String(body.deleteToken), sharedAt: new Date().toISOString(),
      revision: report.revision ?? 1, contentHash: crypto.createHash('sha256').update(html).digest('hex') });
    return { ok: true, url: body.url };
  }

  /** Public readers get the explicitly published revision at the same URL. */
  async publishRevision(id: string): Promise<{ ok: boolean; error?: string }> {
    if (this.publishing.has(id)) return { ok: false, error: 'A revision is already being published.' };
    const report = this.reports.get(id);
    const share = report?.share;
    if (!report || !share) return { ok: false, error: 'Share this report before publishing a revision.' };
    const revision = report.revision ?? 1;
    if (revision <= (share.revision ?? 1)) return { ok: true };
    const html = this.reports.html(id, revision);
    if (!html) return { ok: false, error: 'This revision is unavailable.' };

    this.publishing.add(id);
    try {
      const origin = new URL(share.url).origin;
      const digest = crypto.createHash('sha256').update(html).digest('hex');
      const res = await this.request(`${origin}/api/pages/${encodeURIComponent(share.slug)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${share.deleteToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: report.title, html, expectedDigest: share.contentHash }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 404 || res.status === 405) return { ok: false, error: 'This share service has not enabled link updates, or the shared link is gone.' };
        return { ok: false, error: body?.error || 'Could not publish this revision.' };
      }
      if (this.reports.get(id)?.share?.deleteToken === share.deleteToken) {
        this.reports.setShare(id, { ...share, revision, contentHash: digest });
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not confirm the published revision. Try publishing the same revision again.' };
    } finally {
      this.publishing.delete(id);
    }
  }

  /** Turns the link off. A link the service no longer has counts as off. */
  async unshare(id: string): Promise<{ ok: boolean; error?: string }> {
    if (this.publishing.has(id)) return { ok: false, error: 'Wait for the current revision to finish publishing.' };
    const report = this.reports.get(id);
    if (!report?.share) return { ok: true };
    const service = new URL(report.share.url).origin;
    let res;
    try {
      res = await this.request(`${service}/api/pages/${encodeURIComponent(report.share.slug)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${report.share.deleteToken}` } });
    } catch {
      return { ok: false, error: "Couldn't reach the share service, so the link is still on. Try again." };
    }
    if (!res.ok && res.status !== 404) return { ok: false, error: `The share service said no (${res.status}). The link is still on.` };
    this.reports.setShare(id, null);
    return { ok: true };
  }
}
