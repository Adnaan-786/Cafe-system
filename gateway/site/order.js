(() => {
 'use strict';
 const LANGUAGES = [
  'ar', 'bn', 'de', 'en', 'es', 'fa', 'fil', 'fr', 'ha', 'hi', 'id', 'it', 'ja', 'jv', 'ko', 'mr',
  'ne', 'nl', 'pa', 'pt', 'ru', 'sq', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'vi', 'zh', 'zh-tw',
 ];
 const RTL = ['ar', 'fa', 'ur'];
 const STEPS = ['received', 'accepted', 'preparing', 'ready', 'completed'];
 const ENDED = ['completed', 'rejected', 'expired', 'cancelled'];
 const app = document.getElementById('app');
 /** @type {Record<string,string>} */
 let strings = {};
 let english = {};
 let language = 'en';
 let menu = null;
 let table = null;
 let token = '';
 let cart = { ref: '', uncertain: false, lines: [], note: '', name: '', phone: '', payment: 'pay_later' };
 let quote = null;
 let quoteTimer = 0;
 let quoteSeq = 0;
 let routeSeq = 0;
 let query = '';
 let category = '';
 let activeTab = 'menu';
 let lastOrder = '';
 let timer = 0;
 let quizStep = 0;
 let quizPick = ['', '', ''];
 let celebrate = false;
 let obDone = false;
 const t = (key, vars) => {
  let text = strings[key] ?? english[key] ?? key;
  for (const name in vars || {}) text = text.replace(`{${name}}`, String(vars[name]));
  return text;
 };
 const h = (tag, props, ...kids) => {
  const node = document.createElement(tag);
  for (const name in props || {}) {
   const value = props[name];
   if (value === undefined || value === null || value === false) continue;
   if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
   else if (name === 'class') node.className = value;
   else if (name === 'value') node.value = value;
   else node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const kid of kids.flat()) {
   if (kid === undefined || kid === null || kid === false) continue;
   node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
 };
 /** Replaces a node's children, leaving out the false and empty values a condition leaves behind. */
 const put = (parent, ...kids) =>
  parent.replaceChildren(
   ...kids.flat().filter((kid) => kid !== false && kid !== null && kid !== undefined && kid !== ''),
  );
 const setDisabled = (node, disabled) => {
  node.disabled = Boolean(disabled);
  if (disabled) node.setAttribute('disabled', '');
  else node.removeAttribute('disabled');
 };
 const setHidden = (node, hidden) => {
  node.hidden = Boolean(hidden);
  if (hidden) node.setAttribute('hidden', '');
  else node.removeAttribute('hidden');
 };
 const reduced = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
 const withVT = (fn, type = 'tab') => {
  if (!document.startViewTransition || reduced()) return fn();
  try { return document.startViewTransition({ update: fn, types: [type] }); }
  catch { return document.startViewTransition(fn); }
 };
 const closeDlg = (n) => {
  if (!n) return;
  const ok = window.CSS?.supports?.('overlay', 'auto') && window.CSS?.supports?.('transition-behavior', 'allow-discrete');
  if (ok || reduced() || !n.getAnimations) return n.close();
  n.setAttribute('data-closing', '');
  Promise.race([Promise.allSettled(n.getAnimations({ subtree: true }).map((a) => a.finished)), new Promise((r) => setTimeout(r, 340))])
   .then(() => { n.removeAttribute('data-closing'); n.close(); });
 };
 const toast = (m) => {
  let e = document.getElementById('ytc-toast');
  if (!e) document.body.append(e = h('div', { id: 'ytc-toast', class: 'toast', role: 'status' }));
  e.textContent = m; setHidden(e, false);
  if (e.animate) e.animate([{ opacity: 1 }, { opacity: 1, offset: 0.82 }, { opacity: 0 }], { duration: 2400, fill: 'forwards' }).onfinish = () => setHidden(e, true);
 };
 const bumpBadge = () => {
  const b = document.getElementById('dock-badge');
  if (!b?.classList || reduced()) return;
  b.classList.remove('is-bumping'); void b.offsetWidth; b.classList.add('is-bumping');
 };
 const flyToBag = (orig) => {
  const dst = document.getElementById('dock-bag');
  if (!orig?.getBoundingClientRect || !dst?.getBoundingClientRect || reduced()) return;
  const o = orig.getBoundingClientRect(), d = dst.getBoundingClientRect();
  if (!o.width || !d.width) return;
  const dot = h('span', { class: 'fly-dot' });
  dot.style.left = `${o.left + o.width / 2 - 8}px`; dot.style.top = `${o.top + o.height / 2 - 8}px`;
  document.body.append(dot);
  if (!dot.animate) return dot.remove();
  const dx = d.left + d.width / 2 - (o.left + o.width / 2), dy = d.top + d.height / 2 - (o.top + o.height / 2);
  dot.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${dx * 0.5}px,${Math.min(dy, 0) - 64}px) scale(1.18)`, opacity: 0.95, offset: 0.45 }, { transform: `translate(${dx}px,${dy}px) scale(0.4)`, opacity: 0.25 }], { duration: 520, easing: 'cubic-bezier(0.22,1,0.36,1)' }).onfinish = () => dot.remove();
 };
 const burstConfetti = () => {
  if (reduced() || !document.body?.animate) return;
  const c = ['#96da6e', '#f6cb5b', '#e6c0c0', '#aac3ec', '#faf7f0'];
  for (let i = 0; i < 16; i += 1) {
   const p = h('span', { class: 'confetti-piece' }), a = (Math.PI * 2 * i) / 16, r = 60 + Math.random() * 85;
   if (!p.style?.setProperty) return;
   p.style.setProperty('--dx', `${Math.cos(a) * r}px`); p.style.setProperty('--dy', `${Math.sin(a) * r - 40}px`);
   p.style.background = c[i % 5]; document.body.append(p); setTimeout(() => p.remove(), 1000);
  }
 };
 const syncThumb = (tr) => {
  const th = tr?.querySelector?.('.sliding-thumb'), act = tr?.querySelector?.('.pill-opt:has(input:checked)') || [...(tr?.children || [])].find((c) => c.querySelector?.('input')?.checked);
  if (!th || !act || !tr.getBoundingClientRect || !act.getBoundingClientRect) return;
  const r = tr.getBoundingClientRect(), a = act.getBoundingClientRect();
  if (!r.width || !a.width) return;
  th.style.width = `${a.width}px`; th.style.transform = `translateX(${document.documentElement.dir === 'rtl' ? a.right - r.right + 4 : a.left - r.left - 4}px)`;
  tr.classList?.add('has-thumb');
 };
 const getLocal = (key) => {
  try {
   return localStorage.getItem(key);
  } catch {
   return null;
  }
 };
 const setLocal = (key, value) => {
  try {
   localStorage.setItem(key, value);
  } catch {
   /* private mode: storage unavailable */
  }
 };
 const getSession = (key) => {
  try {
   return sessionStorage.getItem(key);
  } catch {
   return null;
  }
 };
 const setSession = (key, value) => {
  try {
   sessionStorage.setItem(key, value);
  } catch {
   /* private mode: storage unavailable */
  }
 };
 const read = (key, fallback) => {
  try {
   return JSON.parse(getLocal(key) || '') ?? fallback;
  } catch {
   return fallback;
  }
 };
 const write = (key, value) => setLocal(key, JSON.stringify(value));
 let theme = getLocal('flo:theme') === 'light' ? 'light' : 'dark';
 lastOrder = getSession('flo:last_order') || '';
 const applyTheme = () => document.documentElement.setAttribute?.('data-theme', theme);
 applyTheme();
 async function call(method, path, body) {
  try {
   const response = await fetch(path, {
    method,
    credentials: 'omit',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
   });
   const data = await response.json().catch(() => ({}));
   return { ok: response.ok, status: response.status, data };
  } catch {
   return { ok: false, status: 0, data: {} };
  }
 }
 const ERRORS = {
  ordering_paused: 'paused',
  ordering_unavailable: 'paused',
  paused: 'paused',
  closed: 'paused',
  pos_offline: 'offline',
  pos_timeout: 'offline',
  offline: 'offline',
  menu_unavailable: 'offline',
  menu_only: 'menu_only',
  table_busy: 'busy',
  inbox_full: 'busy',
  slow_down: 'busy',
  rate_limited: 'busy',
  product_unavailable: 'item',
  addon_unavailable: 'item',
  invalid_items: 'item',
  contact_required: 'contact',
  unknown_code: 'code',
  table_unavailable: 'code',
  unknown_order: 'order',
  invalid_reference: 'reference',
  reference_in_use: 'reference_used',
  reference_already_sent: 'payment_closed',
  payment_not_open: 'payment_closed',
  pay_now_unavailable: 'payment_closed',
  invalid_payment_method: 'payment_closed',
  assist_unavailable: 'assist',
 };
 const errorKey = (code) => `err.${ERRORS[code] || 'generic'}`;
 const errorText = (result) => {
  if (result.status === 0) return t('err.network');
  return t(errorKey(result.data && result.data.error && result.data.error.code));
 };
 function match(tag) {
  const lower = String(tag || '').toLowerCase();
  if (/^zh-(tw|hk|mo|hant)/.test(lower)) return 'zh-tw';
  if (lower === 'tl' || lower.startsWith('tl-')) return 'fil';
  if (LANGUAGES.includes(lower)) return lower;
  const base = lower.split('-')[0];
  return LANGUAGES.includes(base) ? base : null;
 }
 async function loadStrings(code) {
  const get = async (name) => {
   const response = await fetch(`/assets/i18n/${name}.json`, { credentials: 'omit' });
   return response.ok ? response.json() : {};
  };
  english = await get('en').catch(() => ({}));
  strings = code === 'en' ? english : await get(code).catch(() => ({}));
  language = code;
  document.documentElement.lang = code;
  document.documentElement.dir = RTL.includes(code) ? 'rtl' : 'ltr';
 }
 function chooseLanguage(storeLanguage) {
  const saved = match(getLocal('flo:lang'));
  if (saved) return saved;
  for (const tag of navigator.languages || [navigator.language]) {
   const found = match(tag);
   if (found) return found;
  }
  return match(storeLanguage) || 'en';
 }
 function money(amount) {
  const { currency, fraction_digits: digits } = menu.store;
  try {
   return new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
   }).format(amount);
  } catch {
   return `${Number(amount).toFixed(digits)} ${currency}`;
  }
 }
 const cartKey = () => `flo:cart:${token || 'browse'}`;
 const newRef = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
 };
 const saveCart = () => write(cartKey(), cart);
 const count = () => cart.lines.reduce((sum, line) => sum + line.quantity, 0);
 const orderable = () => Boolean(table && !table.closed);
 const locked = () => Boolean(cart.uncertain);
 const products = () => new Map(menu.products.map((p) => [p.id, p]));
 const groups = () => new Map(menu.addon_groups.map((g) => [g.id, g]));
 function lineTitle(line) {
  const product = products().get(line.product_id);
  if (!product) return t('itemGone');
  const variant = product.variants.find((v) => v.id === line.variant_id);
  return variant ? `${product.name} (${variant.name})` : product.name;
 }
 function lineAddons(line) {
  const known = new Map();
  for (const group of menu.addon_groups) for (const addon of group.addons) known.set(addon.id, addon);
  return line.addons
   .map((a) => `${a.quantity > 1 ? `${a.quantity}× ` : ''}${known.get(a.id)?.name ?? ''}`)
   .filter(Boolean)
   .join(', ');
 }
 function cancelQuote() {
  clearTimeout(quoteTimer);
  quoteSeq += 1;
  quote = null;
 }
 function scheduleQuote() {
  cancelQuote();
  if (!cart.lines.length || !orderable()) return refreshCart();
  const seq = quoteSeq;
  quoteTimer = setTimeout(async () => {
   const result = await call('POST', '/api/v1/quote', { token, items: itemsPayload() });
   if (seq !== quoteSeq) return;
   quote = result.ok ? result.data : { error: errorText(result) };
   refreshCart();
  }, 350);
  refreshCart();
 }
 const itemsPayload = () =>
  cart.lines.map((line) => ({
   product_id: line.product_id,
   variant_id: line.variant_id || null,
   quantity: line.quantity,
   special_instructions: line.note || null,
   addons: line.addons.map((a) => ({ id: a.id, quantity: a.quantity })),
  }));
 function languagePicker() {
  const select = h(
   'select',
   {
    'aria-label': t('language'),
    onchange: async (event) => {
    setLocal('flo:lang', event.target.value);
    await loadStrings(event.target.value);
    route();
    },
   },
   LANGUAGES.map((code) => {
    let label = code;
    try {
    label = new Intl.DisplayNames([code], { type: 'language' }).of(code) || code;
    } catch {
    /* unsupported tag */
    }
    return h('option', { value: code, selected: code === language }, label);
   }),
  );
  return select;
 }
 function closedNotice() {
  if (!table) return null;
  if (table.closed) return h('p', { class: 'notice warn', role: 'status' }, t(errorKey(table.closed)));
  return null;
 }
 const tableLabel = () => table?.kind === 'table'
  ? t('table', { name: table.label })
  : table?.kind === 'counter' ? t('counter') : null;
 function header({ photo = false, tracking = false } = {}) {
  const where = tracking ? null : tableLabel();
  const scan = photo && !table && !token && menu.store.ordering.mode !== 'menu_only';
  const peakItem = photo ? menu.products.find((p) => p.available) : null;
  const themeButton = h('button', {
   type: 'button',
   class: 'theme-toggle',
   'aria-label': 'Toggle color theme',
   onclick: () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    setLocal('flo:theme', theme);
    applyTheme();
    themeButton.textContent = theme === 'dark' ? '☼' : '☾';
   },
  }, theme === 'dark' ? '☼' : '☾');
  const brandBtn = h('button', {
   type: 'button',
   class: 'head-brand',
   'aria-label': menu?.store.name || t('menu'),
   onclick: () => {
    brandBtn.classList?.remove('is-spinning');
    void brandBtn.offsetWidth;
    brandBtn.classList?.add('is-spinning');
    if (tracking) {
    history.pushState({}, '', token ? `/t/${token}` : '/');
    route();
    } else if (activeTab !== 'menu') {
    activeTab = 'menu';
    withVT(() => menuView());
    } else window.scrollTo?.({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
   },
  });
  return h(
   'header',
   { class: 'head' },
   h('div', { class: 'head-top' },
    brandBtn,
    h('div', { class: 'head-title-wrap' },
    h('span', { class: 'head-eyebrow' }, t(tracking ? 'progress' : 'menu')),
    h('span', { class: 'head-label' }, menu?.store.name || t('menu'))),
    where && h('span', { class: 'table-pill' }, where),
    !where && !tracking && h('span', { class: 'table-pill is-idle' }, t('menu')),
    languagePicker(),
    themeButton),
   h('div', { class: photo ? 'cover' : 'cover compact' },
    h('div', { class: 'head-copy' },
    h('span', { class: 'cover-kicker' }, where || t(tracking ? 'progress' : 'menu')),
    h('h1', {}, menu?.store.name || t('menu')),
    scan && h('p', {}, t('scanToOrder')),
    peakItem && h('button', {
    type: 'button',
    class: 'hero-peek',
    onclick: () => productDialog(peakItem),
    },
    h('span', { class: 'hero-peek-meta' },
    h('span', { class: 'hero-peek-tag' }, 'Signature'),
    h('span', { class: 'hero-peek-name' }, peakItem.name)),
    h('span', { class: 'hero-peek-price' }, priceOf(peakItem)),
    h('span', { class: 'hero-peek-plus', 'aria-hidden': 'true' }, '+')),
    photo && h('div', { class: 'hero-actions' },
    h('button', {
    type: 'button',
    class: 'cover-action',
    onclick: () => document.getElementById('menu-items')?.scrollIntoView?.({ behavior: reduced() ? 'auto' : 'smooth' }),
    }, t('menu'), ' ↓'))),
    photo && h('img', { src: '/assets/hero-amber-pour.webp', width: 720, height: 720, alt: '' })),
  );
 }
 const FALLBACK_OFFERS = [
  { code: 'FIRST40', stage: 'matcha', badge: 'New Guest', title: 'Flat ₹40 off', sub: 'Orders ₹200+ · Mention at billing', img: 'item-oat-cappuccino.webp' },
  { code: 'COMBO25', stage: 'amber', badge: 'Combo', title: 'Meal + Brew 25% off', sub: 'Pair food with any drink', img: 'item-paneer-bowl.webp' },
  { code: 'SIP30', stage: 'rose', badge: 'Friends', title: '30% off next cup', sub: 'Order 2+ beverages together', img: 'hero-amber-pour.webp' },
  { code: 'SWEET50', stage: 'blue', badge: 'Bakery', title: '₹50 off desserts', sub: 'Orders ₹260+ · Dine-in', img: 'item-cheesecake.webp' },
 ];
 const offersList = () => (Array.isArray(menu?.offers) && menu.offers.length ? menu.offers : FALLBACK_OFFERS);
 const copyCode = (c, b) => {
  try { navigator.clipboard?.writeText(c); } catch {}
  b.classList?.add('is-copied'); b.textContent = `Copied · ${c}`;
  toast(`Copied ${c} — share at billing`);
  setTimeout(() => { b.classList?.remove('is-copied'); b.textContent = `Copy ${c}`; }, 2e3);
 };
 const offersCarousel = () => h('section', { class: 'offers-section' },
  h('div', { class: 'section-head' }, h('h2', {}, 'Special Offers'), h('button', { type: 'button', class: 'section-link', onclick: () => { activeTab = 'offers'; withVT(offersView); } }, 'See all →')),
  h('div', { class: 'offers-carousel' }, offersList().map((o) => h('article', { class: 'offer-card', 'data-stage': o.stage || 'amber' },
   h('div', { class: 'offer-copy' }, h('span', { class: 'offer-badge' }, o.badge || 'Dine-in'), h('div', {}, h('h3', { class: 'offer-title' }, o.title), h('p', { class: 'offer-sub' }, o.sub || '')), h('button', { type: 'button', class: 'offer-cta', onclick: (e) => copyCode(o.code, e.currentTarget || e.target) }, `Copy ${o.code}`)),
   h('div', { class: 'offer-media' }, h('img', { src: `/assets/${o.img || 'hero-amber-pour.webp'}`, alt: '' }))))));
 const navDock = (cur) => {
  const q = count(), go = (d) => {
   if (d === 'bag') return cartDialog();
   if (d === 'status') { if (!lastOrder) return toast('Place an order to track status'); history.pushState({}, '', `/o/${lastOrder}`); return route(); }
   activeTab = d; withVT(d === 'offers' ? offersView : menuView); window.scrollTo?.({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
  };
  const it = (id, ico, lbl, x) => h('button', { type: 'button', id: id === 'bag' ? 'dock-bag' : null, class: 'dock-item', 'aria-current': cur === id ? 'page' : null, 'aria-label': lbl, onclick: () => go(id) }, h('span', { class: 'dock-ico', 'data-ico': ico, 'aria-hidden': 'true' }), h('span', { class: 'dock-label' }, lbl), x);
  return h('div', { class: 'nav-dock-wrap' }, h('nav', { class: 'nav-dock', 'aria-label': 'Primary' }, it('menu', 'menu', t('menu')), it('offers', 'offers', 'Offers', h('span', { class: 'dock-dot', 'aria-hidden': 'true' })), it('bag', 'bag', t('yourOrder'), h('span', { class: 'dock-badge', id: 'dock-badge', hidden: !q }, q || '')), it('status', 'status', t('progress'), lastOrder && h('span', { class: 'dock-dot', 'aria-hidden': 'true' }))));
 };
 function offersView() {
  document.title = menu.store.name || t('menu');
  const root = h('div', { class: 'wrap offers-page' }, header(), h('p', { class: 'offers-note' }, 'Copy a dine-in offer code and mention it to staff at billing.'), h('div', { class: 'offers-grid' }, offersList().map((o) => h('article', { class: 'offer-ticket', 'data-stage': o.stage || 'amber' }, h('div', { class: 'offer-ticket-head' }, h('span', { class: 'offer-badge' }, o.badge || 'Dine-in'), h('span', { class: 'offer-sub' }, 'Table QR')), h('div', {}, h('h3', { class: 'offer-title' }, o.title), h('p', { class: 'offer-sub' }, o.sub || '')), h('div', { class: 'offer-ticket-foot' }, h('span', { class: 'offer-code' }, o.code), h('button', { type: 'button', class: 'offer-cta', onclick: (e) => copyCode(o.code, e.currentTarget || e.target) }, `Copy ${o.code}`))))), h('div', { class: 'actions quick-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => { activeTab = 'menu'; withVT(menuView); } }, `← ${t('menu')}`)));
  app.replaceChildren(root); root.append(cartBar(), navDock('offers')); refreshCart();
 }
 function openQuiz() {
  quizStep = 0; quizPick = ['', '', ''];
  const qs = [
   ['What\'s the vibe?', [['energy', 'Energy Boost', 'Bold & awake'], ['cozy', 'Chill & Cozy', 'Warm & slow'], ['hungry', 'Hungry Now', 'Full & savory'], ['treat', 'Sweet Treat', 'Indulge']]],
   ['Hot, iced, or savory?', [['hot', 'Steaming Hot', 'Classic cup'], ['iced', 'Ice Cold', 'Crisp & cool'], ['savory', 'Fresh & Warm', 'Plate / bowl'], ['any', 'Surprise Me', 'Chef picks']]],
   ['Favorite note?', [['roast', 'Bold Roast', 'Cocoa & coffee'], ['creamy', 'Silky & Sweet', 'Velvet'], ['spiced', 'Spiced Masala', 'Herbs & spice'], ['fresh', 'Light & Crisp', 'Tea & citrus']]],
  ];
  dialog('quizdlg', (body, node) => {
   const draw = () => {
    if (quizStep < 3) {
    const [q, opts] = qs[quizStep];
    return put(body, sheetHeading('quizdlg-title', 'Mood Pick', node, `Step ${quizStep + 1}/3`), h('div', { class: 'quiz-bars' }, [0, 1, 2].map((i) => h('span', { class: i <= quizStep ? 'on' : '' }))), h('h3', { class: 'quiz-q' }, q), h('div', { class: 'quiz-grid' }, opts.map(([id, l, s], i) => h('button', { type: 'button', class: quizPick[quizStep] === id ? 'quiz-card on' : 'quiz-card', onclick: () => { quizPick[quizStep] = id; draw(); } }, h('span', { class: 'quiz-dot', 'data-tint': String(i) }), h('strong', {}, l), h('span', { class: 'sub' }, s)))), h('div', { class: 'sheet-actions' }, h('button', { type: 'button', class: 'btn', disabled: !quizStep, onclick: () => { quizStep -= 1; draw(); } }, '←'), h('button', { type: 'button', class: 'btn primary', disabled: !quizPick[quizStep], onclick: () => { quizStep += 1; draw(); } }, quizStep === 2 ? 'Reveal' : 'Next →')));
    }
    const av = menu.products.filter((p) => p.available), m = av.find((p) => { const y = `${p.name} ${p.description || ''}`.toLowerCase(); return quizPick[0] === 'hungry' || quizPick[1] === 'savory' ? /meal|snack|bowl|club|sandwich|fries/.test(y) : quizPick[2] === 'spiced' ? /tea|chai|masala|spice/.test(y) : /coffee|latte|cap|brew/.test(y); }) || av[0];
    if (!m) return closeDlg(node);
    const mt = mediaMeta(m);
    put(body, sheetHeading('quizdlg-title', 'Your Match', node, '96% Match'), h('div', { class: 'quiz-match', 'data-stage': mt.stage || 'matcha' }, h('span', { class: 'offer-badge' }, 'Brewed for you'), mt.src && h('img', { src: mt.src, alt: m.name }), h('h3', {}, m.name), h('span', {}, priceOf(m))), h('div', { class: 'sheet-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => { quizStep = 0; quizPick = ['', '', '']; draw(); } }, 'Retake'), h('button', { type: 'button', class: 'btn primary', onclick: () => { closeDlg(node); productDialog(m); } }, 'Customize →')));
   };
   draw();
  });
 }
 function menuView() {
  document.title = menu.store.name || t('menu');
  const root = h('div', { class: 'wrap menu-page' }, header({ photo: true }), closedNotice());
  if (table && (table.call_waiter || table.request_bill)) {
   const assistMsg = h('p', { class: 'notice', id: 'menuassistmsg', hidden: true, role: 'status' });
   const say = (message) => {
    assistMsg.textContent = message;
    setHidden(assistMsg, false);
   };
   root.append(
    h(
    'div',
    { class: 'actions quick-actions' },
    table.call_waiter &&
    h('button', { type: 'button', class: 'btn', onclick: () => tableAssist('call_waiter', say) }, t('callWaiter')),
    table.request_bill &&
    h('button', { type: 'button', class: 'btn', onclick: () => tableAssist('request_bill', say) }, t('requestBill')),
    ),
    assistMsg,
   );
  }
  const search = h('input', {
   type: 'search',
   value: query,
   placeholder: t('search'),
   'aria-label': t('search'),
   'aria-controls': 'menu-items',
   oninput: (event) => {
    query = event.target.value;
    renderList();
   },
  });
  const tabs = h('div', { class: 'tabs', role: 'group', 'aria-label': t('categories') });
  const list = h('main', { class: 'menu-grid', id: 'menu-items' });
  const tools = h('div', { class: 'tools' },
   h('div', { class: 'search-field' }, search),
   h('button', { type: 'button', class: 'mood-btn', onclick: openQuiz }, 'Mood Pick'));
  root.append(tools, offersCarousel(), tabs, list);
  const names = new Map(menu.categories.map((c) => [c.id, c]));
  const label = (c) => (c.parent_id && names.get(c.parent_id) ? `${names.get(c.parent_id).name} · ${c.name}` : c.name);
  const filters = [{ id: '', name: t('all') }, ...menu.categories];
  if (!filters.some((c) => c.id === category)) category = '';
  const buttons = filters.map((c, idx) => h('button', {
   type: 'button',
   'aria-controls': 'menu-items',
   onclick: () => {
    category = c.id;
    withVT(() => renderList());
    if (tools.getBoundingClientRect && tools.getBoundingClientRect().top < 0) tools.scrollIntoView?.({ block: 'start' });
   },
  },
   h('span', { class: 'cat-dot', 'data-tint': String(idx % 5), 'aria-hidden': 'true' }, Array.from((c.id ? label(c) : c.name).trim())[0]?.toUpperCase() || '★'),
   c.id ? label(c) : c.name));
  tabs.append(...buttons);
  const results = h('div', { class: 'visually-hidden', role: 'status' });
  root.append(results);
  function renderList() {
   buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(category === filters[index].id)));
   const needle = query.trim().toLowerCase();
   const shown = menu.products.filter(
    (p) =>
    (!category || p.category_id === category) &&
    (!needle || `${p.name} ${p.description || ''}`.toLowerCase().includes(needle)),
   );
   const out = [];
   const order = [...menu.categories.map((c) => c.id), null];
   for (const id of order) {
    const items = shown.filter((p) => (p.category_id && names.has(p.category_id) ? p.category_id : null) === id);
    if (!items.length) continue;
    out.push(h('section', { class: 'category' },
    h('h2', { class: 'cat' }, id ? label(names.get(id)) : t('other')),
    h('div', { class: 'category-items' }, items.map(productCard))));
   }
   results.textContent = out.length ? '' : t('noResults');
   list.replaceChildren(...(out.length ? out : [h('p', { class: 'notice' }, t('noResults'))]));
  }
  renderList();
  app.replaceChildren(root);
  root.append(cartBar(), navDock('menu'));
  refreshCart();
 }
 function priceOf(product) {
  const live = product.variants.filter((v) => v.available);
  if (!live.length) return money(product.price);
  const lowest = Math.min(...live.map((v) => v.price));
  return live.length > 1 ? t('from', { price: money(lowest) }) : money(lowest);
 }
 function mediaMeta(p) {
  const byId = { 'prod-express-meal': ['item-paneer-bowl.webp', 'rose'], 'prod-express-snack': ['item-snack-club.webp', 'snack'], 'prod-express-tea': ['item-masala-chai.webp', 'amber'], 'prod-express-coffee': ['item-oat-cappuccino.webp', 'matcha'] }[p.id];
  const y = `${p.name} ${p.description || ''}`.toLowerCase();
  const pick = byId || (/matcha/.test(y) ? ['item-iced-matcha.webp', 'sage'] : /cold\s*brew|iced/.test(y) ? ['item-cold-brew.webp', 'blue'] : /croissant|pastry/.test(y) ? ['item-croissant.webp', 'lilac'] : /cheesecake|cake|berry/.test(y) ? ['item-cheesecake.webp', 'berry'] : /cappuccino|espresso|latte|coffee/.test(y) ? ['item-oat-cappuccino.webp', 'matcha'] : /chai|tea/.test(y) ? ['item-masala-chai.webp', 'amber'] : /paneer|bowl|meal|rice/.test(y) ? ['item-paneer-bowl.webp', 'rose'] : /snack|club|sandwich|fries/.test(y) ? ['item-snack-club.webp', 'snack'] : null);
  const st = ['matcha', 'blue', 'gold', 'rose', 'sage', 'lilac'];
  return { stage: pick ? pick[1] : st[Math.abs(String(p.id).charCodeAt(0) || 0) % 6], src: p.has_image ? `/api/v1/images/${encodeURIComponent(p.id)}?v=${p.image_version}` : pick ? `/assets/${pick[0]}` : null };
 }
 function productCard(product) {
  const usable = product.available && (!product.variants.length || product.variants.some((v) => v.available));
  const meta = mediaMeta(product);
  return h(
   'button',
   {
    type: 'button',
    class: 'item',
    'data-usable': usable ? '1' : '0',
    'data-stage': meta.stage,
    disabled: !usable || locked(),
    onclick: () => {
    if (usable && !locked()) productDialog(product);
    },
   },
   productMedia(product, 'item-media'),
   h(
    'span',
    { class: 'body' },
    h('span', { class: 'name' }, product.name),
    product.description && h('span', { class: 'desc' }, product.description),
    h('span', { class: 'item-tags' }, [...product.dietary_tags, ...product.tags].slice(0, 4).map((x) => h('span', { class: 'tag' }, x))),
    h('span', { class: 'price' }, usable ? priceOf(product) : t('soldOut')),
   ),
   usable && h('span', { class: 'item-add', 'aria-hidden': 'true' }, orderable() ? '+' : '›'),
  );
 }
 function productMedia(product, className) {
  const art = h('span', { class: 'item-art' }, Array.from(product.name.trim())[0]?.toLocaleUpperCase(language));
  const meta = mediaMeta(product);
  const photo = meta.src && h('img', {
   src: meta.src,
   alt: '',
   loading: 'eager',
   onerror: (event) => event.target.remove(),
  });
  return h('span', { class: className, 'aria-hidden': 'true', 'data-stage': meta.stage }, art, photo);
 }
 function cartBar() {
  return h(
   'div',
   { class: 'bar', id: 'cartbar' },
   h(
    'button',
    { type: 'button', class: 'btn primary', onclick: cartDialog },
    h('span', { class: 'bag', 'aria-hidden': 'true' }),
    h('span', { class: 'bar-copy' }),
    h('span', { class: 'bar-price' }),
   ),
  );
 }
 function refreshMenuLocks() {
  if (!app.querySelectorAll) return;
  for (const button of app.querySelectorAll('.item')) {
   const usable = button.getAttribute('data-usable') === '1';
   setDisabled(button, !usable || locked());
  }
 }
 function unlockCart(body) {
  cart.uncertain = false;
  cart.ref = '';
  saveCart();
  refreshMenuLocks();
  if (!quote || quote.error) scheduleQuote();
  else fillCart(body);
 }
 function refreshCart() {
  const bar = document.getElementById('cartbar');
  if (bar) {
   const quantity = count();
   setHidden(bar, !quantity || !table || (!orderable() && !locked()));
   bar.querySelector('.bar-copy').textContent = quantity ? t('viewOrder', { count: quantity }) : '';
   const price = bar.querySelector('.bar-price');
   setHidden(price, quote?.total === undefined);
   bar.querySelector('.bar-price').textContent = quote?.total === undefined ? '' : money(quote.total);
  }
  const dockBadge = document.getElementById('dock-badge');
  if (dockBadge) {
   const q = count();
   setHidden(dockBadge, !q);
   dockBadge.textContent = q ? String(q) : '';
  }
  const open = document.getElementById('cartdlg');
  if (open) fillCart(open.querySelector('.dlg'));
 }
 function dialog(id, build) {
  document.getElementById(id)?.remove();
  const body = h('div', { class: 'dlg' });
  const node = h('dialog', { id, 'aria-labelledby': `${id}-title` }, body);
  node.addEventListener('close', () => node.remove());
  node.addEventListener('cancel', (ev) => { ev.preventDefault?.(); closeDlg(node); });
  document.body.append(node);
  build(body, node);
  node.showModal();
  return node;
 }
 function sheetHeading(id, title, node, context) {
  return h('div', { class: 'sheet-heading' },
   h('div', {}, h('h2', { id }, title), context && h('p', { class: 'sub' }, context)),
   h('button', { class: 'close', type: 'button', 'aria-label': t('close'), onclick: () => closeDlg(node) }, '×'));
 }
 function productDialog(product) {
  const meta = mediaMeta(product);
  const wm = product.name.toUpperCase();
  const poster = (node) => h('div', { class: 'product-poster', 'data-stage': meta.stage },
   h('button', { class: 'product-close', type: 'button', 'aria-label': t('close'), onclick: () => closeDlg(node) }, '×'),
   h('div', { class: 'poster-watermark', 'aria-hidden': 'true' }, h('span', {}, wm), h('span', {}, wm), h('span', {}, wm)),
   productMedia(product, 'product-hero'));
  const bento = h('div', { class: 'bento-stats' },
   h('div', { class: 'bento-card' }, h('strong', {}, priceOf(product)), h('span', {}, product.variants.length ? `${product.variants.length} ${t('size')}` : t('menu'))),
   h('div', { class: 'bento-card' }, h('strong', {}, product.available ? 'Fresh' : t('soldOut')), h('span', {}, menu.store.name)));
  const headBlock = h('div', { class: 'product-head' },
   h('div', {}, h('span', { class: 'product-kicker' }, menu.store.name), h('h2', { id: 'productdlg-title' }, product.name)),
   h('span', { class: 'product-price' }, priceOf(product)));
  const description = product.description && h('p', { class: 'description' }, product.description);
  const details = [...product.dietary_tags, ...product.tags].map((label) => h('span', { class: 'tag' }, label));
  if (!orderable()) {
   const message = table?.closed ? errorKey(table.closed)
    : menu.store.ordering.mode === 'menu_only' ? 'err.menu_only' : 'scanToOrder';
   dialog('productdlg', (body, node) => put(body,
    poster(node),
    h('div', { class: 'product-body' },
    headBlock, bento, description,
    details.length > 0 && h('div', { class: 'item-tags' }, details),
    h('p', { class: 'notice' }, t(message))),
   ));
   return;
  }
  const allGroups = groups();
  const available = product.variants.filter((v) => v.available);
  let variantId = available.length === 1 ? available[0].id : product.variants.length ? '' : null;
  let quantity = 1;
  const picked = new Map();
  let note = '';
  dialog('productdlg', (body, node) => {
   const activeGroups = [];
   const addonSteppers = [];
   const sections = [];
   let variantTrack = null;
   if (product.variants.length) {
    variantTrack = h('div', { class: 'pill-track' },
    h('span', { class: 'sliding-thumb', 'aria-hidden': 'true' }),
    product.variants.map((v) =>
    h('label', { class: 'pill-opt' },
    h('input', {
    type: 'radio',
    name: 'variant',
    checked: variantId === v.id ? true : null,
    disabled: v.available ? null : true,
    onchange: () => {
    variantId = v.id;
    sync();
    syncThumb(variantTrack);
    },
    }),
    h('span', {}, v.name),
    h('small', {}, v.available ? money(v.price) : t('soldOut')))));
    sections.push(h('fieldset', {}, h('legend', {}, t('size'), ' ', h('small', {}, t('required'))), variantTrack));
   }
   for (const id of product.addon_group_ids) {
    const group = allGroups.get(id);
    if (!group || !group.addons.length) continue;
    const min = group.required ? Math.max(1, group.min_selection) : group.min_selection;
    const max = group.max_selection;
    activeGroups.push({ group, min, max });
    const single = max === 1 && !group.allow_multiple_quantities;
    sections.push(
    h(
    'fieldset',
    {},
    h(
    'legend',
    {},
    group.name,
    ' ',
    h('small', {}, min > 0 ? t('required') : t('optional'), max ? ` · ${t('upTo', { count: max })}` : ''),
    ),
    group.addons.map((addon) => {
    if (group.allow_multiple_quantities) {
    const qtyOut = h('output', { 'aria-live': 'polite' }, '0');
    const lessBtn = h('button', {
    type: 'button',
    'aria-label': `${t('less')} ${addon.name}`,
    onclick: () => {
    const current = picked.get(addon.id) || 0;
    if (current <= 1) picked.delete(addon.id);
    else picked.set(addon.id, current - 1);
    sync();
    },
    }, '−');
    const moreBtn = h('button', {
    type: 'button',
    'aria-label': `${t('more')} ${addon.name}`,
    onclick: () => {
    const current = picked.get(addon.id) || 0;
    const chosen = group.addons.reduce((sum, a) => sum + (picked.get(a.id) || 0), 0);
    if (current >= 99 || (max !== null && chosen >= max)) return;
    if (addon.max_quantity != null && current >= addon.max_quantity) return;
    picked.set(addon.id, current + 1);
    sync();
    },
    }, '+');
    addonSteppers.push({ group, addon, max, qtyOut, lessBtn, moreBtn });
    return h(
    'div',
    { class: 'opt' },
    h('span', { class: 'grow' }, addon.name, addon.available ? '' : ` — ${t('soldOut')}`),
    addon.price ? h('span', {}, `+${money(addon.price)}`) : null,
    h('span', { class: 'stepper' }, lessBtn, qtyOut, moreBtn),
    );
    }
    return h(
    'label',
    { class: 'opt' },
    h('input', {
    type: single ? 'radio' : 'checkbox',
    name: single ? `g-${group.id}` : null,
    checked: picked.get(addon.id) ? true : null,
    disabled: addon.available ? null : true,
    onchange: (event) => {
    if (single) for (const other of group.addons) picked.delete(other.id);
    if (event.target.checked) picked.set(addon.id, 1);
    else picked.delete(addon.id);
    sync();
    },
    }),
    h('span', { class: 'grow' }, addon.name, addon.available ? '' : ` — ${t('soldOut')}`),
    addon.price ? h('span', {}, `+${money(addon.price)}`) : null,
    );
    }),
    ),
    );
   }
   const qtyOut = h('output', { 'aria-live': 'polite' }, quantity);
   const qtyLess = h('button', {
    type: 'button',
    'aria-label': t('less'),
    onclick: () => {
    quantity = Math.max(1, quantity - 1);
    sync();
    },
   }, '−');
   const qtyMore = h('button', {
    type: 'button',
    'aria-label': t('more'),
    onclick: () => {
    quantity = Math.min(99, quantity + 1);
    sync();
    },
   }, '+');
   const problemNotice = h('p', { class: 'notice warn', hidden: true, role: 'status' });
   const addBtn = h('button', {
    type: 'button',
    class: 'btn primary',
    onclick: () => {
    if (locked() || !orderable()) return;
    cart.lines.push({
    product_id: product.id,
    variant_id: variantId || null,
    quantity,
    note: note.trim(),
    addons: [...picked].filter(([, amount]) => amount > 0).map(([id, amount]) => ({ id, quantity: amount })),
    });
    cart.ref = '';
    saveCart();
    closeDlg(node);
    scheduleQuote();
    flyToBag(addBtn);
    bumpBadge();
    toast(`${quantity}× ${product.name}`);
    },
   }, t('addToOrder'));
   put(
    body,
    poster(node),
    h('div', { class: 'product-body' },
    headBlock,
    bento,
    description,
    details.length > 0 && h('div', { class: 'item-tags' }, details),
    ...sections,
    h('label', { class: 'field' }, h('span', {}, t('instructions')), h('textarea', {
    rows: 2,
    maxlength: 500,
    placeholder: t('instructionsHint'),
    value: note,
    oninput: (event) => {
    note = event.target.value;
    },
    })),
    h('div', { class: 'sheet-footer' },
    problemNotice,
    h('div', { class: 'sheet-actions' },
    h('div', { class: 'stepper', role: 'group', 'aria-label': t('quantity') }, qtyLess, qtyOut, qtyMore),
    addBtn))),
   );
   window.requestAnimationFrame?.(() => syncThumb(variantTrack));
   const sync = () => {
    const problems = [];
    if (variantId === '') problems.push(t('chooseSize'));
    const groupCounts = new Map();
    for (const { group, min, max } of activeGroups) {
    const chosen = group.addons.reduce((sum, a) => sum + (picked.get(a.id) || 0), 0);
    groupCounts.set(group.id, chosen);
    if (chosen < min) problems.push(t('chooseAtLeast', { count: min, name: group.name }));
    if (max !== null && chosen > max) problems.push(t('chooseAtMost', { count: max, name: group.name }));
    }
    for (const item of addonSteppers) {
    const qty = picked.get(item.addon.id) || 0;
    const chosen = groupCounts.get(item.group.id) || 0;
    item.qtyOut.textContent = String(qty);
    setDisabled(item.lessBtn, !item.addon.available || qty <= 0);
    const atAddonCap = item.addon.max_quantity != null && qty >= item.addon.max_quantity;
    const atGroupCap = item.max !== null && chosen >= item.max;
    setDisabled(item.moreBtn, !item.addon.available || qty >= 99 || atGroupCap || atAddonCap);
    if (atAddonCap) item.moreBtn.setAttribute('title', t('addonMaximum', { count: item.addon.max_quantity }));
    else if (atGroupCap) item.moreBtn.setAttribute('title', t('groupMaximum'));
    else item.moreBtn.removeAttribute('title');
    }
    qtyOut.textContent = String(quantity);
    setDisabled(qtyLess, quantity <= 1);
    setDisabled(qtyMore, quantity >= 99);
    problemNotice.textContent = problems[0] || '';
    setHidden(problemNotice, problems.length === 0);
    setDisabled(addBtn, problems.length > 0 || locked());
   };
   sync();
  });
 }
 function cartDialog() {
  dialog('cartdlg', (body, node) => {
   const asks = table || {};
   const linesBox = h('div', { id: 'cartlines' });
   const totalsBox = h('div', { id: 'carttotals' });
   const submitBtn = h('button', {
    type: 'button',
    id: 'cartsubmit',
    class: 'btn primary',
    onclick: () => submit(body),
   }, t('placeOrder'));
   const onField = (key) => (event) => {
    if (locked()) {
    event.target.value = cart[key];
    return;
    }
    cart[key] = event.target.value;
    cart.ref = '';
    saveCart();
    clearError();
   };
   put(
    body,
    sheetHeading('cartdlg-title', t('yourOrder'), node, tableLabel()),
    linesBox,
    (asks.ask_name || asks.name_required) && h('label', { class: 'field' }, h('span', {}, t('name'), asks.name_required ? '' : ` (${t('optional')})`), h('input', { name: 'name', maxlength: 80, autocomplete: 'name', value: cart.name, required: asks.name_required ? true : null, oninput: onField('name') })),
    (asks.ask_phone || asks.phone_required) && h('label', { class: 'field' }, h('span', {}, t('phone'), asks.phone_required ? '' : ` (${t('optional')})`), h('input', { name: 'phone', type: 'tel', maxlength: 30, autocomplete: 'tel', value: cart.phone, required: asks.phone_required ? true : null, oninput: onField('phone') })),
    h('label', { class: 'field' }, h('span', {}, t('orderNote')), h('textarea', { name: 'note', rows: 2, maxlength: 500, value: cart.note, oninput: onField('note') })),
    paymentChoice(onField),
    h('p', { class: 'cart-promo-note' }, 'Have a venue offer code (FIRST40, COMBO25, SIP30, SWEET50)? Mention it to staff when settling your table bill.'),
    h('p', { class: 'sub' }, asks.pay_note || t('payLater')),
    h('div', { class: 'sheet-footer cart-footer' },
    h('p', { class: 'notice error', id: 'carterr', hidden: true, role: 'alert' }),
    totalsBox,
    submitBtn),
   );
   fillCart(body);
  });
 }
 function fillCart(body) {
  const linesBox = body.querySelector('#cartlines');
  const totalsBox = body.querySelector('#carttotals');
  const submitBtn = body.querySelector('#cartsubmit');
  if (!linesBox || !totalsBox || !submitBtn) return;
  const sending = body.dataset.sending === '1';
  const editsLocked = sending || locked();
  const lines = cart.lines.map((line, index) => {
   const priced = quote && quote.lines ? quote.lines[index] : null;
   return h(
    'div',
    { class: 'row' },
    h('div', {}, h('div', {}, `${line.quantity} × ${lineTitle(line)}`), h('div', { class: 'sub' }, [lineAddons(line), line.note].filter(Boolean).join(' · '))),
    h(
    'div',
    { class: 'line-actions' },
    priced ? money(priced.line_total) : '…',
    ' ',
    h('button', {
    type: 'button',
    class: 'close',
    'aria-label': t('remove'),
    disabled: editsLocked ? true : null,
    onclick: () => {
    if (locked()) return;
    cart.lines.splice(index, 1);
    cart.ref = '';
    saveCart();
    clearError();
    if (!cart.lines.length) document.getElementById('cartdlg')?.close();
    scheduleQuote();
    },
    }, '✕'),
    ),
   );
  });
  const totals = quote && quote.total !== undefined
   ? h('div', { class: 'totals' },
    h('div', {}, h('span', {}, t('subtotal')), h('span', {}, money(quote.subtotal))),
    quote.tax ? h('div', {}, h('span', {}, t('tax')), h('span', {}, money(quote.tax))) : null,
    h('div', { class: 'grand' }, h('span', {}, t('total')), h('span', {}, money(quote.total))),
    )
   : h('p', { class: 'sub' }, quote && quote.error ? quote.error : t('pricing'));
  put(linesBox, ...lines);
  put(totalsBox, totals);
  for (const fieldName of ['name', 'phone', 'note']) {
   const input = body.querySelector(`[name=${fieldName}]`);
   if (input) setDisabled(input, editsLocked);
  }
  setDisabled(
   submitBtn,
   sending || !cart.lines.length || (!locked() && (!orderable() || !quote || quote.error)),
  );
  submitBtn.textContent = sending ? t('sending') : t('placeOrder');
 }
 async function submit(body) {
  clearError();
  if (!locked()) {
   const field = (name) => body.querySelector(`[name=${name}]`)?.value.trim() ?? '';
   const nextName = field('name');
   const nextPhone = field('phone');
   const nextNote = field('note');
   if (nextName !== cart.name || nextPhone !== cart.phone || nextNote !== cart.note) {
    cart.ref = '';
   }
   cart.name = nextName;
   cart.phone = nextPhone;
   cart.note = nextNote;
  }
  if (!locked() && ((table.name_required && !cart.name) || (table.phone_required && !cart.phone))) {
   return showError(t('err.contact'));
  }
  if (!cart.ref) cart.ref = newRef();
  saveCart();
  body.dataset.sending = '1';
  fillCart(body);
  const chosen = offeredPayment(cart.payment);
  const manualId = chosen.startsWith('manual:') ? chosen.slice('manual:'.length) : null;
  const result = await call('POST', '/api/v1/orders', {
   token,
   client_ref: cart.ref,
   items: itemsPayload(),
   customer: { name: cart.name || null, phone: cart.phone || null },
   note: cart.note || null,
   payment_intent: manualId ? 'pay_now' : chosen,
   ...(manualId ? { manual_method_id: manualId } : {}),
  });
  body.dataset.sending = '0';
  if (!result.ok) {
   const code = result.data && result.data.error && result.data.error.code;
   const definitive =
    (result.status >= 400 && result.status < 500) ||
    (result.status === 503 && code === 'pos_offline');
   const unrecoverable =
    result.status === 400 ||
    (result.status === 409 &&
    [
    'client_ref_conflict',
    'product_unavailable',
    'addon_unavailable',
    'table_unavailable',
    ].includes(code));
   if (cart.uncertain && unrecoverable) {
    unlockCart(body);
   } else {
    if (definitive && !cart.uncertain) {
    cart.ref = '';
    saveCart();
    } else if (!definitive) {
    cart.uncertain = true;
    saveCart();
    refreshMenuLocks();
    }
    fillCart(body);
   }
   return showError(errorText(result));
  }
  const placed = result.data.order_token;
  lastOrder = placed;
  celebrate = true;
  setSession('flo:table', token);
  setSession('flo:last_order', placed);
  cancelQuote();
  cart = { ref: '', uncertain: false, lines: [], note: '', name: cart.name, phone: cart.phone, payment: 'pay_later' };
  saveCart();
  closeDlg(document.getElementById('cartdlg'));
  if (typeof result.data.checkout_url === 'string' && /^https:\/\//.test(result.data.checkout_url)) {
   location.assign(result.data.checkout_url);
   return;
  }
  history.pushState({}, '', `/o/${placed}`);
  withVT(() => route(), 'tab');
 }
 /** The payment choice the store still offers; a stale choice falls back to paying later. */
 function offeredPayment(value) {
  const payments = (menu && menu.store.payments) || {};
  if (value === 'pay_now' && payments.pay_now) return value;
  if (typeof value === 'string' && value.startsWith('manual:')) {
   const id = value.slice('manual:'.length);
   if ((payments.manual_methods || []).some((method) => method.id === id)) return value;
  }
  return 'pay_later';
 }
 function paymentChoice(onField) {
  const payments = (menu && menu.store.payments) || {};
  const methods = payments.manual_methods || [];
  if (!payments.pay_now && methods.length === 0) return null;
  const current = offeredPayment(cart.payment);
  const option = (value, label) =>
   h(
    'label',
    { class: 'opt' },
    h('input', {
    type: 'radio',
    name: 'payment_intent',
    value,
    checked: current === value ? true : null,
    disabled: locked() ? true : null,
    onchange: onField('payment'),
    }),
    h('span', {}, label),
   );
  return h(
   'fieldset',
   {},
   h('legend', {}, t('paymentChoice')),
   option('pay_later', t('payLaterChoice')),
   payments.pay_now && option('pay_now', t('payNow')),
   methods.map((method) => option(`manual:${method.id}`, t('manualChoice', { name: method.name }))),
  );
 }
 function showError(message) {
  const node = document.getElementById('carterr');
  if (!node) return;
  node.textContent = message;
  setHidden(node, false);
 }
 function clearError() {
  const node = document.getElementById('carterr');
  if (!node) return;
  node.textContent = '';
  setHidden(node, true);
 }
 async function trackView(orderToken, seq) {
  clearTimeout(timer);
  const back = getSession('flo:table');
  const view = h('div', { class: 'wrap track-page' });
  put(view, header({ tracking: true }), h('div', { class: 'loading', role: 'status', 'aria-label': t('progress') }));
  app.replaceChildren(view);
  const started = Date.now();
  let notice = '';
  let lastState = '';
  const say = (message) => {
   notice = message;
   const node = view.querySelector('#assistmsg');
   if (node) {
    node.textContent = message;
    setHidden(node, false);
   }
  };
  const trackHeader = () => header({ tracking: true });
  const backLink = () =>
   back &&
   h(
    'div',
    { class: 'actions' },
    h(
    'a',
    {
    class: 'btn',
    href: `/t/${back}`,
    onclick: (event) => {
    event.preventDefault();
    history.pushState({}, '', `/t/${back}`);
    route();
    },
    },
    t('orderMore'),
    ),
   );
  const draw = (state) => {
   document.title = menu ? menu.store.name : t('menu');
   const reached = Math.max(0, STEPS.indexOf(state.status));
   const failed = ['rejected', 'expired', 'cancelled'].includes(state.status);
   const ordering = menu ? menu.store.ordering : {};
   put(
    view,
    trackHeader(),
    state.display_number && h('p', { class: 'order-id' }, t('orderNumber'), h('strong', {}, state.order_number || state.display_number)),
    failed
    ? h('p', { class: 'notice error', role: 'status' }, t(`status.${state.status}`), state.reason ? ` — ${t(`reason.${state.reason}`)}` : '')
    : h('ol', { class: 'steps', 'aria-label': t('progress') }, STEPS.map((step, index) =>
    h('li', { class: index < reached ? 'done' : index === reached ? 'now' : '', 'aria-current': index === reached ? 'step' : null }, t(`status.${step}`)))),
    !state.connected && !ENDED.includes(state.status) && h('p', { class: 'notice' }, t('trackingOffline')),
    state.can_assist && (ordering.call_waiter || ordering.request_bill) && h('div', { class: 'actions' },
    ordering.call_waiter && h('button', { type: 'button', class: 'btn', onclick: () => assist(orderToken, 'call_waiter', say) }, t('callWaiter')),
    ordering.request_bill && h('button', { type: 'button', class: 'btn', onclick: () => assist(orderToken, 'request_bill', say) }, t('requestBill'))),
    h('p', { class: 'notice', id: 'assistmsg', hidden: !notice, role: 'status' }, notice),
    state.manual_payment && ['received', 'accepted'].includes(state.status) && manualPanel(orderToken, state.manual_payment, draw, state),
    backLink(),
   );
   if (celebrate) { celebrate = false; burstConfetti(); }
  };
  const poll = async () => {
   if (seq !== routeSeq) return;
   const result = await call('GET', `/api/v1/orders/${orderToken}`);
   if (seq !== routeSeq) return;
   if (!result.ok && result.status === 404) {
    put(view, trackHeader(), h('p', { class: 'notice error' }, t('err.order')), backLink());
    return;
   }
   if (result.ok) {
    const next = JSON.stringify(result.data);
    if (next !== lastState) draw(result.data);
    lastState = next;
   } else if (!lastState) {
    put(view, trackHeader(), h('p', { class: 'notice error', role: 'alert' }, errorText(result)), backLink());
   }
   if (result.ok && ENDED.includes(result.data.status)) return;
   if (seq !== routeSeq) return;
   const age = Date.now() - started;
   timer = setTimeout(poll, age < 120_000 ? 4000 : 15_000);
  };
  await poll();
 }
 function manualPanel(orderToken, payment, redraw, state) {
  const reference = h('input', { name: 'reference', maxlength: 64, autocomplete: 'off', required: true, 'aria-label': t('manualReference') });
  const message = h('p', { class: 'notice', role: 'status', hidden: !payment.claimed_reference },
   payment.claimed_reference ? t('manualSent', { reference: payment.claimed_reference }) : '');
  const send = async () => {
   const result = await call('POST', `/api/v1/orders/${orderToken}/payment`, { reference: reference.value.trim() });
   message.hidden = false;
   message.className = result.ok ? 'notice' : 'notice error';
   message.textContent = result.ok ? t('manualSent', { reference: result.data.reference }) : errorText(result);
   if (result.ok) redraw({ ...state, manual_payment: { ...payment, claimed_reference: result.data.reference } });
  };
  const qr = payment.qr_svg_base64 && /^[A-Za-z0-9+/=]+$/.test(payment.qr_svg_base64)
   ? h('img', { class: 'qr', alt: t('manualQrAlt'), width: 220, height: 220, src: `data:image/svg+xml;base64,${payment.qr_svg_base64}` })
   : null;
  const link = typeof payment.payment_url === 'string' && payment.payment_url.startsWith('https://')
   ? h('a', { class: 'btn', href: payment.payment_url, target: '_blank', rel: 'noopener noreferrer' }, t('manualOpenLink'))
   : null;
  return h('section', { class: 'notice' },
   h('h2', {}, t('manualTitle', { amount: money(Number(payment.amount)) })),
   h('p', {}, h('strong', {}, payment.name)),
   payment.instructions && h('p', { class: 'pre' }, payment.instructions),
   qr, link,
   h('p', { class: 'sub' }, t('manualHint')),
   !payment.claimed_reference && h('label', { class: 'field' }, h('span', {}, t('manualReference')), reference),
   !payment.claimed_reference && h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: send }, t('manualSend'))),
   message);
 }
 async function assist(orderToken, kind, say) {
  const result = await call('POST', `/api/v1/orders/${orderToken}/assist`, { kind });
  say(result.ok ? t('assistSent') : errorText(result));
 }
 async function tableAssist(kind, say) {
  const result = await call('POST', '/api/v1/assist', { token, kind });
  say(result.ok ? t('assistSent') : errorText(result));
 }
 function mountOnboarding() {
  if (obDone || !window.matchMedia || !window.requestAnimationFrame || !document.body?.classList) return;
  if (!/[?&]intro=1(?:&|$)/.test(location.search || '') && getSession('flo:ob') === '1') { obDone = true; return; }
  obDone = true;
  const where = tableLabel() || menu.store.name || t('menu'), AH = { 'aria-hidden': 'true' };
  const br = (s) => s.split('\n').flatMap((ln, k) => (k ? [h('br'), ln] : [ln]));
  const sp = (c, t) => h('span', { class: c, ...AH }, t);
  const slides = [
   { wm: 'POUR', k: where, t: 'YOUR TABLE\nIS POURED', d: 'QR scanned and seated. Browse, customize & send rounds straight to the bar.', img: 'hero-amber-pour.webp', peek: 'Iced Pour · Freshly Brewed', st: 'FRESH\nROAST' },
   { wm: 'DEALS', k: 'Crafted & deals', t: 'SIP SMART\nSAVE MORE', d: 'Pick size, milk & add-ons. Tear-off dine-in offers made for your table.', img: 'item-oat-cappuccino.webp', tk: [['FIRST40', '₹40 OFF'], ['COMBO25', '25% OFF']], sm: 1 },
   { wm: 'SERVED', k: 'Bar to table', t: 'FRESH FROM\nOUR KITCHEN', d: 'Follow every pour live, call a waiter, or ask for your bill in one tap.', img: 'item-paneer-bowl.webp', ch: 1, sm: 1 },
  ];
  let idx = 0;
  const dots = slides.map((_, i) => h('button', { type: 'button', class: i ? 'ob-dot' : 'ob-dot on', 'aria-label': `Slide ${i + 1}`, onclick: () => goSlide(i) }));
  const count = sp('ob-counter', '01 / 03');
  const cta = h('button', { type: 'button', class: 'ob-cta', onclick: () => (idx < 2 ? goSlide(idx + 1) : finish()) }, h('span', {}, 'Next →'));
  const els = slides.map((s, i) => h('section', { class: 'ob-slide', 'data-s': String(i), 'data-in': i ? '0' : '1' },
   sp('ob-wm', s.wm),
   h('div', { class: 'ob-stage' },
    sp('ob-glow'), sp('ob-bean b1'), sp('ob-bean b2'),
    s.sm && h('div', { class: 'ob-steam', ...AH }, h('i'), h('i'), h('i')),
    h('div', { class: 'ob-hero-wrap' }, h('img', { class: 'ob-img', src: `/assets/${s.img}`, alt: '' })),
    s.st && h('span', { class: 'ob-stamp', ...AH }, ...br(s.st)),
    s.peek && h('div', { class: 'ob-peek' }, sp('ob-peek-dot'), s.peek),
    s.tk && s.tk.map(([c, o], k) => h('div', { class: `ob-ticket t${k + 1}` }, h('b', {}, c), h('span', {}, o))),
    s.ch && h('div', { class: 'ob-chit' },
     h('div', { class: 'ob-chit-hd' }, h('b', {}, '#014'), h('span', {}, where)),
     h('div', { class: 'ob-chit-rail' }, h('i', { class: 'ob-chit-wire' }), h('span', { class: 'on' }, 'Sent'), h('span', { class: 'on cur' }, 'Brewing'), h('span', {}, 'Table')))),
   h('div', { class: 'ob-copy' }, h('span', { class: 'ob-kicker' }, s.k), h('h2', { class: 'ob-title' }, ...br(s.t)), h('p', { class: 'ob-desc' }, s.d))));
  const track = h('div', { class: 'ob-track', role: 'region', 'aria-label': 'Welcome highlights', onscroll: () => {
   const w = track.clientWidth; if (!w) return;
   layer.style?.setProperty('--sp', String(Math.max(0, Math.min(1, track.scrollLeft / (w * 2)))));
   const n = Math.max(0, Math.min(2, Math.round(track.scrollLeft / w)));
   if (n !== idx) { idx = n; sync(); }
  } }, els);
  const sync = () => {
   dots.forEach((d, i) => d.classList.toggle('on', i === idx));
   els.forEach((el, i) => { el.dataset.in = i === idx ? '1' : '0'; });
   count.textContent = `0${idx + 1} / 03`;
   cta.classList.toggle('is-final', idx === 2);
   cta.firstChild.textContent = idx === 2 ? 'Start Ordering →' : 'Next →';
  };
  const goSlide = (n) => {
   idx = n; sync();
   track.scrollTo?.({ left: n * (track.clientWidth || 0), behavior: reduced() ? 'auto' : 'smooth' });
  };
  const layer = h('div', { class: 'ytc-onboard', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Welcome' },
   h('div', { class: 'ob-frame' },
    h('div', { class: 'ob-progress', ...AH }, h('i')),
    h('div', { class: 'ob-top' }, h('span', { class: 'ob-table-chip' }, where), h('button', { type: 'button', class: 'ob-skip', onclick: () => finish() }, 'Skip')),
    track,
    h('div', { class: 'ob-dock' }, h('div', { class: 'ob-meta' }, h('div', { class: 'ob-dots' }, dots[0], sp('ob-dot-star'), dots[1], dots[2]), count), cta)));
  const finish = () => {
   setSession('flo:ob', '1');
   document.removeEventListener?.('keydown', onKey);
   layer.classList.add('is-leaving');
   setTimeout(() => { layer.remove(); document.body.classList.remove('ob-lock'); }, reduced() ? 140 : 680);
  };
  const onKey = (e) => {
   if (e.key === 'Escape') finish();
   else if (e.key === 'ArrowRight' && idx < 2) goSlide(idx + 1);
   else if (e.key === 'ArrowLeft' && idx > 0) goSlide(idx - 1);
  };
  document.body.classList.add('ob-lock');
  document.body.append(layer);
  document.addEventListener?.('keydown', onKey);
  let cDone = false;
  const peel = () => {
   if (cDone) return; cDone = true;
   curtain.classList.add('is-done');
   setTimeout(() => curtain.remove(), reduced() ? 160 : 900);
  };
  const curtain = h('div', { class: 'ytc-curtain', 'aria-label': 'Opening', onclick: peel },
   sp('curtain-wave'),
   h('div', { class: 'curtain-cup-stage', ...AH },
    sp('curtain-seal'), sp('curtain-stream'),
    h('div', { class: 'curtain-steam' }, h('i'), h('i'), h('i')),
    h('div', { class: 'curtain-cup' }, h('div', { class: 'curtain-bowl' }, sp('curtain-crema'), sp('curtain-sheen')), sp('curtain-handle')),
    sp('curtain-saucer')),
   h('div', { class: 'curtain-title-mask' }, h('h1', { class: 'curtain-title' }, menu.store.name || 'YTC CAFE')),
   sp('curtain-tagline', 'Roasted · Poured · Table Side'),
   h('span', { class: 'curtain-sub' }, where),
   h('span', { class: 'curtain-skip' }, 'Tap to skip'));
  document.body.append(curtain);
  setTimeout(peel, reduced() ? 180 : 1950);
 }
 async function route() {
  const seq = ++routeSeq;
  clearTimeout(timer);
  cancelQuote();
  const path = location.pathname;
  const tracking = /^\/o\/([A-Za-z0-9_-]{22})$/.exec(path);
  const code = /^\/t\/([A-Za-z0-9_-]{22})$/.exec(path);
  token = code ? code[1] : '';
  if (!menu) {
   const result = await call('GET', '/api/v1/menu');
   if (seq !== routeSeq) return;
   if (!result.ok) {
    await loadStrings(chooseLanguage('en'));
    if (seq !== routeSeq) return;
    app.replaceChildren(h('div', { class: 'wrap' }, h('p', { class: 'notice' }, t('unavailable'))));
    return;
   }
   menu = result.data.menu;
   await loadStrings(chooseLanguage(menu.store.language));
   if (seq !== routeSeq) return;
  }
  if (tracking) return trackView(tracking[1], seq);
  table = null;
  if (token) {
   const result = await call('GET', `/api/v1/table/${token}`);
   if (seq !== routeSeq) return;
   if (!result.ok) {
    app.replaceChildren(h('div', { class: 'wrap' }, header(), h('p', { class: 'notice error' }, errorText(result))));
    return;
   }
   table = result.data;
  }
  cart = read(cartKey(), { ref: '', uncertain: false, lines: [], note: '', name: '', phone: '', payment: 'pay_later' });
  const rawLines = Array.isArray(cart.lines) ? cart.lines : [];
  cart.uncertain = Boolean(cart.uncertain && cart.ref && rawLines.length);
  const known = products();
  cart.lines = cart.uncertain ? rawLines : rawLines.filter((line) => known.has(line.product_id));
  if (activeTab === 'offers') offersView();
  else menuView();
  if (cart.lines.length) scheduleQuote();
  mountOnboarding();
 }
 window.addEventListener('popstate', route);
 void route();
})();
