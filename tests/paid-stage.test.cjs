const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const dir = path.join(__dirname, '../app/_console/sections');
function load(file, requires = {}) {
  const mod = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(dir, file), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
  { module: mod, exports: mod.exports, require: (name) => requires[name], Intl, Date, URLSearchParams });
  return mod.exports;
}
const leads = load('leads-shared.ts');
const winback = load('winback-shared.ts', { './leads-shared': leads });

test('paid comes right after converted and reactivated', () => {
  assert.match(leads.STAGES.map((s) => s.id).join(), /converted,paid,lost$/);
  assert.match(winback.W_STAGES.map((s) => s.id).join(), /reactivated,paid,not_interested$/);
  assert.equal(leads.isWon('paid') && leads.isClosed('paid') && winback.isBack('paid') && winback.isWClosed('paid'), true);
  assert.equal(leads.OPEN_STAGES.includes('paid') || winback.W_OPEN.includes('paid'), false);
});
test('an amount shows only for a real online payment', () => {
  const paid_at = '2026-12-12T06:00:00Z';
  assert.equal(leads.paidText({ paid_at, paid_amount: 1499, paid_source: 'online' }), 'Paid ₹1,499 on 12 Dec');
  assert.equal(leads.paidText({ paid_at, paid_amount: null, paid_source: 'manual' }), 'Marked paid on 12 Dec');
});
test('usage says whether the cafe is using Hash', () => {
  assert.equal(leads.usageText(null), null);
  assert.equal(leads.usageText({ bookings_7d: 1, last_used_on: '2026-12-20' }).text, 'Using · 1 booking in 7 days');
  assert.equal(leads.usageText({ bookings_7d: 0, last_used_on: '2026-12-08' }).text, 'Not used since 8 Dec');
  assert.equal(leads.usageText({ bookings_7d: 0, last_used_on: null }).tone, 'warn');
});
