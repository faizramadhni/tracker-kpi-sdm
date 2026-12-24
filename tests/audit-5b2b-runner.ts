/**
 * Isolated Tahap 5B.2B Measurement Runner (tests/audit-5b2b-runner.ts).
 * Runs v1.1-native-s1 untouched (zero rule/dictionary/classifier edits).
 * Outputs:
 *   - audit_5B2B/paket_5B2B.json
 *   - audit_5B2B/trace_5B2B.json
 *   - scratch diagnostics JSON to stdout
 */
import fs from "node:fs";
import path from "node:path";
import { classifySegmentNative, type StatementType } from "../src/lib/fgd-native-classifier";
import { DICTIONARY_VERSION } from "../src/lib/fgd-native-dictionary";
import { runNativeSystem1 } from "../src/lib/fgd-native-system1";
import { TAXONOMY_VERSION } from "../src/lib/fgd-native-taxonomy";
import { splitTranscriptSegments } from "../src/lib/fgd-transcript-analyzer";
import { computeCrossSessionThemeRankingV2 } from "../src/lib/fgd-ranking";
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

const T36_INPUTS: Array<{ id: string; text: string }> = [
  { id: "T01", text: "Saya yakin pekan depan pekerjaan administrasi ini selesai sesuai jadwal." },
  { id: "T02", text: "Saya merasa yayasan sudah memperlakukan saya dengan baik selama ini." },
  { id: "T03", text: "Di sini, yang diajarkan yayasan tentang kejujuran juga kami praktikkan saat mengakui kekeliruan laporan." },
  { id: "T04", text: "Saya khawatir tahun depan tunjangan transport akan dikurangi." },
  { id: "T05", text: "Tunjangan bagi pengajar tahfizh bulan ini belum dibayarkan." },
  { id: "T06", text: "Waktu program yayasan hampir berhenti, tim kami terus mencari jalan sampai program itu berjalan lagi." },
  { id: "T07", text: "Saya mendapat amanah mengajar tiga kelas tambahan sehingga jam mengajar terlalu padat." },
  { id: "T08", text: "Amanah sering disabuik sabagai nilai yayasan, tapi alun dipraktikkan dalam karajo sahari-hari." },
  { id: "T09", text: "Melihat arah lembaga sekarang, saya optimis masa depan yayasan kita cerah." },
  { id: "T10", text: "Kalau melihat arah yayasan belakangan ini, saya pesimis dengan masa depannya." },
  { id: "T11", text: "Kerja sama antarpegawai kini lancar sejak kami berbagi jadwal piket." },
  { id: "T12", text: "Ambo bangga bisa karajo di yayasan ko." },
  { id: "T13", text: "Daya juang tim untuk memajukan lembaga kami semakin lemah." },
  { id: "T14", text: "Sikap ramah yang selalu diajarkan lembaga belum terlihat saat melayani wali murid." },
  { id: "T15", text: "Pelatihan PINTAR dibatalkan dua kali sehingga kami kehilangan kesempatan belajar." },
  { id: "T16", text: "Komitmen rekan-rekan untuk memajukan lembaga ini tetap kuat dalam keadaan sulit." },
  { id: "T17", text: "Tulisan nilai budaya di ruang layanan sulit dibaca karena lampunya redup." },
  { id: "T18", text: "Budaya ramah yang disepakati di lembaga ini sudah diterapkan setiap kali melayani tamu." },
  { id: "T19", text: "Ambo yakin yayasan awak ka makin maju di tahun-tahun nan ka datang." },
  { id: "T20", text: "Saya khawatir beberapa tahun lagi yayasan ini tidak mampu bertahan." },
  { id: "T21", text: "Kita memasang tulisan peduli di dinding, tetapi dalam praktiknya nilai itu sering diabaikan." },
  { id: "T22", text: "Target pekerjaan saya belum jelas karena atasan memberikan dua arahan berbeda." },
  { id: "T23", text: "Target lembaga belum tercapai, tetapi tim sudah berhenti berusaha sejak kendala pertama." },
  { id: "T24", text: "Saya yakin lima tahun lagi yayasan ini tetap maju meskipun tantangannya besar." },
  { id: "T25", text: "Masa depan karier saya di posisi ini belum jelas karena jalur promosi belum tersedia." },
  { id: "T26", text: "Nilai amanah yang diajarkan yayasan terlihat saat rekan mengembalikan seluruh sisa uang belanja." },
  { id: "T27", text: "Kendala tim kami hanya pada mesin fotokopi yang sering rusak." },
  { id: "T28", text: "Dulu saya percaya lembaga ini bisa bertahan. Sekarang keyakinan itu sudah hilang." },
  { id: "T29", text: "Buku panduan budaya yayasan dibagikan hari Senin." },
  { id: "T30", text: "Saya optimis tahun depan bisa naik jenjang jabatan di sini." },
  { id: "T31", text: "Nilai ujian kompetensi saya belum tampil di SIMAK." },
  { id: "T32", text: "Saya berkomitmen melunasi cicilan pribadi tepat waktu." },
  { id: "T33", text: "Teman-teman tetap berjuang mengejar target yayasan walau kegiatan sempat tertunda." },
  { id: "T34", text: "Saya puas dengan cara rekan satu tim menyelesaikan perselisihan." },
  { id: "T35", text: "Begitu ada hambatan, rekan-rekan langsung menyerah mengejar sasaran yayasan." },
  { id: "T36", text: "Program pelatihan tim tertunda karena jadwal pemateri bentrok." },
];

