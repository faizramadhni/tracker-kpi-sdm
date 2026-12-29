// Pure view model. Call only on the server, AFTER authentication and session checks.
// No writes, promotion, verdict, ranking, machine tuning or extraction of new claims.
type Identity = { sessionId:number; transcriptId:number; transcriptVersion:number };
type Ref = { segmentSeq:number; sourceQuote:string; exactSubstringVerified?:boolean };
type Topic = {
  canonicalTopicId:string; themeName:string; needsHumanReview:boolean;
  supportingEvidence:Ref[]; contradictingEvidence:Ref[]; contextualEvidence:Ref[];
  triangulation?:Survey|null;
};
type Outcome = {
  segmentSeq:number; status:string;
  findings:{ segmentSeq:number; sourceQuote:string; statementType:string; canonicalTopicId:string }[];
};
type Segment = { segmentSeq:number; text:string; line?:number|null; lineEnd?:number|null };
type Survey = {
  scopeLevel?:string; dimensionName?:string|null; dimensionN?:number|null;
  dimensionAvgCsiPct?:number|null; suppressed?:boolean;
  matchedItems?:{qCode:string; validN:number; avgScore:number | null; suppressed?:boolean}[];
};
export type ReviewInput = {
  source:Identity & {runKey:string; segments:Segment[]};
  s1:Identity & {coverage:{totalSourceSegments:number; processedSegments:number};
    segmentOutcomes:Outcome[]; reconciledThemes:{canonicalTopicId:string; surveyItems?:string|null}[]};
  s2:Identity & {sourceLock:Identity; sourceCoverage:{totalSegments:number;scannedSegments:number};
    verificationsDetailed:Topic[]; missedSegmentsReviewed:{segmentSeq:number}[]};
  context:ReviewContext;
};
export type ReviewContext = {
  // Resolve from the same historical snapshot. Never infer from today's DB.
  foundationSnapshot:boolean; minN:number; itemData:'AVAILABLE'|'ABSENT'|'UNKNOWN';
};
export type ReviewAccess = {
  role:string; grantedForSession:number; canViewUnredactedQuotes:boolean;
  sessionAllowed:boolean; snapshotMatchesRun:boolean;
};
type EvidenceLink={topic:string; name:string; role:string; humanFlag:boolean};
export type ReviewRow = {
  seq:number; line:string|null; text:string; category:'EMPTY'|'NEUTRAL'|'DIRECTED'|'UNCERTAIN';
  flagged:boolean; logged:boolean; labels:string[]; links:EvidenceLink[];
};
export type ReviewData = Identity & {
  runKey:string; rows:ReviewRow[];
  topics:{id:string;name:string;humanFlag:boolean;context:string}[];
};
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const word=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const within=(n:unknown,min:number,max:number):n is number=>
  typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const fmt=(v:number,d:number)=>v.toFixed(d).replace('.',',');
const noData='Pembanding survei untuk versi ini belum dapat ditampilkan.';
export function surveyContext(tri:Survey|null|undefined,mapping:string|null|undefined,ctx:ReviewContext):string{
  if(ctx?.foundationSnapshot!==true||!positive(ctx.minN)||!tri||tri.suppressed===true)return noData;
  const min=Math.max(5,ctx.minN);
  if(!['DIMENSI_SAJA','ITEM_DAN_DIMENSI'].includes(tri.scopeLevel??'')||
    !word(tri.dimensionName)||!positive(tri.dimensionN)||tri.dimensionN<min||
    !within(tri.dimensionAvgCsiPct,0,100))return noData;
  const summary='Yayasan · '+tri.dimensionName+' · CSI '+fmt(tri.dimensionAvgCsiPct,1)+'% (N = '+tri.dimensionN+'). ';
  const raw=typeof mapping==='string'?mapping.trim().toUpperCase():'';
  const range=/\bQ\d+\s*[-–—]\s*Q?\d+\b/.test(raw);
  const codes=raw.split(/[,;\s]+/).filter(x=>/^Q(?:[1-9]|1\d|2[0-5])$/.test(x));
  const set=new Set(codes);
  if(ctx.itemData==='ABSENT')return summary+'Agregat butir belum tersedia pada versi ini.';
  if(ctx.itemData!=='AVAILABLE')return summary+'Ketersediaan butir pada versi ini belum dapat dipastikan.';
  if(range)return summary+'Pemetaan memakai rentang. Belum ada butir spesifik yang dipilih untuk perbandingan ini.';
  if(!set.size)return summary+'Tema belum memiliki pemetaan butir yang spesifik.';
  const items=tri.matchedItems;
  if(tri.scopeLevel!=='ITEM_DAN_DIMENSI'||!Array.isArray(items)||items.length===0)
    return summary+'Belum ada butir terpetakan yang dapat ditampilkan.';
  const seen=new Set<string>(), result:string[]=[];
  for(const it of items){
    if(!it||!set.has(it.qCode)||seen.has(it.qCode))return summary+'Kaitan butir perlu ditinjau.';
    seen.add(it.qCode);
    if(it.suppressed===true||!positive(it.validN)||it.validN<min||!within(it.avgScore,1,5))continue;
    result.push(it.qCode+' '+fmt(it.avgScore,2)+'/5 (n = '+it.validN+')');
  }
  if(!result.length)return summary+'Tidak ada butir yang dapat ditampilkan.';
  return summary+result.join(' · ')+'.'+(result.length<set.size?' Sebagian butir tidak ditampilkan.':'');
}
function valid(x:unknown):asserts x {if(!x)throw Error('REVIEW_SHAPE');}
const fTypes:Readonly<Record<string,string>>={POSITIVE:'Kekuatan',PROBLEM:'Masalah',SUGGESTION:'Usulan',
  EXPECTATION:'Harapan',NEUTRAL:'Netral',UNCERTAIN:'Belum pasti'};
