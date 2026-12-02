'use strict';

require('dotenv').config({ path: require('node:path').resolve(__dirname, '..', '.env') });

const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} = require('@aws-sdk/client-s3');

const app = express();
const PORT = Number(process.env.PORT || 3001);
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.LORIS_BACKEND_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'loris_session';
const SESSION_TTL_DAYS = Math.max(1, Math.min(30, Number(process.env.SESSION_TTL_DAYS || 14)));
const SESSION_IDLE_TIMEOUT_MINUTES = Math.max(1, Math.min(1440, Number(process.env.SESSION_IDLE_TIMEOUT_MINUTES || 30)));
const SESSION_IDLE_TIMEOUT_MS = SESSION_IDLE_TIMEOUT_MINUTES * 60 * 1000;
const SESSION_ENCRYPTION_KEY_HEX = process.env.SESSION_ENCRYPTION_KEY || '';
const SESSION_ENCRYPTION_KEY = /^[a-f0-9]{64}$/i.test(SESSION_ENCRYPTION_KEY_HEX)
  ? Buffer.from(SESSION_ENCRYPTION_KEY_HEX, 'hex') : null;
const allowedOrigins = new Set(
  (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
);

const OFFLINE_ACCESS_DAYS = Math.max(1, Number(process.env.OFFLINE_ACCESS_DAYS || 7));
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_FILES = 2;
const WINDOW_MS = 60 * 1000;
const rateBuckets = new Map();

const r2Config = {
  endpoint: process.env.R2_ENDPOINT,
  accessKeyId: process.env.R2_ACCESS_KEY_ID,
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
};
const r2Ready = Object.values(r2Config).every(Boolean);
const r2 = r2Ready
  ? new S3Client({
      region: 'auto',
      endpoint: r2Config.endpoint,
      credentials: {
        accessKeyId: r2Config.accessKeyId,
        secretAccessKey: r2Config.secretAccessKey,
      },
    })
  : null;

const bucketDefinitions = [
  { bucket: process.env.BUCKET_PDF, publicUrl: process.env.URL_PDF, extensions: ['.pdf'] },
  { bucket: process.env.BUCKET_EPUB, publicUrl: process.env.URL_EPUB, extensions: ['.epub'] },
  { bucket: process.env.BUCKET_AUDIO, publicUrl: process.env.URL_AUDIO, extensions: ['.mp3'] },
  { bucket: process.env.BUCKET_VIDEO, publicUrl: process.env.URL_VIDEO, extensions: ['.mp4'] },
  { bucket: process.env.BUCKET_IMAGE, publicUrl: process.env.URL_IMAGE, extensions: ['.jpg', '.jpeg', '.png'] },
];

app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);

// Security headers are set explicitly so the server does not require another runtime package.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cache-Control', 'no-store');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Fail closed: no wildcard CORS and no implicit localhost origin in production.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ error: 'Origin is not allowed.' });
  }
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, RateLimit-Remaining, Retry-After');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Organisation-Id');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '32kb' }));

function rateLimit({ limit, windowMs = WINDOW_MS, keyPrefix, keyGenerator }) {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const identity = typeof keyGenerator === 'function' ? keyGenerator(req) : ip;
    const key = `${keyPrefix}:${identity || ip}`;
    const now = Date.now();
    let entry = rateBuckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, entry);
    }
    entry.count += 1;
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - entry.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));
    if (entry.count > limit) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    next();
  };
}

// Periodically remove expired counters to keep the in-memory limiter bounded.
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateBuckets) {
    if (entry.resetAt <= now) rateBuckets.delete(key);
  }
}, 5 * 60 * 1000);
cleanupTimer.unref();

function requiredServerConfig(req, res, next) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(503).json({ error: 'Supabase server configuration is incomplete.' });
  }
  if (!r2Ready || !r2) {
    return res.status(503).json({ error: 'Cloudflare R2 server configuration is incomplete.' });
  }
  next();
}

async function supabaseRest(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase request failed (${response.status}).`);
  }
  return text ? JSON.parse(text) : null;
}

function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try { cookies[key] = decodeURIComponent(value); } catch { cookies[key] = value; }
  }
  return cookies;
}

function sessionCookieOptions(absoluteExpiresAt = Date.now() + SESSION_TTL_DAYS * 86400_000) {
  const remainingAbsoluteLifetime = Date.parse(absoluteExpiresAt) - Date.now();
  const maxAge = Math.max(0, Math.min(SESSION_IDLE_TIMEOUT_MS, remainingAbsoluteLifetime));
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api', maxAge };
}

function requireTrustedOrigin(req, res, next) {
  const origin = req.get('origin');

  if (!origin || !allowedOrigins.has(origin)) {
    return res.status(403).json({
      error: 'A trusted Origin header is required.'
    });
  }

  next();
}

function encryptSessionValue(value) {
  if (!SESSION_ENCRYPTION_KEY) throw new Error('SESSION_ENCRYPTION_KEY must be a 32-byte hexadecimal value.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}

function decryptSessionValue(payload) {
  if (!SESSION_ENCRYPTION_KEY) throw new Error('SESSION_ENCRYPTION_KEY must be a 32-byte hexadecimal value.');
  const [ivText, tagText, encryptedText] = String(payload || '').split('.');
  if (!ivText || !tagText || !encryptedText) throw new Error('Stored session data is invalid.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_ENCRYPTION_KEY, Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]).toString('utf8');
}

function sessionHash(rawSessionId) {
  return crypto.createHash('sha256').update(rawSessionId).digest('hex');
}

async function getSessionRecord(rawSessionId) {
  const query = new URLSearchParams({ select: '*', session_hash: `eq.${sessionHash(rawSessionId)}`, revoked_at: 'is.null', limit: '1' });
  const rows = await supabaseRest(`app_sessions?${query.toString()}`);
  return rows && rows[0] ? rows[0] : null;
}

async function updateSessionTokens(record, tokenData, lockOwner) {
  const now = Date.now();
  const absoluteExpiry = Date.parse(record.absolute_expires_at);
  const expiresIn = Number(tokenData.expires_in || 3600);

  const expiresAt = Math.min(
      now + expiresIn * 1000,
      absoluteExpiry
  );

  if (!Number.isFinite(absoluteExpiry) || expiresAt <= now) {
    throw new Error('Session has expired or has an invalid absolute expiry.');
  }

  // Generate each ciphertext only once. Reuse these exact values
  // if we need to verify whether a database update succeeded.
  const updatedValues = {
    access_token_ciphertext: encryptSessionValue(tokenData.access_token),
    refresh_token_ciphertext: encryptSessionValue(tokenData.refresh_token),
    expires_at: new Date(expiresAt).toISOString(),
    last_used_at: new Date(now).toISOString(),
    refresh_lock_owner: null,
    refresh_lock_until: null,
  };

  const query = new URLSearchParams({
    session_hash: `eq.${record.session_hash}`,
    revoked_at: 'is.null',
    refresh_lock_owner: `eq.${lockOwner}`,
  });

  try {
    const rows = await supabaseRest(
        `app_sessions?${query.toString()}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(updatedValues),
        }
    );

    if (!Array.isArray(rows) || rows.length !== 1) {
      throw new Error('Session token update did not affect exactly one row.');
    }

    return rows[0];
  } catch (error) {
    // The database might have committed the update even if the
    // response was lost. Check before treating it as a failure.
    const latest = await getSessionRecordFromHash(record.session_hash);

    if (
        latest &&
        latest.access_token_ciphertext === updatedValues.access_token_ciphertext &&
        latest.refresh_token_ciphertext === updatedValues.refresh_token_ciphertext &&
        latest.refresh_lock_owner === null &&
        latest.refresh_lock_until === null
    ) {
      return latest;
    }

    throw error;
  }
}

