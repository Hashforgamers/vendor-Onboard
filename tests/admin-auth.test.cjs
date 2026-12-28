const {test}=require('node:test');const assert=require('node:assert/strict');
const ts=require('typescript');const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');const crypto=require('node:crypto').webcrypto;

function transpile(file){return ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText;}
function load(file,context){const m={exports:{}};vm.runInNewContext(transpile(file),{module:m,exports:m.exports,URL,URLSearchParams,Headers,Response,Request,...context});return m.exports;}

class NextResponse extends Response{
  constructor(body,init){super(body,init);this._cookies=[];const self=this;this.cookies={set(c){self._cookies.push(c);}};}
  static json(body,init){return new NextResponse(JSON.stringify(body),{...init,headers:{'content-type':'application/json',...(init?.headers||{})}});}
  static next(){return new NextResponse(null,{status:200,headers:{'x-next':'1'}});}
  static redirect(url){return new NextResponse(null,{status:307,headers:{location:String(url)}});}
}
function withCookies(request,cookies={}){request.cookies={get:(name)=>cookies[name]!==undefined?{value:cookies[name]}:undefined};return request;}

test('shared setup login: missing configuration and wrong credentials are refused',async()=>{
  const load2=(env)=>load('app/lib/admin-auth.ts',{process:{env},crypto,atob,TextEncoder,Uint8Array}).authorizedAdmin;
  assert.equal(await load2({})(null),false);
  const check=load2({SUPER_ADMIN_DASHBOARD_USERNAME:'hash',SUPER_ADMIN_DASHBOARD_PASSWORD:'test-strong-password'});
  assert.equal(await check('Bearer backend-api-key'),false);
  assert.equal(await check('Basic '+btoa('hash:incorrect')),false);
  assert.equal(await check('Basic %!'),false);
  assert.equal(await check('Basic '+btoa('hash:test-strong-password')),true);
});

function proxyWith({env,member}){
  const calls=[];
  const backend={SESSION_COOKIE:'hfg_admin_session',backendBase:()=>env.ONBOARD_BACKEND_URL,clientIp:()=>'',memberForSession:async(s)=>s==='good'?member:null};
  const mod=load('app/api/backend/[...path]/route.ts',{process:{env},require:(n)=>n==='next/server'?{NextResponse}:n.endsWith('lib/areas')?load('app/lib/areas.ts',{}):n.endsWith('lib/backend')?backend:require(n),
    fetch:async(url,options)=>{calls.push({url,options});return new Response('{}',{status:200,headers:{'content-type':'application/json'}});}});
  return {mod,calls};
}
const ctx=(...p)=>({params:Promise.resolve({path:p})});
const env={SUPER_ADMIN_API_KEY:'server-only-api-key',ONBOARD_BACKEND_URL:'https://backend.test'};

test('proxy needs a session, forwards it with the server key, and rejects foreign-origin writes',async()=>{
  const {mod,calls}=proxyWith({env,member:{role:'viewer',role_label:'Viewer'}});
  const url='https://admin.test/api/backend/admin/vendors?lite=1';
  assert.equal((await mod.GET(withCookies(new Request(url)),ctx('admin','vendors'))).status,401);
  assert.equal(calls.length,0);
  assert.equal((await mod.GET(withCookies(new Request(url),{hfg_admin_session:'tok'}),ctx('admin','vendors'))).status,200);
  assert.equal(calls[0].url,'https://backend.test/api/admin/vendors?lite=1');
  assert.equal(calls[0].options.headers.get('x-admin-key'),'server-only-api-key');
  assert.equal(calls[0].options.headers.get('x-admin-session'),'tok');
  assert.equal(calls[0].options.headers.has('authorization'),false);
  const foreign=withCookies(new Request(url,{method:'POST',headers:{origin:'https://evil.test'}}),{hfg_admin_session:'tok'});
  assert.equal((await mod.POST(foreign,ctx('admin','vendors'))).status,403);
  assert.equal(calls.length,1);
});

