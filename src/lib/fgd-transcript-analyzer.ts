import { inflateRawSync } from "node:zlib";
import { cleanSystemGeneratedFragment } from "./fgd-ranking";

export type ConsensusLevel = "MAYORITAS" | "SEBAGIAN" | "TUNGGAL";

export interface EmployeeIdentity {
  nip: string;
  nama: string;
  email?: string | null;
}

export interface ThemeCandidateResult {
  theme_category: string;
  csi_dimension: string;
  suggested_survey_items: string | null;
  suggested_action_category: "A" | "B" | "C" | "D";
  mention_count: number;
  segment_count: number;
  matched_segment_seqs: number[];
  verified_quotes: Array<{ segment_seq: number; quote_text: string }>;
  evidence_status: "TERVERIFIKASI" | "PERLU_VERIFIKASI";
  matched_keywords: string[];
  candidate_quotes: string[];
  candidate_solutions: string[];
  preliminary_score: number;
}

export interface TranscriptAnalysisResult {
  word_count: number;
  segment_count: number;
  top_keywords: Array<{ keyword: string; count: number }>;
  theme_candidates: ThemeCandidateResult[];
  summary_highlights: string[];
}

interface ThemeRule {
  category: string;
  csiDimension: string;
  suggestedSurveyItems: string | null;
  defaultAction: "A" | "B" | "C" | "D";
  keywords: string[];
}

const THEME_RULES: ThemeRule[] = [
  {
    category: "Kompensasi",
    csiDimension: "Benefit & Kompensasi",
    suggestedSurveyItems: "Q20-Q22",
    defaultAction: "C",
    keywords: [
      "gaji",
      "upah",
      "honor",
      "insentif",
      "tunjangan",
      "bonus",
      "thr",
      "bpjs",
      "lembur",
      "uang makan",
      "transport",
      "kesejahteraan",
      "potongan",
      "slip",
      "kompensasi",
      "kenaikan berkala",
      "sertifikasi",
      "inpassing",
    ],
  },
  {
    category: "Beban Kerja",
    csiDimension: "Pekerjaan",
    suggestedSurveyItems: "Q5-Q10",
    defaultAction: "A",
    keywords: [
      "beban kerja",
      "overload",
      "overtime",
      "rangkap",
      "tugas tambahan",
      "jam kerja",
      "shift",
      "jadwal",
      "target",
      "deadline",
      "administrasi",
      "laporan",
      "keteteran",
      "capek",
      "kelelahan",
      "burnout",
      "kurang personil",
      "kurang tenaga",
      "wali kelas",
      "piket",
    ],
  },
  {
    category: "Atasan",
    csiDimension: "Organisasi",
    suggestedSurveyItems: null, // Dipilih manusia per tema (Q2/Q14/Q18)
    defaultAction: "B",
    keywords: [
      "atasan",
      "pimpinan",
      "kepala unit",
      "kepala bidang",
      "wakil kepala",
      "manajemen",
      "yayasan",
      "arahan",
      "komunikasi",
      "koordinasi",
      "instruksi",
      "feedback",
      "umpan balik",
      "apresiasi",
      "keputusan",
      "kebijakan",
      "transparan",
      "keterbukaan",
      "sop",
      "aturan",
    ],
  },
  {
    category: "Fasilitas",
    csiDimension: "Lingkungan Kerja",
    suggestedSurveyItems: "Q8, Q19",
    defaultAction: "C",
    keywords: [
      "fasilitas",
      "ruangan",
      "kelas",
      "kantor",
      "dapur",
      "ac",
      "kipas",
      "kursi",
      "meja",
      "laptop",
      "komputer",
      "printer",
      "internet",
      "wifi",
      "jaringan",
      "aplikasi",
      "sistem",
      "alat",
      "sarana",
      "prasarana",
      "kebersihan",
      "parkir",
      "toilet",
      "keamanan",
    ],
  },
  {
    category: "Pengembangan",
    csiDimension: "Pengembangan Diri & Karir",
    suggestedSurveyItems: "Q11-Q15",
    defaultAction: "B",
    keywords: [
      "pelatihan",
      "training",
      "workshop",
      "seminar",
      "diklat",
      "pembinaan",
      "kaderisasi",
      "karir",
      "karier",
      "jenjang",
      "promosi",
      "mutasi",
      "rotasi",
      "kompetensi",
      "skill",
      "evaluasi kinerja",
      "kpi",
      "penilaian",
      "mentoring",
      "beasiswa",
    ],
  },
  {
    category: "Budaya",
    csiDimension: "Komitmen & Nilai Perusahaan",
    suggestedSurveyItems: "Q23-Q25",
    defaultAction: "B",
    keywords: [
      "budaya",
      "ukhuwah",
      "kebersamaan",
      "kerjasama",
      "tim",
      "rekan",
      "suasana",
      "lingkungan sosial",
      "saling bantu",
      "amanah",
      "nilai",
      "visi",
      "misi",
      "dakwah",
      "islami",
      "adab",
      "etika",
      "konflik",
      "keterlibatan",
      "nyaman",
    ],
  },
];

