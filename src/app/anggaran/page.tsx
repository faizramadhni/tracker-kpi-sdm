import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import AnggaranClient from "@/components/AnggaranClient";

export default async function AnggaranPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <AnggaranClient user={user} />
    </AppShell>
  );
}
