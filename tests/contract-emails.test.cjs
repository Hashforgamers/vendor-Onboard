const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../app/_console/email-list.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports });
const { addEmails, sameList } = mod.exports;
const plain = (v) => JSON.parse(JSON.stringify(v));

test('a pasted list adds each email once, lowercased', () => {
  assert.deepEqual(plain(addEmails(['a@x.com'], 'B@x.com, a@x.com; c@x.co.in')), { list: ['a@x.com', 'b@x.com', 'c@x.co.in'], invalid: [] });
});
test('typos are reported and the signatory email is not repeated', () => {
  assert.deepEqual(plain(addEmails([], 'nope owner@x.com ok@x.com', 'Owner@x.com ')), { list: ['ok@x.com'], invalid: ['nope'] });
});
test('order does not count as a change', () => {
  assert.equal(sameList(['a', 'b'], ['b', 'a']), true);
  assert.equal(sameList(['a'], []), false);
});
