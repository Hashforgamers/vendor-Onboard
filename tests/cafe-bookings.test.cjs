const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../app/_console/sections/cafe-bookings-lib.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports, Date });
const lib = mod.exports;
const ids = (b) => Array.from(lib.refundChoices(b), (c) => c.id);

test('times read as the cafe wrote them', () => {
  assert.equal(lib.clock('00:05'), '12:05 AM');
  assert.equal(lib.clock('13:30'), '1:30 PM');
  assert.match(lib.whenLabel({ date: '2026-12-24', start_time: '22:00', end_time: '23:00' }), /24 Dec, 10:00 PM to 11:00 PM$/);
  assert.equal(lib.indiaToday(new Date('2026-12-23T19:00:00Z')), '2026-12-24');
});
test('a refund is offered only for money that was paid', () => {
  assert.deepEqual(ids({ refundable: 0, payment: { method: 'pay_at_cafe' } }), ['none']);
  assert.deepEqual(ids({ refundable: 100, payment: { method: 'upi' } }), ['none', 'credit', 'refund']);
  assert.deepEqual(ids({ refundable: 99.5, payment: { method: 'upi' } }), ['none', 'refund']);
  assert.deepEqual(ids({ refundable: 100, payment: { method: 'cafe_wallet' } }), ['none', 'refund']);
});
test('the result says what happened to the money', () => {
  assert.equal(lib.discardText({ discarded_ids: [1], refund_total: 0, pass_hours_restored: 0, refund: 'none' }), '1 booking discarded. The slot is free again.');
  assert.match(lib.discardText({ discarded_ids: [1, 2], refund_total: 200, pass_hours_restored: 2, refund: 'credit' }), /^2 bookings discarded\. The slots are .*₹200 added to the Hash wallet\. 2 pass hours given back\.$/);
});
