// Untuk Playwright pada Next.js CI terisolasi. Tidak mengubah DB, peran atau isi panel.
// Satu pemantau per halaman, dipasang sebelum navigasi ke /fgd.
import assert from "node:assert/strict";

const log = new WeakMap();
const origin = "http://127.0.0.1:3000";
const pos = n => Number.isSafeInteger(n) && n > 0;
const list = (value) => value?.sessions ?? value?.data?.sessions;
const jsonUrl = (url) => { try { return new URL(url); } catch { return null; } };
const safePath = (p) => p === "/fgd" || p === "/login" ? p : "other";
const cleanPath = (u) => u?.pathname.replace(/\/+$/, "") || "/";
const type = e => ["TypeError","ReferenceError","TimeoutError","SyntaxError","RangeError"].includes(e?.name) ? e.name : "other";
const validStages = ["login","buka-fgd","pilih-awal","isi","reload","pilih-ulang","batal-pindah","pindah","kembali","konfirmasi","sahkan"];
const safePhase = n => validStages.includes(n) ? n : "lain";
function newState() {
  return {fgdGet:null,listSeen:false,targetInList:null,listed:null,panels:new Map(),errors:[],failed:0,consoleErrors:0};
}
export function pasangJejakD2(page,{role,sessionId,extractSessions=list}){
  assert.ok(["ADMIN","PIMPINAN"].includes(role) && pos(sessionId),"Peran atau sesi D2 CI tidak valid");
  if(log.has(page)) throw new Error("Pemantau D2 sudah dipasang di halaman ini");
  const x={role,seed:sessionId,stage:"login",state:newState(),pending:new Set()};
  log.set(page,x);
  page.on("pageerror",e=>{if(x.state.errors.length<4)x.state.errors.push(type(e));});
  page.on("console",m=>{if(m.type()==="error")x.state.consoleErrors++;});
  page.on("requestfailed",r=>{
    const u=jsonUrl(r.url());
    if(u?.origin===origin && ["/api/fgd","/api/fgd/d2-panel"].includes(cleanPath(u))) x.state.failed++;
  });
  page.on("response",r=>{
    const u=jsonUrl(r.url());
    if(u?.origin!==origin || r.request().method()!=="GET") return;
    const s=x.state;
    if(cleanPath(u)==="/api/fgd/d2-panel"){
      const id=Number(u.searchParams.get("session_id"));
      if(pos(id)) s.panels.set(id,r.status());
    }
    if(cleanPath(u)!=="/api/fgd") return;
    s.fgdGet=r.status();
    if(!r.ok())return;
    const pending=Promise.resolve().then(async()=>{
      const rows=extractSessions(await r.json());
      if(!Array.isArray(rows))return;
      s.listSeen=true;
      s.listed=rows.length;
      s.targetInList=rows.some(row=>Number(row?.id)===x.seed);
    }).catch(()=>{}).finally(()=>x.pending.delete(pending));
    x.pending.add(pending);
  });
}
export function tahapD2(page,stage){
  const x=log.get(page);
  if(!x)throw new Error("Pasang pemantau sebelum membuka halaman D2");
  x.stage=safePhase(stage);
  if(["reload","buka-fgd"].includes(x.stage))x.state=newState();
}
function controls(page,id){
  const byId=page.locator('[data-testid="fgd-session-'+id+'"]:visible');
  const panel=page.locator('[data-testid="d2-panel-'+id+'"]:visible');
  const ready=page.locator('[data-testid="d2-panel-'+id+'"][data-ready="yes"]:visible');
  const tab=page.getByRole("button",{name:/^Analisis Tema(?:\s*\(\s*\d+\s*\)|\s+\d+)?$/i});
  return {byId,panel,ready,tab};
}
async function snapshot(page,id,step,err){
  const x=log.get(page),s=x.state;
  let timer;
  try{
    await Promise.race([Promise.allSettled([...x.pending]),new Promise(resolve=>{timer=setTimeout(resolve,500);})]);
  }finally{clearTimeout(timer);}
  const {byId,panel,ready,tab}=controls(page,id);
  const count=async loc=>{try{return await loc.count();}catch{return null;}};
  const [tabs,buttons,pickers,panels,readyPanels]=await Promise.all([
    count(tab),count(byId),count(page.locator('[data-testid^="fgd-session-"]:visible')),count(panel),count(ready)]);
  return {role:x.role,phase:x.stage,step,id,seed:x.seed,route:safePath(cleanPath(jsonUrl(page.url()))),
    fgdGet:s.fgdGet,listSeen:s.listSeen,listed:s.listed,seedInList:s.targetInList,panelGet:s.panels.get(id)??null,
    tabs,pickers,buttons,panels,readyPanels,pageErrors:s.errors,consoleErrors:s.consoleErrors,failed:s.failed,error:type(err)};
}
export async function pilihSesiD2(page,id,{attemptOnly=false,stage}={}){
  const x=log.get(page);
  if(!x||!pos(id))throw new Error("Penghubung atau ID sesi belum valid");
  if(stage) tahapD2(page,stage);
  else if(attemptOnly) x.stage="batal-pindah";
  else if(x.stage==="reload") x.stage="pilih-ulang";
  else if(x.stage==="buka-fgd"||x.stage==="login") x.stage="pilih-awal";
  else x.stage=id===x.seed?"kembali":"pindah";
  let step="route";
  try{
    const u=jsonUrl(page.url());
    assert.ok(u?.origin===origin && cleanPath(u)==="/fgd","Halaman CI FGD tidak aktif");
    const {byId,panel,ready,tab}=controls(page,id);
    const limit=Date.now()+15000;
    const left=()=>({timeout:Math.max(1,limit-Date.now())});
    const visible=async loc=>loc.waitFor({state:"visible",...left()});
    const unique=async loc=>assert.equal(await loc.count(),1,"Kontrol UI tidak unik");
    if(attemptOnly){
      step="dialog";
      await visible(byId);await unique(byId);await byId.click(left());
      return; // Pemanggil memeriksa bahwa dialog dibatalkan dan nilai lokal tetap ada.
    }
    if(!await panel.count() && !await byId.count()){
      step="tab";
      await visible(tab);await unique(tab);
      if(!await panel.count() && !await byId.count()) await tab.click(left());
    }
    step="picker";
    // OR dipakai untuk menunggu panel yang sudah aktif atau tombol sesi.
    // Seluruh locator di sini hanya memilih elemen yang terlihat.
    await visible(panel.or(byId).first());
    if(!await panel.count()){
      step="click";
      await unique(byId);await byId.click(left());
    }
    step="panel-ready";
    await visible(ready);await unique(ready);
    step="panel-identity";
    await unique(panel);
    const status=x.state.panels.get(id);
    if(status!==undefined) assert.equal(status,200,"GET panel tidak berhasil");
    console.info("[D2_NAV_OK]",JSON.stringify({role:x.role,phase:x.stage,id,panelGet:status??null}));
  }catch(err){
    const diagnostic=await snapshot(page,id,step,err);
    console.error("[D2_NAV_FAIL]",JSON.stringify(diagnostic));
    throw new Error("D2 gagal di "+x.role+" / "+x.stage+" / "+step+". Periksa D2_NAV_FAIL.");
  }
}
