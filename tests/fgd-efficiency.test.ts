import test from "node:test";
import assert from "node:assert/strict";
import {
  computeSessionCompleteness,
  parseCardStickerCsv,
  validateIkRules,
} from "../src/lib/fgd-efficiency";

test("Butir 7.1: computeSessionCompleteness derives non-blocking status and checklist", () => {
  const s1 = computeSessionCompleteness({
    sessionStatus: "Terjadwal",
    hasTranscriptOrNotulen: false,
    hasCardsPerColor: false,
    hasStickers: false,
    hasTradeoff: false,
    hasObservationOptional: false,
    hasConfirmedThemes: false,
    allThemesApproved: false,
  });
  assert.equal(s1.derivedStatus, "Terjadwal");

  const s2 = computeSessionCompleteness({
    sessionStatus: "Selesai",
    hasTranscriptOrNotulen: true,
    hasCardsPerColor: true,
    hasStickers: true,
    hasTradeoff: false,
    hasObservationOptional: false,
    hasConfirmedThemes: false,
    allThemesApproved: false,
  });
  assert.equal(s2.derivedStatus, "Data lengkap");

  const s3 = computeSessionCompleteness({
    sessionStatus: "Selesai",
    hasTranscriptOrNotulen: true,
    hasCardsPerColor: true,
    hasStickers: true,
    hasTradeoff: true,
    hasObservationOptional: true,
    hasConfirmedThemes: true,
    allThemesApproved: true,
  });
  assert.equal(s3.derivedStatus, "Disetujui");
});

test("Butir 7.2/7.3: parseCardStickerCsv and validateIkRules warn on sticker/card/theme mismatches", () => {
  const csv = [
    "no,warna,isi,tema,stiker",
    "1,Hijau,Proses koordinasi baik,Komunikasi,2",
    "2,Kuning,Perlu pelatihan rutin,Pengembangan,3",
    "3,Biru,Beban administrasi padat,Beban Kerja,1",
  ].join("\n");
  const { rows, errors } = parseCardStickerCsv(csv);
  assert.equal(errors.length, 0);
  assert.equal(rows.length, 3);

  const warnings = validateIkRules(4, rows);
  assert.ok(warnings.some((w) => w.includes("Total stiker (6) tidak sama dengan 3 x jumlah peserta (12)")));
  assert.ok(warnings.some((w) => w.includes("Jumlah kartu HIJAU (1) berbeda dari jumlah peserta (4)")));
});
