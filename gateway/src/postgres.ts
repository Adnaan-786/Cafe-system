import { Pool } from 'pg';
import type { StorePersistence, StoreRecord } from './store';
import type { QueuedWebhook, WebhookPersistence } from './webhooks';

type RegistryData = { stores: StoreRecord[] };

export async function openPostgres(url: string): Promise<{
  pool: Pool;
  stores: StorePersistence;
  webhooks: WebhookPersistence;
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

  return { pool, stores, webhooks };
}
