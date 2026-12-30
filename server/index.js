'use strict';

require('dotenv').config();

const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const app = express();
const PORT = Number(process.env.PORT || 3001);
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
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
  { bucket: process.env.BUCKET_PDF, publicUrl: process.env.URL_PDF, extensions: ['.pdf', '.docx', '.pptx'] },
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
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, RateLimit-Remaining, Retry-After');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Organisation-Id, Range');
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

// Verify the bearer token with Supabase Auth itself. No client-supplied user ID is trusted.
async function authenticate(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: 'A valid access token is required.' });

    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${match[1]}`,
      },
    });
    if (!response.ok) return res.status(401).json({ error: 'The access token is invalid or expired.' });

    const user = await response.json();
    if (!user || !user.id) return res.status(401).json({ error: 'Unable to identify the authenticated user.' });
    req.authUser = user;
    req.accessToken = match[1];
    next();
  } catch (error) {
    console.error('Authentication verification failed:', error.message);
    res.status(503).json({ error: 'Authentication verification is temporarily unavailable.' });
  }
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
    const allowedExtensions = ['.pdf', '.docx', '.pptx', '.epub', '.mp3', '.mp4', '.jpg', '.jpeg', '.png'];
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
  // Office Open XML files are ZIP containers: check the ZIP signature AND the part folder that identifies the format.
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  if (extension === '.docx' && isZip && buffer.includes(Buffer.from('word/'))) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (extension === '.pptx' && isZip && buffer.includes(Buffer.from('ppt/'))) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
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

// Older DOCX/PPTX uploads may predate Group B's org-{id}/ object-key layout.
// A user-token RLS lookup plus the matching tenant header has already proven
// access to this material before this migration is called. Move that exact
// legacy object into the tenant namespace, then update only this material row.
async function migrateLegacyOfficeObject(material, object) {
  const organisationId = material.organisation_id;
  if (organisationId == null) throw new Error('This Office document has no organisation owner assigned.');
  const extension = require('node:path').extname(material.file_url || '').toLowerCase();
  if (!['.docx', '.pptx'].includes(extension)) return null;
  const definition = bucketDefinitions.find((item) => item.bucket === object.bucket);
  if (!definition?.publicUrl) throw new Error('The Office document storage URL is not configured.');

  const source = await r2.send(new GetObjectCommand({ Bucket: object.bucket, Key: object.key }));
  if (!source.Body) throw new Error('The Office document could not be read from storage.');
  const newKey = getObjectKey(organisationId, extension);
  try {
    await r2.send(new PutObjectCommand({
      Bucket: object.bucket,
      Key: newKey,
      Body: source.Body,
      ...(source.ContentLength != null ? { ContentLength: source.ContentLength } : {}),
      ContentType: source.ContentType || material.file_type || 'application/octet-stream',
      Metadata: { organisationid: String(organisationId), migrated: 'true' },
    }));
    const newUrl = `${definition.publicUrl.replace(/\/$/, '')}/${newKey}`;
    const query = new URLSearchParams({ select: 'id', id: `eq.${material.id}`, organisation_id: `eq.${organisationId}` });
    const updatedRows = await supabaseRest(`materials?${query.toString()}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ file_url: newUrl }),
    });
    if (!Array.isArray(updatedRows) || updatedRows.length !== 1) {
      throw new Error('The Office document storage reference could not be updated.');
    }
    // Do not delete the legacy key here: it may be referenced by an older
    // record. The tenant-scoped copy is now the canonical object for this row.
    material.file_url = newUrl;
    return { bucket: object.bucket, key: newKey };
  } catch (error) {
    await r2.send(new DeleteObjectCommand({ Bucket: object.bucket, Key: newKey })).catch(() => {});
    throw error;
  }
}

function requireOrganisationAdmin(req, res, next) {
  const organisationId = req.headers['x-organisation-id'];
  if (!organisationId) return res.status(400).json({ error: 'X-Organisation-Id header is required.' });
  isAuthorisedForOrganisation(req.authUser.id, organisationId).then((result) => {
    if (!result.allowed || result.profile?.platform_role === 'platform_manager') {
      return res.status(403).json({ error: 'An active organisation-admin membership is required.' });
    }
    req.organisationId = String(organisationId);
    req.profile = result.profile;
    next();
  }).catch((error) => {
    console.error('Organisation admin check failed:', error.message);
    res.status(503).json({ error: 'Could not verify organisation permissions.' });
  });
}

