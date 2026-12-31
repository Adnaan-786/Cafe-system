import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type Subscription } from '../../shared/subscription';
import {
  GATEWAY_CREDENTIAL_PREFIX,
  type CheckState,
  type DnsInstructions,
  type GatewayPlan,
} from '../../shared/gateway-protocol';

export type StoreRecord = {
  id: string;
  secret_hash: string;
  domain: string;
  /** Stores saved before plans existed are paid. */
  plan?: GatewayPlan;
  txt_token: string;
  dns: CheckState;
  tls: CheckState;
  checked_at: string | null;
  detail: string | null;
  created_at: string;
  verified_at?: string | null;
  subscription?: Subscription | null;
};

export type LedgerEntry = {
  id: string;
  store_id: string | null;
  store_domain?: string | null;
  renewed_through?: string;
  kind: 'payment' | 'expense' | 'penalty' | 'refund';
  amount_paise: number;
  occurred_at: string;
  note: string;
};

type Data = { stores: StoreRecord[]; ledger?: LedgerEntry[] };

export type StorePersistence = {
  load(): Promise<Data>;
  save(data: Data): Promise<void>;
};

const FILE = 'stores.json';
const CREDENTIAL = /^flo_gw_([a-f0-9]{16})_([A-Za-z0-9_-]{32,64})$/;
export const PENDING_CLAIM_TTL_MS = 24 * 3_600_000;

