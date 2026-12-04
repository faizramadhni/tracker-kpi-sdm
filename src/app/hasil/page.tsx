import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import HasilClient from "@/components/HasilClient";

export default async function HasilPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <HasilClient user={user} />
    </AppShell>
  );
}
