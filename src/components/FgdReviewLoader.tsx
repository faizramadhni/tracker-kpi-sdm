'use client';

import {useState,useEffect} from 'react';
import type {ReviewSelection} from '../lib/fgd-review-snapshot';
import type {ReviewData} from '../lib/fgd-review';
import FgdEvidenceReview from './FgdEvidenceReview';

function useReviewUrl(url:string){
  const [s,set]=useState<{url:string;runs?:ReviewSelection[];data?:ReviewData;msg?:string;locked?:boolean}|null>(null);
  useEffect(()=>{
    const ac=new AbortController();
    const msg='Tinjauan belum dapat dibuka. Periksa akses dan pilihan versi.';
    fetch(url,{cache:'no-store',signal:ac.signal}).then(async res=>{
      const b=await res.json();
      if(ac.signal.aborted)return;
      if(!res.ok||b?.ok!==true) {
        if(res.status===403&&b?.code==='REVIEW_C_LOCKED'){
          set({url,locked:true,msg:'Tinjauan bukti terkunci sampai Gerbang C (protokol kerahasiaan) terpenuhi.'});
          return;
        }
        set({url,msg:res.status===409?'Bukti per segmen belum tersimpan pada versi ini.':
          res.status===422?'Sumber dan versi bukti tidak cocok. Data tidak ditampilkan.':msg});
        return;
      }
      set({url,runs:b.runs,data:b.data});
    }).catch(()=>{if(!ac.signal.aborted)set({url,msg})});
    return ()=>ac.abort();
  },[url]);
  return s?.url===url?s:null;
}

function Selected({run,canRead}:{run:ReviewSelection;canRead:boolean}){
  const s=useReviewUrl('/api/fgd/evidence-review?session_id='+run.sessionId+'&run_id='+run.runId);
  if(!s)return <p role="status">Memuat bukti…</p>;
  if(s.msg)return <p role="status">{s.msg}</p>;
  const d=s.data;
  if(!d||d.runKey!==run.runKey||d.sessionId!==run.sessionId||d.transcriptId!==run.transcriptId||
      d.transcriptVersion!==run.transcriptVersion||!Array.isArray(d.rows)||!Array.isArray(d.topics))
    return <p role="status">Pilihan versi berubah. Muat ulang daftar.</p>;
  return <FgdEvidenceReview data={d} expectedRunKey={run.runKey} sessionId={run.sessionId}
    transcriptId={run.transcriptId} transcriptVersion={run.transcriptVersion} canRead={canRead} loading={false}/>;
}

function RunList({items,canRead}:{items:ReviewSelection[];canRead:boolean}){
  const [key,choose]=useState('');
  if(!items.length)return <p>Belum ada analisis Native untuk sesi ini.</p>;
  const run=items.find(r=>r.runKey===key);
  return <div>
    <label>Versi analisis
      <select className="ml-2 max-w-full border rounded p-2" value={key} onChange={e=>choose(e.target.value)}>
        <option value="">Pilih versi</option>
        {items.map(r=><option key={r.runKey} value={r.runKey}>
          {r.simulation?'SIMULASI · ':''}Analisis v{r.version} · Transkrip v{r.transcriptVersion} · #{r.runId}
        </option>)}
      </select>
    </label>
    {run&&<Selected key={run.runKey} run={run} canRead={canRead}/>}
  </div>;
}

type LoaderProps={sessionId:number;canRead:boolean;executionUnlocked:boolean};
export default function FgdReviewLoader(p:LoaderProps){
  if(!p.canRead)return null;
  return <ReviewEntry key={p.sessionId} {...p}/>;
}

function ReviewEntry({sessionId,canRead,executionUnlocked}:LoaderProps){
  const [open,toggle]=useState(false), [epoch,bump]=useState(0);
  const button='rounded-md border px-3 py-1.5 text-sm';
  // Only version metadata is loaded up front. Detail is requested on selection.
  const s=useReviewUrl('/api/fgd/evidence-review?session_id='+sessionId+'&list=1&refresh='+epoch);
  if(!s)return <p role="status">Memeriksa akses tinjauan…</p>;
  if(s.msg||!Array.isArray(s.runs))return <p role="status" data-testid={s.locked?'review-c-locked':undefined}>
    {s.msg||'Daftar versi belum tersedia.'}
  </p>;
  const items=s.runs.filter(r=>r.sessionId===sessionId);
  return <section className="ui-card p-4 space-y-3 text-sm">
    <h3 className="font-semibold">Tinjauan Bukti SDM</h3>
    {!executionUnlocked&&<p data-testid="review-history-only">
      Gerbang C terpenuhi. Bukti yang tersimpan dapat dibaca tanpa menunggu penutupan survei (Gerbang D).
    </p>}
    <p>Panel ini hanya untuk membaca. Membuka versi tidak menjalankan analisis ulang atau mengubah pengesahan.</p>
    <button type="button" className={button} aria-expanded={open} onClick={()=>{if(!open)bump(n=>n+1);toggle(!open)}}>
      {open?'Tutup tinjauan':'Buka Tinjauan Bukti'}
    </button>
    {open&&<button type="button" className={button} onClick={()=>bump(n=>n+1)}>Muat ulang daftar</button>}
    {open&&<RunList key={sessionId+'-'+epoch} items={items} canRead={canRead}/>}
  </section>;
}
