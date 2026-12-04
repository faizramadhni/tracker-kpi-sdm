import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import FgdClient from "@/components/FgdClient";

export default async function FgdPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <FgdClient user={user} />
    </AppShell>
  );
}
