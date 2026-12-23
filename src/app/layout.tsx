import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tracker KPI SDM-CUS-002 | Bidang SDM Yayasan Dar el-Iman",
  description:
    "Sistem Pengelolaan Siklus KPI Tingkat Kepuasan Kerja Pegawai (SDM-CUS-002) Bidang SDM Yayasan Dar el-Iman",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="antialiased text-[#25313D] selection:bg-[#4089B8] selection:text-white">
        {children}
      </body>
    </html>
  );
}
