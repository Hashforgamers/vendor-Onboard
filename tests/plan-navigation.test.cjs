const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
const shell=fs.readFileSync(path.join(__dirname,'../app/_console/shell.tsx'),'utf8');
function declaration(source,name){const tree=ts.createSourceFile('x.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let result;function visit(node){if((ts.isVariableDeclaration(node)||ts.isFunctionDeclaration(node))&&node.name?.getText(tree)===name)result=node.getText(tree);ts.forEachChild(node,visit);}visit(tree);return result||'';}

test('every section is in the grouped sidebar, lazy-loaded, and old links still resolve',()=>{
 const groups=declaration(shell,'navGroups');
 for(const [id,label] of [['plans','Plans'],['payments','Payouts & invoices'],['approval','Verification'],['followups','Follow-ups'],['settings','Settings'],['leads','Onboarding leads']]){
  assert.match(groups,new RegExp(`id: '${id}', label: '${label.replace(/[&]/g,'\\$&')}'`));
  assert.match(shell,new RegExp(`'?${id}'?: dynamic\\(\\(\\) => import\\('\\./sections/`));
 }
 assert.match(shell,/payouts: 'payments'/);
 // Cafe subscriptions was removed: each cafe's plan is in All cafes.
 assert.match(shell,/subscriptions: 'cafes'/);assert.doesNotMatch(groups,/id: 'subscriptions'/);
 assert.match(declaration(shell,'ConsoleShell'),/navGroups\.filter\([^\n]*\)\.map/);
});

test('no screen loads every cafe up front',()=>{
 const dir=path.join(__dirname,'../app/_console');
 const all=[...fs.readdirSync(path.join(dir,'sections')).map(f=>path.join(dir,'sections',f)),path.join(dir,'shell.tsx')].map(f=>fs.readFileSync(f,'utf8')).join('\n');
 assert.doesNotMatch(all,/for \(let page = 1; ; page\+\+\)/);
 assert.doesNotMatch(all,/per_page=100'\)/);
 for(const match of all.matchAll(/admin\/vendors\?([^`'"]*)/g)) if(!match[1].startsWith('${')) assert.match(match[1],/lite/);
 assert.match(all,/new URLSearchParams\(\{ lite: '1'/);
});