const VALID_ASPECTS = new Set(["O", "P", "K", "L", "B", "N", "X"]);
const VALID_TYPES = new Set(["PROBLEM", "POSITIVE", "NEUTRAL", "SUGGESTION", "EXPECTATION", "UNCERTAIN"]);

interface PredRecord {
  id: string;
  pred: string[];
  review: boolean;
  note: string;
  error: string | null;
}

// 1. 64-case detailed pre-recon vs post-recon analysis
const eval64Table = EVAL_DATASET_64.map((c, idx) => {
  const segs = splitTranscriptSegments(c.text);
  const effectiveSegs = segs.length > 0 ? segs : [{ seq: idx + 1, text: c.text }];

  // Pre-recon (direct classifySegmentNative)
  const preOut = classifySegmentNative(idx + 1, c.text);
  const preOrdered = preOut.findings.map((f) => `${f.aspectCode}:${f.statementType}(${f.canonicalTopicId})`);
  const preUnique: string[] = [];
  const seenPre = new Set<string>();
  for (const f of preOut.findings) {
    const p = `${f.aspectCode}:${f.statementType}`;
    if (!seenPre.has(p)) { seenPre.add(p); preUnique.push(p); }
  }
  const preReview =
    preOut.findings.length === 0 ||
    preOut.status === "REVIEW_REQUIRED" ||
    preOut.findings.some((f) => f.classificationStrength === "REVIEW_REQUIRED" || f.classificationStrength === "WEAK");

  // Post-recon (runNativeSystem1)
  const postOut = runNativeSystem1({
    sessionId: 1,
    transcriptId: 1,
    transcriptVersion: 1,
    segments: effectiveSegs,
  });
  const postOrdered = postOut.reconciledThemes.map(
    (t) => `${t.aspectCode}:${t.dominantStatementType}(${t.canonicalTopicId})`
  );
  const postUnique: string[] = [];
  const seenPost = new Set<string>();
  for (const t of postOut.reconciledThemes) {
    const p = `${t.aspectCode}:${t.dominantStatementType}`;
    if (!seenPost.has(p)) { seenPost.add(p); postUnique.push(p); }
  }
  const postReview =
    postOut.reconciledThemes.length === 0 ||
    postOut.coverage.reviewRequiredSegments > 0 ||
    postOut.reconciledThemes.some((t) => t.classificationStrength === "REVIEW_REQUIRED" || t.classificationStrength === "WEAK" || t.possibleContradiction);

  const expectedPair = c.expectedAspect === "UNCLASSIFIED" ? "UNCLASSIFIED" : `${c.expectedAspect}:${c.expectedType}`;
  const fpPairs = c.expectedAspect === "UNCLASSIFIED"
    ? preUnique
    : preUnique.filter((p) => p !== expectedPair);

  return {
    id: c.id,
    expected: expectedPair,
    preOrdered,
    preUnique,
    preReview,
    postOrdered,
    postUnique,
    postReview,
    rawFindingsCount: preOut.findings.length,
    uniquePairsCount: preUnique.length,
    duplicatePairsCollapsed: preOut.findings.length - preUnique.length,
    fpPairs,
  };
});

