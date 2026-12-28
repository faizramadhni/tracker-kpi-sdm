// Penghubung ke tiga fungsi proyek. Impor ini sengaja wajib sebelum persiapan DB.
import {loginDanPilihSesi,pilihSesi,unduhLaporan} from "./koneksi-proyek.mjs";
import {tahapD2} from "./navigasi-d2.mjs";
import {isiPanel,panelAktif,periksaBacaUlang} from "./isi-panel.mjs";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
function local(baseUrl){assert.equal(baseUrl,"http://127.0.0.1:3000")}
export async function verifikasiEkspor(ctx){
  local(ctx.baseUrl);
  const dir=mkdtempSync(path.join(tmpdir(),"d2-actual-"));
  try{
    let python=process.platform==="win32"?"python":"python3";
    if(process.env.GITHUB_ACTIONS==="true"){
      assert.equal(process.platform,"linux");
      const venv=path.join(dir,"python-d2");
      execFileSync("python3",["-m","venv",venv],{stdio:"inherit",timeout:60000});
      python=path.join(venv,"bin","python");
      execFileSync(python,["-m","pip","install","--disable-pip-version-check","--only-binary=:all:","--retries","2",
        "PyMuPDF==1.26.6","openpyxl==3.1.5","et-xmlfile==2.0.0"],{stdio:"inherit",timeout:120000});
    }
    execFileSync(python,["-c","import fitz, openpyxl"],{timeout:30000});
    for (const [role,qs,status] of [
      ["ADMIN","session_id=0",400],
      ["ADMIN","session_id="+ctx.sessionId+"&session_id="+ctx.simSid,400],
      ["ADMIN","session_id="+ctx.excludedSid,404],
      ["ADMIN","session_id="+ctx.simSid,404],
      ["KOORDINATOR","session_id="+ctx.unassignedSid,404],
      ["STAF_SDM","session_id="+ctx.unassignedSid,404],
      ["VISITOR","session_id="+ctx.sessionId,403],
    ]){
      const out=await ctx.request({role,method:"GET",path:"/api/fgd/report-export?format=xlsx&mode=official&"+qs});
      assert.equal(out.status,status,"Cakupan ekspor tidak sesuai untuk "+role);
    }
    for(const mode of ["official","working"]){
      for(const format of ["pdf","docx","xlsx"]){
        const bytes=await unduhLaporan({...ctx,mode,format});
        assert.ok(Buffer.isBuffer(bytes)&&bytes.length>0,"Unduhan laporan gagal");
        writeFileSync(path.join(dir,mode+"."+format),bytes,{flag:"wx",mode:0o600});
      }
    }
    const read=fileURLToPath(new URL("./baca-ekspor.py",import.meta.url));
    return JSON.parse(execFileSync(python,[read,dir,String(ctx.sessionId)],{encoding:"utf8",timeout:45000}));
  }finally{rmSync(dir,{recursive:true,force:true})}
}
const btn=(p,name)=>p.getByRole("button",{name,exact:true});
async function baca(page,id){
  const r=await page.request.get("http://127.0.0.1:3000/api/fgd/d2-panel?session_id="+id,{maxRedirects:0});
  assert.equal(r.status(),200);const obj=await r.json();assert.equal(obj.sessionId,id);return obj;
}
async function act(page,p,buttonName){
  const [res]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname==="/api/fgd/d2-panel"&&r.request().method()==="PATCH"),
    btn(p,buttonName).click()
  ]);
  assert.equal(res.status(),200);await p.getByText(/Kerja:\s*v1\b/).waitFor();
}
async function cancelDialog(page,trigger){
  let seen=false;
  const listener=async d=>{seen=d.type()==="confirm";await d.dismiss()};
  page.once("dialog",listener);
  try{await trigger();assert.ok(seen,"Perubahan belum dilindungi dialog pembatalan")}
  finally{page.off("dialog",listener)}
}
export async function ujiBrowser({baseUrl,sessionId,otherSessionId,roles}){
  local(baseUrl);
  const {chromium}=await import("playwright");
  const browser=await chromium.launch({headless:true});
  async function open(role){
    const context=await browser.newContext();
    const page=await context.newPage();page.setDefaultTimeout(12000);
    const username=roles.find(pair=>pair[1]===role)?.[0];
    assert.ok(username);
    await loginDanPilihSesi(page,{baseUrl,role,username,sessionId});
    const p=panelAktif(page,sessionId);await p.waitFor();return [page,p];
  }
  try{
    const [admin,p]=await open("ADMIN");
    await isiPanel(p);
    tahapD2(admin,"reload");
    await admin.reload();
    await pilihSesi(admin,sessionId);
    await p.getByText(/Kerja:\s*v1\b/).waitFor();
    const read=await baca(admin,sessionId);
    assert.equal(read.permissions.canEdit,true);
    const observed=periksaBacaUlang(read);
    await btn(p,"Edit / Versi Baru D2").click();
    const note=p.getByPlaceholder("Alasan pilihan akhir",{exact:true});
    const draft="Perubahan sintetis belum disimpan";
    const savedNote = read.active.notes.alasanPilihanAkhir;
    assert.equal(await note.inputValue(),savedNote);
    assert.notEqual(savedNote,draft);
    await note.fill(draft);
    // Tutup menyembunyikan editor. Isian lokal masih belum disimpan.
    await btn(p,"Tutup Form D1/D2").click();
    await cancelDialog(admin,()=>btn(p,"Konfirmasi Urutan").click());
    await btn(p,"Edit / Versi Baru D2").click();
    assert.equal(await note.inputValue(),draft);
    assert.notEqual((await baca(admin,sessionId)).active.reviewStatus,"ORDER_CONFIRMED");
    await cancelDialog(admin,()=>pilihSesi(admin,otherSessionId,{attemptOnly:true}));
    assert.equal(await note.inputValue(),draft);
    await btn(p,"Batal").click();
    await btn(p,"Edit / Versi Baru D2").click();
    assert.equal(await note.inputValue(),savedNote,"Batal harus mengembalikan alasan tersimpan");
    await btn(p,"Batal").click();
    await pilihSesi(admin,otherSessionId);
    await panelAktif(admin,otherSessionId).waitFor();
    await pilihSesi(admin,sessionId);
    await p.getByText(/Kerja:\s*v1\b/).waitFor();
    assert.notEqual((await baca(admin,sessionId)).active.notes.alasanPilihanAkhir,draft);
    await act(admin,p,"Konfirmasi Urutan");
    assert.equal((await baca(admin,sessionId)).active.reviewStatus,"ORDER_CONFIRMED");
    const [lead,q]=await open("PIMPINAN");
    await btn(q,"Sahkan Hasil D2").waitFor();
    assert.equal(await btn(q,"Edit / Versi Baru D2").count(),0);
    assert.equal(await btn(q,"Konfirmasi Urutan").count(),0);
    periksaBacaUlang(await baca(lead,sessionId),{masked:true});
    await act(lead,q,"Sahkan Hasil D2");
    await q.getByText(/Resmi:\s*v1\b/).waitFor();
    periksaBacaUlang(await baca(lead,sessionId),{masked:true,ratified:true});
    return {status:"PASS",...observed,editor:"ADMIN",ratifier:"PIMPINAN",
      reloadOk:true,dirtyProtected:true,rawCardsMasked:true,sessionSwitchOk:true};
  }finally{await browser.close()}
}