test('non-admin writes are checked against the member role before forwarding',async()=>{
  const viewer=proxyWith({env,member:{role:'viewer',role_label:'Viewer'}});
  const post=(session)=>withCookies(new Request('https://admin.test/api/backend/games',{method:'POST',body:'{}',headers:{'content-type':'application/json'}}),{hfg_admin_session:session});
  assert.equal((await viewer.mod.POST(post('bad'),ctx('games'))).status,401);
  assert.equal((await viewer.mod.POST(post('good'),ctx('games'))).status,403);
  assert.equal(viewer.calls.length,0);
  const ops=proxyWith({env,member:{role:'operations',role_label:'Operations'}});
  assert.equal((await ops.mod.POST(post('good'),ctx('games'))).status,200);
  // Catalog endpoints (games, partners, products) check the key and the member's role on hfg-onboard too.
  assert.equal(ops.calls[0].options.headers.has('x-admin-key'),true);
  assert.equal(ops.calls[0].options.headers.get('x-admin-session'),'good');
  const onboard=withCookies(new Request('https://admin.test/api/backend/onboard',{method:'POST',body:'{}',headers:{'content-type':'application/json'}}),{hfg_admin_session:'good'});
  assert.equal((await ops.mod.POST(onboard,ctx('onboard'))).status,200);
  assert.equal(ops.calls[1].options.headers.has('x-admin-key'),false);
  const wa=proxyWith({env:{...env,BOOKING_BACKEND_URL:'https://booking.test'},member:{role:'operations',role_label:'Operations'}});
  const put=withCookies(new Request('https://admin.test/api/backend/admin/whatsapp/config',{method:'PUT',body:'{}'}),{hfg_admin_session:'good'});
  assert.equal((await wa.mod.PUT(put,ctx('admin','whatsapp','config'))).status,403);
});

test('sign-in sets an httpOnly strict session cookie and never returns the token',async()=>{
  const backend={callBackend:async(p,init)=>p==='admin/auth/login'&&init.body.password==='right'?{status:200,data:{token:'secret-token',user:{name:'B'},expires_at:'x'}}:{status:401,data:{message:'Email or password is incorrect.'}},
    clientIp:()=>'',sameOrigin:()=>true,sessionCookie:(value,maxAge=43200)=>({name:'hfg_admin_session',value,httpOnly:true,secure:true,sameSite:'strict',path:'/',maxAge})};
  const mod=load('app/api/auth/login/route.ts',{process:{env:{}},require:(n)=>n==='next/server'?{NextResponse}:n.endsWith('lib/areas')?load('app/lib/areas.ts',{}):n.endsWith('lib/backend')?backend:require(n)});
  const bad=await mod.POST(new Request('https://admin.test/api/auth/login',{method:'POST',body:JSON.stringify({email:'a@b.c',password:'wrong'})}));
  assert.equal(bad.status,401);assert.equal(bad._cookies.length,0);
  const ok=await mod.POST(new Request('https://admin.test/api/auth/login',{method:'POST',body:JSON.stringify({email:'a@b.c',password:'right'})}));
  assert.equal(ok.status,200);
  assert.deepEqual(ok._cookies[0],{name:'hfg_admin_session',value:'secret-token',httpOnly:true,secure:true,sameSite:'strict',path:'/',maxAge:43200});
  assert.doesNotMatch(await ok.text(),/secret-token/);
});

test('pages redirect to sign-in without a session; the API answers 401',()=>{
  const mod=load('middleware.ts',{require:(n)=>n==='next/server'?{NextResponse}:require(n)});
  const req=(p,cookies)=>{const r=withCookies(new Request('https://admin.test'+p),cookies);const u=new URL(r.url);r.nextUrl={pathname:u.pathname,search:u.search,clone:()=>new URL(u)};return r;};
  assert.equal(mod.middleware(req('/login')).headers.get('x-next'),'1');
  assert.equal(mod.middleware(req('/api/auth/login')).headers.get('x-next'),'1');
  assert.equal(mod.middleware(req('/api/backend/admin/vendors')).status,401);
  const redirect=mod.middleware(req('/settings'));
  assert.equal(redirect.status,307);assert.match(redirect.headers.get('location'),/\/login\?next=%2Fsettings/);
  assert.equal(mod.middleware(req('/',{hfg_admin_session:'x'})).headers.get('x-next'),'1');
});

test('sign-in only returns to same-site paths',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../app/login/page.tsx'),'utf8');
  const tree=ts.createSourceFile('p.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let fn='';ts.forEachChild(tree,(n)=>{if(ts.isFunctionDeclaration(n)&&n.name?.getText(tree)==='safeNext')fn=n.getText(tree);});
  const m={exports:{}};vm.runInNewContext(ts.transpileModule(fn+';module.exports=safeNext;',{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:m});
  const safeNext=m.exports;
  assert.equal(safeNext('/#cafes'),'/#cafes');
  assert.equal(safeNext('//evil.test'),'/');
  assert.equal(safeNext('https://evil.test'),'/');
  assert.equal(safeNext('/login?next=/x'),'/');
  assert.equal(safeNext(null),'/');
});
