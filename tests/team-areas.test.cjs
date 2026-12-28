const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function load(file, globals = {}) {
  const js = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require, process: { env: {} }, URL, Headers, Response, AbortSignal, ...globals });
  return mod.exports;
}
const areas = load('app/lib/areas.ts');
class NextResponse extends Response { static json(body, init) { return new NextResponse(JSON.stringify(body), init); } }

test('a missing or empty list of areas is told apart: old backends give everything', () => {
  for (const member of [{}, { areas: null }]) assert.equal(areas.covers(member, 'cafes'), true);
  assert.equal(areas.covers({ areas: ['tournaments'] }, 'cafes'), false);
  assert.equal(areas.covers({ areas: [] }, 'cafes'), false);
  assert.equal(areas.covers(null, 'cafes'), false);
});

test('the proxies refuse a vertical that the member does not have', async () => {
  let mine = null; const called = [];
  const globals = {
    process: { env: { MEDUSA_BACKEND_URL: 'https://m.test', MEDUSA_INTERNAL_API_KEY: 'k', SUPER_ADMIN_API_KEY: 'k', ONBOARD_BACKEND_URL: 'https://b.test', WHATSAPP_BACKEND_URL: 'https://b.test' } },
    fetch: async (url) => { called.push(String(url)); return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); },
    require: (n) => (n === 'next/server' ? { NextResponse } : n.endsWith('lib/areas') ? areas : { SESSION_COOKIE: 's', backendBase: () => 'https://b.test', clientIp: () => '', memberForSession: async () => ({ role: 'admin', role_label: 'Admin', email: 'a@x.test', areas: mine }) }),
  };
  const backend = load('app/api/backend/[...path]/route.ts', globals);
  const market = load('app/api/marketplace/[...path]/route.ts', globals);
  const get = async (mod, ...parts) => {
    const request = new Request('https://admin.test/api/x'); request.cookies = { get: () => ({ value: '1' }) };
    const response = await mod.GET(request, { params: Promise.resolve({ path: parts }) });
    return response.status === 403 ? (await response.json()).code : response.status;
  };
  mine = ['tournaments'];
  for (const parts of [['games'], ['products'], ['collaborators']]) assert.equal(await get(backend, ...parts), 'area_forbidden', parts[0]);
  assert.equal(await get(market, 'orders'), 'area_forbidden');
  assert.equal(called.length, 0);
  mine = ['marketplace'];
  assert.equal(await get(backend, 'products'), 200);
  assert.equal(await get(market, 'orders'), 200);
  assert.equal(await get(backend, 'games'), 'area_forbidden');
  mine = null;
  assert.equal(await get(backend, 'games'), 200);
});

test('the menu shows only what the account covers, and an address finds its own entry', () => {
  const stub = new Proxy(function () {}, { get: (_, key) => (key === '__esModule' ? true : stub), apply: () => stub });
  const { navItems, canOpen, entryFor, VERTICALS } = load('app/_console/shell.tsx', {
    require: (n) => (n.endsWith('lib/areas') ? areas : n === 'react' || n === 'react/jsx-runtime' ? require(n) : stub),
  });
  const pages = (member) => [...new Set(navItems.filter((item) => canOpen(member, item)).map((item) => item.vertical))];
  const boss = { permissions: ['team.manage'], areas: null };
  assert.equal(pages(boss).length, VERTICALS.length);
  const shopkeeper = { permissions: ['cafes.write'], areas: ['marketplace'] };
  assert.deepEqual(pages(shopkeeper), ['home', 'marketplace']);
  assert.deepEqual([...navItems.filter((i) => i.vertical === 'home' && canOpen(shopkeeper, i)).map((i) => i.id)], ['overview', 'hash-offers', 'settings']);
  assert.equal(entryFor('hosts', 'overdue').label, 'All tournaments');
  assert.equal(entryFor('hosts', 'submitted').label, 'Tournament hosts');
  assert.equal(entryFor('hosts', null).label, 'Tournament hosts');
  assert.equal(entryFor('streaming', 'rules').label, 'Streaming rules');
  // Each entry is its own address.
  const keys = navItems.map((item) => `${item.id}:${item.tab || ''}`);
  assert.equal(new Set(keys).size, keys.length);
});
