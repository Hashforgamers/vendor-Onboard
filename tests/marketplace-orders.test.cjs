const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
function load(file, globals = {}) {
  const js = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require, Date, URL, Headers, AbortSignal, ...globals });
  return mod.exports;
}
const lib = load('app/_console/sections/marketplace-orders-lib.ts');
const terms = load('app/_console/partner-terms.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

test('each role can post only its own marketplace changes', async () => {
  class NextResponse extends Response { static json(body, init) { return new NextResponse(JSON.stringify(body), init); } }
  let role = 'viewer';
  const mod = load('app/api/marketplace/[...path]/route.ts', {
    process: { env: { MEDUSA_BACKEND_URL: 'https://m.test', MEDUSA_INTERNAL_API_KEY: 'k' } }, Response, fetch: async () => new Response('{}', { status: 200 }),
    require: (name) => (name === 'next/server' ? { NextResponse } : name.endsWith('lib/areas') ? load('app/lib/areas.ts') : { SESSION_COOKIE: 's', memberForSession: async () => ({ role, role_label: role, email: 'a@example.test' }) }),
  });
  const post = async (route, body, headers = {}) => {
    const request = new Request(`https://a.test/api/marketplace/${route}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers });
    request.cookies = { get: () => ({ value: '1' }) };
    return (await mod.POST(request, { params: Promise.resolve({ path: [route] }) })).status;
  };
  const allowed = async (who, route, action) => { role = who; return (await post(route, { action })) === 200; };
  for (const [route, action] of [['orders', 'record_manual_refund'], ['orders', 'record_payout'], ['orders', 'payout_failed'], ['orders', 'review_adjustment'], ['partners', 'set_terms'], ['partners', 'view_bank'], ['partners', 'verify_bank']]) {
    assert.deepEqual([await allowed('finance', route, action), await allowed('owner', route, action), await allowed('operations', route, action), await allowed('viewer', route, action)], [true, true, false, false], action);
  }
  for (const [route, action] of [['orders', 'update_delivery'], ['orders', 'request_cancellation'], ['orders', 'complete_cancellation'], ['partners', 'set_status']]) {
    assert.deepEqual([await allowed('finance', route, action), await allowed('operations', route, action), await allowed('viewer', route, action)], [false, true, false], action);
  }
  role = 'owner';
  assert.equal(await post('orders', 'not json'), 400);
  assert.equal(await post('orders', { action: 'record_payout' }, { origin: 'https://evil.test' }), 403);
  assert.equal(await post('nope', {}), 404);
});

test('delivery moves one step at a time, and not while an order is held, unpaid or being canceled', () => {
  const t = { kind: 'product', status: 'ready_to_ship', paid: true, on_hold: false, cancellation: null };
  assert.deepEqual(plain(lib.deliveryChoices(t)), ['ready_to_ship', 'shipped']);
  for (const change of [{ paid: false }, { on_hold: true }, { cancellation: { status: 'requested' } }, { status: 'delivered' }]) assert.equal(lib.deliveryChoices({ ...t, ...change }).length, 0);
  assert.ok(lib.needsCourier('shipped', 'product') && !lib.needsCourier('ready_to_ship', 'product') && !lib.needsCourier('in_progress', 'service'));
});

test('a cancellation goes from asked to courier to canceled, then the refund', () => {
  const at = (stage, status) => lib.cancelStep({ record: { stage }, tracking: { cancellation: status ? { status } : null } });
  assert.deepEqual([at('to_ship'), at('cancellation', 'requested'), at('cancellation', 'review'), at('cancellation', 'not_booked'), at('cancellation', 'courier_requested')], ['request', 'stop_courier', 'check_courier', 'finish', 'finish']);
  assert.deepEqual([at('completed'), at('refund_due', 'closed'), at('canceled', 'closed')], [null, null, null]);
  assert.equal(lib.refundDue({ stage: 'refund_due', captured_paise: 1000, refunded_paise: 400 }), 600);
  assert.equal(lib.refundDue({ stage: 'to_ship', captured_paise: 1000, refunded_paise: 0 }), 0);
});

test('a payout can be recorded only when it is due and nothing holds it', () => {
  const now = Date.parse('2026-12-25T10:00:00Z');
  const s = { status: 'scheduled', amount_paise: '5000', due_at: '2026-12-24T00:00:00Z' }; const account = { hold_reason: null, no_sale_payout: false };
  const payable = (a, b) => lib.payoutState({ ...s, ...a }, { ...account, ...b }, now).payable;
  assert.ok(payable() && payable({ status: 'failed' }));
  assert.ok(!payable({ due_at: '2026-12-26T00:00:00Z' }) && !payable({ status: 'paid' }) && !payable({ amount_paise: 0 }) && !payable({}, { hold_reason: 'Bank account required' }) && !payable({}, { no_sale_payout: true }));
});

test('commission is typed in percent, and a licence warns before it ends', () => {
  assert.deepEqual([terms.toBps('7.5'), terms.toBps('0'), terms.toBps('100')], [750, 0, 10000]);
  for (const bad of ['', '101', '-1', '7.555', 'x']) assert.equal(terms.toBps(bad), null, bad);
  const now = Date.parse('2026-12-25T10:00:00Z');
  assert.deepEqual([terms.licenceState('2026-12-24', now), terms.licenceState('2026-12-25', now), terms.licenceState('2027-03-01', now), terms.licenceState(null, now)], ['expired', 'soon', null, null]);
});

test('the dashboard lists only work that is waiting, and survives a part that did not load', () => {
  const { waitingForHash } = load('app/_console/sections/overview-lib.ts');
  const market = { products_to_review: 0, banks_to_verify: 1, licences_expiring: 0, orders: { cancellation: 2, refund_due: 0, on_hold: 0 }, payouts_ready: { count: 0, amount_minor: 0 } };
  assert.deepEqual(plain(waitingForHash(null, { counts: { hash: { count: 3, amount: 450 } } }, market).map((w) => [w.label, w.count, w.page])),
    [['Booking refunds to send', 3, 'bookings'], ['Order cancellations to handle', 2, 'marketplace-orders'], ['Partner bank accounts to check', 1, 'partner-verification']]);
  assert.equal(waitingForHash({ counts: { submitted: 0 }, prizes_overdue: 0 }, null, null).length, 0);
  // Money and complaints come first, whatever part of Hash they are from.
  assert.deepEqual(plain(waitingForHash({ counts: { submitted: 1 }, prizes_overdue: 2 }, null, null, { documents: { cafes_to_review: 4 }, followups: { overdue: 0 } }).map((w) => [w.page, w.tab, w.count])),
    [['hosts', 'overdue', 2], ['approval', null, 4], ['hosts', 'submitted', 1]]);
});

test('the new pages are in the menu and money buttons need money.write', () => {
  const shell = read('app/_console/shell.tsx');
  for (const [id, file] of [['bookings', 'bookings'], ["'marketplace-orders'", 'marketplace-orders']]) assert.ok(shell.includes(`${id}: dynamic(() => import('./sections/${file}')`), id);
  assert.match(read('app/_console/sections/bookings.tsx'), /can\('money\.write'\) && \(status === 'pending' \|\| r\.reference\)/);
  assert.match(read('app/_console/sections/hosts-checks.tsx'), /<CollegeAccount[^\n]*editable=\{can\('money\.write'\)\}/);
  const drawer = read('app/_console/sections/cafe-drawer.tsx');
  assert.match(drawer, /can\('cafes\.delete'\) \? <button className="danger"[^\n]*Deboard/);
  assert.match(drawer, /The new PIN is/);
});

test('a partner licence opens as a PDF, byte for byte, and cannot be posted to', async () => {
  class NextResponse extends Response { static json(body, init) { return new NextResponse(JSON.stringify(body), init); } }
  const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0xff, 0x00, 0xe2, 0x80]);
  const called = [];
  const mod = load('app/api/marketplace/[...path]/route.ts', {
    process: { env: { MEDUSA_BACKEND_URL: 'https://m.test', MEDUSA_INTERNAL_API_KEY: 'k' } }, Response,
    fetch: async (url) => { called.push(url); return new Response(pdf, { status: 200, headers: { 'content-type': 'application/pdf' } }); },
    require: (name) => (name === 'next/server' ? { NextResponse } : name.endsWith('lib/areas') ? load('app/lib/areas.ts') : { SESSION_COOKIE: 's', memberForSession: async () => ({ role: 'viewer', role_label: 'viewer' }) }),
  });
  const send = (method, path) => {
    const request = new Request(`https://a.test/api/marketplace/${path.join('/')}`, { method, ...(method === 'POST' ? { body: '{}' } : {}) });
    request.cookies = { get: () => ({ value: '1' }) };
    return mod[method](request, { params: Promise.resolve({ path }) });
  };
  const res = await send('GET', ['partners', 'hv_1', 'licence']);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [...pdf]);
  assert.deepEqual(called, ['https://m.test/hash-internal/partners/hv_1/licence']);
  assert.equal((await send('POST', ['partners', 'hv_1', 'licence'])).status, 404);
  assert.equal((await send('GET', ['partners', '../orders', 'licence'])).status, 404);
});

test('partner documents wait for Hash first, then for the partner', () => {
  const papers = (bank, licence) => terms.papersState({ bank_added: bank > 0, bank_verified: bank > 1, licence: licence ? { status: licence } : null });
  assert.deepEqual([papers(2), papers(2, 'approved'), papers(2, 'pending'), papers(1), papers(1, 'rejected'), papers(2, 'rejected'), papers(0), papers(0, 'pending')], ['done', 'done', 'review', 'review', 'review', 'partner', 'partner', 'review']);
  assert.match(read('app/_console/shell.tsx'), /label: 'Marketplace',\s+items: \[[^\]]*id: 'partner-verification'/);
});
