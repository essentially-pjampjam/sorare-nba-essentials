// Shows the homepage with a switcher for its looks, on this computer only: node web/home/lab/serve.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const here = import.meta.dirname, site = join(here, '..', 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const file = path === '/lab' ? join(here, 'index.html') : join(site, normalize(path === '/' ? '/index.html' : path));
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('Not here'); }
}).listen(5222, '127.0.0.1', () => console.log('http://localhost:5222/lab'));
