const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../app/payouts.tsx'),'utf8');
const consoleDir=path.join(__dirname,'../app/_console');
const page=[path.join(consoleDir,'shell.tsx'),path.join(consoleDir,'lib.ts'),...fs.readdirSync(path.join(consoleDir,'sections')).map(f=>path.join(consoleDir,'sections',f))].map(f=>fs.readFileSync(f,'utf8')).join('\n');
const tree=ts.createSourceFile('payouts.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function fn(name){let r;ts.forEachChild(tree,function visit(n){if(ts.isFunctionDeclaration(n)&&n.name?.getText(tree)===name)r=n;ts.forEachChild(n,visit);});return r.getText(tree).replace(/^export /,'');}
function load(names){const ctx={module:{exports:{}},Intl,Date};vm.runInNewContext(ts.transpileModule(names.map(fn).join('\n')+';module.exports={'+names.join(',')+'};',{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText,ctx);return ctx.module.exports;}

test('money is shown in rupees with Indian grouping',()=>{
  const {inr}=load(['inr']);
  assert.equal(inr(70),'₹70.00');
  assert.equal(inr(123456.5),'₹1,23,456.50');
  assert.equal(inr(-8),'-₹8.00');
  assert.equal(inr(15,false),'₹15');
});

test('no dollar signs or invented rows remain in the admin pages',()=>{
  assert.doesNotMatch(page,/currency = '\$'/);
  assert.doesNotMatch(page,/vendor_id % 18\),?\s*transaction_count/);
  assert.doesNotMatch(page,/Alex Rivera|All nodes optimal/);
  assert.doesNotMatch(source,/\$\{?Math\.round/);
});

test('payouts page records UTR through the backend and never keeps secrets in state after save',()=>{
  assert.match(source,/admin\/payouts\/mark-paid/);
  assert.match(source,/expected_amount: selectedAmount/);
  assert.match(source,/key_secret: '', account_number: '', webhook_secret: ''/);
  assert.match(page,/payments: dynamic\(\(\) => import\('\.\/sections\/payouts'\)/);
  assert.match(page,/<PayoutsPage api=\{apiRequest\}/);
});

test('IST day helper returns a calendar date',()=>{
  const {istToday}=load(['istToday']);
  assert.match(istToday(),/^\d{4}-\d{2}-\d{2}$/);
});
