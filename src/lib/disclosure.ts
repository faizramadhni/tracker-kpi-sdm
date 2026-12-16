export const MINIMUM_CELL_N = 5;
export const GENERIC_SUPPRESSION_MESSAGE =
  "Sebagian kelompok tidak ditampilkan karena jumlah responden kurang dari 5.";

export interface DisclosureInputRow {
  respondent_count: number;
  avg_csi?: number | null;
  satisfied_pct?: number | null;
  enps_promoter_pct?: number | null;
  enps_passive_pct?: number | null;
  enps_detractor_pct?: number | null;
  unit_id?: number | null;
  unit_name?: string | null;
  job_level?: string | null;
  dimension?: string;
}

export interface MinCellResolution {
  minCellN: number;
  configuredValue: number | null;
  belowFloorWarning: boolean;
}

export function resolveMinCellN(
  settingVal: string | number | null | undefined
): MinCellResolution {
  const parsed =
    settingVal !== null && settingVal !== undefined && String(settingVal).trim() !== ""
      ? Number(settingVal)
      : NaN;
  const configuredValue = Number.isFinite(parsed) ? parsed : null;
  const minCellN =
    configuredValue !== null
      ? Math.max(MINIMUM_CELL_N, Math.floor(configuredValue))
      : MINIMUM_CELL_N;
  const belowFloorWarning =
    configuredValue !== null && configuredValue < MINIMUM_CELL_N;
  return { minCellN, configuredValue, belowFloorWarning };
}

export interface DisclosureOptions {
  minCellN?: number;
  /** Jika true, terapkan penekanan pelengkap saat total ditampilkan & hanya 1 sel tertekan */
  hasComparisonTotal?: boolean;
  /** Aturan 3d: sel N < 10 dengan 0% atau 100% puas tidak menampilkan persentase */
  suppressExtremeUnder10?: boolean;
}

export interface DisclosureResult<T extends DisclosureInputRow> {
  visible: T[];
  hasSuppressed: boolean;
  genericMessage: string | null;
  /** Hanya dipakai internal audit log / server; jangan kirim ke browser non-audit */
  internalSuppressedCount: number;
}

/**
 * Satu sumber penekanan sel kecil (disclosure control) untuk semua endpoint & ekspor.
 * - Aturan 3a: sel dengan N < minCellN dihapus dari array `visible` (bukan sekadar disembunyikan).
 * - Aturan 3b: penekanan pelengkap — jika total ditampilkan & hanya 1 sel tertekan, tekan 1 sel terkecil berikutnya.
 * - Aturan 3c: berlaku untuk unit, level, maupun kombinasi unit x level.
 * - Aturan 3d: sel ber-N < 10 dengan 0% atau 100% puas menghapus `satisfied_pct` (null).
 * - Aturan 3e: pesan generik tanpa menyebut nama atau jumlah kelompok yang ditekan.
 */
export function applyDisclosureControl<T extends DisclosureInputRow>(
  rows: T[],
  options: DisclosureOptions = {}
): DisclosureResult<T> {
  const minCellN = Math.max(MINIMUM_CELL_N, options.minCellN ?? MINIMUM_CELL_N);
  const hasComparisonTotal = options.hasComparisonTotal ?? true;
  const suppressExtremeUnder10 = options.suppressExtremeUnder10 ?? true;

  const primaryVisible: T[] = [];
  let suppressedCount = 0;

  for (const row of rows) {
    const n = Number(row.respondent_count || 0);
    if (n < minCellN) {
      suppressedCount += 1;
      continue;
    }
    primaryVisible.push(row);
  }

  // Aturan 3b: Penekanan pelengkap jika total ditampilkan & tepat 1 sel ditekan
  let finalVisible = primaryVisible;
  if (hasComparisonTotal && suppressedCount === 1 && primaryVisible.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < primaryVisible.length; i++) {
      const curN = Number(primaryVisible[i].respondent_count || 0);
      const minN = Number(primaryVisible[minIdx].respondent_count || 0);
      if (curN < minN) {
        minIdx = i;
      }
    }
    finalVisible = primaryVisible.filter((_, idx) => idx !== minIdx);
    suppressedCount += 1;
  }

  // Aturan 3d: Sel ber-N < 10 dengan hasil 0% atau 100% puas tidak menampilkan persentase
  const sanitizedVisible = finalVisible.map((row) => {
    const n = Number(row.respondent_count || 0);
    const sat = row.satisfied_pct;
    if (
      suppressExtremeUnder10 &&
      n < 10 &&
      sat !== null &&
      sat !== undefined &&
      (Number(sat) <= 0 || Number(sat) >= 100)
    ) {
      return {
        ...row,
        satisfied_pct: null,
      };
    }
    return row;
  });

  const hasSuppressed = suppressedCount > 0;
  return {
    visible: sanitizedVisible,
    hasSuppressed,
    genericMessage: hasSuppressed ? GENERIC_SUPPRESSION_MESSAGE : null,
    internalSuppressedCount: suppressedCount,
  };
}
