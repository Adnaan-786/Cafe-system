import { loadConfig } from './config';
import { openPostgres } from './postgres';
import { Gateway } from './server';
import { StoreRegistry } from './store';

async function main(): Promise<void> {
  const config = loadConfig();
  const postgres = config.databaseUrl ? await openPostgres(config.databaseUrl) : null;
  let gateway: Gateway;
  try {
    const registry = postgres ? await StoreRegistry.fromPersistence(postgres.stores) : undefined;
    gateway = new Gateway(config, {
      registry,
      webhookPersistence: postgres?.webhooks,
      checkoutRefs: postgres?.checkoutRefs,
      adminUsers: postgres?.adminUsers,
    });
    const port = await gateway.listen();
    console.log(JSON.stringify({ event: 'listening', host: config.host, port }));
  } catch (error) {
    await postgres?.pool.end();
    throw error;
  }

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      void gateway.close().then(async () => {
        await postgres?.pool.end();
        process.exit(0);
      });
    });
  }
}

void main().catch((error) => {
  console.error(JSON.stringify({ event: 'startup_error', message: (error as Error)?.message }));
  process.exitCode = 1;
});
