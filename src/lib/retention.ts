export function calculateRetentionUntil(
  approvedDateIso: string,
  retentionDays: number
): string {
  const d = new Date(approvedDateIso);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Tanggal persetujuan Final tidak valid.");
  }
  d.setUTCDate(d.getUTCDate() + Math.max(1, retentionDays));
  return d.toISOString().slice(0, 10);
}
