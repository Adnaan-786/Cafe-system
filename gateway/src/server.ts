import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import {
  GATEWAY_CONNECT_PATH,
  GATEWAY_ENROLL_PATH,
  GATEWAY_LIMITS,
  GATEWAY_PLANS,
  GATEWAY_REVOKE_PATH,
  GATEWAY_STATUS_PATH,
  GATEWAY_VERIFY_PATH,
  normalizeStoreDomain,
  type ApiReplyPayload,
  type ApiRequestPayload,
  type EnrollReply,
  type GatewayDomainStatus,
  type GatewayPlan,
} from '../../shared/gateway-protocol';
import { CHECKOUT_REF_TTL_MS, fileCheckoutRefs, type CheckoutRefs } from './checkout-refs';
import type { GatewayConfig } from './config';
import {
  checkDomain,
  probeTls,
  systemResolver,
  type Resolver,
  type TlsProbe,
} from './domain-check';
import { HttpError, fail, readBody, send } from './http';
import { Hub, RequestFailed } from './hub';
import { RateLimiter, clientAddress } from './limits';
import { PublicSite } from './public';
import { StoreRegistry, dnsInstructions, type StoreRecord } from './store';
import { SUBSCRIPTION_FEATURES, subscriptionLocked, subscriptionState, validPaidThrough, type Subscription } from '../../shared/subscription';
import { serveAdminPage } from './admin-page';
import type { AdminUserStore } from './admin-auth';
import {
  WEBHOOK_MAX_BODY_BYTES,
  WebhookRelay,
  isKnownWebhookProvider,
  type WebhookPersistence,
} from './webhooks';

export const INTEGRATION_API_PREFIX = '/api/integrations/v1/';
const API_KEY_HEADER = /^Bearer flo_ik_[A-Za-z0-9_-]{8,200}$/;
const API_PATH = /^[A-Za-z0-9/_.-]+$/;
const API_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const FORWARDED_REPLY_HEADERS = ['content-type', 'retry-after', 'etag'];
const VERIFY_INTERVAL_MS = 10_000;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export type GatewayDeps = {
  registry?: StoreRegistry;
  webhookPersistence?: WebhookPersistence;
  resolver?: Resolver;
  tlsProbe?: TlsProbe;
  /** How soon a store may ask for another domain check. */
  verifyIntervalMs?: number;
  /** The time the ordering page's cooldowns follow. */
  clock?: () => number;
  /** Orders one address may send in a minute. */
  ordersPerMinute?: number;
  checkoutRefs?: CheckoutRefs;
  adminUsers?: AdminUserStore;
};

