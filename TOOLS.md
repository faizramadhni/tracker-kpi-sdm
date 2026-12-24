# TOOLS.md — Lingkungan, Perintah Build/Test & Integrasi (Tracker KPI SDM-CUS-002)

Dokumen referensi cepat untuk alat, perintah CLI, dan konfigurasi yang terverifikasi di workspace ini.

---

## 1. Lingkungan Lokal & Produksi
- **Workspace Lokal:** `c:\Faiz\Project Antigravity` (Windows)
- **Runtime Lokal:** Node.js `v26.14.0` (tanpa Docker / MySQL lokal)
- **Runtime Produksi:** Docker `node:24-slim` + `fonts-dejavu-core`, menjalankan `npm start` di port `3000` ([Dockerfile](file:///c:/Faiz/Project%20Antigravity/Dockerfile))
- **Deployment:** GitHub `main` (`https://github.com/faizramadhni/tracker-kpi-sdm`) → EasyPanel app `faiz` (`https://0oh83a.easypanel.host/projects/hakim/app/faiz`) → Live URL `https://kpisdm.dareliman.or.id/`
  - *Catatan:* EasyPanel memakai Source `Git` (manual klik **Sebarkan/Deploy** jika Webhook GitHub belum dipasang).

---

## 2. Perintah Typecheck, Build & Testing (Windows PowerShell)
Pada Windows dengan ExecutionPolicy yang memblokir `npx.ps1`/`npm.ps1`, gunakan biner Node langsung:

### TypeScript Check
```powershell
node .\node_modules\typescript\bin\tsc --noEmit
```

### Production Build
```powershell
node .\node_modules\next\dist\bin\next build
```

### Kompilasi & Jalankan Unit Test Non-MySQL
```powershell
$env:NODE_PATH = "$PWD\node_modules"
$outDir = Join-Path $env:TEMP "tracker-test-dist"
node .\node_modules\typescript\bin\tsc -p tsconfig.test.json --outDir $outDir
node --test `
  "$outDir\tests\fgd-phase1-foundation.test.js" `
  "$outDir\tests\schedule-sync.test.js" `
  "$outDir\tests\kpi-calculation.test.js" `
  "$outDir\tests\pr1-disclosure.test.js" `
  "$outDir\tests\pr2-governance.test.js" `
  "$outDir\tests\report-export.test.js" `
  "$outDir\tests\report-fgd-new.test.js" `
  "$outDir\tests\fgd-analysis-model.test.js" `
  "$outDir\tests\fgd-efficiency.test.js" `
  "$outDir\tests\fgd-governance-simple.test.js" `
  "$outDir\tests\fgd-ranking-mapping.test.js" `
  "$outDir\tests\ai-draft.test.js" `
  "$outDir\tests\security-baseline.test.js"
```
- `tests/mysql-integration.test.ts`: Memerlukan MySQL aktif (`MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`); tidak dapat dijalankan di mesin Windows lokal tanpa Docker/MySQL.

---

## 3. Konfigurasi Database & AI Provider
- **MySQL Connection:** `DATABASE_URL` / `MYSQL_URL` atau `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_SSL` (`src/lib/db.ts`, `connectionLimit: 10`).
- **AI Adapter (`src/lib/ai-draft.ts` & `src/lib/ai-adapter-v2.ts`):**
  - `process.env.AI_API_KEY` (server-only, tidak pernah dikirim ke client).
  - `process.env.AI_OPENAI_BASE_URL` (opsional, default `https://api.openai.com/v1/chat/completions`).
  - Pengaturan di `system_settings`:
    - `ai_draft_enabled` (`'0'` / `'1'`) — untuk modul v1 `/api/fgd/ai-draft`.
    - `ai_two_layer_enabled` (`'0'` / `'1'`) — feature flag modul dua lapisan System 1 & 2 (`/api/fgd/analysis-runs`), **default `'0'`**.
    - `ai_provider` (`'anthropic'` | `'openai-compatible'`).
    - `ai_model` (mis. `claude-3-5-sonnet-latest` atau `gpt-4o-mini`).
