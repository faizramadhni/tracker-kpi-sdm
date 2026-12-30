// Copy to tests/review-ci/cek-integrasi.mjs. Use ONLY in the existing ephemeral CI environment.
// Helper receives an authenticated browser page or existing synthetic CI cookies. No credentials logged.
import assert from 'node:assert/strict';
function local(url) {
 const u=new URL(url);
 assert.ok(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&!u.username&&!u.password);
 assert.ok(process.env.MYSQL_DATABASE==='tracker_kpi_ci'&&['127.0.0.1','localhost'].includes(process.env.MYSQL_HOST)
   &&!process.env.DATABASE_URL&&!process.env.AI_API_KEY,'Use ephemeral tracker_kpi_ci only.');
 return u.origin;
}
export async function cekAksesTinjauan({baseUrl,cookies,sessionId,runId,lines}){
 const base=local(baseUrl);
 assert.ok(Number.isSafeInteger(sessionId)&&sessionId>0&&Number.isSafeInteger(runId)&&runId>0);
 assert.ok(lines.length>=2&&lines.every(s=>typeof s==='string'&&s.length>12));
 let total=0;
 const read=async (role,tail,expected,privateCache=true)=>{
  if(role)assert.ok(cookies[role]);
  const res=await fetch(base+'/api/fgd/'+tail,{headers:role?{cookie:cookies[role]}:{},redirect:'error'});
  assert.equal(res.status,expected, 'Unexpected status, role '+String(role));
  if(privateCache&&expected===200)assert.match(res.headers.get('cache-control')||'',/no-store/i);
  const body=await res.json(); total++; return body;
 };
 const unique=lines.map(s=>s.trim().toLowerCase());
 const containsSource=j=>unique.some(s=>JSON.stringify(j).toLowerCase().includes(s));
 const list='evidence-review?session_id='+sessionId+'&list=1', detail='evidence-review?session_id='+sessionId+'&run_id='+runId;
 for(const role of ['ADMIN','SUPER_ADMIN','PIMPINAN','STAF_SDM','KOORDINATOR','VISITOR',null]){
   const full=role==='ADMIN'||role==='SUPER_ADMIN', expected=full?200:role?403:401;
   const meta=await read(role,list,expected);
   assert.ok(!containsSource(meta)&&!meta.data);
   const answer=await read(role,detail,expected);
   if(full){
     const r=meta.runs.find(t=>t.runId===runId);
     assert.ok(r&&r.runKey===answer.data.runKey);
     assert.ok(answer.data.rows.length===lines.length&&answer.data.rows.every((x,i)=>x.text===lines[i]));
   } else {
     assert.ok(!answer.data&&!containsSource(answer));
   }
   if(['PIMPINAN','KOORDINATOR','STAF_SDM'].includes(role)){
     const j=await read(role,'native-analysis?session_id='+sessionId,200);
     assert.ok(j.ok&&!containsSource(j)&&j.result.segmentOutcomes.length===0);
     assert.ok(j.s2Result.verificationsDetailed.length>0);
     assert.ok(!JSON.stringify(j).includes('"sourceQuote"'));
   }
 }
 for(const id of ['0','abc','1&run_id=1'])await read('ADMIN','evidence-review?session_id='+sessionId+'&run_id='+id,400);
 return {status:'PASS',roles:6,anonymous:true,requests:total,rawInRestricted:0};
}

