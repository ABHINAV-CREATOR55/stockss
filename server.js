'use strict';

const express = require('express');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const COOKIE_NAME = 'stockflow_session';
const OAUTH_STATE_COOKIE = 'stockflow_oauth_state';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const SESSION_TTL_HOURS = clampNumber(process.env.SESSION_TTL_HOURS, 1, 24 * 30, 168);
const SESSION_TTL_MS = SESSION_TTL_HOURS * 60 * 60 * 1000;
const PASSWORD_MIN_LENGTH = clampNumber(process.env.PASSWORD_MIN_LENGTH, 8, 128, 12);
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_PER_ACCOUNT = clampNumber(process.env.LOGIN_MAX_PER_ACCOUNT, 3, 100, 8);
const LOGIN_MAX_PER_IP = clampNumber(process.env.LOGIN_MAX_PER_IP, 5, 500, 30);
const REGISTER_WINDOW_MS = 60 * 60 * 1000;
const REGISTER_MAX_PER_IP = clampNumber(process.env.REGISTER_MAX_PER_IP, 1, 200, 10);
const JSON_LIMIT = process.env.JSON_LIMIT || '1mb';

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || '';
const GOOGLE_ENABLED = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_REDIRECT_URI);
// Overridable for local tests with a mock OAuth provider.
const GOOGLE_AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = process.env.GOOGLE_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo';

