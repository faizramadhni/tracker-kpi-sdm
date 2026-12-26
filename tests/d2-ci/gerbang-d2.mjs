// Panggil setelah seluruh pengujian nyata. Baca hanya bukti run yang sama.
// node gerbang-d2.mjs file.json <SHA-penuh> <runId>-<attempt>
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const sorted=a=>[...a].sort();
export function periksaD2(d,sha,run){
  assert.match(sha||'',/^[0-9a-f]{40}$/i,'SHA penuh wajib diisi');
  assert.match(run||'',/^[0-9]+-[1-9][0-9]*$/,'Gunakan run ID dan nomor percobaan');
  assert.equal(d.commit,sha);assert.equal(d.run,run);
  assert.equal(d.source,'MYSQL8_HTTP_PLAYWRIGHT');
  const targets=['fresh','upgrade','http','browser','exports'];
  for(const t of targets){
    assert.equal(d[t]?.status,'PASS',t+" gagal, absen atau dilewati");
  }
  for(const t of ['fresh','upgrade']){
    assert.match(d[t].mysqlVersion,/^8\./);
    assert.equal(d[t].migrations,2);assert.equal(d[t].schemaVerified,true);
  }
  assert.notEqual(d.fresh.database,d.upgrade.database);
  for(const t of ['fresh','upgrade'])assert.ok(d[t].database?.length>0);
  assert.ok(d.upgrade.historyBefore>0);
  assert.equal(d.upgrade.historyBefore,d.upgrade.historyAfter);
  assert.equal(d.upgrade.historyIntact,true);
  assert.match(d.upgrade.baseline,/^[a-f0-9]{7,40}$/i);
  const c=d.http.checks;
  const roles=['ADMIN','SUPER_ADMIN','PIMPINAN','KOORDINATOR','STAF_SDM','VISITOR'];
  assert.deepEqual(sorted(new Set(c.filter(x=>x.role!=='NONE').map(x=>x.role))),sorted(roles));
  function found(step,role,status){
    assert.ok(c.some(x=>x.step===step&&x.role===role&&x.status===status),step+' '+role);
  }
  for(const r of roles){
    assert.deepEqual(sorted(c.filter(x=>x.step==='excluded'&&x.role===r&&x.status===403).map(x=>x.method)),['GET','PATCH','POST']);
    assert.ok(c.some(x=>x.role===r&&x.step!=='excluded'));
  }
  found('unauthenticated','NONE',401);
  for(const r of ['KOORDINATOR','STAF_SDM'])found('unassigned',r,403);
  for(const k of ['card_number','card_color','card_text','card_link','outsideTop3','versionRequired'])found(k,'ADMIN',400);
  assert.deepEqual(sorted(c.filter(x=>x.step==='concurrent').map(x=>x.status)),[200,409]);
  found('confirm','ADMIN',200);found('draftV2','SUPER_ADMIN',200);
  for(const [k,v] of Object.entries({separateRoles:403,maskedHistory:200,ratify:200,immutable:409,noRatifiedSimulation:400,openRevision:400,tie:200,officialV3:200}))found(k,'PIMPINAN',v);
  assert.deepEqual(d.mysqlChecks,[
    {step:'draftV2',active:2,official:1,rows:2},{step:'officialV3',active:3,official:3,rows:3},{step:'simulation',active:1,official:null,rows:1}
  ]);
  assert.equal(d.browser.cardCount,30);assert.equal(d.browser.noteCount,3);
  assert.equal(d.browser.editor,'ADMIN');assert.equal(d.browser.ratifier,'PIMPINAN');
  assert.deepEqual(d.browser.top3,['T01','T02','T04']);
  assert.deepEqual(d.browser.finalVotes,{T01:3,T02:5,T04:2});
  assert.equal(d.browser.winner,'T02');
  for(const k of ['reloadOk','dirtyProtected','rawCardsMasked','sessionSwitchOk'])assert.equal(d.browser[k],true,k);
  for(const f of ['pdf','docx','xlsx']){
    const e=d.exports[f];
    assert.equal(e.official,1,f);assert.equal(e.working,2,f);
    assert.deepEqual(e.officialTop3,['T01','T02','T03'],f);
    assert.deepEqual(e.workingTop3,['T01','T02','T04'],f);
    assert.equal(e.unexpectedSessions,0,f);assert.equal(e.rawCardsFound,0,f);
    assert.equal(e.semantic,true,f);
  }
  return {status:'PASS',commit:sha,run,requests:c.length};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [file,sha,id]=process.argv.slice(2);
    assert.ok(file,'Bukti D2 wajib ada');
    console.log(JSON.stringify(periksaD2(JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')),sha,id)));
  }catch(e){console.error('D2 tidak lulus. '+String(e.message).split('\n')[0]);process.exitCode=1}
}
