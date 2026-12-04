import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import MonitoringClient from "@/components/MonitoringClient";

export default async function MonitoringPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <MonitoringClient user={user} />
    </AppShell>
  );
}