const SESSION_SECRET = process.env.SESSION_SECRET || (IS_PROD ? '' : crypto.randomBytes(32).toString('hex'));
if (!SESSION_SECRET) {
  console.error('FATAL: SESSION_SECRET must be set when NODE_ENV=production.');
  process.exit(1);
}
if (IS_PROD && SESSION_SECRET.length < 32) {
  console.error('FATAL: SESSION_SECRET must be at least 32 characters in production.');
  process.exit(1);
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

// Bootstrap owner/CA accounts. They are seeded into the database and share the
// original "main" workspace, preserving all existing data.
const BOOTSTRAP_USERS = [
  {
    id: 'usr-owner',
    username: process.env.OWNER_USERNAME || 'owner',
    password: process.env.OWNER_PASSWORD || '',
    role: 'Owner',
    name: 'Owner'
  },
  {
    id: 'usr-ca',
    username: process.env.CA_USERNAME || 'ca',
    password: process.env.CA_PASSWORD || '',
    role: 'CA',
    name: 'CA'
  }
];

function validateConfiguration() {
  for (const user of BOOTSTRAP_USERS) {
    if (!user.password) {
      if (IS_PROD) {
        console.error(`FATAL: ${user.role} password is not set (OWNER_PASSWORD / CA_PASSWORD).`);
        process.exit(1);
      }
      user.password = crypto.randomBytes(9).toString('base64url');
      console.warn(`[dev] Generated temporary ${user.role} password for "${user.username}": ${user.password}`);
    }
    if (user.password.length < PASSWORD_MIN_LENGTH) {
      const message = `${user.role} password must be at least ${PASSWORD_MIN_LENGTH} characters long.`;
      if (IS_PROD) {
        console.error('FATAL: ' + message);
        process.exit(1);
      }
      console.warn('[dev] WARNING: ' + message);
    }
  }
  if (!process.env.DATABASE_URL && IS_PROD) {
    console.error('FATAL: DATABASE_URL must be set in production.');
    process.exit(1);
  }
  const googleParts = [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI].filter(Boolean).length;
  if (googleParts > 0 && googleParts < 3) {
    console.warn('Google sign-in is disabled: set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI together.');
  }
}
validateConfiguration();

const EMPTY_STATE = {
  currency: 'INR',
  businessName: 'StockFlow Store',
  items: [],
  recipes: {},
  productionRuns: [],
  salesOrders: [],
  expenses: [],
  ads: [],
  research: [],
  activity: []
};

let dummyPasswordHash = null;

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

let pool;
const USE_MEMORY_DB = !IS_PROD && (!process.env.DATABASE_URL || process.env.PG_MEM === '1');
if (USE_MEMORY_DB) {
  // pg-mem is a devDependency used for local development and tests. It is never
  // loaded in production.
  const { newDb } = require('pg-mem');
  const { Pool: MemoryPool } = newDb().adapters.createPg();
  pool = new MemoryPool();
  console.warn('[dev] Using in-memory PostgreSQL (pg-mem). Data is lost on restart.');
} else {
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')
      ? { rejectUnauthorized: false }
      : false
  });
}

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      meta JSONB,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await pool.query(`ALTER TABLE app_state ADD COLUMN IF NOT EXISTS meta JSONB;`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      username TEXT UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      password_hash TEXT,
      google_id TEXT UNIQUE,
      auth_version TEXT NOT NULL,
      last_workspace_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      invite_code TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS memberships (
      user_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, workspace_id)
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      jti TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions (expires_at);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions (user_id);`);
  dummyPasswordHash = await hashPassword(crypto.randomBytes(16).toString('hex'));
  await ensureDefaultWorkspaceAndUsers();
  await cleanupSessions();
}

async function ensureDefaultWorkspaceAndUsers() {
  const existing = await pool.query('SELECT id, invite_code FROM workspaces WHERE id = $1;', ['main']);
  if (existing.rows.length === 0) {
    await pool.query(
      'INSERT INTO workspaces (id, name, invite_code) VALUES ($1, $2, $3);',
      ['main', 'Default workspace', generateInviteCode()]
    );
  } else if (!existing.rows[0].invite_code) {
    await pool.query('UPDATE workspaces SET invite_code = $1 WHERE id = $2;', [generateInviteCode(), 'main']);
  }

  for (const bootstrap of BOOTSTRAP_USERS) {
    const found = await pool.query('SELECT id, password_hash FROM users WHERE id = $1;', [bootstrap.id]);
    const row = found.rows[0];
    if (!row) {
      const hash = await hashPassword(bootstrap.password);
      await pool.query(
        `INSERT INTO users (id, username, name, password_hash, auth_version, last_workspace_id)
         VALUES ($1, $2, $3, $4, $5, $6);`,
        [bootstrap.id, bootstrap.username, bootstrap.name, hash, crypto.randomBytes(32).toString('hex'), 'main']
      );
    } else {
      const matches = row.password_hash ? await verifyPassword(bootstrap.password, row.password_hash) : false;
      if (!matches) {
        const hash = await hashPassword(bootstrap.password);
        await pool.query(
          `UPDATE users SET username = $1, name = $2, password_hash = $3, auth_version = $4, last_workspace_id = 'main'
           WHERE id = $5;`,
          [bootstrap.username, bootstrap.name, hash, crypto.randomBytes(32).toString('hex'), bootstrap.id]
        );
      } else {
        // Keep the configured names in sync without invalidating sessions.
        await pool.query(
          `UPDATE users SET username = $1, name = $2, last_workspace_id = 'main' WHERE id = $3;`,
          [bootstrap.username, bootstrap.name, bootstrap.id]
        );
      }
    }

    const membership = await pool.query(
      'SELECT role FROM memberships WHERE user_id = $1 AND workspace_id = $2;',
      [bootstrap.id, 'main']
    );
    if (membership.rows.length === 0) {
      await pool.query(
        'INSERT INTO memberships (user_id, workspace_id, role) VALUES ($1, $2, $3);',
        [bootstrap.id, 'main', bootstrap.role]
      );
    } else if (membership.rows[0].role !== bootstrap.role) {
      await pool.query(
        'UPDATE memberships SET role = $1 WHERE user_id = $2 AND workspace_id = $3;',
        [bootstrap.role, bootstrap.id, 'main']
      );
    }
  }
}

async function cleanupSessions() {
  try {
    await pool.query(`DELETE FROM auth_sessions WHERE expires_at < NOW();`);
    const revokedCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await pool.query(`DELETE FROM auth_sessions WHERE revoked_at IS NOT NULL AND revoked_at < $1;`, [revokedCutoff]);
  } catch (err) {
    console.error('Session cleanup failed:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Password, user, and token helpers
// ---------------------------------------------------------------------------

function safeStringEquals(a, b) {
  const left = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const right = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(left, right);
}

function generateInviteCode() {
  return crypto.randomBytes(9).toString('base64url');
}

function scryptAsync(password, salt, keylen, options) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(String(password), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
    if (N < 1024 || N > 1048576 || r < 1 || r > 32 || p < 1 || p > 16) return false;
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    if (salt.length === 0 || expected.length === 0) return false;
    const derived = await scryptAsync(String(password), salt, expected.length, { N, r, p, maxmem: 256 * 1024 * 1024 });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

function displayLabel(user) {
  return user.username || user.name || user.email || 'User';
}

class AccountError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

async function findUserById(id) {
  const result = await pool.query('SELECT * FROM users WHERE id = $1;', [id]);
  return result.rows[0] || null;
}

async function findUserByLogin(identifier) {
  const value = String(identifier ?? '').trim();
  if (!value) return null;
  const result = await pool.query(
    `SELECT * FROM users
     WHERE lower(email) = lower($1) OR username = $1
     ORDER BY CASE WHEN lower(email) = lower($1) THEN 0 ELSE 1 END
     LIMIT 1;`,
    [value]
  );
  return result.rows[0] || null;
}

async function getMemberships(userId) {
  const result = await pool.query(
    `SELECT w.id, w.name, m.role
     FROM memberships m
     JOIN workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = $1
     ORDER BY m.created_at ASC;`,
    [userId]
  );
  return result.rows;
}

async function chooseWorkspace(user) {
  if (user.last_workspace_id) {
    const membership = await pool.query(
      'SELECT role FROM memberships WHERE user_id = $1 AND workspace_id = $2;',
      [user.id, user.last_workspace_id]
    );
    if (membership.rows[0]) return { workspaceId: user.last_workspace_id, role: membership.rows[0].role };
  }
  const first = await pool.query(
    'SELECT workspace_id, role FROM memberships WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1;',
    [user.id]
  );
  return first.rows[0] ? { workspaceId: first.rows[0].workspace_id, role: first.rows[0].role } : null;
}

async function buildMe(userId, workspaceId, role) {
  const user = await findUserById(userId);
  if (!user) return null;
  const workspaceResult = await pool.query('SELECT id, name, invite_code FROM workspaces WHERE id = $1;', [workspaceId]);
  const workspace = workspaceResult.rows[0];
  if (!workspace) return null;
  const workspaces = await getMemberships(userId);
  return {
    authenticated: true,
    id: user.id,
    username: displayLabel(user),
    name: user.name,
    email: user.email,
    role,
    workspace: { id: workspace.id, name: workspace.name },
    workspaces: workspaces.map((entry) => ({ id: entry.id, name: entry.name, role: entry.role })),
    inviteCode: role === 'Owner' ? workspace.invite_code : undefined,
    googleEnabled: GOOGLE_ENABLED,
    googleLinked: Boolean(user.google_id),
    hasPassword: Boolean(user.password_hash)
  };
}

async function createAccount({ email, name, passwordHash, googleId, inviteCode }) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const displayName = String(name ?? '').trim().slice(0, 120) || normalizedEmail.split('@')[0] || 'User';
  return withTransaction(async (client) => {
    const existing = await client.query('SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1;', [normalizedEmail]);
    if (existing.rows.length > 0) throw new AccountError('EMAIL_EXISTS');

    let workspaceId;
    let role;
    if (inviteCode) {
      const workspace = await client.query('SELECT id FROM workspaces WHERE invite_code = $1;', [String(inviteCode)]);
      if (workspace.rows.length === 0) throw new AccountError('INVALID_INVITE');
      workspaceId = workspace.rows[0].id;
      role = 'CA';
    } else {
      workspaceId = 'ws-' + crypto.randomUUID();
      role = 'Owner';
      await client.query(
        'INSERT INTO workspaces (id, name, invite_code) VALUES ($1, $2, $3);',
        [workspaceId, `${displayName}'s workspace`, generateInviteCode()]
      );
      await client.query(
        'INSERT INTO app_state (id, data, meta) VALUES ($1, $2::jsonb, $3::jsonb);',
        [workspaceId, JSON.stringify(EMPTY_STATE), '{}']
      );
    }

    const userId = 'usr-' + crypto.randomUUID();
    await client.query(
      `INSERT INTO users (id, email, username, name, password_hash, google_id, auth_version, last_workspace_id)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7);`,
      [userId, normalizedEmail, displayName, passwordHash || null, googleId || null, crypto.randomBytes(32).toString('hex'), workspaceId]
    );
    await client.query(
      'INSERT INTO memberships (user_id, workspace_id, role) VALUES ($1, $2, $3);',
      [userId, workspaceId, role]
    );
    return { userId, workspaceId, role };
  });
}

