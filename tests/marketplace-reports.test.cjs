const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const ts=require('typescript');
const root=path.join(__dirname,'..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
function load(file,globals={}){const js=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};vm.runInNewContext(js,{module:m,exports:m.exports,require,Intl,Date,URL,Headers,AbortSignal,...globals});return m.exports}
const lib=load('app/_console/sections/marketplace-reports-lib.ts');

test('CSV shows B2B or B2C, India time and rupees, and never runs a partner name as a formula',()=>{
 const csv=lib.toCsv([{settlement_id:'s1',display_id:7,order_id:'o1',sales_channel:'b2b',vendor_name:'=HYPERLINK("x")',milestone:'payment',currency_code:'inr',amount_minor:136800,due_at:'2026-12-27T18:30:00.000Z',status:'Paid',paid_at:null,reference:'UTR1',hold_reason:null,failure_reason:null}],lib.SETTLEMENT_COLUMNS);
 const row=csv.split('\r\n')[1];
 assert.match(row,/"B2B"/);assert.match(row,/"1368\.00"/);assert.match(row,/"2026-12-28 00:00:00"/);assert.match(row,/"'=HYPERLINK\(""x""\)"/);
 assert.match(lib.toCsv([{n:-50}],[['Balance',(r)=>'-50.00']]),/"-50\.00"/);
});
test('payout status follows holds, recoveries and payments in that order',()=>{
 const o={no_sale_payout:false,cancellation_state:null,hold_reason:null,recovery_minor:0,processing_minor:0,ready_minor:0,paid_minor:100,balance_minor:0};
 assert.equal(lib.payoutStatus(o).label,'Paid');assert.equal(lib.payoutStatus({...o,hold_reason:'x'}).label,'On hold');assert.equal(lib.payoutStatus({...o,no_sale_payout:true,hold_reason:'x'}).label,'No payout');
 assert.equal(lib.volumetricGrams(32,22,14),1971);
});
test('reports are read only, and a viewer can ask for a price but not approve products',async()=>{
 const calls=[];class NextResponse extends Response{static json(b,i){return new NextResponse(JSON.stringify(b),i)}}
 const mod=load('app/api/marketplace/[...path]/route.ts',{process:{env:{MEDUSA_BACKEND_URL:'https://m.test',MEDUSA_INTERNAL_API_KEY:'k'}},Response,fetch:async(u,o)=>{calls.push([u,o]);return new Response('{}',{status:200})},
  require:(n)=>n==='next/server'?{NextResponse}:n.endsWith('lib/areas')?load('app/lib/areas.ts',{}):n.endsWith('lib/backend')?{SESSION_COOKIE:'s',memberForSession:async()=>({role:'viewer',role_label:'Viewer',email:'v@x'})}:require(n)});
 const run=(method,p,q='')=>{const r=new Request('https://a.test/api/marketplace/'+p+q,{method,...(method==='POST'?{body:'{}'}:{})});r.cookies={get:()=>({value:'1'})};return mod[method](r,{params:Promise.resolve({path:p.split('/')})})};
 assert.equal((await run('GET','reports','?view=payouts&channel=b2b')).status,200);assert.equal(calls[0][0],'https://m.test/hash-internal/reports?view=payouts&channel=b2b');
 assert.equal((await run('POST','reports')).status,404);assert.equal((await run('POST','shipping-quote')).status,200);assert.equal((await run('POST','products')).status,403);
});
test('the page is in the menu',()=>{const shell=read('app/_console/shell.tsx');assert.match(shell,/id: 'marketplace-reports', label: 'Marketplace reports'/);assert.match(shell,/import\('\.\/sections\/marketplace-reports'\)/)});
