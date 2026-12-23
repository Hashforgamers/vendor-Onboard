const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../app/_console/sections/next-charge-lib.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { module: mod, exports: mod.exports, Intl, Date });
const lib = mod.exports;
const manual = { mode: 'manual', next_date: '2027-01-10T18:29:59+00:00', amount_paise: 149900 };
const auto = { ...manual, mode: 'autopay', payment_method: 'upi', autopay_status: 'active' };

test('dates are the Indian calendar day', () => {
  assert.equal(lib.istDay('2027-01-10T18:29:59+00:00'), '2027-01-10');
  assert.equal(lib.istDay('2027-01-10T18:30:00+00:00'), '2027-01-11');
  assert.equal(lib.istDay('Sun, 10 Jan 2027 18:29:59 GMT'), '2027-01-10');
  assert.equal(lib.istDay(null), '');
});
test('only autopay is described as a deduction', () => {
  assert.equal(lib.scheduleTitle(auto), 'Next deduction');
  assert.match(lib.scheduleNote(auto), /₹1,499 is deducted automatically by UPI AutoPay/);
  assert.equal(lib.scheduleTitle(manual), 'Next payment due');
  assert.match(lib.scheduleNote(manual), /nothing is deducted by itself/);
});
test('the effect of a new date is stated before saving', () => {
  assert.equal(lib.changeEffect(manual, '2027-01-10'), '');
  assert.match(lib.changeEffect(manual, '2027-01-15'), /5 days more/);
  assert.match(lib.changeEffect(manual, '2027-01-09'), /loses 1 day /);
  assert.match(lib.changeEffect(auto, '2027-01-15'), /cafe to approve/);
});
test('the approval message carries the amount, date and link', () => {
  const s = { ...auto, pending: { date: '2027-01-20T04:30:00+00:00', approve_by: '2027-01-10T03:30:00+00:00', link: 'https://rzp.io/i/x' } };
  const text = lib.approvalMessage(s, 'EPlayy');
  assert.match(text, /₹1,499/); assert.match(text, /20 Jan 2027/); assert.match(text, /https:\/\/rzp\.io\/i\/x$/);
});

test('the All cafes list says what is paid next, when and how', () => {
  const date = '2027-01-10T04:30:00Z';
  assert.match(lib.chargeLine({ mode: 'autopay', date, amount_paise: 149900 }), /₹1,499 auto on 10 Jan 2027/);
  assert.match(lib.chargeLine({ mode: 'manual', date, amount_paise: 299900 }), /₹2,999 due 10 Jan 2027/);
  assert.match(lib.chargeLine({ mode: 'free', date, amount_paise: 0 }), /Free until 10 Jan 2027/);
});
