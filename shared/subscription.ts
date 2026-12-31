export const SUBSCRIPTION_FEATURES = ['online_ordering', 'integrations', 'inventory', 'reports', 'whatsapp'] as const;
export type SubscriptionFeature = (typeof SUBSCRIPTION_FEATURES)[number];

export type Subscription = {
  monthly_price_paise: number;
  paid_through: string;
  grace_days: number;
  suspended: boolean;
  features: Record<SubscriptionFeature, boolean>;
  updated_at: string;
};

export type SubscriptionState = 'unconfigured' | 'active' | 'grace' | 'overdue' | 'suspended';

export function validPaidThrough(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function subscriptionState(subscription: Subscription | null | undefined, now = Date.now()): SubscriptionState {
  if (!subscription) return 'unconfigured';
  if (subscription.suspended) return 'suspended';
  const paidUntil = Date.parse(`${subscription.paid_through}T23:59:59.999Z`);
  if (now <= paidUntil) return 'active';
  if (now <= paidUntil + subscription.grace_days * 86_400_000) return 'grace';
  return 'overdue';
}

export function subscriptionLocked(subscription: Subscription | null | undefined, now = Date.now()): boolean {
  const state = subscriptionState(subscription, now);
  return state === 'suspended' || state === 'overdue';
}