// 8 cases with aspect@1 right (54) but type@1 wrong (46)
const eightTypeMismatches = eval64Table
  .filter((r) => {
    if (r.expected === "UNCLASSIFIED") return false;
    const [expA, expT] = r.expected.split(":");
    const [pA, pT] = (r.preUnique[0] || "UNCLASSIFIED:UNCLASSIFIED").split(":");
    return pA === expA && pT !== expT;
  })
  .map((r) => ({ id: r.id, expected: r.expected, pred0: r.preUnique[0], review: r.preReview }));

// All 19 FP pairs in Metric 4
const all19FpPairs = eval64Table.flatMap((r) =>
  r.fpPairs.map((fp) => ({ id: r.id, expected: r.expected, extraOrWrongPair: fp, preOrdered: r.preOrdered }))
);

// 2. Execute U72 and T36 for both PRE_RECON and POST_RECON
function executePacketBatch(
  inputs: Array<{ id: string; text: string }>,
  mode: "PRE_RECON" | "POST_RECON"
): { preds: PredRecord[]; traces: unknown[] } {
  const preds: PredRecord[] = [];
  const traces: unknown[] = [];

  for (const item of inputs) {
    try {
      const segs = splitTranscriptSegments(item.text);
      const effectiveSegs = segs.length > 0 ? segs : [{ seq: 1, text: item.text.trim() }];
      const s1 = runNativeSystem1({
        sessionId: 999,
        transcriptId: 999,
        transcriptVersion: 1,
        segments: effectiveSegs,
      });

      const clauseFindings = s1.segmentOutcomes.flatMap((o) => o.findings);

      if (mode === "PRE_RECON") {
        const uniquePairs: string[] = [];
        const seen = new Set<string>();
        for (const f of clauseFindings) {
          if (VALID_ASPECTS.has(f.aspectCode) && VALID_TYPES.has(f.statementType)) {
            const pair = `${f.aspectCode}:${f.statementType}`;
            if (!seen.has(pair)) { seen.add(pair); uniquePairs.push(pair); }
          }
        }
        const subthemes = Array.from(new Set(clauseFindings.map((f) => f.subthemeCode)));
        const strengths = clauseFindings.map((f) => f.classificationStrength);
        const review =
          s1.coverage.reviewRequiredSegments > 0 ||
          clauseFindings.some((f) => f.classificationStrength === "REVIEW_REQUIRED" || f.classificationStrength === "WEAK") ||
          uniquePairs.length === 0 ||
          segs.length === 0;
        const noteParts: string[] = [];
        if (subthemes.length > 0) noteParts.push(`subtema=${subthemes.join(",")}`);
        noteParts.push(`temuan=${clauseFindings.length}`);
        if (s1.coverage.rejectedClaimSegments > 0) noteParts.push("rejected_claim");
        if (s1.coverage.reviewRequiredSegments > 0) noteParts.push("review_required");
        if (uniquePairs.length === 0) noteParts.push("unclassified");
        if (strengths.includes("WEAK")) noteParts.push("weak_candidate");

        preds.push({ id: item.id, pred: uniquePairs, review, note: noteParts.join("; "), error: null });
        traces.push({
          id: item.id,
          mode,
          segmentsCount: effectiveSegs.length,
          findings: clauseFindings.map((f) => ({
            seq: f.segmentSeq,
            clause: f.clauseIndex,
            topic: f.canonicalTopicId,
            pair: `${f.aspectCode}:${f.statementType}`,
            strength: f.classificationStrength,
            keywords: f.matchedKeywords,
            quote: f.sourceQuote,
          })),
        });
      } else {
        // POST_RECON: strictly from s1.reconciledThemes (do NOT copy pre-recon if info lost)
        const uniquePairs: string[] = [];
        const seen = new Set<string>();
        for (const t of s1.reconciledThemes) {
          for (const st of t.statementTypes) {
            if (VALID_ASPECTS.has(t.aspectCode) && VALID_TYPES.has(st)) {
              const pair = `${t.aspectCode}:${st}`;
              if (!seen.has(pair)) { seen.add(pair); uniquePairs.push(pair); }
            }
          }
        }
        const subthemes = s1.reconciledThemes.map((t) => t.subthemeCode);
        const contradictionTopics = s1.reconciledThemes.filter((t) => t.possibleContradiction).map((t) => t.canonicalTopicId);
        const review =
          s1.coverage.reviewRequiredSegments > 0 ||
          s1.reconciledThemes.some((t) => t.classificationStrength === "REVIEW_REQUIRED" || t.classificationStrength === "WEAK") ||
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
        if (s1.reconciledThemes.some((t) => t.classificationStrength === "WEAK")) noteParts.push("weak_candidate");

        preds.push({ id: item.id, pred: uniquePairs, review, note: noteParts.join("; "), error: null });
        traces.push({
          id: item.id,
          mode,
          reconciledThemes: s1.reconciledThemes.map((t) => ({
            topic: t.canonicalTopicId,
            aspect: t.aspectCode,
            dominantType: t.dominantStatementType,
            statementTypes: t.statementTypes,
            contradiction: t.contradictionStatus,
            strength: t.classificationStrength,
            segmentRefs: t.sourceSegmentRefs,
            quotesCount: t.allEvidenceQuotes.length,
          })),
        });
      }
    } catch (err) {
      preds.push({
        id: item.id,
        pred: [],
        review: true,
        note: "Execution failed",
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }
  return { preds, traces };
}

const uAwal: PredRecord[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), "prediksi_5B1.json"), "utf8"));
const uBaru: PredRecord[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), "prediksi_5B2A.json"), "utf8"));
const uPraRes = executePacketBatch(U72_INPUTS, "PRE_RECON");
const uPascaRes = executePacketBatch(U72_INPUTS, "POST_RECON");
const tPraRes = executePacketBatch(T36_INPUTS, "PRE_RECON");
const tPascaRes = executePacketBatch(T36_INPUTS, "POST_RECON");

