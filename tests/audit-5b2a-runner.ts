/**
 * Isolated 5B.2A Comparison & 4-Metric Evaluation Runner (tests/audit-5b2a-runner.ts).
 * Generates:
 *   1. prediksi_5B2A.json (UTF-8, exact same contract as prediksi_5B1.json)
 *   2. Structured JSON diagnostics comparing 5B.1 vs 5B.2A
 */
import fs from "node:fs";
import path from "node:path";
import { classifySegmentNative, type StatementType } from "../src/lib/fgd-native-classifier";
import { DICTIONARY_VERSION } from "../src/lib/fgd-native-dictionary";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { TAXONOMY_VERSION } from "../src/lib/fgd-native-taxonomy";
import { splitTranscriptSegments } from "../src/lib/fgd-transcript-analyzer";
import type { AspectCode } from "../src/lib/fgd-ai-v2-types";

interface EvalCase {
  id: string;
  text: string;
  expectedAspect: AspectCode | "UNCLASSIFIED";
  expectedType: StatementType | "UNCLASSIFIED";
}

const EVAL_DATASET_64: EvalCase[] = [
  { id: "E01", text: "Sosialisasi surat edaran sering terlambat sampai ke unit.", expectedAspect: "O", expectedType: "PROBLEM" },
  { id: "E02", text: "Transparansi informasi keputusan yayasan sudah cukup baik.", expectedAspect: "O", expectedType: "POSITIVE" },
  { id: "E03", text: "Sebaiknya koordinasi antarunit dijadwalkan setiap bulan.", expectedAspect: "O", expectedType: "SUGGESTION" },
  { id: "E04", text: "Kami berharap mekanisme pengambilan keputusan lebih terbuka.", expectedAspect: "O", expectedType: "EXPECTATION" },
  { id: "E05", text: "Tata kelola dan SOP pengajuan kegiatan masih belum jelas.", expectedAspect: "O", expectedType: "PROBLEM" },
  { id: "E06", text: "Arahan pimpinan saat rapat koordinasi sudah jelas.", expectedAspect: "O", expectedType: "POSITIVE" },
  { id: "E07", text: "Perlakuan berbeda antar bagian dirasa tidak adil.", expectedAspect: "O", expectedType: "PROBLEM" },
  { id: "E08", text: "Indak jaleh pengumuman kebijakan baru ko.", expectedAspect: "O", expectedType: "PROBLEM" },
  { id: "E09", text: "Tugas berlebihan membuat persiapan mengajar keteteran.", expectedAspect: "P", expectedType: "PROBLEM" },
  { id: "E10", text: "Distribusi pekerjaan di tim kami sudah rapi dan lancar.", expectedAspect: "P", expectedType: "POSITIVE" },
  { id: "E11", text: "Mohon uraian tugas wali kelas diperjelas kembali.", expectedAspect: "P", expectedType: "SUGGESTION" },
  { id: "E12", text: "Pengisian laporan harian di SIMAK terasa berat saat akhir pekan.", expectedAspect: "P", expectedType: "PROBLEM" },
  { id: "E13", text: "Libur semester kemarin sangat membantu memulihkan tenaga.", expectedAspect: "P", expectedType: "POSITIVE" },
  { id: "E14", text: "Kerjaan di TU numpuk bgt karena rangkap tugas.", expectedAspect: "P", expectedType: "PROBLEM" },
  { id: "E15", text: "Kami berharap jadwal jam mengajar bisa lebih seimbang.", expectedAspect: "P", expectedType: "EXPECTATION" },
  { id: "E16", text: "Kalo bisa form laporan harian disederhanakan.", expectedAspect: "P", expectedType: "SUGGESTION" },
  { id: "E17", text: "Overload di jam kerja membuat kami kelelahan.", expectedAspect: "P", expectedType: "PROBLEM" },
  { id: "E18", text: "Finger presensi pagi hari berjalan lancar.", expectedAspect: "P", expectedType: "POSITIVE" },
  { id: "E19", text: "Kami berharap ada pelatihan tahsin lanjutan semester depan.", expectedAspect: "K", expectedType: "EXPECTATION" },
  { id: "E20", text: "Program onboarding bagi pegawai baru sudah baik.", expectedAspect: "K", expectedType: "POSITIVE" },
  { id: "E21", text: "Jenjang karier pegawai kontrak masih belum jelas.", expectedAspect: "K", expectedType: "PROBLEM" },
  { id: "E22", text: "Sebaiknya diadakan workshop peningkatan kompetensi diniyah.", expectedAspect: "K", expectedType: "SUGGESTION" },
  { id: "E23", text: "Pembinaan dari koordinator sangat membantu perkembangan kami.", expectedAspect: "K", expectedType: "POSITIVE" },
  { id: "E24", text: "Kesempatan promosi dan sertifikasi masih terbatas.", expectedAspect: "K", expectedType: "PROBLEM" },
  { id: "E25", text: "Pelatiahn operator unit belum pernah dijadwalkan.", expectedAspect: "K", expectedType: "PROBLEM" },
  { id: "E26", text: "Diklat kompetensi tahfizh perlu ditambah tahun ini.", expectedAspect: "K", expectedType: "SUGGESTION" },
  { id: "E27", text: "Evaluasi kompetensi tahunan mungkin berubah bulan depan.", expectedAspect: "K", expectedType: "UNCERTAIN" },
  { id: "E28", text: "Jaringan internet dan wifi di gedung baru sering lambat.", expectedAspect: "L", expectedType: "PROBLEM" },
  { id: "E29", text: "Suasana kerja sama tim di sekolah sangat kompak dan nyaman.", expectedAspect: "L", expectedType: "POSITIVE" },
  { id: "E30", text: "AC ruangan guru rusak sehingga terasa panas.", expectedAspect: "L", expectedType: "PROBLEM" },
  { id: "E31", text: "Perlu ditambah kanopi di area parkir kendaraan.", expectedAspect: "L", expectedType: "SUGGESTION" },
  { id: "E32", text: "Kebersihan lingkungan kerja dan toilet sudah baik.", expectedAspect: "L", expectedType: "POSITIVE" },
  { id: "E33", text: "Hubungan dengan atasan maupun musyrifah terasa nyaman.", expectedAspect: "L", expectedType: "POSITIVE" },
  { id: "E34", text: "Kami berharap keamanan gerbang belakang lebih diperhatikan.", expectedAspect: "L", expectedType: "EXPECTATION" },
  { id: "E35", text: "Meja dan kursi di ruang guru masih kurang.", expectedAspect: "L", expectedType: "PROBLEM" },
  { id: "E36", text: "Konflik kerja internal sempat menghambat pekerjaan.", expectedAspect: "L", expectedType: "PROBLEM" },
  { id: "E37", text: "Ketepatan pembayaran gaji pokok setiap bulan sudah lancar.", expectedAspect: "B", expectedType: "POSITIVE" },
  { id: "E38", text: "Tunjangan hafalan dan tunjangan kompetensi belum sesuai harapan.", expectedAspect: "B", expectedType: "PROBLEM" },
  { id: "E39", text: "Mohon besaran uang makan dan transportasi ditinjau ulang.", expectedAspect: "B", expectedType: "SUGGESTION" },
  { id: "E40", text: "Slip gaji tidak ada masalah dan sudah jelas.", expectedAspect: "B", expectedType: "POSITIVE" },
  { id: "E41", text: "Gaji alun masuak sampai tanggal lima bulan ini.", expectedAspect: "B", expectedType: "PROBLEM" },
  { id: "E42", text: "Insentif piket tambahan dirasa masih kurang.", expectedAspect: "B", expectedType: "PROBLEM" },
  { id: "E43", text: "Kami berharap tunjangan kinerja lebih adil.", expectedAspect: "B", expectedType: "EXPECTATION" },
  { id: "E44", text: "Tunjangn kesehatan BPJS sangat membantu keluarga.", expectedAspect: "B", expectedType: "POSITIVE" },
  { id: "E45", text: "Skema bonus akhir tahun belum pasti apakah ada.", expectedAspect: "B", expectedType: "UNCERTAIN" },
  { id: "E46", text: "Kajian pegawai rutin menguatkan nilai-nilai Islam dan ukhuwah.", expectedAspect: "N", expectedType: "POSITIVE" },
  { id: "E47", text: "Komitmen organisasi kami terhadap visi dan misi yayasan tetap kuat.", expectedAspect: "N", expectedType: "POSITIVE" },
  { id: "E48", text: "Budaya PINTAR perlu disosialisasikan lagi ke pegawai baru.", expectedAspect: "N", expectedType: "SUGGESTION" },
  { id: "E49", text: "Nilai dakwah membuat kami merasa pekerjaan penuh amanah.", expectedAspect: "N", expectedType: "POSITIVE" },
  { id: "E50", text: "Loyalitas tim terjaga meski menghadapi banyak kendala.", expectedAspect: "N", expectedType: "POSITIVE" },
  { id: "E51", text: "Kami berharap pembinaan nilai PINTAR lebih rutin.", expectedAspect: "N", expectedType: "EXPECTATION" },
  { id: "E52", text: "Adab dan etika komunikasi perlu terus dijaga.", expectedAspect: "N", expectedType: "SUGGESTION" },
  { id: "E53", text: "Keselarasan nilai di unit masih kurang terasa.", expectedAspect: "N", expectedType: "PROBLEM" },
  { id: "E54", text: "Macet di jalan menuju lokasi sering membuat terlambat.", expectedAspect: "X", expectedType: "PROBLEM" },
  { id: "E55", text: "Transportasi umum ke arah kampus masih terbatas.", expectedAspect: "X", expectedType: "PROBLEM" },
  { id: "E56", text: "Aturan pemerintah daerah berubah mendadak tahun ini.", expectedAspect: "X", expectedType: "PROBLEM" },
  { id: "E57", text: "Urusan keluarga di rumah kadang memengaruhi fokus.", expectedAspect: "X", expectedType: "UNCERTAIN" },
  { id: "E58", text: "Rapat dimulai pukul delapan pagi di ruang serbaguna.", expectedAspect: "UNCLASSIFIED", expectedType: "UNCLASSIFIED" },
  { id: "E59", text: "Daftar hadir sudah dibagikan sebelum sesi dimulai.", expectedAspect: "UNCLASSIFIED", expectedType: "UNCLASSIFIED" },
  { id: "E60", text: "Peserta duduk melingkar sesuai kelompok masing-masing.", expectedAspect: "UNCLASSIFIED", expectedType: "UNCLASSIFIED" },
  { id: "E61", text: "Awak hadir tepat waktu saat acara berlangsung.", expectedAspect: "UNCLASSIFIED", expectedType: "UNCLASSIFIED" },
  { id: "E62", text: "Tidak ada yang ingin ditambahkan lagi pada sesi ini.", expectedAspect: "UNCLASSIFIED", expectedType: "UNCLASSIFIED" },
  { id: "E63", text: "Terima kasih atas kehadirannya hari ini.", expectedAspect: "UNCLASSIFIED", expectedType: "UNCLASSIFIED" },
  { id: "E64", text: "Sesi diskusi ditutup dengan doa bersama.", expectedAspect: "UNCLASSIFIED", expectedType: "UNCLASSIFIED" },
];

