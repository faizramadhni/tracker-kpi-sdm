import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import RencanaKerjaClient from "@/components/RencanaKerjaClient";

export default async function RencanaKerjaPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <RencanaKerjaClient user={user} />
    </AppShell>
  );
}
