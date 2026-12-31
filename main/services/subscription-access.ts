import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { Request, Response, NextFunction } from 'express';
import { subscriptionLocked, subscriptionState, validPaidThrough, type Subscription, type SubscriptionFeature } from '../../shared/subscription';

type CachedSubscription = { store_id: string; subscription: Subscription };
let cached: CachedSubscription | null | undefined;

function stateFile(): string {
  return path.join(app.getPath('userData'), 'subscription-access.json');
}

function readCached(): CachedSubscription | null {
  if (cached !== undefined) return cached;
  try {
    const data = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as CachedSubscription;
    cached = data && typeof data.store_id === 'string' && data.subscription ? data : null;
  } catch {
    cached = null;
  }
  return cached;
}

export function applySubscription(storeId: string, subscription: Subscription | null | undefined): void {
  if (!subscription) return;
  if (!/^[a-f0-9]{16}$/.test(storeId) || !validPaidThrough(subscription.paid_through)) return;
  const data: CachedSubscription = { store_id: storeId, subscription };
  cached = data;
  const file = stateFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(temp, file);
}

export function subscriptionAccess(): { state: string; locked: boolean; paid_through: string | null; grace_days: number | null; features: Subscription['features'] | null } {
  const subscription = readCached()?.subscription;
  return {
    state: subscriptionState(subscription),
    locked: subscriptionLocked(subscription),
    paid_through: subscription?.paid_through ?? null,
    grace_days: subscription?.grace_days ?? null,
    features: subscription?.features ?? null,
  };
}

export function subscriptionFeatureEnabled(feature: SubscriptionFeature): boolean {
  const subscription = readCached()?.subscription;
  return !subscriptionLocked(subscription) && (subscription?.features?.[feature] ?? true);
}

function disabledFeature(pathname: string, subscription: Subscription | undefined): SubscriptionFeature | null {
  if (!subscription) return null;
  if (/^\/api\/(inventory|inventory-csv|supplies|recipes)(\/|$)/.test(pathname) && subscription.features?.inventory === false) return 'inventory';
  if (/^\/api\/reports(\/|$)/.test(pathname) && subscription.features?.reports === false) return 'reports';
  if (/^\/api\/whatsapp(\/|$)/.test(pathname) && subscription.features?.whatsapp === false) return 'whatsapp';
  return null;
}

export function subscriptionAccessMiddleware(req: Request, res: Response, next: NextFunction): void {
  const pathname = req.path.toLowerCase();
  if (pathname === '/api/subscription/status') {
    res.json(subscriptionAccess());
    return;
  }
  const access = subscriptionAccess();
  if (!pathname.startsWith('/api/') ||
      pathname === '/api/health' || pathname.startsWith('/api/auth/') ||
      pathname.startsWith('/api/db/') || pathname.startsWith('/api/db-tools/')) {
    next();
    return;
  }
  if (access.locked) {
    res.status(402).json({ error: 'Subscription access has expired', code: 'subscription_locked' });
    return;
  }
  const disabled = disabledFeature(pathname, readCached()?.subscription);
  if (disabled) {
    res.status(403).json({ error: 'Feature is not included in this subscription', code: 'feature_disabled', feature: disabled });
    return;
  }
  next();
}