async function refreshSessionRecord(record, force = false) {
  const hash = record.session_hash;

  // Remember the original tokens so forced concurrent refresh
  // requests can recognise when another request has rotated them.
  const originalAccessCiphertext = record.access_token_ciphertext;
  const originalRefreshCiphertext = record.refresh_token_ciphertext;

  const waitDeadline = Date.now() + 125_000;
  const lockDuration = 120_000;

  let lockedRecord = null;
  let lockOwner = null;

  while (!lockedRecord) {
    const freshRecord = await getSessionRecordFromHash(hash);

    if (!freshRecord) {
      throw new Error('Session is revoked or unavailable.');
    }

    if (Date.parse(freshRecord.absolute_expires_at) <= Date.now()) {
      throw new Error('Session has reached its absolute expiry.');
    }

    // A normal authentication request does not need a refresh
    // if another request has already renewed the access token.
    if (
        !force &&
        Date.parse(freshRecord.expires_at) > Date.now() + 60_000
    ) {
      return freshRecord;
    }

    // A forced refresh request should also reuse the result of
    // another request that has already rotated the refresh token.
    if (
        force &&
        (
            freshRecord.access_token_ciphertext !== originalAccessCiphertext ||
            freshRecord.refresh_token_ciphertext !== originalRefreshCiphertext
        )
    ) {
      return freshRecord;
    }

    if (Date.now() >= waitDeadline) {
      throw new Error('Timed out waiting for the session refresh lock.');
    }

    lockOwner = crypto.randomUUID();

    const nowIso = new Date().toISOString();
    const lockUntil = new Date(Date.now() + lockDuration).toISOString();

    const lockQuery = new URLSearchParams({
      session_hash: `eq.${hash}`,
      revoked_at: 'is.null',
      absolute_expires_at: `gt.${nowIso}`,
      or: `(refresh_lock_until.is.null,refresh_lock_until.lt.${nowIso})`,
    });

    const lockRows = await supabaseRest(
        `app_sessions?${lockQuery.toString()}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            refresh_lock_owner: lockOwner,
            refresh_lock_until: lockUntil,
          }),
        }
    );

    if (Array.isArray(lockRows) && lockRows.length === 1) {
      lockedRecord = lockRows[0];
      break;
    }

    // Another backend instance owns the lock. Wait briefly,
    // then reread the session before trying again.
    await new Promise(resolve => setTimeout(resolve, 300));
  }

  try {
    const refreshToken = decryptSessionValue(
        lockedRecord.refresh_token_ciphertext
    );

    const response = await fetch(
        `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
        {
          method: 'POST',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            refresh_token: refreshToken,
          }),
        }
    );

    if (!response.ok) {
      throw new Error('Supabase refresh token was rejected.');
    }

    const tokenData = await response.json();

    if (!tokenData.access_token || !tokenData.refresh_token) {
      throw new Error('Supabase returned an incomplete refreshed session.');
    }

    // Persist the rotated tokens and release the lock atomically.

// Persist the rotated tokens and release the lock atomically.
    try {
      return await updateSessionTokens(
          lockedRecord,
          tokenData,
          lockOwner
      );
    } catch (persistError) {
      // Supabase may already have invalidated the old refresh token.
      // Revoke the session if the replacement could not be persisted.
      const revokeQuery = new URLSearchParams({
        session_hash: `eq.${hash}`,
        revoked_at: 'is.null',
        refresh_lock_owner: `eq.${lockOwner}`,
      });

      await supabaseRest(
          `app_sessions?${revokeQuery.toString()}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              revoked_at: new Date().toISOString(),
              refresh_lock_owner: null,
              refresh_lock_until: null,
            }),
          }
      );

      throw new Error(
          'Session revoked because refreshed tokens could not be persisted.'
      );
    }

  } finally {
    // Release only a lock still owned by this request.
    // If updateSessionTokens already cleared it, this is a no-op.
    const releaseQuery = new URLSearchParams({
      session_hash: `eq.${hash}`,
      revoked_at: 'is.null',
      refresh_lock_owner: `eq.${lockOwner}`,
    });

    await supabaseRest(
        `app_sessions?${releaseQuery.toString()}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            refresh_lock_owner: null,
            refresh_lock_until: null,
          }),
        }
    );
  }
}

async function getSessionRecordFromHash(hash) {
  const query = new URLSearchParams({
    select: '*',
    session_hash: `eq.${hash}`,
    revoked_at: 'is.null',
    limit: '1',
  });

  const rows = await supabaseRest(
      `app_sessions?${query.toString()}`
  );

  return rows && rows[0] ? rows[0] : null;
}

async function authenticate(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    let accessToken = match ? match[1] : '';
    let sessionRecord = null;
    if (!accessToken) {
      const unsafeMethod = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      if (unsafeMethod) {
        const origin = req.get('origin');
        if (!origin || !allowedOrigins.has(origin)) {
          return res.status(403).json({error: 'A trusted Origin header is required.'});
        }
      }
      const rawSessionId = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
      if (!rawSessionId || !/^[A-Za-z0-9_-]{40,100}$/.test(rawSessionId)) return res.status(401).json({ error: 'A valid session is required.' });
      sessionRecord = await getSessionRecord(rawSessionId);
      if (!sessionRecord || Date.parse(sessionRecord.absolute_expires_at) <= Date.now()) return res.status(401).json({ error: 'The session has expired. Please sign in again.' });
      const lastActivity = Date.parse(sessionRecord.last_used_at || sessionRecord.created_at);
      if (!Number.isFinite(lastActivity) || Date.now() - lastActivity >= SESSION_IDLE_TIMEOUT_MS) {
        return res.status(401).json({ error: 'Your session expired after inactivity. Please sign in again.' });
      }
      if (Date.parse(sessionRecord.expires_at) <= Date.now() + 60_000) sessionRecord = await refreshSessionRecord(sessionRecord);
      accessToken = decryptSessionValue(sessionRecord.access_token_ciphertext);
      req.sessionHash = sessionRecord.session_hash;
    }

    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return res.status(401).json({ error: 'The access token is invalid or expired.' });
    const user = await response.json();
    if (!user || !user.id) return res.status(401).json({ error: 'Unable to identify the authenticated user.' });
    if (sessionRecord) {
      const now = new Date();
      const rows = await supabaseRest(
        `app_sessions?session_hash=eq.${encodeURIComponent(sessionRecord.session_hash)}&revoked_at=is.null`,
        { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ last_used_at: now.toISOString() }) },
      );
      if (!Array.isArray(rows) || rows.length !== 1) return res.status(401).json({ error: 'Your session is no longer active. Please sign in again.' });
      res.cookie(SESSION_COOKIE_NAME, parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME], sessionCookieOptions(rows[0].absolute_expires_at));
    }
    req.authUser = user;
    req.accessToken = accessToken;
    next();
  } catch (error) {
    console.error('Authentication verification failed:', error.message);
    res.status(503).json({ error: 'Authentication verification is temporarily unavailable.' });
  }
}

async function requireSessionConfiguration(req, res, next) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !SESSION_ENCRYPTION_KEY) {
    return res.status(503).json({ error: 'Session authentication is not configured on the server.' });
  }
  next();
}


app.post(
  '/api/auth/forgot-password',
  rateLimit({ limit: 5, keyPrefix: 'auth-forgot-password' }),
  requireTrustedOrigin,
  async (req, res) => {
    try {
      const email =
        typeof req.body?.email === 'string'
          ? req.body.email.trim().toLowerCase()
          : '';

      if (
        !email ||
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ) {
        return res.status(400).json({
          error: 'Please provide a valid email address.',
        });
      }

      const origin = req.headers.origin;
      if (!origin || !allowedOrigins.has(origin)) {
        return res.status(403).json({
          error: 'Origin is not allowed.',
        });
      }

      const redirectTo = new URL('/reset-password', origin).toString();

      const response = await fetch(
        `${SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`,
        {
          method: 'POST',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email }),
        }
      );

      if (!response.ok) {
        console.error('Password recovery request failed:', response.status);
        return res.status(503).json({
          error: 'Unable to send reset instructions. Please try again.',
        });
      }

      return res.json({
        message: 'If an account exists for this email, password reset instructions will be sent.',
      });
    } catch (error) {
      console.error('Password recovery failed:', error.message);
      return res.status(503).json({
        error: 'Unable to send reset instructions. Please try again.',
      });
    }
  }
);

