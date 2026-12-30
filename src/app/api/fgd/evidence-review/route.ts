import {NextRequest,NextResponse} from 'next/server';
import type {RowDataPacket} from 'mysql2/promise';
import {requireApiUser} from '@/lib/auth';
import {queryAll,queryOne} from '@/lib/db';
import {resolveEvidenceReviewAccess} from '@/lib/fgd-evidence-review-server';
import {selection,restoreReview,type ReviewRecord,type BoundRun} from '@/lib/fgd-review-snapshot';

export const dynamic='force-dynamic';
function reply(body:unknown,status=200){
  return NextResponse.json(body,{status,headers:{'Cache-Control':'no-store, private',Pragma:'no-cache',Vary:'Cookie'}});
}
function fail(status:number,code:string){return reply({ok:false,code},status)}
function int(v:string|null){
  if(!v||!(/^[1-9][0-9]*$/).test(v)||!Number.isSafeInteger(Number(v)))return 0;
  return Number(v);
}
const fields='r.id,r.session_id,r.version_number,r.transcript_id,r.transcript_version,s.is_simulation';
const fromSql=' FROM fgd_analysis_runs r JOIN fgd_sessions s ON s.id=r.session_id ';
// Only historical access is covered here. Opening an existing version requires
// the approved confidentiality protocol (C), independently of survey closure (D).
const gateC="EXISTS (SELECT 1 FROM decision_gates g WHERE g.code='C' AND g.status='TERPENUHI')";
const allowedSql=` WHERE r.session_id=? AND r.analysis_source='NATIVE' AND ${gateC} AND NOT EXISTS
 (SELECT 1 FROM fgd_session_exclusions e WHERE e.session_id=r.session_id AND e.user_id=?) `;
export async function GET(req:NextRequest){
  try{
    const {user,errorResponse}=await requireApiUser();
    if(errorResponse||!user)return fail(errorResponse?.status===403?403:401,'NO_ACCESS');
    const sp=new URL(req.url).searchParams;
    const sessionId=int(sp.get('session_id')),runId=int(sp.get('run_id'));
    const list=sp.get('list')==='1';
    if(!sessionId||sp.getAll('session_id').length!==1||
      (list?(sp.getAll('list').length!==1||sp.has('run_id')):
       (!runId||sp.has('list')||sp.getAll('run_id').length!==1)))return fail(400,'BAD_SELECTION');
    const excluded=await queryOne<RowDataPacket>(
      'SELECT id FROM fgd_session_exclusions WHERE session_id=? AND user_id=? LIMIT 1',[sessionId,user.userId]);
    const actor={userId:user.userId,role:user.role,isExcluded:!!excluded};
    const gate=resolveEvidenceReviewAccess({actor,sessionId,snapshotMatchesRun:false});
    if(!gate.allowed)return fail(gate.status,gate.code);
    const c=await queryAll<RowDataPacket>(
      "SELECT code,status FROM decision_gates WHERE code='C'",[]);
    if(c.length!==1||c[0].code!=='C'||c[0].status!=='TERPENUHI')return fail(403,'REVIEW_C_LOCKED');
    if(list){
      const rows=await queryAll<RowDataPacket & Omit<BoundRun,'input_fingerprint'>>(
        'SELECT '+fields+fromSql+allowedSql+' ORDER BY r.is_active DESC, r.version_number DESC,r.id DESC',
        [sessionId,user.userId]);
      const runs=rows.map(selection).filter(x=>x!==null);
      if(rows.length&&!runs.length)return fail(409,'SNAPSHOT_INCOMPLETE');
      return reply({ok:true,runs});
    }
    const row=await queryOne<RowDataPacket & ReviewRecord>(
       'SELECT '+fields+`,r.input_fingerprint,p.payload,p.digest,t.anonymized_text`+fromSql+
       ` LEFT JOIN fgd_native_review_snapshots p ON p.run_id=r.id
         LEFT JOIN fgd_transcripts t ON p.run_id IS NOT NULL AND t.id=r.transcript_id AND t.session_id=r.session_id AND t.version=r.transcript_version `+
       allowedSql+' AND r.id=? LIMIT 1',[sessionId,user.userId,runId]);
    if(!row||row.id!==runId||row.session_id!==sessionId)return fail(404,'NOT_FOUND');
    if(row.payload==null)return fail(409,'SNAPSHOT_INCOMPLETE');
    const threshold=await queryOne<RowDataPacket & {value:string}>(
      "SELECT value FROM system_settings WHERE `key`=? LIMIT 1",['min_respondent_threshold']);
    const data=restoreReview(actor,sessionId,row,threshold?int(String(threshold.value))||null:null);
    if(!data)return fail(422,'SNAPSHOT_INVALID');
    return reply({ok:true,data});
  }catch{return fail(500,'REVIEW_UNAVAILABLE')}
}
