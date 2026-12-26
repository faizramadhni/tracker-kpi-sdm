"""Pemeriksaan ekspor satu sesi dari HTTP. python baca-ekspor.py folder sessionId
Masukan official dan working masing-masing pdf, docx, xlsx. Gunakan folder baru."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json,re,sys
from zipfile import ZipFile
import fitz
from openpyxl import load_workbook

def must(ok,name):
    if not ok: raise ValueError("D2 tidak cocok pada "+name)
def norm(s):return ' '.join(str(s).split())
def checkcard(s,cards):
    small=norm(s).casefold()
    # Pindai seluruh dokumen, termasuk bagian yang mendahului panel D2.
    compact=''.join(small.split())
    for marker in ('d2-ci-sim','d2-ci-excl','d2-ci-unas','d2-ci-ui'):
        must(marker not in compact,'kode sesi lain')
    must(not any(norm(c['text']).casefold() in small for c in cards),"kerahasiaan kartu")
def compare(v,expected,label):
    must(v==expected,label)
    return v
def readtext(p,cards):
    if p.suffix=='.pdf':
        with fitz.open(p) as f:
            pages=[norm(pg.get_text()) for pg in f]
            must(pages and all(pages),"teks PDF")
            s=norm(' '.join(pages))
    else:
        with ZipFile(p) as z:
            must(z.testzip() is None,"CRC Word")
            for filename in z.namelist():
                if not filename.endswith('.xml'):continue
                root=ET.fromstring(z.read(filename))
                checkcard(''.join(root.itertext()),cards)
                txt=norm(' '.join(el.text or '' for el in root.iter() if el.tag.endswith('}t')))
                checkcard(txt,cards)
                if filename=='word/document.xml':s=txt
    checkcard(s,cards)
    title="Panel D2 & Voting Peserta"
    must(title in s,"bagian D2")
    # Hindari salah hitung jika daftar isi menyebut judul.
    panel=s.rsplit(title,1)[1]
    return panel
def check_file(p,sid,ver,cards):
    expected=['T01','T02','T03' if ver==1 else 'T04']
    badge='DISAHKAN' if ver==1 else 'DRAF'
    tie=(6,4) if ver==1 else (4,6)
    if p.suffix=='.xlsx':
        wb=load_workbook(p,read_only=True,data_only=False)
        try:
            for sheet in wb:
                for row in sheet.values:
                    checkcard(' '.join(str(v) for v in row if v!=None),cards)
            rows=list(wb['Panel D2 & Voting'].values)[1:]
        finally:wb.close()
        must(len(rows)==6,"jumlah baris")
        compare({r[4]:r[6] for r in rows},{'T01':9,'T02':7,'T03':5,'T04':5,'T05':3,'T06':1},'stiker')
        for r in rows:
            compare(r[0],f"Sesi #{sid}","ID sesi")
            compare(r[1],f"v{ver}","versi")
            compare(r[2],badge,"status")
            must("30/30" in r[3],"total")
            order=compare(re.findall(r'\((T\d+)\)',r[8]),expected,"urutan Excel")
            compare(re.findall(r'\((T\d+)\)\s*=\s*(\d+)',r[9]),[('T03',str(tie[0])),('T04',str(tie[1]))],"putaran")
            compare(r[10],"TUNGGAL","hasil")
            compare(dict(re.findall(r'\((T\d+)\)\s*=\s*(\d+)',r[11])),dict(zip(expected,'352')),'rekap')
            compare(r[12],"Akses pelatihan (T02)","pemenang")
        return int(rows[0][1][1:]),order
    s=readtext(p,cards)
    heads=re.findall(r'Sesi\s*#(\d+)\s*[—–-]\s*v(\d+)\s*\[([^\]]+)\]',s)
    compare(heads,[(str(sid),str(ver),badge)],"cakupan dan versi")
    must('30/30' in s and 'SIAP' in s,'status stiker')
    compare(dict(re.findall(r'\((T\d+)\)\s+(\d+)\s+(?:Ya|Tidak)',s)),
            dict(zip(['T01','T02','T03','T04','T05','T06'],'975531')),'stiker')
    compare(re.findall(r'\((T\d+)\)\s*=\s*(\d+)',s),[('T03',str(tie[0])),('T04',str(tie[1]))],"putaran")
    must(s.count('Urutan Pendalaman')==1 and s.count('Pemenang Pilihan Akhir')==1,'kelengkapan')
    seq=s.split('Urutan Pendalaman',1)[1].split('Rekap Pilihan Akhir',1)[0]
    order=compare(re.findall(r'\((T\d+)\)',seq),expected,"urutan PDF/DOCX")
    compare(dict(re.findall(r'\((T\d+)\)\s*:\s*(\d+)',s)),dict(zip(expected,'352')),'rekap')
    must("Pemenang Pilihan Akhir: Akses pelatihan (T02)" in s and "TUNGGAL" in s,"pemenang")
    return int(heads[0][1]),order
def run(folder,sid):
    must(sid>0,"ID sesi sintetis")
    cards=json.loads(Path(__file__).with_name('simulasi_30_kartu.json').read_text(encoding='utf-8-sig'))['d1Cards']
    result={}
    for ext in ('pdf','docx','xlsx'):
        a,top=check_file(folder/('official.'+ext),sid,1,cards)
        b,work=check_file(folder/('working.'+ext),sid,2,cards)
        result[ext]=dict(official=a,working=b,officialTop3=top,workingTop3=work,unexpectedSessions=0,rawCardsFound=0,semantic=True)
    return {**result,'status':'PASS'}
if __name__=='__main__':print(json.dumps(run(Path(sys.argv[1]),int(sys.argv[2]))))