const PROBLEM_INDICATORS = [
  "kurang",
  "belum",
  "sering",
  "sulit",
  "susah",
  "terhambat",
  "lambat",
  "tidak jelas",
  "tumpang tindih",
  "berat",
  "minim",
  "terbatas",
  "kendala",
  "masalah",
  "keluhan",
  "bingung",
  "seringnya",
  "kurangnya",
];

const SOLUTION_INDICATORS = [
  "usul",
  "usulan",
  "saran",
  "sebaiknya",
  "perlu",
  "harap",
  "harapan",
  "solusi",
  "diperbaiki",
  "ditambah",
  "dibuatkan",
  "dijadwalkan",
  "diberikan",
  "mohon",
  "idealnya",
  "ke depan",
];

const COMMON_INDONESIAN_SKIP = new Set([
  "yang",
  "dari",
  "untuk",
  "dengan",
  "atau",
  "pada",
  "dalam",
  "akan",
  "tidak",
  "bisa",
  "kami",
  "kita",
  "saya",
  "mereka",
  "sudah",
  "belum",
  "karena",
  "kalau",
  "juga",
  "sama",
  "unit",
  "kerja",
  "guru",
  "staf",
  "amin",
  "iman",
  "islam",
  "bapak",
  "ibu",
  "ustadz",
  "ustadzah",
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Ekstrak teks polos dari file .docx (ZIP containing word/document.xml) tanpa dependensi eksternal.
 */
function extractDocxText(buffer: Buffer): string {
  // Cari End of Central Directory (EOCD) signature: 0x06054b50
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65558); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Format .docx tidak valid (header ZIP tidak ditemukan).");
  }

  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);

  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      break;
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const fileName = buffer.toString("utf8", cursor + 46, cursor + 46 + fileNameLen);

    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (fileName === "word/document.xml") {
      if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error("Struktur lokal word/document.xml tidak valid.");
      }
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressedData = buffer.subarray(dataStart, dataStart + compressedSize);

      let xmlContent: string;
      if (compressionMethod === 0) {
        xmlContent = compressedData.toString("utf8");
      } else if (compressionMethod === 8) {
        xmlContent = inflateRawSync(compressedData).toString("utf8");
      } else {
        throw new Error("Metode kompresi .docx tidak didukung.");
      }

      const withBreaks = xmlContent
        .replace(/<\/w:p>/g, "\n")
        .replace(/<w:tab\/>/g, " ")
        .replace(/<w:br[^>]*\/>/g, "\n")
        .replace(/<[^>]+>/g, "");

      return decodeXmlEntities(withBreaks)
        .replace(/\r\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }
  }

  throw new Error("Konten word/document.xml tidak ditemukan di dalam file .docx.");
}

function cleanSubtitleText(raw: string): string {
  return raw
    .replace(/^WEBVTT.*$/gm, "")
    .replace(/^\d+\s*$/gm, "")
    .replace(/^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}.*$/gm, "")
    .replace(/^\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}[.,]\d{3}.*$/gm, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function extractTranscriptTextFromBuffer(filename: string, buffer: Buffer): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".docx")) {
    return extractDocxText(buffer);
  }
  const text = buffer.toString("utf8");
  if (lower.endsWith(".srt") || lower.endsWith(".vtt")) {
    return cleanSubtitleText(text);
  }
  return text.replace(/\r\n/g, "\n").trim();
}

export interface MaskBreakdown {
  email: number;
  phone: number;
  extraWords: number;
  honorificName: number;
  nip: number;
  fullName: number;
  partialName: number;
}

