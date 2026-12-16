import { execSync } from "node:child_process";

const FORBIDDEN_PATTERNS = [
  /^[^/]+\.(pdf|docx|xlsx|csv)$/i,
  /^(scratch|exports|data|uploads)\//i,
  /fixtures\/real\//i,
];

function getStagedFiles() {
  const out = execSync("git diff --cached --name-only --diff-filter=ACM", {
    encoding: "utf8",
  });
  return out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const staged = getStagedFiles();
const violations = staged.filter((file) =>
  FORBIDDEN_PATTERNS.some((re) => re.test(file))
);

if (violations.length > 0) {
  console.error(
    "GAGAL: Berkas hasil ekspor atau data terlarang ikut di-stage:\n" +
      violations.map((v) => `  - ${v}`).join("\n")
  );
  process.exit(1);
}

console.log("OK: Tidak ada berkas hasil ekspor atau folder data terlarang yang di-stage.");
