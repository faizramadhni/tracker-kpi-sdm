'use client';

import {useState} from 'react';
import {reviewFilters, type ReviewData} from '../lib/fgd-review';

type Props = {data:ReviewData|null; expectedRunKey:string; sessionId:number; transcriptId:number;
  transcriptVersion:number; canRead:boolean; loading:boolean};

export default function FgdEvidenceReview(p:Props) {
  const d=p.data;
  if(!p.canRead || p.loading || !d || d.sessionId!==p.sessionId || d.transcriptId!==p.transcriptId ||
    d.transcriptVersion!==p.transcriptVersion || !p.expectedRunKey || d.runKey!==p.expectedRunKey) return null;
  return <Body key={JSON.stringify([d.sessionId,d.transcriptId,d.transcriptVersion,d.runKey])} data={d}/>;
}

const pageSize=20;
const categories={EMPTY:'Tanpa kandidat',NEUTRAL:'Hanya netral',UNCERTAIN:'Belum pasti',DIRECTED:'Ada arah'};
function Body({data}:{data:ReviewData}) {
  const [q,search]=useState(''),[tab,filter]=useState(0),[page,go]=useState(0);
  const term=q.trim().toLowerCase(), rows=data.rows, accept=reviewFilters[tab][1];
  const ids=rows.map((_,i)=>i).filter(i=>{
    const r=rows[i];
    return accept(r)&&(!term || [r.text,...r.labels,...r.links.flatMap(m=>[m.topic,m.name])].join(' ').toLowerCase().includes(term));
  });
  const pages=Math.max(1,Math.ceil(ids.length/pageSize)), current=Math.min(page,pages-1);
  const button='rounded-md border px-3 py-1.5 text-sm disabled:opacity-40';
  return <section aria-label="Tinjauan bukti FGD" className="my-4 rounded-xl border bg-white p-4 text-sm text-slate-800">
    <h3 className="text-base font-semibold">Tinjauan bukti · Sesi {data.sessionId} · Transkrip v{data.transcriptVersion}</h3>
    <p className="my-2 text-slate-600">Setiap segmen dapat dibaca, termasuk pengantar dan pertanyaan. Prioritas peserta mengikuti panel D2. Hasil mesin tetap memerlukan peninjauan manusia.</p>
    <input type="search" aria-label="Cari dalam sesi" autoComplete="off" className="mb-2 w-full rounded-md border p-2"
      placeholder="Cari teks, nama tema atau kode" value={q} onChange={e=>{search(e.target.value);go(0)}}/>
    <div className="flex flex-wrap gap-2">
      {reviewFilters.map(([label,fn],i)=><button type="button" key={label} aria-pressed={i===tab}
        className={button+(i===tab?' bg-teal-800 text-white':'')} onClick={()=>{filter(i);go(0)}}>{label} · {rows.filter(fn).length}</button>)}
    </div>
    <p aria-live="polite" className="my-3">{ids.length} dari {rows.length} segmen cocok. Angka pada filter mencakup seluruh sesi dan dapat bertumpang tindih.</p>
    {ids.slice(current*pageSize,(current+1)*pageSize).map(i=>{
      const r=rows[i];
      return <article key={r.seq} data-seq={r.seq} className="border-t py-3 break-words">
        <h4 className="font-semibold">Segmen {r.seq}{r.line?' · Baris '+r.line:''} · {categories[r.category]}
          {r.flagged?' · Tanda tinjauan S1':''}{r.links.some(m=>m.humanFlag)?' · Tema perlu tinjauan S2':''}</h4>
        {i>0&&<p className="my-1 text-xs text-slate-500">Sebelum · {rows[i-1].text}</p>}
        <p className="my-2 whitespace-pre-wrap">{r.text}</p>
        {i+1<rows.length&&<p className="my-1 text-xs text-slate-500">Sesudah · {rows[i+1].text}</p>}
        {r.category==='EMPTY'&&<p className="text-amber-900">S1 belum mengelompokkan pernyataan ini. Periksa teks dan konteksnya.</p>}
        {!r.links.length&&<p className="text-slate-600">{r.logged?'Tercatat di log S2. ':''}Belum dirujuk sebagai bukti tema.</p>}
        {(!!r.labels.length||!!r.links.length)&&<details className="mt-2">
          <summary className="cursor-pointer text-teal-800">Kandidat S1 dan peran bukti S2</summary>
          <p>{r.labels.join(' · ')}</p>
          {r.links.map((m,k)=><p key={k}>{m.topic} · {m.name} · {m.role}{m.humanFlag?' · Perlu tinjauan tema':''}</p>)}
        </details>}
      </article>;
    })}
    {!ids.length&&<button type="button" className={button} onClick={()=>{search('');filter(0);go(0)}}>Tampilkan semua segmen</button>}
    {pages>1&&<div className="my-3 flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={!current} onClick={()=>go(current-1)}>Sebelumnya</button>
      <span>Halaman {current+1} / {pages}</span>
      <button type="button" className={button} disabled={current+1>=pages} onClick={()=>go(current+1)}>Berikutnya</button>
    </div>}
    <details className="mt-3 border-t pt-3">
      <summary className="cursor-pointer font-semibold">Pembanding survei untuk seluruh tema sesi ({data.topics.length})</summary>
      <p className="my-2">Angka Yayasan memberi konteks lintas unit. Angka tersebut tidak menentukan benar atau salahnya pengalaman peserta.</p>
      {data.topics.map(t=><div key={t.id} className="my-2 rounded-md bg-slate-50 p-2">
        <b>{t.id} · {t.name}</b><p>{t.context}</p>
      </div>)}
    </details>
  </section>;
}