// Registration uses Supabase Auth directly. It does not create a browser session.
app.post(
  '/api/auth/register',
  rateLimit({ limit: 5, keyPrefix: 'auth-register' }),
  requireTrustedOrigin,
  async (req, res) => {
    try {
      const fullName =
        typeof req.body?.fullName === 'string'
          ? req.body.fullName.trim()
          : '';

      const email =
        typeof req.body?.email === 'string'
          ? req.body.email.trim().toLowerCase()
          : '';

      const password =
        typeof req.body?.password === 'string'
          ? req.body.password
          : '';

      if (
        !fullName ||
        fullName.length > 120 ||
        !email ||
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        password.length < 8 ||
        password.length > 256
      ) {
        return res.status(400).json({
          error: 'Please provide a valid name, email and password of at least 8 characters.',
        });
      }

      const frontendOrigin = req.headers.origin;
      if (!frontendOrigin || !allowedOrigins.has(frontendOrigin)) {
        return res.status(403).json({ error: 'Origin is not allowed.' });
      }

      const redirectTo = new URL('/personal/login', frontendOrigin).toString();

      const response = await fetch(
        `${SUPABASE_URL}/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`,
        {
          method: 'POST',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email,
            password,
            data: { full_name: fullName },
          }),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const providerMessage =
          typeof data?.msg === 'string'
            ? data.msg
            : typeof data?.message === 'string'
              ? data.message
              : '';

        return res.status(response.status === 429 ? 429 : 400).json({
          error: providerMessage || 'Registration could not be completed. Please try again.',
        });
      }

      if (!data?.user?.id) {
        return res.status(502).json({
          error: 'The authentication provider returned an incomplete registration response.',
        });
      }

      if (
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        return res.status(409).json({
          error: 'An account with this email already exists. Please log in or reset your password.',
        });
      }

      return res.status(201).json({
        user: {
          id: data.user.id,
          email: data.user.email || email,
          user_metadata: data.user.user_metadata || {},
          email_confirmed_at: data.user.email_confirmed_at || null,
        },
        requiresEmailConfirmation: !data.session,
      });
    } catch (error) {
      console.error('Registration failed:', error.message);
      return res.status(503).json({
        error: 'Registration is temporarily unavailable. Please try again.',
      });
    }
  }
);


// Browser authentication is a backend-for-frontend session: the browser receives only an opaque HttpOnly cookie.
app.post('/api/auth/login', rateLimit({ limit: 8, keyPrefix: 'auth-login' }), requireSessionConfiguration, requireTrustedOrigin, async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 1 || password.length > 256) {
      return res.status(400).json({ error: 'A valid email and password are required.' });
    }
    const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!response.ok) return res.status(401).json({ error: 'Email or password is incorrect.' });
    const tokenData = await response.json();
    if (!tokenData.access_token || !tokenData.refresh_token || !tokenData.user?.id) return res.status(502).json({ error: 'Authentication provider returned an incomplete session.' });

    const rawSessionId = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000).toISOString();
    await supabaseRest('app_sessions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      session_hash: sessionHash(rawSessionId), auth_user_id: tokenData.user.id,
      access_token_ciphertext: encryptSessionValue(tokenData.access_token),
      refresh_token_ciphertext: encryptSessionValue(tokenData.refresh_token),
      expires_at: new Date(Date.now() + Number(tokenData.expires_in || 3600) * 1000).toISOString(),
      absolute_expires_at: expiresAt, last_used_at: new Date().toISOString(),
    }) });
    res.cookie(SESSION_COOKIE_NAME, rawSessionId, sessionCookieOptions(expiresAt));
    return res.json({ user: { id: tokenData.user.id, email: tokenData.user.email || email, user_metadata: tokenData.user.user_metadata || {}, email_confirmed_at: tokenData.user.email_confirmed_at || null } });
  } catch (error) {
    console.error('Login failed:', error.message);
    return res.status(503).json({ error: 'Unable to create a secure session. Please try again.' });
  }
});

app.post('/api/auth/refresh', rateLimit({ limit: 30, keyPrefix: 'auth-refresh' }), requireSessionConfiguration, requireTrustedOrigin, async (req, res) => {
  try {
    const rawSessionId = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
    if (!rawSessionId) return res.status(401).json({ error: 'A valid session is required.' });
    const record = await getSessionRecord(rawSessionId);
    if (!record || Date.parse(record.absolute_expires_at) <= Date.now()) return res.status(401).json({ error: 'The session has expired. Please sign in again.' });
    const refreshed = await refreshSessionRecord(record, true);
    const accessToken = decryptSessionValue(refreshed.access_token_ciphertext);
    const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } });
    if (!userResponse.ok) return res.status(401).json({ error: 'The session is no longer valid.' });
    return res.json({ user: await userResponse.json() });
  } catch (error) {
    console.error('Session refresh failed:', error.message);
    return res.status(401).json({ error: 'The session could not be refreshed. Please sign in again.' });
  }
});

async function getAuthRoleState(user) {
  const profileQuery = new URLSearchParams({
    select: 'id,auth_user_id,full_name,email,platform_role',
    auth_user_id: `eq.${user.id}`,
    limit: '1',
  });

  let profileRows = await supabaseRest(`Profiles?${profileQuery.toString()}`);
  let profile = profileRows && profileRows[0] ? profileRows[0] : null;

  if (!profile) {
    const fullName =
      typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name
        ? user.user_metadata.full_name
        : 'LORIS User';

    try {
      const createdRows = await supabaseRest('Profiles', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          auth_user_id: user.id,
          full_name: fullName,
          email: user.email ?? '',
          platform_role: 'end_user',
        }),
      });
      profile = createdRows && createdRows[0] ? createdRows[0] : null;
    } catch (insertError) {
      // Another request may have created the profile concurrently.
      profileRows = await supabaseRest(`Profiles?${profileQuery.toString()}`);
      profile = profileRows && profileRows[0] ? profileRows[0] : null;
      if (!profile) throw insertError;
    }

    if (!profile) {
      profileRows = await supabaseRest(`Profiles?${profileQuery.toString()}`);
      profile = profileRows && profileRows[0] ? profileRows[0] : null;
    }
  }

  if (!profile) {
    throw new Error('Unable to retrieve or create the user profile.');
  }

  const membershipQuery = new URLSearchParams({
    select: 'organisation_id,role,status',
    user_id: `eq.${profile.id}`,
  });

  const memberships = await supabaseRest(`Memberships?${membershipQuery.toString()}`) || [];

  const isOrgAdmin = memberships.some(
    (membership) => membership.status === 'active' && membership.role === 'admin'
  );

  let organisationRequestStatus = null;

  if (profile.platform_role !== 'platform_manager' && !isOrgAdmin) {
    const requestQuery = new URLSearchParams({
      select: 'status',
      submitted_by: `eq.${user.id}`,
      order: 'created_at.desc',
      limit: '1',
    });

    const requests = await supabaseRest(`organisation_requests?${requestQuery.toString()}`);
    organisationRequestStatus = requests && requests[0] ? requests[0].status : null;

    if (organisationRequestStatus === 'pending') {
      return {
        profile: null,
        memberships: [],
        blocked: "Your organisation registration is still awaiting review. We'll email you as soon as it is approved, and you can log in then.",
      };
    }
  }

  return { profile, memberships, organisationRequestStatus };
}

app.get('/api/auth/me', requireSessionConfiguration, authenticate, async (req, res) => {
  try {
    const roles = await getAuthRoleState(req.authUser);
    return res.json({ user: req.authUser, roles });
  } catch (error) {
    console.error('Session role retrieval failed:', error.message);
    return res.status(503).json({ error: 'Unable to retrieve your account permissions right now.' });
  }
});

