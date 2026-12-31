import { Pool } from 'pg';
import { postgresAdminUsers, type AdminUserStore } from './admin-auth';
import { CHECKOUT_REF_TTL_MS, type CheckoutRef, type CheckoutRefs } from './checkout-refs';
import type { LedgerEntry, StorePersistence, StoreRecord } from './store';
import type { QueuedWebhook, WebhookPersistence } from './webhooks';

type RegistryData = { stores: StoreRecord[]; ledger?: LedgerEntry[] };

export async function openPostgres(url: string): Promise<{
  pool: Pool;
  stores: StorePersistence;
  webhooks: WebhookPersistence;
  checkoutRefs: CheckoutRefs;
  adminUsers: AdminUserStore;
}> {
  const pool = new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 10_000 });
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS flocafe_gateway_state (
        name text PRIMARY KEY,
        value jsonb NOT NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS dawn_admin_users (
        email text PRIMARY KEY,
        password_hash text NOT NULL,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS dawn_admin_sessions (
        token_hash text PRIMARY KEY,
        email text NOT NULL REFERENCES dawn_admin_users(email) ON DELETE CASCADE,
        expires_at timestamptz NOT NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS flocafe_gateway_webhooks (
        id bigserial PRIMARY KEY,
        store_id text NOT NULL,
        payload jsonb NOT NULL,
        bytes integer NOT NULL
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS flocafe_gateway_webhooks_store_id_id
      ON flocafe_gateway_webhooks (store_id, id)
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS flocafe_gateway_checkout_refs (
        store_id text NOT NULL,
        ref_key text NOT NULL,
        order_id text NOT NULL,
        fingerprint text NOT NULL,
        created_at bigint NOT NULL,
        PRIMARY KEY (store_id, ref_key)
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS flocafe_gateway_checkout_refs_created_at
      ON flocafe_gateway_checkout_refs (created_at)
    `);
  } catch (error) {
    await pool.end();
    throw error;
  }

  const stores: StorePersistence = {
    async load() {
      const result = await pool.query<{ value: RegistryData }>(
        "SELECT value FROM flocafe_gateway_state WHERE name = 'stores'",
      );
      const data = result.rows[0]?.value ?? { stores: [] };
      if (!Array.isArray(data.stores)) throw new Error('Invalid gateway store registry');
      return data;
    },
    async save(data) {
      await pool.query(
        `INSERT INTO flocafe_gateway_state (name, value) VALUES ('stores', $1::jsonb)
         ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`,
        [JSON.stringify(data)],
      );
    },
  };

  const webhooks: WebhookPersistence = {
    async load() {
      const result = await pool.query<{
        id: string;
        store_id: string;
        payload: QueuedWebhook;
        bytes: number;
      }>('SELECT id::text, store_id, payload, bytes FROM flocafe_gateway_webhooks ORDER BY id');
      return result.rows.map((row) => ({
        key: row.id,
        storeId: row.store_id,
        webhook: row.payload,
        bytes: row.bytes,
      }));
    },
    async insert(storeId, webhook, bytes) {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO flocafe_gateway_webhooks (store_id, payload, bytes)
         VALUES ($1, $2::jsonb, $3) RETURNING id::text`,
        [storeId, JSON.stringify(webhook), bytes],
      );
      return result.rows[0].id;
    },
    async remove(key) {
      await pool.query('DELETE FROM flocafe_gateway_webhooks WHERE id = $1::bigint', [key]);
    },
    async removeStore(storeId) {
      await pool.query('DELETE FROM flocafe_gateway_webhooks WHERE store_id = $1', [storeId]);
    },
  };

  const checkoutRefs: CheckoutRefs = {
    async read(storeId, key) {
      const { rows } = await pool.query<CheckoutRef>(
        `SELECT order_id AS id, fingerprint, created_at::double precision AS at
         FROM flocafe_gateway_checkout_refs WHERE store_id = $1 AND ref_key = $2`,
        [storeId, key],
      );
      return rows[0];
    },
    async reserve(storeId, key, ref) {
      const { rows } = await pool.query<CheckoutRef>(
        `INSERT INTO flocafe_gateway_checkout_refs AS current (store_id, ref_key, order_id, fingerprint, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (store_id, ref_key) DO UPDATE SET
           order_id = CASE WHEN current.created_at < $6 THEN EXCLUDED.order_id ELSE current.order_id END,
           fingerprint = CASE WHEN current.created_at < $6 THEN EXCLUDED.fingerprint ELSE current.fingerprint END,
           created_at = CASE WHEN current.created_at < $6 THEN EXCLUDED.created_at ELSE current.created_at END
         RETURNING order_id AS id, fingerprint, created_at::double precision AS at`,
        [storeId, key, ref.id, ref.fingerprint, ref.at, ref.at - CHECKOUT_REF_TTL_MS],
      );
      return rows[0];
    },
    async prune(before) {
      await pool.query('DELETE FROM flocafe_gateway_checkout_refs WHERE created_at < $1', [before]);
    },
  };

  return { pool, stores, webhooks, checkoutRefs, adminUsers: postgresAdminUsers(pool) };
}