function signToken(payloadObject) {
  const payload = Buffer.from(JSON.stringify(payloadObject)).toString('base64url');
  const signature = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const separator = token.lastIndexOf('.');
  if (separator <= 0 || separator === token.length - 1) return null;
  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);

  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const providedBuffer = Buffer.from(signature, 'base64url');
  const expectedBuffer = Buffer.from(expected, 'base64url');
  if (providedBuffer.length !== expectedBuffer.length) return null;
  if (!crypto.timingSafeEqual(providedBuffer, expectedBuffer)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data !== 'object') return null;
    if (typeof data.uid !== 'string' || !data.uid) return null;
    if (typeof data.jti !== 'string' || !data.jti) return null;
    if (typeof data.av !== 'string' || !data.av) return null;
    if (!Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
    return data;
  } catch (_) {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = Object.create(null);
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    let value = part.slice(index + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch (_) {
      // Keep the raw value when it is not valid percent-encoding.
    }
    cookies[name] = value;
  }
  return cookies;
}

function cookieHeader(value, maxAgeSeconds) {
  const attributes = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'SameSite=Lax'
  ];
  if (IS_PROD) attributes.push('Secure');
  return attributes.join('; ');
}

function oauthStateCookie(value, maxAgeSeconds) {
  const attributes = [
    `${OAUTH_STATE_COOKIE}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Path=/api/auth/google',
    `Max-Age=${maxAgeSeconds}`,
    'SameSite=Lax'
  ];
  if (IS_PROD) attributes.push('Secure');
  return attributes.join('; ');
}

async function createSession(user, workspaceId) {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await pool.query(
    'INSERT INTO auth_sessions (jti, user_id, workspace_id, expires_at) VALUES ($1, $2, $3, $4);',
    [jti, user.id, workspaceId, expiresAt]
  );
  const token = signToken({ uid: user.id, jti, av: user.auth_version, exp: expiresAt.getTime() });
  return { token, jti, expiresAt };
}

async function readSession(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;

  const sessionResult = await pool.query(
    'SELECT user_id, workspace_id, expires_at, revoked_at FROM auth_sessions WHERE jti = $1;',
    [payload.jti]
  );
  const row = sessionResult.rows[0];
  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  if (row.user_id !== payload.uid) return null;

  const user = await findUserById(payload.uid);
  if (!user || user.auth_version !== payload.av) {
    await pool.query(
      'UPDATE auth_sessions SET revoked_at = NOW() WHERE jti = $1 AND revoked_at IS NULL;',
      [payload.jti]
    ).catch(() => {});
    return null;
  }

  const membershipResult = await pool.query(
    'SELECT role FROM memberships WHERE user_id = $1 AND workspace_id = $2;',
    [payload.uid, row.workspace_id]
  );
  const membership = membershipResult.rows[0];
  if (!membership) return null;
  return { user, workspaceId: row.workspace_id, role: membership.role, jti: payload.jti };
}

async function revokeSessionFromRequest(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  const payload = verifyToken(token);
  if (!payload) return;
  try {
    await pool.query(
      'UPDATE auth_sessions SET revoked_at = NOW() WHERE jti = $1 AND revoked_at IS NULL;',
      [payload.jti]
    );
  } catch (err) {
    console.error('Session revocation failed:', err.message);
  }
}

async function requireAuth(req, res, next) {
  try {
    const session = await readSession(req);
    if (!session) return res.status(401).json({ error: 'Unauthorized' });
    req.user = session.user;
    req.workspaceId = session.workspaceId;
    req.role = session.role;
    req.sessionJti = session.jti;
    next();
  } catch (err) {
    console.error('Session lookup failed:', err.message);
    res.status(503).json({ error: 'Authentication service unavailable' });
  }
}

async function exchangeGoogleCode(code) {
  const body = new URLSearchParams({
    code,
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    redirect_uri: GOOGLE_REDIRECT_URI,
    grant_type: 'authorization_code'
  });
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Google token exchange failed');
  const data = await response.json();
  if (!data || typeof data.access_token !== 'string') throw new Error('Google token response was empty');
  return data.access_token;
}

async function fetchGoogleProfile(accessToken) {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Google userinfo failed');
  const profile = await response.json();
  if (!profile || typeof profile.sub !== 'string' || typeof profile.email !== 'string') {
    throw new Error('Google profile was incomplete');
  }
  if (profile.email_verified !== true) throw new Error('Google email is not verified');
  return profile;
}

// ---------------------------------------------------------------------------
// Security middleware
// ---------------------------------------------------------------------------

app.disable('x-powered-by');
app.set('trust proxy', 1);

const CSP = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'"
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', CSP);
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Reject cross-site state-changing API requests even if a browser ever sends
// cookies on them. Requests without an Origin header (curl, server-to-server)
// are still allowed; browsers always send Origin for cross-site fetch/XHR.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const parsed = new URL(origin);
    if (parsed.host !== req.headers.host) {
      return res.status(403).json({ error: 'Cross-origin request blocked' });
    }
  } catch (_) {
    return res.status(403).json({ error: 'Cross-origin request blocked' });
  }
  next();
});

app.use(express.json({ limit: JSON_LIMIT, strict: true }));

// ---------------------------------------------------------------------------
// Login rate limiting (in-memory, per instance)
// ---------------------------------------------------------------------------

const loginAttempts = new Map();

function attemptKey(kind, ip, username) {
  return `${kind}:${ip}:${String(username ?? '').toLowerCase()}`;
}

function getAttempt(key) {
  const entry = loginAttempts.get(key);
  if (!entry) return null;
  if (entry.resetAt <= Date.now()) {
    loginAttempts.delete(key);
    return null;
  }
  return entry;
}

function registerFailure(key) {
  const now = Date.now();
  const entry = getAttempt(key) || { count: 0, resetAt: now + LOGIN_WINDOW_MS };
  entry.count += 1;
  entry.resetAt = now + LOGIN_WINDOW_MS;
  loginAttempts.set(key, entry);
  return entry;
}

function retryAfterSeconds(entries) {
  let seconds = 0;
  for (const entry of entries) {
    if (entry) seconds = Math.max(seconds, Math.ceil((entry.resetAt - Date.now()) / 1000));
  }
  return Math.max(1, seconds);
}

const registrationAttempts = new Map();

function getRegistrationAttempt(ip) {
  const key = `register:${ip}`;
  const entry = registrationAttempts.get(key);
  if (!entry) return null;
  if (entry.resetAt <= Date.now()) {
    registrationAttempts.delete(key);
    return null;
  }
  return entry;
}

function recordRegistrationAttempt(ip) {
  const key = `register:${ip}`;
  const now = Date.now();
  const entry = getRegistrationAttempt(ip) || { count: 0, resetAt: now + REGISTER_WINDOW_MS };
  entry.count += 1;
  entry.resetAt = now + REGISTER_WINDOW_MS;
  registrationAttempts.set(key, entry);
  return entry;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of loginAttempts) {
    if (entry.resetAt <= now) loginAttempts.delete(key);
  }
  for (const [key, entry] of registrationAttempts) {
    if (entry.resetAt <= now) registrationAttempts.delete(key);
  }
}, 5 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// State validation and edit attribution
// ---------------------------------------------------------------------------

const ID_RE = /^[A-Za-z0-9_.:@-]{1,120}$/;
const TEXT_MAX = 400;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asString(value, max = TEXT_MAX) {
  return String(value ?? '').trim().slice(0, max);
}

function asNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function asMonth(value) {
  const match = String(value ?? '').match(/^(\d{4})-(0[1-9]|1[0-2])/);
  return match ? `${match[1]}-${match[2]}` : '';
}

function asDate(value) {
  const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asId(value, seen) {
  const id = String(value ?? '');
  if (!ID_RE.test(id) || seen.has(id)) return '';
  seen.add(id);
  return id;
}

function normalize(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function sanitizeState(raw) {
  const input = isPlainObject(raw) ? raw : {};
  const state = {
    currency: ['INR', 'USD', 'EUR'].includes(input.currency) ? input.currency : 'INR',
    businessName: asString(input.businessName, 200) || 'StockFlow Store',
    items: [],
    recipes: {},
    productionRuns: [],
    salesOrders: [],
    expenses: [],
    ads: [],
    research: [],
    activity: []
  };

  // ---- items -------------------------------------------------------------
  const itemIds = new Set();
  for (const source of asArray(input.items).slice(0, 5000)) {
    if (!isPlainObject(source)) continue;
    const id = asId(source.id, itemIds);
    if (!id) continue;
    state.items.push({
      id,
      sku: asString(source.sku, 120),
      name: asString(source.name, 300) || 'Untitled item',
      type: source.type === 'raw' ? 'raw' : 'finished',
      supplier: asString(source.supplier, 300),
      purchaseDate: asDate(source.purchaseDate),
      shipType: asString(source.shipType, 120),
      qtyPurchased: asNumber(source.qtyPurchased),
      qtySold: asNumber(source.qtySold),
      qtyReturned: asNumber(source.qtyReturned),
      qty: asNumber(source.qty),
      unit: asString(source.unit, 40) || 'pcs',
      reorderLevel: asNumber(source.reorderLevel),
      cost: asNumber(source.cost),
      price: asNumber(source.price)
    });
  }

  // ---- recipes -----------------------------------------------------------
  if (isPlainObject(input.recipes)) {
    const recipeKeys = new Set();
    for (const [fgId, materials] of Object.entries(input.recipes)) {
      if (!ID_RE.test(fgId) || recipeKeys.has(fgId)) continue;
      recipeKeys.add(fgId);
      const sanitizedMaterials = [];
      for (const material of asArray(materials).slice(0, 500)) {
        if (!isPlainObject(material)) continue;
        const itemId = String(material.itemId ?? '');
        if (!ID_RE.test(itemId)) continue;
        sanitizedMaterials.push({ itemId, qty: Math.max(0.01, asNumber(material.qty) || 0.01) });
      }
      if (sanitizedMaterials.length > 0) state.recipes[fgId] = sanitizedMaterials;
    }
  }

  // ---- production runs ---------------------------------------------------
  const runIds = new Set();
  for (const source of asArray(input.productionRuns).slice(0, 5000)) {
    if (!isPlainObject(source)) continue;
    const id = asId(source.id, runIds);
    if (!id) continue;
    state.productionRuns.push({
      id,
      productId: ID_RE.test(String(source.productId ?? '')) ? String(source.productId) : '',
      qty: asNumber(source.qty),
      status: source.status === 'completed' ? 'completed' : 'in_progress',
      date: asDate(source.date)
    });
  }

  // ---- sales orders ------------------------------------------------------
  const orderIds = new Set();
  for (const source of asArray(input.salesOrders).slice(0, 20000)) {
    if (!isPlainObject(source)) continue;
    const id = asId(source.id, orderIds);
    if (!id) continue;
    const status = ['pending', 'fulfilled', 'returned'].includes(source.status) ? source.status : 'pending';
    state.salesOrders.push({
      id,
      productId: ID_RE.test(String(source.productId ?? '')) ? String(source.productId) : '',
      customer: asString(source.customer, 300),
      qty: asNumber(source.qty),
      unitPrice: asNumber(source.unitPrice),
      status,
      date: asDate(source.date)
    });
  }

  const itemById = new Map(state.items.map((item) => [item.id, item]));
  const itemByNormalizedName = new Map();
  for (const item of state.items) {
    const nameKey = normalize(item.name);
    if (nameKey && !itemByNormalizedName.has(nameKey)) itemByNormalizedName.set(nameKey, item.id);
    const skuKey = normalize(item.sku);
    if (skuKey && !itemByNormalizedName.has(skuKey)) itemByNormalizedName.set(skuKey, item.id);
  }

  function inferItemIdFromCategory(category) {
    const text = normalize(category);
    const prefixes = ['purchase:', 'restock:', 'auto-restock:'];
    const prefix = prefixes.find((p) => text.startsWith(p));
    if (!prefix) return { itemId: '', source: '', qty: 0 };
    const rest = text.slice(prefix.length).trim();
    let itemId = '';
    for (const item of state.items) {
      if (rest.startsWith(normalize(item.name))) {
        itemId = item.id;
        break;
      }
    }
    const qtyMatch = rest.match(/\(([\d.]+)\s+[^)]*\)\s*$/);
    return {
      itemId,
      source: prefix === 'purchase:' ? 'purchase' : prefix === 'restock:' ? 'restock' : 'auto-restock',
      qty: qtyMatch ? asNumber(qtyMatch[1]) : 0
    };
  }

  // ---- expenses ----------------------------------------------------------
  const expenseIds = new Set();
  for (const source of asArray(input.expenses).slice(0, 20000)) {
    if (!isPlainObject(source)) continue;
    const id = asId(source.id, expenseIds);
    if (!id) continue;
    let itemId = ID_RE.test(String(source.itemId ?? '')) ? String(source.itemId) : '';
    let productId = ID_RE.test(String(source.productId ?? '')) ? String(source.productId) : '';
    let sourceKind = ['purchase', 'restock', 'auto-restock', 'manual'].includes(source.source) ? source.source : '';
    let qty = asNumber(source.qty);

    const hasExplicitLink = Object.prototype.hasOwnProperty.call(source, 'itemId') ||
      Object.prototype.hasOwnProperty.call(source, 'productId');
    if (!hasExplicitLink && !sourceKind) {
      const inferred = inferItemIdFromCategory(source.category);
      itemId = inferred.itemId;
      sourceKind = inferred.source;
      if (inferred.qty && !qty) qty = inferred.qty;
    }
    if (itemId && !itemById.has(itemId)) itemId = '';
    if (productId && !itemById.has(productId)) productId = '';
    if (itemId) productId = itemId;
    else if (productId) itemId = productId;
    if (!sourceKind) sourceKind = 'manual';

    state.expenses.push({
      id,
      category: asString(source.category, 300) || 'Expense',
      amount: asNumber(source.amount),
      month: asMonth(source.month) || new Date().toISOString().slice(0, 7),
      productId: productId && itemById.has(productId) ? productId : '',
      itemId: itemId && itemById.has(itemId) ? itemId : '',
      source: sourceKind,
      qty
    });
  }

  // Keep inventory-linked expense amounts consistent with the current item
  // cost. Quantities stay as recorded, so restock expenses are not double
  // counted against the original purchase expense.
  for (const expense of state.expenses) {
    if (!expense.itemId) continue;
    const item = itemById.get(expense.itemId);
    if (!item) continue;
    if (['purchase', 'restock', 'auto-restock'].includes(expense.source) && expense.qty > 0) {
      expense.amount = Math.round(expense.qty * item.cost * 100) / 100;
    }
  }

  // ---- ads ---------------------------------------------------------------
  const adIds = new Set();
  const dateMonthNames = {
    jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
    apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
    aug: '08', august: '08', sep: '09', sept: '09', september: '09', oct: '10', october: '10',
    nov: '11', november: '11', dec: '12', december: '12'
  };

  function inferAdMonth(ad, expenses) {
    const explicit = asMonth(ad.month);
    if (explicit) return explicit;
    const dateText = String(ad.date ?? '');
    const yearMonth = dateText.match(/(\d{4})[-/](\d{1,2})/);
    if (yearMonth) {
      const month = Number(yearMonth[2]);
      if (month >= 1 && month <= 12) return `${yearMonth[1]}-${String(month).padStart(2, '0')}`;
    }
    const monthWord = dateText.toLowerCase().match(/(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)/);
    if (monthWord) {
      const month = dateMonthNames[monthWord[1]];
      const yearMatch = dateText.match(/(\d{4})/);
      const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
      return `${year}-${month}`;
    }
    const adSpend = asNumber(ad.spend);
    if (adSpend > 0) {
      const matching = expenses.filter((e) => /ad/i.test(e.category) && Math.abs(asNumber(e.amount) - adSpend) < 0.01 && e.month);
      if (matching.length === 1) return matching[0].month;
    }
    return '';
  }

  for (const source of asArray(input.ads).slice(0, 20000)) {
    if (!isPlainObject(source)) continue;
    const id = asId(source.id, adIds);
    if (!id) continue;
    const hadProductId = Object.prototype.hasOwnProperty.call(source, 'productId');
    let productId = ID_RE.test(String(source.productId ?? '')) ? String(source.productId) : '';
    if (productId && !itemById.has(productId)) productId = '';
    if (!hadProductId) {
      const key = normalize(source.product);
      if (key && itemByNormalizedName.has(key)) productId = itemByNormalizedName.get(key);
    }
    const ad = {
      id,
      date: asString(source.date, 120),
      product: asString(source.product, 300),
      productId,
      month: asMonth(source.month),
      adType: asString(source.adType, 120) || 'Sponsored Products',
      clicks: asNumber(source.clicks),
      spend: asNumber(source.spend),
      orders: asNumber(source.orders),
      sales: asNumber(source.sales)
    };
    ad.month = inferAdMonth(ad, state.expenses);
    state.ads.push(ad);
  }

  // ---- research ----------------------------------------------------------
  const researchIds = new Set();
  for (const source of asArray(input.research).slice(0, 5000)) {
    if (!isPlainObject(source)) continue;
    const id = asId(source.id, researchIds);
    if (!id) continue;
    state.research.push({
      id,
      name: asString(source.name, 300) || 'Untitled product',
      category: asString(source.category, 200),
      link: /^https?:\/\//i.test(String(source.link ?? '')) ? asString(source.link, 1000) : '',
      sellingPrice: asNumber(source.sellingPrice),
      sourcingCost: asNumber(source.sourcingCost),
      monthlySales: asNumber(source.monthlySales),
      competition: asString(source.competition, 120),
      reviews: asNumber(source.reviews),
      supplier: asString(source.supplier, 300)
    });
  }

  // ---- activity ----------------------------------------------------------
  for (const source of asArray(input.activity).slice(0, 50)) {
    if (!isPlainObject(source)) continue;
    state.activity.push({
      text: asString(source.text, 500),
      time: asString(source.time, 100),
      kind: asString(source.kind, 40)
    });
  }

  return state;
}

function stableValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(stableValue);
  const sorted = {};
  for (const key of Object.keys(value).sort()) sorted[key] = stableValue(value[key]);
  return sorted;
}

function valuesEqual(a, b) {
  return JSON.stringify(stableValue(a)) === JSON.stringify(stableValue(b));
}

function computeMeta(oldData, newData, oldMeta, user) {
  const stamp = { by: user.username, role: user.role, at: new Date().toISOString() };
  const meta = {
    items: {}, productionRuns: {}, salesOrders: {}, expenses: {}, ads: {}, research: {},
    recipes: {}, scalars: {}
  };
  const collections = ['items', 'productionRuns', 'salesOrders', 'expenses', 'ads', 'research'];

  for (const collection of collections) {
    const oldRecords = new Map(asArray(oldData && oldData[collection]).filter(isPlainObject).map((r) => [r.id, r]));
    const oldCollectionMeta = isPlainObject(oldMeta && oldMeta[collection]) ? oldMeta[collection] : {};
    for (const record of newData[collection]) {
      const previous = oldRecords.get(record.id);
      const previousMeta = isPlainObject(oldCollectionMeta[record.id]) ? oldCollectionMeta[record.id] : null;
      if (!previous) {
        meta[collection][record.id] = { created: stamp, last: stamp, fields: { '*': stamp } };
        continue;
      }
      const fields = { ...(previousMeta && isPlainObject(previousMeta.fields) ? previousMeta.fields : {}) };
      let changed = false;
      const keys = new Set([...Object.keys(previous), ...Object.keys(record)]);
      for (const key of keys) {
        if (!valuesEqual(previous[key], record[key])) {
          fields[key] = stamp;
          changed = true;
        }
      }
      if (changed) {
        meta[collection][record.id] = {
          created: previousMeta ? previousMeta.created : undefined,
          last: stamp,
          fields
        };
      } else if (previousMeta && previousMeta.last) {
        meta[collection][record.id] = previousMeta;
      }
    }
  }

  const oldRecipes = isPlainObject(oldData && oldData.recipes) ? oldData.recipes : {};
  const oldRecipeMeta = isPlainObject(oldMeta && oldMeta.recipes) ? oldMeta.recipes : {};
  for (const [productId, materials] of Object.entries(newData.recipes)) {
    const previous = oldRecipes[productId];
    const previousMeta = isPlainObject(oldRecipeMeta[productId]) ? oldRecipeMeta[productId] : null;
    if (previous === undefined) {
      meta.recipes[productId] = { created: stamp, last: stamp, fields: { '*': stamp } };
    } else if (!valuesEqual(previous, materials)) {
      meta.recipes[productId] = {
        created: previousMeta ? previousMeta.created : undefined,
        last: stamp,
        fields: { ...(previousMeta && isPlainObject(previousMeta.fields) ? previousMeta.fields : {}), recipe: stamp }
      };
    } else if (previousMeta && previousMeta.last) {
      meta.recipes[productId] = previousMeta;
    }
  }

  const oldScalars = isPlainObject(oldMeta && oldMeta.scalars) ? oldMeta.scalars : {};
  for (const key of ['currency', 'businessName']) {
    if (!valuesEqual(oldData ? oldData[key] : undefined, newData[key])) {
      meta.scalars[key] = stamp;
    } else if (oldScalars[key]) {
      meta.scalars[key] = oldScalars[key];
    }
  }

  return meta;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

app.get('/healthz', (req, res) => {
  res.json({ ok: true });
});

app.get('/api/auth/config', (req, res) => {
  res.json({ googleEnabled: GOOGLE_ENABLED });
});

app.get('/api/me', async (req, res) => {
  try {
    const session = await readSession(req);
    if (!session) return res.status(401).json({ authenticated: false });
    const me = await buildMe(session.user.id, session.workspaceId, session.role);
    if (!me) return res.status(401).json({ authenticated: false });
    res.json(me);
  } catch (err) {
    console.error('Session lookup failed:', err.message);
    res.status(503).json({ error: 'Authentication service unavailable' });
  }
});

app.post('/api/login', async (req, res) => {
  const body = isPlainObject(req.body) ? req.body : {};
  const identifier = String(body.identifier ?? body.username ?? body.email ?? '').trim().slice(0, 254);
  const password = String(body.password ?? '').slice(0, 1024);
  const ip = req.ip || 'unknown';
  const accountKey = attemptKey('account', ip, identifier);
  const ipKey = attemptKey('ip', ip, '');

  const accountEntry = getAttempt(accountKey);
  const ipEntry = getAttempt(ipKey);
  const blocked = (accountEntry && accountEntry.count >= LOGIN_MAX_PER_ACCOUNT) ||
    (ipEntry && ipEntry.count >= LOGIN_MAX_PER_IP);
  if (blocked) {
    res.setHeader('Retry-After', String(retryAfterSeconds([accountEntry, ipEntry])));
    return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
  }

  try {
    const user = await findUserByLogin(identifier);
    const storedHash = user && user.password_hash ? user.password_hash : dummyPasswordHash;
    const passwordOk = storedHash ? await verifyPassword(password, storedHash) : false;
    const valid = Boolean(user && user.password_hash && passwordOk);
    if (!valid) {
      registerFailure(accountKey);
      registerFailure(ipKey);
      return res.status(401).json({ error: 'Invalid email/username or password' });
    }

    loginAttempts.delete(accountKey);
    const workspace = await chooseWorkspace(user);
    if (!workspace) return res.status(500).json({ error: 'No workspace found for this account' });

    const { token } = await createSession(user, workspace.workspaceId);
    await pool.query('UPDATE users SET last_workspace_id = $1 WHERE id = $2;', [workspace.workspaceId, user.id]);
    const me = await buildMe(user.id, workspace.workspaceId, workspace.role);
    res.setHeader('Set-Cookie', cookieHeader(token, Math.floor(SESSION_TTL_MS / 1000)));
    res.json(me);
  } catch (err) {
    console.error('Login failed:', err);
    res.status(503).json({ error: 'Unable to sign in right now. Try again.' });
  }
});

app.post('/api/register', async (req, res) => {
  const ip = req.ip || 'unknown';
  const registrationEntry = getRegistrationAttempt(ip);
  if (registrationEntry && registrationEntry.count >= REGISTER_MAX_PER_IP) {
    res.setHeader('Retry-After', String(retryAfterSeconds([registrationEntry])));
    return res.status(429).json({ error: 'Too many account creations from this address. Try again later.' });
  }
  recordRegistrationAttempt(ip);

  const body = isPlainObject(req.body) ? req.body : {};
  const name = String(body.name ?? '').trim().slice(0, 120);
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  const password = String(body.password ?? '').slice(0, 1024);
  const inviteCode = String(body.inviteCode ?? '').trim().slice(0, 64);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.` });
  }

  try {
    const passwordHash = await hashPassword(password);
    const account = await createAccount({
      email,
      name,
      passwordHash,
      googleId: null,
      inviteCode: inviteCode || null
    });
    const user = await findUserById(account.userId);
    const { token } = await createSession(user, account.workspaceId);
    const me = await buildMe(account.userId, account.workspaceId, account.role);
    res.setHeader('Set-Cookie', cookieHeader(token, Math.floor(SESSION_TTL_MS / 1000)));
    res.status(201).json(me);
  } catch (err) {
    if (err instanceof AccountError) {
      if (err.code === 'EMAIL_EXISTS') {
        return res.status(409).json({ error: 'An account with this email already exists. Try signing in.' });
      }
      if (err.code === 'INVALID_INVITE') {
        return res.status(400).json({ error: 'That invite code is not valid.' });
      }
    }
    console.error('Registration failed:', err);
    res.status(500).json({ error: 'Could not create the account.' });
  }
});

