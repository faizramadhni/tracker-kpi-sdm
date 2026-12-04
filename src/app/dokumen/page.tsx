import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import DokumenClient from "@/components/DokumenClient";

export default async function DokumenPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <DokumenClient user={user} />
    </AppShell>
  );
}
