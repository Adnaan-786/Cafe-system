import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';

function scrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 32, { N: COST, r: BLOCK_SIZE, p: PARALLEL, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
const COST = 16_384;
const BLOCK_SIZE = 8;
const PARALLEL = 1;
const SESSION_MS = 8 * 60 * 60_000;
const DUMMY_HASH = `scrypt$${COST}$${BLOCK_SIZE}$${PARALLEL}$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(32).toString('base64url')}`;

export async function hashAdminPassword(password: string): Promise<string> {
  if (password.length < 12 || password.length > 256) throw new Error('Password must be 12–256 characters');
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt);
  return `scrypt$${COST}$${BLOCK_SIZE}$${PARALLEL}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyAdminPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt' || parts[1] !== String(COST) || parts[2] !== String(BLOCK_SIZE) || parts[3] !== String(PARALLEL)) return false;
  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  if (salt.length !== 16 || expected.length !== 32 || password.length > 256) return false;
  const actual = await scrypt(password, salt);
  return timingSafeEqual(actual, expected);
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export type AdminUserStore = {
  login(email: string, password: string): Promise<{ token: string; expires_at: string } | null>;
  authenticate(token: string): Promise<boolean>;
  logout(token: string): Promise<void>;
};

export function postgresAdminUsers(pool: Pool): AdminUserStore {
  return {
    async login(email, password) {
      const { rows } = await pool.query<{ password_hash: string }>(
        'SELECT password_hash FROM dawn_admin_users WHERE email = $1 AND active = true',
        [email],
      );
      const valid = await verifyAdminPassword(password, rows[0]?.password_hash ?? DUMMY_HASH);
      if (!rows[0] || !valid) return null;
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
      await pool.query('DELETE FROM dawn_admin_sessions WHERE expires_at <= now()');
      await pool.query('INSERT INTO dawn_admin_sessions (token_hash, email, expires_at) VALUES ($1, $2, $3)', [tokenHash(token), email, expiresAt]);
      return { token, expires_at: expiresAt };
    },
    async authenticate(token) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
      const { rowCount } = await pool.query(
        'SELECT 1 FROM dawn_admin_sessions s JOIN dawn_admin_users u ON u.email = s.email WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active = true',
        [tokenHash(token)],
      );
      return Boolean(rowCount);
    },
    async logout(token) {
      await pool.query('DELETE FROM dawn_admin_sessions WHERE token_hash = $1', [tokenHash(token)]);
    },
  };
}