app.post('/api/logout', async (req, res) => {
  await revokeSessionFromRequest(req);
  res.setHeader('Set-Cookie', cookieHeader('', 0));
  res.json({ ok: true });
});

app.get('/api/auth/google', async (req, res) => {
  if (!GOOGLE_ENABLED) return res.status(503).json({ error: 'Google sign-in is not configured.' });
  const linkMode = req.query.link === '1';
  if (linkMode) {
    try {
      const session = await readSession(req);
      if (!session) return res.redirect('/?auth=login_required');
    } catch (err) {
      console.error('Google link session check failed:', err.message);
      return res.redirect('/?auth=google_failed');
    }
  }
  const state = crypto.randomBytes(24).toString('base64url');
  res.setHeader('Set-Cookie', oauthStateCookie(`${linkMode ? 'link' : 'login'}:${state}`, 600));
  try {
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set('client_id', GOOGLE_CLIENT_ID);
    url.searchParams.set('redirect_uri', GOOGLE_REDIRECT_URI);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('access_type', 'online');
    url.searchParams.set('prompt', 'select_account');
    res.redirect(url.toString());
  } catch (err) {
    console.error('Could not build Google authorize URL:', err.message);
    res.status(500).json({ error: 'Google sign-in is misconfigured.' });
  }
});

