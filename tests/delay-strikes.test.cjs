const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const shell=fs.readFileSync(path.join(__dirname,'../app/_console/shell.tsx'),'utf8');
const page=fs.readFileSync(path.join(__dirname,'../app/_console/sections/delay-strikes.tsx'),'utf8');

test('delay strikes page is in the Cafes group and lazy-loaded',()=>{
 assert.match(shell,/id: 'delay-strikes', label: 'Delay strikes'/);
 assert.match(shell,/'delay-strikes': dynamic\(\(\) => import\('\.\/sections\/delay-strikes'\)/);
});

test('page calls the hfg-onboard proxy and gates writes by role',()=>{
 for(const p of ['admin/delay-strikes/policy','admin/delay-strikes/cafes','admin/delay-strikes/strikes/'])assert.ok(page.includes(p),p);
 assert.match(page,/can\('settings\.write'\)/);assert.match(page,/can\('cafes\.write'\)/);
 // A strike is only forgiven with a reason.
 assert.match(page,/\(reasons\[s\.id\] \|\| ''\)\.trim\(\)\.length < 3/);
});
