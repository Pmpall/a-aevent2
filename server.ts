import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clerkMiddleware, getAuth } from '@clerk/express';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const PYTHON_PORT = Number(process.env.PYTHON_BACKEND_PORT || '8001') || 8001;
const PYTHON_BASE_URL = `http://127.0.0.1:${PYTHON_PORT}`;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE_NAME = 'aa_client_session';
const SESSION_MAX_AGE_SECONDS = 86400;
const INTERNAL_GATEWAY_SECRET = crypto.randomBytes(24).toString('hex');
const CLERK_PUBLISHABLE_KEY = String(
  process.env.CLERK_PUBLISHABLE_KEY || process.env.VITE_CLERK_PUBLISHABLE_KEY || ''
).trim();
const CLERK_SECRET_KEY = String(process.env.CLERK_SECRET_KEY || '').trim();
const HAS_CLERK_SERVER =
  /^pk_(test|live)_[A-Za-z0-9_=-]{10,}$/.test(CLERK_PUBLISHABLE_KEY) &&
  /^sk_(test|live)_[A-Za-z0-9_=-]{10,}$/.test(CLERK_SECRET_KEY);

let pythonProc: ChildProcess | null = null;
let shuttingDown = false;

function parseSessionCookie(cookieHeader: string | undefined): string {
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const rawValue = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }
  return '';
}

function buildSessionCookie(token: string, req: Request, maxAgeSeconds: number): string {
  const isHttps =
    req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  const base = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${maxAgeSeconds}`;
  if (isHttps) {
    return `${base}; Secure; SameSite=None; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

function isSameOriginMutationAllowed(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.length > 0) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (expectedHost && originHost === expectedHost) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

async function isPythonHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${PYTHON_BASE_URL}/api/health`);
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; backend?: string };
    return Boolean(data?.ok && data?.backend === 'python');
  } catch {
    return false;
  }
}

async function waitForPythonReady(timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPythonHealthy()) return;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}

function startPythonBackend(): void {
  if (shuttingDown) return;
  pythonProc = spawn('python3', ['-m', 'backend.app'], {
    cwd: __dirname,
    env: {
      ...process.env,
      PYTHON_BACKEND_PORT: String(PYTHON_PORT),
      INTERNAL_GATEWAY_SECRET,
      PYTHONUNBUFFERED: '1',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });

  pythonProc.on('exit', (code) => {
    pythonProc = null;
    if (!shuttingDown && code !== 0) {
      setTimeout(() => {
        void ensurePythonBackend();
      }, 600);
    }
  });
}

async function ensurePythonBackend(): Promise<void> {
  if (await isPythonHealthy()) {
    return;
  }
  startPythonBackend();
  await waitForPythonReady();
}

async function createServer(): Promise<void> {
  await ensurePythonBackend();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));
  if (HAS_CLERK_SERVER) {
    app.use(
      clerkMiddleware({
        publishableKey: CLERK_PUBLISHABLE_KEY,
        secretKey: CLERK_SECRET_KEY,
      })
    );
  }

  // Forward all /api/* requests to the Python backend service
  app.use('/api', async (req: Request, res: Response) => {
    try {
      const cookieToken = parseSessionCookie(req.headers.cookie);
      const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
      const clerkAuth = HAS_CLERK_SERVER ? getAuth(req) : null;

      if (req.path === '/auth/clerk-sync' && !HAS_CLERK_SERVER) {
        res.status(503).json({
          ok: false,
          error: 'Clerk server keys (CLERK_SECRET_KEY / CLERK_PUBLISHABLE_KEY) are not configured yet.',
        });
        return;
      }

      // CSRF protection on cookie-authenticated mutations
      if (
        isMutation &&
        cookieToken &&
        !req.headers.authorization &&
        !clerkAuth?.isAuthenticated &&
        !isSameOriginMutationAllowed(req)
      ) {
        res.status(403).json({
          ok: false,
          error: 'Cross-site request validation failed.',
        });
        return;
      }

      const targetUrl = `${PYTHON_BASE_URL}${req.originalUrl}`;
      const headers: Record<string, string> = {};
      if (req.headers.authorization) {
        headers.authorization = String(req.headers.authorization);
      } else if (cookieToken) {
        headers.authorization = `Bearer ${cookieToken}`;
      }
      if (clerkAuth?.isAuthenticated && clerkAuth.userId) {
        headers['x-clerk-user-id'] = clerkAuth.userId;
        headers['x-internal-gateway-secret'] = INTERNAL_GATEWAY_SECRET;
      }
      const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
        .split(',')[0]
        .trim();
      const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim();
      if (forwardedHost) {
        headers['x-public-origin'] = `${forwardedProto}://${forwardedHost}`;
      }
      if (req.headers['content-type']) {
        headers['content-type'] = String(req.headers['content-type']);
      } else if (isMutation) {
        headers['content-type'] = 'application/json';
      }

      const init: RequestInit = {
        method: req.method,
        headers,
      };
      if (isMutation) {
        init.body = JSON.stringify(req.body ?? {});
      }

      const upstream = await fetch(targetUrl, init);
      const text = await upstream.text();
      const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      res.setHeader('Cache-Control', upstream.headers.get('cache-control') || 'no-store');

      // Manage HttpOnly session cookies for client login/verification/logout
      const apiPath = req.path;
      if (apiPath === '/auth/logout') {
        res.setHeader('Set-Cookie', buildSessionCookie('', req, 0));
      } else if (
        upstream.ok &&
        (apiPath === '/auth/login' || apiPath === '/auth/verify-code')
      ) {
        try {
          const parsed = JSON.parse(text) as Record<string, unknown>;
          if (typeof parsed.token === 'string' && parsed.token.length > 0) {
            res.setHeader(
              'Set-Cookie',
              buildSessionCookie(parsed.token, req, SESSION_MAX_AGE_SECONDS)
            );
            const { token: _stripped, ...safePayload } = parsed;
            res.status(upstream.status).setHeader('Content-Type', contentType).json(safePayload);
            return;
          }
        } catch {
          // Fall through and forward raw response if not JSON
        }
      }

      res.status(upstream.status).setHeader('Content-Type', contentType).send(text);
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Python backend service is temporarily unavailable.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`A&A events server running on http://0.0.0.0:${PORT}`);
  });

  const cleanup = () => {
    shuttingDown = true;
    if (pythonProc && !pythonProc.killed) {
      pythonProc.kill('SIGTERM');
    }
    httpServer.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

void createServer();
