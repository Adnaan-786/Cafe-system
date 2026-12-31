import fs from 'node:fs';
import path from 'node:path';
import type { ServerResponse } from 'node:http';

const files: Record<string, [string, string]> = {
  '/admin': ['index.html', 'text/html; charset=utf-8'],
  '/admin/': ['index.html', 'text/html; charset=utf-8'],
  '/admin/admin.css': ['admin.css', 'text/css; charset=utf-8'],
  '/admin/admin.js': ['admin.js', 'text/javascript; charset=utf-8'],
};

export function serveAdminPage(response: ServerResponse, pathname: string): boolean {
  const file = files[pathname];
  if (!file) return false;
  const candidates = [path.resolve(__dirname, '../../../admin'), path.resolve(__dirname, '../admin')];
  const directory = candidates.find((candidate) => fs.existsSync(path.join(candidate, 'index.html')));
  if (!directory) return false;
  const body = fs.readFileSync(path.join(directory, file[0]));
  response.writeHead(200, {
    'Content-Type': file[1],
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  response.end(body);
  return true;
}
