import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import AuditDataClient from "@/components/AuditDataClient";

export default async function AuditDataPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role !== "SUPER_ADMIN" && user.role !== "ADMIN") {
    redirect("/");
  }

  return (
    <AppShell user={user}>
      <AuditDataClient />
    </AppShell>
  );
}