// Write audit_5B2B/paket_5B2B.json and audit_5B2B/trace_5B2B.json
const outDir = path.join(process.cwd(), "audit_5B2B");
fs.mkdirSync(outDir, { recursive: true });

const paket5B2B = {
  uAwal,
  uBaru,
  uPra: uPraRes.preds,
  uPasca: uPascaRes.preds,
  tPra: tPraRes.preds,
  tPasca: tPascaRes.preds,
};
fs.writeFileSync(path.join(outDir, "paket_5B2B.json"), JSON.stringify(paket5B2B, null, 2), "utf8");
fs.writeFileSync(
  path.join(outDir, "trace_5B2B.json"),
  JSON.stringify(
    {
      versions: { taxonomy: TAXONOMY_VERSION, dictionary: DICTIONARY_VERSION },
      eval64Table,
      uPraTraces: uPraRes.traces,
      uPascaTraces: uPascaRes.traces,
      tPraTraces: tPraRes.traces,
      tPascaTraces: tPascaRes.traces,
    },
    null,
    2
  ),
  "utf8"
);

// Check T similarity with E64 + U72
const tok = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2));
const tOverlaps: Array<{ t: string; other: string; jaccard: number }> = [];
for (const t of T36_INPUTS) {
  const tt = tok(t.text);
  for (const o of [...EVAL_DATASET_64, ...U72_INPUTS]) {
    const to = tok(o.text);
    const inter = [...tt].filter((x) => to.has(x)).length;
    const uni = new Set([...tt, ...to]).size;
    const j = uni ? inter / uni : 0;
    if (j >= 0.35) tOverlaps.push({ t: t.id, other: o.id, jaccard: Number(j.toFixed(2)) });
  }
}

// Review flag transitions U01-U72 (uAwal -> uBaru)
const reviewTransitions = uAwal.map((oldItem, i) => {
  const newItem = uBaru[i];
  if (oldItem.review === newItem.review) return null;
  return {
    id: oldItem.id,
    from: oldItem.review,
    to: newItem.review,
    oldPred: oldItem.pred,
    newPred: newItem.pred,
  };
}).filter(Boolean);

