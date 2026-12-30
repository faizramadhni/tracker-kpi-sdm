// Dedicated disposable MySQL service in this push workflow only.
// No external connection, production dump, inferred period, or legacy snapshot.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const baseline='b14ce946571bd3822394d8ba9e2a3b4df3c3fc4c';
const name='tracker_kpi_ci_direct_b14';
const oldTables=['fgd_sessions','fgd_transcripts','fgd_transcript_segments','fgd_qualitative_themes',
 'fgd_analysis_runs','survey_import_metadata','survey_aggregate_results','survey_item_aggregates'];

async function synthetic(q){
 const [group]=await q("SELECT id FROM fgd_job_groups ORDER BY id LIMIT 1");
 const [admin]=await q("SELECT id FROM users WHERE role='SUPER_ADMIN' ORDER BY id LIMIT 1");
 assert.ok(group&&admin,'B14_SEED_REQUIRED');
 await q("INSERT INTO fgd_sessions(id,group_id,plan_code,session_date,session_time,location,facilitator,notetaker,participant_count,status) VALUES(901,?,'FGD-3','2026-12-01','09:00','CI','CI','CI',8,'Selesai')",[group.id]);
 await q("INSERT INTO fgd_transcripts(id,session_id,source_filename,anonymized_text,analysis_json,uploaded_by) VALUES(902,901,'uji.txt','Bukti sintetis.','{}','CI')");
 await q("INSERT INTO fgd_transcript_segments(transcript_id,seq,text) VALUES(902,1,'Bukti sintetis.')");
 await q("INSERT INTO fgd_qualitative_themes(session_id,theme_category,anonymized_quote,csi_dimension) VALUES(901,'Tema CI','Bukti sintetis.','Organisasi')");
 await q("INSERT INTO survey_import_metadata(round,snapshot_date,source_label,total_respondents,is_simulation) VALUES('P1','2026-12-10','CI',8,1)");
 await q("INSERT INTO survey_aggregate_results(round,unit_id,job_level,dimension,respondent_count,avg_csi,satisfied_pct) VALUES('P1',NULL,NULL,'Keseluruhan',8,77.5,75)");
 await q("INSERT INTO survey_item_aggregates(round,unit_id,q_code,dimension,valid_n,total_respondents,avg_score,satisfied_pct) VALUES('P1',NULL,'Q1','Organisasi',6,8,4,75)");
 await q(`INSERT INTO fgd_analysis_runs(run_uuid,session_id,transcript_id,transcript_version,version_number,
  is_active,is_draft,ratification_status,method_version,provider,model,analysis_source,taxonomy_version,
  dictionary_version,engine_version,input_fingerprint,status,current_stage,progress_current,progress_total,
  started_by,started_by_name,started_at,finished_at)
  VALUES (UUID(),901,902,1,1,1,1,'BELUM_DISAHKAN','CI','NATIVE_ENGINE','CI','NATIVE','CI','CI','CI',
  REPEAT('a',64),'COMPLETED','SYSTEM_1',1,1,?,'CI',NOW(),NOW())`,[admin.id]);
}

async function checkHistory(q,init){
 const before=await q("SELECT TABLE_NAME FROM information_schema.tables WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('fgd_d2_panel_versions','fgd_native_review_snapshots')");
 assert.equal(before.length,0,'B14_WRONG_BASE');
 await synthetic(q);
 // Freeze the original column set before upgrading. New columns may only add data.
 const columns=new Map();
 for(const t of oldTables){
  const keys=(await q('SHOW COLUMNS FROM '+t)).map(c=>c.Field);
  assert.ok(keys.includes('id')&&keys.every(s=>/^[a-zA-Z0-9_]+$/.test(s)));
  if(t==='survey_item_aggregates'||t==='survey_import_metadata')assert.ok(!keys.includes('period_key'));
  columns.set(t,keys.map(k=>'`'+k+'`').join(','));
 }
 async function history(){
  const h=createHash('sha256');
  for(const [t,fields] of columns){
   const rows=await q('SELECT '+fields+' FROM '+t+' ORDER BY id');
   assert.ok(rows.length>0,'B14_EMPTY_'+t);
   h.update(t).update(JSON.stringify(rows));
  }
  for(const sql of ['SELECT id,role FROM users ORDER BY id','SELECT id,unit_id FROM employees ORDER BY id',
   'SELECT code,status FROM decision_gates ORDER BY code']){
   h.update(JSON.stringify(await q(sql)));
  }
  return h.digest('hex');
 }
 const old=await history();
 for(let i=0;i<2;i++){
  init();
  assert.ok(await history()===old,'B14_HISTORY_CHANGED');
  const [audit]=await q(`SELECT
   (SELECT COUNT(*) FROM fgd_native_review_snapshots) snapshots,
   (SELECT COUNT(*) FROM fgd_d2_panel_versions) panels,
   (SELECT COUNT(*) FROM survey_item_aggregates WHERE period_key IS NOT NULL OR scope_key IS NOT NULL) periods,
   (SELECT COUNT(*) FROM survey_import_metadata WHERE period_key IS NOT NULL) assigned,
   (SELECT COUNT(*) FROM information_schema.statistics WHERE TABLE_SCHEMA=DATABASE()
     AND TABLE_NAME='survey_item_aggregates' AND INDEX_NAME='uq_survey_item_scope' AND NON_UNIQUE=0) uq`);
  assert.ok(['snapshots','panels','periods','assigned'].every(k=>Number(audit[k])===0)&&Number(audit.uq)===1,'B14_ADDITIVE');
 }
 return {status:'PASS',baseline,fromGitArchive:true,synthetic:true,migrations:2,historyIntact:true,
   historyTables:oldTables.length,legacySnapshots:0,legacyPanels:0,periodInferred:false,uniqueScope:true};
}

