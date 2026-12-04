import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import AuditLogClient from "@/components/AuditLogClient";

export default async function AuditLogPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <AuditLogClient currentUser={user} />
    </AppShell>
  );
}