// Check uBaru vs uPra / uPasca diffs
const uBaruVsPra = uBaru.filter((x, i) => JSON.stringify(x.pred) !== JSON.stringify(uPraRes.preds[i].pred) || x.review !== uPraRes.preds[i].review).map((x) => x.id);
const uBaruVsPasca = uBaru.filter((x, i) => JSON.stringify(x.pred) !== JSON.stringify(uPascaRes.preds[i].pred) || x.review !== uPascaRes.preds[i].review).map((x) => x.id);

// Multi-theme full transcript test (original vs repeated & reordered)
const multiTranscript1 = [
  "Pembayaran uang makan sering terlambat.",
  "Rekan kerja sangat suportif dalam bekerja.",
  "Ruang guru terlalu panas dan ventilasi kurang.",
].join(" ");
const multiTranscript2 = [
  "Ruang guru terlalu panas dan ventilasi kurang.",
  ...Array.from({ length: 10 }, () => "Pembayaran uang makan sering terlambat."),
  "Rekan kerja sangat suportif dalam bekerja.",
].join(" ");
const m1 = runNativeSystem1({ sessionId: 10, transcriptId: 10, transcriptVersion: 1, segments: splitTranscriptSegments(multiTranscript1) });
const m2 = runNativeSystem1({ sessionId: 10, transcriptId: 11, transcriptVersion: 1, segments: splitTranscriptSegments(multiTranscript2) });

// U40 vs U48 ranking V2 with identical session/cards/stickers
const u40Rank = computeCrossSessionThemeRankingV2({
  themes: [{ id: 1, session_id: 1, theme_category: "Uang Makan", frequency: 20, mapped_aspect: "Benefit & Kompensasi", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 }],
  votes: [{ session_id: 1, theme_category: "Uang Makan", cards_green: 0, cards_yellow: 2, cards_blue: 1, stickers: 3, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" }],
  sessions: [{ id: 1, status: "SELESAI", is_simulation: 0 }],
  mode: "OFFICIAL_RESULTS",
  isRealMode: true,
});
const u48Rank = computeCrossSessionThemeRankingV2({
  themes: [{ id: 1, session_id: 1, theme_category: "Uang Makan", frequency: 1, mapped_aspect: "Benefit & Kompensasi", theme_status: "DISETUJUI", mapping_status: "DISETUJUI", is_superseded: 0 }],
  votes: [{ session_id: 1, theme_category: "Uang Makan", cards_green: 0, cards_yellow: 2, cards_blue: 1, stickers: 3, tradeoff_votes: 0, sticker_record_status: "RECORDED_VALUE" }],
  sessions: [{ id: 1, status: "SELESAI", is_simulation: 0 }],
  mode: "OFFICIAL_RESULTS",
  isRealMode: true,
});

console.log(
  JSON.stringify(
    {
      versions: { taxonomy: TAXONOMY_VERSION, dictionary: DICTIONARY_VERSION },
      eightTypeMismatches,
      all19FpPairs,
      tOverlaps,
      uBaruVsPraDiffIds: uBaruVsPra,
      uBaruVsPascaDiffIds: uBaruVsPasca,
      reviewTransitionsCount: reviewTransitions.length,
      reviewTransitions,
      tSummary: {
        tPraEmpty: tPraRes.preds.filter((x) => x.pred.length === 0).length,
        tPraReview: tPraRes.preds.filter((x) => x.review).length,
        tPascaEmpty: tPascaRes.preds.filter((x) => x.pred.length === 0).length,
        tPascaReview: tPascaRes.preds.filter((x) => x.review).length,
      },
      multiTranscriptCheck: {
        topics1: m1.reconciledThemes.map((t) => `${t.canonicalTopicId}:${t.allEvidenceQuotes.length}`),
        topics2: m2.reconciledThemes.map((t) => `${t.canonicalTopicId}:${t.allEvidenceQuotes.length}`),
        sameTopicCount: m1.reconciledThemes.length === m2.reconciledThemes.length,
        u40Stickers: u40Rank.items[0].stickers_detail[0]?.stickers ?? 0,
        u48Stickers: u48Rank.items[0].stickers_detail[0]?.stickers ?? 0,
      },
    },
    null,
    2
  )
);
