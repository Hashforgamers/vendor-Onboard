const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../app/_console/sections/whatsapp-credits-lib.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports });
const lib = mod.exports;

test('only a whole number within the limit can be added', () => {
  assert.equal(lib.parseCredits(' 300 ', 10000), 300);
  assert.equal(lib.parseCredits('10000', 10000), 10000);
  for (const bad of ['', '0', '-5', '1.5', '1e3', 'ten', '10001']) assert.equal(lib.parseCredits(bad, 10000), null, bad);
});
test('the balance says when a cafe is low or out', () => {
  assert.deepEqual([0, 1, 19, 20].map((n) => lib.balanceState(n).label), ['No messages left', 'Running low', 'Running low', 'Available']);
});
test('counts read naturally', () => {
  assert.equal(lib.count(1), '1 message');
  assert.equal(lib.count(125000), '1,25,000 messages');
});
