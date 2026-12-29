// Server only. No INSERT is allowed for a reused/historical run.
// Use on the same connection and in the same transaction as a NEW Native run.
import {createHash} from 'node:crypto';
import type {ReviewInput, ReviewContext, ReviewRow, ReviewData} from './fgd-review';
import {buildEvidenceReviewResponse, resolveEvidenceReviewAccess,
  type EvidenceReviewActor} from './fgd-evidence-review-server';

export const REVIEW_DDL = `CREATE TABLE IF NOT EXISTS fgd_native_review_snapshots (
  run_id INT NOT NULL PRIMARY KEY,
  payload LONGTEXT NOT NULL,
  digest CHAR(64) NOT NULL,
  CONSTRAINT fk_evidence_review_run FOREIGN KEY (run_id) REFERENCES fgd_analysis_runs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
// Verify the exact integer type and retention policy against the local schema before wiring.
export type BoundRun = {
  id:number; version_number:number; session_id:number; transcript_id:number;
  transcript_version:number; is_simulation:number; input_fingerprint:string;
};
export type ReviewSelection = {
  sessionId:number; runId:number; version:number; transcriptId:number;
  transcriptVersion:number; simulation:boolean; runKey:string;
};
type Position = { segmentSeq:number; charStart:number; charEnd:number };
type RowIndex = Omit<ReviewRow,'text'|'line'> & {start:number; end:number};
type Index = {
  v:1; key:string; sourceHash:string; minN:number; rows:RowIndex[]; topics:ReviewData['topics'];
};
export type SurveyProof = {
  periodKey:string; dimensionPeriodKey:string; itemPeriodKey:string|null;
  scope:'YAYASAN'; round:'P1'; snapshotHash:string; minN:number;
  itemData:ReviewContext['itemData']; suppressionChecked:boolean;
};
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const pos=(n:number)=>Number.isSafeInteger(n)&&n>0;
const str=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0;
function check(x:unknown):asserts x { if(!x) throw new Error('REVIEW_SNAPSHOT_INVALID'); }

export function selection(r:Omit<BoundRun,'input_fingerprint'>):ReviewSelection|null {
  if (![r.id,r.version_number,r.session_id,r.transcript_id,r.transcript_version].every(pos)
      || ![0,1].includes(r.is_simulation)) return null;
  const runKey=[r.session_id,r.id,r.version_number,r.transcript_id,r.transcript_version,r.is_simulation].join('/');
  return {runKey,sessionId:r.session_id,runId:r.id,version:r.version_number,
    transcriptId:r.transcript_id,transcriptVersion:r.transcript_version,simulation:r.is_simulation===1};
}
// Digest detects accidental corruption or mixing, never authorizes a reader.
function digest(r:BoundRun, payload:string){
  check(str(r.input_fingerprint));
  return sha(JSON.stringify([selection(r)?.runKey,r.input_fingerprint,payload]));
}
function survey(p:SurveyProof|null, lock:{csiSnapshotHash?:string|null}):ReviewContext {
  const hidden:ReviewContext={foundationSnapshot:false,minN:5,itemData:'UNKNOWN'};
  if (!p||p.scope!=='YAYASAN'||p.round!=='P1'||p.suppressionChecked!==true||
      !pos(p.minN)||!str(p.periodKey)||p.periodKey!==p.dimensionPeriodKey||
      !/^[0-9a-f]{64}$/i.test(p.snapshotHash)||p.snapshotHash!==lock.csiSnapshotHash) return hidden;
  const itemData=p.itemData==='AVAILABLE' && p.itemPeriodKey!==p.periodKey ? 'UNKNOWN' : p.itemData;
  return {foundationSnapshot:true,minN:Math.max(p.minN,5),itemData};
}

function lineMap(text:string){
  const starts=[0], re=/\r\n|\n|\r/g;
  while(re.exec(text))starts.push(re.lastIndex);
  return (offset:number)=>{
    let a=0,b=starts.length;
    while(a<b){const m=(a+b)>>>1; if(starts[m]<=offset)a=m+1;else b=m}
    return a;
  };
}
type NewReview = {
  run:BoundRun; actor:EvidenceReviewActor; text:string; positions:Position[];
  input:ReviewInput; proof:SurveyProof|null; reused:boolean;
};
// Call with server-generated anonymized source, segment positions (UTF-16, end exclusive),
// actual INSERT id & fingerprint, and outputs produced together. Never take this from HTTP.
export function prepareReviewInsert(x:NewReview){
  check(x.reused===false);
  const {run:r,text,input}=x, m=selection(r);
  check(m&&str(text)&&m.sessionId===input.source.sessionId&&m.transcriptId===input.source.transcriptId&&
    m.transcriptVersion===input.source.transcriptVersion);
  const lock=input.s2.sourceLock as ReviewInput['s2']['sourceLock'] & {
    nativeRunId?:number|null; nativeRunVersion?:number|null; csiSnapshotHash?:string|null;
  };
  check((lock.nativeRunId==null||lock.nativeRunId===r.id)&&(lock.nativeRunVersion==null||lock.nativeRunVersion===r.version_number));
  const context=survey(x.proof,lock);
  const resp=buildEvidenceReviewResponse({actor:x.actor,sessionId:r.session_id,snapshotMatchesRun:true,
    input:{...input,source:{...input.source,runKey:m.runKey},context}});
  check(resp.ok);
  const bySeq=new Map(x.positions.map(p=>[p.segmentSeq,p]));
  check(bySeq.size===x.positions.length&&bySeq.size===resp.data.rows.length);
  let stop=0;
  const rows:RowIndex[]=resp.data.rows.map(row=>{
    const p=bySeq.get(row.seq);
    check(p&&Number.isSafeInteger(p.charStart)&&Number.isSafeInteger(p.charEnd)&&p.charStart>=stop&&
      !text.slice(stop,p.charStart).trim()&&p.charEnd>p.charStart&&p.charEnd<=text.length&&text.slice(p.charStart,p.charEnd)===row.text);
    stop=p.charEnd;
    // Only taxonomy identifiers/labels, flags and links. No segment text, quotes, or free notes.
    return {seq:row.seq,start:p.charStart,end:p.charEnd,category:row.category,flagged:row.flagged,
      logged:row.logged,labels:row.labels,links:row.links};
  });
  check(!text.slice(stop).trim());
  const index:Index={v:1,key:m.runKey,sourceHash:sha(text),minN:context.minN,rows,topics:resp.data.topics};
  const payload=JSON.stringify(index);
  return {sql:'INSERT INTO fgd_native_review_snapshots (run_id, payload, digest) VALUES (?, ?, ?)',
    values:[r.id,payload,digest(r,payload)] as [number,string,string]};
}

export type ReviewRecord=BoundRun & {payload:string|null;digest:string|null;anonymized_text:string|null};
export function restoreReview(actor:EvidenceReviewActor, sessionId:number, r:ReviewRecord,
  currentMinN:number|null):ReviewData|null{
  try{
    const m=selection(r);
    if(!m||sessionId!==r.session_id||!str(r.payload)||!str(r.anonymized_text)||
       digest(r,r.payload)!==r.digest) return null;
    const gate=resolveEvidenceReviewAccess({actor,sessionId,snapshotMatchesRun:true});
    if(!gate.allowed)return null;
    const text=r.anonymized_text, idx:Index=JSON.parse(r.payload);
    check(idx.v===1&&idx.key===m.runKey&&idx.sourceHash===sha(text)&&pos(idx.minN)&&idx.minN>=5&&
      Array.isArray(idx.rows)&&idx.rows.length>0&&Array.isArray(idx.topics));
    const line=lineMap(text);
    let prev=0,stop=0;
    const rows=idx.rows.map((row):ReviewRow=>{
      const {seq,start,end,category,flagged,logged,labels,links}=row;
      check(pos(seq)&&seq>prev&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&
        start>=stop&&!text.slice(stop,start).trim()&&end>start&&end<=text.length&&str(text.slice(start,end))&&
        ['EMPTY','NEUTRAL','DIRECTED','UNCERTAIN'].includes(category)&&typeof flagged==='boolean'&&
        typeof logged==='boolean'&&Array.isArray(labels)&&labels.every(str)&&Array.isArray(links));
      prev=seq;stop=end;
      const a=line(start),b=line(end-1);
      return {seq,line:a===b?String(a):a+'–'+b,text:text.slice(start,end),category,flagged,logged,labels,
        links:links.map(l=>{
          check(str(l.topic)&&str(l.name)&&str(l.role)&&typeof l.humanFlag==='boolean');
          return {topic:l.topic,name:l.name,role:l.role,humanFlag:l.humanFlag};
        })};
    });
    check(!text.slice(stop).trim());
    // If policy is unavailable or stricter, withhold survey numbers. Never fetch current survey scores.
    const show=currentMinN!==null&&pos(currentMinN)&&Math.max(5,currentMinN)<=idx.minN;
    const topics=idx.topics.map(t=>{
      check(str(t.id)&&str(t.name)&&typeof t.humanFlag==='boolean'&&str(t.context));
      return {id:t.id,name:t.name,humanFlag:t.humanFlag,context:show?t.context:'Pembanding survei disembunyikan sesuai batas tampilan.'};
    });
    return {sessionId,transcriptId:m.transcriptId,transcriptVersion:m.transcriptVersion,runKey:m.runKey,rows,topics};
  }catch{return null}
}

// Adapter for a transaction already opened by the application's Native persistence layer.
// Call ONLY in the successful insert branch. The caller must propagate errors to rollback.
type Tx = {
  find(sql:string,values:number[]):Promise<ReviewRecord|null|undefined>;
  insert(sql:string,values:[number,string,string]):Promise<number>;
};
export async function saveNewReviewInTransaction(tx:Tx, x:NewReview){
  const prepared=prepareReviewInsert(x);
  const r=x.run;
  const actual=await tx.find(
    `SELECT r.id,r.session_id,r.version_number,r.transcript_id,r.transcript_version,
      r.input_fingerprint,s.is_simulation,t.anonymized_text,p.payload,p.digest
     FROM fgd_analysis_runs r
     JOIN fgd_sessions s ON s.id=r.session_id
     JOIN fgd_transcripts t ON t.id=r.transcript_id AND t.session_id=r.session_id AND t.version=r.transcript_version
     LEFT JOIN fgd_native_review_snapshots p ON p.run_id=r.id
     WHERE r.id=? AND r.session_id=? AND r.analysis_source='NATIVE'
       AND NOT EXISTS(SELECT 1 FROM fgd_session_exclusions e WHERE e.session_id=r.session_id AND e.user_id=?)`,
    [r.id,r.session_id,x.actor.userId]);
  check(actual&&actual.payload===null&&actual.digest===null&&actual.anonymized_text===x.text&&
      selection(actual)?.runKey===selection(r)?.runKey&&actual.input_fingerprint===r.input_fingerprint);
  check(await tx.insert(prepared.sql,prepared.values)===1);
}
