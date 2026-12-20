const {test}=require('node:test');const assert=require('node:assert/strict');
const ts=require('typescript');const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');

function load(file){const src=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;const m={exports:{}};vm.runInNewContext(src,{module:m,exports:m.exports,require:()=>({})});return m.exports;}
const {confirmMatches,dataResetBody,hasDataToClear,backupFileName}=load('app/_console/sections/cafe-data-reset-lib.ts');

const preview={cafe:{vendor_id:7,cafe_name:'Vortex Gaming Pvt Ltd',display_name:'Vortex Arena',confirm_name:'Vortex Arena'},
  include_wallets:false,bookings:3,transactions:4,tables:[{table:'bookings',group:'bookings',rows:3}]};

test('delete stays locked until the cafe name is typed',()=>{
  assert.equal(confirmMatches(preview,''),false);
  assert.equal(confirmMatches(preview,'Vortex'),false);
  assert.equal(confirmMatches(null,'Vortex Arena'),false);
  assert.equal(confirmMatches(preview,'  vortex   ARENA '),true);
  assert.equal(confirmMatches(preview,'vortex gaming pvt ltd'),true);
});

test('the request carries the counts the admin reviewed',()=>{
  assert.deepEqual({...dataResetBody(preview,' Vortex Arena ')},{confirm:'Vortex Arena',include_wallets:false,expected_bookings:3,expected_transactions:4});
});

test('nothing to clear and backup file names',()=>{
  assert.equal(hasDataToClear({...preview,tables:[]}),false);
  assert.equal(hasDataToClear(preview),true);
  assert.equal(backupFileName('Vortex Arena!',12,'2026-12-20T09:00:00Z'),'hash-vortex-arena-cleared-2026-12-20-12.json');
});
