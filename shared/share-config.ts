/**
 * Where shared report links live: the Nimbus share service (share-service/, a free Cloudflare Worker).
 * Empty until the service is deployed; then set it to the Worker's address, e.g.
 * "https://nimbus-share.<your-name>.workers.dev". NIMBUS_SHARE_URL overrides it (for tests and dev).
 */
export const SHARE_SERVICE_URL = 'https://nimbus-share.nimbusapp.workers.dev';

export function shareServiceUrl(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): string {
  const url = (env.NIMBUS_SHARE_URL || SHARE_SERVICE_URL).trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(url) ? url : '';
}