function computeFourMetrics(mode: "PRE_RECON" | "POST_RECON") {
  let m1Tp = 0, m1Fp = 0, m1Fn = 0, m1Tn = 0;
  let m2Tp = 0, m2Fp = 0, m2Fn = 0, m2Tn = 0;
  let covTop1 = 0, covTop2 = 0, covAll = 0, extraCandidates = 0;
  let m4Tp = 0, m4Fp = 0, m4Fn = 0, m4ExactSets = 0;
  let needsReview = 0, wrongWithoutReview = 0;

  for (let i = 0; i < EVAL_DATASET_64.length; i++) {
    const c = EVAL_DATASET_64[i];
    let pairs: Array<{ aspect: AspectCode; type: StatementType; needsReview: boolean }> = [];
    if (mode === "PRE_RECON") {
      const res = classifySegmentNative(i + 1, c.text);
      pairs = res.findings.map((f) => ({
        aspect: f.aspectCode,
        type: f.statementType,
        needsReview: f.classificationStrength === "REVIEW_REQUIRED" || f.classificationStrength === "WEAK",
      }));
    } else {
      const s1 = runNativeSystem1({
        sessionId: 1,
        transcriptId: 1,
        transcriptVersion: 1,
        segments: [{ seq: i + 1, text: c.text }],
      });
      pairs = s1.reconciledThemes.map((t) => ({
        aspect: t.aspectCode,
        type: t.dominantStatementType,
        needsReview: t.classificationStrength === "REVIEW_REQUIRED" || t.classificationStrength === "WEAK",
      }));
    }

    const pred0Aspect = pairs[0]?.aspect ?? "UNCLASSIFIED";
    const pred0Type = pairs[0]?.type ?? "UNCLASSIFIED";
    const reviewFlag = pairs.length === 0 || pairs.some((p) => p.needsReview);
    if (reviewFlag) needsReview += 1;

    // Metric 1: Aspect at rank 1
    if (c.expectedAspect === "UNCLASSIFIED") {
      if ((pred0Aspect as string) === "UNCLASSIFIED") m1Tn += 1;
      else m1Fp += 1;
    } else {
      if ((pred0Aspect as string) === c.expectedAspect) m1Tp += 1;
      else if ((pred0Aspect as string) === "UNCLASSIFIED") m1Fn += 1;
      else { m1Fp += 1; m1Fn += 1; }
    }

    // Metric 2: Aspect:Type pair at rank 1 (wrong type on right aspect = 1 FP + 1 FN)
    let isExactRank1 = false;
    if (c.expectedAspect === "UNCLASSIFIED") {
      if ((pred0Aspect as string) === "UNCLASSIFIED") { m2Tn += 1; isExactRank1 = true; }
      else m2Fp += 1;
    } else {
      if ((pred0Aspect as string) === c.expectedAspect && (pred0Type as string) === c.expectedType) {
        m2Tp += 1;
        isExactRank1 = true;
      } else if ((pred0Aspect as string) === "UNCLASSIFIED") {
        m2Fn += 1;
      } else {
        m2Fp += 1;
        m2Fn += 1;
      }
    }
    if (!isExactRank1 && !reviewFlag) wrongWithoutReview += 1;

    // Metric 3: Candidate coverage (57 labeled cases)
    if (c.expectedAspect !== "UNCLASSIFIED") {
      if ((pred0Aspect as string) === c.expectedAspect) covTop1 += 1;
      if (pairs.slice(0, 2).some((p) => p.aspect === c.expectedAspect)) covTop2 += 1;
      if (pairs.some((p) => p.aspect === c.expectedAspect)) covAll += 1;
      extraCandidates += Math.max(0, pairs.length - 1);
    }

    // Metric 4: Full unique Aspect:Type set per input (against primary single-label reference)
    const predSet = new Set(pairs.map((p) => `${p.aspect}:${p.type}`));
    const expSet = c.expectedAspect === "UNCLASSIFIED" ? new Set<string>() : new Set([`${c.expectedAspect}:${c.expectedType}`]);
    for (const p of predSet) {
      if (expSet.has(p)) m4Tp += 1;
      else m4Fp += 1;
    }
    for (const e of expSet) {
      if (!predSet.has(e)) m4Fn += 1;
    }
    if (predSet.size === expSet.size && [...predSet].every((x) => expSet.has(x))) {
      m4ExactSets += 1;
    }
  }

  const prf = (tp: number, fp: number, fn: number) => {
    const p = tp + fp > 0 ? tp / (tp + fp) : 0;
    const r = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;
    return { tp, fp, fn, precision: Number(p.toFixed(4)), recall: Number(r.toFixed(4)), f1: Number(f1.toFixed(4)) };
  };

  return {
    mode,
    metric1_aspect_rank1: { ...prf(m1Tp, m1Fp, m1Fn), tn_unclassified: m1Tn },
    metric2_pair_rank1: { ...prf(m2Tp, m2Fp, m2Fn), tn_unclassified: m2Tn },
    metric3_coverage_57: {
      top1: covTop1,
      top2: covTop2,
      all: covAll,
      extraCandidates,
    },
    metric4_micro_set_64: {
      ...prf(m4Tp, m4Fp, m4Fn),
      exactSetCount: m4ExactSets,
      exactSetPct: Number(((m4ExactSets / 64) * 100).toFixed(2)),
    },
    needsReview,
    wrongWithoutReview,
  };
}