const fields=[['supportingEvidence','Pendukung'],['contradictingEvidence','Penyangkal'],['contextualEvidence','Konteks']] as const;
export function buildReview(access:ReviewAccess, input:ReviewInput):ReviewData|null{
  // This narrows access. The caller must validate the actor, exclusions, run,
  // transcript version and simulation scope before reading source data.
  try{
    if(!access||!['ADMIN','SUPER_ADMIN'].includes(access.role)||access.sessionAllowed!==true||
       access.canViewUnredactedQuotes!==true||access.snapshotMatchesRun!==true)return null;
    const {source,s1,s2,context}=input;
    valid(source.sessionId===access.grantedForSession&&word(source.runKey));
    for(const key of ['sessionId','transcriptId','transcriptVersion'] as const)
      valid(positive(source[key])&&[s1,s2,s2.sourceLock].every(x=>x[key]===source[key]));
    const N=source.segments.length;
    valid(Array.isArray(source.segments)&&positive(N)&&Array.isArray(s1.segmentOutcomes)&&
      [s1.coverage.totalSourceSegments,s1.coverage.processedSegments,s2.sourceCoverage.totalSegments,
        s2.sourceCoverage.scannedSegments,s1.segmentOutcomes.length].every(n=>n===N));
    const bySeq=new Map<number,ReviewRow>();
    for(const z of source.segments){
      valid(positive(z.segmentSeq)&&!bySeq.has(z.segmentSeq)&&word(z.text));
      if(z.line!=null)valid(positive(z.line)&&(z.lineEnd==null||(positive(z.lineEnd)&&z.lineEnd>=z.line)));
      const line=z.line==null?null:String(z.line)+(z.lineEnd!=null&&z.lineEnd!==z.line?'–'+z.lineEnd:'');
      bySeq.set(z.segmentSeq,{seq:z.segmentSeq,line,text:z.text,category:'EMPTY',flagged:false,logged:false,labels:[],links:[]});
    }
    const done=new Set<number>();
    for(const o of s1.segmentOutcomes){
      const row=bySeq.get(o.segmentSeq);
      valid(row&&!done.has(row.seq)&&Array.isArray(o.findings)&&word(o.status));
      done.add(row.seq);
      const kinds=o.findings.map(f=>{
        valid(f.segmentSeq===row.seq&&word(f.sourceQuote)&&row.text.includes(f.sourceQuote)&&
          Object.prototype.hasOwnProperty.call(fTypes,f.statementType)&&word(f.canonicalTopicId));
        row.labels.push(f.canonicalTopicId+' · '+fTypes[f.statementType]);return f.statementType;
      });
      row.category=!kinds.length?'EMPTY':kinds.every(k=>k==='NEUTRAL')?'NEUTRAL':
        kinds.every(k=>k==='UNCERTAIN'||k==='NEUTRAL')?'UNCERTAIN':'DIRECTED';
      row.flagged=o.status==='REVIEW_REQUIRED';
    }
    valid(Array.isArray(s2.missedSegmentsReviewed)&&Array.isArray(s2.verificationsDetailed)&&Array.isArray(s1.reconciledThemes));
    for(const x of s2.missedSegmentsReviewed){
      const row=bySeq.get(x.segmentSeq);valid(row&&!row.logged);row.logged=true;
    }
    const mappings=new Map(s1.reconciledThemes.map(t=>[t.canonicalTopicId,t.surveyItems] as const));
    valid(mappings.size===s1.reconciledThemes.length);
    const ids=new Set<string>();
    const topics=s2.verificationsDetailed.map(t=>{
      const id=t.canonicalTopicId;
      valid(word(id)&&!ids.has(id)&&word(t.themeName)&&typeof t.needsHumanReview==='boolean');
      ids.add(id);
      for(const [field,role] of fields){
        valid(Array.isArray(t[field]));
        for(const e of t[field]){
          const row=bySeq.get(e.segmentSeq);
          valid(row&&e.exactSubstringVerified===true&&word(e.sourceQuote)&&row.text.includes(e.sourceQuote));
          row.links.push({topic:id,name:t.themeName,role,humanFlag:t.needsHumanReview});
        }
      }
      return {id,name:t.themeName,humanFlag:t.needsHumanReview,context:surveyContext(t.triangulation,mappings.get(id),context)};
    });
    return {sessionId:source.sessionId,transcriptId:source.transcriptId,transcriptVersion:source.transcriptVersion,
      runKey:source.runKey,rows:[...bySeq.values()].sort((a,b)=>a.seq-b.seq),topics};
  }catch{return null}
}
export const reviewFilters=[
  ['Semua',(_:ReviewRow)=>true],
  ['Tanpa kandidat',(r:ReviewRow)=>r.category==='EMPTY'],
  ['Hanya netral',(r:ReviewRow)=>r.category==='NEUTRAL'],
  ['Ada arah',(r:ReviewRow)=>r.category==='DIRECTED'],
  ['Belum pasti',(r:ReviewRow)=>r.category==='UNCERTAIN'],
  ['Tanda S1',(r:ReviewRow)=>r.flagged],
  ['Tanpa bukti S2',(r:ReviewRow)=>!r.links.length],
  ['Tema perlu tinjauan S2',(r:ReviewRow)=>r.links.some(m=>m.humanFlag)],
  ['Tanpa arah dan tanpa tanda S1',(r:ReviewRow)=>r.category!=='DIRECTED'&&!r.flagged]
] as const;