function sameSecret(presented: string, expected: string): boolean {
  const a = createHash('sha256').update(presented).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function bearer(request: IncomingMessage): string {
  const header = request.headers.authorization ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function hostOf(request: IncomingMessage): string {
  return (request.headers.host ?? '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

export class Gateway {
  readonly registry: StoreRegistry;
  readonly hub: Hub;
  readonly site: PublicSite;
  readonly server: http.Server;
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: GATEWAY_LIMITS.frameBytes,
  });
  private readonly clock: () => number;
  private readonly resolver: Resolver;
  private readonly tlsProbe: TlsProbe;
  private readonly verifyIntervalMs: number;
  private readonly failedAuth = new RateLimiter(10, 60_000);
  private readonly enrollHits = new RateLimiter(3, 3_600_000);
  private readonly freeRequests: RateLimiter;
  private readonly publicHits = new RateLimiter(120, 60_000);
  private readonly storePublicHits = new RateLimiter(600, 60_000);
  private readonly apiHits = new RateLimiter(300, 60_000);
  private readonly apiFailures = new RateLimiter(10, 60_000);
  private readonly lastVerify = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private readonly checkoutRefs: CheckoutRefs;
  private lastCheckoutPrune = 0;
  readonly webhooks: WebhookRelay;
  private readonly adminUsers?: AdminUserStore;

  constructor(
    private readonly config: GatewayConfig,
    deps: GatewayDeps = {},
  ) {
    this.clock = deps.clock ?? Date.now;
    this.adminUsers = deps.adminUsers;
    this.registry = deps.registry ?? new StoreRegistry(config.dataDir, this.clock);
    this.hub = new Hub(this.clock, (storeId) => this.registry.byId(storeId)?.subscription ?? null);
    this.webhooks = new WebhookRelay(
      path.join(config.dataDir, 'webhooks'),
      (storeId) => this.hub.connected(storeId),
      async (storeId, { queuedAt: _queuedAt, ...payload }) => {
        const reply = await this.hub.request(storeId, 'webhook.forward', payload).catch(() => null);
        const status = reply?.error?.status ?? 0;
        return Boolean(reply?.ok) || (status >= 400 && status < 500);
      },
      this.clock,
      deps.webhookPersistence,
    );
    this.freeRequests = new RateLimiter(config.freeRequestsPerMinute, 60_000);
    this.checkoutRefs = deps.checkoutRefs ?? fileCheckoutRefs(path.join(config.dataDir, 'checkout-refs'));
    this.site = new PublicSite(this.hub, config.siteDir, this.clock, {
      ordersPerMinute: deps.ordersPerMinute,
      freeOrdersPerHour: config.freeOrdersPerHour,
      isFree: (store) => this.registry.planOf(store) === 'free',
      checkoutRefs: this.checkoutRefs,
    });
    this.resolver = deps.resolver ?? systemResolver;
    this.tlsProbe = deps.tlsProbe ?? probeTls;
    this.verifyIntervalMs = deps.verifyIntervalMs ?? VERIFY_INTERVAL_MS;
    this.server = http.createServer((request, response) => {
      void this.route(request, response).catch((error) => this.onError(response, error));
    });
    this.server.headersTimeout = 15_000;
    this.server.requestTimeout = 30_000;
    this.server.on('upgrade', (request, socket) => this.upgrade(request, socket));
  }

  async listen(): Promise<number> {
    await this.webhooks.initialize();
    await this.webhooks.pruneOrphans(new Set(this.registry.all().map((store) => store.id)));
    await this.webhooks.pruneExpired();
    return new Promise((resolve) => {
      this.server.listen(this.config.port, this.config.bind, () => {
        const address = this.server.address();
        this.timer = setInterval(() => {
          void this.tick().catch((error) =>
            console.error(JSON.stringify({ event: 'error', message: (error as Error)?.message })),
          );
        }, 10_000);
        this.timer.unref();
        resolve(typeof address === 'object' && address ? address.port : this.config.port);
      });
    });
  }

  close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.hub.closeAll();
    for (const client of this.sockets.clients) client.terminate();
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  private async prunePending(): Promise<void> {
    for (const id of await this.registry.pruneExpired()) {
      this.hub.forget(id);
      this.site.forget(id);
      this.lastVerify.delete(id);
      await this.webhooks.forget(id);
    }
  }

  private async tick(): Promise<void> {
    await this.prunePending();
    await this.webhooks.pruneExpired();
    this.hub.closeSilent();
    for (const store of this.registry.all()) {
      if (this.hub.connected(store.id)) {
        this.hub.request(store.id, 'ping', {}, 10_000).catch(() => undefined);
        void this.webhooks.flush(store.id);
      }
    }
    const now = this.clock();
    if (now - this.lastCheckoutPrune >= 3_600_000) {
      this.lastCheckoutPrune = now;
      await this.checkoutRefs.prune(now - CHECKOUT_REF_TTL_MS);
    }
  }

  private onError(response: ServerResponse, error: unknown): void {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    if (error instanceof HttpError) {
      // The rest of an oversized upload is not read: answer, then drop the connection.
      response.setHeader('Connection', 'close');
      response.once('finish', () => response.req.destroy());
      fail(response, error.status, error.code);
      return;
    }
    console.error(JSON.stringify({ event: 'error', message: (error as Error)?.message }));
    fail(response, 500, 'internal_error');
  }

  private address(request: IncomingMessage): string {
    return clientAddress(request, this.config.trustProxy);
  }

  private async parseJsonObject(
    request: IncomingMessage,
    maxBytes = 4096,
  ): Promise<Record<string, unknown> | null> {
    let parsed: unknown;
    try {
      parsed = JSON.parse((await readBody(request, maxBytes)).toString('utf8') || '{}');
    } catch (error) {
      if (error instanceof HttpError) throw error;
      return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  }

  private async route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const host = hostOf(request);
    let url: URL;
    try {
      url = new URL(request.url ?? '/', 'http://gateway.invalid');
    } catch {
      return fail(response, 400, 'invalid_request');
    }
    if (host === this.config.host) {
      const store = this.config.singleStore ? this.registry.byDomain(host) : undefined;
      if (
        !store ||
        store.dns !== 'ok' ||
        url.pathname === '/healthz' ||
        url.pathname.startsWith('/v1/') ||
        url.pathname === '/admin' ||
        url.pathname.startsWith('/admin/')
      ) {
        return this.management(request, response, url);
      }
      return this.storeHost(request, response, url, store);
    }
    const store = this.registry.byDomain(host);
    if (store && request.method === 'GET' && url.pathname === '/healthz') {
      return send(response, 200, { ok: true });
    }
    // The proxy's certificate question and a health probe arrive on a local address, not the
    // gateway's host name. The question still needs its key.
    if (
      !store &&
      LOCAL_HOSTS.has(host) &&
      (url.pathname === '/v1/tls/allow' || url.pathname === '/healthz')
    ) {
      return this.management(request, response, url);
    }
    if (!store || store.dns !== 'ok') return fail(response, 404, 'not_found');
    return this.storeHost(request, response, url, store);
  }

  // ── The gateway's own host ────────────────────────────────────────────────

  private async management(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<void> {
    const method = request.method ?? 'GET';
    const ip = this.address(request);

    if (method === 'GET' && url.pathname === '/healthz') return send(response, 200, { ok: true });
    if (method === 'GET' && url.pathname.startsWith('/admin')) {
      if (!this.config.adminToken && !this.adminUsers) return fail(response, 404, 'not_found');
      if (serveAdminPage(response, url.pathname)) return;
    }
    if (method === 'GET' && url.pathname === '/') {
      return send(response, 200, {
        ok: true,
        service: 'ordering_gateway',
        message: 'Open your verified store domain to view the customer menu.',
      });
    }

    if (method === 'GET' && url.pathname === '/v1/tls/allow') {
      const key = url.searchParams.get('key') ?? '';
      const asked = (url.searchParams.get('domain') ?? '').toLowerCase();
      const domain = normalizeStoreDomain(asked);
      if (!this.config.tlsAskKey || !sameSecret(key, this.config.tlsAskKey)) {
        return fail(response, 403, 'forbidden');
      }
      const allowed =
        asked === this.config.host || (domain && this.registry.byDomain(domain)?.dns === 'ok');
      return send(response, allowed ? 200 : 403, undefined);
    }

    if (method === 'POST' && url.pathname === GATEWAY_ENROLL_PATH) {
      if (this.failedAuth.blocked(ip)) return fail(response, 429, 'rate_limited');
      const presented = bearer(request);
      const operator = Boolean(
        presented &&
        this.config.enrollmentToken &&
        sameSecret(presented, this.config.enrollmentToken),
      );
      if (!operator) {
        if (presented || !this.config.openEnrollment) {
          if (!presented && !this.config.enrollmentToken) {
            return fail(response, 503, 'enrollment_disabled');
          }
          this.failedAuth.hit(ip);
          return fail(response, 401, 'invalid_setup_code');
        }
        // Open enrollment: free stores, a few an hour from one address.
        if (!this.enrollHits.hit(ip)) return fail(response, 429, 'rate_limited');
      }
      return this.enroll(request, response);
    }

    if (url.pathname.startsWith('/v1/admin/')) return this.admin(request, response, url, ip);

    if (url.pathname === GATEWAY_STATUS_PATH && method === 'GET') {
      const store = this.authenticated(request, response, ip);
      if (store) send(response, 200, this.status(store));
      return;
    }
    if (url.pathname === GATEWAY_VERIFY_PATH && method === 'POST') {
      const store = this.authenticated(request, response, ip);
      if (store) await this.verify(store, response);
      return;
    }
    if (url.pathname === GATEWAY_REVOKE_PATH && method === 'DELETE') {
      const store = this.authenticated(request, response, ip);
      if (!store) return;
      this.hub.forget(store.id);
      this.site.forget(store.id);
      this.lastVerify.delete(store.id);
      await this.webhooks.forget(store.id);
      await this.registry.remove(store.id);
      return send(response, 200, { revoked: true });
    }
    return fail(response, 404, 'not_found');
  }

  /** What billing or an operator may do: list stores and move one between plans. */
  private async admin(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    ip: string,
  ): Promise<void> {
    if (this.failedAuth.blocked(ip)) return fail(response, 429, 'rate_limited');
    const method = request.method ?? 'GET';
    if (method === 'POST' && url.pathname === '/v1/admin/login') {
      if (!this.adminUsers) return fail(response, 503, 'admin_login_unavailable');
      const body = await this.parseJsonObject(request);
      if (!body) return fail(response, 400, 'invalid_json');
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = body.password;
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length > 256) return fail(response, 400, 'invalid_credentials');
      const session = await this.adminUsers.login(email, password);
      if (!session) {
        this.failedAuth.hit(ip);
        return fail(response, 401, 'invalid_credentials');
      }
      return send(response, 200, session);
    }
    const presented = bearer(request);
    const operator = Boolean(this.config.adminToken && presented && sameSecret(presented, this.config.adminToken));
    const user = Boolean(!operator && presented && this.adminUsers && await this.adminUsers.authenticate(presented));
    if (!operator && !user) {
      this.failedAuth.hit(ip);
      return fail(response, 401, 'invalid_admin_token');
    }
    if (method === 'POST' && url.pathname === '/v1/admin/logout') {
      if (user) await this.adminUsers!.logout(presented);
      return send(response, 200, { logged_out: true });
    }
    if (method === 'GET' && url.pathname === '/v1/admin/stores') {
      await this.prunePending();
      return send(response, 200, {
        stores: this.registry.all().map((store) => ({
          domain: store.domain,
          id: store.id,
          plan: this.registry.planOf(store),
          subscription: store.subscription ?? null,
          subscription_state: subscriptionState(store.subscription, this.clock()),
          dns: store.dns,
          tls: store.tls,
          connected: this.hub.connected(store.id),
          created_at: store.created_at,
        })),
      });
    }
    if (method === 'PUT' && url.pathname === '/v1/admin/plan') {
      const body = await this.parseJsonObject(request);
      if (!body) return fail(response, 400, 'invalid_json');
      const domain = normalizeStoreDomain(body.domain);
      const store = domain ? this.registry.byDomain(domain) : undefined;
      if (!store) return fail(response, 404, 'not_found');
      if (!GATEWAY_PLANS.includes(body.plan as GatewayPlan))
        return fail(response, 400, 'invalid_plan');
      await this.registry.setPlan(store.id, body.plan as GatewayPlan);
      return send(response, 200, { domain: store.domain, plan: body.plan });
    }
    if (method === 'PUT' && url.pathname === '/v1/admin/subscription') {
      const body = await this.parseJsonObject(request);
      if (!body) return fail(response, 400, 'invalid_json');
      const domain = normalizeStoreDomain(body.domain);
      const store = domain ? this.registry.byDomain(domain) : undefined;
      if (!store) return fail(response, 404, 'not_found');
      const price = body.monthly_price_paise;
      const date = body.paid_through;
      const grace = body.grace_days;
      const features = body.features;
      if (
        !Number.isSafeInteger(price) || (price as number) < 0 || (price as number) > 10_000_000 ||
        !validPaidThrough(date) ||
        !Number.isInteger(grace) || (grace as number) < 0 || (grace as number) > 30 ||
        typeof body.suspended !== 'boolean' || !features || typeof features !== 'object' || Array.isArray(features) ||
        !SUBSCRIPTION_FEATURES.every((key) => typeof (features as Record<string, unknown>)[key] === 'boolean')
      ) return fail(response, 400, 'invalid_subscription');
      const subscription: Subscription = {
        monthly_price_paise: price as number,
        paid_through: date,
        grace_days: grace as number,
        suspended: body.suspended,
        features: Object.fromEntries(SUBSCRIPTION_FEATURES.map((key) => [key, (features as Record<string, boolean>)[key]])) as Subscription['features'],
        updated_at: new Date(this.clock()).toISOString(),
      };
      if (!(await this.registry.setSubscription(store.id, subscription))) return fail(response, 404, 'not_found');
      this.hub.refreshSubscription(store.id);
      return send(response, 200, { domain, subscription, subscription_state: subscriptionState(subscription, this.clock()) });
    }
    if (method === 'GET' && url.pathname === '/v1/admin/finance') {
      const entries = this.registry.ledger();
      const sum = (kind: string) => entries.filter((entry) => entry.kind === kind).reduce((total, entry) => total + entry.amount_paise, 0);
      const payments = sum('payment');
      const refunds = sum('refund');
      const costs = sum('expense');
      return send(response, 200, { payments_paise: payments, refunds_paise: refunds, costs_paise: costs, profit_paise: payments - refunds - costs, penalties_assessed_paise: sum('penalty'), entries });
    }
    if (method === 'POST' && url.pathname === '/v1/admin/finance') {
      const body = await this.parseJsonObject(request);
      if (!body) return fail(response, 400, 'invalid_json');
      const kind = body.kind;
      const amount = body.amount_paise;
      const note = body.note;
      const paidThrough = body.paid_through;
      const idempotencyKey = body.idempotency_key;
      const domain = body.domain === null || body.domain === '' || body.domain === undefined ? null : normalizeStoreDomain(body.domain);
      const store = domain ? this.registry.byDomain(domain) : null;
      if (!['payment', 'expense', 'penalty', 'refund'].includes(kind as string) ||
        !Number.isSafeInteger(amount) || (amount as number) <= 0 || (amount as number) > 100_000_000 ||
        typeof note !== 'string' || note.trim().length < 2 || note.length > 300 ||
        typeof idempotencyKey !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(idempotencyKey) ||
        (body.domain !== null && body.domain !== '' && body.domain !== undefined && !store) ||
        (paidThrough !== undefined && (kind !== 'payment' || !store?.subscription || !validPaidThrough(paidThrough)))) {
        return fail(response, 400, 'invalid_finance_entry');
      }
      const entry = { id: idempotencyKey, store_id: store?.id ?? null, store_domain: store?.domain ?? null, renewed_through: paidThrough as string | undefined, kind: kind as 'payment' | 'expense' | 'penalty' | 'refund', amount_paise: amount as number, occurred_at: new Date(this.clock()).toISOString(), note: note.trim() };
      const saved = await this.registry.addLedgerEntry(entry);
      if (saved.conflict) return fail(response, 409, 'idempotency_conflict');
      if (saved.created && paidThrough && store) this.hub.refreshSubscription(store.id);
      return send(response, saved.created ? 201 : 200, saved.entry);
    }
    return fail(response, 404, 'not_found');
  }

  private authenticated(
    request: IncomingMessage,
    response: ServerResponse,
    ip: string,
  ): StoreRecord | null {
    if (this.failedAuth.blocked(ip)) {
      fail(response, 429, 'rate_limited');
      return null;
    }
    const store = this.registry.authenticate(bearer(request));
    if (!store) {
      this.failedAuth.hit(ip);
      fail(response, 401, 'invalid_credential');
      return null;
    }
    return store;
  }

  private async enroll(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await this.parseJsonObject(request);
    if (!body) return fail(response, 400, 'invalid_json');
    await this.prunePending();
    const operator = Boolean(
      this.config.enrollmentToken && sameSecret(bearer(request), this.config.enrollmentToken),
    );
    const named = typeof body.domain === 'string' && body.domain.trim() !== '';
    let domain: string | null;
    let verified = false;
    if (named) {
      domain = normalizeStoreDomain(body.domain);
    } else {
      domain = operator && this.config.singleStore ? this.config.host : this.freeName(body.name);
      verified = domain !== null;
      if (!domain) return fail(response, 400, 'domain_required');
    }
    const sharedHost = this.config.singleStore && operator && domain === this.config.host;
    if (
      !domain ||
      (domain === this.config.host && !sharedHost) ||
      domain.endsWith(`.${this.config.host}`) ||
      this.config.host.endsWith(`.${domain}`) ||
      (named &&
        this.config.freeDomain &&
        (domain === this.config.freeDomain ||
          domain.endsWith(`.${this.config.freeDomain}`) ||
          this.config.freeDomain.endsWith(`.${domain}`)))
    ) {
      return fail(response, 400, 'invalid_domain');
    }
    if (sharedHost) verified = true;
    const plan = operator ? 'paid' : 'free';
    const previous = this.registry.byDomain(domain);
    if (previous && !operator) {
      return fail(response, 409, 'domain_taken');
    }
    if (plan === 'free') {
      if (this.registry.freeCount() >= this.config.maxFreeStores) {
        return fail(response, 503, 'gateway_full');
      }
      const pendingCap = Math.min(500, Math.max(10, this.config.maxFreeStores));
      if (!verified && this.registry.pendingFreeCount() >= pendingCap) {
        return fail(response, 503, 'gateway_full');
      }
    }
    const enrolled = await this.registry.enroll(domain, { plan, replace: operator, verified });
    if (!enrolled) return fail(response, 409, 'domain_taken');
    if (previous) {
      this.hub.forget(previous.id);
      this.site.forget(previous.id);
      this.lastVerify.delete(previous.id);
      await this.webhooks.forget(previous.id);
    }
    const reply: EnrollReply = {
      store_id: enrolled.record.id,
      domain,
      plan,
      credential: enrolled.credential,
      dns: dnsInstructions(enrolled.record, this.config.host),
    };
    send(response, 201, reply);
  }

  /** A free name for a store, `<name>-<four random characters>.<free domain>`, or null when none is offered. */
  private freeName(name: unknown): string | null {
    if (!this.config.freeDomain) return null;
    const base =
      (typeof name === 'string' ? name : '')
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 30)
        .replace(/-+$/g, '') || 'store';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = normalizeStoreDomain(
        `${base}-${randomBytes(2).toString('hex')}.${this.config.freeDomain}`,
      );
      if (candidate && !this.registry.byDomain(candidate)) return candidate;
    }
    return null;
  }

  private status(store: StoreRecord): GatewayDomainStatus {
    const connection = this.hub.connection(store.id);
    const seen = this.hub.lastSeen(store.id);
    return {
      domain: store.domain,
      plan: this.registry.planOf(store),
      dns: store.dns,
      tls: store.tls,
      connected: Boolean(connection),
      last_seen: seen ? new Date(seen).toISOString() : null,
      checked_at: store.checked_at,
      detail: store.detail,
    };
  }

  private async verify(store: StoreRecord, response: ServerResponse): Promise<void> {
    const last = this.lastVerify.get(store.id) ?? 0;
    if (Date.now() - last < this.verifyIntervalMs) return fail(response, 429, 'verify_too_soon');
    if (
      this.registry.isPendingClaim(store) &&
      this.registry.freeCount() >= this.config.maxFreeStores
    ) {
      return fail(response, 503, 'gateway_full');
    }
    this.lastVerify.set(store.id, Date.now());
    const checks = await checkDomain(store, this.config, this.resolver, this.tlsProbe);
    const current = this.registry.byId(store.id);
    if (!current) return fail(response, 401, 'invalid_credential');
    if (
      checks.dns === 'ok' &&
      this.registry.isPendingClaim(current) &&
      this.registry.freeCount() >= this.config.maxFreeStores
    ) {
      return fail(response, 503, 'gateway_full');
    }
    await this.registry.update(store.id, {
      dns: checks.dns,
      tls: checks.tls,
      detail: checks.detail,
      checked_at: new Date().toISOString(),
    });
    send(response, 200, this.status(this.registry.byId(store.id) ?? current));
  }

  // ── A store's own domain ──────────────────────────────────────────────────

  private async storeHost(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    store: StoreRecord,
  ): Promise<void> {
    const ip = this.address(request);
    const method = request.method ?? 'GET';

    const settlingPayment = method === 'POST' && /^\/webhooks\/[a-z0-9-]{1,60}\/[a-f0-9]{16}$/.test(url.pathname);
    const trackingOrder = method === 'GET' && (url.pathname.startsWith('/api/v1/orders/') || url.pathname.startsWith('/o/'));
    if (subscriptionLocked(store.subscription, this.clock()) && !settlingPayment && !trackingOrder) return fail(response, 402, 'subscription_locked');
    if (store.subscription && !store.subscription.features.online_ordering && !url.pathname.startsWith(INTEGRATION_API_PREFIX) && !url.pathname.startsWith('/webhooks/') && !trackingOrder) {
      return fail(response, 403, 'feature_disabled');
    }
    if (store.subscription && url.pathname.startsWith(INTEGRATION_API_PREFIX) && !store.subscription.features.integrations) return fail(response, 403, 'feature_disabled');

    if (this.registry.planOf(store) === 'free' && !this.freeRequests.hit(store.id)) {
      return fail(response, 429, 'plan_limit');
    }
    const webhook = /^\/webhooks\/([a-z0-9-]{1,60})\/([a-f0-9]{16})$/.exec(url.pathname);
    if (method === 'POST' && webhook) {
      if (webhook[2] !== store.id || !isKnownWebhookProvider(webhook[1])) {
        return fail(response, 404, 'not_found');
      }
      if (!this.publicHits.hit(ip)) return fail(response, 429, 'rate_limited');
      if (!this.webhooks.hasRoom(store.id)) return fail(response, 503, 'webhook_queue_full');
      const body = await readBody(request, WEBHOOK_MAX_BODY_BYTES);
      const current = this.registry.byId(store.id);
      if (!current || current.dns !== 'ok') return fail(response, 404, 'not_found');
      const headers: Record<string, string | string[]> = {};
      for (const [name, value] of Object.entries(request.headers)) {
        if (
          value !== undefined &&
          !['authorization', 'cookie', 'host', 'connection', 'content-length'].includes(name)
        ) {
          headers[name] = value;
        }
      }
      const stored = await this.webhooks.accept(store.id, {
        provider_id: webhook[1],
        body_base64: body.toString('base64'),
        headers,
        queuedAt: this.clock(),
      });
      if (!stored) return fail(response, 503, 'webhook_queue_full');
      void this.webhooks.flush(store.id);
      return send(response, 202, { accepted: true });
    }

    const simulator = this.config.allowSimulator
      ? /^\/simulator\/checkout\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname)
      : null;
    if (simulator && method === 'GET') {
      const order = url.searchParams.get('order') ?? '';
      const html = Buffer.from(
        `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Simulator checkout</title></head><body><main><h1>Simulator checkout</h1><p>No money will be moved.</p><form method="post"><button name="state" value="succeeded">Pay</button><button name="state" value="failed">Fail</button></form></main><script>sessionStorage.setItem('flo:sim-order',${JSON.stringify(order).replace(/</g, '\\u003c')})</script></body></html>`,
      );
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': html.length,
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(html);
      return;
    }
    if (simulator && method === 'POST') {
      if (!this.publicHits.hit(ip)) return fail(response, 429, 'rate_limited');
      const body = await readBody(request, 1024);
      const state =
        new URLSearchParams(body.toString('utf8')).get('state') === 'failed'
          ? 'failed'
          : 'succeeded';
      const raw = Buffer.from(
        JSON.stringify({ id: `sim-${randomUUID()}`, reference: simulator[1], state }),
      );
      const payload = {
        provider_id: 'simulator',
        body_base64: raw.toString('base64'),
        headers: {
          'x-flo-simulator-signature': createHmac('sha256', 'flocafe-simulator')
            .update(raw)
            .digest('hex'),
        },
      };
      const reply = await this.hub.request(store.id, 'webhook.forward', payload).catch(() => null);
      if (!reply?.ok) return fail(response, 503, 'pos_offline');
      response.writeHead(303, { Location: '/' });
      response.end();
      return;
    }

    if (url.pathname.startsWith(INTEGRATION_API_PREFIX)) {
      // The relay is for paying stores.
      if (this.registry.planOf(store) === 'free') return fail(response, 404, 'api_disabled');
      return this.relayApi(request, response, url, store, ip);
    }
    const heavy = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/api/v1/images/');
    if (!heavy && !this.storePublicHits.hit(`${store.id}:${ip}`)) {
      return fail(response, 429, 'rate_limited');
    }
    if (await this.site.serve(request, response, url, store, ip)) return;
    if (method !== 'GET') return fail(response, 405, 'method_not_allowed');

    const replica = this.hub.replica(store.id);
    const connected = this.hub.connected(store.id);
    if (url.pathname === '/api/v1/status') {
      return send(response, 200, {
        connected,
        accepting: connected && replica.status.accepting,
        paused: replica.status.paused,
      });
    }
    if (url.pathname === '/api/v1/menu') {
      if (!replica.menu) return fail(response, 503, 'menu_unavailable');
      // The table list and the hashes of printed codes stay on the gateway.
      return send(response, 200, {
        version: replica.menuVersion,
        ordering_available:
          connected && replica.status.accepting && replica.menu.store.ordering.mode === 'order',
        paused: replica.status.paused,
        menu: {
          ...replica.menu,
          tables: undefined,
          store: { ...replica.menu.store, counter_token_hash: undefined },
        },
      });
    }
    return fail(response, 404, 'not_found');
  }

  private async relayApi(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    store: StoreRecord,
    ip: string,
  ): Promise<void> {
    const method = request.method ?? 'GET';
    if (!API_METHODS.has(method)) return fail(response, 405, 'method_not_allowed');
    if (!this.apiHits.hit(ip)) return fail(response, 429, 'rate_limited');
    if (this.apiFailures.blocked(ip)) return fail(response, 429, 'rate_limited');
    if (
      url.pathname.length > GATEWAY_LIMITS.apiPathLength ||
      !API_PATH.test(url.pathname) ||
      url.pathname.includes('..') ||
      url.pathname.includes('//') ||
      url.search.length > GATEWAY_LIMITS.apiQueryLength
    ) {
      return fail(response, 400, 'invalid_path');
    }
    const authorization = request.headers.authorization ?? '';
    if (!API_KEY_HEADER.test(authorization)) {
      this.apiFailures.hit(ip);
      return fail(response, 401, 'invalid_api_key');
    }
    const connection = this.hub.connection(store.id);
    if (!connection) return fail(response, 503, 'pos_offline');
    if (!connection.capabilities.includes('api')) return fail(response, 404, 'api_disabled');

    const body =
      method !== 'GET' ? await readBody(request, GATEWAY_LIMITS.apiBodyBytes) : Buffer.alloc(0);
    const headers: Record<string, string> = { authorization };
    const idempotency = request.headers['idempotency-key'];
    if (typeof idempotency === 'string' && /^[\x21-\x7e]{1,200}$/.test(idempotency)) {
      headers['idempotency-key'] = idempotency;
    }
    if (body.length > 0) headers['content-type'] = 'application/json';

    const payload: ApiRequestPayload = {
      method,
      path: url.pathname,
      query: url.search.replace(/^\?/, ''),
      headers,
      body_base64: body.length > 0 ? body.toString('base64') : null,
      client_id: createHash('sha256').update(ip).digest('hex').slice(0, 16),
    };
    let reply;
    try {
      reply = await this.hub.request(store.id, 'api.request', payload);
    } catch (error) {
      if (error instanceof RequestFailed) return fail(response, error.status, error.code);
      throw error;
    }
    if (!reply.ok) {
      return fail(response, reply.error?.status ?? 502, reply.error?.code ?? 'pos_error');
    }
    const result = reply.payload as ApiReplyPayload | undefined;
    if (
      !result ||
      !Number.isInteger(result.status) ||
      result.status < 200 ||
      result.status > 599 ||
      typeof result.body_base64 !== 'string' ||
      result.body_base64.length > GATEWAY_LIMITS.apiReplyBytes * 1.4
    ) {
      return fail(response, 502, 'invalid_reply');
    }
    if (result.status === 401 || result.status === 403) this.apiFailures.hit(ip);
    const out: Record<string, string> = {};
    for (const name of FORWARDED_REPLY_HEADERS) {
      const value = result.headers?.[name];
      if (typeof value === 'string' && value.length < 200 && !/[\r\n]/.test(value)) {
        out[name] = value;
      }
    }
    const data = Buffer.from(result.body_base64, 'base64');
    response.writeHead(result.status, {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...out,
      'Content-Length': data.length,
    });
    response.end(data);
  }

  // ── The POS connection ────────────────────────────────────────────────────

  private upgrade(request: IncomingMessage, socket: Duplex): void {
    const refuse = (status: number) => {
      socket.write(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    let url: URL;
    try {
      url = new URL(request.url ?? '/', 'http://gateway.invalid');
    } catch {
      return refuse(400);
    }
    if (hostOf(request) !== this.config.host || url.pathname !== GATEWAY_CONNECT_PATH) {
      return refuse(404);
    }
    const ip = this.address(request);
    if (this.failedAuth.blocked(ip)) return refuse(429);
    const store = this.registry.authenticate(bearer(request));
    if (!store) {
      this.failedAuth.hit(ip);
      return refuse(401);
    }
    this.sockets.handleUpgrade(request, socket, Buffer.alloc(0), (client) => {
      this.hub.attach(store.id, store.domain, client);
      client.on('error', () => client.terminate());
    });
  }
}