/**
 * Menyamarkan identitas pribadi (PII) pada teks transkrip sebelum disimpan atau dianalisis.
 *
 * BATASAN PENYAMARAN OTOMATIS:
 * 1. Hanya mengandalkan pencocokan pola (email, telepon, NIP, gelar+nama) dan daftar `employees` + `extraMaskWords`;
 *    nama panggilan/inisial/alias di luar daftar tersebut tidak dijamin 100% terdeteksi (verifikasi manual tetap wajib).
 * 2. Nama/panggilan <= 3 huruf (mis. "Ali", "Nur", "Edi") TIDAK disamarkan sebagai kata berdiri sendiri untuk
 *    menghindari salah samaran pada kata umum; kata <= 3 huruf hanya disamarkan bila didahului gelar
 *    (Ustadz/Ustadzah/Ust./Bapak/Ibu/Pak/Bu), cocok persis dengan nama lengkap terdaftar, atau dimasukkan di `extraMaskWords`.
 * 3. Kata biasa yang berbunyi seperti nama (mis. "cahaya", "indah") tidak disamarkan kecuali terdaftar sebagai nama
 *    lengkap/token >= 4 huruf di `employees` atau didahului gelar.
 */
export function anonymizeTranscriptText(
  rawText: string,
  employees: EmployeeIdentity[],
  extraMaskWords: string[] = []
): { anonymizedText: string; maskedCount: number; maskBreakdown: MaskBreakdown } {
  let text = rawText.trim();
  const maskBreakdown: MaskBreakdown = {
    email: 0,
    phone: 0,
    extraWords: 0,
    honorificName: 0,
    nip: 0,
    fullName: 0,
    partialName: 0,
  };

  // 0a. Samarkan email (umum & daftar pegawai)
  text = text.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, () => {
    maskBreakdown.email += 1;
    return "[email-disamarkan]";
  });
  for (const emp of employees) {
    if (emp.email && emp.email.trim().length >= 5) {
      const re = new RegExp(escapeRegex(emp.email.trim()), "gi");
      text = text.replace(re, () => {
        maskBreakdown.email += 1;
        return "[email-disamarkan]";
      });
    }
  }

  // 0b. Samarkan nomor telepon Indonesia (+62 / 62 / 08...)
  text = text.replace(/(?:\+?62|0)8[1-9][0-9\-\s]{6,13}/g, () => {
    maskBreakdown.phone += 1;
    return "[telepon-disamarkan]";
  });

  // 0c. Samarkan daftar kata tambahan per sesi (diisi manual oleh SDM)
  const cleanExtra = Array.from(
    new Set(extraMaskWords.map((w) => w.trim()).filter((w) => w.length >= 2))
  ).sort((a, b) => b.length - a.length);
  for (const word of cleanExtra) {
    const re = new RegExp(`\\b${escapeRegex(word)}\\b`, "gi");
    text = text.replace(re, () => {
      maskBreakdown.extraWords += 1;
      return "[Kata-Disamarkan]";
    });
  }

  // 0d. Samarkan panggilan + nama (termasuk nama <= 3 huruf setelah gelar, mis. "Ustadz Ali")
  text = text.replace(
    /\b(?:Ustadz|Ustadzah|Ust\.?|Bapak|Ibu|Pak|Bu)\s+[A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?/g,
    () => {
      maskBreakdown.honorificName += 1;
      return "[Peserta]";
    }
  );

  // 1. Samarkan NIP
  const nips = Array.from(
    new Set(
      employees
        .map((e) => e.nip?.trim())
        .filter((n): n is string => Boolean(n && n.length >= 4))
    )
  ).sort((a, b) => b.length - a.length);

  for (const nip of nips) {
    const re = new RegExp(`\\b${escapeRegex(nip)}\\b`, "gi");
    text = text.replace(re, () => {
      maskBreakdown.nip += 1;
      return "[NIP-Disamarkan]";
    });
  }

  // 2. Samarkan nama lengkap terdaftar
  const fullNames = Array.from(
    new Set(
      employees
        .map((e) => e.nama?.trim())
        .filter((n): n is string => Boolean(n && n.length >= 2))
    )
  ).sort((a, b) => b.length - a.length);

  for (const fullName of fullNames) {
    const cleanName = fullName.replace(/^(ust\.?|ustadz|ustadzah|bpk\.?|ibu|dr\.?|h\.?|hj\.?)\s+/i, "").trim();
    if (cleanName.length >= 2) {
      const fullRe = new RegExp(`\\b${escapeRegex(cleanName)}\\b`, cleanName.length <= 3 ? "g" : "gi");
      text = text.replace(fullRe, () => {
        maskBreakdown.fullName += 1;
        return "[Peserta]";
      });
    }
  }

  // 3. Token nama individual (>= 4 huruf saja; <= 3 huruf tidak disamarkan tanpa gelar)
  const nameTokens = new Set<string>();
  for (const fullName of fullNames) {
    const parts = fullName
      .split(/[\s.,/()-]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 4 && !COMMON_INDONESIAN_SKIP.has(p.toLowerCase()));
    for (const part of parts) {
      nameTokens.add(part);
    }
  }

  for (const token of Array.from(nameTokens).sort((a, b) => b.length - a.length)) {
    const tokenRe = new RegExp(`\\b${escapeRegex(token)}\\b`, "gi");
    text = text.replace(tokenRe, () => {
      maskBreakdown.partialName += 1;
      return "[Peserta]";
    });
  }

  const maskedCount =
    maskBreakdown.email +
    maskBreakdown.phone +
    maskBreakdown.extraWords +
    maskBreakdown.honorificName +
    maskBreakdown.nip +
    maskBreakdown.fullName +
    maskBreakdown.partialName;

  return { anonymizedText: text, maskedCount, maskBreakdown };
}

