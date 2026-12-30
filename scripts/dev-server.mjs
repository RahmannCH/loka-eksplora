import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC_ROOT = process.argv.includes('--dist') ? path.join(ROOT, 'dist') : ROOT;
const PORT = Number(process.env.PORT ?? 49270);

const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': CSP_HEADER,
  'X-Robots-Tag': 'noindex, nofollow'
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > 1024 * 64) {
        settled = true;
        req.pause();
        const err = new Error('Ukuran payload melebihi batas 64KB.');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf-8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Format JSON pada body request tidak valid.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function applySecurityHeaders(res) {
  for (const [key, val] of Object.entries(SECURITY_HEADERS)) {
    if (!res.hasHeader(key)) {
      res.setHeader(key, val);
    }
  }
}

function wrapRes(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (obj) => {
    if (!res.headersSent) {
      applySecurityHeaders(res);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

const server = createServer(async (req, res) => {
  wrapRes(res);
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  } catch {
    applySecurityHeaders(res);
    res.status(400).end('Bad Request');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    applySecurityHeaders(res);
    res.status(400).end('Bad Request');
    return;
  }

  // Block hidden dot-files / dot-directories (.env*, .git*, .local-*-store.json, etc.)
  const segments = pathname.split('/').filter(Boolean);
  if (segments.some((seg) => seg.startsWith('.') || seg.includes('\\'))) {
    res.writeHead(403, {
      'Content-Type': 'text/plain; charset=utf-8',
      ...SECURITY_HEADERS
    });
    res.end('403 Forbidden');
    return;
  }

  // Route /api/* directly to Vercel-compatible handlers
  if (pathname.startsWith('/api/')) {
    const name = pathname.replace(/^\/api\//, '').replace(/[^a-zA-Z0-9_-]/g, '');
    const handlerPath = path.join(ROOT, 'api', `${name}.js`);
    if (!name || !existsSync(handlerPath)) {
      res.status(404).json({ ok: false, error: 'Endpoint API tidak ditemukan.' });
      return;
    }
    try {
      if (!res.hasHeader('Cache-Control')) {
        res.setHeader('Cache-Control', 'no-store');
      }
      if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT' || req.method === 'DELETE') {
        req.body = await readBody(req);
      }
      const mod = await import(pathToFileURL(handlerPath).href);
      await mod.default(req, res);
    } catch (err) {
      if (!res.headersSent) {
        if (err?.statusCode === 400 || err?.statusCode === 413) {
          if (err.statusCode === 413) {
            res.setHeader('Connection', 'close');
          }
          res.status(err.statusCode).json({ ok: false, error: err.message });
          return;
        }
        console.error('[dev-server]', err);
        res.status(500).json({ ok: false, error: 'Kesalahan server internal.' });
      }
    }
    return;
  }

  // Static files with cleanUrls parity
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (rel === 'admin' || rel === 'admin/') rel = 'admin/index.html';

  let filePath = path.resolve(STATIC_ROOT, rel);
  if (
    filePath.startsWith(`${STATIC_ROOT}${path.sep}`) &&
    (!existsSync(filePath) || !statSync(filePath).isFile()) &&
    !path.extname(rel)
  ) {
    const htmlCandidate = path.resolve(STATIC_ROOT, `${rel}.html`);
    if (htmlCandidate.startsWith(`${STATIC_ROOT}${path.sep}`) && existsSync(htmlCandidate) && statSync(htmlCandidate).isFile()) {
      filePath = htmlCandidate;
    }
  }

  if (!filePath.startsWith(`${STATIC_ROOT}${path.sep}`) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    const notFound = path.join(STATIC_ROOT, '404.html');
    res.writeHead(404, {
      'Content-Type': 'text/html; charset=utf-8',
      ...SECURITY_HEADERS
    });
    if (existsSync(notFound)) {
      createReadStream(notFound).pipe(res);
    } else {
      res.end('<h1>404 Halaman Tidak Ditemukan</h1>');
    }
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    ...SECURITY_HEADERS
  });
  createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[LokaEksplora] Server aktif di http://127.0.0.1:${PORT} (root: ${path.basename(STATIC_ROOT)})`);
});
