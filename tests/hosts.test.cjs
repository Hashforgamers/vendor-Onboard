const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const read=(f)=>fs.readFileSync(path.join(__dirname,'../app/_console',f),'utf8');
const shell=read('shell.tsx'),page=read('sections/hosts.tsx');

test('tournament hosts have their own page, lazy-loaded, and changes need cafes.write',()=>{
 assert.match(shell,/id: 'hosts', label: 'Tournament hosts'/);
 assert.match(shell,/hosts: dynamic\(\(\) => import\('\.\/sections\/hosts'\)/);
 assert.match(shell,/hosts: 'cafes\.write'/);
 assert.match(page,/can\('cafes\.write'\)/);
});

test('every status has a label and a next step, and a reason is asked where the host must act',()=>{
 for(const s of ['submitted','verified','draft','rejected','suspended'])assert.match(page,new RegExp(`${s}: \\[\\{ action:`),s);
 assert.match(page,/action: 'reject', label: 'Ask for changes', needsNote: true/);
 assert.match(page,/action: 'suspend', label: 'Suspend', needsNote: true/);
});

test('links typed by a host are only opened over https',()=>{
 assert.match(page,/\^https:\\\/\\\//);assert.ok(!/href=\{host\./.test(page));
});
