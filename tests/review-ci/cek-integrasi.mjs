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

export async function cekBacaUlang({page,sessionId,runId,term}){
 const origin=local(page.url());
 assert.ok(Number.isSafeInteger(sessionId)&&sessionId>0&&Number.isSafeInteger(runId)&&runId>0);
 assert.ok(typeof term==='string'&&term.length>=3);
 const onPath=req=>new URL(req.url()).pathname==='/api/fgd/native-analysis'&&req.method()==='POST';
 let runs=0;
 const watch=req=>{if(onPath(req))runs++};
 page.on('request',watch);
 try{
  const open=async()=>{
   await page.reload({waitUntil:'domcontentloaded'});
   const tab=page.getByRole('button',{name:/^Analisis Tema/}).first();
   await tab.waitFor({state:'visible'});
   await tab.click();
   await page.getByTestId('fgd-session-'+sessionId).click();
   await page.getByRole('button',{name:'Buka Tinjauan Bukti',exact:true}).click();
   const box=page.getByRole('combobox',{name:/Versi analisis/});
   const target=box.locator('option').filter({hasText:new RegExp('#'+runId+'$')});
   await target.waitFor({state:'attached'});
   const key=await target.getAttribute('value');assert.ok(key);
   const wait=page.waitForResponse(res=>{
    const u=new URL(res.url());
    return u.origin===origin&&u.pathname==='/api/fgd/evidence-review'&&
      u.searchParams.get('run_id')===String(runId)&&u.searchParams.get('session_id')===String(sessionId);
   });
   await box.selectOption(key);
   const res=await wait;assert.equal(res.status(),200);
   const j=await res.json();
   assert.ok(j.ok&&j.data.runKey===key&&j.data.rows.length>0);
   const panel=page.getByRole('region',{name:'Tinjauan bukti FGD'});
   const search=panel.getByRole('searchbox',{name:'Cari dalam sesi'});
   await search.fill(term);
   const seq=j.data.rows.find(x=>x.text.toLowerCase().includes(term.toLowerCase()))?.seq;
   assert.ok(seq);
   await panel.locator('article[data-seq="'+seq+'"]').waitFor({state:'visible'});
   await search.fill('zzz-kata-uji-sengaja-tidak-ada-109');
   await panel.getByRole('button',{name:'Tampilkan semua segmen'}).click();
   await panel.locator('article').first().waitFor({state:'visible'});
   return {runId,seq,count:j.data.rows.length};
  };
  const a=await open(), b=await open();assert.deepEqual(a,b);assert.equal(runs,0);
  return {status:'PASS',reloads:2,runStable:true,search:true,reanalysis:0,segments:a.count};
 }finally{page.off('request',watch)}
}