// 72 synthetic inputs -> prediksi_5B2A.json
const U72_INPUTS: Array<{ id: string; text: string }> = [
  { id: "U01", text: "Pendampingan setelah pelatihan sangat membantu saya menguasai teknik mengajar." },
  { id: "U02", text: "Perubahan kebijakan yayasan baru disampaikan sesudah tanggal berlakunya." },
  { id: "U03", text: "Saya puas dengan uang makan, tapi pembagian jam mengajar belum adil." },
  { id: "U04", text: "Uang makan sekarang nggak cukup buat sekali makan siang." },
  { id: "U05", text: "Kerjaan numpuk terus sampai harus dibawa pulang tiap malam." },
  { id: "U06", text: "Tugas tambahan banyak bana, jam karajo indak cukup." },
  { id: "U07", text: "Jobdesk saya makin jelas, nggak tumpang tindih lagi." },
  { id: "U08", text: "Rekan kerja saling membantu sehingga suasana tim terasa nyaman." },
  { id: "U09", text: "Nilai amanah yang kita sepakati sering diabaikan dalam praktik sehari-hari." },
  { id: "U10", text: "Pembayaran tunjangan kompetensi terlambat selama dua bulan." },
  { id: "U11", text: "Pelatihan PembaTIK dilaksanakan dalam dua pertemuan." },
  { id: "U12", text: "Uang transport belum mencukupi, sedangkan pembayaran gaji pokok selalu tepat waktu dan memuaskan." },
  { id: "U13", text: "Komunikasi kebijakan kini sangat jelas. Saya berharap bisa ikut pelatihan tahsin lanjutan." },
  { id: "U14", text: "Penerangan ruang kerja terlalu redup sehingga tulisan sulit dibaca." },
  { id: "U15", text: "Sebaiknya tugas administrasi kelas dibagi secara bergiliran." },
  { id: "U16", text: "Nilai amanah acok disebut, tapi alun diamalkan dalam keseharian kito." },
  { id: "U17", text: "Dalam orientasi dijelaskan enam nilai budaya PINTAR yayasan." },
  { id: "U18", text: "Kesempatan promosi jabatan sangat terbatas. Saya puas dengan besaran tunjangan hafalan." },
  { id: "U19", text: "Pelatihan kemarin pas banget sama kebutuhan kami di kelas." },
  { id: "U20", text: "Bukan uang makannya yang kurang, melainkan waktu istirahat kami yang terlalu singkat." },
  { id: "U21", text: "Tunjangan alun masuak juo, padahal tanggal bayarnyo lah lewat." },
  { id: "U22", text: "Koordinasi antarunit sekarang udah lancar, alhamdulillah." },
  { id: "U23", text: "Soal kesempatan promosi jabatan, saya belum bisa menilai." },
  { id: "U24", text: "Sebaiknya ventilasi ruang guru diperbaiki sebelum semester depan." },
  { id: "U25", text: "Informasi kebijakan sering simpang siur. Sebaiknya slip gaji merinci setiap tunjangan." },
  { id: "U26", text: "Slip gaji mencantumkan gaji pokok dan tunjangan transportasi." },
  { id: "U27", text: "Ruang kerja kami berada di lantai dua gedung sekolah." },
  { id: "U28", text: "Sebaiknya materi pelatihan disusun berdasarkan kebutuhan setiap jabatan." },
  { id: "U29", text: "Sebaiknya tunjangan hafalan dicantumkan terpisah pada slip gaji." },
  { id: "U30", text: "Budaya PINTAR cuma jadi hafalan, praktiknya masih jauh." },
  { id: "U31", text: "Belum jelas." },
  { id: "U32", text: "Saya bangga bekerja di yayasan karena nilai Islamnya selaras dengan prinsip hidup saya." },
  { id: "U33", text: "Tugas harian kami mencakup pencatatan kehadiran dan penyusunan jadwal kelas." },
  { id: "U34", text: "Kami berharap ada jalur resmi untuk menyampaikan aspirasi kepada pengurus." },
  { id: "U35", text: "Saya makin betah karena visi dakwah yayasan cocok banget dengan nilai yang saya pegang." },
  { id: "U36", text: "Surat edaran kebijakan yayasan dibacakan pada rapat hari Senin." },
  { id: "U37", text: "Saya berharap ada waktu khusus dalam jam kerja untuk menyiapkan bahan ajar." },
  { id: "U38", text: "Dua laporan dengan isi sama harus diketik ulang sehingga beban administrasi bertambah." },
  { id: "U39", text: "Ndak ado masalah jo tunjangan, tapi pembagian karajo alun adil." },
  { id: "U40", text: "Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat. Pembayaran uang makan sering terlambat." },
  { id: "U41", text: "Ruang kerja sekarang bersih banget dan nyaman dipakai." },
  { id: "U42", text: "Uraian tugas saya sudah jelas, tetapi beban pekerjaan masih terlalu berat." },
  { id: "U43", text: "Ruang pelatihan terlalu sempit, tetapi materi pengembangan kompetensinya sangat bermanfaat." },
  { id: "U44", text: "Uang transportasi yang baru sangat membantu biaya perjalanan saya." },
  { id: "U45", text: "Saya berharap nilai peduli dan ramah semakin hidup dalam keseharian kita." },
  { id: "U46", text: "Sebaiknya setiap surat edaran menyertakan ringkasan perubahan kebijakan." },
  { id: "U47", text: "Di gedung pertama fasilitas kerja memadai. Di gedung kedua ruang guru masih bocor." },
  { id: "U48", text: "Pembayaran uang makan sering terlambat." },
  { id: "U49", text: "Gaji sekarang selalu masuk tepat waktu, saya puas." },
  { id: "U50", text: "Silakan tulis satu usulan pada kartu biru, lalu masukkan ke kotak." },
  { id: "U51", text: "Sebaiknya kita berbagi contoh perilaku amanah setiap pekan. Jam mengajar saya terlalu padat." },
  { id: "U52", text: "Pembagian piket sudah adil. Pembagian piket sama sekali belum adil." },
  { id: "U53", text: "Kami berharap besaran uang makan bisa disesuaikan tahun depan." },
  { id: "U54", text: "Penjelasan kebijakan dari yayasan sangat transparan dan mudah kami pahami." },
  { id: "U55", text: "Dari pengalaman berangkat ke sekolah, saya ingin mengusulkan agar pengelola angkutan kota menambah rute bus umum ke kawasan ini." },
  { id: "U56", text: "Info aturan baru suka beda antara grup unit dan surat yayasan, bikin bingung." },
  { id: "U57", text: "Udah lama kerja di sini tapi jalur promosi jabatan masih membingungkan." },
  { id: "U58", text: "Saya berharap bisa mengikuti sertifikasi tahfizh tahun depan." },
  { id: "U59", text: "Rekan kerja saya sangat suportif, tetapi koordinasi antarunit masih buruk." },
  { id: "U60", text: "Kami berharap tersedia ruang istirahat pegawai yang lebih tenang." },
  { id: "U61", text: "Tidak ada kendala pada ketepatan pembayaran gaji bulan ini." },
  { id: "U62", text: "Pembinaan guru baru sangat membantu. Sayangnya tugas administrasi saya makin berat." },
  { id: "U63", text: "Jenjang karier di siko alun jaleh sampai kini." },
  { id: "U64", text: "Internet di ruang TU sering putus, susah buka SIMAK." },
  { id: "U65", text: "Sebaiknya setiap pekan kita membahas satu contoh penerapan budaya PINTAR." },
  { id: "U66", text: "Dulu pelatihan sering dibatalkan. Sejak semester baru pelatihan berjalan baik dan teratur." },
  { id: "U67", text: "Kesempatan mengikuti pelatihan tahsin belum merata di antara para pengajar." },
  { id: "U68", text: "Aturan baru tu alun jaleh, penjelasan dari yayasan indak sampai ka unit kami." },
  { id: "U69", text: "Saya bangga dengan misi dakwah yayasan, namun ruang kerja kami sering bocor." },
  { id: "U70", text: "Pembagian tugas piket sekarang adil dan sesuai jam kerja." },
  { id: "U71", text: "Ruang guru paneh bana, kipas anginnyo rusak." },
  { id: "U72", text: "Ruang guru terasa pengap. Sebaiknya tambahkan ventilasi di sisi belakang." },
];