// Test fixture only. The app and all its authorization checks stay unchanged.
// Only the ephemeral GitHub service on this branch may receive temporary test data.
export async function withReviewGates(origin,report,task){
 const e=process.env;
 assert.ok(e.GITHUB_ACTIONS==='true'&&e.GITHUB_EVENT_NAME==='push'&&
   e.GITHUB_REF==='refs/heads/uji/fgd-integrasi'&&
   e.GITHUB_REPOSITORY?.toLowerCase()==='faizramadhni/tracker-kpi-sdm'&&
   ['http://127.0.0.1:3000','http://127.0.0.1:3001'].includes(origin)&&e.MYSQL_HOST==='127.0.0.1'&&
   e.MYSQL_PORT==='3306'&&e.MYSQL_DATABASE==='tracker_kpi_ci'&&
   e.MYSQL_USER&&e.MYSQL_PASSWORD&&!e.DATABASE_URL&&!e.MYSQL_URL&&!e.AI_API_KEY,'CI_FIXTURE_REFUSED');
 const {default:mysql}=await import('mysql2/promise');
 const db=await mysql.createConnection({host:'127.0.0.1',port:3306,database:'tracker_kpi_ci',
   user:e.MYSQL_USER,password:e.MYSQL_PASSWORD});
 try{
  const [[row]]=await db.query('SELECT DATABASE() AS db');
  assert.ok(row.db==='tracker_kpi_ci','CI_WRONG_SCHEMA');
  const gates=async()=>{
   const [rows]=await db.query("SELECT code,status FROM decision_gates WHERE code IN ('C','D') ORDER BY code");
   assert.ok(rows.length===2&&rows[0].code==='C'&&rows[1].code==='D'&&
     rows.every(r=>['BELUM','TERPENUHI'].includes(r.status)),'CI_GATE_ROWS');
   return rows.map(r=>({code:r.code,status:r.status}));
  };
  const before=await gates();
  assert.ok(before.every(g=>g.status==='BELUM'),'CI_EXPECT_FRESH_GATES');
  report.temporaryGates=['C','D'];
  report.restored=false;
  const set=async(c,d)=>{
   const values=[c,d].map(v=>v?'TERPENUHI':'BELUM');
   await db.execute("UPDATE decision_gates SET status=CASE code WHEN 'C' THEN ? ELSE ? END WHERE code IN ('C','D')",values);
   assert.deepEqual((await gates()).map(g=>g.status),values,'CI_GATE_READBACK');
  };
  try{return await task(set)}
  finally{
   await set(false,false);
   assert.deepEqual(await gates(),before,'CI_GATE_RESTORE');
   report.restored=true;
  }
 }finally{await db.end()}
}

export async function verifyGateMatrix(baseUrl,cookies,sid,rid,set,report){
 const base=local(baseUrl);
 report.matrix={};report.requests=0;
 for(const [c,d] of [[false,false],[false,true],[true,false],[true,true]]){
  await set(c,d);
  let received=0;
  for(const role of ['ADMIN','SUPER_ADMIN','PIMPINAN','STAF_SDM','KOORDINATOR','VISITOR',null]){
   const admin=role==='ADMIN'||role==='SUPER_ADMIN';
   if(role)assert.ok(cookies[role]);
   for(const list of [true,false]){
    const tail=list?'list=1':'run_id='+rid;
    const res=await fetch(base+'/api/fgd/evidence-review?session_id='+sid+'&'+tail,
      {headers:role?{cookie:cookies[role]}:{},redirect:'error'});
    const expected=!role?401:admin&&c?200:403;
    assert.equal(res.status,expected,'CI_GATE_POLICY_'+Number(c)+Number(d)+'_'+String(role));
    assert.match(res.headers.get('cache-control')||'',/no-store/i);
    const j=await res.json();
    if(expected!==200){
     assert.ok(j.ok===false&&Object.keys(j).sort().join()==='code,ok');
     assert.equal(j.code,!role?'NO_ACCESS':admin?'REVIEW_C_LOCKED':'FORBIDDEN');
    }else{
     assert.ok(j.ok===true);
     if(list)assert.ok(!j.data&&j.runs.some(r=>r.sessionId===sid&&r.runId===rid));
     else assert.ok(j.data.sessionId===sid&&j.data.rows.length>0);
     received++;
    }
    report.requests++;
   }
  }
  assert.equal(received,c?4:0);
  report.matrix['C'+Number(c)+'D'+Number(d)]=received;
 }
 assert.equal(report.requests,56);
}