app.get('/api/auth/google/callback', async (req, res) => {
  const rawStateCookie = parseCookies(req)[OAUTH_STATE_COOKIE] || '';
  const stateParts = rawStateCookie.split(':');
  const oauthMode = stateParts.length > 1 ? stateParts[0] : 'login';
  const stateCookie = stateParts.length > 1 ? stateParts.slice(1).join(':') : rawStateCookie;
  const linkMode = oauthMode === 'link';
  const state = String(req.query.state ?? '');
  const code = String(req.query.code ?? '');
  const oauthError = String(req.query.error ?? '');
  const clearState = oauthStateCookie('', 0);

  const fail = (codeName) => {
    res.setHeader('Set-Cookie', clearState);
    res.redirect(`/?auth=${encodeURIComponent(codeName)}`);
  };

  if (!GOOGLE_ENABLED) return fail('google_unavailable');
  if (oauthError) return fail('google_cancelled');
  if (!stateCookie || !state || !safeStringEquals(stateCookie, state)) return fail('google_state');
  if (!code) return fail('google_failed');

  try {
    const accessToken = await exchangeGoogleCode(code);
    const profile = await fetchGoogleProfile(accessToken);
    const email = String(profile.email).trim().toLowerCase();
    const googleId = String(profile.sub);

    if (linkMode) {
      const current = await readSession(req);
      if (!current) return fail('login_required');
      const currentUser = current.user;
      const previousGoogle = currentUser.google_id || '';
      if (previousGoogle && previousGoogle !== googleId) return fail('google_conflict');

      const googleOwner = await pool.query('SELECT id FROM users WHERE google_id = $1;', [googleId]);
      if (googleOwner.rows[0] && googleOwner.rows[0].id !== currentUser.id) return fail('google_conflict');

      const currentEmail = currentUser.email ? String(currentUser.email).toLowerCase() : '';
      if (currentEmail && currentEmail !== email) return fail('google_email_mismatch');

      const emailOwner = await pool.query('SELECT id FROM users WHERE lower(email) = lower($1);', [email]);
      if (emailOwner.rows[0] && emailOwner.rows[0].id !== currentUser.id) return fail('email_exists');

      await pool.query(
        'UPDATE users SET google_id = $1, email = COALESCE(email, $2) WHERE id = $3;',
        [googleId, email, currentUser.id]
      );
      res.setHeader('Set-Cookie', clearState);
      res.redirect('/?linked=google');
      return;
    }

    let user = null;

    const byGoogle = await pool.query('SELECT * FROM users WHERE google_id = $1;', [googleId]);
    if (byGoogle.rows[0]) {
      user = byGoogle.rows[0];
    } else {
      const byEmail = await pool.query('SELECT * FROM users WHERE lower(email) = lower($1);', [email]);
      if (byEmail.rows[0]) {
        const existing = byEmail.rows[0];
        if (existing.google_id && existing.google_id !== googleId) return fail('google_conflict');
        if (existing.password_hash) return fail('email_exists');
        await pool.query(
          `UPDATE users SET google_id = $1, name = CASE WHEN name = '' THEN $2 ELSE name END WHERE id = $3;`,
          [googleId, String(profile.name || email.split('@')[0]).slice(0, 120), existing.id]
        );
        user = await findUserById(existing.id);
      } else {
        const name = String(profile.name || email.split('@')[0] || 'User').slice(0, 120);
        const account = await createAccount({
          email,
          name,
          passwordHash: null,
          googleId,
          inviteCode: null
        });
        user = await findUserById(account.userId);
      }
    }

    if (!user) return fail('google_failed');
    const workspace = await chooseWorkspace(user);
    if (!workspace) return fail('google_failed');
    const { token } = await createSession(user, workspace.workspaceId);
    await pool.query('UPDATE users SET last_workspace_id = $1 WHERE id = $2;', [workspace.workspaceId, user.id]);
    res.setHeader('Set-Cookie', [clearState, cookieHeader(token, Math.floor(SESSION_TTL_MS / 1000))]);
    res.redirect('/');
  } catch (err) {
    console.error('Google sign-in failed:', err.message);
    return fail('google_failed');
  }
});

