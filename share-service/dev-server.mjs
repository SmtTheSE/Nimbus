// Runs the share Worker on this computer, with a SQLite file standing in for Cloudflare D1.
// For trying sharing before deploying:  node share-service/dev-server.mjs   (then NIMBUS_SHARE_URL=http://127.0.0.1:8787)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { handle } from './src/worker.mjs';

const port = Number(process.env.PORT || 8787);
const file = process.env.SHARE_DB || path.join(import.meta.dirname, '.dev-share.sqlite');
const db = new DatabaseSync(file);
db.exec(fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8'));
const DB = {
  prepare(sql) {
    let args = [];
    const stmt = { bind: (...a) => ((args = a), stmt), first: async () => db.prepare(sql).get(...args) ?? null, run: async () => db.prepare(sql).run(...args) };
    return stmt;
  },
};

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: { ...req.headers, 'CF-Connecting-IP': req.socket.remoteAddress || '' }, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body });
    const response = await handle(request, { DB });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(port, '127.0.0.1', () => console.log(`Nimbus share service (dev) on http://127.0.0.1:${port}`));
