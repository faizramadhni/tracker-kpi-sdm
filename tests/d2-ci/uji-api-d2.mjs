// Node 22+. Impor dari runner yang telah membuat MySQL sementara dan server lokal.
// Tidak memuat .env, cookie atau kredensial. Semua request disediakan runner.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const fixture=JSON.parse(readFileSync(new URL("./simulasi_30_kartu.json",import.meta.url),"utf8"));
const admin="ADMIN", root="SUPER_ADMIN", leader="PIMPINAN", staff=["KOORDINATOR","STAF_SDM"];
const roles=[admin,root,leader,...staff,"VISITOR"];
const route="/api/fgd/d2-panel";
const markers=fixture.d1Cards.map(x=>x.text);
const sorted=v=>[...v].sort();
const initial=(sessionId,expectedPanelVersion=0)=>structuredClone({
  sessionId, expectedPanelVersion, participants:10, countsCheckedTwice:true,
  panelThemes:fixture.panel, runoffs:fixture.runoffs, finalVotes:fixture.finalVotes,
  notes:{...fixture.notes,deepDiveNotes:fixture.detailByTheme}, d1Cards:fixture.d1Cards
});
function noRaw(obj,where){
  const s=JSON.stringify(obj);
  assert.ok(typeof s==="string" && !markers.some(m=>s.includes(m)),where+" memuat teks kartu yang dibatasi atau respons kosong");
}
function panelState(data,active,official){
  assert.ok(Object.hasOwn(data,"active") && Object.hasOwn(data,"official"));
  assert.equal(data.active?.panelVersion??null,active);
  assert.equal(data.official?.panelVersion??null,official);
  assert.equal(data.versions.length,active??0);
  assert.equal(data.versions.filter(v=>v.isActiveVersion).length,active?1:0);
  if(official) assert.equal(data.official.ratificationStatus,"RATIFIED");
}
export async function ujiApiD2({scope,request,sessions,assignedRead,checkpoint}={}){
  assert.equal(scope,"MYSQL8_CI_EPHEMERAL","Gunakan DB sementara yang telah diverifikasi oleh runner");
  assert.equal(typeof request,"function");
  assert.equal(typeof checkpoint,"function","Baca ulang dari MySQL, bukan respons API");
  const {normal:n,simulation:s,excluded:x,unassigned:u}=sessions;
  const ids=[n,s,x,u];
  assert.ok(ids.every(v=>Number.isSafeInteger(v)&&v>0)&&new Set(ids).size===4);
  for(const r of staff) assert.ok([200,403].includes(assignedRead?.[r]),"Tentukan akses GET tertugas sesuai kebijakan RBAC");
  const checks=[];
  const call=async(role,method,sid,body,want,step)=>{
    const url=route+(method==="GET"?"?session_id="+sid:"");
    const res=await request({role,method,path:url,body});
    assert.equal(res?.status,want,step+" "+(role||"NONE")+" "+method+" HTTP "+res?.status+" (target "+want+")");
    const obj=res.body;
    if(want===200) assert.ok(obj && typeof obj==="object" && !obj.error,step+" memerlukan isi JSON valid");
    if(role===leader||role==="VISITOR"||want>=400) noRaw(obj,step);
    checks.push({step,role:role||"NONE",method,status:res.status});
    return obj;
  };
  const get=(role,id,note,code=200)=>call(role,"GET",id,undefined,code,note);
  const post=(role,p,code,note)=>call(role,"POST",p.sessionId,p,code,note);
  const act=(role,id,v,action,code,note,revisionReason="")=>call(role,"PATCH",id,
    {sessionId:id,panelVersion:v,action,revisionReason},code,note);
  await get(null,n,"unauthenticated",401);
  const fresh=await get(root,n,"new");
  panelState(fresh,null,null);
  assert.equal(fresh.simulation,false);
  assert.equal(fresh.authoritativeParticipants,10);
  const sim=await get(admin,s,"simulation");
  panelState(sim,null,null);
  assert.equal(sim.simulation,true);
  assert.equal(sim.authoritativeParticipants,10);
  for(const r of staff){
    await get(r,u,"unassigned",403);
    await get(r,n,"assigned",assignedRead[r]);
  }
  for(const r of roles){
    await get(r,x,"excluded",403);
    await post(r,initial(x),403,"excluded");
    await act(r,x,1,"RATIFY",403,"excluded");
  }
  for(const r of [leader,...staff,"VISITOR"]) await post(r,initial(n),403,"cannotEdit");
  const missing=initial(n);delete missing.expectedPanelVersion;
  await post(admin,missing,400,"versionRequired");
  for(const [key,change] of Object.entries({number:{cardNo:2},color:{color:"UNGU"},text:{text:"  "},link:{themeId:"T99"}})){
    const p=initial(n);Object.assign(p.d1Cards[0],change);
    await post(admin,p,400,"card_"+key);
  }
  const wrongVotes=initial(n);wrongVotes.finalVotes={T01:3,T02:5,T04:2};
  await post(admin,wrongVotes,400,"outsideTop3");
  panelState(await get(admin,n,"noWritesOnReject"),null,null);
  const race=await Promise.all([admin,root].map(async role=>{
    const result=await request({role,method:"POST",path:route,body:initial(n)});
    const status=result.status;checks.push({step:"concurrent",role,method:"POST",status});
    if(status===200) assert.equal(result.body.active.panelVersion,1);
    else noRaw(result.body,"concurrent");
    return status;
  }));
  assert.deepEqual(sorted(race),[200,409]);
  const v1=await get(admin,n,"readV1");panelState(v1,1,null);
  const p=v1.active;
  assert.equal(p.d1Cards.length,30);
  assert.equal(p.d1Cards.filter(c=>c.themeId==="T02").length,6);
  assert.deepEqual([...p.d1Cards].sort((a,b)=>a.cardNo-b.cardNo),[...fixture.d1Cards].sort((a,b)=>a.cardNo-b.cardNo));
  assert.deepEqual(p.top3,["T01","T02","T03"]);assert.deepEqual(p.finalVotes,{T01:3,T02:5,T03:2});
  assert.deepEqual(p.finalLeaders,["T02"]);assert.equal(p.finalStatus,"TUNGGAL");
  assert.deepEqual(p.runoffs,[{T03:6,T04:4}]);
  for(const id of p.top3) for(const [k,v] of Object.entries(fixture.detailByTheme[id]))
    assert.equal(p.notes.deepDiveNotes[id][k],v,"Catatan "+id+" "+k);
  await get("VISITOR",n,"visitor",403);
  for(const r of [...staff,"VISITOR"]) await act(r,n,1,"RATIFY",403,"cannotRatify");
  await act(leader,n,1,"CONFIRM_ORDER",403,"separateRoles");
  await act(leader,n,1,"RATIFY",400,"notConfirmed");
  await act(admin,n,1,"CONFIRM_ORDER",200,"confirm");
  await act(leader,n,1,"RATIFY",200,"ratify");
  panelState(await get(leader,n,"maskedHistory"),1,1);
  await act(leader,n,1,"REQUEST_REVISION",409,"immutable","Catatan sintetis");
  await act(leader,n,1,"RATIFY",409,"immutableAgain");
  const v2=initial(n,1);
  v2.runoffs=[{T03:4,T04:6}]; v2.finalVotes={T01:3,T02:5,T04:2};
  delete v2.notes.deepDiveNotes.T03;
  v2.notes.deepDiveNotes.T04={themeId:"T04",situasi:"Papan rusak",dampak:"Sulit membaca",dugaanPenyebab:"Usia",usulan:"Ganti papan",kategoriTindakLanjut:"B",pendapatBerbeda:"Coba perbaiki dahulu"};
  await post(root,v2,200,"draftV2");
  const pair=await get(leader,n,"readOfficialAndWorking");panelState(pair,2,1);
  assert.deepEqual(pair.active.top3,["T01","T02","T04"]);
  assert.deepEqual(pair.official.top3,["T01","T02","T03"]);
  await checkpoint({sessionId:n,active:2,official:1,step:"draftV2"});
  await act(leader,n,2,"REQUEST_REVISION",400,"reasonRequired");
  await act(leader,n,2,"REQUEST_REVISION",200,"revise","Periksa notulen");
  await act(leader,n,2,"RATIFY",400,"openRevision");
  const v3=initial(n,2);v3.finalVotes={T01:4,T02:4,T03:2};
  await post(admin,v3,200,"createV3");await act(admin,n,3,"CONFIRM_ORDER",200,"confirmV3");
  await act(leader,n,3,"RATIFY",200,"tie");
  const end=await get(leader,n,"officialV3");panelState(end,3,3);
  assert.equal(end.official.finalStatus,"SERI");assert.deepEqual(sorted(end.official.finalLeaders),["T01","T02"]);
  assert.equal(end.versions.find(v=>v.panelVersion===1).ratificationStatus,"RATIFIED");
  await checkpoint({sessionId:n,active:3,official:3,step:"officialV3"});
  const sp=initial(s);sp.simulation=false;
  await post(admin,sp,200,"authoritativeSimulation");
  await act(admin,s,1,"CONFIRM_ORDER",200,"confirmSimulation");
  await act(leader,s,1,"RATIFY",400,"noRatifiedSimulation");
  const simEnd=await get(leader,s,"simulationNoOfficial");
  panelState(simEnd,1,null);assert.equal(simEnd.active.simulation,true);
  await checkpoint({sessionId:s,active:1,official:null,step:"simulation"});
  return {checks,roles,checkpoints:["draftV2","officialV3","simulation"]};
}

// conn dari mysql2/promise. Jalankan juga pemeriksaan ekspor resmi dan kerja pada tahap draftV2.
export async function cekMysqlD2(conn,{sessionId,active,official,step}){
  const [rows]=await conn.execute(
    "SELECT panel_version, is_active_version, ratification_status, is_simulation FROM fgd_d2_panel_versions WHERE session_id = ? ORDER BY panel_version",
    [sessionId]
  );
  assert.deepEqual(rows.map(x=>x.panel_version),Array.from({length:active},(_,i)=>i+1));
  assert.deepEqual(rows.filter(x=>x.is_active_version===1).map(x=>x.panel_version),[active]);
  assert.deepEqual(rows.filter(x=>x.ratification_status==="RATIFIED").map(x=>x.panel_version),official===3?[1,3]:official===1?[1]:[]);
  assert.ok(rows.every(x=>x.is_simulation===(step==="simulation"?1:0)));
  return {step,active,official,rows:rows.length};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  console.error("NOT TESTED. Impor ujiApiD2 dari runner CI dan sediakan sesi, HTTP serta koneksi MySQL uji.");
  process.exitCode=1;
}
