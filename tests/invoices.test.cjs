const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../app/invoices.tsx'),'utf8');
const tree=ts.createSourceFile('invoices.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function grab(){const out=[];ts.forEachChild(tree,(n)=>{if(ts.isVariableStatement(n)&&/ONES|TENS/.test(n.getText(tree)))out.push(n.getText(tree));if(ts.isFunctionDeclaration(n)&&['belowHundred','belowThousand','amountInWords','yearBefore','monthStart'].includes(n.name?.getText(tree)))out.push(n.getText(tree).replace(/^export /,''));});return out.join('\n');}
const ctx={module:{exports:{}},Date};
vm.runInNewContext(ts.transpileModule(grab()+';module.exports={amountInWords,yearBefore,monthStart};',{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText,ctx);
const {amountInWords,yearBefore,monthStart}=ctx.module.exports;

test('invoice amounts in Indian words',()=>{
  assert.equal(amountInWords(2),'Two Rupees Only');
  assert.equal(amountInWords(1234.5),'One Thousand Two Hundred Thirty Four Rupees and Fifty Paise Only');
  assert.equal(amountInWords(12345678),'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees Only');
  assert.equal(amountInWords(0),'Zero Rupees Only');
});

test('invoice periods stay within the one year the backend accepts',()=>{
  assert.equal(yearBefore('2026-12-03'),'2025-12-03');
  assert.equal(monthStart('2026-12-03'),'2026-12-01');
});

test('invoices go through the backend and print only the invoice',()=>{
  assert.match(source,/admin\/invoices\/unbilled/);
  assert.match(source,/expected_total: draft\.totals\.total/);
  assert.match(source,/printing-invoice/);
  const css=fs.readFileSync(path.join(__dirname,'../app/globals.css'),'utf8');
  assert.match(css,/body\.printing-invoice \.invoice-doc/);
});