export function calculateThemeRelevanceScore(params: {
  frequency: number;
  stickerCount: number;
  urgencyScore: number;
  consensusLevel: string;
  crossSessionCount: number;
}): number {
  // PR3 2.1/2.4: Hapus freq * 2, team_urgency_score, dan consensusLevel dari skor/peringkat.
  const stickers = Math.max(0, Number(params.stickerCount || 0));
  const crossBonus = Math.max(0, Number(params.crossSessionCount || 0)) * 10;
  return stickers + crossBonus;
}

const MEANINGFUL_SHORT_STATEMENT_RE =
  /\b(tidak adil|belum jelas|sudah baik|tidak setuju|setuju|kurang jelas|sangat berat|kurang nyaman|sering terlambat|belum ada|tidak sesuai|sudah bagus|perlu perbaikan)\b/i;

export function splitTranscriptSegments(
  anonymizedText: string
): Array<{ seq: number; text: string }> {
  const normalized = anonymizedText.replace(/\r\n/g, "\n").trim();
  const rawSegments = normalized
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 15 || (s.length >= 6 && MEANINGFUL_SHORT_STATEMENT_RE.test(s)));
  return rawSegments.map((text, idx) => ({ seq: idx + 1, text }));
}

export function validateCandidateEvidenceAgainstSegments(
  quoteText: string,
  segmentSeqs: number[],
  segments: Array<{ seq: number; text: string }>
): { valid: boolean; matchedSeqs: number[]; status: "TERVERIFIKASI" | "PERLU_VERIFIKASI" } {
  const q = quoteText.trim();
  if (!q || segmentSeqs.length === 0) {
    return { valid: false, matchedSeqs: [], status: "PERLU_VERIFIKASI" };
  }
  const segMap = new Map(segments.map((s) => [s.seq, s.text]));
  const matchedSeqs = segmentSeqs.filter((seq) => {
    const segText = segMap.get(seq);
    return Boolean(segText && segText.includes(q));
  });
  return {
    valid: matchedSeqs.length > 0,
    matchedSeqs,
    status: matchedSeqs.length > 0 ? "TERVERIFIKASI" : "PERLU_VERIFIKASI",
  };
}

