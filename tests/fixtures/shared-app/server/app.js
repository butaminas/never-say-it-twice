import { existsSync } from 'node:fs';
import { assets } from './assets.js';
import { listChecks } from './api/checks.js';
import { API_REVISION } from './api/revision.js';

const dbPath = process.env.DB_PATH || 'data/app.sqlite';

const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

// Routes a request to a handler. Returns { status, headers, body }.
export function route(method, rawUrl) {
  const url = new URL(rawUrl, 'http://localhost');

  if (method === 'GET' && url.pathname === '/api/checks') {
    return json(200, listChecks(Object.fromEntries(url.searchParams)));
  }
  if (method === 'GET' && url.pathname === '/health') {
    return json(200, { database: existsSync(dbPath) ? 'ok' : 'missing' });
  }

  const asset = assets.get(url.pathname === '/' ? '/index.html' : url.pathname);
  if (method === 'GET' && asset) {
    const ext = url.pathname === '/' ? '.html' : url.pathname.slice(url.pathname.lastIndexOf('.'));
    return { status: 200, headers: { 'content-type': contentTypes[ext] ?? 'application/octet-stream' }, body: asset };
  }

  return json(404, { error: 'not found' });
}

function json(status, data) {
  return {
    status,
    headers: { 'content-type': 'application/json', 'x-api-revision': String(API_REVISION) },
    body: JSON.stringify(data),
  };
}
