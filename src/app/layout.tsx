import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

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
      <body
        className={`${plusJakartaSans.className} ${plusJakartaSans.variable} antialiased bg-[#F7F7F5] text-[#191919] selection:bg-[#292929] selection:text-white`}
      >
        {children}
      </body>
    </html>
  );
}