app.post('/api/workspace/switch', requireAuth, async (req, res) => {
  const workspaceId = String(req.body && req.body.workspaceId ? req.body.workspaceId : '').slice(0, 120);
  try {
    const membership = await pool.query(
      'SELECT role FROM memberships WHERE user_id = $1 AND workspace_id = $2;',
      [req.user.id, workspaceId]
    );
    if (!membership.rows[0]) return res.status(403).json({ error: 'You do not have access to that workspace.' });
    await pool.query('UPDATE auth_sessions SET workspace_id = $1 WHERE jti = $2;', [workspaceId, req.sessionJti]);
    await pool.query('UPDATE users SET last_workspace_id = $1 WHERE id = $2;', [workspaceId, req.user.id]);
    const me = await buildMe(req.user.id, workspaceId, membership.rows[0].role);
    res.json(me);
  } catch (err) {
    console.error('Workspace switch failed:', err.message);
    res.status(503).json({ error: 'Could not switch workspaces.' });
  }
});

app.post('/api/workspace/invite', requireAuth, async (req, res) => {
  if (req.role !== 'Owner') return res.status(403).json({ error: 'Only workspace owners can create invite codes.' });
  try {
    const code = generateInviteCode();
    await pool.query('UPDATE workspaces SET invite_code = $1 WHERE id = $2;', [code, req.workspaceId]);
    const me = await buildMe(req.user.id, req.workspaceId, req.role);
    res.json(me);
  } catch (err) {
    console.error('Invite rotation failed:', err.message);
    res.status(503).json({ error: 'Could not generate a new invite code.' });
  }
});