app.post('/api/auth/logout', requireSessionConfiguration, requireTrustedOrigin, async (req, res) => {
  try {
    const rawSessionId = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
    if (rawSessionId) {
      const record = await getSessionRecord(rawSessionId);
      const query = new URLSearchParams({ session_hash: `eq.${sessionHash(rawSessionId)}`, revoked_at: 'is.null' });
      await supabaseRest(`app_sessions?${query.toString()}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ revoked_at: new Date().toISOString() }) });
      if (record?.access_token_ciphertext) {
        try {
          const accessToken = decryptSessionValue(record.access_token_ciphertext);
          await fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } });
        } catch (error) { console.warn('Supabase upstream sign-out did not complete:', error.message); }
      }
    }
    res.clearCookie(SESSION_COOKIE_NAME, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api' });
    return res.json({ message: 'Signed out.' });
  } catch (error) {
    console.error('Logout failed:', error.message);
    return res.status(503).json({ error: 'Unable to revoke the session right now.' });
  }
});

async function supabaseUserRest(path, accessToken, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Supabase request failed (${response.status}).`);
  const contentRange = response.headers.get('content-range') || '';
  const total = contentRange.includes('/') ? Number(contentRange.split('/')[1]) : null;
  return {
    data: text ? JSON.parse(text) : null,
    count: Number.isFinite(total) ? total : null,
  };
}
async function getProfile(authUserId) {
  const query = new URLSearchParams({
    select: 'id,auth_user_id,platform_role',
    auth_user_id: `eq.${authUserId}`,
    limit: '1',
  });
  const rows = await supabaseRest(`Profiles?${query.toString()}`);
  return rows && rows[0] ? rows[0] : null;
}

async function requirePlatformManager(req, res, next) {
  try {
    const profile = await getProfile(req.authUser.id);
    if (!profile || profile.platform_role !== 'platform_manager') {
      return res.status(403).json({ error: 'Only platform managers can access this resource.' });
    }
    req.profile = profile;
    next();
  } catch (error) {
    console.error('Platform-manager permission check failed:', error.message);
    res.status(503).json({ error: 'Could not verify platform-manager permissions.' });
  }
}

app.get(
  '/api/platform/dashboard',
  rateLimit({ limit: 60, keyPrefix: 'platform-dashboard' }),
  requireSessionConfiguration,
  authenticate,
  requirePlatformManager,
  async (req, res) => {
    try {
      const requestedOffset = Number.parseInt(req.query.requestsOffset, 10);
      const requestsOffset = Number.isFinite(requestedOffset)
        ? Math.max(0, Math.min(requestedOffset, 100000))
        : 0;
      const [organisationResult, requestResult, pendingResult] = await Promise.all([
        supabaseUserRest('Organisation?select=*&order=id.desc&limit=50', req.accessToken, {
          headers: { Prefer: 'count=exact' },
        }),
        supabaseUserRest(`organisation_requests?select=*&order=created_at.desc&limit=25&offset=${requestsOffset}`, req.accessToken, {
          headers: { Prefer: 'count=exact' },
        }),
        supabaseUserRest('organisation_requests?select=id&status=eq.pending', req.accessToken, {
          method: 'HEAD',
          headers: { Prefer: 'count=exact' },
        }),
      ]);
      const requests = requestResult.data || [];
      const submitterIds = [...new Set(requests.map((request) => request.submitted_by).filter(Boolean))];
      let submitterNames = new Map();
      if (submitterIds.length) {
        const profileQuery = new URLSearchParams({
          select: 'auth_user_id,full_name',
          auth_user_id: `in.(${submitterIds.join(',')})`,
        });
        const profileResult = await supabaseUserRest(`Profiles?${profileQuery.toString()}`, req.accessToken);
        submitterNames = new Map((profileResult.data || []).map((profile) => [profile.auth_user_id, profile.full_name]));
      }
      const requestsWithSubmitters = requests.map((request) => ({
        ...request,
        submitted_by_name: submitterNames.get(request.submitted_by) || null,
        followups: [],
      }));
      if (requests.length) {
        try {
          const requestIds = requests.map((request) => request.id).filter(Boolean);
          const followups = await supabaseRest(`organisation_request_followups?${new URLSearchParams({
            select: 'id,request_id,question,response,asked_at,responded_at',
            request_id: `in.(${requestIds.join(',')})`,
            order: 'asked_at.asc',
          })}`);
          const followupsByRequest = new Map();
          for (const item of followups || []) {
            const requestFollowups = followupsByRequest.get(item.request_id) || [];
            requestFollowups.push(item);
            followupsByRequest.set(item.request_id, requestFollowups);
          }
          requestsWithSubmitters.forEach((request) => {
            request.followups = followupsByRequest.get(request.id) || [];
          });
        } catch (followupError) {
          // Keep dashboard and request review usable until the additive follow-up migration is applied.
          console.warn('Organisation request follow-ups are unavailable:', followupError.message);
        }
      }
      return res.json({
        organisations: organisationResult.data || [],
        organisationTotal: organisationResult.count ?? (organisationResult.data || []).length,
        requests: requestsWithSubmitters,
        requestTotal: requestResult.count ?? (requestResult.data || []).length,
        pendingTotal: pendingResult.count ?? 0,
      });
    } catch (error) {
      console.error('Platform dashboard retrieval failed:', error.message);
      return res.status(503).json({ error: 'Unable to load platform dashboard data.' });
    }
  },
);

app.post(
  '/api/platform/organisation-requests/:requestId/decision',
  rateLimit({ limit: 20, keyPrefix: 'platform-request-decision' }),
  requireSessionConfiguration,
  requireTrustedOrigin,
  authenticate,
  requirePlatformManager,
  async (req, res) => {
    const { requestId } = req.params;
    const { decision, notes = null } = req.body || {};
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return res.status(400).json({ error: 'A valid request ID is required.' });
    }
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approved or rejected.' });
    }
    if (notes !== null && (typeof notes !== 'string' || notes.length > 4000)) {
      return res.status(400).json({ error: 'Review notes must be text of at most 4000 characters.' });
    }
    if (decision === 'rejected' && (typeof notes !== 'string' || !notes.trim())) {
      return res.status(400).json({ error: 'A reason is required to reject an organisation request.' });
    }
    try {
      const result = await supabaseUserRest('rpc/loris_review_organisation_request', req.accessToken, {
        method: 'POST',
        body: JSON.stringify({ p_request_id: requestId, p_decision: decision, p_notes: notes }),
      });
      return res.json({ organisationId: result.data });
    } catch (error) {
      console.error('Organisation request review failed:', error.message);
      return res.status(503).json({ error: 'Unable to review this organisation request.' });
    }
  },
);
async function isAuthorisedForOrganisation(authUserId, organisationId) {
  if (!/^\d+$/.test(String(organisationId || ''))) return { allowed: false, profile: null };
  const organisationQuery = new URLSearchParams({ select: 'id', id: `eq.${organisationId}`, limit: '1' });
  const organisations = await supabaseRest(`Organisation?${organisationQuery.toString()}`);
  if (!organisations || !organisations.length) return { allowed: false, profile: null };

  const profile = await getProfile(authUserId);
  if (!profile) return { allowed: false, profile: null };
  if (profile.platform_role === 'platform_manager') return { allowed: true, profile };

  const query = new URLSearchParams({
    select: 'id',
    user_id: `eq.${profile.id}`,
    organisation_id: `eq.${organisationId}`,
    role: 'eq.admin',
    status: 'eq.active',
    limit: '1',
  });
  const memberships = await supabaseRest(`Memberships?${query.toString()}`);
  return { allowed: Boolean(memberships && memberships.length), profile };
}

async function requireUploadRole(req, res, next) {
  try {
    const organisationId = req.headers['x-organisation-id'];
    if (!organisationId) return res.status(400).json({ error: 'X-Organisation-Id header is required.' });
    const result = await isAuthorisedForOrganisation(req.authUser.id, organisationId);
    if (!result.allowed) return res.status(403).json({ error: 'An active organisation-admin membership is required.' });
    req.organisationId = String(organisationId);
    req.profile = result.profile;
    next();
  } catch (error) {
    console.error('Organisation permission check failed:', error.message);
    res.status(503).json({ error: 'Could not verify organisation permissions.' });
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: MAX_FILES,
    fields: 4,
    parts: 6,
  },
  fileFilter: (_req, file, callback) => {
    const allowedExtensions = ['.pdf', '.epub', '.mp3', '.mp4', '.jpg', '.jpeg', '.png'];
    const extension = require('node:path').extname(file.originalname || '').toLowerCase();
    if (!allowedExtensions.includes(extension)) return callback(new Error('Unsupported file extension.'));
    callback(null, true);
  },
});

function safeExtension(filename) {
  return require('node:path').extname(filename || '').toLowerCase();
}

function detectFileType(buffer, extension) {
  if (extension === '.pdf' && buffer.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (extension === '.epub' && buffer[0] === 0x50 && buffer[1] === 0x4b) return 'application/epub+zip';
  if (extension === '.mp3' && (buffer.subarray(0, 3).toString() === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))) return 'audio/mpeg';
  if (extension === '.mp4' && buffer.subarray(4, 8).toString() === 'ftyp') return 'video/mp4';
  if (extension === '.png' && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (['.jpg', '.jpeg'].includes(extension) && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  return null;
}

function getBucketDefinition(extension) {
  return bucketDefinitions.find((definition) => definition.extensions.includes(extension));
}

function getObjectKey(organisationId, extension) {
  return `org-${organisationId}/${crypto.randomUUID()}${extension}`;
}

async function putFile(file, organisationId) {
  const extension = safeExtension(file.originalname);
  const detectedType = detectFileType(file.buffer, extension);
  if (!detectedType) throw new Error(`The ${extension || 'uploaded'} file content does not match an allowed file type.`);
  const bucket = getBucketDefinition(extension);
  if (!bucket || !bucket.bucket || !bucket.publicUrl) throw new Error(`Storage bucket configuration is missing for ${extension}.`);

  const key = getObjectKey(organisationId, extension);
  await r2.send(new PutObjectCommand({
    Bucket: bucket.bucket,
    Key: key,
    Body: file.buffer,
    ContentType: detectedType,
    Metadata: { organisationid: String(organisationId) },
  }));
  return { url: `${bucket.publicUrl.replace(/\/$/, '')}/${key}`, key, contentType: detectedType };
}

function resolveStoredObject(publicUrl) {
  if (typeof publicUrl !== 'string') return null;
  for (const definition of bucketDefinitions) {
    if (!definition.bucket || !definition.publicUrl) continue;
    const base = definition.publicUrl.replace(/\/$/, '');
    if (publicUrl.startsWith(`${base}/`)) {
      const key = publicUrl.slice(base.length + 1);
      if (!key || key.includes('..') || key.startsWith('/')) return null;
      return { bucket: definition.bucket, key };
    }
  }
  return null;
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'loris-r2-upload', configured: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY && r2Ready) });
});

