const Module = require('module');
const originalLoad = Module._load;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dawn-subscription-'));
Module._load = function (name: string, parent: unknown, isMain: boolean) {
  if (name === 'electron') return { app: { getPath: () => testDir } };
  return originalLoad.apply(this, [name, parent, isMain]);
};

const { assertEqualOrThrow, assertOrThrow } = require('./helpers/test-setup');
const service = require('../main/services/subscription-access');
const { subscriptionState } = require('../shared/subscription');

function visit(pathname: string): { status: number; payload: any; passed: boolean } {
  const result = { status: 0, payload: null as any, passed: false };
  const response = {
    status(code: number) { result.status = code; return this; },
    json(payload: any) { result.payload = payload; return this; },
  };
  service.subscriptionAccessMiddleware({ path: pathname }, response, () => { result.passed = true; });
  return result;
}

assertEqualOrThrow(subscriptionState(null), 'unconfigured', 'older installations stay accessible');
assertOrThrow(visit('/api/orders').passed, 'unconfigured POS can serve orders');
const policy = {
  monthly_price_paise: 90000,
  paid_through: '2000-01-01',
  grace_days: 7,
  suspended: false,
  features: { online_ordering: true, integrations: false, inventory: false, reports: false, whatsapp: false },
  updated_at: new Date().toISOString(),
};
service.applySubscription('abcdef0123456789', policy);
assertEqualOrThrow(visit('/api/orders').status, 402, 'expired policy blocks local orders');
assertEqualOrThrow(visit('/API/orders').status, 402, 'case changes do not bypass lock');
assertEqualOrThrow(visit('/api/subscription/status').payload.state, 'overdue', 'status explains the lock');
assertOrThrow(visit('/api/auth/login').passed, 'owner can sign in while locked');
assertOrThrow(visit('/api/db/download').passed, 'owner can download a backup while locked');
assertOrThrow(fs.existsSync(path.join(testDir, 'subscription-access.json')), 'policy survives app restart');
delete require.cache[require.resolve('../main/services/subscription-access')];
const restarted = require('../main/services/subscription-access');
assertEqualOrThrow(restarted.subscriptionAccess().locked, true, 'a new process loads the saved lock');
policy.paid_through = '2099-12-31';
service.applySubscription('abcdef0123456789', policy);
assertOrThrow(visit('/api/orders').passed, 'renewal restores local orders');
assertEqualOrThrow(visit('/api/inventory/items').status, 403, 'inventory API is gated by subscription');
assertEqualOrThrow(visit('/api/reports/sales').status, 403, 'reports API is gated by subscription');
assertEqualOrThrow(visit('/api/whatsapp/status').status, 403, 'WhatsApp API is gated by subscription');
assertEqualOrThrow(service.subscriptionFeatureEnabled('whatsapp'), false, 'background WhatsApp sends are gated');
assertOrThrow(visit('/api/products').passed, 'other POS APIs remain available');
policy.suspended = true;
service.applySubscription('abcdef0123456789', policy);
assertEqualOrThrow(visit('/api/orders').status, 402, 'manual suspension stops orders');
console.log('subscription access tests passed');
