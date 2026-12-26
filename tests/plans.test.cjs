const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../app/_console/sections/plans-lib.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports });
const lib = mod.exports;
const page = fs.readFileSync(path.join(__dirname, '../app/_console/sections/plans.tsx'), 'utf8');
const plan = (extra) => ({ ...lib.newPlan([]), code: 'x', name: 'X', enabled: true, monthly: 1000, ...extra });

test('a new plan is hidden and goes after the plans on sale', () => {
  const fresh = lib.newPlan([plan({ sort_order: 30 }), plan({ sort_order: 500, legacy: true })]);
  assert.equal(lib.availabilityOf(fresh), 'hidden');
  assert.equal(fresh.sort_order, 40);
});
test('who can buy it maps to the two stored flags and back', () => {
  for (const value of ['sale', 'existing', 'hidden']) assert.equal(lib.availabilityOf(lib.withAvailability(plan({ legacy: true }), value)), value);
  const hidden = lib.withAvailability(plan({ legacy: true }), 'hidden');
  assert.deepEqual([hidden.enabled, hidden.legacy], [false, true]);
});
test('plans are grouped and in the order cafes see', () => {
  const groups = lib.groupPlans([plan({ code: 'b', sort_order: 20 }), plan({ code: 'a', sort_order: 10 }), plan({ code: 'old', legacy: true }), plan({ code: 'off', enabled: false, legacy: true })]);
  assert.equal(groups.sale.map((p) => p.code).join(), 'a,b');
  assert.equal(groups.existing[0].code, 'old');
  assert.equal(groups.hidden[0].code, 'off');
});
test('the code is made from the name, is valid and never replaces another plan', () => {
  assert.equal(lib.planCode('Pro Max!', []), 'pro_max');
  assert.equal(lib.planCode('Pro', ['pro', 'pro_2']), 'pro_3');
  assert.equal(lib.planCode('प्रो', []), 'plan');
  assert.match(lib.planCode('a'.repeat(64), ['a'.repeat(28)]), /^[a-z0-9_-]{1,32}$/);
});
test('prices the dashboard service refuses are caught first', () => {
  assert.equal(lib.planProblem(plan({ quarterly: 3000, yearly: 12000 })), '');
  assert.match(lib.planProblem(plan({ yearly: 12001 })), /yearly/);
  assert.match(lib.planProblem(plan({ quarterly: 3001 })), /3 month/);
  assert.match(lib.planProblem(plan({ pc_limit: 2.5 })), /whole number/);
  assert.match(lib.planProblem(plan({ name: ' ' })), /name/);
  assert.equal(lib.planProblem(plan({ quarterly: 3000, yearly: 12000, whatsapp_messages: 300 })), '');
  for (const bad of [-1, 1.5, 100001]) assert.match(lib.planProblem(plan({ quarterly: 3000, yearly: 12000, whatsapp_messages: bad })), /WhatsApp messages/);
});
test('a paid plan cafes can buy needs every period price, a hidden draft does not', () => {
  assert.match(lib.planProblem(plan({ yearly: 9000 })), /3 months free/);
  assert.match(lib.planProblem(plan({ quarterly: 2500 })), /a year free/);
  assert.equal(lib.planProblem(plan({ enabled: false })), '');
  assert.equal(lib.planProblem(plan({ monthly: 0 })), '');
});
test('saving sends only the plan being edited', () => {
  assert.match(page, /JSON\.stringify\(\{ models: \[model\] \}\)/);
  assert.equal(lib.PLAN_FEATURE_LABELS.food, 'Extra Services');
});