app.post('/api/workspace/join', requireAuth, async (req, res) => {
  const code = String(req.body && req.body.code ? req.body.code : '').trim().slice(0, 64);
  if (!code) return res.status(400).json({ error: 'Enter an invite code.' });
  try {
    const workspaceResult = await pool.query('SELECT id, name FROM workspaces WHERE invite_code = $1;', [code]);
    const workspace = workspaceResult.rows[0];
    if (!workspace) return res.status(400).json({ error: 'That invite code is not valid.' });

    const existing = await pool.query(
      'SELECT role FROM memberships WHERE user_id = $1 AND workspace_id = $2;',
      [req.user.id, workspace.id]
    );
    let role = existing.rows[0] ? existing.rows[0].role : null;
    if (!role) {
      await pool.query(
        'INSERT INTO memberships (user_id, workspace_id, role) VALUES ($1, $2, $3);',
        [req.user.id, workspace.id, 'CA']
      );
      role = 'CA';
    }
    await pool.query('UPDATE auth_sessions SET workspace_id = $1 WHERE jti = $2;', [workspace.id, req.sessionJti]);
    await pool.query('UPDATE users SET last_workspace_id = $1 WHERE id = $2;', [workspace.id, req.user.id]);
    const me = await buildMe(req.user.id, workspace.id, role);
    res.json(me);
  } catch (err) {
    console.error('Workspace join failed:', err.message);
    res.status(503).json({ error: 'Could not join the workspace.' });
  }
});