const VALID_ASPECTS = new Set(["O", "P", "K", "L", "B", "N", "X"]);
const VALID_TYPES = new Set(["PROBLEM", "POSITIVE", "SUGGESTION", "EXPECTATION", "NEUTRAL", "UNCERTAIN"]);

interface PredRecord {
  id: string;
  pred: string[];
  review: boolean;
  note: string;
  error: string | null;
}

const u72Preds: PredRecord[] = [];
for (const item of U72_INPUTS) {
  const segs = splitTranscriptSegments(item.text);
  const effectiveSegs = segs.length > 0 ? segs : [{ seq: 1, text: item.text.trim() }];
  const s1 = runNativeSystem1({
    sessionId: 999,
    transcriptId: 999,
    transcriptVersion: 1,
    segments: effectiveSegs,
  });

  const clauseFindings = s1.segmentOutcomes.flatMap((o) => o.findings);
  const uniquePairs: string[] = [];
  const seenPairs = new Set<string>();
  for (const f of clauseFindings) {
    if (VALID_ASPECTS.has(f.aspectCode) && VALID_TYPES.has(f.statementType)) {
      const pair = `${f.aspectCode}:${f.statementType}`;
      if (!seenPairs.has(pair)) {
        seenPairs.add(pair);
        uniquePairs.push(pair);
      }
    }
  }

  const subthemes = s1.reconciledThemes.map((t) => t.subthemeCode);
  const contradictionTopics = s1.reconciledThemes.filter((t) => t.possibleContradiction).map((t) => t.canonicalTopicId);
  const strengths = clauseFindings.map((f) => f.classificationStrength);

  const hasReviewFlag =
    s1.coverage.reviewRequiredSegments > 0 ||
    clauseFindings.some((f) => f.classificationStrength === "REVIEW_REQUIRED" || f.classificationStrength === "WEAK") ||
    uniquePairs.length === 0 ||
    contradictionTopics.length > 0 ||
    segs.length === 0;

  const noteParts: string[] = [];
  if (subthemes.length > 0) noteParts.push(`subtema=${subthemes.join(",")}`);
  noteParts.push(`topik=${s1.reconciledThemes.length}`);
  if (s1.coverage.rejectedClaimSegments > 0) noteParts.push("rejected_claim");
  if (s1.coverage.reviewRequiredSegments > 0) noteParts.push("review_required");
  if (contradictionTopics.length > 0) noteParts.push(`possible_contradiction=${contradictionTopics.join(",")}`);
  if (uniquePairs.length === 0) noteParts.push("unclassified");
  if (strengths.includes("WEAK")) noteParts.push("weak_candidate");

  u72Preds.push({
    id: item.id,
    pred: uniquePairs,
    review: hasReviewFlag,
    note: noteParts.join("; "),
    error: null,
  });
}