function digest(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

/** The stores this gateway serves, saved atomically to a file or external database. */
export class StoreRegistry {
  private data: Data = { stores: [] };
  private readonly file: string;
  private pending: Promise<void> = Promise.resolve();

  constructor(
    dataDir: string,
    private readonly clock: () => number = Date.now,
    private readonly persistence?: StorePersistence,
  ) {
    this.file = path.join(dataDir, FILE);
    if (!persistence) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Data;
        if (Array.isArray(parsed.stores)) this.data = parsed;
      }
    }
  }

  static async fromPersistence(
    persistence: StorePersistence,
    clock: () => number = Date.now,
  ): Promise<StoreRegistry> {
    const registry = new StoreRegistry('', clock, persistence);
    registry.data = await persistence.load();
    return registry;
  }

  private save(): void {
    const temp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(temp, this.file);
  }

  private mutate<T>(apply: (data: Data) => T): T | Promise<T> {
    if (!this.persistence) {
      const result = apply(this.data);
      this.save();
      return result;
    }
    const run = this.pending.then(async () => {
      const next = structuredClone(this.data);
      const result = apply(next);
      await this.persistence!.save(next);
      this.data = next;
      return result;
    });
    this.pending = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  all(): readonly StoreRecord[] {
    return this.data.stores;
  }

  byDomain(domain: string): StoreRecord | undefined {
    return this.data.stores.find((store) => store.domain === domain);
  }

  byId(id: string): StoreRecord | undefined {
    return this.data.stores.find((store) => store.id === id);
  }

  /** What a store is allowed: a record saved before plans existed is paid. */
  planOf(record: StoreRecord): GatewayPlan {
    return record.plan ?? 'paid';
  }

  setPlan(id: string, plan: GatewayPlan): boolean | Promise<boolean> {
    if (!this.byId(id)) return false;
    return this.mutate((data) => {
      const record = data.stores.find((store) => store.id === id);
      if (!record) return false;
      record.plan = plan;
      return true;
    });
  }

  setSubscription(id: string, subscription: Subscription): boolean | Promise<boolean> {
    if (!this.byId(id)) return false;
    return this.mutate((data) => {
      const record = data.stores.find((store) => store.id === id);
      if (!record) return false;
      record.subscription = subscription;
      return true;
    });
  }

  ledger(): readonly LedgerEntry[] {
    return this.data.ledger ?? [];
  }

  addLedgerEntry(entry: LedgerEntry): { entry: LedgerEntry; created: boolean; conflict: boolean } | Promise<{ entry: LedgerEntry; created: boolean; conflict: boolean }> {
    return this.mutate((data) => {
      data.ledger ??= [];
      const existing = data.ledger.find((item) => item.id === entry.id);
      if (existing) {
        const conflict = existing.store_domain !== entry.store_domain || existing.kind !== entry.kind || existing.amount_paise !== entry.amount_paise || existing.note !== entry.note || existing.renewed_through !== entry.renewed_through;
        return { entry: existing, created: false, conflict };
      }
      data.ledger.push(entry);
      if (entry.renewed_through && entry.store_id) {
        const record = data.stores.find((store) => store.id === entry.store_id);
        if (record?.subscription) record.subscription = { ...record.subscription, paid_through: entry.renewed_through, updated_at: entry.occurred_at };
      }
      return { entry, created: true, conflict: false };
    });
  }

  isVerified(record: StoreRecord): boolean {
    return Boolean(record.verified_at) || record.dns === 'ok';
  }

  /** Never-verified free claims created with explicit `verified_at: null`; legacy records are grandfathered. */
  isPendingClaim(record: StoreRecord): boolean {
    return this.planOf(record) === 'free' && record.verified_at === null && record.dns !== 'ok';
  }

  freeCount(): number {
    return this.data.stores.filter(
      (store) => this.planOf(store) === 'free' && !this.isPendingClaim(store),
    ).length;
  }

  pendingFreeCount(): number {
    return this.data.stores.filter((store) => this.isPendingClaim(store)).length;
  }

  /** Drops never-verified free claims older than PENDING_CLAIM_TTL_MS and returns removed ids. */
  pruneExpired(): string[] | Promise<string[]> {
    const now = this.clock();
    const removed: string[] = [];
    const kept: StoreRecord[] = [];
    for (const store of this.data.stores) {
      const created = Date.parse(store.created_at);
      const expired =
        this.isPendingClaim(store) &&
        (!Number.isFinite(created) || now - created >= PENDING_CLAIM_TTL_MS);
      if (expired) removed.push(store.id);
      else kept.push(store);
    }
    if (removed.length === 0) return removed;
    return this.mutate((data) => {
      data.stores = data.stores.filter((store) => !removed.includes(store.id));
      return removed;
    });
  }

  /** Enrolls a store; `replace` overrides an existing enrollment, `verified` marks operator-owned names live. */
  enroll(
    domain: string,
    options: { plan: GatewayPlan; replace: boolean; verified?: boolean },
  ):
    | { record: StoreRecord; credential: string }
    | null
    | Promise<{ record: StoreRecord; credential: string } | null> {
    if (!options.replace && this.byDomain(domain)) return null;
    const id = randomBytes(8).toString('hex');
    const secret = randomBytes(32).toString('base64url');
    const now = new Date(this.clock()).toISOString();
    const record: StoreRecord = {
      id,
      secret_hash: digest(secret).toString('hex'),
      domain,
      plan: options.plan,
      txt_token: randomBytes(16).toString('hex'),
      dns: options.verified ? 'ok' : 'pending',
      tls: 'unknown',
      checked_at: null,
      detail: null,
      created_at: now,
      verified_at: options.verified ? now : null,
    };
    return this.mutate((data) => {
      if (!options.replace && data.stores.some((store) => store.domain === domain)) return null;
      const previous = data.stores.find((store) => store.domain === domain);
      if (previous?.subscription) record.subscription = previous.subscription;
      data.stores = data.stores.filter((store) => store.domain !== domain);
      data.stores.push(record);
      return { record, credential: `${GATEWAY_CREDENTIAL_PREFIX}${id}_${secret}` };
    });
  }

  update(
    id: string,
    patch: Partial<Pick<StoreRecord, 'dns' | 'tls' | 'checked_at' | 'detail' | 'verified_at'>>,
  ): void | Promise<void> {
    if (!this.byId(id)) return;
    return this.mutate((data) => {
      const record = data.stores.find((store) => store.id === id);
      if (!record) return;
      const wasVerified = this.isVerified(record);
      Object.assign(record, patch);
      if ((patch.dns === 'ok' || wasVerified) && !record.verified_at) {
        record.verified_at =
          patch.checked_at ?? record.checked_at ?? new Date(this.clock()).toISOString();
      }
    });
  }

  remove(id: string): boolean | Promise<boolean> {
    if (!this.byId(id)) return false;
    return this.mutate((data) => {
      const before = data.stores.length;
      data.stores = data.stores.filter((store) => store.id !== id);
      return data.stores.length !== before;
    });
  }

  /** The store a credential belongs to. The comparison does not depend on how much matches. */
  authenticate(credential: string): StoreRecord | null {
    const match = CREDENTIAL.exec(credential);
    const record = match ? this.byId(match[1]) : undefined;
    const presented = digest(match?.[2] ?? '');
    const stored = Buffer.from(record?.secret_hash ?? '0'.repeat(64), 'hex');
    const equal = stored.length === presented.length && timingSafeEqual(stored, presented);
    return record && equal ? record : null;
  }
}

export function dnsInstructions(record: StoreRecord, gatewayHost: string): DnsInstructions {
  return {
    cname: { name: record.domain, value: gatewayHost },
    txt: { name: `_flo-verify.${record.domain}`, value: `flo-verify=${record.txt_token}` },
  };
}
