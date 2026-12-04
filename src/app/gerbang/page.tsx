import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AppShell from "@/components/AppShell";
import GerbangClient from "@/components/GerbangClient";

export default async function GerbangPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <GerbangClient user={user} />
    </AppShell>
  );
}