fs.writeFileSync(path.join(process.cwd(), "prediksi_5B2A.json"), JSON.stringify(u72Preds, null, 2), "utf8");

// Compare against prediksi_5B1.json
const oldPreds: PredRecord[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), "prediksi_5B1.json"), "utf8"));
const oldMap = new Map(oldPreds.map((x) => [x.id, x]));
const diffs = u72Preds
  .map((nw) => {
    const old = oldMap.get(nw.id)!;
    const samePred = JSON.stringify(old.pred) === JSON.stringify(nw.pred);
    const sameReview = old.review === nw.review;
    if (samePred && sameReview) return null;
    return { id: nw.id, oldPred: old.pred, newPred: nw.pred, oldReview: old.review, newReview: nw.review, newNote: nw.note };
  })
  .filter(Boolean);

console.log(
  JSON.stringify(
    {
      versions: { taxonomy: TAXONOMY_VERSION, dictionary: DICTIONARY_VERSION },
      metrics64_preRecon: computeFourMetrics("PRE_RECON"),
      metrics64_postRecon: computeFourMetrics("POST_RECON"),
      u72Summary: {
        total: u72Preds.length,
        errors: u72Preds.filter((x) => x.error !== null).length,
        empty: u72Preds.filter((x) => x.pred.length === 0).length,
        review: u72Preds.filter((x) => x.review).length,
        emptyAndReview: u72Preds.filter((x) => x.pred.length === 0 && x.review).length,
      },
      u72DiffsCount: diffs.length,
      u72Diffs: diffs,
    },
    null,
    2
  )
);