function invitationStatus(row) {
  if (row.revoked_at) return 'revoked';
  if (Date.parse(row.expires_at) <= Date.now()) return 'expired';
  if (Number(row.uses_count) >= Number(row.max_uses)) return 'exhausted';
  return 'active';
}

function invitationResponse(row) {
  return {
    id: row.id, code: row.code, organisationId: Number(row.organisation_id), role: row.role,
    createdAt: row.created_at, expiresAt: row.expires_at, maxUses: row.max_uses,
    usesCount: Number(row.uses_count), revokedAt: row.revoked_at, status: invitationStatus(row),
  };
}

function newInvitationCode() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const part = () => Array.from({ length: 4 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  return `LORIS-${part()}-${part()}-${part()}`;
}

app.post('/api/organisation/invitation-codes', rateLimit({ limit: 10, keyPrefix: 'org-invitation-create' }), authenticate, requireOrganisationAdmin, async (req, res) => {
  const { role, expiresAt, maxUses } = req.body || {};
  const expiry = Date.parse(expiresAt);
  if (!['admin', 'end_user'].includes(role) || !Number.isFinite(expiry) || expiry <= Date.now() || !Number.isInteger(maxUses) || maxUses < 1) {
    return res.status(400).json({ error: 'Provide a valid role, future expiry date, and positive maximum use count.' });
  }
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = newInvitationCode();
      try {
        const rows = await supabaseRest('InvitationCodes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ organisation_id: Number(req.organisationId), code, role, expires_at: new Date(expiry).toISOString(), max_uses: maxUses, uses_count: 0 }) });
        if (rows?.[0]) return res.status(201).json(invitationResponse(rows[0]));
      } catch (error) {
        if (/Supabase request failed \(409\)/.test(error.message)) continue;
        throw error;
      }
    }
    return res.status(503).json({ error: 'Could not generate a unique invitation code. Try again.' });
  } catch (error) {
    console.error('Invitation creation failed:', error.message);
    return res.status(503).json({ error: 'Could not create the invitation.' });
  }
});

app.get('/api/organisation/invitation-codes', authenticate, requireOrganisationAdmin, async (req, res) => {
  try {
    const query = new URLSearchParams({ select: '*', organisation_id: `eq.${req.organisationId}`, order: 'created_at.desc' });
    const rows = await supabaseRest(`InvitationCodes?${query}`);
    const status = String(req.query.status || 'all');
    const search = String(req.query.search || '').trim().toUpperCase();
    let items = (rows || []).map(invitationResponse);
    const counts = { all: items.length, active: 0, expired: 0, exhausted: 0, revoked: 0 };
    for (const item of items) counts[item.status] += 1;
    if (status !== 'all') items = items.filter((item) => item.status === status);
    if (search) items = items.filter((item) => item.code.includes(search));
    const total = items.length;
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 50));
    return res.json({ items: items.slice((page - 1) * pageSize, page * pageSize), total, counts });
  } catch (error) {
    console.error('Invitation listing failed:', error.message);
    return res.status(503).json({ error: 'Could not load invitations.' });
  }
});