app.post(
  '/api/upload',
  rateLimit({ limit: 12, keyPrefix: 'upload' }),
  requiredServerConfig,
  authenticate,
  rateLimit({ limit: 8, keyPrefix: 'upload-user', keyGenerator: (req) => req.authUser.id }),
  (req, res, next) => upload.fields([
    { name: 'pdfFile', maxCount: 1 },
    { name: 'coverImage', maxCount: 1 },
  ])(req, res, next),
  requireUploadRole,
  async (req, res) => {
    const uploadedObjects = [];
    try {
      const mainFile = req.files && req.files.pdfFile && req.files.pdfFile[0];
      const coverFile = req.files && req.files.coverImage && req.files.coverImage[0];
      if (!mainFile && !coverFile) return res.status(400).json({ error: 'At least one file is required.' });

      let mainUpload = null;
      let coverUpload = null;
      if (mainFile) {
        mainUpload = await putFile(mainFile, req.organisationId);
        uploadedObjects.push(mainUpload);
      }
      if (coverFile) {
        if (!['.jpg', '.jpeg', '.png'].includes(safeExtension(coverFile.originalname))) {
          throw new Error('Cover image must be JPG or PNG.');
        }
        coverUpload = await putFile(coverFile, req.organisationId);
        uploadedObjects.push(coverUpload);
      }

      res.status(201).json({
        url: mainUpload ? mainUpload.url : null,
        coverUrl: coverUpload ? coverUpload.url : null,
        fileType: mainUpload ? mainUpload.contentType : null,
        organisationId: req.organisationId,
        objectKeys: uploadedObjects.map((object) => object.key),
      });
    } catch (error) {
      // Roll back partially uploaded objects if the second upload fails.
      await Promise.allSettled(uploadedObjects.map((object) => {
        const definition = getBucketDefinition(require('node:path').extname(object.key).toLowerCase());
        if (!definition || !definition.bucket) return Promise.resolve();
        return r2.send(new DeleteObjectCommand({ Bucket: definition.bucket, Key: object.key }));
      }));
      console.error('Upload failed:', error.message);
      res.status(400).json({ error: error.message || 'Upload failed.' });
    }
  },
);

// Compensating cleanup for an upload whose metadata insert failed in Supabase.
// An administrator can only clean objects within an organisation they administer.
app.delete(
  '/api/uploaded-objects',
  rateLimit({ limit: 20, keyPrefix: 'upload-cleanup' }),
  requiredServerConfig,
  authenticate,
  rateLimit({ limit: 12, keyPrefix: 'cleanup-user', keyGenerator: (req) => req.authUser.id }),
  requireUploadRole,
  async (req, res) => {
    try {
      const objectKeys = req.body && req.body.objectKeys;
      if (!Array.isArray(objectKeys) || objectKeys.length < 1 || objectKeys.length > 2) {
        return res.status(400).json({ error: 'One or two uploaded object keys are required.' });
      }
      const objects = objectKeys.map((key) => {
        if (typeof key !== 'string' || !key.startsWith(`org-${req.organisationId}/`) || key.includes('..')) return null;
        const definition = getBucketDefinition(require('node:path').extname(key).toLowerCase());
        if (!definition || !definition.bucket) return null;
        return { bucket: definition.bucket, key };
      });
      if (objects.some((object) => !object)) return res.status(400).json({ error: 'An object key is not valid for this organisation.' });
      await Promise.all(objects.map((object) => r2.send(new DeleteObjectCommand({ Bucket: object.bucket, Key: object.key }))));
      res.json({ message: 'Uncommitted upload objects removed.' });
    } catch (error) {
      console.error('Upload cleanup failed:', error.message);
      res.status(500).json({ error: 'Could not clean up the uploaded objects.' });
    }
  },
);

app.delete(
  '/api/delete',
  rateLimit({ limit: 20, keyPrefix: 'delete' }),
  requiredServerConfig,
  authenticate,
  rateLimit({ limit: 10, keyPrefix: 'delete-user', keyGenerator: (req) => req.authUser.id }),
  async (req, res) => {
    try {
      const { materialId, fileUrls } = req.body || {};
      if (typeof materialId !== 'string' || !/^[0-9a-f-]{36}$/i.test(materialId)) {
        return res.status(400).json({ error: 'A valid materialId is required.' });
      }
      if (!Array.isArray(fileUrls) || fileUrls.length < 1 || fileUrls.length > 2 || !fileUrls.every((url) => typeof url === 'string')) {
        return res.status(400).json({ error: 'One or two stored file URLs are required.' });
      }

      const materialQuery = new URLSearchParams({
        select: 'id,organisation_id,file_url,image_url',
        id: `eq.${materialId}`,
        limit: '1',
      });
      const rows = await supabaseRest(`materials?${materialQuery.toString()}`);
      const material = rows && rows[0];
      if (!material) return res.status(404).json({ error: 'Material not found.' });
      if (material.organisation_id == null) return res.status(403).json({ error: 'This material has no organisation owner assigned.' });

      const permission = await isAuthorisedForOrganisation(req.authUser.id, material.organisation_id);
      if (!permission.allowed) return res.status(403).json({ error: 'You are not authorised to delete this material.' });

      const storedUrls = [material.file_url, material.image_url].filter(Boolean);
      if (fileUrls.some((url) => !storedUrls.includes(url))) {
        return res.status(400).json({ error: 'A supplied URL does not belong to this material.' });
      }

      const objects = fileUrls.map(resolveStoredObject);
      if (objects.some((object) => !object || !object.key.startsWith(`org-${material.organisation_id}/`))) {
        return res.status(400).json({ error: 'A file URL is not a recognised LORIS storage object.' });
      }

      await Promise.all(objects.map((object) => r2.send(new DeleteObjectCommand({
        Bucket: object.bucket,
        Key: object.key,
      }))));
      res.json({ message: 'Authorised material files deleted from storage.' });
    } catch (error) {
      console.error('Delete failed:', error.message);
      res.status(500).json({ error: 'Could not delete the stored files.' });
    }
  },
);


// ---------------------------------------------------------------------------
// Offline + secure file delivery.
// Authorisation here is delegated to Supabase RLS by querying with the CALLER'S
// own access token (never the service-role key), so a user can only obtain
// offline access to / sync data for what RLS already lets them read or write.
// ---------------------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function userRest(token, path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { ok: response.ok, status: response.status, body };
}

