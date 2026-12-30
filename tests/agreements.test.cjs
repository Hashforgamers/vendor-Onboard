const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(read('app/_console/sections/agreement-lib.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports });
const { applies, keyFor, move, usesOf, withDefaults } = mod.exports;

const body = {
  title: 'T', party_label: 'P', schedules: [], summary: [],
  groups: [{ title: 'Money', fields: [{ key: 'minimum', label: 'Minimum?', type: 'yes_no', default: 'No' }, { key: 'amount', label: 'Amount', type: 'money', when: { field: 'minimum', is: 'Yes' } }] }],
  sections: [{ title: 'Fees', clauses: [{ text: 'Pay {{ amount }}', when: { field: 'amount' } }, { text: 'Until {{end_date}}' }] }],
};

test('a field shows only for the answer it depends on, and a hidden answer does not count', () => {
  assert.equal(applies(body, { minimum: 'No', amount: '5' }, { field: 'amount' }), false);
  assert.equal(applies(body, { minimum: 'Yes', amount: '5' }, { field: 'amount' }), true);
  assert.equal(applies(body, { minimum: 'No' }, { field: 'minimum', not: 'Yes' }), true);
  assert.equal(applies(body, {}, { field: 'minimum', not: 'Yes' }), false);
});
test('new fields get a free, readable code', () => {
  assert.equal(keyFor('GPU type (min)', []), 'gpu_type_min');
  assert.equal(keyFor('PAN', ['pan']), 'pan_2');
  assert.equal(keyFor('End date', []), 'end_date_2');
  assert.equal(keyFor('₹', []), 'field');
});
test('a used field is counted, including through the end date', () => {
  assert.equal(usesOf(body, 'amount'), 1);
  assert.equal(usesOf(body, 'minimum'), 1);
  assert.equal(usesOf(body, 'start_date'), 1);
  assert.equal(usesOf(body, 'other'), 0);
});
test('moving stops at the ends and saved answers beat starting values', () => {
  const list = [1, 2]; move(list, 0, -1); assert.deepEqual(list, [1, 2]); move(list, 0, 1); assert.deepEqual(list, [2, 1]);
  assert.equal(withDefaults(body, {}).minimum, 'No');
  assert.equal(withDefaults(body, { minimum: '' }).minimum, '');
});
test('only an owner or admin can sign for Hash, and the page is in the menu', () => {
  const route = read('app/api/marketplace/[...path]/route.ts');
  assert.match(route, /SIGNERS = \["owner", "admin"\]/);
  assert.match(route, /route === "agreements" && action === "sign_and_send"/);
  assert.match(read('app/_console/shell.tsx'), /id: 'contracts', label: 'Contracts'/);
});
