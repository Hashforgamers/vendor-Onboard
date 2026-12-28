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
const lib = load('app/_console/sections/market-lib.ts');
const orders = load('app/_console/sections/marketplace-orders-lib.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

test('every marketplace page is in the Marketplace menu', () => {
  const shell = read('app/_console/shell.tsx');
  const group = shell.slice(shell.indexOf("label: 'Marketplace',"), shell.indexOf("label: 'Hash Live'"));
  for (const id of ['marketplace', 'marketplace-orders', 'products', 'categories', 'offers', 'reviews', 'delivery', 'partners', 'partner-verification', 'marketplace-reports']) assert.ok(group.includes(`id: '${id}'`), id);
});

test('viewers only read, operations manage the shop, and courier money needs finance', async () => {
  class NextResponse extends Response { static json(body, init) { return new NextResponse(JSON.stringify(body), init); } }
  let role = 'viewer'; const called = [];
  const mod = load('app/api/marketplace/[...path]/route.ts', {
    process: { env: { MEDUSA_BACKEND_URL: 'https://m.test', MEDUSA_INTERNAL_API_KEY: 'k' } }, Response, fetch: async (url) => { called.push(url); return new Response('{}', { status: 200 }); },
    require: (name) => (name === 'next/server' ? { NextResponse } : name.endsWith('lib/areas') ? load('app/lib/areas.ts') : { SESSION_COOKIE: 's', memberForSession: async () => ({ role, role_label: role }) }),
  });
  const send = async (method, route, body) => {
    const request = new Request(`https://a.test/api/marketplace/${route}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    request.cookies = { get: () => ({ value: '1' }) };
    return (await mod[method](request, { params: Promise.resolve({ path: [route] }) })).status;
  };
  for (const route of ['categories', 'reviews', 'promotions', 'shipping']) assert.equal(await send('GET', route), 200, route);
  assert.deepEqual(called.at(-1), 'https://m.test/hash-internal/shipping');
  const who = async (route, body) => { const out = []; for (role of ['viewer', 'finance', 'operations', 'owner']) out.push(await send('POST', route, body)); return out; };
  assert.deepEqual(await who('reviews', { id: 'r', revision: 1, status: 'approved' }), [403, 403, 200, 200]);
  assert.deepEqual(await who('categories', { name: 'Mouse' }), [403, 403, 200, 200]);
  assert.deepEqual(await who('promotions', { action: 'state' }), [403, 403, 200, 200]);
  assert.deepEqual(await who('shipping', { action: 'pickup' }), [403, 403, 200, 200]);
  assert.deepEqual(await who('shipping', { action: 'invoice' }), [403, 200, 403, 200]);
  assert.deepEqual(await who('shipping', { action: 'wallet_snapshot' }), [403, 200, 403, 200]);
});

test('a product detail keeps its key, and only fixed choices make variants', () => {
  const draft = { key: '', label: 'Switch Type', type: 'select', choices: 'Red, Blue,, Red ', unit: '', required: true, filterable: true, variant: true };
  assert.deepEqual(plain(lib.toSpec(draft)), { key: 'switch_type', label: 'Switch Type', type: 'select', choices: ['Red', 'Blue'], unit: '', required: true, filterable: true, variant: true });
  assert.equal(lib.toSpec({ ...draft, key: 'switch', label: 'Switches' }).key, 'switch');
  assert.equal(lib.toSpec({ ...draft, label: '2.4GHz range' }).key, 'ghz_range');
  assert.deepEqual([lib.toSpec({ ...draft, type: 'number' }).choices.length, lib.toSpec({ ...draft, type: 'text' }).variant], [0, false]);
  assert.equal(lib.slug(' Energy & Caffeinated Drinks '), 'energy-caffeinated-drinks');
});

test('an offer says what customers get now', () => {
  const now = Date.parse('2026-12-28T10:00:00Z');
  const at = (status, campaign) => lib.offerState({ status, campaign }, now).label;
  assert.deepEqual([at('draft'), at('inactive'), at('active'), at('active', { starts_at: '2026-12-29T00:00:00Z' }), at('active', { ends_at: '2026-12-28T09:00:00Z' }), at('active', { budget: { limit: 5, used: 5 } }), at('active', { budget: { limit: null, used: 5 } })],
    ['Draft', 'Stopped', 'Live', 'Scheduled', 'Ended', 'Used up', 'Live']);
});

test('shipments are sorted into what needs a check, what moves and what waits for its bill', () => {
  const s = (more) => ({ status: 'booked', waybill: '1', carrier_status: 'In Transit', booking_error: null, fee_final: false, ...more });
  const where = (x) => ['problem', 'moving', 'bill'].filter((f) => lib.inFilter(x, f)).join();
  assert.deepEqual([where(s()), where(s({ carrier_status: 'Delivered' })), where(s({ carrier_status: 'Delivered', fee_final: true })), where(s({ status: 'booking', waybill: null }))], ['moving,bill', 'bill', '', 'problem']);
  assert.deepEqual([lib.isShipment(s({ status: 'quoted', waybill: null })), lib.isShipment(s({ status: 'quoted', booking_error: 'No service' }))], [false, true]);
  assert.deepEqual([lib.toPaise('118'), lib.toPaise('₹1,180.50'), lib.toPaise('0'), lib.toPaise('1.234'), lib.toPaise('-5'), lib.toPaise('')], [11800, 118050, 0, null, null, null]);
});

test('an order to ship shows its step, and orders from an older backend still show', () => {
  assert.deepEqual([orders.stageOf('to_ship', 'ready').label, orders.stageOf('to_ship').label, orders.stageOf('completed', null).label], ['Ready to ship', 'To ship', 'Completed']);
  assert.deepEqual([orders.itemSummary([{ title: 'Mouse', quantity: 2 }, { title: 'Mat', quantity: 1 }]), orders.itemSummary([]), orders.itemSummary(undefined)], ['Mouse × 2 and 1 more', '', '']);
});