// End-user dashboard data must use the same HttpOnly session as login rather
// than expecting a separate Supabase browser session in local storage.
app.get(
  '/api/user/dashboard',
  rateLimit({ limit: 60, keyPrefix: 'user-dashboard' }),
  requireSessionConfiguration,
  authenticate,
  async (req, res) => {
    try {
      const userId = req.authUser.id;
      const userFilter = `eq.${userId}`;
      const [profile, progress, favourites, notes, highlights, bookmarks, materials] = await Promise.all([
        userRest(req.accessToken, `Profiles?${new URLSearchParams({ select: 'full_name', auth_user_id: userFilter, limit: '1' })}`),
        userRest(req.accessToken, `reading_progress?${new URLSearchParams({ select: '*', user_id: userFilter })}`),
        userRest(req.accessToken, `user_favourites?${new URLSearchParams({ select: 'material_id', user_id: userFilter })}`),
        userRest(req.accessToken, `user_notes?${new URLSearchParams({ select: '*', user_id: userFilter, order: 'created_at.desc' })}`),
        userRest(req.accessToken, `user_highlights?${new URLSearchParams({ select: '*', user_id: userFilter, order: 'created_at.desc' })}`),
        userRest(req.accessToken, `user_bookmarks?${new URLSearchParams({ select: '*', user_id: userFilter, order: 'created_at.desc' })}`),
        userRest(req.accessToken, 'materials?select=*,category:categories(name)&status=eq.published&order=created_at.desc&limit=30'),
      ]);
      const results = [profile, progress, favourites, notes, highlights, bookmarks, materials];
      const failed = results.find((result) => !result.ok);
      if (failed) {
        console.error('End-user dashboard query failed:', failed.status, failed.body?.message || failed.body?.hint || 'Supabase query failed.');
        return res.status(503).json({ error: 'Unable to load dashboard data. Please try again.' });
      }
      if (!profile.body?.[0]) return res.status(404).json({ error: 'Your LORIS profile could not be found.' });

      const activityRows = [...(favourites.body || []), ...(progress.body || []), ...(notes.body || []), ...(highlights.body || []), ...(bookmarks.body || [])];
      const linkedMaterialIds = [...new Set(activityRows.map((row) => row.material_id).filter((id) => typeof id === 'string'))];
      let linkedMaterials = [];
      if (linkedMaterialIds.length) {
        const query = new URLSearchParams({ select: '*,category:categories(name)', id: `in.(${linkedMaterialIds.join(',')})` });
        const linked = await userRest(req.accessToken, `materials?${query.toString()}`);
        if (!linked.ok) {
          console.error('End-user dashboard linked material query failed:', linked.status);
          return res.status(503).json({ error: 'Unable to load dashboard data. Please try again.' });
        }
        linkedMaterials = linked.body || [];
      }

      return res.json({
        user: { email: req.authUser.email || '' },
        profile: profile.body[0],
        readingProgress: progress.body || [],
        favourites: favourites.body || [],
        notes: notes.body || [],
        highlights: highlights.body || [],
        bookmarks: bookmarks.body || [],
        materials: [...(materials.body || []), ...linkedMaterials],
      });
    } catch (error) {
      console.error('End-user dashboard retrieval failed:', error.message);
      return res.status(503).json({ error: 'Unable to load dashboard data. Please try again.' });
    }
  },
);

app.get(
  '/api/user/favourites',
  rateLimit({ limit: 60, keyPrefix: 'user-favourites-read' }),
  requireSessionConfiguration,
  authenticate,
  async (req, res) => {
    try {
      const query = new URLSearchParams({ select: 'material_id', user_id: `eq.${req.authUser.id}` });
      const result = await userRest(req.accessToken, `user_favourites?${query.toString()}`);
      if (!result.ok) return res.status(503).json({ error: 'Could not load your favourites.' });
      return res.json({ ids: (result.body || []).map((row) => row.material_id) });
    } catch (error) {
      console.error('End-user favourite list failed:', error.message);
      return res.status(503).json({ error: 'Could not load your favourites.' });
    }
  },
);

app.post(
  '/api/user/favourites',
  rateLimit({ limit: 60, keyPrefix: 'user-favourites' }),
  requireSessionConfiguration,
  requireTrustedOrigin,
  authenticate,
  async (req, res) => {
    const materialId = typeof req.body?.materialId === 'string' ? req.body.materialId : '';
    const favourite = req.body?.favourite;
    if (!UUID_RE.test(materialId) || typeof favourite !== 'boolean') return res.status(400).json({ error: 'A valid material and favourite state are required.' });
    const userId = req.authUser.id;
    const query = new URLSearchParams({ select: 'id', user_id: `eq.${userId}`, material_id: `eq.${materialId}`, limit: '1' });
    try {
      if (favourite) {
        const existing = await userRest(req.accessToken, `user_favourites?${query.toString()}`);
        if (!existing.ok) return res.status(503).json({ error: 'Could not update your favourites.' });
        if (!existing.body?.length) {
          const inserted = await userRest(req.accessToken, 'user_favourites', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ user_id: userId, material_id: materialId }) });
          if (!inserted.ok) return res.status(503).json({ error: 'Could not update your favourites.' });
        }
      } else {
        const removed = await userRest(req.accessToken, `user_favourites?${query.toString()}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        if (!removed.ok) return res.status(503).json({ error: 'Could not update your favourites.' });
      }
      return res.json({ favourite });
    } catch (error) {
      console.error('End-user favourite update failed:', error.message);
      return res.status(503).json({ error: 'Could not update your favourites.' });
    }
  },
);

async function readableMaterial(token, materialId) {
  if (typeof materialId !== 'string' || !UUID_RE.test(materialId)) return null;
  const q = new URLSearchParams({ select: 'id,organisation_id,file_url,file_type,file_size,status', id: `eq.${materialId}`, limit: '1' });
  const result = await userRest(token, `materials?${q.toString()}`);
  return result.ok && Array.isArray(result.body) && result.body[0] ? result.body[0] : null;
}

function offlineExpiry() {
  return new Date(Date.now() + OFFLINE_ACCESS_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

// Best-effort audit record. Clients cannot self-approve (RLS only lets them insert 'pending'),
// so the authoritative 'available' state is written server-side after authorisation.
async function recordOfflineGrant(userId, materialId, expiresAt) {
  try {
    const q = new URLSearchParams({ select: 'id', user_id: `eq.${userId}`, material_id: `eq.${materialId}`, limit: '1' });
    const existing = await supabaseRest(`offline_downloads?${q.toString()}`);
    const now = new Date().toISOString();
    if (existing && existing[0]) {
      await supabaseRest(`offline_downloads?id=eq.${existing[0].id}`, { method: 'PATCH', body: JSON.stringify({ download_status: 'available', downloaded_at: now, last_synced_at: now, expires_at: expiresAt }) });
    } else {
      await supabaseRest('offline_downloads', { method: 'POST', body: JSON.stringify({ user_id: userId, material_id: materialId, download_status: 'available', downloaded_at: now, last_synced_at: now, expires_at: expiresAt }) });
    }
  } catch (error) {
    console.error('Could not record offline grant:', error.message);
  }
}

// Group D contract: validate that the caller may save a material offline.
app.post(
  '/api/materials/offline-permission',
  rateLimit({ limit: 60, keyPrefix: 'offline-perm' }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    try {
      const { materialId, organisationId } = req.body || {};
      const material = await readableMaterial(req.accessToken, materialId);
      if (!material || material.status !== 'published') {
        return res.status(403).json({ allowed: false, reason: 'You do not have access to this material.' });
      }
      if (organisationId != null && String(organisationId) !== String(material.organisation_id ?? '')) {
        return res.status(403).json({ allowed: false, reason: 'The material does not belong to the stated organisation.' });
      }
      const expiresAt = offlineExpiry();
      await recordOfflineGrant(req.authUser.id, material.id, expiresAt);
      res.json({ allowed: true, offlineAllowedUntil: expiresAt, validatedAt: new Date().toISOString() });
    } catch (error) {
      console.error('Offline permission check failed:', error.message);
      res.status(503).json({ error: 'Could not validate offline permission.' });
    }
  },
);

// Authenticated file delivery. Works with private R2 buckets; public bucket URLs bypass this.
app.get(
  '/api/materials/:id/file',
  rateLimit({ limit: 60, keyPrefix: 'file' }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    try {
      const material = await readableMaterial(req.accessToken, req.params.id);
      if (!material || material.status !== 'published') return res.status(404).json({ error: 'Material not found.' });
      const object = resolveStoredObject(material.file_url);
      if (!object) return res.status(404).json({ error: 'The stored file could not be located.' });
      const result = await r2.send(new GetObjectCommand({ Bucket: object.bucket, Key: object.key }));
      res.setHeader('Content-Type', result.ContentType || material.file_type || 'application/octet-stream');
      if (result.ContentLength != null) res.setHeader('Content-Length', String(result.ContentLength));
      res.setHeader('Cache-Control', 'private, no-store');
      result.Body.on('error', () => res.destroy());
      result.Body.pipe(res);
    } catch (error) {
      console.error('File delivery failed:', error.message);
      if (!res.headersSent) res.status(502).json({ error: 'Could not retrieve the file.' });
    }
  },
);

// Group C contract: issue an offline download grant.
app.post(
  '/api/offline/materials/:id/download',
  rateLimit({ limit: 30, keyPrefix: 'offline-dl' }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    try {
      const material = await readableMaterial(req.accessToken, req.params.id);
      if (!material || material.status !== 'published') return res.status(403).json({ error: 'You do not have access to this material.' });
      const expiresAt = offlineExpiry();
      await recordOfflineGrant(req.authUser.id, material.id, expiresAt);
      const origin = `${req.protocol}://${req.get('host')}`;
      res.json({ url: `${origin}/api/materials/${material.id}/file`, sizeBytes: Number(material.file_size) || 0, expiresAt });
    } catch (error) {
      console.error('Offline grant failed:', error.message);
      res.status(503).json({ error: 'Could not issue the offline download.' });
    }
  },
);

