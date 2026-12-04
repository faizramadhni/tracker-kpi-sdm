import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import KendalaClient from "@/components/KendalaClient";

export default async function KendalaPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <KendalaClient user={user} />
    </AppShell>
  );
}
