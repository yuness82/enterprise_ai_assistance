import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const API_PORT = 3000;
const WEB_PORT = 8080;

const apiProc = spawn(process.execPath, ['apps/ai-api/dist/src/main.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(API_PORT) },
  stdio: 'inherit',
});

apiProc.on('exit', (code) => {
  console.error(`ai-api exited with code ${code}`);
  process.exit(code ?? 1);
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath.startsWith('/api/')) {
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: API_PORT,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (err) => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `API starting or unavailable: ${err.message}` }));
    });
    req.pipe(proxyReq);
    return;
  }

  let filePath;
  if (urlPath.startsWith('/widget/')) {
    const rel = urlPath.replace('/widget/', '') || 'assistant.js';
    filePath = path.join(ROOT, 'apps', 'ai-widget', 'dist', rel);
  } else {
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
    filePath = path.join(ROOT, 'apps', 'ai-admin', rel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(ROOT, 'apps', 'ai-admin', 'index.html');
    }
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(WEB_PORT, '127.0.0.1', () => {
  console.log(`Enterprise AI Assistant Preview running at http://localhost:${WEB_PORT}`);
});
