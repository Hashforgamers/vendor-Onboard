const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../app/_console/sections/cafe-devices-lib.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports, Set });
const lib = mod.exports;
const plain = (v) => JSON.parse(JSON.stringify(v));
const devices = [{ console_id: 1, name: 'PC01', session_running: false }, { console_id: 2, name: 'PC02', session_running: true }];

test('only free devices still on the list can be selected', () => {
  assert.deepEqual(plain(lib.validSelection(devices, [1, 2, 99])), [1]);
});
test('all is asked for by name, never as an empty list', () => {
  assert.deepEqual(plain(lib.unlinkBody(null)), { all: true });
  assert.deepEqual(plain(lib.unlinkBody([1])), { console_ids: [1] });
});
test('the result names what was unlinked and why something was not', () => {
  const text = lib.resultText({ unlinked: [{ console_id: 1, name: 'PC01' }], skipped: [{ console_id: 2, name: 'PC02', reason: 'A session is running.' }] });
  assert.match(text, /Unlinked PC01\. The cafe can link it again/);
  assert.match(text, /PC02 not unlinked: A session is running/);
});