export async function cekBacaUlang({page,sessionId,runId,term}){
 const origin=local(page.url());
 assert.ok(Number.isSafeInteger(sessionId)&&sessionId>0&&Number.isSafeInteger(runId)&&runId>0);
 assert.ok(typeof term==='string'&&term.length>=3);
 const onPath=req=>new URL(req.url()).pathname==='/api/fgd/native-analysis'&&req.method()==='POST';
 let runs=0,phase='initial';
 const report={initialUnlocked:null,lockedControl:false,temporaryGates:[],restored:null,
   reloads:0,sessionSeen:false,buttonCount:null,pageErrors:0};
 const watch=req=>{if(onPath(req))runs++};
 const errors=()=>{report.pageErrors++};
 page.on('request',watch);
 page.on('pageerror',errors);
 try{
  const button=page.getByRole('button',{name:'Buka Tinjauan Bukti',exact:true});
  async function selectSession(){
   phase='fgd-response';
   const [res]=await Promise.all([
    page.waitForResponse(r=>{
     const u=new URL(r.url());
     return u.origin===origin&&u.pathname==='/api/fgd'&&u.searchParams.has('seed')&&r.request().method()==='GET';
    }),page.reload({waitUntil:'domcontentloaded'})
   ]);
   assert.equal(res.status(),200,'CI_FGD_GET');
   const body=await res.json();
   assert.equal(typeof body.fgdExecutionUnlocked,'boolean','CI_FGD_FLAG_MISSING');
   if(report.initialUnlocked===null)report.initialUnlocked=body.fgdExecutionUnlocked;
   report.lastUnlocked=body.fgdExecutionUnlocked;
   report.sessionSeen=Array.isArray(body.sessions)&&body.sessions.some(x=>x.id===sessionId);
   assert.ok(report.sessionSeen,'CI_SESSION_ABSENT');
   phase='session';
   await page.getByRole('button',{name:/^Analisis Tema/}).first().click();
   await page.getByTestId('fgd-session-'+sessionId).click();
   report.buttonCount=await button.count();
   return body.fgdExecutionUnlocked;
  }
  async function open(historyOnly=false){
   assert.equal(await selectSession(),!historyOnly,'CI_EXECUTION_GATES');
   await button.waitFor({state:'visible'});
   report.buttonCount=await button.count();
   assert.equal(report.buttonCount,1);
   if(historyOnly)await page.getByTestId('review-history-only').waitFor({state:'visible'});
   phase='button';
   await button.click();
   phase='version';
   const box=page.getByRole('combobox',{name:/Versi analisis/});
   const target=box.locator('option').filter({hasText:new RegExp('#'+runId+'$')});
   await target.waitFor({state:'attached'});
   const key=await target.getAttribute('value');assert.ok(key);
   phase='read';
   const [res]=await Promise.all([page.waitForResponse(res=>{
    const u=new URL(res.url());
    return u.origin===origin&&u.pathname==='/api/fgd/evidence-review'&&res.request().method()==='GET'&&
      u.searchParams.get('run_id')===String(runId)&&u.searchParams.get('session_id')===String(sessionId);
   }),box.selectOption(key)]);
   assert.equal(res.status(),200);
   const j=await res.json();
   assert.ok(j.ok&&j.data.runKey===key&&j.data.sessionId===sessionId&&j.data.rows.length>0);
   phase='search';
   const panel=page.getByRole('region',{name:'Tinjauan bukti FGD'});
   const search=panel.getByRole('searchbox',{name:'Cari dalam sesi'});
   await search.fill(term);
   const seq=j.data.rows.find(x=>x.text.toLowerCase().includes(term.toLowerCase()))?.seq;
   assert.ok(seq);
   await panel.locator('article[data-seq="'+seq+'"]').waitFor({state:'visible'});
   await search.fill('zzz-kata-uji-sengaja-tidak-ada-109');
   await panel.getByRole('button',{name:'Tampilkan semua segmen'}).click();
   await panel.locator('article').first().waitFor({state:'visible'});
   if(historyOnly)report.historyOnlyRead=true;else report.reloads++;
   return {runId,key,seq,count:j.data.rows.length};
  }
  async function expectBlocked(){
   assert.equal(await selectSession(),false);
   await page.getByTestId('review-c-locked').waitFor({state:'visible'});
   assert.equal(await button.count(),0,'CI_UNEXPECTED_REVIEW_BUTTON');
  }
  phase='fixture';
  const count=await withReviewGates(origin,report,async set=>{
   await expectBlocked();
   await set(false,true);
   await expectBlocked();
   report.lockedControl=true;
   report.dAloneBlocked=true;
   await set(true,false);
   const history=await open(true);
   await set(true,true);
   const a=await open(),b=await open();
   assert.ok([history,b].every(v=>v.key===a.key&&v.seq===a.seq&&v.count===a.count),'CI_VERSION_CHANGED');
   return a.count;
  });
  phase='final';
  assert.equal(report.reloads,2);
  assert.equal(runs,0,'CI_REANALYSIS');
  assert.equal(report.pageErrors,0,'CI_PAGE_ERROR');
  return {status:'PASS',...report,runStable:true,search:true,reanalysis:runs,segments:count};
 }catch(err){
  console.error('[REVIEW_BROWSER_FAIL]',JSON.stringify({phase,...report,reanalysis:runs}));
  throw err;
 }finally{page.off('request',watch);page.off('pageerror',errors)}
}