export function analyzeFgdTranscript(
  anonymizedText: string,
  teamInput?: {
    consensusLevel?: string;
    urgencyScore?: number;
  }
): TranscriptAnalysisResult {
  const normalized = anonymizedText.replace(/\r\n/g, "\n").trim();
  const words = normalized.split(/\s+/).filter(Boolean);
  const wordCount = words.length;

  // Pecah menjadi segmen bermakna (berdasarkan baris atau kalimat)
  const numberedSegments = splitTranscriptSegments(normalized);

  const consensusLevel = (teamInput?.consensusLevel || "SEBAGIAN").toUpperCase();
  const urgencyScore = Math.min(5, Math.max(1, Number(teamInput?.urgencyScore || 3)));

  const globalKeywordCounts = new Map<string, number>();
  const themeCandidates: ThemeCandidateResult[] = [];

  for (const rule of THEME_RULES) {
    let mentionCount = 0;
    const matchedSegments: Array<{
      seq: number;
      text: string;
      hits: number;
      hasProblem: boolean;
      hasSolution: boolean;
    }> = [];
    const matchedKeywordsSet = new Set<string>();

    for (const segObj of numberedSegments) {
      const seg = segObj.text;
      const lowerSeg = seg.toLowerCase();
      let segHits = 0;

      for (const kw of rule.keywords) {
        const re = new RegExp(`\\b${escapeRegex(kw)}`, "gi");
        const matches = lowerSeg.match(re);
        if (matches && matches.length > 0) {
          segHits += matches.length;
          mentionCount += matches.length;
          matchedKeywordsSet.add(kw);
          globalKeywordCounts.set(kw, (globalKeywordCounts.get(kw) || 0) + matches.length);
        }
      }

      if (segHits > 0) {
        const hasProblem = PROBLEM_INDICATORS.some((ind) => lowerSeg.includes(ind));
        const hasSolution = SOLUTION_INDICATORS.some((ind) => lowerSeg.includes(ind));
        matchedSegments.push({
          seq: segObj.seq,
          text: seg,
          hits: segHits,
          hasProblem,
          hasSolution,
        });
      }
    }

    if (mentionCount > 0) {
      const sortedMatched = [...matchedSegments].sort(
        (a, b) => Number(b.hasProblem) - Number(a.hasProblem) || b.hits - a.hits
      );
      const topMatched = sortedMatched.slice(0, 3);
      const quoteSegments = topMatched.map((s) =>
        s.text.length > 500 ? `${s.text.slice(0, 497)}...` : s.text
      );
      const verifiedQuotes = topMatched.map((s) => ({
        segment_seq: s.seq,
        quote_text: s.text,
      }));
      const matchedSegmentSeqs = Array.from(
        new Set(matchedSegments.map((s) => s.seq))
      ).sort((a, b) => a - b);

      const solutionSegments = matchedSegments
        .filter((s) => s.hasSolution)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 2)
        .map((s) => {
          const trimmed = s.text.length > 500 ? `${s.text.slice(0, 497)}...` : s.text;
          return cleanSystemGeneratedFragment(trimmed) || "";
        })
        .filter(Boolean);

      const preliminaryScore = 0;
      const evidenceStatus: "TERVERIFIKASI" | "PERLU_VERIFIKASI" =
        verifiedQuotes.length > 0 && matchedSegmentSeqs.length > 0
          ? "TERVERIFIKASI"
          : "PERLU_VERIFIKASI";

      themeCandidates.push({
        theme_category: rule.category,
        csi_dimension: rule.csiDimension,
        suggested_survey_items: rule.suggestedSurveyItems,
        suggested_action_category: rule.defaultAction,
        mention_count: mentionCount,
        segment_count: matchedSegments.length,
        matched_segment_seqs: matchedSegmentSeqs,
        verified_quotes: verifiedQuotes,
        evidence_status: evidenceStatus,
        matched_keywords: Array.from(matchedKeywordsSet).slice(0, 8),
        candidate_quotes: quoteSegments,
        candidate_solutions: solutionSegments,
        preliminary_score: preliminaryScore,
      });
    }
  }

  themeCandidates.sort((a, b) => a.theme_category.localeCompare(b.theme_category, "id"));

  const topKeywords = Array.from(globalKeywordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([keyword, count]) => ({ keyword, count }));

  const summaryHighlights: string[] = [];
  if (themeCandidates.length > 0) {
    const topNames = themeCandidates
      .slice(0, 3)
      .map((t) => `${t.theme_category} (${t.mention_count}x)`)
      .join(", ");
    summaryHighlights.push(`Tema paling sering muncul di transkrip: ${topNames}.`);
  } else {
    summaryHighlights.push(
      "Belum ada kata kunci tema standar yang terdeteksi otomatis; gunakan catatan observasi tim untuk pengkodean manual."
    );
  }
  const totalSolutions = themeCandidates.reduce((acc, t) => acc + t.candidate_solutions.length, 0);
  if (totalSolutions > 0) {
    summaryHighlights.push(
      `Terdeteksi ${totalSolutions} kandidat kalimat usulan/solusi dari peserta yang siap ditinjau tim.`
    );
  }

  return {
    word_count: wordCount,
    segment_count: numberedSegments.length,
    top_keywords: topKeywords,
    theme_candidates: themeCandidates,
    summary_highlights: summaryHighlights,
  };
}
