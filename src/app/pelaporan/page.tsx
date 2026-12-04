import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import PelaporanClient from "@/components/PelaporanClient";

export default async function PelaporanPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <PelaporanClient />
    </AppShell>
  );
}
