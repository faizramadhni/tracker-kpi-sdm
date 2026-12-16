/**
 * Pure operational efficiency helpers (PR3 Butir 7):
 * - Session completeness checklist & derived status (7.1)
 * - CSV/paste card & sticker parser (7.2)
 * - IK numerical validation warnings (7.3)
 */

export type DerivedSessionStatus =
  | "Terjadwal"
  | "Berlangsung"
  | "Data lengkap"
  | "Dianalisis"
  | "Disetujui";

export interface SessionCompletenessInput {
  sessionStatus: string;
  hasTranscriptOrNotulen: boolean;
  hasCardsPerColor: boolean;
  hasStickers: boolean;
  hasTradeoff: boolean;
  hasObservationOptional: boolean;
  hasConfirmedThemes: boolean;
  allThemesApproved: boolean;
}

export interface SessionCompletenessResult {
  checklist: {
    sumberTeks: boolean;
    kartuPerWarna: boolean;
    stiker: boolean;
    tradeoff: boolean;
    observasiOpsional: boolean;
    temaDikonfirmasi: boolean;
  };
  derivedStatus: DerivedSessionStatus;
}

export function computeSessionCompleteness(
  input: SessionCompletenessInput
): SessionCompletenessResult {
  const checklist = {
    sumberTeks: input.hasTranscriptOrNotulen,
    kartuPerWarna: input.hasCardsPerColor,
    stiker: input.hasStickers,
    tradeoff: input.hasTradeoff,
    observasiOpsional: input.hasObservationOptional,
    temaDikonfirmasi: input.hasConfirmedThemes,
  };

  let derivedStatus: DerivedSessionStatus = "Terjadwal";
  if (input.allThemesApproved && checklist.temaDikonfirmasi) {
    derivedStatus = "Disetujui";
  } else if (checklist.temaDikonfirmasi) {
    derivedStatus = "Dianalisis";
  } else if (checklist.sumberTeks && checklist.kartuPerWarna && checklist.stiker) {
    derivedStatus = "Data lengkap";
  } else if (
    input.sessionStatus === "Berlangsung" ||
    input.sessionStatus === "Selesai" ||
    checklist.sumberTeks ||
    checklist.kartuPerWarna
  ) {
    derivedStatus = "Berlangsung";
  }

  return { checklist, derivedStatus };
}

export interface ParsedCardStickerRow {
  no: number;
  warna: "HIJAU" | "KUNING" | "BIRU";
  isi: string;
  tema: string;
  stiker: number;
}

export function parseCardStickerCsv(rawText: string): {
  rows: ParsedCardStickerRow[];
  errors: string[];
} {
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: ParsedCardStickerRow[] = [];
  const errors: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Skip header line
    if (i === 0 && /warna/i.test(line) && /tema/i.test(line)) continue;
    const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
    const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (cols.length < 4) {
      errors.push(`Baris ${i + 1}: minimal 4 kolom (no, warna, isi, tema, [stiker]).`);
      continue;
    }
    const no = Number(cols[0]) || rows.length + 1;
    const warnaRaw = cols[1].toUpperCase();
    const warna: "HIJAU" | "KUNING" | "BIRU" | null =
      warnaRaw.includes("HIJAU") || warnaRaw === "GREEN"
        ? "HIJAU"
        : warnaRaw.includes("KUNING") || warnaRaw === "YELLOW"
        ? "KUNING"
        : warnaRaw.includes("BIRU") || warnaRaw === "BLUE"
        ? "BIRU"
        : null;
    if (!warna) {
      errors.push(`Baris ${i + 1}: warna "${cols[1]}" tidak dikenali (gunakan Hijau/Kuning/Biru).`);
      continue;
    }
    const isi = cols[2];
    const tema = cols[3];
    const stiker = Math.max(0, Number(cols[4] || 0));
    if (!isi || !tema) {
      errors.push(`Baris ${i + 1}: isi kartu dan tema wajib diisi.`);
      continue;
    }
    rows.push({ no, warna, isi, tema, stiker });
  }

  return { rows, errors };
}

/**
 * Validates IK rules (warnings only, non-blocking):
 * - Total stickers = 3 x participantCount
 * - Cards per color = participantCount
 * - Max 8 themes per session
 */
export function validateIkRules(
  participantCount: number,
  rows: ParsedCardStickerRow[]
): string[] {
  const warnings: string[] = [];
  const totalStickers = rows.reduce((s, r) => s + r.stiker, 0);
  const expectedStickers = participantCount * 3;
  if (participantCount > 0 && totalStickers !== expectedStickers) {
    warnings.push(
      `Total stiker (${totalStickers}) tidak sama dengan 3 x jumlah peserta (${expectedStickers}).`
    );
  }

  const byColor = { HIJAU: 0, KUNING: 0, BIRU: 0 };
  const themeSet = new Set<string>();
  for (const r of rows) {
    byColor[r.warna] += 1;
    themeSet.add(r.tema.toLowerCase());
  }
  if (participantCount > 0) {
    for (const color of ["HIJAU", "KUNING", "BIRU"] as const) {
      if (byColor[color] !== participantCount) {
        warnings.push(
          `Jumlah kartu ${color} (${byColor[color]}) berbeda dari jumlah peserta (${participantCount}).`
        );
      }
    }
  }
  if (themeSet.size > 8) {
    warnings.push(
      `Jumlah tema (${themeSet.size}) melebihi batas maksimal 8 tema per sesi.`
    );
  }
  return warnings;
}
