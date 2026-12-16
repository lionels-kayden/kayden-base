import { redirect } from "next/navigation";

export default async function LegacyHabitsCrmRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; contactId?: string }>;
}) {
  const params = await searchParams;
  const contactId = params?.contactId;
  const tab = params?.tab;

  if (contactId) {
    redirect(`/network?contactId=${encodeURIComponent(contactId)}`);
  }
  if (tab === "crm" || tab === "network") {
    redirect("/network");
  }
  redirect("/habits");
}