export async function upgradeDirectB14({outDist,preloadPath,commit}){
 const e=process.env;
 assert.ok(e.GITHUB_ACTIONS==='true'&&e.GITHUB_EVENT_NAME==='push'&&e.GITHUB_SHA===commit&&/^[a-f0-9]{40}$/.test(commit)&&
   e.GITHUB_REPOSITORY?.toLowerCase()==='faizramadhni/tracker-kpi-sdm'&&e.GITHUB_REF==='refs/heads/uji/fgd-integrasi'&&
   e.MYSQL_HOST==='127.0.0.1'&&e.MYSQL_PORT==='3306'&&e.MYSQL_DATABASE==='tracker_kpi_ci'&&
   !e.DATABASE_URL&&!e.MYSQL_URL&&!e.AI_API_KEY&&e.MYSQL_USER&&e.MYSQL_PASSWORD,'B14_CI_ONLY');
 const git=args=>execFileSync('git',args,{encoding:'utf8'}).trim();
 assert.equal(git(['rev-parse','HEAD']),commit);
 git(['merge-base','--is-ancestor',baseline,commit]);
 const dir=mkdtempSync(join(tmpdir(),'fgd-direct-b14-'));
 let db,step='archive';
 try{
  git(['archive','--format=tar','--output='+join(dir,'src.tar'),baseline,'--','src']);
  execFileSync('tar',['-xf',join(dir,'src.tar'),'-C',dir]);
  const modules=join(process.cwd(),'node_modules');
  symlinkSync(modules,join(dir,'node_modules'),'dir');
  const config=join(dir,'tsconfig.b14.json');
  writeFileSync(config,JSON.stringify({compilerOptions:{target:'ES2022',module:'commonjs',moduleResolution:'node',
    resolveJsonModule:true,esModuleInterop:true,skipLibCheck:true,rootDir:'src',outDir:'dist',baseUrl:'.',
    paths:{'@/*':['src/*']}},include:['src/lib/db.ts']}));
  step='compile';
  execFileSync(process.execPath,[join(modules,'typescript/bin/tsc'),'-p',config],{stdio:'inherit'});
  const init=root=>execFileSync(process.execPath,['-r',preloadPath,'-e',
   'const db=require(process.argv[1]); (async()=>{const p=await db.getDb();await p.end()})().catch(()=>process.exit(1))',
   join(root,'lib/db.js')],{cwd:dir,timeout:90000,stdio:'pipe',
    env:{...e,MYSQL_DATABASE:name,AT_ALIAS_SRC_DIR:root,NODE_PATH:modules}});
  step='create-new';
  const {default:mysql}=await import('mysql2/promise');
  db=await mysql.createConnection({host:'127.0.0.1',port:3306,user:e.MYSQL_USER,password:e.MYSQL_PASSWORD,dateStrings:true});
  const q=async(sql,args=[])=>(await db.query(sql,args))[0];
  assert.match((await q('SELECT VERSION() AS v'))[0].v,/^8\./);
  // Refuse an existing schema, including an empty one. CI discards the service.
  await q('CREATE DATABASE '+name+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await q('USE '+name);
  assert.equal((await q('SELECT DATABASE() AS db'))[0].db,name);
  step='bootstrap-b14';
  init(join(dir,'dist'));
  step='legacy-history';
  let cycle=0;
  return await checkHistory(q,()=>{step='upgrade-'+(++cycle);init(join(outDist,'src'))});
 }catch(err){
  const code=String(err?.code||'');
  throw new Error('B14_FAILED_'+step+'_'+(/^(ER_|ERR_)[A-Z_]+$/.test(code)?code:'CHECK'));
 }finally{
  try{await db?.end()}finally{rmSync(dir,{recursive:true,force:true})}
 }
}