app.get('/api/state', requireAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT data, meta FROM app_state WHERE id = $1;', [req.workspaceId]);
    if (result.rows.length === 0) {
      return res.json({ empty: true, data: null, meta: {} });
    }
    const row = result.rows[0];
    res.json({ empty: false, data: row.data, meta: isPlainObject(row.meta) ? row.meta : {} });
  } catch (err) {
    console.error('GET /api/state error:', err);
    res.status(500).json({ error: 'Database read failed' });
  }
});

app.put('/api/state', requireAuth, async (req, res) => {
  try {
    const raw = req.body && req.body.data;
    if (!isPlainObject(raw)) {
      return res.status(400).json({ error: 'Invalid state payload' });
    }
    const sanitized = sanitizeState(raw);
    const existing = await pool.query('SELECT data, meta FROM app_state WHERE id = $1;', [req.workspaceId]);
    const oldRow = existing.rows[0];
    const oldData = oldRow ? oldRow.data : null;
    const oldMeta = oldRow && isPlainObject(oldRow.meta) ? oldRow.meta : {};
    const actor = { username: displayLabel(req.user), role: req.role };
    const meta = computeMeta(oldData, sanitized, oldMeta, actor);

    await pool.query(
      `INSERT INTO app_state (id, data, meta, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, meta = EXCLUDED.meta, updated_at = NOW();`,
      [req.workspaceId, JSON.stringify(sanitized), JSON.stringify(meta)]
    );
    res.json({ ok: true, meta });
  } catch (err) {
    console.error('PUT /api/state error:', err);
    res.status(500).json({ error: 'Database write failed' });
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ---------------------------------------------------------------------------
// Static frontend and error handling
// ---------------------------------------------------------------------------

app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  maxAge: IS_PROD ? '1h' : 0,
  setHeaders(res, filePath) {
    if (filePath.endsWith('index.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload too large' });
  }
  if (err && (err.type === 'entity.parse.failed' || err.status === 400)) {
    return res.status(400).json({ error: 'Invalid JSON' });
  }
  console.error('Unhandled request error:', err);
  res.status(500).json({ error: 'Server error' });
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

initDb()
  .then(() => {
    setInterval(cleanupSessions, 60 * 60 * 1000).unref();
    app.listen(PORT, () => {
      console.log(`StockFlow running on port ${PORT} (${NODE_ENV}${USE_MEMORY_DB ? ', in-memory DB' : ''})`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