// Group C contract: renew the offline licence, but only if every listed material is still accessible.
app.post(
  '/api/offline/renew',
  rateLimit({ limit: 20, keyPrefix: 'offline-renew' }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    try {
      const ids = Array.isArray(req.body && req.body.materialIds) ? req.body.materialIds.slice(0, 200) : [];
      const denied = [];
      for (const id of ids) {
        const material = await readableMaterial(req.accessToken, id);
        if (!material || material.status !== 'published') denied.push(id);
      }
      if (denied.length) return res.status(403).json({ error: 'Access to one or more downloaded materials has been revoked.', revoked: denied });
      const expiresAt = offlineExpiry();
      for (const id of ids) await recordOfflineGrant(req.authUser.id, id, expiresAt);
      res.json({ expiresAt });
    } catch (error) {
      console.error('Offline renew failed:', error.message);
      res.status(503).json({ error: 'Could not renew offline access.' });
    }
  },
);

const SYNC_TABLES = { bookmark: 'user_bookmarks', note: 'user_notes', highlight: 'user_highlights', 'reading-progress': 'reading_progress' };
const syncResults = new Map(); // `${userId}:${operationId}` -> result (idempotent replay), bounded.

function deterministicUuid(seed) {
  const h = crypto.createHash('sha1').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const posInt = (v) => (Number.isInteger(Number(v)) && Number(v) >= 1 ? Number(v) : undefined);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : undefined);

