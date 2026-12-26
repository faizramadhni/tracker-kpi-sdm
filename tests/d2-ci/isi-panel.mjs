// Playwright. Beri locator panel yang sudah dibuka dari halaman /fgd sesi kosong dengan N=10.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const sample=JSON.parse(readFileSync(new URL("./simulasi_30_kartu.json",import.meta.url),"utf8"));
const button=(p,name)=>p.getByRole("button",{name,exact:true});
const field=(p,name)=>p.getByPlaceholder(name,{exact:true});
export function panelAktif(page,sessionId){
  assert.ok(Number.isSafeInteger(sessionId)&&sessionId>0);
  return page.locator("h4").filter({hasText:new RegExp("Panel D1/D2.*Sesi #"+sessionId+"(?![0-9])")}).locator("../../..");
}
export async function isiPanel(p){
  await button(p,"Input Panel D1/D2").click();
  assert.equal(await field(p,"Nama tema").count(),0,"Sesi uji perlu panel baru");
  for(const [i,t] of sample.panel.entries()){
    await button(p,"Tambah Tema").click();
    const name=field(p,"Nama tema").nth(i);
    const row=name.locator("..");
    assert.equal(await row.locator("input[readonly]").inputValue(),t.id);
    await name.fill(t.name);
    await row.locator("select").nth(0).selectOption(t.aspect);
    await row.locator("select").nth(1).selectOption("RECORDED_VALUE");
    await field(row,"Stiker").fill(String(t.stickers));
  }
  for(const [i,t] of sample.d1Cards.entries()){
    await button(p,"Tambah Kartu D1").click();
    const text=field(p,"Isi kartu anonim").nth(i);
    const row=text.locator("..");
    await row.locator('input[type="number"]').fill(String(t.cardNo));
    await row.locator("select").nth(0).selectOption(t.color);
    await text.fill(t.text);
    await row.locator("select").nth(1).selectOption(t.themeId);
  }
  await p.getByLabel("Rekap stiker sudah dicek dua kali").check();
  await button(p,"Tambah Putaran").click();
  const vote=field(p,"kosong");
  await vote.nth(0).waitFor();
  assert.equal(await vote.count(),2);
  for(const [i,k] of ["T03","T04"].entries()){
    assert.ok((await vote.nth(i).locator("..").innerText()).includes(k));
    await vote.nth(i).fill(["4","6"][i]);
  }
  const final=field(p,"Jumlah suara");
  await final.nth(2).waitFor();
  assert.equal(await final.count(),3);
  const T04={situasi:"Papan ruang konsultasi rusak",dampak:"Jadwal sulit terbaca",dugaanPenyebab:"Papan sudah lama",usulan:"Ganti papan",kategoriTindakLanjut:"B"};
  for(const [i,k] of ["T01","T02","T04"].entries()){
    assert.ok((await final.nth(i).locator("..").innerText()).includes(k));
    await final.nth(i).fill(["3","5","2"][i]);
    const n=k==="T04"?T04:sample.detailByTheme[k];
    const box=field(p,"Situasi").nth(i).locator("..");
    assert.ok((await box.innerText()).includes(k));
    for(const [label,key] of [["Situasi","situasi"],["Dampak","dampak"],["Dugaan akar masalah","dugaanPenyebab"],["Usulan perbaikan","usulan"]]){
      await field(box,label).fill(n[key]);
    }
    await box.locator("select").selectOption(n.kategoriTindakLanjut);
  }
  await field(p,"Alasan pilihan akhir").fill(sample.notes.alasanPilihanAkhir);
  await field(p,"Catatan pemeriksaan fasilitator").fill(sample.notes.catatanFasilitator);
  await p.getByLabel("Rumusan akhir telah dikonfirmasi bersama peserta").check();
  await button(p,"Simpan Draf Versi Baru").click();
  await p.getByText(/Kerja:\s*v1\b/).waitFor();
}
export function periksaBacaUlang(data,{masked=false,ratified=false}={}){
  const v=data.active;
  assert.equal(v.panelVersion,1);assert.equal(v.participants,10);
  assert.equal(v.d1Cards.length,30);
  assert.deepEqual(v.runoffs,[{T03:4,T04:6}]);
  assert.deepEqual(v.top3,["T01","T02","T04"]);
  assert.deepEqual(v.finalVotes,{T01:3,T02:5,T04:2});
  assert.deepEqual(v.finalLeaders,["T02"]);
  const notes=v.notes.deepDiveNotes;
  assert.deepEqual(Object.keys(notes).sort(),["T01","T02","T04"]);
  assert.equal(notes.T04.situasi,"Papan ruang konsultasi rusak");
  if(masked){
    assert.equal(data.permissions.canEdit,false);
    assert.equal(data.permissions.canRatify,true);
    assert.equal(data.permissions.canViewUnredactedQuotes,false);
    const text=JSON.stringify(data);
    for(const c of sample.d1Cards)assert.ok(!text.includes(c.text),"Teks mentah terbaca");
  }else{
    for(const c of sample.d1Cards) assert.deepEqual(v.d1Cards.find(x=>x.cardNo===c.cardNo),c);
  }
  if(ratified)assert.equal(data.official?.ratificationStatus,"RATIFIED");
  return {cardCount:v.d1Cards.length,noteCount:Object.keys(notes).length,top3:v.top3,finalVotes:v.finalVotes,winner:v.finalLeaders[0]};
}
