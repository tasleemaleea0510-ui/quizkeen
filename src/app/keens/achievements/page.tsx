import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getKeenView } from "../_data";
import AchievementsView from "@/components/keens/achievements-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Märken · Keens · QuizKeen",
  description: "Lås upp märken genom att samla Keens, öppna paket och klättra i rang.",
};

export default async function KeenAchievementsPage() {
  const { user, profile, state } = await getKeenView();
  if (!user) redirect("/login");
  if (!profile || !state) redirect("/register");

  return <AchievementsView state={state} />;
}
