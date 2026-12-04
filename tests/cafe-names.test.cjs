const {test}=require('node:test');const assert=require('node:assert/strict');
const ts=require('typescript');const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');

function load(file){const src=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;const m={exports:{}};vm.runInNewContext(src,{module:m,exports:m.exports,require:()=>({}),process:{env:{}},URL,URLSearchParams});return m.exports;}
const {cafeLabel,registeredName}=load('app/_console/lib.ts');

test('the display name set by the cafe is shown first',()=>{
  const cafe={vendor_id:87,cafe_name:'Beyond games',display_name:'  Beyond Gaming Arena '};
  assert.equal(cafeLabel(cafe),'Beyond Gaming Arena');
  assert.equal(registeredName(cafe),'Beyond games');
});

test('without a display name the registered name is used',()=>{
  for(const display_name of [null,undefined,'','   ']){
    const cafe={vendor_id:87,cafe_name:'Beyond games',display_name};
    assert.equal(cafeLabel(cafe),'Beyond games');
    assert.equal(registeredName(cafe),'');
  }
  assert.equal(cafeLabel({vendor_id:9,cafe_name:''}),'Cafe #9');
  assert.equal(cafeLabel(null,'Cafe #3'),'Cafe #3');
});

test('a display name equal to the registered name is not repeated',()=>{
  assert.equal(registeredName({cafe_name:'Beyond Games',display_name:'beyond games'}),'');
});
