import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { execute, logAudit, queryAll, queryOne } from "@/lib/db";

const VALID_JENIS = ["REKOMENDASI", "KEPUTUSAN"];
const VALID_TIPE = ["QUICK_WIN", "BUTUH_ANGGARAN"];
const VALID_STATUS = ["DRAF", "DISETUJUI"];

export async function GET() {
  const { errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse) return errorResponse;

  const recommendations = await queryAll(
    `SELECT r.*, t.theme_category
     FROM fgd_recommendations r
     LEFT JOIN fgd_qualitative_themes t ON r.theme_id = t.id
     ORDER BY r.id DESC`
  );

  return NextResponse.json({ recommendations });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const jenis = VALID_JENIS.includes(String(body.jenis || "").toUpperCase())
      ? String(body.jenis).toUpperCase()
      : "REKOMENDASI";
    const themeId = body.theme_id ? Number(body.theme_id) : null;
    const aspek = body.aspek ? String(body.aspek).trim() : null;
    const isi = String(body.isi || "").trim();
    const golongan = body.golongan ? String(body.golongan).trim().toUpperCase() : null;
    const tipe = VALID_TIPE.includes(String(body.tipe || "").toUpperCase())
      ? String(body.tipe).toUpperCase()
      : null;
    const bidangTerlibat = body.bidang_terlibat
      ? String(body.bidang_terlibat).trim()
      : null;
    const indikatorAwal = body.indikator_awal
      ? String(body.indikator_awal).trim()
      : null;
    const opsiDanRisiko = body.opsi_dan_risiko
      ? String(body.opsi_dan_risiko).trim()
      : null;
    const batasWaktu = body.batas_waktu ? String(body.batas_waktu).trim() : null;
    const status = VALID_STATUS.includes(String(body.status || "").toUpperCase())
      ? String(body.status).toUpperCase()
      : "DRAF";

    if (!isi) {
      return NextResponse.json(
        { error: "Isi saran tindak lanjut / keputusan wajib diisi." },
        { status: 400 }
      );
    }

    const res = await execute(
      `INSERT INTO fgd_recommendations
       (jenis, theme_id, aspek, isi, golongan, tipe, bidang_terlibat, indikator_awal, opsi_dan_risiko, batas_waktu, status, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        jenis,
        themeId,
        aspek,
        isi,
        golongan,
        tipe,
        bidangTerlibat,
        indikatorAwal,
        opsiDanRisiko,
        batasWaktu,
        status,
        user.userId,
        user.userId,
      ]
    );

    const id = Number(res.insertId || 0);
    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "CREATE",
      entityType: "FGD_RECOMMENDATION",
      entityId: id,
      summary: `Menambahkan ${jenis} #${id} (${aspek || "Umum"}, status: ${status})`,
      newValue: { jenis, aspek, golongan, tipe, status },
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error("FGD recommendations POST error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan saran tindak lanjut." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await req.json();
    const id = Number(body.id || 0);
    if (!id) {
      return NextResponse.json({ error: "ID tidak valid." }, { status: 400 });
    }
    const existing = await queryOne<{ status: string }>(
      "SELECT status FROM fgd_recommendations WHERE id = ?",
      [id]
    );
    if (!existing) {
      return NextResponse.json({ error: "Data tidak ditemukan." }, { status: 404 });
    }

    const jenis = body.jenis && VALID_JENIS.includes(String(body.jenis).toUpperCase())
      ? String(body.jenis).toUpperCase()
      : undefined;
    const status = body.status && VALID_STATUS.includes(String(body.status).toUpperCase())
      ? String(body.status).toUpperCase()
      : undefined;

    await execute(
      `UPDATE fgd_recommendations
       SET jenis = COALESCE(?, jenis),
           aspek = COALESCE(?, aspek),
           isi = COALESCE(?, isi),
           golongan = COALESCE(?, golongan),
           tipe = COALESCE(?, tipe),
           bidang_terlibat = COALESCE(?, bidang_terlibat),
           indikator_awal = COALESCE(?, indikator_awal),
           opsi_dan_risiko = COALESCE(?, opsi_dan_risiko),
           batas_waktu = COALESCE(?, batas_waktu),
           status = COALESCE(?, status),
           updated_by = ?
       WHERE id = ?`,
      [
        jenis ?? null,
        body.aspek !== undefined ? String(body.aspek || "").trim() || null : null,
        body.isi !== undefined ? String(body.isi || "").trim() || null : null,
        body.golongan !== undefined ? String(body.golongan || "").trim().toUpperCase() || null : null,
        body.tipe !== undefined ? String(body.tipe || "").trim().toUpperCase() || null : null,
        body.bidang_terlibat !== undefined ? String(body.bidang_terlibat || "").trim() || null : null,
        body.indikator_awal !== undefined ? String(body.indikator_awal || "").trim() || null : null,
        body.opsi_dan_risiko !== undefined ? String(body.opsi_dan_risiko || "").trim() || null : null,
        body.batas_waktu !== undefined ? String(body.batas_waktu || "").trim() || null : null,
        status ?? null,
        user.userId,
        id,
      ]
    );

    await logAudit({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: "UPDATE",
      entityType: "FGD_RECOMMENDATION",
      entityId: id,
      summary: `Memperbarui rekomendasi/keputusan #${id}`,
      oldValue: { status: existing.status },
      newValue: { status: status || existing.status },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("FGD recommendations PATCH error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui saran tindak lanjut." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { user, errorResponse } = await requireApiUser(["ADMIN"]);
  if (errorResponse || !user) return errorResponse;

  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id") || 0);
  if (!id) {
    return NextResponse.json({ error: "ID wajib diisi." }, { status: 400 });
  }

  await execute("DELETE FROM fgd_recommendations WHERE id = ?", [id]);
  await logAudit({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: "DELETE",
    entityType: "FGD_RECOMMENDATION",
    entityId: id,
    summary: `Menghapus rekomendasi/keputusan #${id}`,
  });

  return NextResponse.json({ ok: true });
}
