# Panduan Fitur Draf Analisis AI (Nonaktif Secara Bawaan)

Fitur Draf Analisis AI membantu menyusun draf awal analisis tematik dari segmen transkrip yang sudah disamarkan. Fitur ini **nonaktif secara bawaan** (`ai_draft_enabled = 0`) dan seluruh keluarannya berstatus `DRAF` (`analysis_source = AI_DRAFT`) untuk ditinjau manusia sebelum dapat disetujui.

## Cara Mengaktifkan
1. Atur environment variable server **`AI_API_KEY`** di EasyPanel / environment deployment (jangan pernah menyimpan kunci API di database atau repositori Git).
2. Jika menggunakan endpoint OpenAI-compatible selain default OpenAI, atur opsional `AI_OPENAI_BASE_URL`.
3. Di menu Pengaturan (`system_settings`), atur:
   - `ai_draft_enabled` = `1`
   - `ai_provider` = `anthropic` atau `openai-compatible`
   - `ai_model` = nama model (mis. `claude-3-5-sonnet-latest` atau `gpt-4o-mini`)

## Persyaratan Etika & Persetujuan Peserta (Wajib Sebelum Dipakai pada Sesi Nyata)
Tambahkan kalimat berikut ke **prolog fasilitator** dan **lembar persetujuan C1** sebelum digunakan pada sesi FGD nyata:

> "Transkrip yang telah disamarkan dapat diproses sistem kecerdasan buatan untuk menyusun draf analisis; seluruh hasilnya ditinjau manusia."