function buildRow(entity, p) {
  const page = posInt(p.page_number ?? p.page);
  if (entity === 'bookmark') return { bookmark_name: str(p.bookmark_name ?? p.name, 200), page_number: page, location_data: obj(p.location_data) };
  if (entity === 'note') {
    const content = str(p.note_content ?? p.content, 10000);
    if (!content) return null;
    return { note_title: str(p.note_title ?? p.title, 200), note_content: content, page_number: page, location_data: obj(p.location_data) };
  }
  if (entity === 'highlight') {
    const text = str(p.highlighted_text ?? p.text, 5000);
    if (!text) return null;
    return { highlighted_text: text, highlight_color: str(p.highlight_color ?? p.color, 30) || 'yellow', page_number: page, location_data: obj(p.location_data) };
  }
  const current = posInt(p.current_page ?? p.page);
  if (!current) return null;
  const pct = Number(p.progress_percentage);
  return {
    current_page: current,
    total_pages: posInt(p.total_pages),
    progress_percentage: Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : undefined,
    completed: typeof p.completed === 'boolean' ? p.completed : undefined,
    last_read_at: new Date().toISOString(),
  };
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

async function applySyncOperation(token, userId, op) {
  const table = SYNC_TABLES[op.entity];
  if (!table || !['upsert', 'delete'].includes(op.action)) return { status: 'failed', message: 'Unsupported entity or action.' };
  if (typeof op.operationId !== 'string' || !op.operationId || op.operationId.length > 100) return { status: 'failed', message: 'operationId is required.' };
  if (typeof op.materialId !== 'string' || !UUID_RE.test(op.materialId)) return { status: 'failed', message: 'A valid materialId is required.' };
  const payload = obj(op.payload) || {};
  const clientTime = Date.parse(op.clientUpdatedAt);
  const rowId = typeof payload.id === 'string' && UUID_RE.test(payload.id) ? payload.id : deterministicUuid(`${userId}:${op.operationId}`);

  if (op.action === 'delete') {
    const q = new URLSearchParams({ id: `eq.${rowId}`, user_id: `eq.${userId}`, material_id: `eq.${op.materialId}` });
    const r = await userRest(token, `${table}?${q.toString()}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    if (r.ok) return { status: 'synced' };
    return { status: r.status === 401 || r.status === 403 ? 'forbidden' : 'failed', message: 'Delete was rejected.' };
  }

  const fields = buildRow(op.entity, payload);
  if (!fields) return { status: 'failed', message: 'The payload is missing required fields.' };

  if (op.entity === 'reading-progress') {
    const q = new URLSearchParams({ select: 'id,updated_at', user_id: `eq.${userId}`, material_id: `eq.${op.materialId}`, limit: '1' });
    const existing = await userRest(token, `${table}?${q.toString()}`);
    if (!existing.ok) return { status: existing.status === 401 || existing.status === 403 ? 'forbidden' : 'failed', message: 'Could not read existing progress.' };
    const row = existing.body && existing.body[0];
    if (row) {
      if (Number.isFinite(clientTime) && Date.parse(row.updated_at) > clientTime) return { status: 'conflict', message: 'Newer progress already exists on the server.' };
      const r = await userRest(token, `${table}?id=eq.${row.id}&user_id=eq.${userId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(clean({ ...fields, updated_at: new Date().toISOString() })) });
      return r.ok ? { status: 'synced' } : { status: r.status === 403 ? 'forbidden' : 'failed', message: 'Progress update was rejected.' };
    }
  }

  if (op.entity === 'note') {
    const q = new URLSearchParams({ select: 'updated_at', id: `eq.${rowId}`, user_id: `eq.${userId}`, limit: '1' });
    const existing = await userRest(token, `${table}?${q.toString()}`);
    const row = existing.ok && existing.body && existing.body[0];
    if (row && Number.isFinite(clientTime) && Date.parse(row.updated_at) > clientTime) return { status: 'conflict', message: 'The note was changed more recently on the server.' };
    if (row) fields.updated_at = new Date().toISOString();
  }

  const body = clean({ id: rowId, user_id: userId, material_id: op.materialId, ...fields });
  const r = await userRest(token, `${table}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body) });
  if (r.ok) return { status: 'synced' };
  return { status: r.status === 401 || r.status === 403 ? 'forbidden' : 'failed', message: 'The change was rejected.' };
}

// Group D / Group C contract: apply queued offline changes. Idempotent per operationId.
app.post(
  '/api/offline/sync',
  rateLimit({ limit: 30, keyPrefix: 'sync' }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    const operations = req.body && req.body.operations;
    if (!Array.isArray(operations) || operations.length < 1 || operations.length > 50) {
      return res.status(400).json({ error: 'Between 1 and 50 operations are required.' });
    }
    const results = [];
    for (const op of operations) {
      const operationId = op && typeof op.operationId === 'string' ? op.operationId : '';
      const cacheKey = `${req.authUser.id}:${operationId}`;
      if (operationId && syncResults.has(cacheKey)) { results.push({ operationId, ...syncResults.get(cacheKey) }); continue; }
      let result;
      try { result = await applySyncOperation(req.accessToken, req.authUser.id, op || {}); }
      catch (error) { console.error('Sync operation failed:', error.message); result = { status: 'failed', message: 'Unexpected server error.' }; }
      if (operationId && result.status !== 'failed') {
        if (syncResults.size > 5000) syncResults.delete(syncResults.keys().next().value);
        syncResults.set(cacheKey, result);
      }
      results.push({ operationId, ...result });
    }
    res.json({ results });
  },
);

// Platform Manager notifications use Resend's authenticated HTTP API.
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const EMAIL_FROM = (process.env.EMAIL_FROM || '').replace(/[\r\n]+/g, ' ').trim();
const APP_URL = (process.env.APP_URL || [...allowedOrigins][0] || '').replace(/\/$/, '');
const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function organisationLoginUrl() {
  try {
    const appUrl = new URL(APP_URL);
    const host = appUrl.hostname.toLowerCase();
    if (appUrl.protocol !== 'https:' || host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1') return null;
    return new URL('/organisation/login', appUrl).toString();
  } catch {
    return null;
  }
}
async function sendResendMessage(to, subject, html) {
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    return { sent: false, reason: 'Email is not configured on the server (RESEND_API_KEY and EMAIL_FROM).' };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [to],
        subject,
        html,
      }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      const providerReason = typeof payload.message === 'string'
        ? payload.message
        : typeof payload.error === 'string' ? payload.error : '';
      console.error('Resend email failed with status', response.status);
      return {
        sent: false,
        reason: providerReason.trim().slice(0, 300) || `Resend rejected the message (HTTP ${response.status}).`,
      };
    }
    return { sent: true };
  } catch (error) {
    console.error('Resend request failed:', error.message);
    return { sent: false, reason: 'Could not reach Resend. Check the server network connection and try again.' };
  }
}

app.post(
  '/api/notifications/organisation-decision',
  rateLimit({ limit: 20, keyPrefix: 'org-decision' }),
  requireSessionConfiguration,
  requireTrustedOrigin,
  authenticate,
  requirePlatformManager,
  async (req, res) => {
    try {
      const requestId = req.body && req.body.requestId;
      if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return res.status(400).json({ error: 'A valid requestId is required.' });
      }
      const rows = await supabaseRest(`organisation_requests?${new URLSearchParams({ select: 'id,organisation_name,email,status,review_notes', id: `eq.${requestId}`, limit: '1' })}`);
      const request = rows && rows[0];
      if (!request) return res.status(404).json({ error: 'Organisation request not found.' });
      if (request.status !== 'approved' && request.status !== 'rejected') {
        return res.status(409).json({ error: 'This request has not been decided yet.' });
      }
      const rejectionReason = typeof request.review_notes === 'string' ? request.review_notes.trim() : '';
      if (request.status === 'rejected' && !rejectionReason) {
        return res.status(409).json({ sent: false, reason: 'A saved rejection reason is required before notifying the applicant.' });
      }
      if (!RESEND_API_KEY || !EMAIL_FROM) {
        return res.status(202).json({ sent: false, reason: 'Email is not configured on the server (RESEND_API_KEY and EMAIL_FROM).' });
      }

      const name = escapeHtml(request.organisation_name);
      const approved = request.status === 'approved';
      const loginUrl = approved ? organisationLoginUrl() : null;
      if (approved && !loginUrl) {
        return res.status(503).json({ sent: false, reason: 'Set APP_URL to the public HTTPS URL of LORIS before sending an acceptance email.' });
      }
      const subject = approved ? `Your LORIS organisation registration was accepted` : `Update on your LORIS organisation registration`;
      const html = approved
        ? `<p>Good news: your organisation registration for <strong>${name}</strong> has been accepted.</p><p>You can now sign in to LORIS as an organisation administrator.</p><p><a href="${loginUrl}">Go to the organisation login page</a></p>`
        : `<p>Thank you for registering <strong>${name}</strong> with LORIS. After review, we were unable to approve this registration.</p><p><strong>Reason for rejection:</strong></p><p>${escapeHtml(rejectionReason).replace(/\r?\n/g, '<br>')}</p><p>If you think this is a mistake, please contact LORIS support.</p>`;

      const result = await sendResendMessage(request.email, subject, html);
      if (!result.sent) return res.status(502).json(result);
      res.json({ sent: true });
    } catch (error) {
      console.error('Decision email error:', error.message);
      res.status(500).json({ sent: false, reason: 'Unexpected server error.' });
    }
  },
);

app.post(
  '/api/notifications/organisation-details-request',
  rateLimit({ limit: 10, keyPrefix: 'org-details-email' }),
  requireSessionConfiguration,
  requireTrustedOrigin,
  authenticate,
  requirePlatformManager,
  async (req, res) => {
    try {
      const { requestId, message: rawMessage } = req.body || {};
      if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return res.status(400).json({ error: 'A valid requestId is required.' });
      }
      if (typeof rawMessage !== 'string' || !rawMessage.trim() || rawMessage.length > 3000) {
        return res.status(400).json({ error: 'Please provide a message of at most 3000 characters.' });
      }

      const rows = await supabaseRest(`organisation_requests?${new URLSearchParams({ select: 'id,organisation_name,email,status', id: `eq.${requestId}`, limit: '1' })}`);
      const request = rows && rows[0];
      if (!request) return res.status(404).json({ error: 'Organisation request not found.' });
      if (request.status !== 'pending') return res.status(409).json({ error: 'More information can only be requested for a pending registration.' });
      if (!APP_URL) return res.status(503).json({ error: 'The application URL is not configured for applicant replies.' });
      if (!RESEND_API_KEY || !EMAIL_FROM) {
        return res.status(202).json({ sent: false, reason: 'Email is not configured on the server (RESEND_API_KEY and EMAIL_FROM).' });
      }

      const responseToken = crypto.randomBytes(32).toString('base64url');
      const responseTokenHash = crypto.createHash('sha256').update(responseToken).digest('hex');
      const tokenExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const messageText = rawMessage.trim();
      await supabaseRest('organisation_request_followups', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          request_id: requestId,
          question: messageText,
          response: null,
          response_token_hash: responseTokenHash,
          token_expires_at: tokenExpiresAt,
          asked_at: new Date().toISOString(),
          responded_at: null,
        }),
      });
      const organisationName = String(request.organisation_name || 'your organisation').replace(/[\r\n]+/g, ' ').slice(0, 150);
      const message = escapeHtml(messageText).replace(/\r?\n/g, '<br>');
      const subject = `More information needed for your LORIS registration`;
      const responseUrl = `${APP_URL}/organisation-request-response?token=${encodeURIComponent(responseToken)}`;
      const html = `<p>Hello,</p><p>We are reviewing the registration request for <strong>${escapeHtml(organisationName)}</strong> and need some additional information:</p><p>${message}</p><p>Use the secure link below to send your response to the LORIS Library Team. This link expires in 30 days and can be used once. Please do not reply directly to this email.</p><p><a href="${responseUrl}">Respond to the registration question</a></p><p>Regards,<br>LORIS Platform Team</p>`;

      const result = await sendResendMessage(request.email, subject, html);
      if (!result.sent) {
        await supabaseRest(`organisation_request_followups?response_token_hash=eq.${responseTokenHash}`, { method: 'DELETE' }).catch(() => {});
        return res.status(502).json(result);
      }
      return res.json({ sent: true });
    } catch (error) {
      console.error('Additional-information email error:', error.message);
      if (/Supabase request failed \(404\)/.test(error.message)) {
        return res.status(503).json({
          sent: false,
          reason: 'Applicant reply storage is not installed yet. Apply database/migrations/20261127_organisation_request_followups.sql in Supabase, then restart the backend.',
        });
      }
      return res.status(500).json({ sent: false, reason: 'Unexpected server error.' });
    }
  },
);

app.get(
  '/api/organisation-request-followup',
  rateLimit({ limit: 20, keyPrefix: 'org-followup-read' }),
  async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return res.status(400).json({ error: 'This reply link is invalid.' });
    try {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const rows = await supabaseRest(`organisation_request_followups?${new URLSearchParams({
        select: 'request_id,question,token_expires_at,response_token_hash',
        response_token_hash: `eq.${tokenHash}`,
        limit: '1',
      })}`);
      const followup = rows && rows[0];
      if (!followup || !followup.response_token_hash || Date.parse(followup.token_expires_at) <= Date.now()) {
        return res.status(410).json({ error: 'This reply link has expired or has already been used.' });
      }
      const requests = await supabaseRest(`organisation_requests?${new URLSearchParams({ select: 'status', id: `eq.${followup.request_id}`, limit: '1' })}`);
      if (!requests?.[0] || requests[0].status !== 'pending') return res.status(410).json({ error: 'This registration request is no longer awaiting a response.' });
      return res.json({ question: followup.question });
    } catch (error) {
      console.error('Applicant follow-up lookup failed:', error.message);
      return res.status(503).json({ error: 'Unable to load this reply form right now.' });
    }
  },
);

app.post(
  '/api/organisation-request-followup',
  rateLimit({ limit: 8, keyPrefix: 'org-followup-reply' }),
  requireTrustedOrigin,
  async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const response = typeof req.body?.response === 'string' ? req.body.response.trim() : '';
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return res.status(400).json({ error: 'This reply link is invalid.' });
    if (!response || response.length > 3000) return res.status(400).json({ error: 'Please provide a response of at most 3000 characters.' });
    try {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const results = await supabaseRest('rpc/loris_submit_organisation_request_response', {
        method: 'POST',
        body: JSON.stringify({ p_token_hash: tokenHash, p_response: response }),
      });
      if (results !== true) return res.status(410).json({ error: 'This reply link has expired, has already been used, or the request is no longer pending.' });
      return res.json({ submitted: true });
    } catch (error) {
      console.error('Applicant follow-up submission failed:', error.message);
      return res.status(503).json({ error: 'Unable to save your response right now.' });
    }
  },
);

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'File exceeds the 25 MB limit.' : 'Invalid upload request.' });
  }
  console.error('Unhandled request error:', error.message);
  res.status(400).json({ error: error.message || 'Invalid request.' });
});

app.listen(PORT, () => {
  console.log(`LORIS upload API listening on port ${PORT}`);
  if (!allowedOrigins.size) console.warn('FRONTEND_ORIGIN is empty; browser cross-origin requests will be denied.');
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) console.warn('Supabase server credentials are not configured; protected routes will return 503.');
  if (!r2Ready) console.warn('R2 credentials are not configured; upload/delete routes will return 503.');
});
