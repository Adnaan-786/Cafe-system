let token = '';
let stores = [];
let selected = null;
const $ = (id) => document.getElementById(id);
const rupees = (paise) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

function notify(message) {
  $('message').textContent = message;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { $('message').textContent = ''; }, 5000);
}

async function api(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.code || `Request failed (${response.status})`);
  return data;
}

function renderStores() {
  const list = $('stores');
  list.replaceChildren();
  $('count').textContent = `${stores.length} cafés`;
  for (const store of stores) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `store${store.id === selected ? ' active' : ''}`;
    const left = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = store.domain;
    const detail = document.createElement('small');
    detail.textContent = `${store.connected ? 'Online' : 'Offline'} · ${store.plan} plan · ${store.subscription ? rupees(store.subscription.monthly_price_paise) + '/month' : 'No subscription'}`;
    left.append(title, detail);
    const badge = document.createElement('span');
    badge.className = `badge ${store.subscription_state}`;
    badge.textContent = store.subscription_state;
    button.append(left, badge);
    button.addEventListener('click', () => { selected = store.id; renderStores(); renderSelection(); });
    list.append(button);
  }
}

function renderSelection() {
  const store = stores.find((item) => item.id === selected);
  $('plan-form').hidden = !store;
  $('subscription-form').hidden = !store;
  $('selected-name').textContent = store?.domain || 'Select a café';
  $('selected-status').textContent = store
    ? `Subscription ${store.subscription_state}. Changes reach its POS at the next gateway connection.`
    : 'Choose a café to edit its terms.';
  if (!store) return;
  $('plan').value = store.plan;
  const subscription = store.subscription;
  $('price').value = subscription ? (subscription.monthly_price_paise / 100).toFixed(2) : '900.00';
  $('paid-through').value = subscription?.paid_through || new Date().toISOString().slice(0, 10);
  $('grace').value = subscription?.grace_days ?? 7;
  $('online').checked = subscription?.features.online_ordering ?? true;
  $('integrations').checked = subscription?.features.integrations ?? true;
  $('inventory').checked = subscription?.features.inventory ?? true;
  $('reports').checked = subscription?.features.reports ?? true;
  $('whatsapp').checked = subscription?.features.whatsapp ?? false;
  $('suspended').checked = subscription?.suspended ?? false;
}

function renderFinance(finance) {
  $('payments').textContent = rupees(finance.payments_paise);
  $('costs').textContent = rupees(finance.costs_paise + finance.refunds_paise);
  $('profit').textContent = rupees(finance.profit_paise);
  $('penalties').textContent = rupees(finance.penalties_assessed_paise);
  const current = $('ledger-cafe').value;
  $('ledger-cafe').replaceChildren(new Option('Shared cost / no café', ''));
  for (const store of stores) $('ledger-cafe').add(new Option(store.domain, store.domain));
  $('ledger-cafe').value = current;
  const rows = $('entries');
  rows.replaceChildren();
  const domains = new Map(stores.map((store) => [store.id, store.domain]));
  for (const entry of [...finance.entries].reverse().slice(0, 100)) {
    const tr = document.createElement('tr');
    for (const value of [entry.occurred_at.slice(0, 10), domains.get(entry.store_id) || entry.store_domain || 'Shared', entry.kind, entry.note, rupees(entry.amount_paise)]) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    }
    rows.append(tr);
  }
}

async function refresh() {
  const [storeData, finance] = await Promise.all([api('/v1/admin/stores'), api('/v1/admin/finance')]);
  stores = storeData.stores;
  if (!stores.some((store) => store.id === selected)) selected = null;
  renderStores();
  renderSelection();
  renderFinance(finance);
  $('updated').textContent = `Updated ${new Date().toLocaleTimeString()}`;
}

$('connect').addEventListener('click', async () => {
  try {
    const emergencyToken = $('token').value.trim();
    if (emergencyToken) token = emergencyToken;
    else {
      const email = $('email').value.trim();
      const password = $('password').value;
      if (!email || !password) return notify('Enter your email and password.');
      const response = await fetch('/v1/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }), cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.code || 'Sign-in failed');
      token = data.token;
    }
    await refresh();
    $('token').value = '';
    $('password').value = '';
    $('login').hidden = true;
    $('console').hidden = false;
  } catch (error) {
    token = '';
    notify(error.message);
  }
});
$('refresh').addEventListener('click', () => { refresh().catch((error) => notify(error.message)); });
$('disconnect').addEventListener('click', () => {
  const session = token;
  token = '';
  if (session) void fetch('/v1/admin/logout', { method: 'POST', headers: { Authorization: `Bearer ${session}` } }).catch(() => undefined);
  stores = [];
  selected = null;
  $('console').hidden = true;
  $('login').hidden = false;
});
$('plan-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const store = stores.find((item) => item.id === selected);
  if (!store) return;
  try { await api('/v1/admin/plan', 'PUT', { domain: store.domain, plan: $('plan').value }); await refresh(); notify('Traffic plan saved.'); }
  catch (error) { notify(error.message); }
});
$('subscription-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const store = stores.find((item) => item.id === selected);
  if (!store) return;
  const body = {
    domain: store.domain,
    monthly_price_paise: Math.round(Number($('price').value) * 100),
    paid_through: $('paid-through').value,
    grace_days: Number($('grace').value),
    suspended: $('suspended').checked,
    features: {
      online_ordering: $('online').checked,
      integrations: $('integrations').checked,
      inventory: $('inventory').checked,
      reports: $('reports').checked,
      whatsapp: $('whatsapp').checked,
    },
  };
  try { await api('/v1/admin/subscription', 'PUT', body); await refresh(); notify('Subscription saved.'); }
  catch (error) { notify(error.message); }
});
$('kind').addEventListener('change', () => {
  const payment = $('kind').value === 'payment';
  $('renew-through').disabled = !payment;
  if (!payment) $('renew-through').value = '';
});
let pendingLedgerId = null;
$('ledger-form').addEventListener('input', () => { pendingLedgerId = null; });
$('ledger-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  pendingLedgerId ||= crypto.randomUUID();
  const body = {
    idempotency_key: pendingLedgerId,
    domain: $('ledger-cafe').value || null,
    kind: $('kind').value,
    amount_paise: Math.round(Number($('amount').value) * 100),
    note: $('note').value.trim(),
    ...($('renew-through').value ? { paid_through: $('renew-through').value } : {}),
  };
  try { await api('/v1/admin/finance', 'POST', body); pendingLedgerId = null; $('amount').value = ''; $('note').value = ''; $('renew-through').value = ''; await refresh(); notify('Ledger entry added.'); }
  catch (error) { notify(error.message); }
});