app.post('/api/organisation/invitation-codes/:id/revoke', authenticate, requireOrganisationAdmin, async (req, res) => {
  try {
    const query = new URLSearchParams({ id: `eq.${req.params.id}`, organisation_id: `eq.${req.organisationId}`, revoked_at: 'is.null', select: 'id' });
    const rows = await supabaseRest(`InvitationCodes?${query}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ revoked_at: new Date().toISOString() }) });
    if (!rows?.length) return res.status(404).json({ error: 'Invitation not found or already revoked.' });
    return res.json({ id: rows[0].id, revoked: true });
  } catch (error) {
    console.error('Invitation revocation failed:', error.message);
    return res.status(503).json({ error: 'Could not revoke the invitation.' });
  }
});

app.get('/api/organisation/users/search', rateLimit({ limit: 30, keyPrefix: 'org-user-search' }), authenticate, requireOrganisationAdmin, async (req, res) => {
  const search = String(req.query.q || '').trim().toLowerCase();
  if (search.length < 3 || search.length > 254) return res.status(400).json({ error: 'Enter at least 3 characters to search.' });
  try {
    const query = new URLSearchParams({ select: 'id,full_name,email', email: `ilike.*${search.replace(/[,*()%\\]/g, '')}*`, platform_role: 'neq.platform_manager', limit: '20' });
    const profiles = await supabaseRest(`Profiles?${query}`);
    const memberships = await supabaseRest(`Memberships?select=user_id&organisation_id=eq.${req.organisationId}`);
    const existing = new Set((memberships || []).map((item) => item.user_id));
    return res.json({ items: (profiles || []).filter((item) => !existing.has(item.id)).map((item) => ({ id: item.id, fullName: item.full_name || '', email: item.email || '' })) });
  } catch (error) {
    console.error('Existing-user search failed:', error.message);
    return res.status(503).json({ error: 'Could not search existing users.' });
  }
});

app.post('/api/organisation/members', rateLimit({ limit: 30, keyPrefix: 'org-member-add' }), authenticate, requireOrganisationAdmin, async (req, res) => {
  const { userId, role } = req.body || {};
  if (typeof userId !== 'string' || !userId || !['admin', 'end_user'].includes(role)) return res.status(400).json({ error: 'Provide an existing user and a valid organisation role.' });
  try {
    const profileQuery = new URLSearchParams({ select: 'id,platform_role', id: `eq.${userId}`, limit: '1' });
    const profiles = await supabaseRest(`Profiles?${profileQuery}`);
    if (!profiles?.length) return res.status(404).json({ error: 'User not found.' });
    if (profiles[0].platform_role === 'platform_manager') return res.status(403).json({ error: 'Platform managers cannot be added to an organisation.' });
    const dupe = await supabaseRest(`Memberships?select=id&user_id=eq.${encodeURIComponent(userId)}&organisation_id=eq.${req.organisationId}&limit=1`);
    if (dupe?.length) return res.status(409).json({ error: 'This user is already connected to the organisation.' });
    const rows = await supabaseRest('Memberships', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ user_id: userId, organisation_id: Number(req.organisationId), role, status: 'active' }) });
    return res.status(201).json({ id: rows?.[0]?.id, userId, organisationId: Number(req.organisationId), role, status: 'active' });
  } catch (error) {
    console.error('Adding existing user failed:', error.message);
    if (/Supabase request failed \(409\)|duplicate key/i.test(error.message)) return res.status(409).json({ error: 'This user is already connected to the organisation.' });
    return res.status(503).json({ error: 'Could not add the existing user.' });
  }
});

// Organisation admin creates a brand-new account and adds it to their organisation in one step.
// The admin chooses a temporary password and shares it with the person directly.
async function supabaseAuthAdmin(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/admin/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { ok: response.ok, status: response.status, body };
}


// Self-service account deletion for an authenticated end user.
app.delete(
  '/api/account/delete',
  rateLimit({ limit: 3, keyPrefix: 'account-delete' }),

  // This endpoint only requires Supabase configuration, not R2.
  (req, res, next) => {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(503).json({
        error: 'Supabase server configuration is incomplete.',
      });
    }

    next();
  },

  authenticate,

  rateLimit({
    limit: 2,
    keyPrefix: 'account-delete-user',
    keyGenerator: (req) => req.authUser.id,
  }),

  async (req, res) => {
    let authAccountDeleted = false;

    try {
      // Always use the authenticated user's ID.
      const authUserId = req.authUser.id;

      // Find the user's corresponding LORIS profile.
      const profile = await getProfile(authUserId);

      if (!profile) {
        return res.status(404).json({
          error: 'Your account profile could not be found.',
        });
      }

      // Platform managers cannot use the end-user deletion process.
      if (profile.platform_role === 'platform_manager') {
        return res.status(403).json({
          error: 'This account cannot be deleted through self-service.',
        });
      }

      // Keep organisation-admin account handling separate.
      const membershipQuery = new URLSearchParams({
        select: 'role',
        user_id: `eq.${profile.id}`,
        status: 'eq.active',
      });

      const memberships = await supabaseRest(
        `Memberships?${membershipQuery.toString()}`
      );

      if (
        Array.isArray(memberships) &&
        memberships.some((membership) => membership.role === 'admin')
      ) {
        return res.status(403).json({
          error:
            'This account cannot be deleted through the end-user self-service process.',
        });
      }

      // Delete the authenticated Supabase Auth account.
      const authDeletion = await supabaseAuthAdmin(
        `users/${encodeURIComponent(authUserId)}`,
        { method: 'DELETE' }
      );

      if (!authDeletion.ok) {
        console.error(
          'Self-service Auth deletion failed with status:',
          authDeletion.status
        );

        return res.status(503).json({
          error: 'Your account could not be deleted. Please try again.',
        });
      }

      authAccountDeleted = true;

      // Supabase may already have removed the profile through a
      // foreign-key cascade. Check before attempting another deletion.
      let remainingProfile = await getProfile(authUserId);

      if (remainingProfile) {
        // If the profile still exists, explicitly delete it.
        const profileQuery = new URLSearchParams({
          id: `eq.${remainingProfile.id}`,
        });

        await supabaseRest(
          `Profiles?${profileQuery.toString()}`,
          {
            method: 'DELETE',
            headers: { Prefer: 'return=representation' },
          }
        );

        // Verify that the profile is actually gone.
        remainingProfile = await getProfile(authUserId);
      }

      if (remainingProfile) {
        throw new Error(
          'Auth account was deleted, but the matching profile still exists.'
        );
      }

      return res.status(200).json({
        message: 'Your account has been deleted successfully.',
      });

    } catch (error) {
      console.error(
        'Self-service account deletion failed:',
        error.message
      );

      if (authAccountDeleted) {
        return res.status(500).json({
          error:
            'Your sign-in account was deleted, but profile cleanup needs administrator attention.',
        });
      }

      return res.status(500).json({
        error:
          'An error occurred while deleting your account. Please try again.',
      });
    }
  }
);


app.post('/api/organisation/members/create', rateLimit({ limit: 20, keyPrefix: 'org-member-create' }), authenticate, requireOrganisationAdmin, async (req, res) => {
  const { fullName, email, password, role } = req.body || {};
  const name = typeof fullName === 'string' ? fullName.trim() : '';
  const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (name.length < 2 || name.length > 120) return res.status(400).json({ error: 'Enter the person\'s full name.' });
  if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) return res.status(400).json({ error: 'The temporary password must be 8 to 72 characters.' });
  if (!['admin', 'end_user'].includes(role)) return res.status(400).json({ error: 'Choose a valid organisation role.' });

  let createdAuthId = null;
  try {
    const existing = await supabaseRest(`Profiles?select=id&email=ilike.${encodeURIComponent(address.replace(/[,*()%\\]/g, ''))}&limit=1`);
    if (existing?.length) return res.status(409).json({ error: 'An account with this email already exists. Search for it with "Add an existing user" instead.' });

    const created = await supabaseAuthAdmin('users', {
      method: 'POST',
      body: JSON.stringify({ email: address, password, email_confirm: true, user_metadata: { full_name: name } }),
    });
    if (!created.ok) {
      if (created.status === 422 || /already|registered|exists/i.test(JSON.stringify(created.body || {}))) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      console.error('Auth admin create user failed with status', created.status);
      return res.status(503).json({ error: 'Could not create the account.' });
    }
    createdAuthId = created.body?.id || null;
    if (!createdAuthId) return res.status(503).json({ error: 'Could not create the account.' });

    // The auth.users trigger creates the Profiles row; look it up to link the membership.
    const profiles = await supabaseRest(`Profiles?select=id&auth_user_id=eq.${encodeURIComponent(createdAuthId)}&limit=1`);
    const profileId = profiles?.[0]?.id;
    if (!profileId) throw new Error('Profile was not created for the new account.');

    const rows = await supabaseRest('Memberships', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: profileId, organisation_id: Number(req.organisationId), role, status: 'active' }),
    });
    return res.status(201).json({ id: rows?.[0]?.id, userId: profileId, email: address, fullName: name, organisationId: Number(req.organisationId), role, status: 'active' });
  } catch (error) {
    console.error('Creating member failed:', error.message);
    // Roll back the half-created account so the email can be used again.
    if (createdAuthId) await supabaseAuthAdmin(`users/${encodeURIComponent(createdAuthId)}`, { method: 'DELETE' }).catch(() => {});
    return res.status(503).json({ error: 'Could not create the member. Nothing was saved.' });
  }
});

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

      // Remove the database record first (authorised above, via the service role so a
      // missing/mismatched RLS delete policy cannot block an authorised admin). If this
      // fails nothing has been removed from storage, so the material is never left
      // as a record pointing at deleted files.
      await supabaseRest(`materials?id=eq.${materialId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });

      // Storage deletes are idempotent, so a retry after a partial failure is safe.
      await Promise.all(objects.map((object) => r2.send(new DeleteObjectCommand({
        Bucket: object.bucket,
        Key: object.key,
      }))));
      res.json({ message: 'Material record and files deleted.', recordDeleted: true });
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

async function readableMaterial(token, materialId) {
  if (typeof materialId !== 'string' || !UUID_RE.test(materialId)) return null;
  const q = new URLSearchParams({ select: 'id,organisation_id,file_url,file_type,file_size,status', id: `eq.${materialId}`, limit: '1' });
  const result = await userRest(token, `materials?${q.toString()}`);
  return result.ok && Array.isArray(result.body) && result.body[0] ? result.body[0] : null;
}

function validateMaterialOrganisation(req, res, material) {
  const materialOrganisationId = material.organisation_id;
  const activeOrganisationId = req.headers['x-organisation-id'];

  // Legacy/global materials may have no organisation owner. Tenant-owned
  // materials must always be requested with their explicit active tenant.
  if (materialOrganisationId != null && !activeOrganisationId) {
    res.status(400).json({ error: 'X-Organisation-Id header is required for this material.' });
    return false;
  }
  if (
    activeOrganisationId &&
    String(activeOrganisationId) !== String(materialOrganisationId ?? '')
  ) {
    res.status(403).json({ error: 'Access denied: Material belongs to a different organisation.' });
    return false;
  }
  return true;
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
  // Higher limit than other routes: a PDF opened with Range requests fetches it in several chunks.
  rateLimit({ limit: 300, keyPrefix: 'file' }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    try {
      const material = await readableMaterial(req.accessToken, req.params.id);
      if (!material || material.status !== 'published') return res.status(404).json({ error: 'Material not found.' });

      // Group B tenant boundary: the active organisation header must match,
      // and the physical R2 object must always belong to the material owner.
      if (!validateMaterialOrganisation(req, res, material)) return;

      let object = resolveStoredObject(material.file_url);
      if (!object) return res.status(404).json({ error: 'The stored file could not be located.' });

      const expectedPrefix = material.organisation_id == null
        ? null
        : `org-${material.organisation_id}/`;
      if (expectedPrefix && !object.key.startsWith(expectedPrefix)) {
        const extension = require('node:path').extname(material.file_url || '').toLowerCase();
        if (['.docx', '.pptx'].includes(extension)) {
          try {
            object = await migrateLegacyOfficeObject(material, object);
          } catch (migrationError) {
            console.error(`Office tenant migration failed for material ${material.id}:`, migrationError.message);
            return res.status(502).json({ error: 'This Office document needs a storage migration before it can be opened. Please contact your organisation administrator.' });
          }
        }
        if (!object || !object.key.startsWith(expectedPrefix)) {
          console.error(`SECURITY ALERT: Cross-org access attempted. Material Org: ${material.organisation_id}, File Path: ${object?.key || 'unresolved'}`);
          return res.status(403).json({ error: 'Access denied: Office document is not stored in its organisation folder.' });
        }
      }

      // HTTP Range support (single byte range) so readers can open large PDFs without downloading the whole file.
      let range;
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string') {
        const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (!m || (m[1] === '' && m[2] === '')) {
          res.setHeader('Content-Range', 'bytes */*');
          return res.status(416).json({ error: 'Invalid Range header.' });
        }
        range = rangeHeader.trim();
      }

      let result;
      try {
        result = await r2.send(new GetObjectCommand({ Bucket: object.bucket, Key: object.key, ...(range ? { Range: range } : {}) }));
      } catch (error) {
        if (range && (error.name === 'InvalidRange' || error.$metadata?.httpStatusCode === 416)) {
          res.setHeader('Content-Range', 'bytes */*');
          return res.status(416).json({ error: 'Requested range is not satisfiable.' });
        }
        throw error;
      }
      res.setHeader('Content-Type', result.ContentType || material.file_type || 'application/octet-stream');
      res.setHeader('Accept-Ranges', 'bytes');
      if (range && result.ContentRange) {
        res.status(206);
        res.setHeader('Content-Range', result.ContentRange);
      }
      if (result.ContentLength != null) res.setHeader('Content-Length', String(result.ContentLength));
      // Private, never stored by shared caches. Repeat access is served by the device's offline copy.
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      result.Body.on('error', () => res.destroy());
      result.Body.pipe(res);
    } catch (error) {
      console.error('File delivery failed:', error.message);
      if (!res.headersSent) res.status(502).json({ error: 'Could not retrieve the file.' });
    }
  },
);

// Issue a short-lived playback URL after verifying the signed-in user's access.
// The browser can use this URL directly for Range-based video playback.
app.post(
  "/api/materials/:id/playback-url",
  rateLimit({ limit: 60, keyPrefix: "media-playback-url" }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    try {
      const material = await readableMaterial(req.accessToken, req.params.id);
      if (!material || material.status !== "published") {
        return res.status(404).json({ error: "Material not found." });
      }

      if (!validateMaterialOrganisation(req, res, material)) return;

      const object = resolveStoredObject(material.file_url);
      if (!object) {
        return res
          .status(404)
          .json({ error: "The stored file could not be located." });
      }

      const expectedPrefix = material.organisation_id == null
        ? null
        : `org-${material.organisation_id}/`;
      if (expectedPrefix && !object.key.startsWith(expectedPrefix)) {
        console.error(`SECURITY ALERT: Playback URL cross-org path rejected for material ${material.id}.`);
        return res.status(403).json({ error: "Access denied: File path does not match organisation." });
      }

      const expiresIn = 3600;
      const url = await getSignedUrl(
        r2,
        new GetObjectCommand({
          Bucket: object.bucket,
          Key: object.key,
          ResponseContentDisposition: "inline",
          ...(material.file_type
            ? { ResponseContentType: material.file_type }
            : {}),
        }),
        { expiresIn },
      );

      return res.json({ url, expiresIn });
    } catch (error) {
      console.error("Playback URL creation failed:", error.message);
      return res
        .status(502)
        .json({ error: "Could not prepare this media for playback." });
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
      if (!validateMaterialOrganisation(req, res, material)) return;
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
  // "Keep my version" after a conflict: the client re-sends the change with force=true.
  // The row is still scoped to the authenticated user and written with the user's own token (RLS applies).
  const force = op.force === true;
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
      if (!force && Number.isFinite(clientTime) && Date.parse(row.updated_at) > clientTime) return { status: 'conflict', message: 'Newer progress already exists on the server.' };
      const r = await userRest(token, `${table}?id=eq.${row.id}&user_id=eq.${userId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(clean({ ...fields, updated_at: new Date().toISOString() })) });
      return r.ok ? { status: 'synced' } : { status: r.status === 403 ? 'forbidden' : 'failed', message: 'Progress update was rejected.' };
    }
  }

  if (op.entity === 'note') {
    const q = new URLSearchParams({ select: 'updated_at', id: `eq.${rowId}`, user_id: `eq.${userId}`, limit: '1' });
    const existing = await userRest(token, `${table}?${q.toString()}`);
    const row = existing.ok && existing.body && existing.body[0];
    if (row && !force && Number.isFinite(clientTime) && Date.parse(row.updated_at) > clientTime) return { status: 'conflict', message: 'The note was changed more recently on the server.' };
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

// Platform Manager decision email. Called by the platform dashboard right after a request is approved/rejected.
// Sends through Resend's HTTP API when RESEND_API_KEY is set; otherwise reports that no email was sent.
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const EMAIL_FROM = process.env.EMAIL_FROM || '';
const APP_URL = 'https://loris-five.vercel.app';
const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

app.post(
  '/api/notifications/organisation-decision',
  rateLimit({ limit: 20, keyPrefix: 'org-decision' }),
  requiredServerConfig,
  authenticate,
  async (req, res) => {
    try {
      const profile = await getProfile(req.authUser.id);
      if (!profile || profile.platform_role !== 'platform_manager') {
        return res.status(403).json({ error: 'Only platform managers can send decision emails.' });
      }
      const requestId = req.body && req.body.requestId;
      if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)) {
        return res.status(400).json({ error: 'A valid requestId is required.' });
      }
      const rows = await supabaseRest(`organisation_requests?${new URLSearchParams({ select: 'id,organisation_name,email,status,review_notes', id: `eq.${requestId}`, limit: '1' })}`);
      const request = rows && rows[0];
      if (!request) return res.status(404).json({ error: 'Organisation request not found.' });
      if (request.status !== 'approved' && request.status !== 'rejected') {
        return res.status(409).json({ error: 'This request has not been decided yet.' });
      }
      if (!RESEND_API_KEY || !EMAIL_FROM) {
        return res.status(202).json({ sent: false, reason: 'Email is not configured on the server (RESEND_API_KEY and EMAIL_FROM).' });
      }

      const name = escapeHtml(request.organisation_name);
      const approved = request.status === 'approved';
      const loginUrl = APP_URL ? `${APP_URL}/organisation/login` : '';
      const subject = approved ? `Your LORIS organisation "${request.organisation_name}" has been approved` : `Update on your LORIS organisation registration`;
      const rejectionReason = String(request.review_notes || '').trim();
      const safeReason = escapeHtml(rejectionReason).replace(/\r?\n/g, '<br>');
      const html = approved
        ? `<p>Good news: your organisation registration for <strong>${name}</strong> has been approved.</p><p>You can now log in and access LORIS as an organisation administrator.</p>${loginUrl ? `<p><a href="${loginUrl}">Log in to LORIS</a></p>` : ''}`
        : `<p>Thank you for registering <strong>${name}</strong> with LORIS. After review, we were unable to approve this registration.</p>${rejectionReason ? `<p><strong>Reason for rejection:</strong></p><p>${safeReason}</p>` : ''}<p>If you think this is a mistake, please contact LORIS support.</p>`;

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: EMAIL_FROM, to: [request.email], subject, html }),
      });
      if (!response.ok) {
        console.error('Decision email failed with status', response.status);
        return res.status(502).json({ sent: false, reason: 'The email provider rejected the message.' });
      }
      res.json({ sent: true });
    } catch (error) {
      console.error('Decision email error:', error.message);
      res.status(500).json({ sent: false, reason: 'Unexpected server error.' });
    }
  },
);


// Platform Manager request history and applicant follow-up workflow.
async function requirePlatformManagerRequest(req, res) {
  const profile = await getProfile(req.authUser.id);
  if (!profile || profile.platform_role !== 'platform_manager') {
    res.status(403).json({ error: 'Only platform managers can access organisation requests.' });
    return false;
  }
  return true;
}

app.get('/api/platform/dashboard', rateLimit({ limit: 60, keyPrefix: 'platform-dashboard' }), requiredServerConfig, authenticate, async (req, res) => {
  try {
    if (!(await requirePlatformManagerRequest(req, res))) return;
    const allRequests = await supabaseRest(`organisation_requests?${new URLSearchParams({ select: '*', order: 'created_at.desc', limit: '1000' })}`) || [];
    const followups = await supabaseRest(`organisation_request_followups?${new URLSearchParams({ select: 'id,request_id,question,response,asked_at,responded_at', order: 'asked_at.asc', limit: '5000' })}`).catch(() => []) || [];
    const byRequest = new Map();
    for (const item of followups) {
      if (!byRequest.has(item.request_id)) byRequest.set(item.request_id, []);
      byRequest.get(item.request_id).push({ id: item.id, question: item.question, response: item.response, asked_at: item.asked_at, responded_at: item.responded_at });
    }
    const enriched = allRequests.map((request) => ({ ...request, followups: byRequest.get(request.id) || [] }));
    const offset = Math.max(0, Math.min(5000, Number.parseInt(String(req.query.requestsOffset || '0'), 10) || 0));
    const requests = enriched.slice(offset, offset + 25);
    const pendingTotal = allRequests.filter((r) => r.status === 'pending').length;
    res.json({ organisations: [], organisationTotal: 0, requests, requestTotal: allRequests.length, pendingTotal });
  } catch (error) {
    console.error('Platform dashboard request history failed:', error.message);
    res.status(503).json({ error: 'Unable to load organisation request history.' });
  }
});

app.post('/api/notifications/organisation-details-request', rateLimit({ limit: 10, keyPrefix: 'org-details-email' }), requiredServerConfig, authenticate, async (req, res) => {
  try {
    if (!(await requirePlatformManagerRequest(req, res))) return;
    const requestId = req.body?.requestId;
    const rawMessage = req.body?.message;
    if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)) return res.status(400).json({ error: 'A valid requestId is required.' });
    if (typeof rawMessage !== 'string' || !rawMessage.trim() || rawMessage.length > 3000) return res.status(400).json({ error: 'Please provide a message of at most 3000 characters.' });
    const rows = await supabaseRest(`organisation_requests?${new URLSearchParams({ select: 'id,organisation_name,email,status', id: `eq.${requestId}`, limit: '1' })}`);
    const request = rows?.[0];
    if (!request) return res.status(404).json({ error: 'Organisation request not found.' });
    if (request.status !== 'pending') return res.status(409).json({ error: 'More information can only be requested for a pending registration.' });
    if (!APP_URL) return res.status(503).json({ error: 'APP_URL must be configured before applicant replies can be collected.' });
    if (!RESEND_API_KEY || !EMAIL_FROM) return res.status(202).json({ sent: false, reason: 'Email is not configured on the server (RESEND_API_KEY and EMAIL_FROM).' });

    const responseToken = crypto.randomBytes(32).toString('base64url');
    const responseTokenHash = crypto.createHash('sha256').update(responseToken).digest('hex');
    const tokenExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const messageText = rawMessage.trim();
    await supabaseRest('organisation_request_followups', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ request_id: requestId, question: messageText, response: null, response_token_hash: responseTokenHash, token_expires_at: tokenExpiresAt, asked_at: new Date().toISOString(), responded_at: null }) });
    const safeName = escapeHtml(String(request.organisation_name || 'your organisation'));
    const safeMessage = escapeHtml(messageText).replace(/\r?\n/g, '<br>');
    const responseUrl = `${APP_URL}/organisation-request-response?token=${encodeURIComponent(responseToken)}`;
    const html = `<p>Hello,</p><p>We are reviewing the registration request for <strong>${safeName}</strong> and need some additional information:</p><p>${safeMessage}</p><p>This secure response link expires in 30 days and can be used once.</p><p><a href="${responseUrl}">Respond to the registration question</a></p><p>Regards,<br>LORIS Platform Team</p>`;
    const email = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: EMAIL_FROM, to: [request.email], subject: 'More information needed for your LORIS registration', html }) });
    if (!email.ok) {
      await supabaseRest(`organisation_request_followups?response_token_hash=eq.${responseTokenHash}`, { method: 'DELETE' }).catch(() => {});
      return res.status(502).json({ sent: false, reason: 'The email provider rejected the message.' });
    }
    res.json({ sent: true });
  } catch (error) {
    console.error('Additional-information request failed:', error.message);
    res.status(503).json({ sent: false, reason: 'Unable to send the additional-information request.' });
  }
});

app.get('/api/organisation-request-followup', rateLimit({ limit: 20, keyPrefix: 'org-followup-read' }), async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return res.status(400).json({ error: 'This reply link is invalid.' });
  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const rows = await supabaseRest(`organisation_request_followups?${new URLSearchParams({ select: 'request_id,question,token_expires_at,response_token_hash', response_token_hash: `eq.${tokenHash}`, limit: '1' })}`);
    const followup = rows?.[0];
    if (!followup || !followup.response_token_hash || Date.parse(followup.token_expires_at) <= Date.now()) return res.status(410).json({ error: 'This reply link has expired or has already been used.' });
    const requests = await supabaseRest(`organisation_requests?${new URLSearchParams({ select: 'status', id: `eq.${followup.request_id}`, limit: '1' })}`);
    if (!requests?.[0] || requests[0].status !== 'pending') return res.status(410).json({ error: 'This registration request is no longer awaiting a response.' });
    res.json({ question: followup.question });
  } catch (error) {
    console.error('Applicant follow-up lookup failed:', error.message);
    res.status(503).json({ error: 'Unable to load this reply form right now.' });
  }
});

app.post('/api/organisation-request-followup', rateLimit({ limit: 8, keyPrefix: 'org-followup-reply' }), async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const response = typeof req.body?.response === 'string' ? req.body.response.trim() : '';
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return res.status(400).json({ error: 'This reply link is invalid.' });
  if (!response || response.length > 3000) return res.status(400).json({ error: 'Please provide a response of at most 3000 characters.' });
  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const result = await supabaseRest('rpc/loris_submit_organisation_request_response', { method: 'POST', body: JSON.stringify({ p_token_hash: tokenHash, p_response: response }) });
    if (result !== true) return res.status(410).json({ error: 'This reply link has expired, has already been used, or the request is no longer pending.' });
    res.json({ submitted: true });
  } catch (error) {
    console.error('Applicant follow-up submission failed:', error.message);
    res.status(503).json({ error: 'Unable to save your response right now.' });
  }
});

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
